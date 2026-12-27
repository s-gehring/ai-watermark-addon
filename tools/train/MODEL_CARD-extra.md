---
license: cc-by-nc-4.0
library_name: onnx
pipeline_tag: image-classification
base_model: bendavidsteel/openfake-swinv2-base
datasets:
  - ComplexDataLab/OpenFake
tags:
  - ai-image-detection
  - deepfake-detection
  - onnx
---

# SwinV2-B for AI Watermark

AI-generated image detector that the browser add-on [AI Watermark](https://github.com/s-gehring/ai-watermark-addon) offers as an optional second model. It is meant to be used together with the bundled model, [Detectra fine-tuned on OpenFake](https://huggingface.co/s-gehring/detectra-openfake). A SwinV2-B at 256 px, exported to ONNX for ONNX Runtime Web with the weights quantized to 4 bits (MatMulNBits, block size 32, asymmetric), 59 MB.

## Model

- **Base model:** the detector of the [OpenFake demo](https://huggingface.co/spaces/ComplexDataLab/OpenFakeDemo) by the OpenFake authors (Complex Data Lab, CC BY-NC 4.0), as rehosted in [openfake-swinv2-base](https://huggingface.co/bendavidsteel/openfake-swinv2-base), a [SwinV2-B](https://huggingface.co/microsoft/swinv2-base-patch4-window16-256) (Microsoft, MIT) trained on OpenFake
- **Fine-tuning:** one epoch on the training data of the bundled model without the artworks of The Met: 15 files of the `core/train` split of [OpenFake](https://huggingface.co/datasets/ComplexDataLab/OpenFake), its newest generators and Pexels photos, 10,348 images generated locally with FLUX.2 klein, Qwen-Image 2.1 and Z-Image, COCO photos and ChartQA charts. Every image is randomly downscaled and recompressed as JPEG. Batch 48, learning rate 1e-5 with layer decay 0.87.
- **Weights:** the average of the original and the fine-tuned weights

## Usage

- **Input:** `pixel_values`, float32, 1 × 3 × 256 × 256. Squash the whole image to 256 × 256 px (bicubic), scale to [0, 1], normalize with ImageNet mean `[0.485, 0.456, 0.406]` and std `[0.229, 0.224, 0.225]`.
- **Output:** `logits`, float32, 1 × 1. `sigmoid(logit)` is the raw probability that the image is AI-generated.

The add-on applies Platt scaling and scores unclear images again on center crops with a shorter edge of 384 and 512 px, keeping the highest score. It then combines the logits of both models. The current values are under `extraModel` in [`model.json`](https://github.com/s-gehring/ai-watermark-addon/blob/main/model.json).

Results and limitations: [docs/accuracy.md](https://github.com/s-gehring/ai-watermark-addon/blob/main/docs/accuracy.md#second-model). The output is a hint, not proof. Do not use it as the sole basis for decisions about people or their work.

## License

The base model and OpenFake are licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), and these weights are released under the same license: non-commercial use only. Changes to the base model: fine-tuned, averaged with the original weights, quantized to 4 bits.

Attribution: OpenFake and its detector by Victor Livernoche, Akshatha Arodi, Andreea Musulan, Zachary Yang, Adam Salvail, Gaétan Marceau Caron, Jean-François Godbout and Reihaneh Rabbany ([arXiv:2509.09495](https://arxiv.org/abs/2509.09495)). Swin Transformer V2 by Microsoft (MIT).

Improved using Qwen: part of the self-generated training images come from Qwen-Image 2.1 and Qwen-Image 2.1 Turbo under the Qwen Research License. COCO images are under their individual Flickr licenses and ChartQA is licensed under GPL-3.0.
