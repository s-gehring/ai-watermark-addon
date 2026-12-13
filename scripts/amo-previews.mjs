import { addonUrl, amo } from './amo-api.mjs';
import { amoLocale, screenshots } from './listing.mjs';

const { previews: old } = await (await amo(addonUrl)).json();

for (const [position, { name, data, caption }] of (await screenshots()).entries()) {
  const form = new FormData();
  form.set('image', new Blob([data], { type: 'image/jpeg' }), name);
  const { id } = await (await amo(`${addonUrl}previews/`, { method: 'POST', body: form })).json();
  const captions = Object.fromEntries(Object.entries(caption).map(([locale, text]) => [amoLocale(locale), text]));
  await amo(`${addonUrl}previews/${id}/`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ caption: captions, position }),
  });
  console.log(`uploaded ${name}`);
}

for (const { id } of old) {
  await amo(`${addonUrl}previews/${id}/`, { method: 'DELETE' });
  console.log(`deleted  preview ${id}`);
}
