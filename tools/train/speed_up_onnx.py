"""Rewrites the bundled ONNX models so that they run faster on WebGPU, above all in Firefox. What they compute stays the same.

main model (--main):
- Weights in blocks of 32 instead of 16, for which ONNX Runtime has a faster shader. Rounding again moves the logits a little; the
  offsets take back the mean shift, so that no more real images are marked.
- 580 instead of 577 tokens, because the fast matrix product needs a size divisible by 4. The attention masks the added ones.
second model (--extra):
- The networks for the position bias see only constants; tables of their results replace them.

usage: speed_up_onnx.py --main IN OUT | --extra IN OUT
"""
import argparse
import hashlib

import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper, numpy_helper

BLOCK_SIZE = 32
TOKENS, ADDED_TOKENS = 577, 3
# mean change of the logits by the larger blocks: of images near the limits of the badges, and of video frames
IMAGE_OFFSET, VIDEO_OFFSET = 0.0276, 0.0179


def graphs(graph):
    yield graph
    for node in graph.node:
        for attribute in node.attribute:
            if attribute.type == onnx.AttributeProto.GRAPH:
                yield from graphs(attribute.g)


def initializers(model):
    return {tensor.name: tensor for graph in graphs(model.graph) for tensor in graph.initializer}


def replace_nodes(graph, nodes):
    copies = [onnx.NodeProto.FromString(node.SerializeToString()) for node in nodes]
    del graph.node[:]
    graph.node.extend(copies)


def drop_unused(model):
    used = {name for graph in graphs(model.graph) for node in graph.node for name in node.input}
    for graph in graphs(model.graph):
        kept = [tensor for tensor in graph.initializer if tensor.name in used]
        del graph.initializer[:]
        graph.initializer.extend(kept)


def use_larger_blocks(model):
    known, new = initializers(model), {}
    for graph in graphs(model.graph):
        for node in graph.node:
            if node.op_type != "MatMulNBits":
                continue
            attributes = {attribute.name: attribute for attribute in node.attribute}
            inner, outer, size = (attributes[name].i for name in ("K", "N", "block_size"))
            assert attributes["bits"].i == 8 and inner % BLOCK_SIZE == 0
            quantized, scales, zeros = (numpy_helper.to_array(known[name]) for name in node.input[1:4])
            blocks = (outer, inner // size, size)
            weights = (quantized.reshape(blocks).astype(np.float32) - zeros.reshape(*blocks[:2], 1)) * scales.reshape(*blocks[:2], 1)
            weights = weights.reshape(outer, inner // BLOCK_SIZE, BLOCK_SIZE)
            low, high = np.minimum(weights.min(2, keepdims=True), 0), np.maximum(weights.max(2, keepdims=True), 0)
            scale = (high - low) / 255
            scale[scale == 0] = 1
            zero = np.clip(np.rint(-low / scale), 0, 255)
            values = np.clip(np.rint(weights / scale) + zero, 0, 255)
            attributes["block_size"].i = BLOCK_SIZE
            for name, array in zip(node.input[1:4], (values.astype(np.uint8), scale.astype(np.float32).reshape(-1), zero.astype(np.uint8).reshape(-1))):
                new[name] = array
    for graph in graphs(model.graph):
        for tensor in graph.initializer:
            if tensor.name in new:
                tensor.CopyFrom(numpy_helper.from_array(new[tensor.name], tensor.name))


def add_masked_tokens(model):
    graph = model.graph
    index, embedded = next((i, node) for i, node in enumerate(graph.node) if node.name == "/Add")
    tokens = embedded.output[0]
    embedded.output[0] = f"{tokens}_unpadded"
    graph.node.insert(index + 1, helper.make_node("Pad", [embedded.output[0], "added_tokens"], [tokens], "pad_tokens"))
    mask = np.zeros((1, 1, 1, TOKENS + ADDED_TOKENS), np.float32)
    mask[..., TOKENS:] = -1e9
    graph.initializer.extend([
        numpy_helper.from_array(np.array([0, 0, 0, 0, ADDED_TOKENS, 0], np.int64), "added_tokens"),
        numpy_helper.from_array(mask, "token_mask"),
    ])
    for part in graphs(graph):
        nodes = []
        for node in part.node:
            if node.op_type == "Softmax":
                masked = f"{node.input[0]}_masked"
                nodes.append(helper.make_node("Add", [node.input[0], "token_mask"], [masked], f"{node.name}_mask"))
                node.input[0] = masked
            nodes.append(node)
            if node.name == "vb//Slice":  # all tokens but the first, for the mean of the video branch
                end = next(other for other in part.node if node.input[2] in other.output)
                end.attribute[0].t.CopyFrom(numpy_helper.from_array(np.array([TOKENS], np.int64)))
        replace_nodes(part, nodes)


def shift_logits(model):
    known = initializers(model)
    for name, offset in (("head.bias", IMAGE_OFFSET), ("vb/head.4.bias", VIDEO_OFFSET)):
        known[name].CopyFrom(numpy_helper.from_array(numpy_helper.to_array(known[name]) - np.float32(offset), name))


def evaluate(model, graph, output, known):
    """The value of an output that depends on constants only, and the names of all outputs on the way to it."""
    maker = {name: node for node in graph.node for name in node.output}
    needed, todo = set(), [output]
    while todo:
        name = todo.pop()
        if name in maker and name not in needed:
            needed.add(name)
            todo.extend(maker[name].input)
    nodes = [node for node in graph.node if node.output[0] in needed]
    constants = [known[name] for name in {name for node in nodes for name in node.input} if name in known]
    result = helper.make_empty_tensor_value_info(output)
    part = helper.make_model(helper.make_graph(nodes, "part", [], [result], constants), opset_imports=model.opset_import)
    part.ir_version = model.ir_version
    return ort.InferenceSession(part.SerializeToString(), providers=["CPUExecutionProvider"]).run(None, {})[0], needed


def fold_position_bias(model):
    """Leaves one Gather per block; written out, the biases would take more than 100 MB."""
    known, blocks = initializers(model), 0
    for graph in graphs(model.graph):
        users, maker = {}, {name: node for node in graph.node for name in node.output}
        for node in graph.node:
            for name in node.input:
                users.setdefault(name, []).append(node)
        nodes, dropped = [], set()
        for node in graph.node:
            nodes.append(node)
            if node.op_type != "Add" or "attention/self" not in node.name or not node.input[1].endswith("Unsqueeze_3_output_0"):
                continue
            bias, steps = evaluate(model, graph, node.input[1], known)
            lookup = next(step for step in graph.node if step.output[0] in steps and step.op_type == "Gather" and "bias_mlp" in maker[step.input[0]].input[0])
            table, _ = evaluate(model, graph, lookup.input[0], known)
            heads, tokens = bias.shape[1], bias.shape[2]
            positions = evaluate(model, graph, lookup.input[1], known)[0].reshape(tokens, tokens)
            table = (16 / (1 + np.exp(-table.astype(np.float64)))).T.astype(np.float32)
            assert table.shape[0] == heads and np.abs(table[:, positions] - bias[0]).max() < 1e-5
            name = node.input[1]
            graph.initializer.append(numpy_helper.from_array(table, f"{name}_table"))
            if f"positions_{tokens}" not in known:
                known[f"positions_{tokens}"] = numpy_helper.from_array(positions, f"positions_{tokens}")
                model.graph.initializer.append(known[f"positions_{tokens}"])
            nodes.insert(-1, helper.make_node("Gather", [f"{name}_table", f"positions_{tokens}"], [name], f"{name}_lookup", axis=1))
            dropped |= {output for output in steps if all(user.output[0] in steps or user is node for user in users.get(output, []))}
            blocks += 1
        replace_nodes(graph, [node for node in nodes if node.op_type == "Gather" and node.name.endswith("_lookup") or node.output[0] not in dropped])
    print(f"position bias of {blocks} blocks")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--main", nargs=2, metavar=("IN", "OUT"))
    ap.add_argument("--extra", nargs=2, metavar=("IN", "OUT"))
    args = ap.parse_args()
    for paths, steps in ((args.main, (use_larger_blocks, add_masked_tokens, shift_logits)), (args.extra, (fold_position_bias,))):
        if not paths:
            continue
        model = onnx.load(paths[0])
        for step in steps:
            step(model)
        drop_unused(model)
        onnx.save(model, paths[1])
        size = onnx.load(paths[1], load_external_data=False).graph.input[0].type.tensor_type.shape.dim[-1].dim_value
        # the input of the self-test in src/background/preprocess.ts
        pixels = (np.sin(np.arange(3 * size * size) * 12.9898) * 2).astype(np.float32).reshape(1, 3, size, size)
        for path in paths:
            session = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
            image, video = (session.run([name], {"pixel_values": pixels, "video": np.array([name == "video_logits"])})[0].item() for name in ("logits", "video_logits"))
            print(f"{path}: self-test logit {image:.5f}, video logit {video:.5f}")
        with open(paths[1], "rb") as file:
            print(f"sha256 {hashlib.sha256(file.read()).hexdigest()}")


if __name__ == "__main__":
    main()
