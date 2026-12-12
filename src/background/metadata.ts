import type { MetadataReason } from '../shared/messages';

const FULL_SCAN_LIMIT = 8 * 1024 * 1024;
const HEAD_BYTES = 4 * 1024 * 1024;
const TAIL_BYTES = 1024 * 1024;
const EXIF_REGION = 512 * 1024;

const QUOTE = '\\\\?(?:"|&quot;)';
const AIGC_LABEL = new RegExp(`AIGC[\\s\\S]{0,256}?${QUOTE}Label${QUOTE}\\s*:\\s*${QUOTE}?[123]\\b`);

const IPTC_AI_FIELD = /(?<!<\/)Iptc4xmpExt:AI(?:SystemUsed|SystemVersionUsed|PromptInformation|PromptWriterName)(?:\s*=\s*"|"?\s*:\s*"|>\s*(?:<rdf:(?:Alt|Bag|Seq)>\s*<rdf:li[^>]*>\s*)?|[\x61-\x77]|\x78[\s\S])[^\s"<]/;
const CREDIT = '(?:photoshop:Credit(?:="|>)|\\x1c\\x02n[\\s\\S]{2})';
const OTHER_SOURCE_TYPE = /digitalsourcetype\/(?!trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia)\w/;
const SAMSUNG_GENAI = /(?:PEg_Info|PhotoEditor_Re_Edit_Data)[\s\S]{0,16384}?"genAIType"\s*:\s*[1-9]/;

const COMFYUI = /"class_type"\s*:\s*"(?:[^"]*Sampler[^"]*|CLIPTextEncode|CheckpointLoader\w*|UNETLoader|VAEDecode)"/;
const COMFYUI_WORKFLOW = /"last_node_id"\s*:\s*\d+\s*,\s*"last_link_id"\s*:\s*\d+/;

const PATTERNS: ReadonlyArray<[MetadataReason, RegExp]> = [
  ['synthid', /c2pa\.\w+[\s\S]{0,80}?\bSynthID\b/],
  ['samsung', SAMSUNG_GENAI],
  ['ai-edited', /compositeWithTrainedAlgorithmicMedia/],
  ['ai-generated', /\btrainedAlgorithmicMedia/],
  ['ai-generated', new RegExp(`${CREDIT}(?:Made with Google AI|Apple Image Playground)`)],
  ['ai-edited', new RegExp(`${CREDIT}(?:Edited with Google AI|Apple Photos Clean Up)`)],
  ['stable-diffusion', /parameters\x00[\s\S]{0,16384}?Steps: \d+,\s*Sampler: /],
  ['comfyui', COMFYUI],
  ['comfyui', COMFYUI_WORKFLOW],
  ['novelai', /Software\x00NovelAI/],
  ['invokeai', /(?:invokeai_metadata|invokeai_graph|sd-metadata)\x00/],
  ['stability-ai', /stability-diffusion\x00stability\.ai\x00|Stability_ContentCredentials_Service/],
  ['grok', /Signature: [A-Za-z0-9+/]{100,}={0,2}\x00/],
  ['ideogram', /Ideogram AI\x00/],
  ['aigc-label', AIGC_LABEL],
  ['civitai', /\x3b\x01\x02\x00\x03\x00\x00\x00ai\x00\x00/],
  ['reve', /Reve\.art\x00/],
  ['claude', /com\.anthropic\.claude\.provided/],
  ['microsoft', /descriptionrAI Generated Image/],
  ['recraft', /CRFT[\s\S]{4}\{"signed_by": "recraft"/],
];

function latin1(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

function scannedText(bytes: Uint8Array): string {
  if (bytes.length <= FULL_SCAN_LIMIT) return latin1(bytes);
  return latin1(bytes.subarray(0, HEAD_BYTES)) + latin1(bytes.subarray(bytes.length - TAIL_BYTES));
}

export function detectAiMetadata(bytes: Uint8Array): MetadataReason | null {
  const text = scannedText(bytes);
  for (const [reason, pattern] of PATTERNS) {
    if (pattern.test(text)) return reason;
  }
  if (IPTC_AI_FIELD.test(text) && !OTHER_SOURCE_TYPE.test(text)) return 'ai-generated';
  if (text.includes('Dreamina/') && /c2pa/.test(text) && /Dreamina\/(?:\d+\.\d| c2pa-?tool\/)/.test(text)) return 'dreamina';
  const exifText = text.slice(0, EXIF_REGION).replaceAll('\x00', '');
  if (/Steps: \d+,\s*Sampler: /.test(exifText)) return 'stable-diffusion';
  if (AIGC_LABEL.test(exifText)) return 'aigc-label';
  if (COMFYUI.test(exifText)) return 'comfyui';
  return null;
}
