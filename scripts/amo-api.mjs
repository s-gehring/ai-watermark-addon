import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const manifest = JSON.parse(await readFile(join(root, 'src', 'manifest.json'), 'utf8'));

export const addonUrl = `https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(manifest.browser_specific_settings.gecko.id)}/`;

const base64url = (data) => Buffer.from(data).toString('base64url');

function authorization() {
  const { AMO_JWT_ISSUER: issuer, AMO_JWT_SECRET: secret } = process.env;
  if (!issuer || !secret) throw new Error('AMO_JWT_ISSUER and AMO_JWT_SECRET must be set');
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ iss: issuer, jti: randomUUID(), iat: now, exp: now + 60 }));
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `JWT ${header}.${payload}.${signature}`;
}

export async function amo(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: authorization(), ...init.headers } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}\n${await res.text()}`);
  return res;
}
