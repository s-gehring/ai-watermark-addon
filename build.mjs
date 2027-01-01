import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const root = new URL('.', import.meta.url).pathname;
const watch = process.argv.includes('--watch');
const requested = process.argv.find((arg) => arg.startsWith('--target='))?.slice('--target='.length);
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const { models, extraModel } = JSON.parse(await readFile(join(root, 'model.json'), 'utf8'));
const modelFiles = [...models, extraModel].flatMap((model) => Object.keys(model.files).map((file) => join(model.name, file)));
const CHROME_ICON_SIZES = [16, 32, 48, 128];

const exists = (path) => stat(path).then(() => true, () => false);

for (const file of modelFiles) {
  if (!(await exists(join(root, 'vendor', 'models', file)))) {
    console.error('Model files missing. Run `npm run fetch-model` first.');
    process.exit(1);
  }
}

// Extension pages forbid eval, so ORT's one `new Function` (Embind method calls) can only throw; web-ext lint rejects it.
const throwInsteadOfEval = {
  name: 'throw-instead-of-eval',
  setup(build) {
    build.onLoad({ filter: /onnxruntime-web[\\/]dist[\\/]ort\.jspi\.bundle\.min\.mjs$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const parts = source.split('new Function(');
      if (parts.length !== 2) throw new Error(`expected one new Function in ${path}, found ${parts.length - 1}`);
      return { contents: parts.join('(() => { throw new EvalError("eval is blocked in extensions"); })('), loader: 'js' };
    });
  },
};

const chromeIcons = (sizes) => Object.fromEntries(sizes.map((size) => [size, `icons/icon-${size}.png`]));

function chromeManifest({ browser_specific_settings: _, background: __, action: { default_area: ___, ...action }, ...manifest }) {
  return {
    ...manifest,
    minimum_chrome_version: '140',
    icons: chromeIcons(CHROME_ICON_SIZES),
    permissions: [...manifest.permissions, 'offscreen'],
    background: { service_worker: 'background.js', type: 'module' },
    action: { ...action, default_icon: chromeIcons([16, 32]) },
  };
}

async function renderChromeIcons(out) {
  await mkdir(join(out, 'icons'), { recursive: true });
  const svg = join(root, 'src', 'icons', 'icon.svg');
  await Promise.all(
    CHROME_ICON_SIZES.map((size) => sharp(svg, { density: 600 }).resize(size, size).png().toFile(join(out, 'icons', `icon-${size}.png`))),
  );
}

const TARGETS = {
  firefox: {
    esbuild: 'firefox140',
    background: { background: 'src/background/index.ts' },
    inject: [],
    manifest: (manifest) => manifest,
    copies: [['src/icons', 'icons']],
    icons: async () => {},
  },
  chrome: {
    esbuild: 'chrome140',
    background: { background: 'src/chrome/service-worker.ts', offscreen: 'src/chrome/offscreen.ts' },
    inject: ['src/chrome/browser.ts'],
    manifest: chromeManifest,
    copies: [['src/chrome/offscreen.html', 'offscreen.html']],
    icons: renderChromeIcons,
  },
};

const names = requested ? [requested] : Object.keys(TARGETS);
for (const name of names) {
  if (!TARGETS[name]) {
    console.error(`Unknown target ${name}. Use ${Object.keys(TARGETS).join(' or ')}.`);
    process.exit(1);
  }
}

async function buildTarget(name) {
  const target = TARGETS[name];
  const out = join(root, 'dist', name);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  const common = {
    bundle: true,
    target: target.esbuild,
    inject: target.inject,
    sourcemap: watch ? 'inline' : false,
    minify: !watch,
    legalComments: 'linked',
    logLevel: 'info',
  };
  const configs = [
    {
      ...common,
      entryPoints: { ...target.background, worker: 'src/background/worker.ts', marks: 'src/background/marks-worker.ts' },
      format: 'esm',
      supported: { 'dynamic-import': false },
      plugins: [throwInsteadOfEval],
      outdir: out,
    },
    {
      ...common,
      entryPoints: {
        content: 'src/content/index.ts',
        popup: 'src/popup/popup.ts',
        options: 'src/options/options.ts',
      },
      format: 'iife',
      outdir: out,
    },
    // runs in the page's own context, where the extension's API does not exist
    {
      ...common,
      inject: [],
      entryPoints: { 'youtube-page': 'src/content/youtube-page.ts' },
      format: 'iife',
      outdir: out,
    },
  ];

  const manifest = target.manifest(JSON.parse(await readFile(join(root, 'src', 'manifest.json'), 'utf8')));
  manifest.version = pkg.version;
  await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));

  const copies = [
    ...target.copies,
    ['LICENSE', 'LICENSE'],
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
    ['src/_locales', '_locales'],
    ['src/shared/ui.css', 'ui.css'],
    ['src/background/synthid-templates', 'synthid-templates'],
    ['src/popup/popup.html', 'popup.html'],
    ['src/popup/popup.css', 'popup.css'],
    ['src/options/options.html', 'options.html'],
    ['src/options/options.css', 'options.css'],
    ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'ort/ort-wasm-simd-threaded.wasm'],
    ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jspi.wasm', 'ort/ort-wasm-simd-threaded.jspi.wasm'],
  ];
  for (const [from, to] of copies) {
    await cp(join(root, from), join(out, to), { recursive: true });
  }
  for (const file of modelFiles) {
    await cp(join(root, 'vendor', 'models', file), join(out, 'models', file));
  }
  await target.icons(out);

  if (watch) {
    for (const config of configs) await (await context(config)).watch();
  } else {
    await Promise.all(configs.map((config) => build(config)));
  }
}

await Promise.all(names.map(buildTarget));
