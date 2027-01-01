---
license: cc-by-nc-4.0
library_name: onnx
pipeline_tag: image-classification
base_model: TensorFold/detectra-v1
datasets:
  - ComplexDataLab/OpenFake
tags:
  - ai-image-detection
  - deepfake-detection
  - onnx
---

# Detectra fine-tuned on OpenFake

AI-generated image detector bundled with the Firefox add-on [AI Watermark](https://github.com/s-gehring/ai-watermark-addon). A ViT-S/16 at 384 px binary classifier, exported to ONNX for ONNX Runtime Web with the weights quantized to 8 bits (MatMulNBits, block size 32, asymmetric).

## Model

- **Base model:** [Detectra v3](https://huggingface.co/TensorFold/detectra-v1) (MIT), itself a fine-tune of the [Community Forensics ViT-S](https://huggingface.co/OwensLab/commfor-model-384) (MIT)
- **Fine-tuning:** 3 epochs on 15 files of the `core/train` split of [OpenFake](https://huggingface.co/datasets/ComplexDataLab/OpenFake) (about 60,000 images, half real, half from many generators), plus about 3,500 paintings, 500 drawings and 500 prints from [The Met's Open Access collection](https://huggingface.co/datasets/metmuseum/openaccess) (CC0), 5,900 COCO photos and ChartQA charts as negatives. Images from the newest generators (FLUX.2, Qwen-Image, Nano Banana 2, Seedream 4 and others) are weighted higher, among them 6,768 from 319 further files of the train split, together with 1,034 Pexels photos from these files as negatives. Every training image is randomly downscaled and recompressed as JPEG to match conditions on web pages. Batch 48, learning rate 3e-5 with layer decay 0.75, drop path 0.1.
- **Self-generated images:** 10,348 images generated locally with the captions of real OpenFake training photos as prompts: 3,624 from [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) and 245 from [FLUX.2 klein base 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-base-4B) (Apache 2.0), 6,200 from [Qwen-Image 2.1 Turbo](https://huggingface.co/Qwen/Qwen-Image-2.1-Turbo) and 133 from [Qwen-Image 2.1](https://huggingface.co/Qwen/Qwen-Image-2.1) (Qwen Research License, non-commercial), 146 from [Z-Image](https://huggingface.co/Tongyi-MAI/Z-Image) (Apache 2.0), in the resolutions and file formats (PNG, JPEG, WebP) of the online services.
- **Video frames:** a second output, `video_logits`, for frames of videos as browsers decode them. The last 4 of the 12 blocks are trained again on video frames, with a head (768 → 256 → 1) on the CLS token and the mean patch token; this branch shares the first 8 blocks with the image output. Trained for 3 epochs on 16 frames each of about 42,000 short clips: YouTube uploads with YouTube's AI label (among them about 340 Shorts) and real YouTube uploads from before 2023 (about 500 music videos among them), [Kinetics-700](https://github.com/cvdfoundation/kinetics-dataset) validation clips, generator clips from [AIGVDBench](https://huggingface.co/datasets/AIGVDBench/AIGVDBench) (with its real OpenVid-HD clips), [Seedance 2](https://huggingface.co/datasets/GokuScraper/seedance-2-prompts-datasets), [Veo 3](https://huggingface.co/datasets/artificialguybr/veo3-video-prompts), [Kling](https://huggingface.co/datasets/bitmind/klingai-videos), [VideoGen-RewardBench](https://huggingface.co/datasets/KlingTeam/VideoGen-RewardBench), Rapidata's text-to-video preference sets, [Open-Seedance-2.0-Videos](https://huggingface.co/datasets/HelioAI/Open-Seedance-2.0-Videos) and further Sora 2 and Veo 3 sets, plus real 4K footage from NASA, Overlaiai and Wikimedia Commons. Each clip is encoded like an upload and like YouTube serves it. Learning rate 5e-5, batch 64.
- **Training code:** [`tools/train/`](https://github.com/s-gehring/ai-watermark-addon/tree/main/tools/train)

## Usage

- **Input:** `pixel_values`, float32, 1 × 3 × 384 × 384. Resize the shortest edge to 440 px (bilinear), center-crop 384 px, scale to [0, 1], normalize with ImageNet mean `[0.485, 0.456, 0.406]` and std `[0.229, 0.224, 0.225]`.
- **Input:** `video`, bool, 1. False for images; true runs the video branch.
- **Output:** `logits`, float32, 1 × 1. `sigmoid(logit)` is the raw probability that the image is AI-generated.
- **Output:** `video_logits`, float32, 1 × 1, for video frames (0 when `video` is false). The add-on uses `sigmoid((0.5872 * m - 0.2439) * n / (n + 0.4))`, with m the median of the n (up to 4) nearest frames within 15 s, and from 4 frames shows "AI?" from 0.9 and "AI" from 0.97.

The raw probability is poorly calibrated for real photos. The add-on applies Platt scaling (`sigmoid(0.552 * logit + 0.1933)`), scores images between 0.5 and 0.98 again on center crops with a shorter edge of 576 and 768 px, keeps the highest score, flags images from 0.98 as "AI" and marks them from 0.95 as "AI?". At 0.95 less than 1 % of real photos are marked under web conditions.

## Evaluation

Measured on held-out test data (OpenFake test split with generators and photo sources not seen in training, OpenFake Reddit test set, newer generators, COCO, YouTube thumbnails, paintings, charts), downscaled to 1280 px or 800 px and recompressed as JPEG:

- AUC 0.97–0.98
- 70–76 % of AI images detected at 1 % flagged real photos (Detectra v3 without fine-tuning: 33–34 %), 75–77 % with the add-on's second pass on larger crops
- 65–71 % of the newest generators' images score 0.95 or more (FLUX.2, GPT-Image 2, Qwen-Image 2.1, Gemini 3.1 Flash Image)
- from 0.95: 0 % of paintings from the Cleveland Museum of Art, 3–6 % of WikiArt paintings and 0 % of charts flagged

Full results and limitations: [docs/accuracy.md](https://github.com/s-gehring/ai-watermark-addon/blob/main/docs/accuracy.md).

The output is a hint, not proof. Do not use it as the sole basis for decisions about people or their work.

## License

The weights are trained on OpenFake, which is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), and are released under the same license: non-commercial use only.

Attribution: OpenFake by Victor Livernoche, Akshatha Arodi, Andreea Musulan, Zachary Yang, Adam Salvail, Gaétan Marceau Caron, Jean-François Godbout and Reihaneh Rabbany ([arXiv:2509.09495](https://arxiv.org/abs/2509.09495)). Detectra v3 by TensorFold. Community Forensics by Jeongsoo Park and Andrew Owens.

Improved using Qwen: part of the self-generated training images come from Qwen-Image 2.1 and Qwen-Image 2.1 Turbo under the Qwen Research License.

The other fine-tuning data come with their own terms: The Met's Open Access images are CC0, COCO images are under their individual Flickr licenses and ChartQA is licensed under GPL-3.0. FLUX.2 klein and Z-Image are licensed under Apache 2.0. Of the video data, AIGVDBench, the Seedance 2 set and the Overlaiai 8K clips are under CC BY 4.0, Kling, VideoGen-RewardBench, Rapidata and the Overlaiai coast clips under Apache 2.0, Open-Seedance-2.0-Videos under CC BY-NC 4.0, the NASA footage is public domain and the Commons files are under their individual free licenses; Kinetics-700 consists of YouTube clips (its annotations are under CC BY 4.0); the YouTube uploads, the Veo 3 set and some Sora 2 sets state no license.
