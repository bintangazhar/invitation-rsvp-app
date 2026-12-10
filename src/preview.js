// Link preview (WhatsApp, Instagram, X): title, description and image, set from admin mode. Crawlers do not run JavaScript, so the
// meta tags in index.html are rewritten here. Without a description of its own, the preview follows the event settings (date, time,
// dresscode); anything else left empty keeps what index.html says.
//   KV "preview"      { title, desc, image }   image = id of the uploaded picture, '' = public/og.jpg
//   KV "og:<id>"      a public picture set by the admin (this one, and the QRIS in qris.js), served at /api/og/<id>.jpg (the id is its hash, so a new picture gets a new URL)
import { clean, json, readConfig } from './admin.js';

const MAX_IMAGE = 1_000_000;

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// the default texts, for a config { start: "YYYY-MM-DDTHH:mm", dresscode }
export function defaultTexts({ start, dresscode }) {
  const [y, mo, d] = start.slice(0, 10).split('-').map(Number), time = `${start.slice(11, 16).replace(':', '.')} WIB`;
  const day = DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()], date = `${d} ${MONTHS[mo - 1]} ${y}`;
  const when = [`${day}, ${date}`, time, dresscode && `Dresscode ${dresscode}`].filter(Boolean).join(' · ');
  return {
    page: `IKOBASIK Seven Years Later, Chrome Nostalgia Edition. Ilmu Komunikasi FISIP UNTAN angkatan 2019. ${day}, ${date}, ${time}.`,
    og: `Seven Years Later · Chrome Nostalgia Edition · Ilmu Komunikasi FISIP UNTAN 2019 · ${when}`,
    twitter: `Seven Years Later · ${when}`,
    alt: `Undangan IKOBASIK 4.0 · Seven Years Later, ${day} ${date} pukul ${time}`,
  };
}

export async function readPreview(kv) {
  return { title: '', desc: '', image: '', ...((await kv.get('preview', 'json')) || {}) };
}

// base64 JPEG → { id } or { error, status }
export async function saveImage(kv, b64) {
  let bytes;
  try { bytes = Uint8Array.from(atob(String(b64)), c => c.charCodeAt(0)); } catch { return { error: 'Gambar tidak valid', status: 400 }; }
  if (bytes.length > MAX_IMAGE) return { error: 'Gambar terlalu besar', status: 413 };
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { error: 'Gambar harus JPEG', status: 400 };
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const id = [...hash.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
  await kv.put('og:' + id, bytes);
  return { id };
}

// PUT /api/admin/preview, body { title, desc, image }: image is a base64 JPEG, null for the default picture, or left out to keep the current one
export async function putPreview(request, env) {
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  if (!body || typeof body !== 'object') return json({ error: 'Data tidak valid' }, 400);
  let { image } = await readPreview(env.RSVP);
  if (body.image === null) image = '';
  else if (body.image !== undefined) {
    const saved = await saveImage(env.RSVP, body.image);
    if (saved.error) return json({ error: saved.error }, saved.status);
    image = saved.id;
  }
  const preview = { title: clean(body.title, 90), desc: clean(body.desc, 200), image };
  await env.RSVP.put('preview', JSON.stringify(preview));
  return json(preview);
}

export async function getOgImage(env, path) {
  const id = /^\/api\/og\/([0-9a-f]{16})\.jpg$/.exec(path)?.[1];
  const bytes = id && await env.RSVP.get('og:' + id, 'arrayBuffer');
  if (!bytes) return json({ error: 'Tidak ditemukan' }, 404);
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
}

export async function servePage(request, env) {
  let p, text;
  try {
    const [preview, config] = await Promise.all([readPreview(env.RSVP), readConfig(env.RSVP)]);
    p = preview; text = defaultTexts(config);
  } catch (e) { console.error('preview settings unavailable', e); return env.ASSETS.fetch(request); } // the invitation must open anyway

  // the file's ETag says nothing about the rewritten tags, so never answer 304
  const headers = new Headers(request.headers);
  headers.delete('if-none-match'); headers.delete('if-modified-since');
  const page = await env.ASSETS.fetch(new Request(request, { headers }));
  if (!page.headers.get('content-type')?.includes('text/html')) return page;
  const res = new Response(page.body, page);
  res.headers.delete('etag'); res.headers.delete('last-modified');
  res.headers.set('cache-control', 'no-cache');

  const rw = new HTMLRewriter();
  const set = (names, value) => names.forEach(n => rw.on(`meta[property="${n}"], meta[name="${n}"]`, { element: e => { e.setAttribute('content', value); } }));
  if (p.title) set(['og:title', 'twitter:title'], p.title);
  set(['description'], text.page);
  set(['og:description'], p.desc || text.og);
  set(['twitter:description'], p.desc || text.twitter);
  if (!p.image) set(['og:image:alt'], text.alt);
  if (p.image) {
    set(['og:image', 'twitter:image'], `${new URL(request.url).origin}/api/og/${p.image}.jpg`);
    set(['og:image:alt'], p.title || 'Undangan IKOBASIK 4.0');
  }
  return rw.transform(res);
}
