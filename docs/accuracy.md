# Accuracy

The numbers apply to Firefox and Chrome alike. On 681 images from ten spot-the-AI quizzes and the evaluation set below (2026-12-03, Firefox 161, Chrome 158), both gave the same verdict for every image: 529 model scores, 122 metadata, 29 SynthID and 1 watermark hits. On WASM the model scores agree to 10⁻¹² in the logit, Chrome on WebGPU differs from WASM by at most 0.00013.

## Model

Measured with `npm run eval` on 4,906 images. One half is used for calibration, the numbers below come from the other half.

- **AI images:** 300 from the test split of [OpenFake](https://huggingface.co/datasets/ComplexDataLab/OpenFake) (18 generators up to 2026), 188 from OpenFake's Reddit test set (AI subreddits) and 600 from newer generators in [bigdatamark/synthid-research](https://huggingface.co/datasets/bigdatamark/synthid-research) (150 each from Gemini 3.1 Flash Image, Qwen-Image 2.1, FLUX.2 and GPT-Image 2)
- **real photos:** 943 from OpenFake (ImageNet, DOCCI), 375 from photography subreddits (OpenFake Reddit test set), 1,000 from [COCO](https://huggingface.co/datasets/detection-datasets/coco) and 600 YouTube video thumbnails from the [AudioSet](https://research.google.com/audioset/) eval set (uploaded until early 2017, 300 with and 300 without music), cropped to 16:9 the way YouTube shows them in lists
- **graphics and art:** 300 charts from [ChartQA](https://huggingface.co/datasets/HuggingFaceM4/ChartQA), 300 paintings from [WikiArt](https://huggingface.co/datasets/huggan/wikiart) and 300 paintings from the [Cleveland Museum of Art Open Access](https://openaccess-api.clevelandart.org/) collection (CC0)

Every image is scored five times: as the original file, the way images typically arrive on web pages (downscaled to at most 1280 px or 800 px and saved as JPEG with quality 80 or 75), and as a thumbnail (shorter side downscaled to 400 px or 300 px, JPEG with quality 80). The calibration is fitted on one half, and a score of 95 %, where the weaker "AI?" badge starts, flags at most 1 % of that half's real photos under web conditions (1280 px and 800 px). The "AI" badge starts at 98 %.

At the default threshold of 98 % (badge "AI"):

| | Original file | Web 1280 px | Web 800 px | Thumbnail 400 px | Thumbnail 300 px |
|---|---|---|---|---|---|
| AI images detected (OpenFake) | 72 % | 64 % | 58 % | 44 % | 43 % |
| AI images detected (Reddit) | 67 % | 64 % | 49 % | 47 % | 49 % |
| AI images detected (newer generators) | 86 % | 58 % | 48 % | 34 % | 31 % |
| real photos flagged (all) | 0.3 % | 0.1 % | 0.1 % | 0 % | 0 % |
| real photos flagged (shorter side of 440 px or more) | 0.7 % | 0.3 % | 0.2 % | 0 % | 0 % |
| real photos flagged (photography subreddits) | 0.5 % | 0 % | 0 % | 0 % | 0 % |
| real photos flagged (DOCCI camera photos) | 1.9 % | 1.3 % | 0.6 % | 0 % | 0 % |
| YouTube thumbnails flagged | 0 % | 0 % | 0 % | 0 % | 0 % |
| paintings flagged (Cleveland Museum of Art) | 0 % | 0 % | 0 % | 0 % | 0 % |
| paintings flagged (WikiArt) | 0.7 % | 0.7 % | 0.7 % | 0 % | 0.7 % |
| charts flagged | 0 % | 0 % | 0 % | 0 % | 0 % |

From a score of 95 % on (badge "AI?" or "AI"):

| | Original file | Web 1280 px | Web 800 px | Thumbnail 400 px | Thumbnail 300 px |
|---|---|---|---|---|---|
| AI images detected (OpenFake) | 80 % | 74 % | 66 % | 56 % | 50 % |
| AI images detected (Reddit) | 76 % | 72 % | 62 % | 60 % | 61 % |
| AI images detected (newer generators) | 91 % | 71 % | 65 % | 46 % | 44 % |
| real photos flagged (all) | 1.2 % | 0.7 % | 0.2 % | 0.1 % | 0.1 % |
| real photos flagged (shorter side of 440 px or more) | 2.6 % | 1.6 % | 0.3 % | 0.3 % | 0.3 % |
| real photos flagged (photography subreddits) | 2.7 % | 2.1 % | 0.5 % | 0.5 % | 0 % |
| real photos flagged (DOCCI camera photos) | 6.3 % | 3.8 % | 0.6 % | 0.6 % | 1.3 % |
| YouTube thumbnails flagged | 0.3 % | 0 % | 0.3 % | 0 % | 0 % |
| paintings flagged (Cleveland Museum of Art) | 0 % | 0 % | 0 % | 0 % | 0 % |
| paintings flagged (WikiArt) | 8.6 % | 6.0 % | 3.3 % | 1.3 % | 2.0 % |
| charts flagged | 0 % | 0 % | 0 % | 0 % | 0 % |

Nearly all AI images of the measurement are large (1,085 of 1,088 have a shorter side of 440 px or more, the size the model looks at), but only 607 of the 1,453 measured photos are, so the rate for all photos is mostly a rate for small photos. The row for large photos compares like with like.

Modern real images are flagged more often than this mix suggests, because more than half of its photos are small. Of 3,353 modern real images (DOCCI, photography subreddits, news photos, WikiArt and the real images of ten spot-the-AI quizzes), 1.5 %, 1.1 % and 0.7 % get the "AI" badge (original file, 1280 px, 800 px) and 4.7 %, 3.1 % and 1.6 % one of the two badges.

An option starts the "AI?" badge at 80 % instead of 95 %. Without a metadata or watermark hit, it then also marks:

| | Original file | Web 1280 px | Web 800 px | Thumbnail 400 px | Thumbnail 300 px |
|---|---|---|---|---|---|
| AI images (OpenFake) | 4 % | 8 % | 12 % | 14 % | 16 % |
| AI images (Reddit) | 7 % | 8 % | 12 % | 13 % | 11 % |
| AI images (newer generators) | 0 % | 8 % | 13 % | 22 % | 18 % |
| real photos (all) | 2.3 % | 2.3 % | 1.5 % | 1.1 % | 1.4 % |
| real photos (shorter side of 440 px or more) | 4.0 % | 4.8 % | 2.5 % | 1.6 % | 2.5 % |
| paintings (WikiArt) | 9.9 % | 12.6 % | 6.0 % | 4.0 % | 2.0 % |
| WildAIGC-Bench V3, AI images | 21 % | 20 % | 19 % | 20 % | 16 % |
| WildAIGC-Bench V3, real photos | 10.0 % | 8.9 % | 4.4 % | 3.3 % | 5.0 % |

Together with the metadata and watermark checks, 85 %, 67 % and 59 % of the OpenFake images (original file, 1280 px, 800 px), 75 %, 72 % and 54 % of the Reddit images and 100 %, 78 % and 61 % of the images from newer generators get the "AI" badge. Including the "AI?" badge it is 90 %, 77 % and 67 %, 81 %, 78 % and 66 %, and 100 %, 83 % and 74 %. On thumbnails the checks add about 1 percentage point at most. They flag one real image, the Reddit photo described under SynthID. The 150 Gemini images are also template images of the Google SynthID check, so each of them is checked with templates built without it; the GPT-Image 2 images all have one output size (1254 × 1254).

On [WildAIGC-Bench](https://huggingface.co/datasets/yuzj1997yzj/WildAIGC-Bench) V3, 600 AI-generated or AI-edited images that circulated with news events and online claims and 638 real photos from news reporting, the model detects 20 % of the AI images as found, 15 % at 1280 px and 13 % at 800 px (27 %, 22 % and 15 % with the checks) and flags 1.6 %, 0.6 % and 0 % of the real photos. From 95 % on it is 33 %, 27 % and 19 % (38 %, 33 % and 22 % with the checks) and 4.1 %, 2.5 % and 0.9 %. These images are used for this measurement only, never for calibration, the threshold or choosing a model.

On 2,320 further images that are neither in the training data nor in this measurement (GPT-Image 2 and other OpenAI images from six Hugging Face datasets, Gemini and OpenAI images from Wikimedia Commons, further OpenFake test images, ImageNet and DOCCI photos), it detects 49 % and 38 % of the AI images under web conditions (1280 px and 800 px) and flags 0.2 % and 0.3 % of the photos; from 95 % on it is 64 % and 53 %, and 1.1 % and 0.5 %.

Saved as WebP instead (1280 px with quality 80, 800 px with quality 75 or 60, shorter edge 360 px with quality 80), 65 % of the measurement's AI images score 95 % or more (further images: 55 %), as do 0.6 % (0.9 %) of the photos and 3.2 % of the paintings. The add-on re-encodes lossy WebP files without transparency as JPEG with quality 89 before scoring them. Scored directly, WebP photos and paintings get much higher scores than the same images as JPEG (1.9 % and 1.7 % of the photos and 5.4 % of the paintings reach 95 %). The re-encoded files also separate AI images from photos better: for seven of the eight combinations of WebP setting and image set the AUC is higher (by up to 0.01).

Small images, measured on the 305 AI images, 463 photos and 151 WikiArt paintings of the test half with a shorter side of at least 440 px: downscaled to a shorter side of 300 or 400 px (JPEG 80), 44 % and 50 % of the AI images, no more than 0.2 % of the photos and 1.3 % of the paintings score 95 % or more. If the page offers a larger file, the add-on scores that file instead, reduced to 800 px and re-encoded as JPEG 80. With the 1280 px web version or the original as the larger file it is 62 % and 65 % of the AI images, 0.4 % of the photos and 3.3 % and 4.0 % of the paintings.

Other thresholds (web 1280 px, all AI images against real photos):

| Threshold | AI images detected | real photos flagged |
|---|---|---|
| 50 % | 89 % | 7.7 % |
| 70 % | 86 % | 4.7 % |
| 80 % ("AI?" as an option) | 84 % | 3.1 % |
| 90 % | 78 % | 1.5 % |
| 95 % ("AI?") | 72 % | 0.7 % |
| 97 % | 66 % | 0.4 % |
| **98 % (default)** | **60 %** | **0.1 %** |
| 99 % | 47 % | 0 % |

<a id="second-model"></a>**With the second model** (the default, "More quality"; the other numbers in this section are for the main model alone, "More performance", see [how-it-works.md](how-it-works.md#second-model)), share of images with the "AI" badge from the model score alone, original file / 1280 px / 800 px:

| Images | main model | both models |
|---|---|---|
| OpenFake, AI images (153) | 74 / 65 / 59 % | 94 / 89 / 85 % |
| Reddit, AI images (85) | 67 / 64 / 52 % | 84 / 85 / 75 % |
| newer generators (306) | 85 / 58 / 48 % | 87 / 73 / 69 % |
| WildAIGC-Bench V3, AI images (600) | 21 / 16 / 13 % | 42 / 38 / 30 % |
| ten spot-the-AI games, AI images (1,279) | 50 / 31 / 27 % | 68 / 60 / 54 % |
| of these: AI images among museum art (187) | 32 / 13 / 11 % | 26 / 18 / 14 % |
| photos of the measurement (1,453) | 0.3 / 0 / 0.1 % | 0.1 / 0.1 / 0.1 % |
| further web photos from LAION-Mobile and Unsplash (1,016) | 2.5 / 0.6 / 0.4 % | 0.5 / 0.4 / 0.2 % |
| WildAIGC-Bench V3, real photos (638) | 1.9 / 0.6 / 0 % | 0.3 / 0.3 / 0 % |
| ten spot-the-AI games, real images (1,493) | 2.2 / 1.3 / 1.1 % | 1.6 / 1.1 / 1.0 % |

The weights of the sum are fitted on the calibration half plus 1,071 further web photos, and its bias is set so that both models together flag at most half as many real calibration images as the main model alone, at 98 %, 95 % and 80 %. AI images made to look like museum art gain little. On 616 real graphics with text (116 screenshots of web pages, 200 photos with a meme caption, 200 with a news banner, 100 text cards; captions, banners and cards generated for this test), 5 as original files and 2 at 1280 px get the "AI" badge from both models, 7 and 5 from the main model alone; none of them is a screenshot or a text card. The second model was measured with 32-bit weights; quantized to 4 bits it detects 58.6 % instead of 59.0 % of the AI images at 1 % flagged real images, together with the main model (8,916 images at 1280 px).

Comparison with other local models under web conditions (1280 px and 800 px), AI images detected at exactly 1 % flagged photos:

| Model | AUC | AI images detected |
|---|---|---|
| **[Detectra fine-tuned on OpenFake](https://huggingface.co/s-gehring/detectra-openfake) (bundled)** | **0.97–0.98** | **75–77 %** |
| [Detectra v3](https://huggingface.co/TensorFold/detectra-v1) without fine-tuning (fp16) | 0.89–0.90 | 33–34 % |
| [fev v13](https://huggingface.co/angelhd25/ull-ai-image-detector) (fp32, 88 MB), see below | 0.90 | 37–39 % |
| Community Forensics (int8) | 0.85 | 23 % |
| Community Forensics without quantization (fp32, four times the size) | 0.89 | 25 % |
| [SigLIP detector](https://huggingface.co/Ateeqq/ai-vs-human-image-detector) (int8) | 0.71 | 8–9 % |
| SMOGY, ViT deepfake classifier | 0.55–0.62 | 0 % |
| [capcheck/ai-image-detection](https://huggingface.co/onnx-community/ai-image-detection-ONNX), [ai-image-detect-distilled](https://huggingface.co/onnx-community/ai-image-detect-distilled-ONNX) | 0.46–0.48 | 0–1 % |

The SigLIP detector often considers YouTube video thumbnails AI-generated, including those of well-known old music videos: the original PyTorch model outputs more than 99 % for 23 of 26 tested thumbnails, so it is not caused by quantization or preprocessing. At 1 % false positives on photos overall, it flags 2–4 % of YouTube thumbnails.

### Limitations

- The badge is a hint, not proof. The default threshold is tuned for few false positives; in exchange, about 45 % of the AI images without metadata or watermark get no "AI" badge under web conditions, and about 30 % get no badge at all. To catch more, lower the threshold in the settings and accept more false positives.
- The "AI?" badge is a weaker hint than the "AI" badge. At 1280 px it appears on 7 % of the measurement's AI images and on 1.3 % of the large photos, four times as many photos as the "AI" badge flags. Started at 80 %, it also marks another 8 % of the AI images and 4.8 % of the large photos, and among the news images of WildAIGC-Bench 20 % of the AI images and 8.9 % of the real photos. That option suits pages where a large share of the images is AI-generated.
- The model is weaker on the newest generators. Under web conditions (1280 px) 61 of 78 FLUX.2 images, 43 of 70 GPT-Image 2 images, 26 of 73 Qwen-Image 2.1 images and 46 of 85 Gemini images get the "AI" badge, and 69, 53, 32 and 63 score 95 % or more; Community Forensics found 14 to 18 % of these, but only 1 to 3 of the Gemini images. As original files it detects 86 %, so compression costs particularly much here. Gemini images are additionally found by the SynthID check.
- Up to 3 % of the heavily edited photos from photography subreddits, up to 4 % of the camera photos from DOCCI under web conditions and up to 1 % of the YouTube thumbnails get a badge, most of them "AI?". 3D renderings are not in the test set.
- The fine-tuning uses public domain artworks from the Met as negatives, mostly from before 1900. The paintings from the Cleveland Museum of Art are similar and are not flagged, WikiArt contains more modern and abstract art, and 3 to 6 % of it gets a badge under web conditions, most of it "AI?". Detectra, the base model, was itself trained with WikiArt paintings.
- The fine-tuning uses the OpenFake train split, COCO train, Met artworks and self-generated images, none of which appear in the measurement. The train split contains some of the newest generators measured here or their siblings (FLUX.2 dev and klein 4B, Qwen-Image, and 1,095 images from Nano Banana 2, which is Gemini 3.1 Flash Image), but other images and prompts. The self-generated images come from FLUX.2 klein, Qwen-Image 2.1 and Z-Image, also with other prompts. The measurement uses the test split with other generators and other photo sources (ImageNet and DOCCI instead of LAION and Pexels). The checkpoint was, however, selected based on this measurement (out of a few variants), so the numbers are slightly optimistic. On the independent images above it detects about as many.
- Compression and downscaling cost detection (AUC 0.99 as original files, 0.97–0.98 under web conditions, 0.95–0.97 as thumbnails). As thumbnails, 37 to 39 % of the AI images are detected, and about half score 95 % or more.
- Images that circulate on news sites and social media are much harder than the measurement's own AI images: the model detects a fifth of them as found and flags 1.6 % of the real news photos (see WildAIGC-Bench above).
- Calibration and measurement use separate images but the same sources; the threshold also uses the measured photos. Sites with a different image mix or their own compression may differ.

## Platform labels

The labels of pixiv, DeviantArt and Wikimedia Commons are set by uploaders and editors, so the add-on cannot be wrong about them, only the label can. None of the measured image sets comes from these platforms.

- **How often they occur:** 6 of 17 random recent pixiv works carry `aiType` 2. On DeviantArt, 47 of 64 works under the tag `dreamup` and 1 of 64 under `landscape` carry `isAiGenerated`.
- **Commons categories:** of 46 files from the categories for Midjourney, DALL-E, Stable Diffusion and ChatGPT, 38 are also in a category named "AI-generated …"; the other 8 are found through "Images generated by …" alone. All 70 categories that start with "Images generated by" name an AI generator. Of 12 recent files with the license tag `PD-algorithm`, 6 are in no AI category, among them an AI-restored photo, a diagram and a screenshot, so the tag does not count.
- **Checked on real pages** (Firefox with the built add-on, 2026-11-10): on pixiv a work with `aiType` 2 and all 7 visible works of the AI ranking got the label, a work with `aiType` 1 and the 8 visible works of the overall ranking did not; one request per page view. On DeviantArt all 19 checked works under `dreamup` and the work of a labeled deviation page got the label, none of 14 under `landscape`; no request. On Wikimedia a Commons file page of an AI image got the label without a request, the file page of the Mona Lisa did not, both AI images in view in the Wikipedia article "Stable Diffusion" got it and the painting in the article "Mona Lisa" did not; one request per article.

### Limitations

- Unlabeled AI works stay unlabeled and go through the other checks.
- DeviantArt works loaded after the page itself carry no label.
- pixiv and Commons labels depend on one request per page view; if it fails, the other checks decide and the work is asked again on the next page view.

## Metadata

Measured with a script over the 4,906 images of the model measurement and the 2,320 further images (see above), which keep the metadata of their source files. The metadata check flags 154 of the 300 AI images from OpenFake, 874 of the 1,678 further AI images, none of the 188 AI images from Reddit and none of the 4,460 real photos, paintings, charts and thumbnails.

- **Civitai:** the on-site generator writes the EXIF tag `Artist: ai`, which Civitai's own [media-metadata](https://github.com/civitai/media-metadata) reader uses as its marker. 62 of these AI images (GPT-Image 1.5, Z-Image, Illustrious and Sora 2 images generated on the site) have no other label.
- **Civitai on real pages** (Firefox with the built add-on, 2026-11-10, 34 images on 9 pages): the previews carry AI metadata in 7 images, the uploaded files that the add-on loads for them in 27.
- **ComfyUI:** the `prompt` graph is recognized by sampler, loader and text encoder nodes (not only `KSampler` and `SamplerCustom`), the `workflow` chunk by `last_node_id`, and the graph also in the EXIF user comment, where it is stored as UTF-16. Of the AI images, 4 have no other label.
- **Reve:** the EXIF field `Software: Reve.art` is on 4 of 30 images of one Hugging Face dataset ([Rapidata/Flux-2-pro_t2i_human_preference](https://huggingface.co/datasets/Rapidata/Flux-2-pro_t2i_human_preference)).
- **Recraft:** Recraft V4.1 writes the WebP chunk `CRFT` with an Ed25519 signature and `"signed_by": "recraft"`. It is on 2 of 6 Recraft V4.1 images of [Rapidata/text-to-image-human-feedback-benchmark](https://huggingface.co/datasets/Rapidata/text-to-image-human-feedback-benchmark) (5 of 996 shards); the other 4 carry no metadata. The 19 Recraft V2 and V3 images (2025) of another Rapidata dataset do not carry it.
- **Qwen-Image and Wan:** the AIGC label from Alibaba Cloud is an escaped JSON string (`"{\"Label\":\"1\", ...}"`). It is on the 3 PNG originals of Qwen-Image 2.0 Pro and 3.0 in the same Rapidata shards, in the XMP of 2 Qwen images on Wikimedia Commons and on 1 of 7 text-to-image originals from the Wan explore page (the other 6 carry the plain label); no other label is on them.
- **Grok:** the EXIF signature of Grok Imagine 2.0 has 172 base64 characters, older Grok images 236 to 1,004. It is on 4 of the 24 originals on x.ai pages (2026-12-02), 3 of them with 172 characters and no other label.
- **Microsoft:** the C2PA manifests of Bing Image Creator (September 2023 to March 2024) carry the action description `AI Generated Image` and, in 221 of 303 unique files, no IPTC source type. All 221 are on Wikimedia Commons (categories of images generated by Bing Image Creator and DALL-E 3, and images of the AI Art Generation Handbook) and have no other metadata label.
- **Claude:** the C2PA manifest from Anthropic's Files API carries the action `com.anthropic.claude.provided` and no IPTC source type. Both public sample files (a PNG and a JPEG, 800 × 800, from [c2paviewer.com](https://c2paviewer.com/articles/claude-api-c2pa-example)) are flagged; no other metadata check flags them.

- **Added in December 2026** (Samsung Galaxy AI marker, IPTC 2025.1 AI fields, credit lines of Google and Apple, Dreamina's C2PA manifest), checked on real files:
  - **Samsung:** found in both Galaxy AI edits of [pagedMark](https://github.com/doofzoff/pagedMark)'s calibration set (`genAIType` 8 in the `PEg_Info` trailer entry).
  - **IPTC 2025.1:** IPTC's reference image `IPTC-PhotometadataRef-Std2025.1.jpg` fills all four fields as XMP elements. The file itself is declared `softwareImage`, so the fields count only if no source type other than an AI one is present; with that declaration removed it is flagged.
  - **Credit lines:** a Google Photos edit from iOS (`photoshop:Credit="Edited with Google AI"`) and an Image Playground PNG (`<photoshop:Credit>Apple Image Playground</photoshop:Credit>`) from [remove-ai-watermarks](https://github.com/wiltodelta/remove-ai-watermarks)' fixtures are still flagged after their source type is removed. Some local Gemini files from Wikimedia Commons carry `Made with Google AI` also in IPTC-IIM. `Apple Photos Clean Up` is the value that Apple's PhotoImaging framework (iOS 18.2) writes into the same credit field, together with `compositeWithTrainedAlgorithmicMedia`.
  - **Dreamina:** a Seedream 5.0 Pro JPEG downloaded from Dreamina (same fixtures) carries `Dreamina/7.5.0` as claim generator and software agent and no IPTC source type; it is flagged. Three more JPEGs from Dreamina (Seedream 3.0, Seedream 3.1 and Nano Banana, September 2026, captures of the same project) carry `Dreamina/` without a version and are flagged too.
  - **False positives:** none of the new checks flags any of about 38,000 local images of the measurement, the SynthID, visible-mark and watermark sets, among them all real photos, paintings and thumbnails. The checks add about 3 % to the time of the metadata scan.
  - **Not added:** Reve's XMP `CreatorTool: reve.com`, described by other tools, because no real file with it was found.

## Videos

- **Metadata:** of 59 original exports of AI video generators (samples of [remove-ai-watermarks](https://github.com/wiltodelta/remove-ai-watermarks), December 2026), 45 are flagged. The other 14 carry no label that the add-on reads: 8 from Dreamina, 4 from Higgsfield, 1 from Kling and 1 from LTX 2.5.
- **False positives:** none found. Of 185 other MP4 and MOV files from 63 Hugging Face datasets (phones, action cameras, dashcams, drones and others), 4 are flagged, all of them ComfyUI exports from a dataset of AI videos.
- **Traffic:** 1 or 2 requests and 64 to 71 KB per file.
- **YouTube:** 11 of the 24 first search results for AI videos carry YouTube's label.
- **TikTok:** 8 of 17 videos that a dataset lists as AI-labeled show the label on their page.
- **Instagram:** checked logged out in Chrome with the built add-on (2026-12-18): a reel with the label got the badge in German, English and Japanese, two reels without it did not. On Facebook the logged-out reel page shows no label, and the logged-in view is not checked.
- **Sora logo:** found in 17 of 24 YouTube videos from searches for Sora videos (20 frames per video, read in Chrome as the add-on reads them). Of the other 7, one shows the logo too briefly, in 6 no logo was seen in a look at one frame each. No hit in 44 other YouTube videos (vlogs, football, nature, news, cooking, travel; 772 frames) and in 3,818 real images, where the highest score was 0.63; a hit needs 0.7 in two frames. The search takes about 0.1 s per frame.
- **Checked on real pages** (Chrome with the built add-on, 2026-12-12): a labeled YouTube video, a labeled Short and a labeled TikTok video got the badge. The videos opened after them, a video with only the dubbing notice and an unlabeled TikTok video did not.
- **AI score:** measured on YouTube and TikTok videos, read in Chrome as the add-on reads them (TikTok from files): how many reach the badge's value of 90 % ("AI?") or 97 % ("AI") at some position. No video of these sets was used for training. The limits of "More quality" were tightened until few of these real videos were marked, so its zeros are no independent measurement. The real videos were published before 2023, except the recent ones.

  | | More quality: 90 % / 97 % | More performance: 90 % / 97 % |
  |---|---|---|
  | AI videos on YouTube, first 24 seconds | 44 / 38 of 53 | 41 / 23 of 53 |
  | tutorials and other videos that only partly show AI footage, first 24 seconds | 21 / 13 of 51 | 23 / 13 of 51 |
  | AI videos on YouTube of 3 to 60 minutes, five sections each | 23 / 16 of 28 | 27 / 18 of 28 |
  | AI videos on TikTok | 57 / 46 of 77 | 54 / 35 of 77 |
  | real videos on YouTube, first 24 seconds | 0 / 0 of 86 | 1 / 0 of 86 |
  | real videos on YouTube of 3 to 60 minutes, five sections each | 0 / 0 of 51 | 0 / 0 of 51 |
  | recent real videos on YouTube (December 2026), 9 frames each | 0 / 0 of 47 | 0 / 0 of 47 |
  | real videos on TikTok | 0 / 0 of 317 | 4 / 1 of 317 |

  Cross validation over short clips of videos that the tested model was not trained on, mean of two runs: with "More quality" 57 % of 485 YouTube uploads with an AI label reach 90 % and 38 % reach 97 % ("More performance": 51 % and 26 %), and 12 of 8,779 real videos reach 90 % (41). Most of the real ones are heavily graded, such as music videos.

  With "More quality", half of the AI videos show at least 96 % after the first frame and 98 % after four frames, half of the real ones at most 4 % and 2 %. Music videos made of heavily graded AI footage with lyrics, typography and grain are recognized only in parts: in 12 films with the character Claudia, 30 % of the positions reach 90 %, from at most 5 % in six films to 93 % in two.
- **Load of the AI score** (whole browser while a 720p video plays, M4 Pro): in Firefox on WASM about 47 % of a CPU core with "More quality" and 10 % with "More performance", in Chrome on WebGPU about 7 % and 4 % of a core and 36 and 11 points more GPU utilization. A video frame takes about 1.4 s on WASM with "More quality" and 0.8 s with "More performance", on WebGPU 0.1 s with both; where the time limit applies, as on WASM, frames are scored further apart instead of costing more.
- **Battery on a phone** (Pixel 7 with a worn battery of 3,876 mAh, Firefox 162, 2026-12-28, 12 rounds of 20 images and 8 rounds of video frames, power above idle from the battery's own gauge): 100 images take 3.5 % (3.2–3.7) of the battery and about 6.6 s each with "More quality", 1.9 % (1.8–1.9) and about 4 s each with "More performance". While a video plays, the AI score takes 11 % (9–13) per hour with "More quality" and 3 % (2.5–3.5) with "More performance", without the playback itself.

### Limitations

- Many AI videos without a label or a visible mark get no warning, and AI scenes of a few seconds hardly change the value.
- Videos below 360p get no AI score.
- Uploads to video platforms are recompressed and lose their metadata.
- A C2PA manifest that names AI only for a part of the video (an ingredient) also counts, and so does a short AI clip with a logo in a longer video.
- Only the first 30 seconds of playback are searched for visible marks. The logos that Hailuo, Vidu, Veo and Kling 3.0 put into videos are not covered.

## SynthID watermark

### Google

Measured with `tools/synthid/crossval.py google --transforms`: both templates are built from two thirds of the 988 template images and tested on the remaining third, in turn for each third (z ≥ 8).

| | Gemini 3.1 Flash Image ([bigdatamark/synthid-research](https://huggingface.co/datasets/bigdatamark/synthid-research), 700 JPEGs, 2048 × 2048 as delivered by Gemini) | Nano Banana Pro and Gemini 3.1 Flash Image Preview ([aoxo/reverse-synthid](https://huggingface.co/datasets/aoxo/reverse-synthid), 288 PNGs, mostly 1408 × 768 and 2816 × 1536) |
|---|---|---|
| as delivered | 100 % | 100 % |
| downscaled to 50 % or 33 % | 100 % or 100 % | 98 % or 92 % |
| re-encoded as JPEG 90, without or with chroma subsampling (4:4:4 or 4:2:0) | 100 % or 99 % | 93 % or 77 % |
| re-encoded as WebP 80 or 75 | 92 % or 90 % | 32 % or 25 % |
| downscaled to 1280 px, JPEG 80 | 92 % | 49 % |
| downscaled to 800 px, JPEG 75 | 25 % | 0 % |
| downscaled to 60 % with bilinear filtering, like a screenshot | 100 % | 99 % |
| cropped to 95 % on all sides | 96 % | 92 % |
| cropped to a random 80 to 95 % at a random position | 96 % | 91 % |
| cropped to 1:1, 4:5, 16:9 or 9:16 | 99 % | 89 % |
| cropped to 1:1 (4:5 for square images) and downscaled to 1080 px, without or with JPEG 85 | 97 % or 87 % | 92 % or 42 % |
| cropped to 95 % on all sides, JPEG 85 | 84 % | 52 % |
| cropped to 95 % on all sides and downscaled to 50 % | 96 % | 29 % |

Crops are found by the crop search (z ≥ 8), which only runs for images that the model scores at 50 % or more; this costs 1 to 12 percentage points. Without the crop search, none of them is detected. Crops on all sides of downscaled images are only found where the result happens to match a known output size, as for the 2048 × 2048 images at 50 %.

Images that are not part of the templates:

| Images | as delivered | WebP 80 | 1280 px, JPEG 80 | 800 px, JPEG 75 |
|---|---|---|---|---|
| Nano Banana 2 from OpenFake (61) | 89 % | 52 % | 62 % | 5 % |
| Imagen 4 from OpenFake (391) | 16 % | 1 % | 6 % | 1 % |
| Imagen 3 from OpenFake (100) | 0 % | 0 % | 0 % | 0 % |

Of 222 Gemini, Imagen and Veo images collected on the web whose origin is documented by a Google C2PA manifest, IPTC metadata or a Google page, 46 % are detected as found and 48 % in browser screenshots (shown at up to 1000 × 700 CSS pixels, device pixel ratio 2 or 3). Re-encoded the way typical services do, 24 % are detected at 2048 px with JPEG 85, 12 % at 1024 px as JPEG like on Google's image servers, 11 % at 1280 px with JPEG 75 and at 1080 px with JPEG 80, 9 % as WebP 80, 2 % at 1000 px as WebP, and none of the 93 WebP versions that Google's blogs serve. Many of these images had already been cropped, downscaled or recompressed when they were posted. Of 223 of these images, the crop search raises the rate as found from 46 to 49 %, cropped to 90 % on all sides from 0 to 25 % and cropped to a square from 4 to 39 %.

False positives (every image as delivered, as WebP 80 and downscaled to 1280 or 800 px with JPEG 80 or 75): 1 of 49,621 real photos, paintings, charts and YouTube thumbnails (ImageNet, DOCCI, COCO, LAION, Pexels, OpenFake's Reddit photos, ChartQA, WikiArt, the Metropolitan Museum, the Cleveland Museum of Art and Google Arts & Culture), a 3302 × 4922 photo from a photography subreddit (z 48), possibly edited with Gemini. Otherwise the highest z-score of a real image was 7.7 (a 1080 × 1350 Reddit photo) and then 4.9, the standard deviation 1.0. Of 25,610 images from other generators (OpenFake's generators, GPT-Image 1.5 and 2, FLUX.2, Qwen-Image, Z-Image, Midjourney 7, Sora 2, Seedream 5, Illustrious and others), 6 trigger because they reproduce the brightness part of the Google pattern: 3 of 19 ERNIE-Image images (z 8.7 to 21.7) and 3 of 7 images from the FLUX fine-tune twbabeflux in OpenFake (z 8.3 to 10.5). No image from any other generator reached more than z 5.7. Three more images that OpenFake attributes to GPT-Image 1.5 triggered; they have exactly the resolution of Nano Banana Pro outputs (2752 × 1536 and 1696 × 2528) and are probably Gemini images.

The crop search, run on every image regardless of the model, flags none of 49,614 of these real images, each as delivered and at 1280 px with JPEG 80; the highest z-score was 7.1 (7,252 of these versions pass the model gate, highest 6.8). Of 4,277 images from other generators, it flags two in OpenFake: one attributed to Seedream 5.0 (900 × 1600, z 10.5) and the 1280 px version of one attributed to GPT-Image 1.5 (z 9.2). Both have the proportions of a Nano Banana Pro output cropped to 9:16 or 2:3 and are probably Gemini images as well. Fitted to the tail of the highest z-score per image (Gumbel and a generalized Pareto distribution above the 99th percentile, shifted to the slightly higher scores of images that pass the gate), the chance that a real image that the crop search checks reaches z 8 is about 5 in 10 million for the Google templates (at most 8 in 10 million, 95 % bootstrap bound).

### OpenAI

Measured with `tools/synthid/crossval.py`: the templates are built from two thirds of the images of every output size and tested on the remaining third (up to 60 images per size, z ≥ 8). 2,034 images with a verified watermark in 14 output sizes, up to 200 per size, from [winrisef/gpt-generated-image-collection](https://huggingface.co/datasets/winrisef/gpt-generated-image-collection).

| Output size (test images) | Original (PNG) | downscaled to 50 % / 33 % | JPEG 90, 4:4:4 / 4:2:0 | WebP 80 | 1280 px, JPEG 80 | 800 px, JPEG 75 |
|---|---|---|---|---|---|---|
| 1536 × 1024 (60) | 98 % | 97 % / 78 % | 98 % / 98 % | 68 % | 95 % | 10 % |
| 1024 × 1536 (60) | 95 % | 90 % / 67 % | 93 % / 93 % | 75 % | 90 % | 15 % |
| 1254 × 1254 (60) | 100 % | 88 % / 73 % | 98 % / 98 % | 73 % | 98 % | 63 % |
| 1448 × 1086 (60) | 97 % | 93 % / 82 % | 95 % / 95 % | 88 % | 93 % | 58 % |
| 1672 × 941 (60) | 100 % | 98 % / 82 % | 100 % / 100 % | 83 % | 98 % | 5 % |
| 1122 × 1402 (60) | 100 % | 100 % / 93 % | 100 % / 100 % | 93 % | 100 % | 78 % |
| 8 further sizes (258) | 98 % | 97 % / 83 % | 98 % / 98 % | 85 % | 96 % | 46 % |
| all 14 sizes (618) | 98 % | 96 % / 81 % | 98 % / 98 % | 82 % | 96 % | 42 % |

Crops, found by the crop search (z ≥ 8, only for images that the model scores at 50 % or more): 87 % cropped to 95 % on all sides, 86 % cropped to a random 80 to 95 %, 83 % cropped to 1:1, 4:5, 16:9 or 9:16, 87 % or 81 % cropped to 1:1 or 4:5 and downscaled to 1080 px without or with JPEG 85, 82 % cropped to 95 % with JPEG 85, and none cropped to 95 % and downscaled to 50 %. Without the crop search, none of them is detected. Built without the tested output size (`--leave-size-out`), the 618 test images give the same rates: 99 % original, 95 % at 50 %, 95 % at 1280 px with JPEG 80. The pattern therefore does not depend on the output size.

Independent images, none of them used for the template:

| Images | Original | downscaled to 33 % | 1280 px, JPEG 80 |
|---|---|---|---|
| GPT-Image 2 PNGs with a C2PA watermark assertion in 416 different output sizes (700 from the MLLM dataset [zr-zhang/MLLM-Generated-Image-Detection-Dataset](https://huggingface.co/datasets/zr-zhang/MLLM-Generated-Image-Detection-Dataset)) | 100 % | 99.9 % | 99.9 % |
| gpt-image-2, gpt-image-2.5-flare and gpt-image-2.5-sunburst at 1254 × 1254 (400, [bigdatamark/synthid-research](https://huggingface.co/datasets/bigdatamark/synthid-research)) | 100 % | 99 % | 100 % |
| Wikimedia Commons files with a C2PA watermark assertion (33, many edited afterwards) | 85 % | 79 % | 85 % |

The undetected Commons files are mostly screenshots and edited versions, where the pixels no longer carry the pattern. 3840 × 2160 files are found as well (z 24 to 163).

In an independent dataset ([Sarim-Hash/liars-dividend-GPT-image-2-photoreal](https://huggingface.co/datasets/Sarim-Hash/liars-dividend-GPT-image-2-photoreal), 100 images at 1024 × 1024 without C2PA), one image reaches z 117, apparently from ChatGPT. The other 99 do not trigger. No image at 1024 × 1024 with a verified watermark is known, so this size is not tested.

False positives: none of 16,221 images without an OpenAI watermark (8,016 real photos, paintings, charts and thumbnails and images from Gemini, GPT-Image 1 and 1.5, FLUX.2, Qwen-Image, Midjourney 7 and other generators, and 8,205 images from OpenFake, among them 1,281 from GPT-Image 1, 860 from DALL-E 3, 802 LAION and 698 Pexels photos). The highest z-score was 4.5, the standard deviation 1.0. Of 420 further OpenAI images from four Hugging Face datasets without C2PA evidence, 113 trigger, 112 of them GPT-Image 2 images from one dataset (112 of 120, mostly JPEGs at 900 × 1200); of the other three datasets 1 of 300 triggers. In OpenFake, 16 of 36 GPT-Image 2 images (mostly 1024 × 1536) and none of 80 GPT-Image 1.5 images trigger.

The crop search flags none of the 49,614 real images above and 2,741 images from other generators, each as delivered and at 1280 px with JPEG 80; the highest z-score was 7.0. The same tail fit gives about 7 in 10 million per checked image at z 8 (at most 2 in 1 million).

### Limitations

- This is a reconstruction from public sample images, not Google's decoder. Only images from Gemini 3 Pro Image (Nano Banana Pro), Gemini 3.1 Flash Image and GPT-Image 2 (ChatGPT and API) are tested, other models are unverified.
- OpenAI images are found less reliably after WebP compression (82 %), after downscaling to 33 % (81 %) and at 800 px with JPEG 75 (42 %). The OpenAI template comes from one source, and no image at 1024 × 1024 with a verified watermark is known, so that size is untested. OpenAI images from before May 2026 carry no SynthID.
- Crops are only found if they come from a known output size of Gemini or ChatGPT, along one axis at any scale or on all sides at the original scale (down to 75 % per side), and only if the model scores the image at 50 % or more. Crops of Imagen, Veo and older Gemini images are not found, and Nano Banana Pro crops saved as JPEG 85 are found only about half the time. Gemini images that are downscaled to 800 px and saved as JPEG are found a quarter of the time at most, and Nano Banana Pro images are mostly lost already as WebP and half of them at 1280 px with JPEG 80. Images from social networks are therefore often not detected; then the model takes over.
- Google's blogs serve WebP renditions, which erase the pattern. The add-on loads the original from `original_images/` instead, which works only where the rendition's file name is not shortened. Of 182 images on 15 posts about Nano Banana, Nano Banana Pro and Imagen 4, it finds the original of 91; SynthID or the C2PA metadata flag 34 images (5 without this), and 87 are flagged in total (80 without).
- Real photos edited with Gemini carry SynthID as well and are flagged, those edited with ChatGPT probably too.
- Some images from ERNIE-Image and FLUX fine-tunes reproduce the brightness part of Google's pattern and are then reported as Google SynthID.
- The Google templates are computed from the Hugging Face datasets [aoxo/reverse-synthid](https://huggingface.co/datasets/aoxo/reverse-synthid) (no license stated there) and [bigdatamark/synthid-research](https://huggingface.co/datasets/bigdatamark/synthid-research) (CC BY 4.0), the OpenAI templates from [winrisef/gpt-generated-image-collection](https://huggingface.co/datasets/winrisef/gpt-generated-image-collection) (MIT). For OpenAI, only images whose C2PA manifest records the watermark (`c2pa.watermarked.unbound`) count. All revisions are pinned; only averaged phases and weights are shipped, no images.

## Amazon Nova Canvas watermark

Measured with `tools/synthid/crossval.py amazon` on 75 Nova Canvas PNGs whose C2PA manifest names the model, from 10 GitHub repositories (512 × 512 to 1280 × 720): the template is built from nine repositories and tested on the images of the tenth, in turn for each repository (z ≥ 8).

| Nova Canvas images (75) | detected |
|---|---|
| originals (PNG) | 100 % |
| downscaled to 50 % or 33 % | 45 % or 0 % |
| JPEG 90 without or with chroma subsampling (4:4:4 or 4:2:0) | 93 % or 11 % |
| WebP 80 | 0 % |
| cropped to 95 % on all sides | 0 % |

The shipped template, applied to images from AWS blog posts that are not part of it: 57 of 58 PNGs from the Nova Canvas visual guide (all with seed 0, partly downscaled by the blog), all 13 PNGs from five other posts plus a virtual try-on result (z 11), none of 9 JPEGs with chroma subsampling.

False positives: none of 6,672 images without the Nova Canvas watermark (real photos from ImageNet, DOCCI, COCO and Reddit, YouTube thumbnails, paintings, charts, and images from Gemini, GPT-Image 1.5 and 2, FLUX.2, Qwen-Image, Z-Image, Midjourney 7 and other generators), nor any of 348 images from AWS posts and guides on Titan, among them 37 Titan images. The highest z-score was 4.9, the standard deviation 1.07.

### Limitations

- The signal sits close to the resolution limit of the original. Downscaling to a third, JPEG with chroma subsampling, WebP and cropping erase it, downscaling to half the size leaves about half detectable. In practice mostly unmodified PNGs from Nova Canvas are found. Unmodified Nova Canvas and Titan images also carry a C2PA manifest with `trainedAlgorithmicMedia`, which the metadata check reads first.
- 46 of the 75 template images come from one repository. Output sizes other than 512 × 512, 1024 × 576, 1024 × 768, 1024 × 1024 and 1280 × 720 are untested, Nova 2 Omni is unverified.
- The template images come from public GitHub repositories, pinned to commits in [`tools/synthid/amazon_sources.json`](../tools/synthid/amazon_sources.json); only images whose C2PA manifest from Amazon Bedrock names Nova Canvas count. Only averaged phases and weights are shipped, no images.

## Stable Diffusion, SDXL and FLUX watermark

Measured on 12 AI images (6 FLUX.2 Pro PNGs, 6 SDXL JPEGs) that the Python library `invisible-watermark` marked in the same way as the reference code:

| marked images (12 per variant) | detected |
|---|---|
| SDXL and FLUX payload, PNG | 10 of 12 each |
| SDXL and FLUX payload with red and blue swapped (diffusers before April 2024), PNG | 9 of 12 each |
| `StableDiffusionV1` or `SDV2`, PNG | 10 or 9 of 12 |
| any payload, JPEG 90 | 0 of 12 |

In the wild: 10 SDXL outputs among the 279 PNGs of the diffusers documentation images ([huggingface/documentation-images](https://huggingface.co/datasets/huggingface/documentation-images/tree/df6c7e6873499cfe63686cb4b6edb05d6f8a5755/diffusers), for example [`sdxl-double-prompt.png`](https://huggingface.co/datasets/huggingface/documentation-images/blob/df6c7e6873499cfe63686cb4b6edb05d6f8a5755/diffusers/sdxl-double-prompt.png) and [`with_cfg_callback.png`](https://huggingface.co/datasets/huggingface/documentation-images/blob/df6c7e6873499cfe63686cb4b6edb05d6f8a5755/diffusers/with_cfg_callback.png)), 46 to 48 of 48 bits matching; eight of them have red and blue swapped. Most other images there are grids, which break the bit order. SDXL on Amazon Bedrock and the v1 Stability API writes the same watermark: 26 of 36 distinct SDXL images with the Stability EXIF fields from 27 public GitHub repositories carry it (43 to 48 of 48 bits), plus 5 images whose metadata was removed. The misses are mostly 512 × 512 and 768 × 512 images from 2023. No hit in Wikimedia Commons' Stable Diffusion category (52 PNGs), the example images of the Stability, Black Forest Labs, CompVis and diffusers repositories, or seven datasets (FLUX.1.1 Pro and FLUX.2 Pro via API, SDXL, SD 1.4/2.1, FLUX.2 klein).

False positives: none of 9,090 images without this watermark (real photos from ImageNet, DOCCI, COCO and Reddit, YouTube thumbnails, paintings, charts, and images from FLUX.1.1 Pro, FLUX.2, Gemini, GPT-Image 1.5 and 2, Qwen-Image, Z-Image, Midjourney 7 and other generators).

### Limitations

- Only images that are still byte-identical to the generator output: JPEG compression, scaling, cropping and grids erase the watermark. Many front ends (A1111, ComfyUI, Forge) and the FLUX API do not write it.

## ByteDance tile pattern

Measured on 8 images with the pattern at the original size: 7 Jimeng PNGs (936 × 1664) and one Doubao PNG (2048 × 2048) from [pagedMark](https://github.com/doofzoff/pagedMark).

| condition | detected | correlation |
|---|---|---|
| as delivered | 8 of 8 | 0.86–0.89 |
| JPEG 90 or 80 | 8 of 8 | 0.70–0.74 |
| JPEG 70 | 4 of 8 | 0.41–0.51 |

False positives: none of 9,093 images large enough for the check (real photos, Kling, Amazon Nova, OpenFake and Reddit AI images and others); the highest correlation was 0.16. Seedream 3, 4.5 and 5.0 images from APIs and datasets and Doubao images downloaded without the visible label carry no pattern (0 of 67).

### Limitations

- Only images at the original size and position: scaling and cropping erase the pattern. Images need at least 24 whole tiles of 112 × 96 pixels.

## Visible Gemini logo

Measured with `tools/visible/eval.py`; a hit needs a correlation of at least 0.88.

Real images that carry the logo, labeled by eye: 12 of the 33 images in Wikimedia Commons' Nano Banana and Gemini categories (682 × 372 to 1264 × 843, mostly PNG) and 22 of the 188 AI images in OpenFake's Reddit test set (posts from AI subreddits, JPEG as downloaded, 572 × 1024 to 2816 × 1536).

| Real images with the logo | Commons (12) | Reddit (22) |
|---|---|---|
| as downloaded | 10 | 19 |
| JPEG 85 or WebP 80 | 10 | 19 |
| downscaled to 800 px width, JPEG 75 | 9 | 19 |
| downscaled to 50 %, JPEG 80 | 8 | 19 |
| downscaled to 33 %, JPEG 80 | 8 | 18 |
| cropped to 95 % on all sides | 0 | 0 |

The misses as downloaded: two logos on graffiti and across the edge of a sheet of paper (0.82 and 0.77), one on wet asphalt (0.82), and two Reddit images that were cropped or letterboxed after generation, so the logo is no longer where the layout puts it. The Google SynthID templates find 23 of the 32 of these images that are still available.

Synthetic test: the logo overlaid with the alpha maps and positions of GeminiWatermarkTool in five layouts on 200 AI images without it (100 each from the OpenFake test split and bigdatamark/synthid-research):

| Layout (logo, margin) | Original | JPEG 85 | WebP 80 | 800 px, JPEG 75 | 50 %, JPEG 80 | 33 %, JPEG 80 | Crop 95 % |
|---|---|---|---|---|---|---|---|
| older, 1024 × 1024 (48 px, 32 px) | 79 % | 78 % | 76 % | 76 % | 78 % | 75 % | 0 % |
| older, 2816 × 1536 (96 px, 64 px) | 74 % | 74 % | 74 % | 70 % | 71 % | 71 % | 0 % |
| newer, 1024 × 1024 (36 px, 71 px) | 58 % | 57 % | 56 % | 56 % | 52 % | 0 % | 0 % |
| newer, 1376 × 768 (48 px, 96 px) | 50 % | 50 % | 49 % | 50 % | 51 % | 46 % | 0 % |
| newer, 2816 × 1536 (96 px, 192 px) | 56 % | 55 % | 56 % | 52 % | 51 % | 52 % | 0 % |

The newer logo is fainter (α at most 0.37 instead of 0.51) and disappears more often in bright or busy corners. At 33 % the 36 px logo shrinks to 12 px, below the smallest size the check tries. Plain grayscale correlation without the blending model found 56 to 66 % of the older and 30 to 40 % of the newer layout (thresholds 0.85 to 0.9, 120 of these images) and 8 of the 12 Commons images.

False positives: none of 8,883 images without the logo, namely 4,458 real photos, paintings, charts and YouTube thumbnails (the model's test set and 642 photos from OpenFake) and 4,425 AI images, among them 732 Gemini images without the logo and images from GPT-Image 1.5, 2 and 2.5, FLUX.2, Qwen-Image, Z-Image, Midjourney 7, Sora 2 and Nova Canvas. The highest correlation was 0.84 for a round highlight 16 px wide in a Sora 2 image and 0.81 for a reflection in a COCO photo; small round highlights cause most high scores, which is why logos below 16 px are not searched.

The check takes about 3 ms per image in Node, independent of the resolution.

### Limitations

- The logo has to be where Gemini put it. Cropping, added borders and mirroring move it away from the corner. Downscaled copies are found down to a logo of 16 px, which is a 1024 × 1024 image downscaled to about 340 px (older layout) or 460 px (newer layout).
- On white or very bright corners the white logo leaves almost no trace, and on busy textures it drowns. Users can switch the logo off since August 2026, and removal tools such as GeminiWatermarkTool reverse the blending exactly.
- Every image with a white four-pointed star of this shape in this place is flagged, for example a pasted Gemini icon.
- The real test images come from two sources and are few (34); most carry the older layout.

## Visible Kling logo

Measured with `tools/visible/eval.py --logo kling`; a hit needs a correlation of at least 0.6.

Real images with the logo, labeled by eye and downloaded unchanged from Kling's servers:

- **2024, nyuuzyou (1,005):** text-to-image outputs from [nyuuzyou/klingai](https://huggingface.co/datasets/nyuuzyou/klingai) (CC0), one per user, July to December 2024, in seven output sizes of about one megapixel (1024 × 1024, 768 × 1344, 1344 × 768 and others).
- **2024, GitHub (18):** Kling images linked from seven other GitHub repositories, among them the newer model version 1.5 and output sizes the template was not built from (832 × 1248, 1280 × 720, 1080 × 1964).
- **current, GitHub (68):** free-tier outputs from 2026 linked from andreathar/Movies_Projects (65) and newmemomedo2018-afk/cgi-generator-mongo (3), eight output sizes from 896 × 992 to 4128 × 1024.

The templates are averaged from the first and the third set. With templates averaged from one half of each set, the other half scores the same (983 of 1,005 and 68 of 68).

| Real images with the logo | 2024, nyuuzyou (1,005) | 2024, GitHub (18) | current, GitHub (68) |
|---|---|---|---|
| as downloaded | 983 (97.8 %) | 17 | 68 |
| JPEG 85 | 970 (96.5 %) | 17 | 68 |
| WebP 80 | 971 (96.6 %) | 17 | 68 |
| downscaled to 800 px width, JPEG 75 | 964 (95.9 %) | 17 | 68 |
| downscaled to 50 %, JPEG 80 | 941 (93.6 %) | 17 | 68 |
| downscaled to 33 %, JPEG 80 | 893 (88.9 %) | 17 | 68 |
| cropped to 95 % on all sides | 0 | 0 | 0 |

The median correlation as downloaded is 0.97 for both layouts; current logos score 0.87 to 0.98. Most of the 22 missed 2024 images have the logo on a white or very bright background, where the white letters leave only a thin gray outline, the rest on busy or strongly colored ones. The missed GitHub image has a second watermark painted over the logo. The AIGC label in the metadata is present in 16 of the 68 current images and in none of the 1,023 with the 2024 layout.

Kling images without the logo: 1,627 images from the public explore pages of kling.ai (Kolors 1.5 to 3.0, 720 × 1280 to 3072 × 5440). 10 of them still show the current Kling logo, several of them visibly painted by the model itself, with a different symbol or misspelled as "KiingAI" or "KingAi". The check finds 9 of these 10 (0.64 to 0.94); the tenth, a logo away from the usual position, scores 0.52. The other 1,617 score at most 0.39.

False positives: none of 10,534 images without the logo, namely the 8,917 images of the Gemini logo test (the 8,883 images without the Gemini logo and the 34 with it) and the 1,617 Kling images without a logo. The highest correlation was 0.40 for a GPT-Image 1.5 image, and 0.42 after downscaling all of them to 33 % with JPEG 80. White text of 20 other names written into the same place in 60 photos and AI images ("Hailuo AI", "Jimeng AI", "Midjourney", "Getty Images", "豆包AI生成" and others, in four fonts) scores at most 0.43 in either layout; only the word "KlingAI" without the symbol reaches 0.61.

The check takes 2.5 to 5.3 ms per image in Node, depending on the size of the logo.

### Limitations

- The logo has to be where Kling put it, in the proportions of the original output. Cropping, added borders and mirroring move it away. Logos narrower than 24 px are not searched, which for the 2024 layout means images whose long side is below about 270 px.
- On white or very bright corners the white logo leaves almost no trace. Images from paid plans carry no logo.
- Logos with a model version such as "KLING AI 1.6", "可灵AI 2.1" or "KlingAI 3.0 Omni" are not covered; the GitHub sets contain too few examples per variant to measure positions. The label "可灵AI 3.0" of the Chinese site is checked with the [further visible marks](#further-visible-marks).
- Every image with this logo in this place is flagged, also a copy that a model painted into an image.
- The current layout is measured on 68 images from two GitHub repositories, most of them from a single project.

## Further visible marks

Measured with `tools/visible/eval.py --logo marks` (and `--logo dalle` for the DALL·E 2 bar); a hit needs a correlation of at least 0.6 for the Chinese labels and Meta AI, 0.65 for the current Grok marks, 0.7 for Bing and 0.8 for the 2024 Grok mark.

Real images with the mark, labeled by eye:

- **Doubao (13), Jimeng (7), Qwen (21), Kling "可灵AI 3.0" (4):** sample outputs in [NanmiCoder/OpenNoMark](https://github.com/NanmiCoder/OpenNoMark), in two output sizes each for Doubao and Qwen.
- **Grok "GROK xAI" (247):** Aurora outputs from January 2025 in [Rapidata/xAI_Aurora_t2i_human_preferences](https://huggingface.co/datasets/Rapidata/xAI_Aurora_t2i_human_preferences), 1024 × 768.
- **Grok "⊘ Grok" (5) and "GROK" with a slash (2):** public domain images on Wikimedia Commons and viral images from [WildAIGC-Bench](https://github.com/yuzj1997yzj/WildAIGC-Bench).

The Doubao and Jimeng templates come from alpha maps and are independent of these images. The others are averaged from them; left out of the average, each image still scores 0.97 or more for Kling, 0.83 or more for "⊘ Grok", 0.88 for "GROK" and a median of 0.96 for Qwen (minimum 0.57).

| Real images with the mark | Doubao (13) | Jimeng (7) | Qwen (21) | Kling (4) | GROK xAI (247) | ⊘ Grok (5) | GROK (2) |
|---|---|---|---|---|---|---|---|
| as downloaded | 12 | 7 | 21 | 4 | 221 (89.5 %) | 5 | 2 |
| JPEG 85 | 12 | 7 | 21 | 4 | 216 (87.4 %) | 5 | 2 |
| WebP 80 | 12 | 7 | 21 | 4 | 214 (86.6 %) | 5 | 2 |
| downscaled to 800 px width, JPEG 75 | 12 | 7 | 21 | 4 | 209 (84.6 %) | 5 | 2 |
| downscaled to 50 %, JPEG 80 | 12 | 6 | 21 | 4 | 194 (78.5 %) | 5 | 2 |
| downscaled to 33 %, JPEG 80 | 12 | 6 | 20 | 4 | 169 (68.4 %) | 4 | 2 |
| cropped to 95 % on all sides | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

Missed marks sit on bright backgrounds, where the white text leaves little contrast; this hits Grok's small mark on Aurora's often bright scenes most. Of the 406 WildAIGC images, the check finds 5 Grok images (3 of them in the templates) and nothing else; it misses a screenshot of a Grok image and a very faint mark. Images with one provider's mark score at most 0.44 for the templates of the other providers, and the 1,091 Kling images of the Kling logo test at most 0.56.

False positives: none of 10,432 images without these marks (the images of the Kling logo test without duplicates and without 8 Aurora images, all of which carry the Grok mark and are found), as downloaded and after downscaling to 50 % with JPEG 80. The highest correlations are 0.52 for the Chinese labels, 0.53 for the current Grok marks and 0.70 for the 2024 Grok mark.

Those seven marks together take about 9 times as long as the Kling check, mostly for the Grok scan.

### Bing Image Creator, Meta AI and the DALL·E 2 bar

- **Bing Image Creator (the "b" in the bottom left corner, 1,024 × 1,024):** 9 images on Wikimedia Commons (public domain, CC0 and CC BY-SA) form the template. 41 further images with the mark, labeled by eye among the 3,465 DALL·E 3 images of [ProGamerGov/dalle-3-reddit-dataset](https://huggingface.co/datasets/ProGamerGov/dalle-3-reddit-dataset), are the test set: the check finds 33 of them (80 %) as downloaded, after downscaling to 1,280 px with JPEG 80 and to 800 px with JPEG 75. It misses marks on bright or busy backgrounds and a second, stylized variant of the "b" (3 images). Left out of the average, 8 of the 9 Commons images still score 0.87 or more.
- **Meta AI (the words "Meta AI" with its symbol, bottom right):** 4 images from 2025 on Wikimedia Commons (public domain and CC0). The average of the other three finds 3 of them with 0.72 to 0.88; the fourth, at 1,792 px, scores 0.42.
- **DALL·E 2 (the bar of five colored squares, 105 × 20 px at a width of 1,024, in the bottom right corner):** a check of the five colors instead of a correlation, since the squares are opaque and always the same. It finds both images on Wikimedia Commons (public domain and CC BY-SA 4.0) whose edge is untouched, both with 1.0 as downloaded, 0.90 and 0.93 after downscaling to 1,280 px with JPEG 80 and 0.86 and 0.83 after 800 px with JPEG 75. A crop that cuts off the bar is missed.

False positives: none of 12,454 images without these marks (7,226 images of the photo, art, chart, COCO, Reddit and YouTube sets, 1,804 Kling images without the logo and Odd One Out images, and the 3,424 Reddit DALL·E 3 images without the mark), as downloaded and under both web conditions. The highest correlations are 0.61 for Bing and 0.34 for Meta AI; the highest bar score is below zero. With all three, the visible check takes 2 to 5 ms (4 to 7 %) longer per image in Node.

### Limitations

- The test sets are small: 4 to 21 images per Chinese label, most from a single source, 7 images of the two older Grok marks, 4 of Meta AI and 2 of the DALL·E 2 bar. Almost all Bing test images come from one dataset in one size.
- The Chinese labels have to be in the size and place that GB 45438-2025 makes the providers use; cropping and added borders move them away. Other providers (Yuanbao, Baidu and others) and Kling's labels with other versions are not covered.
- Grok's marks are searched only between 4 % and 10 % of the long side, which covers originals with a long side of about 660 to 1,650 px (890 to 2,200 px for the 2024 mark). Marks narrower than 20 px are not searched.
- Every image with such a mark in this place is flagged, also a copy that a model painted into an image.

## Tested and not included

- **Ensembles with other models** (Detectra v3, [CommunityForensics-DeepfakeDet-ViT](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT), [ai-vs-human-SigLIP-ONNX](https://huggingface.co/neilxxx/ai-vs-human-SigLIP-ONNX)): on top of the fine-tuned model, these models, alone or together, add no hits at the same false positive rate, but cost 0.7 s per image each (155 MB together).
- **WikiArt paintings as negatives:** a version fine-tuned with 4,500 WikiArt paintings instead of the Met artworks detected 2 to 3 percentage points more AI images under web conditions and flagged only 0.7 % of WikiArt paintings, but 9 to 14 % of the paintings from the Cleveland Museum of Art. It had learned WikiArt rather than paintings in general, and WikiArt's images are not licensed for training. Met images sampled from the whole collection instead of contiguous parts of it, and an average of the weights of both runs, detected no more AI images at 1 % flagged photos.
- **synthid-research images in training:** 813 images whose prompt number (in the file name) is not among the 415 prompts of the measured images. The model learned the style of the dataset, which uses the same prompts and settings for every generator: it detected 85 % instead of about 30 % of the measured synthid-research images, but not more of other images from these generators, and 8 percentage points fewer from OpenFake and Reddit.
- **Only the newest generators' images in the 15 OpenFake files**, without the rows from further files: 4 to 8 percentage points fewer AI images detected at 1 % flagged photos under web conditions.
- **Other weight formats:** 4-bit weights (block size 16, 19 MB) detect 3 to 4 percentage points fewer AI images under web conditions at 1 % flagged photos. fp16 (44 MB) detects as many as the shipped 8-bit weights (30 MB).
- **Five crops per image** (measured with the WikiArt version): center and four corners of the image downscaled to 640 px on the short side, taking the highest score. Under web conditions this detects 1 to 5 percentage points more AI images, but takes five times the compute and flags more camera photos (DOCCI up to 7 %) and edited subreddit photos (up to 5 %).
- **fev v13** ([angelhd25/ull-ai-image-detector](https://huggingface.co/angelhd25/ull-ai-image-detector), MIT), like Detectra a fine-tune of the Community Forensics ViT-S for a browser add-on: alone it detects 37–39 % of AI images under web conditions, but flags 7 % of paintings. In an ensemble with Detectra v3 it added no hits at no more than 5 % flagged paintings, but costs 88 MB and 0.7 s per image. It was also partly trained on the OpenFake validation split (CC BY-NC 4.0), whose generators and photo sources do not appear in the test split used here.
- **Other detectors from Hugging Face** (capcheck/ai-image-detection, ai-image-detect-distilled, SMOGY and others): many are trained on small datasets like CIFAKE and separate AI images under web conditions hardly or not at all better than chance (AUC 0.46 to 0.62). Larger models like SwinV2-Large detectors or SigLIP-DINOv2 ensembles would be too big for the add-on at 200 MB to 2 GB.
- **Amazon Titan Image Generator watermark:** Titan images (G1 and G1 v2, 35 images with C2PA from 12 GitHub repositories and 37 from an AWS blog post) share a phase pattern only when they were generated with the same seed (0 and 42 are common defaults). Images with random seeds from other repositories show none (z ≈ 0), so no fixed template is possible. Unmodified Titan images are recognized by their C2PA manifest.
- **Other visible marks:** Meta AI has shown no visible mark since Muse Image (July 2026), and there are no public examples of its older "Imagined with AI" label. Samsung Galaxy AI marks come with localized text, Hailuo (MiniMax) and Vidu mark only videos, and Grok's paid plans and API add no mark. For Samsung, Tencent Yuanbao (two variants with one or four examples each), Microsoft Copilot ("Made with AI") and the older Meta label no real examples were found to measure positions and false positives. Google Pixel and Photos edits, Adobe Firefly, Ideogram, Leonardo, Craiyon and Apple Image Playground add no visible mark to their images.
- **SynthID in videos:** original Veo files carry the same fixed pattern as Gemini images, but weaker. The shipped template finds it in 2 % of 56 Veo 3 and 3.1 files from one frame and in 43 % from 16 frames together. Recompression removes it: 7 % at H.264 CRF 23, none at CRF 30, and no trace in 47 YouTube videos from searches for Veo 3.
- **Stability AI on Amazon Bedrock:** the newer models (SD3 Large, SD3.5 Large, Stable Image Ultra) write no `invisible-watermark` and show no fixed phase pattern in 434 PNGs from 61 GitHub repositories and 23 PNGs from AWS blog posts. Only the SDXL outputs among them carry the SDXL watermark and the EXIF fields of the Stability API.
