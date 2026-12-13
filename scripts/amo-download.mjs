import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { addonUrl, amo } from './amo-api.mjs';

const PENDING = 3;
const DISABLED = 4;

const [version, dest] = process.argv.slice(2);
if (!version || !dest || !process.env.AMO_JWT_ISSUER || !process.env.AMO_JWT_SECRET) {
  console.error('Usage: AMO_JWT_ISSUER=… AMO_JWT_SECRET=… node scripts/amo-download.mjs <version> <dest.xpi>');
  process.exit(1);
}

const { file } = await (await amo(`${addonUrl}versions/v${version}/`)).json();
console.log(`${version}: ${file?.status ?? 'no file yet'}`);

if (file?.status === 'disabled') process.exit(DISABLED);
if (file?.status !== 'public') process.exit(PENDING);

const buf = Buffer.from(await (await amo(file.url)).arrayBuffer());
const hash = `sha256:${createHash('sha256').update(buf).digest('hex')}`;
if (file.hash && file.hash !== hash) throw new Error(`checksum mismatch: expected ${file.hash}, got ${hash}`);
await writeFile(dest, buf);
console.log(`saved    ${dest} (${(buf.length / 1e6).toFixed(1)} MB)`);
