import { describe, expect, it } from 'vitest';
import { detectAiMetadata } from '../../src/background/metadata';

const IPTC = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
const latin1 = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
const jpegWith = (segment: string) => latin1(`\xff\xd8\xff\xe1${segment}\xff\xdb...image data...\xff\xd9`);
const pngWith = (keyword: string, text: string) => latin1(`\x89PNG\r\n\x1a\n....tEXt${keyword}\x00${text}....IDAT....IEND`);

describe('detectAiMetadata', () => {
  it('detects the IPTC digital source type for generated media in XMP or C2PA', () => {
    const xmp = `<rdf:Description Iptc4xmpExt:DigitalSourceType="${IPTC}trainedAlgorithmicMedia"/>`;
    expect(detectAiMetadata(jpegWith(xmp))).toBe('ai-generated');
  });

  it('reports AI edits separately from fully generated images', () => {
    expect(detectAiMetadata(jpegWith(`${IPTC}compositeWithTrainedAlgorithmicMedia`))).toBe('ai-edited');
  });

  it('reports SynthID when a C2PA action declares the watermark', () => {
    const action = `factionkc2pa.editedkdescriptionx(Applied imperceptible SynthID watermark.qdigitalSourceTypexF${IPTC}trainedAlgorithmicMedia`;
    expect(detectAiMetadata(pngWith('caBX', `jumdc2pa${action}`))).toBe('synthid');
  });

  it('does not treat captions that mention SynthID as a watermark declaration', () => {
    expect(detectAiMetadata(jpegWith('<dc:description>How SynthID watermarks work</dc:description>'))).toBeNull();
  });

  it('ignores camera captures and images without metadata', () => {
    expect(detectAiMetadata(jpegWith(`${IPTC}digitalCapture`))).toBeNull();
    expect(detectAiMetadata(latin1('\xff\xd8\xff\xdb\x00\x43plain\xff\xd9'))).toBeNull();
  });

  it('detects Stable Diffusion parameters in PNG text chunks', () => {
    const params = 'a cat in a hat\nNegative prompt: blurry\nSteps: 30, Sampler: DPM++ 2M, CFG scale: 7';
    expect(detectAiMetadata(pngWith('parameters', params))).toBe('stable-diffusion');
  });

  it('detects Stable Diffusion parameters in UTF-16 EXIF user comments', () => {
    const comment = Buffer.from('Steps: 20, Sampler: Euler a, CFG scale: 7', 'utf16le').toString('latin1');
    expect(detectAiMetadata(jpegWith(`Exif\x00\x00UNICODE\x00${comment}`))).toBe('stable-diffusion');
  });

  it('detects ComfyUI, NovelAI and InvokeAI metadata', () => {
    expect(detectAiMetadata(pngWith('prompt', '{"3": {"class_type": "KSampler", "inputs": {}}}'))).toBe('comfyui');
    expect(detectAiMetadata(pngWith('Software', 'NovelAI'))).toBe('novelai');
    expect(detectAiMetadata(pngWith('invokeai_metadata', '{"model": "sdxl"}'))).toBe('invokeai');
  });

  it('detects the EXIF fields and the C2PA manifest written by the Stability AI API', () => {
    const exif = 'MM\x00*\x00\x00\x00\x08\x00\x06a cat in a hat\x00stability-diffusion\x00stability.ai\x00\x007Y+?H0sw#B004Kl8\x00';
    expect(detectAiMetadata(latin1(`\x89PNG\r\n\x1a\n....eXIf${exif}....IDAT....IEND`))).toBe('stability-ai');
    const manifest = 'jumdc2pa....claim_generatorx8Stability_ContentCredentials_Service/v0.1 c2pa-rs/0.31.3';
    expect(detectAiMetadata(pngWith('caBX', manifest))).toBe('stability-ai');
  });

  it('detects the EXIF signature written by Grok and the EXIF make written by Ideogram', () => {
    const signature = 'R4e3GBwF6cxj8ZhUQFpJt1MRd67IC/+'.repeat(10);
    expect(detectAiMetadata(jpegWith(`Exif\x00\x00II*\x00ASCII\x00\x00\x00Signature: ${signature}==\x00`))).toBe('grok');
    expect(detectAiMetadata(jpegWith(`Exif\x00\x00MM\x00*Signature: ${'Kq9xT2vB'.repeat(21)}Zx9=\x00`))).toBe('grok');
    expect(detectAiMetadata(jpegWith('Exif\x00\x00II*\x00\x00\x00\x00\x00Ideogram AI\x002025:11:16 11:28:42\x00'))).toBe('ideogram');
  });

  it('does not treat short signatures or captions naming Ideogram as generator metadata', () => {
    expect(detectAiMetadata(jpegWith('Exif\x00\x00II*\x00Signature: John Doe\x00'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<dc:description>Logo made with Ideogram AI tools</dc:description>'))).toBeNull();
  });

  it('does not treat a mention of Stability AI as its API metadata', () => {
    expect(detectAiMetadata(pngWith('Comment', 'Upscaled with stability.ai, model stability-diffusion'))).toBeNull();
  });

  it('detects the GB 45438 AIGC label in PNG text chunks, XMP and EXIF user comments', () => {
    const label = '{"Label":"1","ContentProducer":"kling","ProduceID":"SGP_PROD_ai_web_300000000123456"}';
    expect(detectAiMetadata(pngWith('AIGC', label))).toBe('aigc-label');
    const xmp = `<rdf:Description xmlns:TC260="http://www.tc260.org.cn/ns/AIGC/1.0/"><TC260:AIGC>${label.replaceAll('"', '&quot;')}</TC260:AIGC>`;
    expect(detectAiMetadata(jpegWith(xmp))).toBe('aigc-label');
    const comment = Buffer.from(`{"AIGC":${label}}`, 'utf16le').toString('latin1');
    expect(detectAiMetadata(jpegWith(`Exif\x00\x00UNICODE\x00${comment}`))).toBe('aigc-label');
  });

  it('detects the AIGC label that Alibaba Cloud writes as an escaped JSON string', () => {
    const escaped = '"{\\"Label\\":\\"1\\",\\n\\"ContentProducer\\":\\"001191330106MA2CFLDG4R10001\\",\\n\\"ProduceID\\":\\"R-6pVs\\"}"';
    expect(detectAiMetadata(pngWith('AIGC', escaped))).toBe('aigc-label');
    const xmp = `<rdf:Description xmlns:TC260="http://www.tc260.org.cn/ns/AIGC/1.0/" TC260:AIGC="${escaped.replaceAll('"', '&quot;')}"/>`;
    expect(detectAiMetadata(jpegWith(xmp))).toBe('aigc-label');
  });

  it('does not treat captions that mention AIGC as a label', () => {
    expect(detectAiMetadata(jpegWith('<dc:description>AIGC art, label: "1st place"</dc:description>'))).toBeNull();
  });

  it('detects ComfyUI graphs with custom samplers and workflow-only chunks', () => {
    const prompt = '{"7": {"inputs": {"seed": 1}, "class_type": "ClownsharKSampler_Beta", "_meta": {"title": "Sampler"}}}';
    expect(detectAiMetadata(pngWith('prompt', prompt))).toBe('comfyui');
    expect(detectAiMetadata(pngWith('prompt', '{"4": {"inputs": {}, "class_type": "UNETLoader"}}'))).toBe('comfyui');
    const workflow = '{"id": "b8437c87", "revision": 0, "last_node_id": 558, "last_link_id": 1069, "nodes": []}';
    expect(detectAiMetadata(pngWith('workflow', workflow))).toBe('comfyui');
  });

  it('detects ComfyUI graphs in UTF-16 EXIF user comments', () => {
    const graph = Buffer.from('{"23": {"class_type": "KSampler", "inputs": {}}}', 'utf16le').toString('latin1');
    expect(detectAiMetadata(jpegWith(`Exif\x00\x00UNICODE\x00${graph}`))).toBe('comfyui');
  });

  it('does not treat other JSON with a class_type key as a ComfyUI graph', () => {
    expect(detectAiMetadata(pngWith('Comment', '{"class_type": "Invoice", "inputs": {}}'))).toBeNull();
    expect(detectAiMetadata(pngWith('Comment', '{"last_node_id": 3}'))).toBeNull();
  });

  it('detects the EXIF artist written by the Civitai generator', () => {
    const uuid = '2d569de9-2123-456b-832c-83d04103880a';
    const exif = `Exif\x00\x00II*\x00\x08\x00\x00\x00\x02\x00\x31\x01\x02\x00\x25\x00\x00\x00\x26\x00\x00\x00\x3b\x01\x02\x00\x03\x00\x00\x00ai\x00\x00\x00\x00\x00\x00${uuid}\x00`;
    expect(detectAiMetadata(jpegWith(exif))).toBe('civitai');
  });

  it('does not treat other artists or the word "ai" in captions as the Civitai marker', () => {
    const artist = (name: string) => `Exif\x00\x00II*\x00\x08\x00\x00\x00\x01\x00\x3b\x01\x02\x00${String.fromCharCode(name.length + 1)}\x00\x00\x00${name}\x00\x00\x00\x00\x00`;
    expect(detectAiMetadata(jpegWith(artist('aiden')))).toBeNull();
    expect(detectAiMetadata(jpegWith(artist('Maist')))).toBeNull();
    expect(detectAiMetadata(jpegWith('<dc:creator>ai</dc:creator>'))).toBeNull();
  });

  it('detects the EXIF software written by Reve', () => {
    const exif = 'Exif\x00\x00II*\x00\x08\x00\x00\x00\x01\x00\x31\x01\x02\x00\x09\x00\x00\x00\x1a\x00\x00\x00\x00\x00\x00\x00Reve.art\x00';
    expect(detectAiMetadata(jpegWith(exif))).toBe('reve');
    expect(detectAiMetadata(jpegWith('<dc:description>Made after reading Reve.art</dc:description>'))).toBeNull();
  });

  it('detects the C2PA action written by the Anthropic Files API', () => {
    const manifest = 'jumdc2pa.actions.v2factionkc2pa.openedjparameters....com.anthropic.claude.providedjparametersx\x1ecom.anthropic.origin-confidencegunknownmsoftwareAgentdnamefClaude';
    expect(detectAiMetadata(pngWith('caBX', manifest))).toBe('claude');
    expect(detectAiMetadata(jpegWith(manifest))).toBe('claude');
  });

  it('does not treat other Anthropic strings or prose about the action as the Claude manifest', () => {
    expect(detectAiMetadata(pngWith('caBX', 'jumdc2pa..claim_generator_infodnameoAnthropic Files'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<dc:description>Claude provided this file</dc:description>'))).toBeNull();
  });

  it('detects the C2PA action description written by Bing Image Creator without an IPTC source type', () => {
    const manifest = 'jumdc2pa..actionsdwhent2023-12-23T22:29:36ZkdescriptionrAI Generated Imagefactionlc2pa.createdmsoftwareAgentrBing Image Creator..claim_generatorxMicrosoft_Responsible_AI/1.0';
    expect(detectAiMetadata(jpegWith(manifest))).toBe('microsoft');
  });

  it('does not treat captions with the words "AI Generated Image" as the Microsoft manifest', () => {
    expect(detectAiMetadata(jpegWith('<dc:description>AI Generated Image of a cat</dc:description>'))).toBeNull();
    expect(detectAiMetadata(pngWith('Description', 'AI Generated Image'))).toBeNull();
  });

  it('detects the signed WebP chunk written by Recraft', () => {
    const json = '{"signed_by": "recraft", "signature_b64": "j48li8DxAcYk==", "signing_algo": "Ed25519", "generation_timestamp": 1784115577}';
    const webp = `RIFF\x00\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00....CRFT${String.fromCharCode(json.length)}\x00\x00\x00${json}`;
    expect(detectAiMetadata(latin1(webp))).toBe('recraft');
    expect(detectAiMetadata(jpegWith('<dc:description>{"signed_by": "recraft"}</dc:description>'))).toBeNull();
  });

  // Real samples: the trailers of two Galaxy AI edits (pagedMark calibration set, data/calibration/samsung/, Apache-2.0).
  it('detects the Galaxy AI marker that Samsung appends after the image data', () => {
    const trailer = '\x00\x00\x91\x0d\x08\x00\x00\x00PEg_Info{"genImageVersion":"v1","connectorType":"srvg","genAIType":8}SEFHk\x00\x00\x00\x01\x00\x00\x00\x00\x00\x91\x0dM\x00\x00\x00M\x00\x00\x00\x18\x00\x00\x00SEFT';
    expect(detectAiMetadata(latin1(`\x89PNG\r\n\x1a\n....IDAT....IEND\xaeB\x60\x82${trailer}`))).toBe('samsung');
    const reEdit = 'PhotoEditor_Re_Edit_Data{"version":3,"filters":[],"genAIType":1,"tools":[]}SEFH';
    expect(detectAiMetadata(latin1(`\xff\xd8\xff\xdb...image data...\xff\xd9${reEdit}`))).toBe('samsung');
  });

  it('detects the Galaxy AI marker only within 16384 bytes of its keyword', () => {
    const trailer = (text: string) => latin1(`\xff\xd8\xff\xd9PEg_Info${text}"genAIType":1}SEFH`);
    expect(detectAiMetadata(trailer('x'.repeat(16384)))).toBe('samsung');
    expect(detectAiMetadata(trailer('x'.repeat(16385)))).toBeNull();
    expect(detectAiMetadata(trailer(`${'x'.repeat(16385)}PhotoEditor_Re_Edit_Data{`))).toBe('samsung');
  });

  it('does not treat Samsung edits without a generative AI tool as AI', () => {
    const trailer = 'PEg_Info{"genImageVersion":"v1","genAIType":0}SEFH';
    expect(detectAiMetadata(latin1(`\xff\xd8\xff\xdb...image data...\xff\xd9${trailer}`))).toBeNull();
    expect(detectAiMetadata(jpegWith('<dc:description>"genAIType": 2</dc:description>'))).toBeNull();
  });

  // Real sample: the XMP of IPTC's reference image IPTC-PhotometadataRef-Std2025.1.jpg, which fills every field.
  const IPTC_2025_REFERENCE = `<Iptc4xmpExt:AIPromptInformation>IPTC Reference image for version 2025.1 of the standard</Iptc4xmpExt:AIPromptInformation>
  <Iptc4xmpExt:AIPromptWriterName>IPTC PMD Working Group (ref 2025.1)</Iptc4xmpExt:AIPromptWriterName>
  <Iptc4xmpExt:AISystemUsed>IPTC AI Generator251</Iptc4xmpExt:AISystemUsed>
  <Iptc4xmpExt:AISystemVersionUsed>2025.1</Iptc4xmpExt:AISystemVersionUsed>`;

  it('detects the AI fields of IPTC Photo Metadata 2025.1', () => {
    expect(detectAiMetadata(jpegWith(IPTC_2025_REFERENCE))).toBe('ai-generated');
    expect(detectAiMetadata(jpegWith('<rdf:Description Iptc4xmpExt:AISystemUsed="IPTC AI Generator251"/>'))).toBe('ai-generated');
  });

  it('trusts a non-AI digital source type over the IPTC AI fields', () => {
    // The reference image itself is declared as softwareImage: it shows the fields, it is not AI.
    const reference = `${IPTC_2025_REFERENCE}<Iptc4xmpExt:DigitalSourceType>${IPTC}softwareImage</Iptc4xmpExt:DigitalSourceType>`;
    expect(detectAiMetadata(jpegWith(reference))).toBeNull();
  });

  it('does not treat empty IPTC AI fields as a label', () => {
    expect(detectAiMetadata(jpegWith('<rdf:Description Iptc4xmpExt:AISystemUsed=""/>'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<Iptc4xmpExt:AISystemUsed/>'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<Iptc4xmpExt:AIPromptInformation></Iptc4xmpExt:AIPromptInformation>'))).toBeNull();
  });

  // Real samples (remove-ai-watermarks, data/fixtures/provenance/, Apache-2.0): a Google Photos edit on iOS
  // (google-photos-ios-edit.jpg) and an Image Playground PNG (apple-image-playground.png). Apple's PhotoImaging
  // framework writes "Apple Photos Clean Up" into the same IPTC credit field (PIInpaintPlaceholderNode).
  it('detects the IPTC credit lines of Google AI and Apple when the source type is gone', () => {
    const google = '<rdf:Description rdf:about="" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" exif:CompositeImage="2" photoshop:DateCreated="2026-09-08T10:13:26" photoshop:Credit="Edited with Google AI" xmp:CreateDate="2026-09-08T10:13:26"/>';
    expect(detectAiMetadata(jpegWith(google))).toBe('ai-edited');
    expect(detectAiMetadata(jpegWith(google.replace('Edited', 'Made')))).toBe('ai-generated');
    const apple = '<rdf:Description rdf:about=""\n            xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/">\n         <photoshop:Credit>Apple Image Playground</photoshop:Credit>';
    expect(detectAiMetadata(pngWith('iTXt', `XML:com.adobe.xmp\x00\x00\x00\x00\x00${apple}`))).toBe('ai-generated');
    expect(detectAiMetadata(jpegWith('<photoshop:Credit>Apple Photos Clean Up</photoshop:Credit>'))).toBe('ai-edited');
    expect(detectAiMetadata(jpegWith('Photoshop 3.0\x008BIM\x04\x04\x00\x00\x00\x00\x00\x18\x1c\x02n\x00\x14Made with Google AI'))).toBe('ai-generated');
  });

  it('does not treat captions that mention Google AI or Apple tools as a credit line', () => {
    expect(detectAiMetadata(jpegWith('<dc:description>Made with Google AI? No, a real photo.</dc:description>'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<dc:description>Before Apple Photos Clean Up</dc:description>'))).toBeNull();
  });

  // Real sample (remove-ai-watermarks, data/fixtures/provenance/dreamina-seedream-5-pro.jpg, Apache-2.0).
  it('detects the claim generator of Dreamina in C2PA manifests', () => {
    const actions = '&jumdcbor\x00\x11\x00\x10\x80\x00\x00\xaa\x008\x9bq\x03c2pa.actions\x00\x00\x00\x00vcbor\xa1gactions\x81\xa4factionlc2pa.createddwhent2026-09-24T23:52:58ZmsoftwareAgentnDreamina/7.5.0';
    const claim = 'c2pa.claim\x00\x00\x00\x01\xf0cbor\xa7idc:formatdjpegjinstanceIDx,xmp:iid:5f3a4be5-8463-4270-a249-10d41adfb5f4oclaim_generatorx-Dreamina/7.5.0 c2pa-tool/0.1.0';
    expect(detectAiMetadata(jpegWith(`JP\x00\x01\x00\x00\x00\x01jumbjumdc2pa${actions}${claim}`))).toBe('dreamina');
  });

  it('detects the claim generator of Dreamina without a version', () => {
    const actions = '&jumdcbor\x00\x11\x00\x10\x80\x00\x00\xaa\x008\x9bq\x03c2pa.actions\x00\x00\x00\x00qcbor\xa1gactions\x81\xa4factionlc2pa.createddwhent2026-09-25T02:37:31ZmsoftwareAgentiDreamina/jparameters\xa1dfromf513641';
    const claim = 'c2pa.claim\x00\x00\x00\x01\xebcbor\xa7idc:formatdjpegjinstanceIDx,xmp:iid:bee6da50-ac97-4fd8-b149-cabf4c650dd0oclaim_generatorx(Dreamina/ c2pa-tool/0.1.0 c2pa-rs/0.31.3';
    expect(detectAiMetadata(jpegWith(`JP\x00\x01\x00\x00\x00\x01jumbjumdc2pa${actions}${claim}`))).toBe('dreamina');
    const videoClaim = claim.replace('(Dreamina/ c2pa-tool/0.1.0 c2pa-rs/0.31.3', "'Dreamina/ c2patool/0.8.2 c2pa-rs/0.39.0");
    expect(detectAiMetadata(jpegWith(`JP\x00\x01\x00\x00\x00\x01jumbjumdc2pa${actions}${videoClaim}`))).toBe('dreamina');
  });

  it('does not treat a mention of Dreamina outside C2PA as its manifest', () => {
    expect(detectAiMetadata(jpegWith('<dc:description>Tried Dreamina/2.0 today</dc:description>'))).toBeNull();
    expect(detectAiMetadata(pngWith('caBX', 'jumdc2pa..claim_generatoriDreamina'))).toBeNull();
  });

  it('does not treat ordinary prose about sampling as generator parameters', () => {
    expect(detectAiMetadata(pngWith('Description', 'Steps to take when sampling soil'))).toBeNull();
  });

  it('detects a ComfyUI node whose key shares a quote with the value before it', () => {
    expect(detectAiMetadata(pngWith('prompt', '{"class_type":""class_type":"KSampler"}'))).toBe('comfyui');
    expect(detectAiMetadata(pngWith('prompt', '{"class_type":"class_type":"KSampler"}'))).toBe('comfyui');
  });

  it('does not treat a class_type value without a closing quote as a ComfyUI graph', () => {
    expect(detectAiMetadata(latin1('....tEXtprompt\x00{"class_type": "KSampler'))).toBeNull();
  });

  it('detects Stable Diffusion parameters beyond the EXIF region only within 16384 bytes of the PNG keyword', () => {
    const chunk = (text: string) => latin1(`${'x'.repeat(600_000)}parameters\x00${text}Steps: 30, Sampler: Euler`);
    expect(detectAiMetadata(chunk('x'.repeat(16384)))).toBe('stable-diffusion');
    expect(detectAiMetadata(chunk('x'.repeat(16385)))).toBeNull();
    expect(detectAiMetadata(chunk(`${'x'.repeat(16385)}parameters\x00`))).toBe('stable-diffusion');
  });

  const KB = 1024;
  const filled = (prefix: string, unit: string, length: number) => latin1(prefix + unit.repeat(Math.ceil(length / unit.length)));
  const utf16 = (s: string) => Buffer.from(s, 'utf16le').toString('latin1');

  it.each([
    ['an unterminated ComfyUI node name', filled('"class_type":"', 'Sampler', 512 * KB)],
    ['an unterminated ComfyUI node name after a UTF-16 key', filled(utf16('"class_type":"'), 'Sampler', 512 * KB)],
    ['repeated PNG parameters keywords', filled('', 'parameters\x00', 4096 * KB)],
    ['repeated Galaxy AI keywords', filled('', 'PEg_Info', 4096 * KB)],
  ])('scans %s in under a second', (_, bytes) => {
    const started = performance.now();
    expect(detectAiMetadata(bytes)).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
