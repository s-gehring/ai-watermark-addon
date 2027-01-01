# AI Watermark

[![CI](https://github.com/s-gehring/ai-watermark-addon/actions/workflows/ci.yml/badge.svg)](https://github.com/s-gehring/ai-watermark-addon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-orange.svg)](https://addons.mozilla.org/firefox/addon/ai-watermark/)
[![Chrome 140+](https://img.shields.io/badge/Chrome-140%2B-blue.svg)](https://chromewebstore.google.com/detail/ai-watermark/jfgopckdajhdbhhgmhkehonbgbhnjmog)

An add-on for Firefox and Chrome that checks images on web pages for signs of AI generation and marks hits with a small badge. Everything runs locally in the browser: no image leaves your computer, and there is no API and no server.

![Three images on a web page: a Gemini image marked "AI · Watermark" with the details panel open, a FLUX.2 image marked "AI 99 %" and a real photo with a green check mark](docs/images/screenshot.jpg)

<sub>Seal (Gemini 3.1 Flash Image) and swan (FLUX.2) from [bigdatamark/synthid-research](https://huggingface.co/datasets/bigdatamark/synthid-research), metadata removed. River photo from [DOCCI](https://huggingface.co/datasets/google/docci) by Google, CC BY 4.0.</sub>

## What it checks

Every image whose shorter side is at least 200 px goes through up to three checks. The first one that finds something decides the badge. On pixiv, DeviantArt and Wikimedia pages the add-on first reads the platform's own AI label (badge "AI · pixiv", "AI · DeviantArt" or "AI · Commons").

| Check | Looks for | Badge |
|---|---|---|
| **Metadata** | AI labels in C2PA manifests and IPTC/XMP (also the AI fields of IPTC 2025.1), the Galaxy AI marker of Samsung phones, generation parameters from Stable Diffusion, ComfyUI, NovelAI, InvokeAI and the Stability AI API, the Grok, Ideogram, Reve and Civitai EXIF tags, the signed Recraft WebP chunk, the C2PA manifests of Claude files, Microsoft's Bing Image Creator and Dreamina, the Chinese AIGC label (GB 45438-2025) | AI · Metadata |
| **SynthID watermark** | the invisible watermark that Google (Gemini, Imagen) and, since May 2026, OpenAI (ChatGPT, API) embed in generated images, measured in the pixels; also the watermark of Amazon Nova Canvas, the Stable Diffusion, SDXL and FLUX `invisible-watermark` in unmodified PNGs, the tiled pattern of ByteDance (Doubao, Jimeng) at the original size and the visible marks of Gemini, Kling, Grok, Doubao, Jimeng, Qwen, Meta AI, Bing Image Creator and DALL·E 2 | AI · Watermark |
| **Model** | two classifiers ([Detectra](https://huggingface.co/s-gehring/detectra-openfake) and [SwinV2-B](https://huggingface.co/s-gehring/openfake-swinv2b), both fine-tuned on OpenFake) run with ONNX Runtime Web | AI 99 %; AI? 96 % for scores from 95 % up to the threshold of 98 % |

**Videos** get a badge if something shows that they are AI-generated: the metadata of embedded MP4 and MOV files (badge "AI · Metadata"), the AI labels on www.youtube.com, www.tiktok.com, www.instagram.com and www.facebook.com (badge "AI · YouTube", "AI · TikTok", "AI · Instagram" or "AI · Facebook") or a visible mark such as the Sora logo in the picture (badge "AI · Watermark"). Otherwise the model scores single frames while the video plays. The badge shows the value for the current position as for images (a check mark, "AI? 93 %" or "AI 98 %"); a small see-through chart next to it shows the value over the running time, with the current position marked, and can be switched off in the settings. By default this takes on average at most half of the computing time; the settings offer a mode with at most an eighth and switch it off. A video without a badge can still be AI-generated.

There is no public SynthID detector. The add-on reconstructs a fixed part of the watermark from public sample images and compares image spectra against it. [docs/how-it-works.md](docs/how-it-works.md) explains all three checks.

## How well it works

- **Model:** under web conditions (downscaled and JPEG-compressed) the "AI" badge marks 74–79 % of all AI images and 0.1 % of real photos. Together with the weaker "AI?" badge it is 82–84 % of all AI images (89–92 % from OpenFake and AI subreddits, 77–78 % from the newest generators: FLUX.2, GPT-Image 2, Qwen-Image 2.1, Gemini 3.1), 0.2 % of real photos, none of 156 museum paintings, 1–2 % of WikiArt paintings and no charts.
- **More performance:** this option in the settings uses only the smaller of the two models. An image then takes a third to half of the time, and the "AI" badge marks 51–60 % of the same AI images and 0.1 % of the real photos.
- **SynthID:** detects all Gemini 3.1 images as delivered, 90–92 % of them after WebP compression and 92 % at 1280 px with JPEG 80, and 98 % of the ChatGPT images in every output size tested, also after JPEG compression, 96 % of them after downscaling to 1280 px with JPEG 80 and 82 % after WebP compression. False positives are rare: the Google templates triggered on 1 of about 50,000 real images, the OpenAI template on none of about 16,000 images without the watermark. Crops of known Gemini and ChatGPT output sizes are found in 83–99 % of cases (fewer after JPEG compression) if the model scores the image at 50 % or more, and Gemini images downscaled to 800 px with JPEG are found a quarter of the time at most. Amazon Nova Canvas images are found as unmodified PNGs (all 75 test images), about half after downscaling to 50 %, rarely after JPEG compression with chroma subsampling.
- **Visible Gemini logo:** finds 29 of 34 real images that still carry the logo (SynthID finds 23 of them), also after downscaling and recompression, and none of about 8,900 images without it. Logos on bright or busy backgrounds and cropped images are missed.
- **Visible Kling logo:** finds 98 % of 1,005 Kling images from 2024 and all 68 current free-tier images, also after downscaling and recompression, and none of about 10,500 images without it, among them 1,617 Kling images without the logo. Logos on white backgrounds, cropped images and most logos with a model version are missed.
- **Visible Doubao, Jimeng, Qwen and Grok marks:** find 44 of 45 real images with a Chinese AI label and 228 of 254 with a Grok mark, most of them also after downscaling and recompression, and none of about 10,400 images without them. The Chinese test sets are small (4 to 21 images per label), and marks on bright backgrounds and cropped images are missed.
- **Visible Bing, Meta AI and DALL·E 2 marks:** find 33 of 41 Bing Image Creator images from a Reddit dataset (80 %), also after downscaling and recompression, 3 of 4 Meta AI images and both DALL·E 2 images with the color bar, and none of about 12,500 images without them. The Meta AI and DALL·E 2 test sets are tiny, and marks on bright or busy backgrounds and cropped images are missed.
- **ByteDance tile pattern:** finds all 8 Doubao and Jimeng images with the pattern at the original size, also after JPEG 80, and none of about 9,100 images without it. Scaled or cropped copies are missed.
- **Metadata:** reliable when present, but many platforms strip metadata on upload.
- **Videos:** the metadata check finds 45 of 59 original exports of AI video generators and flags none of 181 other videos. Uploads to video platforms lose their metadata, so there only the platform's label, visible marks and the AI score count. The AI score marks 44 of 53 AI videos on YouTube within the first 24 seconds and 57 of 77 on TikTok, and none of the 501 real videos that its limits were tuned on; in a cross validation it marks 12 of 8,779 real ones. The Sora logo is found in 17 of 24 YouTube videos from searches for Sora videos and in none of 44 others.

The badge is a hint, not proof. Full numbers and limitations are in [docs/accuracy.md](docs/accuracy.md).

## Install

Install the add-on from [addons.mozilla.org](https://addons.mozilla.org/firefox/addon/ai-watermark/) in Firefox 140 or later and Firefox for Android 142 or later, or from the [Chrome Web Store](https://chromewebstore.google.com/detail/ai-watermark/jfgopckdajhdbhhgmhkehonbgbhnjmog) in Chrome 140 or later. Both stores keep the add-on up to date.

Every [GitHub release](https://github.com/s-gehring/ai-watermark-addon/releases/latest) also carries the signed `.xpi` file. Open it in Firefox and confirm the installation. If Firefox only downloads the file, open `about:addons`, click the gear icon and choose "Install Add-on From File…". Either way, the add-on updates itself through addons.mozilla.org.

For Chrome, every GitHub release also carries `ai-watermark-<version>-chrome.zip`. Unzip it, open `chrome://extensions`, switch on "Developer mode" and choose "Load unpacked" with the unzipped folder. This copy does not update itself.

## Privacy and permissions

- All checks run locally in a Web Worker, also those of video frames. The add-on sends no data to any third party and has no telemetry.
- To read the original bytes of images from other domains, the add-on fetches each image a second time from the same URL. Firefox usually serves it from the browser cache; Chrome keeps the add-on's requests apart from the page's cache and downloads the image again. If the page offers a larger version of an image from the same site, it also loads that file for the metadata and watermark checks and, for small images, the model.
- On pixiv and on Wikimedia pages the add-on asks the site itself for the AI labels of the images shown, usually with one request per page view. On DeviantArt, YouTube, TikTok, Instagram and Facebook it reads them from the page. This can be switched off in the settings.
- For the metadata of an embedded video the add-on requests parts of the file from the same URL, usually 64 KB and at most 4 MB.
- `<all_urls>` is needed to find and fetch images on any page, `storage` to keep your settings and, until you close Firefox, the results for the addresses of checked images, except in private windows. In Chrome, `offscreen` lets the add-on run its checks in a hidden extension page, because Chrome's background service worker cannot start a Web Worker.

## Build from source

Requires Node 22.

```bash
npm ci
npm run fetch-model   # downloads the model weights (131 MB) from Hugging Face and verifies the checksum
npm run build         # builds to dist/firefox and dist/chrome
npm start             # starts Firefox with the add-on
npm run start:chrome  # starts Chrome with the add-on
```

Tests, linting, releases, model evaluation and training, and rebuilding the SynthID templates are described in [docs/development.md](docs/development.md).

## Written with AI

Large parts of the code, tools and documentation in this repository were written by AI (Claude Code with Claude Opus 5.5).

## Contributing

Bug reports, false positives and missed AI images are welcome as [issues](https://github.com/s-gehring/ai-watermark-addon/issues). See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

The code is licensed under the [MIT License](LICENSE).

The bundled model weights are licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) because they are trained on OpenFake. **A built add-on may therefore only be used and redistributed non-commercially.** [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists all third-party components, their licenses and the required attributions.

This project is not affiliated with Google, OpenAI, Amazon, Kuaishou, Stability AI or the C2PA.

## Acknowledgements

- [Detectra](https://huggingface.co/TensorFold/detectra-v1) by TensorFold and [Community Forensics](https://huggingface.co/OwensLab/commfor-model-384) by Jeongsoo Park and Andrew Owens, the base models
- [OpenFake](https://huggingface.co/datasets/ComplexDataLab/OpenFake) by the Complex Data Lab, for fine-tuning and evaluation
- [winrisef/gpt-generated-image-collection](https://huggingface.co/datasets/winrisef/gpt-generated-image-collection), [aoxo/reverse-synthid](https://huggingface.co/datasets/aoxo/reverse-synthid) and [bigdatamark/synthid-research](https://huggingface.co/datasets/bigdatamark/synthid-research), the sources of the SynthID templates, and the GitHub repositories listed in [`tools/synthid/amazon_sources.json`](tools/synthid/amazon_sources.json) for the Nova Canvas template
- [GeminiWatermarkTool](https://github.com/allenk/GeminiWatermarkTool) by AllenK, the alpha map and positions of the visible Gemini logo
- [nyuuzyou/klingai](https://huggingface.co/datasets/nyuuzyou/klingai) by nyuuzyou, the Kling images from 2024 that the template of the older Kling logo is averaged from
- [remove-ai-watermarks](https://github.com/wiltodelta/remove-ai-watermarks) by wiltodelta, the alpha maps of the Doubao and Jimeng labels, and [Rapidata/xAI_Aurora_t2i_human_preferences](https://huggingface.co/datasets/Rapidata/xAI_Aurora_t2i_human_preferences), the Grok images that the template of the "GROK xAI" mark is averaged from
- [ProGamerGov/dalle-3-reddit-dataset](https://huggingface.co/datasets/ProGamerGov/dalle-3-reddit-dataset) by ProGamerGov, the DALL·E 3 images from Bing Image Creator that the Bing mark is tested on, and the public domain and CC0 images of Bing, Meta AI and DALL·E 2 on Wikimedia Commons that its template is averaged from
- [pagedMark](https://github.com/doofzoff/pagedMark) by doofzoff, the Doubao and Jimeng calibration images that the ByteDance tile pattern is averaged from
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime), which runs the model in the browser
