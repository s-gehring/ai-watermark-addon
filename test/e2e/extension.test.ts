import { createHash, generateKeyPairSync } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { download } from 'geckodriver';
import sharp from 'sharp';
import * as ort from 'onnxruntime-node';
import { Builder, logging, until, type WebDriver } from 'selenium-webdriver';
import chromium from 'selenium-webdriver/chrome.js';
import firefox from 'selenium-webdriver/firefox.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import model from '../../model.json';
import synthIdConfig from '../../synthid.json';
import { inputShape, selfTestInput, type InputSpec } from '../../src/background/preprocess';
import { fft } from '../../src/background/synthid';
import { EXTRA_MODEL_URL } from '../../src/shared/extra-model';

const ADDON_ID = 'ai-watermark-addon@s-gehring.github.io';
const ADDON_UUID = '6f0c3a52-9a51-4c1e-8f7e-2f6f5d1b7a10';
const BROWSER = process.env.E2E_BROWSER === 'chrome' ? 'chrome' : 'firefox';
const DIST = fileURLToPath(new URL(`../../dist/${BROWSER}`, import.meta.url));
const EXTRA_MODEL = fileURLToPath(new URL(`../../vendor/models/${model.extraModel.name}/${model.extraModel.file}`, import.meta.url));
const IDLE_TIMEOUT_PREF = 'extensions.background.idle.timeout';
const HANGS_ON_WEBGPU = `if (!self.location.search.includes('backend=wasm')) {
  self.addEventListener('message', (event) => { if (event.data.command === 'score') event.stopImmediatePropagation(); });
  const post = self.postMessage.bind(self);
  self.postMessage = (message) => post({ ...message, backend: 'webgpu' });
}
`;

const XMP_AI = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/></rdf:RDF></x:xmpmeta>`;

async function photoLikeJpeg(): Promise<Buffer> {
  const width = 480;
  const height = 360;
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      pixels[i] = (x * 255) / width;
      pixels[i + 1] = (y * 255) / height;
      pixels[i + 2] = ((x ^ y) & 0xff) / 2;
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
}

async function borderlinePng(): Promise<Buffer> {
  const width = 640;
  const height = 480;
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      pixels[i] = 128 + 120 * Math.sin(x / 23) * Math.cos(y / 31);
      pixels[i + 1] = 128 + 120 * Math.sin((x - y) / 37);
      pixels[i + 2] = 128 + 120 * Math.cos((x + 2 * y) / 41);
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

async function synthIdPng(file: string, width: number, height: number, amplitude = 24): Promise<Buffer> {
  const n = synthIdConfig.templates.find((t) => t.file === file)!.size;
  const half = n / 2 + 1;
  const template = readFileSync(new URL(`../../src/background/synthid-templates/${file}`, import.meta.url));
  const planes = [0, 1, 2].map((c) => {
    const re = new Float64Array(n * n);
    const im = new Float64Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 1; x < n / 2; x++) {
        const t = (c * n + y) * half + x;
        const phase = (template[template.length / 2 + t] * 2 * Math.PI) / 256;
        re[y * n + x] = template[t] * Math.cos(phase);
        im[y * n + x] = template[t] * Math.sin(phase);
      }
    }
    const rowRe = new Float64Array(n);
    const rowIm = new Float64Array(n);
    for (const [stride, step] of [[n, 1], [1, n]]) {
      for (let line = 0; line < n; line++) {
        for (let i = 0; i < n; i++) {
          rowRe[i] = re[line * stride + i * step];
          rowIm[i] = -im[line * stride + i * step];
        }
        fft(rowRe, rowIm);
        for (let i = 0; i < n; i++) {
          re[line * stride + i * step] = rowRe[i];
          im[line * stride + i * step] = -rowIm[i];
        }
      }
    }
    const peak = re.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return re.map((v) => (peak ? (v / peak) * amplitude : 0));
  });
  const pixels = Buffer.alloc(n * n * 3);
  for (let i = 0; i < n * n; i++) {
    const [luma, cb, cr] = [128 + (i % n) / 16 + planes[0][i], planes[1][i], planes[2][i]];
    pixels[i * 3] = Math.round(luma + 1.402 * cr);
    pixels[i * 3 + 1] = Math.round(luma - 0.344136 * cb - 0.714136 * cr);
    pixels[i * 3 + 2] = Math.round(luma + 1.772 * cb);
  }
  return sharp(pixels, { raw: { width: n, height: n, channels: 3 } }).resize(width, height, { fit: 'fill' }).png().toBuffer();
}

function withC2paSynthId(png: Buffer): Buffer {
  const action = 'factionkc2pa.editedkdescriptionx(Applied imperceptible SynthID watermark.';
  const data = Buffer.from(`jumb\x00\x00\x00\x1ejumdc2pa\x00${action}`, 'latin1');
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write('caBX', 4, 'latin1');
  data.copy(chunk, 8);
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}

function withXmp(jpeg: Buffer, xmp: string): Buffer {
  const payload = Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\x00', 'latin1'), Buffer.from(xmp, 'utf8')]);
  const header = Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]);
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, jpeg.subarray(2)]);
}

function mp4Box(type: string, ...payload: (Buffer | string)[]): Buffer {
  const body = Buffer.concat(payload.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : part)));
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + body.length, 0);
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, body]);
}

const MP4_START = mp4Box('ftyp', 'isom\x00\x00\x02\x00isomiso2avc1mp41');
const MP4_MEDIA = mp4Box('mdat', Buffer.alloc(300_000));
const PLAYABLE_MP4 = Buffer.from(
  'AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAAAAhmcmVlAAAAYW1kYXSCSYNCAAfwBfYAOCQcGJQAADBgAAB5O//92X//9UP///8J5z9Lo+4FIIYAQJKcAFKAAAMgAABZ/CyGAECSnABYwAADIAAAWfwshgBAkpwAV+AAAyAAAFn8LAAAAyNtb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAH0AABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAACTXRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAH0AAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAgAAAAGAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAB9AAAAAAAAEAAAAAAcVtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAAEAAAACAAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAFwbWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAABMHN0YmwAAACoc3RzZAAAAAAAAAABAAAAmHZwMDkAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAgABgAEgAAABIAAAAAAAAAAEYTGF2YzYzLjI0LjEwMCBsaWJ2cHgtdnA5AAAAAAAAAAAY//8AAAAUdnBjQwEAAAAACoICAgIAAAAAAApmaWVsAQAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAD6AAAAAAAAAAYc3R0cwAAAAAAAAABAAAABAAAIAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAABAAAAAEAAAAkc3RzegAAAAAAAAAAAAAABAAAACkAAAAQAAAAEAAAABAAAAAUc3RjbwAAAAAAAAABAAAALAAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjMuMTYuMTAw',
  'base64',
);
const VIDEOS: Record<string, Buffer> = {
  '/sora.mp4': readFileSync(new URL('../unit/fixtures/visible-watermark/sora.mp4', import.meta.url)),
  '/suspicious.mp4': readFileSync(new URL('fixtures/suspicious.mp4', import.meta.url)),
  '/playing.mp4': Buffer.concat([PLAYABLE_MP4, mp4Box('uuid', XMP_AI)]),
  '/manifest.mp4': Buffer.concat([MP4_START, mp4Box('uuid', XMP_AI), MP4_MEDIA, mp4Box('moov')]),
  '/aigc.mp4': Buffer.concat([MP4_START, MP4_MEDIA, mp4Box('moov', mp4Box('udta', mp4Box('meta', 'AIGC{"Label":"1"}')))]),
  '/unlabeled.mp4': Buffer.concat([MP4_START, MP4_MEDIA, mp4Box('moov', mp4Box('udta', 'Lavf62.12.102'))]),
};

const VIDEO_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>video { display: block; width: 320px; height: 240px; margin: 8px; } #tiny { width: 100px; height: 100px; }</style></head><body>
  <video id="unlabeled" src="/unlabeled.mp4"></video>
  <video id="tiny" src="/manifest.mp4?tiny"></video>
  <video id="manifest" src="/manifest.mp4"></video>
  <video id="source"><source src="/manifest.mp4?source" type="video/mp4"></video>
  <video id="aigc" src="/aigc.mp4" preload="none"></video>
  <div><video id="transparent" src="/aigc.mp4?transparent" style="opacity: 0"></video></div>
</body></html>`;

const LOGO_PAGE = `<!doctype html>
<html><body style="margin:0"><video id="sora" src="/sora.mp4" autoplay muted loop></video></body></html>`;

const SUSPICIOUS_PAGE = `<!doctype html>
<html><body style="margin:0"><video id="player" src="/suspicious.mp4" autoplay muted loop></video></body></html>`;
const PLAYER_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>body { margin: 0; } #player { position: relative; margin: 40px; width: 480px; height: 360px; } #player > * { position: absolute; width: 480px; height: 360px; }</style></head><body>
  <div id="player"><img src="/ai.jpg?still"><video src="/playing.mp4" autoplay muted loop></video></div>
</body></html>`;

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  body { margin: 0; padding-bottom: 1400px; font: 14px sans-serif; }
  img { display: block; }
  .box { width: 320px; height: 240px; margin: 8px; }
  #bg { background-image: url("/ai.jpg?bg"); background-size: cover; }
  #far { margin-top: 3000px; }
  .nav { position: sticky; top: 0; z-index: 10; height: 60px; background: #fff; }
  .raised { position: relative; z-index: 1; display: block; padding: 0; border: 0; background: none; }
  .strip { display: flex; width: 356px; overflow: hidden; }
  .strip img { flex: none; }
  .dock { position: fixed; right: 0; bottom: 0; }
</style></head><body>
  <header class="nav"></header>
  <img id="meta" class="box" src="/ai.jpg">
  <div id="bg" class="box"></div>
  <img id="small" src="/ai.jpg?small" width="100" height="100">
  <img id="plain" class="box" src="/plain.jpg">
  <img id="far" class="box" src="/ai.jpg?far">
  <button id="raised" class="raised"><img class="box" src="/ai.jpg?raised"></button>
  <div class="strip"><img id="shown" class="box" src="/ai.jpg?shown"><img id="clipped" class="box" src="/ai.jpg?clipped"></div>
  <div class="dock"><img id="docked" class="box" src="/ai.jpg?docked"></div>
  <script>
    setTimeout(() => {
      const img = document.createElement('img');
      img.id = 'late';
      img.className = 'box';
      img.src = '/ai.jpg?late';
      document.body.insertBefore(img, document.getElementById('small'));
    }, 800);
  </script>
</body></html>`;

const SHADOW_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>.host { display: block; width: 320px; height: 240px; }</style></head><body>
  <svg width="24" height="24"><circle cx="12" cy="12" r="10"></circle></svg>
  <div id="open" class="host"></div>
  <div id="closed" class="host"></div>
  <div id="nested" class="host"></div>
  <div id="late" class="host"></div>
  <div id="declarative" class="host"><template shadowrootmode="open"><img src="/ai.jpg?declarative" style="display:block;width:320px;height:240px"></template></div>
  <script>
    const picture = (src) => {
      const img = document.createElement('img');
      img.src = src;
      img.style.cssText = 'display:block;width:320px;height:240px';
      return img;
    };
    document.getElementById('open').attachShadow({ mode: 'open' }).append(picture('/ai.jpg?open'));
    document.getElementById('closed').attachShadow({ mode: 'closed' }).append(picture('/ai.jpg?closed'));
    const inner = document.createElement('div');
    inner.attachShadow({ mode: 'closed' }).append(picture('/ai.jpg?nested'));
    document.getElementById('nested').attachShadow({ mode: 'open' }).append(inner);
    const late = document.getElementById('late').attachShadow({ mode: 'open' });
    setTimeout(() => late.append(picture('/ai.jpg?late')), 800);
  </script>
</body></html>`;

const STRICT_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>.box { display: block; width: 320px; height: 240px; }</style></head><body>
  <img id="blob" class="box">
  <script>
    fetch('/synthid.png').then((r) => r.blob()).then((b) => { document.getElementById('blob').src = URL.createObjectURL(b); });
  </script>
</body></html>`;

const TIERS_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><style>img { display: block; width: 320px; height: 240px; margin: 8px; }</style></head><body>
  <img id="labeled" src="/ai.jpg?tiers">
  <img id="borderline" src="/borderline.png">
</body></html>`;

const REMOVED_FRAME_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
  <iframe id="frame" src="/frame"></iframe>
  <script>
    const frame = document.getElementById('frame');
    frame.addEventListener('load', () => setTimeout(() => {
      const inner = frame.contentDocument;
      inner.body.append(inner.createElement('div'));
      frame.remove();
      setTimeout(() => {
        inner.body.append(inner.createElement('div'));
        document.body.dataset.done = 'true';
      }, 300);
    }, 600));
  </script>
</body></html>`;

const BUSY_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
  <div>${'<span>x</span>'.repeat(1500)}</div>
  <img id="behind" src="/ai.jpg?busy" style="display:block;width:320px;height:240px">
  <script>
    const until = performance.now() + 10000;
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const end = performance.now() + 40;
      while (performance.now() < end);
      if (performance.now() < until) channel.port2.postMessage(0);
      else document.body.dataset.calm = 'true';
    };
    channel.port2.postMessage(0);
  </script>
</body></html>`;

const CROWD = 120;

const CROWDED_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
  ${Array.from({ length: CROWD }, (_, i) => `<img src="/plain.jpg?crowd=${i}" style="position:absolute;left:0;top:0;width:320px;height:240px">`).join('')}
  <img src="/ai.jpg?crowd" style="position:absolute;left:400px;top:0;width:320px;height:240px">
</body></html>`;

const SCROLLED_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"></head><body style="margin:0;height:6000px">
  ${Array.from({ length: 8 }, (_, i) => `<img src="/plain.jpg?top=${i}" style="position:absolute;left:0;top:0;width:320px;height:240px">`).join('')}
  ${Array.from({ length: 3 }, (_, i) => `<img src="/synthid.png?below=${i}" style="position:absolute;left:0;top:4000px;width:320px;height:240px">`).join('')}
</body></html>`;

const framedPage = (foreignOrigin: string) => `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
  <iframe src="${foreignOrigin}/crowded" style="width:800px;height:400px;border:0"></iframe>
</body></html>`;

const nextPage = (query: string) => `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
  <img src="/plain.jpg${query}" style="display:block;width:320px;height:240px">
</body></html>`;

const variantsPage = (foreignOrigin: string) => `<!doctype html>
<html><head><meta charset="utf-8"><style>img { display: block; width: 320px; height: 240px; }</style></head><body>
  <img id="srcset" srcset="/variant.jpg?srcset 480w, /variant-large.jpg?srcset 1280w" sizes="320px">
  <a href="/variant-large.jpg?link"><img id="link" src="/variant.jpg?link"></a>
  <img id="cropped" srcset="/variant.jpg?cropped 480w, /square-large.jpg 1280w" sizes="320px">
  <a href="${foreignOrigin}/variant-large.jpg?foreign"><img id="foreign" src="/variant.jpg?foreign"></a>
</body></html>`;

const EXTRA_MODEL_PATH = new URL(EXTRA_MODEL_URL).pathname;
let extraModelFile: Buffer | null = null;

let server: Server;
let origin: string;
let driver: WebDriver;
let extensionOrigin = `moz-extension://${ADDON_UUID}`;
const chromeCopies: string[] = [];

function chromeExtension(source: string): { dir: string; origin: string } {
  const dir = mkdtempSync(join(tmpdir(), 'ai-watermark-chrome-'));
  chromeCopies.push(dir);
  cpSync(source, dir, { recursive: true });
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' });
  const id = [...createHash('sha256').update(key).digest('hex').slice(0, 32)].map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join('');
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, key: key.toString('base64') }));
  return { dir, origin: `chrome-extension://${id}` };
}

async function startChrome(source: string): Promise<WebDriver> {
  const { dir, origin: base } = chromeExtension(source);
  extensionOrigin = base;
  process.env.SE_FORCE_BROWSER_DOWNLOAD = 'true';
  const prefs = new logging.Preferences();
  prefs.setLevel(logging.Type.BROWSER, logging.Level.ALL);
  const options = new chromium.Options();
  options.addArguments('--headless=new', '--window-size=1200,1400', `--load-extension=${dir}`);
  if (process.platform === 'linux') options.addArguments('--no-sandbox');
  options.setBrowserVersion('stable');
  options.setLoggingPrefs(prefs);
  return new Builder().forBrowser('chrome').setChromeOptions(options).build();
}

async function startFirefox(): Promise<WebDriver> {
  const options = new firefox.Options()
    .addArguments('-headless')
    .windowSize({ width: 1200, height: 1400 })
    .setPreference('extensions.webextensions.uuids', JSON.stringify({ [ADDON_ID]: ADDON_UUID }));
  const started = (await new Builder()
    .forBrowser('firefox')
    .setFirefoxOptions(options)
    .setFirefoxService(new firefox.ServiceBuilder(await download()).addArguments('--allow-system-access'))
    .build()) as firefox.Driver;
  await started.installAddon(DIST, true);
  return started;
}

const firefoxDriver = () => driver as firefox.Driver;
const setContext = (context: firefox.Context) => firefoxDriver().setContext(context);

beforeAll(async () => {
  const plain = await photoLikeJpeg();
  const ai = withXmp(plain, XMP_AI);
  const synthId = await synthIdPng('google.bin', 480, 360);
  const synthIdOpenai = await synthIdPng('openai-512.bin', 600, 600);
  const novaCanvas = await synthIdPng('amazon-nova-canvas.bin', 1280, 720, 48);
  const geminiLogo = readFileSync(new URL('../unit/fixtures/visible-watermark/gemini-v1.jpg', import.meta.url));
  const klingLogo = readFileSync(new URL('../unit/fixtures/visible-watermark/kling-2024.jpg', import.meta.url));
  const grokMark = readFileSync(new URL('../unit/fixtures/visible-watermark/grok-aurora.jpg', import.meta.url));
  const synthIdC2pa = withC2paSynthId(await sharp(await photoLikeJpeg()).png().toBuffer());
  const borderline = await borderlinePng();
  const variantLarge = withXmp(await sharp(plain).resize(1280, 960).jpeg().toBuffer(), XMP_AI);
  const squareLarge = withXmp(await sharp(plain).resize(1280, 1280, { fit: 'fill' }).jpeg().toBuffer(), XMP_AI);
  server = createServer((req, res) => {
    const { pathname: path, search } = new URL(req.url!, 'http://x');
    if (path === '/') res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    else if (path === '/strict')
      res
        .writeHead(200, {
          'content-type': 'text/html',
          'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'",
        })
        .end(STRICT_PAGE);
    else if (path === '/logo') res.writeHead(200, { 'content-type': 'text/html' }).end(LOGO_PAGE);
    else if (path === '/suspicious') res.writeHead(200, { 'content-type': 'text/html' }).end(SUSPICIOUS_PAGE);
    else if (path === '/player') res.writeHead(200, { 'content-type': 'text/html' }).end(PLAYER_PAGE);
    else if (path === '/videos') res.writeHead(200, { 'content-type': 'text/html' }).end(VIDEO_PAGE);
    else if (VIDEOS[path]) {
      const file = VIDEOS[path];
      const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '') ?? [];
      const start = Number(first ?? 0);
      const end = Math.min(last ? Number(last) : Infinity, file.length - 1);
      if (first === undefined || path === '/manifest.mp4') res.writeHead(200, { 'content-type': 'video/mp4' }).end(file);
      else res.writeHead(206, { 'content-type': 'video/mp4', 'content-range': `bytes ${start}-${end}/${file.length}` }).end(file.subarray(start, end + 1));
    } else if (path === '/shadow') res.writeHead(200, { 'content-type': 'text/html' }).end(SHADOW_PAGE);
    else if (path === '/removed-frame') res.writeHead(200, { 'content-type': 'text/html' }).end(REMOVED_FRAME_PAGE);
    else if (path === '/frame') res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><body><div></div></body>');
    else if (path === '/busy') res.writeHead(200, { 'content-type': 'text/html' }).end(BUSY_PAGE);
    else if (path === '/crowded') res.writeHead(200, { 'content-type': 'text/html' }).end(CROWDED_PAGE);
    else if (path === '/framed') res.writeHead(200, { 'content-type': 'text/html' }).end(framedPage(origin.replace('127.0.0.1', 'localhost')));
    else if (path === '/scrolled') res.writeHead(200, { 'content-type': 'text/html' }).end(SCROLLED_PAGE);
    else if (path === '/next') res.writeHead(200, { 'content-type': 'text/html' }).end(nextPage(search));
    else if (path === '/tiers') res.writeHead(200, { 'content-type': 'text/html' }).end(TIERS_PAGE);
    else if (path === '/borderline.png') res.writeHead(200, { 'content-type': 'image/png' }).end(borderline);
    else if (path === '/variants') res.writeHead(200, { 'content-type': 'text/html' }).end(variantsPage(origin.replace('127.0.0.1', 'localhost')));
    else if (path === '/variant.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(plain);
    else if (path === '/variant-large.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(variantLarge);
    else if (path === '/square-large.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(squareLarge);
    else if (path === '/ai.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(ai);
    else if (path === '/plain.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(plain);
    else if (path === '/synthid.png') res.writeHead(200, { 'content-type': 'image/png' }).end(synthId);
    else if (path === '/synthid-openai.png') res.writeHead(200, { 'content-type': 'image/png' }).end(synthIdOpenai);
    else if (path === '/nova-canvas.png') res.writeHead(200, { 'content-type': 'image/png' }).end(novaCanvas);
    else if (path === '/gemini-logo.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(geminiLogo);
    else if (path === '/kling-logo.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(klingLogo);
    else if (path === '/grok-mark.jpg') res.writeHead(200, { 'content-type': 'image/jpeg' }).end(grokMark);
    else if (path === EXTRA_MODEL_PATH && extraModelFile) res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(extraModelFile);
    else if (path === '/synthid-c2pa.png') res.writeHead(200, { 'content-type': 'image/png' }).end(synthIdC2pa);
    else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  driver = BROWSER === 'chrome' ? await startChrome(DIST) : await startFirefox();
}, 180_000);

afterAll(async () => {
  await driver?.quit();
  server?.close();
  for (const dir of chromeCopies) rmSync(dir, { recursive: true, force: true });
});

interface BadgeInfo {
  kind: string;
  text: string;
  owner: string | null;
  onTop: boolean;
}

interface TabStats {
  flagged: number;
  possible: number;
  clean: number;
  pending: number;
  failed: number;
  badgeText: string;
}

async function openExtensionPage(path: string): Promise<void> {
  if (BROWSER === 'chrome') {
    await driver.switchTo().newWindow('tab');
    await driver.get(`${extensionOrigin}/${path}`);
    return;
  }
  await setContext(firefox.Context.CHROME);
  await driver.executeScript(
    (url: string) => {
      const g = globalThis as unknown as {
        Services: {
          wm: { getMostRecentWindow(type: string): { gBrowser: { selectedTab: unknown; addTab(url: string, options: object): unknown } } };
          scriptSecurityManager: { getSystemPrincipal(): unknown };
        };
      };
      const { gBrowser } = g.Services.wm.getMostRecentWindow('navigator:browser');
      gBrowser.selectedTab = gBrowser.addTab(url, { triggeringPrincipal: g.Services.scriptSecurityManager.getSystemPrincipal() });
    },
    `${extensionOrigin}/${path}`,
  );
  await setContext(firefox.Context.CONTENT);
  await driver.wait(async () => (await driver.getAllWindowHandles()).length > 1, 10_000);
  await driver.switchTo().window((await driver.getAllWindowHandles()).at(-1)!);
}

async function contentScriptErrors(): Promise<string[]> {
  if (BROWSER === 'chrome') {
    const entries = await driver.manage().logs().get(logging.Type.BROWSER);
    return entries
      .filter((entry) => entry.level.value >= logging.Level.WARNING.value)
      .map((entry) => entry.message)
      .filter((message) => message.includes(`${extensionOrigin}/content.js`));
  }
  await setContext(firefox.Context.CHROME);
  try {
    return await driver.executeScript<string[]>((script: string) => {
      const g = globalThis as unknown as {
        Services: {
          wm: { getMostRecentWindow(type: string): { contentScriptErrors?: string[] } };
          console: { registerListener(listener: { observe(message: { message?: string }): void }): void };
        };
      };
      const store = g.Services.wm.getMostRecentWindow('navigator:browser');
      if (!store.contentScriptErrors) {
        const errors: string[] = (store.contentScriptErrors = []);
        g.Services.console.registerListener({
          observe(message) {
            const text = String(message.message ?? message);
            if (text.includes(script)) errors.push(text);
          },
        });
      }
      return store.contentScriptErrors.splice(0);
    }, `${extensionOrigin}/content.js`);
  } finally {
    await setContext(firefox.Context.CONTENT);
  }
}

async function visibleBadges(): Promise<BadgeInfo[]> {
  return driver.executeScript<BadgeInfo[]>(() => {
    const layer = document.querySelector('ai-watermark-layer');
    const badges = [...(layer?.shadowRoot?.querySelectorAll<HTMLElement>('.badge:not([hidden])') ?? [])];
    return badges.map((badge) => {
      const b = badge.getBoundingClientRect();
      const owner = [...document.querySelectorAll<HTMLElement>('[id]')].find((el) => {
        const r = el.getBoundingClientRect();
        return b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom;
      });
      const kind = ['ai', 'possible', 'clean', 'pending', 'failed'].find((k) => badge.classList.contains(k)) ?? '';
      const onTop = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2) === layer;
      return { kind, text: badge.textContent ?? '', owner: owner?.id ?? null, onTop };
    });
  });
}

async function setIdleTimeout(ms: number | null): Promise<void> {
  await setContext(firefox.Context.CHROME);
  try {
    await driver.executeScript(
      (pref: string, value: number | null) => {
        const { prefs } = (globalThis as unknown as { Services: { prefs: { setIntPref(name: string, value: number): void; clearUserPref(name: string): void } } }).Services;
        if (value === null) prefs.clearUserPref(pref);
        else prefs.setIntPref(pref, value);
      },
      IDLE_TIMEOUT_PREF,
      ms,
    );
  } finally {
    await setContext(firefox.Context.CONTENT);
  }
}

async function backgroundState(): Promise<string> {
  await setContext(firefox.Context.CHROME);
  try {
    return await driver.executeScript<string>((id: string) => {
      const g = globalThis as unknown as { WebExtensionPolicy: { getByID(id: string): { extension: { backgroundState: string } } } };
      return g.WebExtensionPolicy.getByID(id).extension.backgroundState;
    }, ADDON_ID);
  } finally {
    await setContext(firefox.Context.CONTENT);
  }
}

async function badgeCount(selector: string): Promise<number> {
  return driver.executeScript<number>(
    (css: string) => document.querySelector('ai-watermark-layer')?.shadowRoot?.querySelectorAll(css).length ?? 0,
    selector,
  );
}

async function pendingCount(): Promise<number> {
  return driver.executeScript<number>(
    () => document.querySelector('ai-watermark-layer')?.shadowRoot?.querySelectorAll('.badge.pending').length ?? 0,
  );
}

async function waitForBadges(expected: Record<string, string[]>, timeout = 30_000): Promise<BadgeInfo[]> {
  let last: BadgeInfo[] = [];
  await driver.wait(async () => {
    last = await visibleBadges();
    const matched = Object.entries(expected).every(([owner, kinds]) =>
      last.some((b) => b.owner === owner && kinds.includes(b.kind)),
    );
    return matched && (await pendingCount()) === 0;
  }, timeout).catch(() => {});
  return last;
}

const kindOf = (badges: BadgeInfo[], owner: string) => badges.find((b) => b.owner === owner)?.kind;

interface DetailsInfo {
  rows: string[];
  models: string[];
}

async function badgeCenter(owner: string): Promise<{ x: number; y: number }> {
  return driver.executeScript<{ x: number; y: number }>((id: string) => {
    const r = document.getElementById(id)!.getBoundingClientRect();
    const badge = [...document.querySelector('ai-watermark-layer')!.shadowRoot!.querySelectorAll<HTMLElement>('.badge:not([hidden])')]
      .map((b) => b.getBoundingClientRect())
      .find((b) => b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom)!;
    return { x: Math.round((badge.left + badge.right) / 2), y: Math.round((badge.top + badge.bottom) / 2) };
  }, owner);
}

interface VideoBadge {
  look: 'full' | 'quiet';
  fromRight: number;
  top: number;
  height: number;
}

async function videoBadge(): Promise<VideoBadge | null> {
  return driver.executeScript<VideoBadge | null>(() => {
    const badge = document.querySelector('ai-watermark-layer')?.shadowRoot?.querySelector<HTMLElement>('.badge.video:not([hidden])');
    if (!badge) return null;
    const player = document.getElementById('player')!.getBoundingClientRect();
    const box = badge.getBoundingClientRect();
    return {
      look: badge.classList.contains('quiet') ? 'quiet' : 'full',
      fromRight: Math.round(player.right - box.right),
      top: Math.round(box.top - player.top),
      height: Math.round(box.height),
    };
  });
}

async function waitForVideoBadge(look: VideoBadge['look'], height = look === 'quiet' ? 4 : 20): Promise<void> {
  await driver.wait(async () => {
    const badge = await videoBadge();
    return badge?.look === look && badge.height === height;
  }, 30_000);
}

async function openDetails(): Promise<DetailsInfo | null> {
  return driver.executeScript<DetailsInfo | null>(() => {
    const details = document.querySelector('ai-watermark-layer')?.shadowRoot?.querySelector<HTMLElement>('.details');
    if (!details || details.hidden) return null;
    return {
      rows: [...details.querySelectorAll('.check')].map((row) => row.classList[1]),
      models: [...details.querySelectorAll('.models > .name')].map((name) => name.textContent ?? ''),
    };
  });
}

async function onOptionsPage<T>(action: () => Promise<T>): Promise<T> {
  const pageHandle = await driver.getWindowHandle();
  await openExtensionPage('options.html');
  try {
    await driver.wait(until.elementLocated({ css: 'form' }), 10_000);
    return await action();
  } finally {
    await driver.close();
    await driver.switchTo().window(pageHandle);
  }
}

async function saveOptions(values: Record<string, boolean | number | string>): Promise<{ possibleDisabled: boolean }> {
  return onOptionsPage(async () => {
    await driver.wait(() => driver.executeScript(() => document.querySelector<HTMLOutputElement>('#thresholdValue')!.value !== ''), 10_000);
    await driver.executeScript((changed: Record<string, boolean | number | string>) => {
      const form = document.querySelector('form')!;
      for (const [name, value] of Object.entries(changed)) {
        const input = form.elements.namedItem(name) as HTMLInputElement;
        if (typeof value === 'boolean') input.checked = value;
        else input.value = String(value);
      }
      form.dispatchEvent(new Event('change'));
    }, values);
    await driver.wait(() => driver.executeScript(() => !document.getElementById('saved')!.hidden), 10_000);
    return driver.executeScript(() => ({
      possibleDisabled: (document.querySelector('form')!.elements.namedItem('showPossible') as HTMLInputElement).disabled,
    }));
  });
}

async function settledTabStats(url: string, expected: Partial<TabStats>): Promise<TabStats | null> {
  return onOptionsPage(async () => {
    let stats: TabStats | null = null;
    await driver.wait(async () => {
      stats = await driver.executeAsyncScript<TabStats | null>((pageUrl: string, done: (v: unknown) => void) => {
        void (async () => {
          const tab = (await browser.tabs.query({})).find((t) => t.url === pageUrl);
          if (tab?.id === undefined) return done(null);
          const key = `tab:${tab.id}`;
          const frames = (await browser.storage.session.get(key))[key] as Record<string, Omit<TabStats, 'badgeText'>> | undefined;
          const [top] = Object.values(frames ?? {});
          done(top ? { ...top, badgeText: await browser.action.getBadgeText({ tabId: tab.id }) } : null);
        })();
      }, url);
      const found = stats as TabStats | null;
      return found !== null && found.pending === 0 && Object.entries(expected).every(([key, value]) => found[key as keyof TabStats] === value);
    }, 10_000).catch(() => {});
    return stats;
  });
}

async function classify(path: string): Promise<Record<string, unknown>> {
  return driver.executeAsyncScript<Record<string, unknown>>(
    (url: string, done: (v: unknown) => void) => {
      browser.runtime
        .sendMessage({ type: 'classify', url })
        .then(done, (e: Error) => done({ thrown: String(e) }));
    },
    `${origin}${path}`,
  );
}

describe('content script', () => {
  it('marks images with AI metadata, including CSS backgrounds and late additions', async () => {
    await driver.get(`${origin}/`);
    const badges = await waitForBadges({ meta: ['ai'], bg: ['ai'], late: ['ai'], plain: ['ai', 'clean'] });
    expect(kindOf(badges, 'meta')).toBe('ai');
    expect(kindOf(badges, 'bg')).toBe('ai');
    expect(kindOf(badges, 'late')).toBe('ai');
    expect(badges.find((b) => b.owner === 'meta')?.text).toMatch(/^AI/);
    expect(['ai', 'clean']).toContain(kindOf(badges, 'plain'));
    expect(kindOf(badges, 'small')).toBeUndefined();
  }, 60_000);

  it('shows the result of every check while a badge is hovered and hides the badge on click', async () => {
    await driver.actions().move(await badgeCenter('plain')).perform();
    const plain = await openDetails();
    expect(plain?.rows.slice(0, 2)).toEqual(['clear', 'clear']);
    expect(['hit', 'clear']).toContain(plain?.rows[2]);
    expect(plain?.models).toEqual(model.models.map((m) => m.label));

    await driver.actions().move(await badgeCenter('meta')).perform();
    expect(await openDetails()).toEqual({ rows: ['hit', 'off', 'off'], models: [] });

    await driver.actions().move({ x: 5, y: 700 }).perform();
    await driver.sleep(400);
    expect(await openDetails()).toBeNull();

    await driver.actions().move(await badgeCenter('meta')).click().perform();
    expect(await openDetails()).toBeNull();
    expect(kindOf(await visibleBadges(), 'meta')).toBeUndefined();
  }, 60_000);

  it('checks images that scroll into view', async () => {
    await driver.executeScript(() => document.getElementById('far')!.scrollIntoView({ block: 'center' }));
    const badges = await waitForBadges({ far: ['ai'] });
    expect(kindOf(badges, 'far')).toBe('ai');
  }, 60_000);

  it('keeps badges on their images while the page scrolls, before the layer catches up', async () => {
    await waitForBadges({ far: ['ai'], docked: ['ai'] });
    const drift = await driver.executeScript<Record<string, number>>(() => {
      const badges = [...document.querySelector('ai-watermark-layer')!.shadowRoot!.querySelectorAll<HTMLElement>('.badge:not([hidden])')];
      const pairs = ['far', 'docked'].map((id) => {
        const image = document.getElementById(id)!;
        const r = image.getBoundingClientRect();
        const badge = badges.find((b) => {
          const c = b.getBoundingClientRect();
          return c.left >= r.left && c.right <= r.right && c.top >= r.top && c.bottom <= r.bottom;
        })!;
        return [id, image, badge] as const;
      });
      const offsets = () => pairs.map(([, image, badge]) => badge.getBoundingClientRect().top - image.getBoundingClientRect().top);
      const before = offsets();
      scrollBy(0, 60);
      const after = offsets();
      return Object.fromEntries(pairs.map(([id], i) => [id, after[i] - before[i]]));
    });
    expect(drift).toEqual({ far: 0, docked: 0 });
  }, 60_000);

  it('keeps badges above positioned content, inside scroll containers and below sticky bars', async () => {
    await driver.executeScript(() => document.getElementById('raised')!.scrollIntoView({ block: 'center' }));
    const badges = await waitForBadges({ raised: ['ai'], shown: ['ai'] });
    expect(badges.find((b) => b.owner === 'raised')).toMatchObject({ kind: 'ai', onTop: true });
    expect(kindOf(badges, 'shown')).toBe('ai');
    expect(kindOf(badges, 'clipped')).toBeUndefined();

    await driver.executeScript(() => scrollBy(0, document.getElementById('raised')!.getBoundingClientRect().top - 20));
    await driver.sleep(500);
    expect(kindOf(await visibleBadges(), 'raised')).toBeUndefined();
  }, 60_000);
});

describe('background', () => {
  it('aggregates the page progress for the popup and the toolbar badge', async () => {
    const pageHandle = await driver.getWindowHandle();
    await openExtensionPage('options.html');
    await driver.wait(until.elementLocated({ css: 'form' }), 10_000);
    let stats: TabStats | null = null;
    await driver.wait(async () => {
      stats = await driver.executeAsyncScript<TabStats | null>((done: (v: unknown) => void) => {
        void (async () => {
          const all = await browser.storage.session.get(null);
          const entry = Object.entries(all).find(([key]) => key.startsWith('tab:'));
          if (!entry) return done(null);
          const total = { flagged: 0, clean: 0, pending: 0, failed: 0 };
          for (const frame of Object.values(entry[1] as Record<string, typeof total>)) {
            for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += frame[key];
          }
          const badgeText = await browser.action.getBadgeText({ tabId: Number(entry[0].slice(4)) });
          done({ ...total, badgeText });
        })();
      });
      return stats !== null && stats.pending === 0 && stats.flagged + stats.clean === 9;
    }, 20_000).catch(() => {});
    expect(stats).toMatchObject({ pending: 0, failed: 0 });
    expect(stats!.flagged).toBeGreaterThanOrEqual(8);
    expect(stats!.flagged + stats!.clean).toBe(9);
    expect(stats!.badgeText).toBe(String(stats!.flagged));
    await driver.close();
    await driver.switchTo().window(pageHandle);
  }, 60_000);

  it('scores an image without metadata with the bundled model', async () => {
    await openExtensionPage('options.html');
    await driver.wait(until.elementLocated({ css: 'form' }), 10_000);
    const verdict = await classify('/plain.jpg');
    expect(verdict).toMatchObject({ ok: true, source: 'model', metadata: 'clear', watermark: 'clear' });
    expect(verdict.models).toHaveLength(model.models.length);
    expect(verdict.score).toBeGreaterThanOrEqual(0);
    expect(verdict.score).toBeLessThanOrEqual(1);
  }, 120_000);

  it.each(model.models)('keeps the WebGPU self-test value of $name in line with the bundled model', async (entry) => {
    const file = Object.keys(entry.files).find((name) => name.endsWith('.onnx'))!;
    const session = await ort.InferenceSession.create(`${DIST}/models/${entry.name}/${file}`);
    const [width, height] = inputShape(entry.input as InputSpec);
    const input = new ort.Tensor('float32', selfTestInput(width, height), [1, 3, height, width]);
    const feeds: Record<string, ort.Tensor> = { [session.inputNames[0]]: input };
    if ('videoInput' in entry && session.inputNames.includes(entry.videoInput)) feeds[entry.videoInput] = new ort.Tensor('bool', new Uint8Array([0]), [1]);
    const output = await session.run(feeds);
    expect((output[session.outputNames[0]].data as Float32Array)[0]).toBeCloseTo(entry.selfTestLogit, 3);
  });

  it('finds the SynthID pattern in the pixels of a rescaled image', async () => {
    expect(await classify('/synthid.png')).toEqual({ ok: true, score: 1, source: 'synthid', provider: 'google', metadata: 'clear' });
  }, 60_000);

  it("tells OpenAI's SynthID pattern apart from Google's", async () => {
    expect(await classify('/synthid-openai.png')).toEqual({ ok: true, score: 1, source: 'synthid', provider: 'openai', metadata: 'clear' });
  }, 60_000);

  it('reports the Amazon Nova Canvas pattern as an invisible watermark, not as SynthID', async () => {
    expect(await classify('/nova-canvas.png')).toEqual({ ok: true, score: 1, source: 'watermark', scheme: 'nova-canvas', metadata: 'clear' });
  }, 60_000);

  it('reports the visible Gemini logo as a watermark', async () => {
    expect(await classify('/gemini-logo.jpg')).toEqual({ ok: true, score: 1, source: 'watermark', scheme: 'gemini-visible', metadata: 'clear' });
  }, 60_000);

  it('reports the visible Kling logo as a watermark', async () => {
    expect(await classify('/kling-logo.jpg')).toEqual({ ok: true, score: 1, source: 'watermark', scheme: 'kling-visible', metadata: 'clear' });
  }, 60_000);

  it('reports the visible Grok mark as a watermark', async () => {
    expect(await classify('/grok-mark.jpg')).toEqual({ ok: true, score: 1, source: 'watermark', scheme: 'grok-visible', metadata: 'clear' });
  }, 60_000);

  it('reads a SynthID declaration from the C2PA manifest', async () => {
    expect(await classify('/synthid-c2pa.png')).toEqual({ ok: true, score: 1, source: 'metadata', reason: 'synthid' });
  }, 60_000);
});

describe('page that renders images inside shadow roots', () => {
  it('marks images in open, closed, nested, declarative and late shadow roots', async () => {
    await driver.get(`${origin}/shadow`);
    const badges = await waitForBadges({ open: ['ai'], closed: ['ai'], nested: ['ai'], late: ['ai'], declarative: ['ai'] });
    for (const owner of ['open', 'closed', 'nested', 'late', 'declarative']) expect(kindOf(badges, owner)).toBe('ai');
  }, 60_000);
});

describe('page that removes a frame whose content still changes', () => {
  it('raises no error in the content script of the removed frame', async () => {
    await contentScriptErrors();
    await driver.get(`${origin}/removed-frame`);
    await driver.wait(() => driver.executeScript(() => document.body.dataset.done === 'true'), 10_000);
    await driver.sleep(300);
    expect(await contentScriptErrors()).toEqual([]);
  }, 60_000);
});

describe('page that never goes idle', () => {
  it('still finds an image behind many elements', async () => {
    await driver.get(`${origin}/busy`);
    let state = { badges: 0, calm: false };
    await driver.wait(async () => {
      state = await driver.executeScript(() => ({
        badges: document.querySelector('ai-watermark-layer')?.shadowRoot?.querySelectorAll('.badge').length ?? 0,
        calm: document.body.dataset.calm === 'true',
      }));
      return state.badges > 0 || state.calm;
    }, 20_000);
    expect(state).toEqual({ badges: 1, calm: false });
  }, 60_000);
});

describe('page that is left while its images wait', () => {
  const checkedCount = () => badgeCount('.badge:not(.pending)');
  const cleanCount = () => badgeCount('.badge.clean');

  let left = 0;

  async function leaveForNextPage(): Promise<void> {
    await driver.get(`${origin}/next?after=${left++}`);
    await driver.wait(async () => (await checkedCount()) === 1, 25_000);
    expect(await badgeCount('.badge.clean')).toBe(1);
  }

  it('marks an image with AI metadata while the images before it still wait', async () => {
    await driver.get(`${origin}/crowded`);
    await driver.wait(async () => (await badgeCount('.badge.ai')) === 1, 20_000);
    expect(await pendingCount()).toBeGreaterThan(CROWD - 20);
    await leaveForNextPage();
  }, 60_000);

  it('checks the next page without working off the images left behind', async () => {
    await driver.get(`${origin}/crowded`);
    await driver.wait(async () => (await pendingCount()) >= CROWD - 20, 10_000);
    await leaveForNextPage();
  }, 60_000);

  it('checks the next page without working off the images a frame of another site left behind', async () => {
    await driver.get(`${origin}/framed`);
    await driver.switchTo().frame(0);
    await driver.wait(async () => (await pendingCount()) >= CROWD - 20, 10_000);
    await driver.switchTo().defaultContent();
    await leaveForNextPage();
  }, 60_000);

  it('checks its images again when it comes back from the history', async () => {
    await driver.get(`${origin}/crowded`);
    await driver.wait(async () => (await pendingCount()) >= CROWD - 20, 10_000);
    await driver.executeScript(() => ((window as { kept?: boolean }).kept = true));
    const cleanBefore = await cleanCount();
    await driver.get(`${origin}/frame`);
    await driver.navigate().back();
    expect(await driver.executeScript(() => (window as { kept?: boolean }).kept)).toBe(true);
    await driver.wait(async () => (await cleanCount()) > cleanBefore + 1, 30_000);
    expect(await badgeCount('.badge.failed')).toBe(0);
    await leaveForNextPage();
  }, 90_000);

  it('checks what is in view before the images that were scrolled past', async () => {
    await driver.get(`${origin}/scrolled`);
    await driver.wait(async () => (await pendingCount()) >= 6, 10_000);
    await driver.executeScript(() => window.scrollTo(0, 4000));
    await driver.wait(async () => (await badgeCount('.badge.ai')) === 3, 60_000);
    expect(await cleanCount()).toBeLessThan(5);
    await leaveForNextPage();
  }, 120_000);
});

describe('page with videos', () => {
  it('marks large videos with an AI label in their metadata, even while the player draws over a transparent one, and leaves the others without a badge', async () => {
    await driver.get(`${origin}/videos`);
    const badges = await waitForBadges({ manifest: ['ai'], source: ['ai'], aigc: ['ai'], transparent: ['ai'] });
    expect(badges.map(({ owner, kind }) => [owner, kind]).sort()).toEqual([
      ['aigc', 'ai'],
      ['manifest', 'ai'],
      ['source', 'ai'],
      ['transparent', 'ai'],
    ]);
    await driver.actions().move(await badgeCenter('aigc')).perform();
    expect(await openDetails()).toEqual({ rows: ['hit', 'off', 'off'], models: [] });
  }, 60_000);

  it('marks a playing video whose frames show the Sora logo in changing places', async () => {
    await driver.get(`${origin}/logo`);
    await waitForBadges({ sora: ['ai'] });
    await driver.actions().move(await badgeCenter('sora')).perform();
    expect((await openDetails())?.rows).toEqual(['clear', 'hit', 'off']);
  }, 60_000);

  it('keeps the score of a playing video in view and turns it into a warning, but not while that check is switched off', async () => {
    try {
      await saveOptions({ videoCheck: 'off' });
      await driver.get(`${origin}/suspicious`);
      await driver.sleep(5000);
      expect(await visibleBadges()).toEqual([]);
      await saveOptions({ videoCheck: 'economical' });
      expect(await waitForBadges({ player: ['clean'] }, 60_000)).toMatchObject([{ text: '' }]);
      expect(await waitForBadges({ player: ['possible'] }, 60_000)).toMatchObject([{ text: expect.stringMatching(/^AI\??\d{1,3} %$/) }]);
      await waitForVideoBadge('quiet', 16);
      expect(await videoBadge()).toMatchObject({ fromRight: 6, top: 0 });
      await driver.actions().move(await badgeCenter('player')).perform();
      expect((await openDetails())?.rows).toEqual(['clear', 'off', 'maybe']);
      await saveOptions({ videoCheck: 'off' });
      await driver.wait(async () => !(await visibleBadges()).length, 10_000);
    } finally {
      await saveOptions({ videoCheck: 'economical' });
    }
  }, 180_000);

  it('shrinks the badge of a playing video until the pointer moves over it or the video pauses', async () => {
    await driver.get(`${origin}/player`);
    await waitForVideoBadge('quiet');
    expect(await videoBadge()).toEqual({ look: 'quiet', fromRight: 6, top: 0, height: 4 });
    await driver.actions().move({ x: 100, y: 300 }).perform();
    await waitForVideoBadge('full');
    expect(await videoBadge()).toEqual({ look: 'full', fromRight: 6, top: 0, height: 20 });
    await waitForVideoBadge('quiet');
    await driver.executeScript(() => document.querySelector('video')!.pause());
    await waitForVideoBadge('full');
  }, 60_000);

  it('shows no badge while the page shows something in full screen', async () => {
    await driver.get(`${origin}/player`);
    await waitForVideoBadge('quiet');
    await driver.executeScript(() => document.addEventListener('click', () => void document.getElementById('player')!.requestFullscreen()));
    await driver.actions().move({ x: 100, y: 300 }).click().perform();
    await driver.wait(async () => !(await visibleBadges()).length, 10_000);
    await driver.executeScript(() => document.exitFullscreen());
    await waitForVideoBadge('full');
  }, 60_000);

  it('shows the badge of a still image only while no video plays over it', async () => {
    await driver.get(`${origin}/player`);
    await waitForVideoBadge('quiet');
    expect(await visibleBadges()).toHaveLength(1);
    await driver.executeScript(() => document.querySelector('video')!.remove());
    await driver.wait(async () => (await videoBadge()) === null && (await visibleBadges()).length === 1, 10_000);
    expect((await visibleBadges())[0].kind).toBe('ai');
  }, 60_000);
});

describe('page with a strict content security policy', () => {
  it('checks an image the page shows from a blob URL the content script may not fetch', async () => {
    await driver.get(`${origin}/strict`);
    const badges = await waitForBadges({ blob: ['ai'] });
    expect(kindOf(badges, 'blob')).toBe('ai');
  }, 60_000);
});

describe('page that offers larger variants', () => {
  it('reads metadata from the largest variant of the same image on the same origin, not from other crops', async () => {
    await driver.get(`${origin}/variants`);
    await waitForBadges({ srcset: ['ai', 'clean'], link: ['ai', 'clean'], cropped: ['ai', 'clean'], foreign: ['ai', 'clean'] });
    await openExtensionPage('options.html');
    await driver.wait(until.elementLocated({ css: 'form' }), 10_000);
    expect(await classify('/variant.jpg?srcset')).toMatchObject({ ok: true, source: 'metadata' });
    expect(await classify('/variant.jpg?link')).toMatchObject({ ok: true, source: 'metadata' });
    expect(await classify('/variant.jpg?cropped')).toMatchObject({ ok: true, source: 'model' });
    expect(await classify('/variant.jpg?foreign')).toMatchObject({ ok: true, source: 'model' });
  }, 60_000);
});

describe('page with an image the model scores between the two lower bounds of the weaker badge', () => {
  it('marks it with the weaker badge only while the option for the lower one is on and the threshold is above it', async () => {
    const page = `${origin}/tiers`;
    const borderlineBadge = async (kind: string) => (await waitForBadges({ borderline: [kind] })).find((b) => b.owner === 'borderline');
    await driver.get(page);
    try {
      const byDefault = await waitForBadges({ labeled: ['ai'], borderline: ['clean'] });
      expect(byDefault.find((b) => b.owner === 'labeled')).toMatchObject({ kind: 'ai', text: expect.stringMatching(/^AI(?!\?)/) });
      expect(kindOf(byDefault, 'borderline')).toBe('clean');
      const off = { flagged: 1, possible: 0, clean: 1, badgeText: '1' };
      expect(await settledTabStats(page, off)).toMatchObject(off);

      expect(await saveOptions({ showPossible: true })).toEqual({ possibleDisabled: false });
      expect(await borderlineBadge('possible')).toMatchObject({ kind: 'possible', text: expect.stringMatching(/^AI\?\d+ %$/) });
      await driver.actions().move(await badgeCenter('borderline')).perform();
      expect((await openDetails())?.rows).toEqual(['clear', 'clear', 'maybe']);
      const on = { flagged: 1, possible: 1, clean: 0, badgeText: '1' };
      expect(await settledTabStats(page, on)).toMatchObject(on);

      expect(await saveOptions({ threshold: model.possibleThresholdLow * 100 })).toEqual({ possibleDisabled: true });
      expect(await borderlineBadge('ai')).toMatchObject({ kind: 'ai', text: expect.stringMatching(/^AI\d+ %$/) });
    } finally {
      await saveOptions({ showPossible: false, threshold: model.threshold * 100 });
    }
  }, 120_000);
});

/** Runs the tests around it on a changed copy of the add-on. */
function useChangedAddon(change: (dir: string) => void): void {
  let changed: string;
  let main: [WebDriver, string];

  beforeAll(async () => {
    changed = mkdtempSync(join(tmpdir(), 'ai-watermark-changed-'));
    cpSync(DIST, changed, { recursive: true });
    change(changed);
    if (BROWSER === 'chrome') {
      main = [driver, extensionOrigin];
      driver = await startChrome(changed);
    } else {
      await firefoxDriver().installAddon(changed, true);
    }
  }, 180_000);

  afterAll(async () => {
    if (BROWSER === 'chrome') {
      await driver.quit();
      [driver, extensionOrigin] = main;
    } else {
      await firefoxDriver().installAddon(DIST, true);
    }
    rmSync(changed, { recursive: true, force: true });
  }, 60_000);
}

function edit(dir: string, file: string, change: (code: string) => string): void {
  writeFileSync(join(dir, file), change(readFileSync(join(dir, file), 'utf8')));
}

describe.skipIf(!existsSync(EXTRA_MODEL))('add-on that loads the extra model', () => {
  useChangedAddon((dir) => edit(dir, 'options.js', (code) => code.replaceAll('https://huggingface.co', origin)));

  const extraModelState = () =>
    driver.executeScript<{ checked: boolean; status: string | undefined; loading: boolean }>(() => {
      const shown = document.getElementById('extraModelStatus')!.textContent;
      return {
        checked: document.querySelector<HTMLInputElement>('[name=extraModel]')!.checked,
        status: ['Hint', 'Loading', 'Ready', 'Failed', 'Missing'].find((status) => browser.i18n.getMessage(`optionsExtraModel${status}`) === shown),
        loading: !document.getElementById('extraModelProgress')!.hidden,
      };
    });

  async function toggleExtraModel(status: string): Promise<{ checked: boolean }> {
    return onOptionsPage(async () => {
      await driver.wait(async () => (await extraModelState()).status !== undefined, 10_000);
      await driver.findElement({ css: '[name=extraModel]' }).click();
      await driver.wait(async () => (await extraModelState()).status === status, 60_000);
      return extraModelState();
    });
  }

  const modelsOf = async (path: string) => onOptionsPage(async () => ((await classify(path)) as { models: number[] }).models);

  afterAll(() => {
    extraModelFile = null;
  });

  it('stays with the bundled model when the download fails or the file is not the expected one', async () => {
    await driver.get(`${origin}/next?extra=1`);
    expect(await toggleExtraModel('Failed')).toMatchObject({ checked: false, loading: false });
    extraModelFile = Buffer.alloc(model.extraModel.bytes);
    expect(await toggleExtraModel('Failed')).toMatchObject({ checked: false, loading: false });
    expect(await modelsOf('/plain.jpg?extra')).toHaveLength(1);
  }, 120_000);

  it('scores images with both models once the file is stored, and with the bundled one after it was switched off', async () => {
    extraModelFile = readFileSync(EXTRA_MODEL);
    expect(await toggleExtraModel('Ready')).toMatchObject({ checked: true, loading: false });
    extraModelFile = null;
    expect(await modelsOf('/plain.jpg?extra')).toHaveLength(2);
    expect(await toggleExtraModel('Hint')).toMatchObject({ checked: false });
    expect(await modelsOf('/plain.jpg?extra')).toHaveLength(1);
  }, 180_000);

  it('keeps the self-test value of the extra model in line with its file', async () => {
    const { input, selfTestLogit } = model.extraModel;
    const session = await ort.InferenceSession.create(EXTRA_MODEL);
    const [width, height] = inputShape(input as InputSpec);
    const output = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', selfTestInput(width, height), [1, 3, height, width]) });
    expect((output[session.outputNames[0]].data as Float32Array)[0]).toBeCloseTo(selfTestLogit, 2);
  });
});

describe('add-on whose model runs get no answer until the worker runs on WASM', () => {
  async function addImage(query: string): Promise<void> {
    await driver.executeScript((src: string) => {
      const img = document.createElement('img');
      img.src = src;
      img.style.cssText = 'display:block;width:320px;height:240px';
      document.body.append(img);
    }, `/plain.jpg${query}`);
  }

  async function results(): Promise<{ clean: number; failed: number }> {
    return { clean: await badgeCount('.badge.clean'), failed: await badgeCount('.badge.failed') };
  }

  async function stopBackground(): Promise<void> {
    if (BROWSER === 'firefox') {
      await driver.wait(async () => (await backgroundState()) === 'stopped', 60_000);
      return;
    }
    const pageHandle = await driver.getWindowHandle();
    await openExtensionPage('options.html');
    await driver.executeAsyncScript((done: () => void) => void chrome.offscreen.closeDocument().then(done));
    await driver.close();
    await driver.switchTo().window(pageHandle);
  }

  if (BROWSER === 'firefox') {
    beforeAll(() => setIdleTimeout(15_000));
    afterAll(() => setIdleTimeout(null));
  }
  useChangedAddon((dir) => edit(dir, 'worker.js', (code) => HANGS_ON_WEBGPU + code));

  it('stays awake until the hanging run is given up and checks its image and the waiting ones on WASM', async () => {
    await driver.get(`${origin}/next?hanging=1`);
    await addImage('?hanging=2');
    await addImage('?hanging=3');
    await driver.wait(async () => (await badgeCount('.badge.pending')) === 3, 30_000);
    await driver.wait(async () => (await badgeCount('.badge.pending')) === 0, 90_000);
    expect(await results()).toEqual({ clean: 3, failed: 0 });
  }, 150_000);

  it('goes straight to WASM after the background page was stopped', async () => {
    await stopBackground();
    await addImage('?hanging=4');
    await driver.wait(async () => Object.values(await results()).reduce((sum, count) => sum + count) === 4, 30_000);
    expect(await results()).toEqual({ clean: 4, failed: 0 });
  }, 120_000);
});
