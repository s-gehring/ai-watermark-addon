import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const root = new URL('..', import.meta.url).pathname;
const read = (...path) => readFile(join(root, ...path), 'utf8');

export const listing = JSON.parse(await read('store', 'listing.json'));
export const locales = (await readdir(join(root, 'src', '_locales'))).sort();
export const amoLocale = (locale) => (locale === 'en' ? 'en-US' : locale);

const translated = async (load) => Object.fromEntries(await Promise.all(locales.map(async (locale) => [locale, await load(locale)])));
const messages = await translated(async (locale) => JSON.parse(await read('src', '_locales', locale, 'messages.json')));
const descriptions = await translated(async (locale) => (await read('store', `description.${locale}.md`)).trim());
const forAmo = (values) => Object.fromEntries(Object.entries(values).map(([locale, value]) => [amoLocale(locale), value]));

export const plainText = (markdown) => markdown.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^- /gm, '• ');

export async function screenshots() {
  return Promise.all(
    listing.screenshots.map(async ({ image, background, caption }, index) => ({
      name: `screenshot-${index + 1}.jpg`,
      caption,
      data: await sharp(join(root, image)).resize(1280, 800, { fit: 'contain', background }).jpeg({ quality: 90 }).toBuffer(),
    })),
  );
}

export async function amoMetadata() {
  const base = JSON.parse(await read('amo-metadata.json'));
  const field = (key) => forAmo(Object.fromEntries(locales.map((locale) => [locale, messages[locale][key].message])));
  return {
    ...base,
    name: field('extName'),
    summary: field('extDescription'),
    description: forAmo(descriptions),
    homepage: { 'en-US': listing.homepage },
    support_url: { 'en-US': listing.support },
  };
}

async function writeChromeListing(dir) {
  await mkdir(dir, { recursive: true });
  for (const locale of locales) await writeFile(join(dir, `description.${locale}.txt`), `${plainText(descriptions[locale])}\n`);
  for (const { name, data } of await screenshots()) await writeFile(join(dir, name), data);
  await writeFile(join(dir, 'urls.txt'), `Homepage URL: ${listing.homepage}\nSupport URL: ${listing.support}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, dir] = process.argv.slice(2);
  if (command === 'amo') console.log(JSON.stringify(await amoMetadata(), null, 2));
  else if (command === 'chrome' && dir) await writeChromeListing(dir);
  else {
    console.error('Usage: node scripts/listing.mjs amo | chrome <dir>');
    process.exit(1);
  }
}
