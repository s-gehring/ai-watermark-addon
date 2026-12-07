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

  it('detects the Galaxy AI marker that Samsung appends after the image data', () => {
    const trailer = '\x00\x00\x91\x0d\x08\x00\x00\x00PEg_Info{"genImageVersion":"v1","connectorType":"srvg","genAIType":8}SEFHk\x00\x00\x00\x01SEFT';
    expect(detectAiMetadata(latin1(`\x89PNG\r\n\x1a\n....IDAT....IEND\xaeB\x60\x82${trailer}`))).toBe('samsung');
    const reEdit = 'PhotoEditor_Re_Edit_Data{"version":3,"filters":[],"genAIType":1,"tools":[]}SEFH';
    expect(detectAiMetadata(latin1(`\xff\xd8\xff\xdb...image data...\xff\xd9${reEdit}`))).toBe('samsung');
  });

  it('does not treat Samsung edits without a generative AI tool as AI', () => {
    const trailer = 'PEg_Info{"genImageVersion":"v1","genAIType":0}SEFH';
    expect(detectAiMetadata(latin1(`\xff\xd8\xff\xdb...image data...\xff\xd9${trailer}`))).toBeNull();
    expect(detectAiMetadata(jpegWith('<dc:description>"genAIType": 2</dc:description>'))).toBeNull();
  });

  it('detects the AI fields of IPTC Photo Metadata 2025.1 in XMP and C2PA', () => {
    expect(detectAiMetadata(jpegWith('<rdf:Description Iptc4xmpExt:AISystemUsed="Leonardo.Ai Phoenix"/>'))).toBe('ai-generated');
    const prompt = '<Iptc4xmpExt:AIPromptInformation><rdf:Alt><rdf:li xml:lang="x-default">a lighthouse at dusk</rdf:li></rdf:Alt></Iptc4xmpExt:AIPromptInformation>';
    expect(detectAiMetadata(jpegWith(prompt))).toBe('ai-generated');
    expect(detectAiMetadata(jpegWith('<Iptc4xmpExt:AISystemVersionUsed>4.1</Iptc4xmpExt:AISystemVersionUsed>'))).toBe('ai-generated');
    expect(detectAiMetadata(pngWith('caBX', 'jumdc2pa..stds.iptc..xIptc4xmpExt:AISystemUsedfKrea 1'))).toBe('ai-generated');
    expect(detectAiMetadata(pngWith('caBX', '{"Iptc4xmpExt:AISystemUsed": "Krea 1"}'))).toBe('ai-generated');
  });

  it('does not treat empty IPTC AI fields as a label', () => {
    expect(detectAiMetadata(jpegWith('<rdf:Description Iptc4xmpExt:AISystemUsed=""/>'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<Iptc4xmpExt:AISystemUsed/>'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<Iptc4xmpExt:AIPromptInformation><rdf:Alt/></Iptc4xmpExt:AIPromptInformation>'))).toBeNull();
  });

  it('detects the IPTC credit lines of Google AI and Apple Clean Up in XMP and IPTC-IIM', () => {
    expect(detectAiMetadata(jpegWith('<rdf:Description photoshop:Credit="Made with Google AI"/>'))).toBe('ai-generated');
    expect(detectAiMetadata(jpegWith('<photoshop:Credit>Edited with Google AI</photoshop:Credit>'))).toBe('ai-edited');
    expect(detectAiMetadata(jpegWith('Photoshop 3.0\x008BIM\x04\x04\x00\x00\x00\x00\x00\x18\x1c\x02n\x00\x15Apple Photos Clean Up'))).toBe('ai-edited');
  });

  it('does not treat captions that mention Google AI or Clean Up as a credit line', () => {
    expect(detectAiMetadata(jpegWith('<dc:description>Made with Google AI? No, a real photo.</dc:description>'))).toBeNull();
    expect(detectAiMetadata(jpegWith('<dc:description>Before Apple Photos Clean Up</dc:description>'))).toBeNull();
  });

  it('detects Reve in the XMP creator tool', () => {
    expect(detectAiMetadata(jpegWith('<rdf:Description xmp:CreatorTool="reve.com"/>'))).toBe('reve');
    expect(detectAiMetadata(jpegWith('<xmp:CreatorTool>reve.com</xmp:CreatorTool>'))).toBe('reve');
    expect(detectAiMetadata(jpegWith('<rdf:Description xmp:CreatorTool="reve.com.example editor"/>'))).toBeNull();
  });

  it('detects the claim generator of Dreamina in C2PA manifests', () => {
    const manifest = 'jumdc2pa..claim_generatornDreamina/7.5.0....issuerqBytedance Pte. Ltd.factionkc2pa.created';
    expect(detectAiMetadata(pngWith('caBX', manifest))).toBe('dreamina');
  });

  it('does not treat a mention of Dreamina outside C2PA as its manifest', () => {
    expect(detectAiMetadata(jpegWith('<dc:description>Tried Dreamina/2.0 today</dc:description>'))).toBeNull();
    expect(detectAiMetadata(pngWith('caBX', 'jumdc2pa..claim_generatoriDreamina'))).toBeNull();
  });

  it('does not treat ordinary prose about sampling as generator parameters', () => {
    expect(detectAiMetadata(pngWith('Description', 'Steps to take when sampling soil'))).toBeNull();
  });
});
