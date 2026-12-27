AI Watermark checks images on web pages for signs of AI generation and marks hits with a small badge. Hovering over a badge shows what was found.

**What it checks**
Every image whose shorter side is at least 200 px goes through up to three checks:

- **Metadata:** AI labels in C2PA content credentials, IPTC/XMP and the generation parameters that common image tools write into their files.
- **Watermarks:** invisible watermarks hidden in the pixels and visible logos that common AI image generators add to their output.
- **Model:** two image classifiers that estimate how likely an image is AI-generated.

Videos are checked for the AI labels of YouTube, TikTok, Instagram and Facebook, AI labels in their metadata and visible logos, and get an AI score while they play.

**How reliable is it?**
The model flags fewer than 1 % of real photos and catches more than half of all AI images as they appear on the web. Watermarks are found reliably in unedited images, but cropping and strong compression often remove them. Many platforms strip metadata on upload. Detailed numbers: https://github.com/s-gehring/ai-watermark-addon/blob/main/docs/accuracy.md

**License**
The code is MIT licensed. The bundled model weights are licensed under CC BY-NC 4.0 because they were trained on OpenFake, so the add-on may only be used and redistributed non-commercially.

Source code, issues and documentation: https://github.com/s-gehring/ai-watermark-addon
