// Admin + site config handlers. KV binding: RSVP. Secrets: ADMIN_KEY and optional DOOR_KEY (sent as "Authorization: Bearer <key>").
//   GET    /api/config            public: event info, and the id of the QRIS picture
//   GET    /api/admin/rsvp        every RSVP, with phone numbers
//   DELETE /api/admin/rsvp        body { id } removes one RSVP and fixes the public count/list
//   PUT    /api/admin/config      body { venue, htm, start, deadline, dresscode, outfit, needProof } sets venue, ticket price (rupiah), start (WIB, "YYYY-MM-DDTHH:mm"), the RSVP deadline that is shown ("YYYY-MM-DD", '' = none; new RSVPs stay possible), dresscode, outfit chips, whether a new RSVP must come with proof of payment, and the price of one session of the photobooth remote (boothPrice, 0 = closed; src/booth.js), and the photobooth countdown before each picture (countdown, 1 to 10 seconds), and whether the photobooth gallery is open to anyone (galleryOpen)
//   PUT    /api/admin/grant       body { id, on } gives (or takes back) a day pass without proof of payment, see proof.js
//   PUT    /api/admin/preview     link preview (title, description, image), see preview.js
//   GET    /api/admin/proof       ?id= one proof of payment (JPEG); DELETE removes one that is not a payment, see proof.js
//   PUT    /api/admin/qris        QRIS picture, see qris.js
//   PUT    /api/admin/rundown     event rundown, see rundown.js
//   *      /api/admin/checkin     door check-in, see checkin.js
import { checkinLog, checkinRoute } from './checkin.js';
import { dropProof, getProof, grantPass, isLocked, rejectProof } from './proof.js';
import { defaultTexts, putPreview, readPreview } from './preview.js';
import { putQris, readQris } from './qris.js';
import { putRundown, readRundown } from './rundown.js';

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const DEFAULT_CONFIG = { venue: '', htm: 75000, start: '2026-12-18T16:00', deadline: '2026-12-17', dresscode: 'Y2K!', outfit: ['Baggy jeans', 'Baby tee', 'Kacamata tinted', 'Hijab warna pop', 'Aksen metalik'], needProof: false, boothPrice: 10000, countdown: 5, galleryOpen: false };
const MAX_HTM = 10_000_000;

// the part of a record key that identifies a guest: 'rsvp:' + nameKey(name)
export const nameKey = name => name.toLowerCase().replace(/\|/g, ' ');

// the organiser: always pass No. 001 (nobody else is given 001) and a day pass that is never locked for lack of proof of payment
export const isOwner = name => nameKey(String(name ?? '')) === 'bintang azhar';

// phone numbers compare by digits only, and +62 812… / 62812… / 0812… are the same number. Too short = not a real number.
export function normPhone(p) {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.startsWith('62')) d = '0' + d.slice(2);
  else if (d.startsWith('8')) d = '0' + d;
  return d.length >= 8 ? d : '';
}

// On the local dev server (npm run dev) no key is needed. Vite fills this in while building, so in a deployed Worker it is the constant false.
export const DEV = import.meta.env.DEV;

const sha256 = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function sameKey(given, key) {
  if (!key) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(key)]);
  // digests are equal length; XOR-accumulate so timing does not reveal how many bytes matched
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// 'admin' can do everything; 'door' (optional secret DOOR_KEY) can only check guests in and is not shown phone numbers
export async function getRole(request, env) {
  if (DEV) return 'admin';
  const m = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  if (await sameKey(m[1], env.ADMIN_KEY)) return 'admin';
  return (await sameKey(m[1], env.DOOR_KEY)) ? 'door' : null;
}

// the cancel token belongs to the guest's own device and never leaves the server again
export const forAdmin = ({ token, ...rsvp }) => rsvp;
// what the door gets to see of an RSVP. Older ids are "rsvp:name|phone", but the id is needed to check someone in.
export const forDoor = ({ id, no, name, partner, kids, locked }) => ({ id, no, name, partner, kids, locked });

export async function readConfig(kv) {
  return { ...DEFAULT_CONFIG, ...((await kv.get('config', 'json')) || {}) };
}

export async function listAll(kv) {
  const entries = [];
  let cursor;
  do {
    const page = await kv.list({ prefix: 'rsvp:', cursor });
    const rows = await Promise.all(page.keys.map(async k => { const v = await kv.get(k.name, 'json'); return v && { id: k.name, ...v }; }));
    entries.push(...rows.filter(Boolean));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return entries;
}

export async function getConfig(request, env) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  const [config, qris, voucherOn] = await Promise.all([readConfig(env.RSVP), readQris(env.RSVP), env.RSVP.get('voucher-on').then(v => v !== '0')]);
  return json({ ...config, qris, autoPay: !!env.PAYKITA_KEY, voucherOn }); // autoPay: the photobooth remote is paid through PayKita, src/booth.js
}

export async function adminRoute(request, env, ctx, path) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  if (!env.ADMIN_KEY && !DEV) return json({ error: 'ADMIN_KEY belum dipasang' }, 503);
  const role = await getRole(request, env);
  if (!role) return json({ error: 'Kunci salah' }, 401);

  if (path === '/api/admin/checkin') return checkinRoute(request, env, ctx, role);

  if (path === '/api/admin/rsvp' && request.method === 'GET') {
    const [entries, config, checkins, preview, rundown, qris] = await Promise.all([listAll(env.RSVP), readConfig(env.RSVP), checkinLog(ctx).all(), readPreview(env.RSVP), readRundown(env.RSVP), readQris(env.RSVP)]);
    entries.sort((a, b) => a.no - b.no);
    return json({ role, entries: entries.map(r => ({ ...r, locked: isLocked(r, config.htm) })).map(role === 'door' ? forDoor : forAdmin), config, checkins, preview, previewDesc: defaultTexts(config).og, rundown, qris });
  }

  // everything below changes RSVPs or the event, or shows payments
  if (role !== 'admin') return json({ error: 'Kunci ini hanya untuk check-in' }, 403);

  if (path === '/api/admin/rsvp' && request.method === 'DELETE') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Data tidak valid' }, 400); }
    const id = String(body.id || '');
    if (!id.startsWith('rsvp:')) return json({ error: 'ID tidak valid' }, 400);
    const gone = await env.RSVP.get(id, 'json');
    await env.RSVP.delete(id);
    await dropProof(env.RSVP, gone);
    await checkinLog(ctx).remove(id); // the same name may RSVP again and must not start out as checked in
    // rebuild the public index from what is left; `nums` is the set of pass numbers in use, so the freed one is handed out again
    const left = (await listAll(env.RSVP)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const idx = {
      count: left.length,
      nums: left.map(r => r.no).sort((a, b) => a - b),
      phones: Object.fromEntries(left.filter(r => normPhone(r.phone)).map(r => [normPhone(r.phone), r.id])),
      recent: left.map(({ name, partner, kids }) => ({ name, partner, kids })),
    };
    await env.RSVP.put('index', JSON.stringify(idx));
    return json({ ok: true, count: idx.count });
  }

  if (path === '/api/admin/proof' && request.method === 'GET') return getProof(request, env);
  if (path === '/api/admin/proof' && request.method === 'DELETE') return rejectProof(request, env);
  if (path === '/api/admin/grant' && request.method === 'PUT') return grantPass(request, env);
  if (path === '/api/admin/preview' && request.method === 'PUT') return putPreview(request, env);
  if (path === '/api/admin/qris' && request.method === 'PUT') return putQris(request, env);
  if (path === '/api/admin/rundown' && request.method === 'PUT') return putRundown(request, env);

  if (path === '/api/admin/config' && request.method === 'PUT') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Data tidak valid' }, 400); }
    const venue = clean(body.venue, 80);
    const htm = Math.round(Number(body.htm));
    if (!Number.isFinite(htm) || htm < 0 || htm > MAX_HTM) return json({ error: 'HTM harus angka 0 sampai 10.000.000' }, 400);
    // the rest is optional so older callers keep working; anything not sent keeps its current value
    const cur = await readConfig(env.RSVP);
    let start = cur.start;
    if (body.start !== undefined) {
      start = String(body.start);
      const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(start);
      const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
      const real = d && d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && d.getUTCHours() === +m[4] && d.getUTCMinutes() === +m[5];
      if (!real || +m[1] < 2000 || +m[1] > 2100) return json({ error: 'Tanggal atau jam tidak valid' }, 400);
    }
    let { deadline } = cur;
    if (body.deadline !== undefined) {
      deadline = String(body.deadline);
      const d = new Date(deadline + 'T00:00:00Z');
      if (deadline && !(/^20\d\d-\d\d-\d\d$/.test(deadline) && !isNaN(d) && d.toISOString().startsWith(deadline))) return json({ error: 'Batas RSVP tidak valid' }, 400);
    }
    const dresscode = body.dresscode === undefined ? cur.dresscode : clean(body.dresscode, 40);
    const rawOutfit = body.outfit === undefined ? cur.outfit : Array.isArray(body.outfit) ? body.outfit : String(body.outfit).split(',');
    const outfit = rawOutfit.map(x => clean(x, 24)).filter(Boolean).slice(0, 8);
    const needProof = body.needProof === undefined ? cur.needProof : body.needProof === true;
    let { boothPrice } = cur;
    if (body.boothPrice !== undefined) {
      boothPrice = Math.round(Number(body.boothPrice));
      if (!Number.isFinite(boothPrice) || boothPrice < 0 || boothPrice > MAX_HTM) return json({ error: 'Harga photobooth remote harus angka 0 sampai 10.000.000' }, 400);
    }
    let { countdown } = cur;
    if (body.countdown !== undefined) {
      countdown = Math.round(Number(body.countdown));
      if (!Number.isFinite(countdown) || countdown < 1 || countdown > 10) return json({ error: 'Hitung mundur harus angka 1 sampai 10 detik' }, 400);
    }
    const galleryOpen = body.galleryOpen === undefined ? cur.galleryOpen : body.galleryOpen === true;
    const cfg = { venue, htm, start, deadline, dresscode, outfit, needProof, boothPrice, countdown, galleryOpen };
    await env.RSVP.put('config', JSON.stringify(cfg));
    return json({ ...cfg, previewDesc: defaultTexts(cfg).og });
  }

  return json({ error: 'Tidak ditemukan' }, 404);
}
