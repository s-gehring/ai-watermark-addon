import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const NEEDS_ATTENTION = 4;
const API = 'https://chromewebstore.googleapis.com';
const UPLOADING = new Set(['IN_PROGRESS', 'UPLOAD_IN_PROGRESS']);

const [command, zip] = process.argv.slice(2);
const { CWS_SERVICE_ACCOUNT_KEY: keyJson, CWS_PUBLISHER_ID: publisher, CWS_EXTENSION_ID: extension } = process.env;
if (!keyJson || !publisher || !extension || !(command === 'status' || (command === 'submit' && zip))) {
  console.error('Usage: CWS_SERVICE_ACCOUNT_KEY=… CWS_PUBLISHER_ID=… CWS_EXTENSION_ID=… node scripts/cws.mjs submit <extension.zip> | status');
  process.exit(1);
}

const key = JSON.parse(keyJson);
const item = `publishers/${publisher}/items/${extension}`;
const base64url = (data) => Buffer.from(data).toString('base64url');

async function call(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}\n${await res.text()}`);
  return res.json();
}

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

const authorization = `Bearer ${await accessToken()}`;
const api = (path, init = {}) => call(`${API}${path}`, { ...init, headers: { Authorization: authorization, ...init.headers } });
const fetchStatus = () => api(`/v2/${item}:fetchStatus`);

async function submit() {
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

async function status() {
  const { publishedItemRevisionStatus: live, submittedItemRevisionStatus: submitted, takenDown, warned } = await fetchStatus();
  const describe = (revision) => `${revision.distributionChannels?.map((channel) => channel.crxVersion).join(', ') || '?'} ${revision.state}`;
  console.log(`published ${live ? describe(live) : 'none'}`);
  if (submitted) console.log(`submitted ${describe(submitted)}`);
  if (warned) console.log('warned    for a policy violation');
  if (takenDown) console.log('taken down for a policy violation');
  if (warned || takenDown || submitted?.state === 'REJECTED') process.exit(NEEDS_ATTENTION);
}

await (command === 'submit' ? submit() : status());
