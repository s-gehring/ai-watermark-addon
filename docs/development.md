# Development

Requirements: Node 22 and Firefox. The Chrome tests download Chrome for Testing themselves. Python 3 only for the tools below.

The evaluation, training and template tools download third-party datasets and YouTube thumbnails for local use. They are not part of this repository; their own licenses and terms apply to you when you run the tools.

```bash
npm ci
npm run fetch-model   # downloads both models to vendor/models/ and verifies their SHA-256
npm run build         # builds to dist/firefox and dist/chrome (--target=firefox or --target=chrome for one)
npm start             # starts Firefox with the add-on (web-ext run)
npm run start:chrome  # starts Chrome with the add-on
```

| Command | Purpose |
|---|---|
| `npm run watch` | rebuild on changes |
| `npm test` | unit tests (Vitest) |
| `npm run test:e2e` | builds and tests the add-on in headless Firefox (Selenium/geckodriver), then in headless Chrome for Testing (chromedriver); `E2E_BROWSER=chrome npx vitest run test/e2e` runs only Chrome |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | `web-ext lint` on `dist/firefox`, fails on warnings |
| `npm run package` | creates the Firefox and the Chrome ZIP in `web-ext-artifacts/` |

## Release

Release Firefox only installs add-ons signed by Mozilla. Without a signature, `dist/firefox` can be loaded temporarily via `about:debugging` → "This Firefox" → "Load Temporary Add-on…" (pick `dist/firefox/manifest.json`), or permanently in Firefox Developer Edition or Nightly with `xpinstall.signatures.required = false`. Chrome loads `dist/chrome` via `chrome://extensions` → "Developer mode" → "Load unpacked".

Releases are listed on addons.mozilla.org (AMO) and the Chrome Web Store and also published as GitHub releases by [`.github/workflows/release.yml`](../.github/workflows/release.yml) and [`.github/workflows/publish.yml`](../.github/workflows/publish.yml). To release:

1. Raise `version` in `package.json`, write the release notes into [`RELEASE_NOTES.md`](../RELEASE_NOTES.md) and merge the change into `main`.
2. Tag the merge commit and push the tag:

   ```bash
   git tag v0.2.0 origin/main
   ```

   ```bash
   git push origin v0.2.0
   ```

The release workflow tests and lints the build and uploads it to AMO together with the source code and the listing: name and summary from `src/_locales`, the description from [`store/description.<locale>.md`](../store), homepage and support URL from [`store/listing.json`](../store/listing.json), categories and license from [`amo-metadata.json`](../amo-metadata.json). If `store/listing.json` or the README screenshot changed since the previous tag, it also replaces the screenshots on AMO; if that step fails, the release goes on and the step shows the error. The release notes on AMO come from `RELEASE_NOTES.md` if it changed since the previous tag, otherwise they list the subjects of all commits since then, without PR numbers and without the `Release x.y.z` commit. The workflow then creates a draft GitHub release with the same notes and attaches the Chrome ZIP. A second job uploads this ZIP with [`scripts/cws.mjs`](../scripts/cws.mjs) to the Chrome Web Store and submits it for review. The store takes no new version while another one is in review; re-run the job once that review is done.

Every night the publish workflow looks for draft releases; without one it stops there. For each draft it asks the stores only about the files still missing. It attaches the signed `.xpi` once AMO approves the version and the `.crx` signed by Google once the Chrome Web Store publishes it. With both attached, it publishes the release and marks the highest published release as latest. To check right away, start the publish workflow by hand under Actions → Publish → "Run workflow". If a store will not publish a version (AMO disables it, the Chrome Web Store rejects it, or a newer version took its place) and a newer release exists, the workflow deletes the draft release and keeps the tag. Without a newer release, the workflow fails until the draft release is deleted.

Firefox updates the add-on through AMO, also when it was installed from the `.xpi` of a GitHub release. Chrome updates it through the Chrome Web Store, but not a copy loaded from the ZIP.

The Chrome Web Store has no API for the listing. When `store/` or the README screenshot changed, the release workflow renders the listing (descriptions as plain text, 1280×800 screenshots, URLs) into the artifact `chrome-web-store-listing` of its run; copy it into the developer dashboard. `node scripts/listing.mjs chrome <dir>` renders the same locally.

The Chrome Web Store steps need a one-time setup:

1. Register as a Chrome Web Store developer, upload the first Chrome ZIP in the developer dashboard and fill in the store listing and the privacy tab. The API cannot create the item.
2. In a Google Cloud project, enable the Chrome Web Store API, create a service account without roles and a JSON key for it, and add the service account's email in the developer dashboard under Publisher → Settings.
3. Under Settings → Secrets and variables → Actions, store the JSON key as the secret `CWS_SERVICE_ACCOUNT_KEY`, the publisher ID (same page) as the variable `CWS_PUBLISHER_ID` and the item ID as the variable `CWS_EXTENSION_ID`.

The package is about 128 MB (both models, the WASM runtimes for WASM and WebGPU and SynthID templates), below the AMO limit of 200 MB.

## Evaluate or swap the model

```bash
python3 -m venv .venv && .venv/bin/pip install pyarrow fsspec aiohttp huggingface_hub pillow
.venv/bin/python tools/eval/fetch_samples.py
npm run eval -- bundled --calibrate --per-generator
npm run eval -- extra   # the main model together with the second one
npm run eval -- all
npm run eval -- members --members=detectra-openfake,angelhd25/ull-ai-image-detector   # fit and measure any combination
```

`fetch_samples.py` reads only single Parquet row groups from OpenFake, COCO, ChartQA and WikiArt and 600 files from bigdatamark/synthid-research, plus 600 YouTube thumbnails from `i.ytimg.com` and 300 paintings from the Cleveland Museum of Art API (about 5 GB download instead of the full datasets, 3.3 GB on disk). It also downloads the 1,238 images of [WildAIGC-Bench](https://huggingface.co/datasets/yuzj1997yzj/WildAIGC-Bench) V3 (0.5 GB, `--only-wild` for these alone) to `tools/eval/.cache/heldout/wild/`. Their rights stay with third parties, so they are for local measurement only. Test data and raw scores always live in the main checkout under `tools/eval/.cache/`, even when the scripts run in a git worktree, so they survive deleting the worktree.

`npm run eval` stores the raw scores per model in `tools/eval/.cache/scores/`; later runs only score new images. For the bundled model it also scores the extra views of the `cascade` in `model.json` for the images whose score falls in its band, and runs the metadata and watermark checks of the add-on on the test half (cached in `scores/checks-*.json`). It also reports how many images the weaker badge marks: a score from `possibleThreshold` or, with the option, `possibleThresholdLow` in `model.json` up to the threshold without a hit of these checks. Every group under `tools/eval/.cache/heldout/` is reported separately and never enters the calibration or the threshold. The 150 Gemini images of the measurement are also template images of the Google SynthID check; `tools/synthid/crossval.py google --save-folds` builds templates without each third of the template images, and `npm run eval` then checks every such image with the templates that were built without it. `--calibrate` uses the calibration half to choose the weighting of several bundled models (as many detected AI images as possible at no more than 5 % flagged paintings), fits Platt scaling and picks the threshold for 1 % flagged photos under web conditions. The resulting values go into [`model.json`](../model.json) (`calibration`, `threshold`). When the calibration changes, the add-on resets a user-chosen threshold to the new default, because the percentages mean something else afterwards.

## Train the model

Needs a CUDA GPU with 12 GB (measured on an RTX 4070 Ti) and about 130 GB of disk space.

```bash
.venv/bin/pip install torch timm safetensors pyarrow pillow numpy huggingface_hub onnx onnxruntime
.venv/bin/python tools/train/fetch_data.py   # Detectra weights, 16 OpenFake files, single rows from 319 more and negatives to tools/train/.cache/
.venv/bin/python tools/train/train.py --name full   # 3 epochs, about 1 h
.venv/bin/python tools/train/export_onnx.py tools/train/.cache/runs/full/epoch3.safetensors tools/train/.cache/exported.onnx
.venv/bin/python tools/train/speed_up_onnx.py --main tools/train/.cache/exported.onnx vendor/models/detectra-openfake/model.onnx   # faster on WebGPU, same results
```

The datasets are pinned to fixed revisions. The rows taken from the other OpenFake files are listed in [`openfake_rows.json`](../tools/train/openfake_rows.json); `fetch_data.py` reads only the pages of the image column that hold them (about 16 GB). Self-generated images are not downloaded; `train.py` adds Parquet files from `selfgen/` in the data folder when it exists. The last of the 16 OpenFake files is held out; `train.py` prints AUC and the detection rate at 1 % false positives on it after every epoch.

Training is not bit-for-bit reproducible. After a new run, set `IMAGE_OFFSET` and `VIDEO_OFFSET` in `speed_up_onnx.py` to the mean shift of the logits between its input and its output, put the SHA-256 and the `selfTestLogit` it prints into `model.json`, check with `node tools/eval/webgpu-parity.mjs <image folder>` on a machine with WebGPU (opens a visible Firefox) that WebGPU and WASM flip no verdict, upload the model together with [`tools/train/MODEL_CARD.md`](../tools/train/MODEL_CARD.md) as `README.md` to the Hugging Face repository, update `revision` in `model.json`, and run `npm run eval -- bundled --calibrate` for the new calibration.

The weights are trained on OpenFake, which is licensed under CC BY-NC 4.0, so they are published under the same license (see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)).

## Rebuild or check the SynthID templates

```bash
.venv/bin/pip install numpy pillow pyarrow fsspec aiohttp huggingface_hub
.venv/bin/python tools/synthid/build_templates.py   # 988 Gemini, 2,034 OpenAI and 75 Nova Canvas images (about 8 GB) -> src/background/synthid-templates/, synthid.json
.venv/bin/python tools/synthid/build_templates.py openai   # only the OpenAI templates, from the files pinned in tools/synthid/openai_sources.json
.venv/bin/python tools/synthid/build_templates.py amazon   # only the Nova Canvas template, from the GitHub commits in tools/synthid/amazon_sources.json
.venv/bin/python tools/synthid/crossval.py --transforms   # Google: templates from two thirds of the images, test on the remaining third; OpenAI: templates from two thirds of the images of every output size, test on the remaining third (--leave-size-out also without the tested size); Amazon: leave one repository out
.venv/bin/python tools/synthid/fetch_openfake.py    # test images to tools/synthid/.cache/openfake (about 9 GB download)
.venv/bin/python tools/synthid/eval.py --transforms tools/synthid/.cache/openfake/fake/nano-banana-pro
.venv/bin/python tools/synthid/eval.py tools/synthid/.cache/openfake/real/* tools/synthid/.cache/openfake/fake/*
.venv/bin/python tools/synthid/fetch_research.py   # second test dataset to tools/synthid/.cache/synthid-research (about 5 GB)
.venv/bin/python tools/synthid/eval.py tools/synthid/.cache/synthid-research/*/
.venv/bin/python tools/synthid/eval.py tools/synthid/.cache/openfake/real/*   # false positives on real photos
```

The thresholds are in [`synthid.json`](../synthid.json) (`threshold` per template).

## Rebuild or check the visible logo checks

Gemini:

```bash
.venv/bin/python tools/visible/gemini_logo.py build   # alpha map from GeminiWatermarkTool (pinned commit) -> src/background/gemini-logo.json
.venv/bin/python tools/visible/gemini_logo.py score path/to/image.png   # score and verdict per image
.venv/bin/python tools/visible/eval.py --transforms path/to/images-with-logo   # detection, also after re-encoding, downscaling and cropping
.venv/bin/python tools/visible/eval.py --apply --transforms --sample 100 tools/eval/.cache/samples/research/fake tools/eval/.cache/samples/core/fake   # logo overlaid in five Gemini layouts
.venv/bin/python tools/visible/eval.py tools/eval/.cache/samples/*/real   # false positives
```

Kling:

```bash
.venv/bin/python tools/visible/kling_logo.py build   # templates averaged from tools/visible/.cache/real/kling-2024 and kling-2026 -> src/background/kling-logo.json
.venv/bin/python tools/visible/kling_logo.py score path/to/image.png   # score per layout and verdict per image
.venv/bin/python tools/visible/eval.py --logo kling --transforms path/to/images-with-logo   # detection, also after re-encoding, downscaling and cropping
.venv/bin/python tools/visible/eval.py --logo kling tools/eval/.cache/samples/*/real   # false positives
```

Doubao, Jimeng, Qwen, Kling (Chinese) and Grok:

```bash
.venv/bin/python tools/visible/marks.py build   # alpha maps from remove-ai-watermarks (pinned commit) and averages of tools/visible/.cache/real/{qwen,kling-cjk,grok,grok-2024,grok-aurora} -> src/background/visible-marks.json
.venv/bin/python tools/visible/marks.py score path/to/image.png   # score per mark and verdict per image
.venv/bin/python tools/visible/eval.py --logo marks --transforms path/to/images-with-mark   # detection, also after re-encoding, downscaling and cropping
.venv/bin/python tools/visible/eval.py --logo marks tools/eval/.cache/samples/*/real   # false positives
```

Sora (videos only):

```bash
.venv/bin/python tools/visible/sora_logo.py   # template from two frames of a video in remove-ai-watermarks (pinned commit, needs ffmpeg) -> src/background/sora-logo.json
```

With `--logo marks`, `eval.py` reports the highest ratio of score to threshold over all marks, so a hit is a value of at least 1.

`build` needs the labeled images with the logo: `kling-2024` holds the images of [nyuuzyou/klingai](https://huggingface.co/datasets/nyuuzyou/klingai), `kling-2026` the current free-tier images listed in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md#kling-logo-templates). The labeled images of the further marks are listed in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md#further-visible-mark-templates). The thresholds are `THRESHOLD` in [`tools/visible/gemini_logo.py`](../tools/visible/gemini_logo.py) and [`tools/visible/kling_logo.py`](../tools/visible/kling_logo.py), `threshold` per mark in [`tools/visible/marks.py`](../tools/visible/marks.py) `GEMINI_THRESHOLD`, `KLING_THRESHOLD` and `MARK_THRESHOLDS` in [`src/background/visible-watermark.ts`](../src/background/visible-watermark.ts) and `SORA_THRESHOLD` in [`src/background/video-marks.ts`](../src/background/video-marks.ts).
