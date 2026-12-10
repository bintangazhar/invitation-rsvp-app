// Photobooth (public/photobooth.html, one laptop or tablet at the venue) and its gallery (public/galeri.html). One day pass = one session:
// 2 minutes to pick a frame, then 5 minutes to take the pictures. The clock lives here, so reloading the page does not give more time.
//   POST   /api/booth/login      admin key → { token }. The booth keeps only this token: it can run sessions, nothing else
//   POST   /api/booth/scan       { code } (QR text from the day pass) starts a session, or continues the one that is still running
//   POST   /api/booth/frame      { id, frame } the frame is chosen, the 5 minutes start
//   POST   /api/booth/back       { id } back to choosing a frame, with the time that was left for it (at least 30 seconds)
//   POST   /api/booth/done       { id, empty } session over; `empty` (not one picture taken) gives the pass its session back
//   PUT    /api/booth/upload     ?id=<session>&file=<see FILES>, body: the file → R2 (binding PHOTOS), as "<session>/<file>"
//   GET    /api/booth/sessions   admin key: every session. POST { id } lets that pass have another one; DELETE { id } deletes its pictures
//   POST   /api/galeri           { no, name } (from a day pass): every session with pictures, newest first
//   GET    /api/foto/<session>         one session, for who has the link (the QR on the result screen)
//   GET    /api/foto/<session>/<file>  a picture or the live video. Session ids are random, so only who got one from above can open these
import { DurableObject } from 'cloudflare:workers';
import { clean, DEV, getRole, json } from './admin.js';
import { findPass, parsePass } from './checkin.js';
import { checkLocked } from './proof.js';

const FRAME_MS = 2 * 60_000, PHOTO_MS = 5 * 60_000, BACK_MS = 60_000;
const GRACE_MS = 5_000; // the choice is sent when the booth's own clock reaches 0, so it arrives a little late
const TOKEN_MS = 14 * 86_400_000;
const MAX_UPLOAD = 25_000_000;
// what a session can hold: the finished frame, a small copy for the gallery, the separate pictures, the 5 second live version of the frame, and
// the pictures without the frame as a slideshow. The number is the bit in `sessions.files`: never change one, new files get a free one (up to 30)
const BITS = { 'strip.jpg': 0, 'thumb.jpg': 1, 'foto-1.jpg': 2, 'foto-2.jpg': 3, 'foto-3.jpg': 4, 'foto-4.jpg': 5, 'foto-5.jpg': 6, 'foto-6.jpg': 7, 'foto-7.jpg': 22, 'foto-8.jpg': 25, 'live.mp4': 8, 'live.webm': 9, 'slide.mp4': 28, 'slide.webm': 29 };
const FILES = Object.keys(BITS);
const TYPES = { jpg: 'image/jpeg', mp4: 'video/mp4', webm: 'video/webm' };
// the first bytes of each type, as [offset, text]
const MAGIC = { jpg: [0, '\xff\xd8\xff'], mp4: [4, 'ftyp'], webm: [0, '\x1a\x45\xdf\xa3'] };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export class PhotoBooth extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS tokens (token TEXT PRIMARY KEY, at INTEGER NOT NULL)');
    // `pass` is emptied when staff give the guest another session; the old row stays, so the QR of the old pictures keeps working
    this.sql.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, pass TEXT UNIQUE, no INTEGER NOT NULL, name TEXT NOT NULL, start INTEGER NOT NULL, frame TEXT, frame_at INTEGER, done INTEGER NOT NULL DEFAULT 0, files INTEGER NOT NULL DEFAULT 0)');
  }
  addToken() {
    const token = crypto.randomUUID();
    this.sql.exec('DELETE FROM tokens WHERE at < ?', Date.now() - TOKEN_MS);
    this.sql.exec('INSERT INTO tokens (token, at) VALUES (?, ?)', token, Date.now());
    return token;
  }
  hasToken(token) { return this.sql.exec('SELECT 1 FROM tokens WHERE token = ? AND at > ?', token, Date.now() - TOKEN_MS).toArray().length > 0; }

  get(id) { return this.sql.exec('SELECT * FROM sessions WHERE id = ?', id).toArray()[0] ?? null; }
  // what the booth needs to know; `left` is a duration, so the clock of the laptop does not matter
  state(s) {
    const now = Date.now(), end = s.frame_at ? s.frame_at + PHOTO_MS : s.start + FRAME_MS;
    const over = !!s.done || now >= (s.frame_at ? end : end + PHOTO_MS);
    return { id: s.id, no: s.no, name: s.name, frame: s.frame, phase: over ? 'over' : s.frame_at ? 'photo' : 'frame', left: over ? 0 : Math.max(0, end - now) };
  }
  start(pass, no, name) {
    this.sql.exec('INSERT INTO sessions (id, pass, no, name, start) VALUES (?, ?, ?, ?, ?) ON CONFLICT (pass) DO NOTHING', crypto.randomUUID(), pass, no, name, Date.now());
    return this.state(this.sql.exec('SELECT * FROM sessions WHERE pass = ?', pass).one());
  }
  choose(id, frame) {
    const s = this.get(id);
    if (!s) return null;
    if (!s.frame_at && !s.done) this.sql.exec('UPDATE sessions SET frame = ?, frame_at = ? WHERE id = ?', frame, Math.min(Date.now(), s.start + FRAME_MS + GRACE_MS), id);
    return this.state(this.get(id));
  }
  back(id) {
    const s = this.get(id);
    if (!s || this.state(s).phase === 'over' || s.files) return null;
    if (s.frame_at) { const now = Date.now(), left = Math.max(BACK_MS, s.start + FRAME_MS - s.frame_at); this.sql.exec('UPDATE sessions SET frame = NULL, frame_at = NULL, start = ? WHERE id = ?', now + left - FRAME_MS, id); }
    return this.state(this.get(id));
  }
  finish(id, empty) {
    const s = this.get(id);
    if (s && empty && !s.files) this.reset(id);
    else this.sql.exec('UPDATE sessions SET done = 1 WHERE id = ?', id);
  }
  uploaded(id, file) { return this.sql.exec('UPDATE sessions SET done = 1, files = files | ? WHERE id = ? RETURNING files', 1 << BITS[file], id).one().files; }
  emptied(id) { this.sql.exec('UPDATE sessions SET done = 1, files = -1 WHERE id = ?', id); } // -1: deleted, and a late upload does not bring it back
  reset(id) { this.sql.exec('UPDATE sessions SET pass = NULL, done = 1 WHERE id = ?', id); }
  list() { return this.sql.exec('SELECT * FROM sessions ORDER BY start DESC').toArray().map(s => ({ ...this.state(s), used: s.pass !== null, ...forGuest(s) })); }
  gallery() { return this.sql.exec('SELECT * FROM sessions WHERE files > 0 AND files & 1 ORDER BY start DESC').toArray().map(forGuest); }
}

const forGuest = s => ({ id: s.id, no: s.no, name: s.name, frame: s.frame, at: s.start, files: s.files > 0 ? FILES.filter(f => s.files & (1 << BITS[f])) : [] });
const booth = ctx => ctx.exports.PhotoBooth.getByName('main');
const readBody = async request => { try { const b = await request.json(); return b && typeof b === 'object' ? b : {}; } catch { return {}; } };

// The dev server has an empty guest list of its own: there any real day pass is accepted, as often as you like
const guestOf = async (env, pass) => await findPass(env.RSVP, pass) ?? (DEV ? { id: 'rsvp:' + pass.name.toLowerCase(), no: pass.no, name: pass.name, at: '' } : null);

async function scan(request, env, ctx) {
  const pass = parsePass((await readBody(request)).code);
  if (!pass) return json({ error: 'Ini bukan QR day pass IKOBASIK' }, 400);
  const guest = await guestOf(env, pass);
  if (!guest) return json({ error: 'Pass tidak ada di daftar RSVP' }, 404);
  if (await checkLocked(env.RSVP, guest)) return json({ error: `${guest.name} belum upload bukti bayar` }, 402);
  // with the moment of the RSVP: someone who cancels and registers again has a new pass
  const start = () => booth(ctx).start(`${guest.id}#${guest.at}`, guest.no, guest.name);
  let s = await start();
  if (DEV && s.phase === 'over') { await booth(ctx).reset(s.id); s = await start(); }
  return s.phase === 'over' ? json({ error: `${guest.name} sudah pakai photobooth` }, 409) : json(s);
}

async function upload(request, env, ctx, url) {
  const id = url.searchParams.get('id') || '', file = url.searchParams.get('file');
  if (!UUID.test(id) || !FILES.includes(file)) return json({ error: 'Data tidak valid' }, 400);
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD) return json({ error: 'File terlalu besar' }, 413);
  const s = await booth(ctx).get(id);
  if (!s) return json({ error: 'Sesi tidak ditemukan' }, 404);
  if (s.files < 0) return json({ ok: true }); // deleted by the committee: the booth can drop its copy too
  const body = await request.arrayBuffer(), ext = file.split('.')[1], [at, magic] = MAGIC[ext];
  if (body.byteLength > MAX_UPLOAD) return json({ error: 'File terlalu besar' }, 413);
  if (String.fromCharCode(...new Uint8Array(body.slice(at, at + magic.length))) !== magic) return json({ error: 'Jenis file tidak cocok' }, 400);
  await env.PHOTOS.put(`${id}/${file}`, body, { httpMetadata: { contentType: TYPES[ext] } });
  if (await booth(ctx).uploaded(id, file) < 0) await env.PHOTOS.delete(`${id}/${file}`); // deleted while this one was on its way
  return json({ ok: true });
}

export async function boothRoute(request, env, ctx, url) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  const route = `${request.method} ${url.pathname.slice('/api/booth/'.length)}`;

  if (route === 'POST login' || route.endsWith(' sessions')) {
    if (!env.ADMIN_KEY && !DEV) return json({ error: 'ADMIN_KEY belum dipasang' }, 503);
    if (await getRole(request, env) !== 'admin') return json({ error: 'Kunci salah' }, 401);
    if (route === 'POST login') return json({ token: await booth(ctx).addToken() });
    if (request.method !== 'GET') {
      const id = String((await readBody(request)).id);
      if (!UUID.test(id)) return json({ error: 'ID tidak valid' }, 400);
      if (request.method === 'POST') await booth(ctx).reset(id);
      else if (request.method !== 'DELETE') return json({ error: 'Metode tidak didukung' }, 405);
      else { await booth(ctx).emptied(id); await env.PHOTOS.delete(FILES.map(f => `${id}/${f}`)); }
    }
    return json({ sessions: await booth(ctx).list() });
  }

  const token = /^Booth (.+)$/.exec(request.headers.get('authorization') || '')?.[1];
  if (!token || !(await booth(ctx).hasToken(token))) return json({ error: 'Booth belum dibuka panitia' }, 401);
  if (route === 'POST scan') return scan(request, env, ctx);
  if (route === 'PUT upload') return upload(request, env, ctx, url);
  if (route === 'POST frame') {
    const b = await readBody(request);
    if (!/^[a-z]{2,20}$/.test(b.frame)) return json({ error: 'Frame tidak valid' }, 400);
    const s = await booth(ctx).choose(String(b.id), b.frame);
    return s ? json(s) : json({ error: 'Sesi tidak ditemukan' }, 404);
  }
  if (route === 'POST back') {
    const s = await booth(ctx).back(String((await readBody(request)).id));
    return s ? json(s) : json({ error: 'Frame tidak bisa diganti lagi' }, 409);
  }
  if (route === 'POST done') {
    const b = await readBody(request);
    await booth(ctx).finish(String(b.id), b.empty === true);
    return json({ ok: true });
  }
  return json({ error: 'Tidak ditemukan' }, 404);
}

// the whole gallery is for who has a day pass, the same check as the rundown
export async function gallery(request, env, ctx) {
  const body = await readBody(request), no = Number(body.no), name = clean(body.name, 80);
  if (!Number.isInteger(no) || name.length < 2) return json({ error: 'Isi nama dan nomor pass' }, 400);
  if (!(await guestOf(env, { no, name }))) return json({ error: 'Nama dan nomor pass tidak cocok dengan daftar RSVP' }, 403);
  return json({ sessions: await booth(ctx).gallery() });
}

export async function photos(request, env, ctx, path) {
  const [id, file] = path.slice('/api/foto/'.length).split('/');
  if (!UUID.test(id)) return json({ error: 'Foto tidak ditemukan' }, 404);
  if (file === undefined) {
    const s = await booth(ctx).get(id);
    return s && s.files >= 0 ? json(forGuest(s)) : json({ error: 'Foto tidak ditemukan' }, 404);
  }
  if (!FILES.includes(file)) return json({ error: 'Foto tidak ditemukan' }, 404);
  // iPhones only play a video that is served in ranges
  const m = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') || '');
  const range = m && { offset: Number(m[1]), ...(m[2] ? { length: Number(m[2]) - Number(m[1]) + 1 } : {}) };
  if (range?.length <= 0) return new Response(null, { status: 416 });
  let obj;
  try { obj = await env.PHOTOS.get(`${id}/${file}`, { ...(range ? { range } : {}), onlyIf: request.headers }); } catch (e) { if (!range) throw e; return new Response(null, { status: 416 }); }
  if (!obj) return json({ error: 'Foto tidak ditemukan' }, 404);
  if (!('body' in obj)) return new Response(null, { status: 304, headers: { etag: obj.httpEtag, 'cache-control': 'private, no-cache' } }); // If-None-Match: the phone's copy is still good
  // no-cache: the phone asks every time (a short 304 when nothing changed), so a picture the committee deleted is gone at once
  const headers = { 'content-type': TYPES[file.split('.')[1]], 'accept-ranges': 'bytes', 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff', etag: obj.httpEtag };
  if (!range) return new Response(obj.body, { headers: { ...headers, 'content-length': String(obj.size) } });
  const length = Math.min(range.length ?? Infinity, obj.size - range.offset);
  return new Response(obj.body, { status: 206, headers: { ...headers, 'content-length': String(length), 'content-range': `bytes ${range.offset}-${range.offset + length - 1}/${obj.size}` } });
}
