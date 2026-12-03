import { createHash, createSign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const PENDING = 3;
const NOT_PUBLISHED = 4;
const NEEDS_ATTENTION = 4;
const API = 'https://chromewebstore.googleapis.com';
const UPDATE_CHECK = 'https://clients2.google.com/service/update2/crx';
const UPLOADING = new Set(['IN_PROGRESS', 'UPLOAD_IN_PROGRESS']);

const [command, ...args] = process.argv.slice(2);
const { CWS_SERVICE_ACCOUNT_KEY: keyJson, CWS_PUBLISHER_ID: publisher, CWS_EXTENSION_ID: extension } = process.env;
const valid = { submit: 1, crx: 2, status: 0 }[command] === args.length;
if (!keyJson || !publisher || !extension || !valid) {
  console.error(
    'Usage: CWS_SERVICE_ACCOUNT_KEY=… CWS_PUBLISHER_ID=… CWS_EXTENSION_ID=… node scripts/cws.mjs submit <extension.zip> | crx <version> <dest.crx> | status',
  );
  process.exit(1);
}

const key = JSON.parse(keyJson);
const item = `publishers/${publisher}/items/${extension}`;
const base64url = (data) => Buffer.from(data).toString('base64url');

async function get(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}\n${await res.text()}`);
  return res;
}
const call = async (url, init) => (await get(url, init)).json();

async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.private_key_id }));
  const claims = base64url(
    JSON.stringify({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/chromewebstore', aud: key.token_uri, iat: now, exp: now + 3600 }),
  );
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(key.private_key, 'base64url');
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${signature}` });
  return (await call(key.token_uri, { method: 'POST', body })).access_token;
}

let token;
async function api(path, init = {}) {
  token ??= await accessToken();
  return call(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } });
}
const fetchStatus = () => api(`/v2/${item}:fetchStatus`);
const versionsOf = (revision) => revision?.distributionChannels?.map((channel) => channel.crxVersion).filter(Boolean) ?? [];

function compareVersions(a, b) {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

async function submit([zip]) {
  const body = await readFile(zip);
  const upload = await api(`/upload/v2/${item}:upload`, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body });
  let state = upload.uploadState;
  for (let attempt = 0; UPLOADING.has(state) && attempt < 60; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    state = (await fetchStatus()).lastAsyncUploadState;
  }
  if (state !== 'SUCCEEDED') throw new Error(`upload of ${zip} ended with ${state}`);
  console.log(`uploaded  ${upload.crxVersion ?? zip}`);

  const published = await api(`/v2/${item}:publish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  for (const { reason, description } of published.warningInfo?.warnings ?? []) console.warn(`warning   ${reason}: ${description}`);
  console.log(`submitted ${published.state}`);
}

async function crx([version, dest]) {
  const query = new URLSearchParams({ prodversion: '999.0', acceptformat: 'crx3', x: `id=${extension}&uc` });
  const updateCheck = (await (await get(`${UPDATE_CHECK}?${query}`)).text()).match(/<updatecheck\b[^>]*>/)?.[0] ?? '';
  const attribute = (name) => updateCheck.match(new RegExp(` ${name}="([^"]*)"`))?.[1]?.replaceAll('&amp;', '&');

  if (attribute('version') === version) {
    const data = Buffer.from(await (await get(attribute('codebase'))).arrayBuffer());
    const hash = createHash('sha256').update(data).digest('hex');
    if (hash !== attribute('hash_sha256')) throw new Error(`checksum mismatch: expected ${attribute('hash_sha256')}, got ${hash}`);
    await writeFile(dest, data);
    console.log(`saved     ${dest} (${(data.length / 1e6).toFixed(1)} MB)`);
    return;
  }

  const { publishedItemRevisionStatus: live, submittedItemRevisionStatus: submitted, takenDown } = await fetchStatus();
  if (takenDown) throw new Error('the item is taken down for a policy violation');
  const published = versionsOf(live);
  const inReview = versionsOf(submitted);
  console.log(`${version}: published ${published.join(', ') || 'none'}, submitted ${inReview.join(', ') || '?'} ${submitted?.state ?? 'none'}`);
  if (published.includes(version)) process.exit(PENDING);
  if (published.some((other) => compareVersions(other, version) > 0)) process.exit(NOT_PUBLISHED);
  if (submitted && (inReview.length === 0 || inReview.includes(version))) {
    process.exit(['PENDING_REVIEW', 'STAGED'].includes(submitted.state) ? PENDING : NOT_PUBLISHED);
  }
  process.exit(NOT_PUBLISHED);
}

async function status() {
  const { publishedItemRevisionStatus: live, submittedItemRevisionStatus: submitted, takenDown, warned } = await fetchStatus();
  console.log(`published ${versionsOf(live).join(', ') || 'none'}${live ? ` ${live.state}` : ''}`);
  if (submitted) console.log(`submitted ${versionsOf(submitted).join(', ') || '?'} ${submitted.state}`);
  if (warned) console.log('warned    for a policy violation');
  if (takenDown) console.log('taken down for a policy violation');
  if (warned || takenDown) process.exit(NEEDS_ATTENTION);
}

await { submit, crx, status }[command](args);
