// Photobooth (public/photobooth.html, one laptop or tablet at the venue) and its gallery (public/galeri.html). A day pass can have as many sessions as the guest likes, one after the other:
// 2 minutes to pick a frame, then 5 minutes to take the pictures. The clock lives here, so reloading the page does not give more time.
//   POST   /api/booth/login      admin key → { token }. The booth keeps only this token: it can run sessions, nothing else
//   POST   /api/booth/pair       { code } (6 digits from the dashboard, valid 10 minutes, one use) → { token }: the same token, without typing the admin key on that device
//   GET    /api/booth/devices    admin key: the paired devices. POST { name } → { code, expires } a new pairing code; DELETE { id } unpairs one
//   POST   /api/booth/scan       { code } (QR text from the day pass) starts a session, or continues the one that is still running
//   POST   /api/booth/frame      { id, frame } the frame is chosen, the 5 minutes start
//   POST   /api/booth/back       { id } back to choosing a frame, with the time that was left for it (at least 30 seconds)
//   POST   /api/booth/done       { id, empty } session over; `empty` (not one picture taken) gives the pass its session back
//   PUT    /api/booth/upload     ?id=<session>&file=<see FILES>, body: the file → R2 (binding PHOTOS), as "<session>/<file>"
//   GET    /api/booth/sessions   admin key: every session. POST { id } lets that pass have another one; DELETE { id } deletes its pictures
//   POST   /api/galeri           { no, name } (from a day pass): every session with pictures, newest first. When the committee unlocks it in the admin (config.galleryOpen), no pass is needed at all
//   GET    /api/foto/<session>         one session, for who has the link (the QR on the result screen)
//   GET    /api/foto/<session>/<file>  a picture or the live video. Session ids are random, so only who got one from above can open these
// Photobooth remote (public/photobooth.html?remote, short link /remote): anyone, RSVP or not, buys one session on their own phone for the price in
// config.boothPrice (0 = closed), paid by QRIS to public/assets/qris-remote.jpg. The proof is checked like an RSVP's (verify.js) and the session
// can start at once; its pictures only show in the shared gallery once the committee has approved the payment.
//   POST   /api/booth/buy        { name, phone?, proof } → { key, no, name }. The key (sent as "Authorization: Remote <key>") runs that one session:
//          start, frame, back, done and upload, nothing else. Its number is "R01", "R02", … and is printed on the frame instead of a pass number
//   GET    /api/booth/ticket     (Remote key) the ticket, and the state of its session
//   POST   /api/booth/start      (Remote key) starts the session, or continues it; a session that ended without pictures can start again
// With the secret PAYKITA_KEY (a pk_live_ key of PayKita, https://pay.digikita.id/documentation) payment is automatic instead: no proof, no approval.
//   POST   /api/booth/order      { name, phone? } → a PayKita order: { id, pay_amount, qris, checkout_url, expires_at }. The buyer pays exactly pay_amount
//   POST   /api/booth/order/cancel  { id } cancels it at PayKita too (or gives the ticket, when it was paid meanwhile)
//   GET    /api/booth/order?id=  asks PayKita about that order; once it is paid → { status: 'paid', key, no, name }, a ticket that is approved already
//   GET    /api/booth/remote     admin key: every ticket. PUT { key, ok: true|false } approves one, or rejects it and deletes its pictures
import { DurableObject } from 'cloudflare:workers';
import { clean, DEV, getRole, json, normPhone, readConfig } from './admin.js';
import { findPass, parsePass } from './checkin.js';
import { checkLocked, dropProof, MAX_BODY, readProof, saveProof, TOO_BIG } from './proof.js';
import { checkProof } from './verify.js';

const FRAME_MS = 3 * 60_000, PHOTO_MS = 5 * 60_000, BACK_MS = 60_000;
const REMOTE_MS = 24 * 3600_000; // the photobooth remote has no clock on screen: a session only ends after a day, so a forgotten one does not stay open for ever
const frameMs = s => s.ticket ? REMOTE_MS : FRAME_MS, photoMs = s => s.ticket ? REMOTE_MS : PHOTO_MS;
const GRACE_MS = 5_000; // the choice is sent when the booth's own clock reaches 0, so it arrives a little late
const TOKEN_MS = 14 * 86_400_000;
const PAIR_MS = 10 * 60_000, GUESS_MAX = 10, GUESS_MS = 3600_000; // a pairing code: 10 minutes, 6 digits; 10 wrong ones in an hour lock pairing for the hour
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
    for (const [c, d] of [['name', "TEXT NOT NULL DEFAULT ''"], ['seen', 'INTEGER NOT NULL DEFAULT 0']]) if (!this.sql.exec('PRAGMA table_info(tokens)').toArray().some(x => x.name === c)) this.sql.exec(`ALTER TABLE tokens ADD COLUMN ${c} ${d}`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS pair (code TEXT PRIMARY KEY, name TEXT NOT NULL, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS booth_control (id TEXT PRIMARY KEY, host TEXT NOT NULL, secret TEXT NOT NULL, at INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0, commands TEXT NOT NULL DEFAULT "[]", state TEXT NOT NULL DEFAULT "{}", preview TEXT NOT NULL DEFAULT "")');
    for (const c of ['sig_h', 'sig_g']) if (!this.sql.exec('PRAGMA table_info(booth_control)').toArray().some(x => x.name === c)) this.sql.exec(`ALTER TABLE booth_control ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
    // a second device paired as the booth's picture camera (/camera): it publishes its camera over WebRTC, the booth keeps the pictures
    this.sql.exec('CREATE TABLE IF NOT EXISTS booth_camera (id TEXT PRIMARY KEY, host TEXT NOT NULL, secret TEXT NOT NULL, at INTEGER NOT NULL, sig_b TEXT NOT NULL DEFAULT "", sig_c TEXT NOT NULL DEFAULT "", state TEXT NOT NULL DEFAULT "{}")');
    this.sql.exec('CREATE TABLE IF NOT EXISTS guess (at INTEGER NOT NULL)');
    // `pass` is emptied when staff give the guest another session; the old row stays, so the QR of the old pictures keeps working
    this.sql.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, pass TEXT UNIQUE, no INTEGER NOT NULL, name TEXT NOT NULL, start INTEGER NOT NULL, frame TEXT, frame_at INTEGER, done INTEGER NOT NULL DEFAULT 0, files INTEGER NOT NULL DEFAULT 0)');
    // photobooth remote: one row per payment. `no` is text ("R01"), `hash` is the SHA-256 of the proof, so one receipt buys one session only.
    // ok: 0 waiting for the committee, 1 approved (pictures in the shared gallery), -1 rejected (pictures deleted)
    this.sql.exec('CREATE TABLE IF NOT EXISTS remote (key TEXT PRIMARY KEY, no TEXT NOT NULL, name TEXT NOT NULL, proof TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, review INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)');
    // sessions.ticket: the remote ticket a session belongs to, NULL for the booth at the venue
    // PayKita orders of the photobooth remote; `key` is the ticket once the order is paid
    this.sql.exec('CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, name TEXT NOT NULL, amount INTEGER NOT NULL, at INTEGER NOT NULL, key TEXT)');
    // phone: optional, typed by the buyer so the committee can reach them
    for (const t of ['remote', 'orders']) if (!this.sql.exec(`PRAGMA table_info(${t})`).toArray().some(c => c.name === 'phone')) this.sql.exec(`ALTER TABLE ${t} ADD COLUMN phone TEXT NOT NULL DEFAULT ''`);
    if (!this.sql.exec('PRAGMA table_info(sessions)').toArray().some(c => c.name === 'ticket')) this.sql.exec('ALTER TABLE sessions ADD COLUMN ticket TEXT');
  }
  addToken(name = '') {
    const token = crypto.randomUUID();
    this.sql.exec('DELETE FROM tokens WHERE at < ?', Date.now() - TOKEN_MS);
    this.sql.exec('INSERT INTO tokens (token, at, name, seen) VALUES (?, ?, ?, ?)', token, Date.now(), name, Date.now());
    return token;
  }
  hasToken(token) {
    const ok = this.sql.exec('SELECT 1 FROM tokens WHERE token = ? AND at > ?', token, Date.now() - TOKEN_MS).toArray().length > 0;
    if (ok) this.sql.exec('UPDATE tokens SET seen = ? WHERE token = ? AND seen < ?', Date.now(), token, Date.now() - 60_000);
    return ok;
  }
  // pairing: the dashboard makes a 6 digit code for a named device; the device types it once and gets its own token (which can be unpaired from the dashboard)
  newPair(name) {
    this.sql.exec('DELETE FROM pair WHERE expires < ?', Date.now());
    let code; do code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0'); while (this.sql.exec('SELECT 1 FROM pair WHERE code = ?', code).toArray().length);
    const expires = Date.now() + PAIR_MS; this.sql.exec('INSERT INTO pair (code, name, expires) VALUES (?, ?, ?)', code, name, expires);
    return { code, expires };
  }
  pairWith(code) {
    this.sql.exec('DELETE FROM guess WHERE at < ?', Date.now() - GUESS_MS);
    if (this.sql.exec('SELECT COUNT(*) AS n FROM guess').one().n >= GUESS_MAX) return 'locked';
    const p = this.sql.exec('SELECT name FROM pair WHERE code = ? AND expires > ?', code, Date.now()).toArray()[0];
    if (!p) { this.sql.exec('INSERT INTO guess (at) VALUES (?)', Date.now()); return null; }
    this.sql.exec('DELETE FROM pair WHERE code = ?', code);
    return this.addToken(p.name || 'Perangkat');
  }
  devices() { return this.sql.exec('SELECT rowid AS id, name, at, seen FROM tokens WHERE at > ? ORDER BY at DESC', Date.now() - TOKEN_MS).toArray(); }
  unpair(id) { return this.sql.exec('DELETE FROM tokens WHERE rowid = ?', id).rowsWritten > 0; }

  createControl(host) {
    const id = crypto.randomUUID(), secret = crypto.randomUUID(), at = Date.now();
    this.sql.exec('DELETE FROM booth_control WHERE at < ?', at - 12 * 3600_000);
    this.sql.exec('INSERT INTO booth_control (id, host, secret, at) VALUES (?, ?, ?, ?)', id, host, secret, at);
    return { id, secret };
  }
  controlHost(id, host) { return this.sql.exec('SELECT * FROM booth_control WHERE id = ? AND host = ? AND at > ?', id, host, Date.now() - 12 * 3600_000).toArray()[0] ?? null; }
  controlGuest(id, secret) { return this.sql.exec('SELECT * FROM booth_control WHERE id = ? AND secret = ? AND at > ?', id, secret, Date.now() - 12 * 3600_000).toArray()[0] ?? null; }
  controlCommand(id, secret, command) {
    const r = this.controlGuest(id, secret); if (!r) return false;
    const commands = JSON.parse(r.commands || '[]'); commands.push({ id: r.seq + 1, ...command });
    this.sql.exec('UPDATE booth_control SET seq = ?, commands = ? WHERE id = ?', r.seq + 1, JSON.stringify(commands.slice(-20)), id);
    return true;
  }
  controlState(id, host, state, preview) {
    const r = this.controlHost(id, host); if (!r) return null;
    this.sql.exec('UPDATE booth_control SET state = ?, preview = ?, at = ? WHERE id = ?', JSON.stringify(state), String(preview || '').slice(0, 40_000), Date.now(), id);
    return { commands: JSON.parse(r.commands || '[]'), state, preview: String(preview || '').slice(0, 40_000) };
  }
  // screen mirroring (WebRTC): each side leaves its offer/answer here and reads the other's. `data` is a JSON string, or undefined to only read.
  controlSignal(id, who, key, data) {
    const r = who === 'host' ? this.controlHost(id, key) : this.controlGuest(id, key); if (!r) return null;
    const mine = who === 'host' ? 'sig_h' : 'sig_g';
    if (typeof data === 'string') this.sql.exec(`UPDATE booth_control SET ${mine} = ? WHERE id = ?`, data.slice(0, 30_000), id);
    return who === 'host' ? r.sig_g : r.sig_h;
  }
  controlView(id, secret) { const r = this.controlGuest(id, secret); return r && { state: JSON.parse(r.state || '{}'), preview: r.preview || '' }; }
  controlAck(id, host, through) {
    const r = this.controlHost(id, host); if (!r) return false;
    this.sql.exec('UPDATE booth_control SET commands = ? WHERE id = ?', JSON.stringify(JSON.parse(r.commands || '[]').filter(c => c.id > through)), id); return true;
  }

  createCamera(host) {
    const id = crypto.randomUUID(), secret = crypto.randomUUID(), at = Date.now();
    this.sql.exec('DELETE FROM booth_camera WHERE at < ?', at - 12 * 3600_000);
    this.sql.exec('INSERT INTO booth_camera (id, host, secret, at) VALUES (?, ?, ?, ?)', id, host, secret, at);
    return { id, secret };
  }
  cameraHost(id, host) { return this.sql.exec('SELECT * FROM booth_camera WHERE id = ? AND host = ? AND at > ?', id, host, Date.now() - 12 * 3600_000).toArray()[0] ?? null; }
  cameraGuest(id, secret) { return this.sql.exec('SELECT * FROM booth_camera WHERE id = ? AND secret = ? AND at > ?', id, secret, Date.now() - 12 * 3600_000).toArray()[0] ?? null; }
  cameraState(id, secret, state) {
    const r = this.cameraGuest(id, secret); if (!r) return false;
    this.sql.exec('UPDATE booth_camera SET state = ?, at = ? WHERE id = ?', JSON.stringify(state).slice(0, 2000), Date.now(), id); return true;
  }
  // camera pairing (WebRTC): the camera device offers its stream, the booth answers. `data` is a JSON string, or undefined to only read the peer's.
  cameraSignal(id, who, key, data) {
    const r = who === 'host' ? this.cameraHost(id, key) : this.cameraGuest(id, key); if (!r) return null;
    const mine = who === 'host' ? 'sig_b' : 'sig_c';
    if (typeof data === 'string') this.sql.exec(`UPDATE booth_camera SET ${mine} = ? WHERE id = ?`, data.slice(0, 30_000), id);
    const peer = who === 'host' ? r.sig_c : r.sig_b;
    return { peer: peer ? JSON.parse(peer) : null, state: JSON.parse(r.state || '{}') };
  }

  get(id) { return this.sql.exec('SELECT * FROM sessions WHERE id = ?', id).toArray()[0] ?? null; }
  // what the booth needs to know; `left` is a duration, so the clock of the laptop does not matter
  state(s) {
    const now = Date.now(), end = s.frame_at ? s.frame_at + photoMs(s) : s.start + frameMs(s);
    const over = !!s.done || now >= (s.frame_at ? end : end + photoMs(s));
    return { id: s.id, no: s.no, name: s.name, frame: s.frame, phase: over ? 'over' : s.frame_at ? 'photo' : 'frame', left: over ? 0 : Math.max(0, end - now) };
  }
  start(pass, no, name) {
    this.sql.exec('INSERT INTO sessions (id, pass, no, name, start) VALUES (?, ?, ?, ?, ?) ON CONFLICT (pass) DO NOTHING', crypto.randomUUID(), pass, no, name, Date.now());
    return this.state(this.sql.exec('SELECT * FROM sessions WHERE pass = ?', pass).one());
  }
  choose(id, frame) {
    const s = this.get(id);
    if (!s) return null;
    if (!s.frame_at && !s.done) this.sql.exec('UPDATE sessions SET frame = ?, frame_at = ? WHERE id = ?', frame, Math.min(Date.now(), s.start + frameMs(s) + GRACE_MS), id);
    return this.state(this.get(id));
  }
  back(id) {
    const s = this.get(id);
    if (!s || this.state(s).phase === 'over' || s.files) return null;
    if (s.frame_at) { const now = Date.now(), left = Math.max(BACK_MS, s.start + frameMs(s) - s.frame_at); this.sql.exec('UPDATE sessions SET frame = NULL, frame_at = NULL, start = ? WHERE id = ?', now + left - frameMs(s), id); }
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
  // a remote session is only in the shared gallery once its payment is approved
  gallery() { return this.sql.exec('SELECT * FROM sessions WHERE files > 0 AND files & 1 AND (ticket IS NULL OR ticket IN (SELECT key FROM remote WHERE ok = 1)) ORDER BY start DESC').toArray().map(forGuest); }

  // what a remote ticket may see in the gallery: its own sessions, nothing of anyone else's
  own(key) { return this.sql.exec('SELECT * FROM sessions WHERE ticket = ? AND files > 0 AND files & 1 ORDER BY start DESC', key).toArray().map(forGuest); }

  /* photobooth remote */
  hasHash(hash) { return this.sql.exec('SELECT 1 FROM remote WHERE hash = ?', hash).toArray().length > 0; }
  buy(name, proof, hash, review, ok = 0, phone = '') {
    if (this.hasHash(hash)) return null;
    const key = crypto.randomUUID(), n = this.sql.exec("SELECT COALESCE(MAX(CAST(SUBSTR(no, 2) AS INTEGER)), 0) AS n FROM remote").one().n + 1, no = 'R' + String(n).padStart(2, '0');
    this.sql.exec('INSERT INTO remote (key, no, name, proof, hash, review, ok, at, phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', key, no, name, proof, hash, review ? 1 : 0, ok, Date.now(), phone);
    return { key, no, name };
  }
  ticket(key) { return this.sql.exec('SELECT * FROM remote WHERE key = ?', key).toArray()[0] ?? null; }
  // the session of a ticket: the one running, else the last one with pictures
  lastOf(key) { return this.sql.exec('SELECT * FROM sessions WHERE ticket = ? AND (pass IS NOT NULL OR files != 0) ORDER BY start DESC LIMIT 1', key).toArray()[0] ?? null; }
  ticketState(key) {
    const t = this.ticket(key), s = t && this.lastOf(key);
    return t && { no: t.no, name: t.name, ok: t.ok, session: s && { ...this.state(s), ...forGuest(s) } };
  }
  // → the session state, { used: true } when the ticket's one session has been had, or null for an unknown or rejected ticket
  startRemote(key) {
    const t = this.ticket(key);
    if (!t || t.ok < 0) return null;
    const pass = 'remote:' + key, s = this.sql.exec('SELECT * FROM sessions WHERE pass = ?', pass).toArray()[0];
    if (s && this.state(s).phase !== 'over') return this.state(s);
    if (s?.files) return { used: true };
    if (s) this.reset(s.id); // ended without a single picture: the ticket is still good
    if (this.sql.exec('SELECT 1 FROM sessions WHERE ticket = ? AND files != 0', key).toArray().length) return { used: true };
    this.sql.exec('INSERT INTO sessions (id, pass, no, name, start, ticket) VALUES (?, ?, ?, ?, ?, ?)', crypto.randomUUID(), pass, t.no, t.name, Date.now(), key);
    return this.state(this.sql.exec('SELECT * FROM sessions WHERE pass = ?', pass).one());
  }
  tickets() {
    return this.sql.exec('SELECT * FROM remote ORDER BY at DESC').toArray().map(({ hash, ...t }) => { const s = this.lastOf(t.key); return { ...t, review: !!t.review, paykita: hash.startsWith('paykita:') ? hash.slice(8) : null, voucher: hash.startsWith('voucher:') ? hash.split(':')[2] : null, session: s && { ...this.state(s), ...forGuest(s) } }; });
  }
  addOrder(id, name, amount, phone = '') { this.sql.exec('INSERT OR IGNORE INTO orders (id, name, amount, at, phone) VALUES (?, ?, ?, ?, ?)', id, name, amount, Date.now(), phone); }
  order(id) { return this.sql.exec('SELECT * FROM orders WHERE id = ?', id).toArray()[0] ?? null; }
  // PayKita says the order is paid: its ticket, made once and approved at once (the payment was seen by PayKita itself)
  paidOrder(id) {
    const o = this.order(id);
    if (!o) return null;
    if (!o.key) { const t = this.buy(o.name, '', 'paykita:' + id, false, 1, o.phone); this.sql.exec('UPDATE orders SET key = ? WHERE id = ?', t.key, id); return t; }
    const t = this.ticket(o.key); return { key: t.key, no: t.no, name: t.name };
  }
  // removes a ticket for good: its sessions, its PayKita order, the ticket itself → { ids of its sessions, proof }, whose pictures and receipt the caller deletes
  drop(key) {
    const t = this.ticket(key); if (!t) return null;
    const ids = this.sql.exec('SELECT id FROM sessions WHERE ticket = ?', key).toArray().map(s => s.id);
    this.sql.exec('DELETE FROM sessions WHERE ticket = ?', key); this.sql.exec('DELETE FROM orders WHERE key = ?', key); this.sql.exec('DELETE FROM remote WHERE key = ?', key);
    return { ids, proof: t.proof };
  }
  // → the ids of the ticket's sessions, whose pictures go when it is rejected
  judge(key, ok) {
    if (!this.ticket(key)) return null;
    this.sql.exec('UPDATE remote SET ok = ? WHERE key = ?', ok ? 1 : -1, key);
    const ids = this.sql.exec('SELECT id FROM sessions WHERE ticket = ?', key).toArray().map(s => s.id);
    if (!ok) ids.forEach(id => this.emptied(id));
    return ids;
  }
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
  // a session that is still running continues (scanning again does not restart the clock); once it is over, the pass gets a new one
  let s = await start();
  if (s.phase === 'over') { await booth(ctx).reset(s.id); s = await start(); }
  return json(s);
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

const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

// POST /api/booth/buy: a paid session of the photobooth remote
async function buy(request, env, ctx) {
  const { boothPrice } = await readConfig(env.RSVP);
  if (!boothPrice) return json({ error: 'Photobooth remote sedang tutup' }, 403);
  if (Number(request.headers.get('content-length')) > MAX_BODY) return json({ error: TOO_BIG }, 413);
  const body = await readBody(request), name = clean(body.name, 60), phone = phoneOf(body.phone);
  if (name.length < 2) return json({ error: 'Isi nama kamu dulu' }, 400);
  if (phone === null) return json({ error: 'Nomor HP tidak valid' }, 400);
  if (!body.proof) return json({ error: 'Upload bukti bayar dulu ya' }, 400);
  const proof = readProof(body.proof);
  if (proof.error) return json({ error: proof.error, badProof: true }, 400);
  const { success } = await env.CHECK_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) return json({ error: 'Terlalu banyak percobaan, tunggu sebentar' }, 429);
  const hash = await hex(proof.b64);
  const taken = 'Bukti bayar ini sudah dipakai untuk sesi lain. Satu pembayaran untuk satu sesi ye, budak!';
  if (await booth(ctx).hasHash(hash)) return json({ error: taken, badProof: true }, 409);
  const check = await checkProof(env, proof.b64, boothPrice, 'booth');
  if (check.error) return json({ error: check.error, badProof: true }, 400);
  const id = await saveProof(env.RSVP, proof.bytes);
  const t = await booth(ctx).buy(name, id, hash, check.review, 0, phone);
  if (!t) { await dropProof(env.RSVP, { proof: id }); return json({ error: taken, badProof: true }, 409); } // the same picture sent twice at once
  return json(t);
}

// voucher codes of the photobooth remote: each use is one free session (a ticket without payment, approved at once), as often as the code is used.
// The committee adds and removes them in the admin (KV 'vouchers'); B1NTANG is there until the list is first saved. Never part of the public config.
const readVouchers = async kv => (await kv.get('vouchers', 'json')) ?? ['B1NTANG'];
// off (KV 'voucher-on' = '0'): the field is gone from the buy form and no code is accepted, the list is kept
export const voucherOn = async kv => (await kv.get('voucher-on')) !== '0';
const voucherCode = s => clean(s, 40).toUpperCase().replace(/\s+/g, '');

// POST /api/booth/voucher: a free session with a voucher code, the same ticket as a paid one
async function voucher(request, env, ctx) {
  const { boothPrice } = await readConfig(env.RSVP);
  if (!boothPrice) return json({ error: 'Photobooth remote sedang tutup' }, 403);
  const body = await readBody(request), name = clean(body.name, 60), phone = phoneOf(body.phone), code = voucherCode(body.code);
  if (name.length < 2) return json({ error: 'Isi nama kamu dulu' }, 400);
  if (phone === null) return json({ error: 'Nomor HP tidak valid' }, 400);
  const { success } = await env.CHECK_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) return json({ error: 'Terlalu banyak percobaan, tunggu sebentar' }, 429);
  if (!code || !(await voucherOn(env.RSVP)) || !(await readVouchers(env.RSVP)).includes(code)) return json({ error: 'Kode voucher tidak berlaku' }, 400);
  return json(await booth(ctx).buy(name, '', 'voucher:' + crypto.randomUUID() + ':' + code, false, 1, phone));
}

// POST /api/booth/voucher/check: is this code valid? (the page tells the buyer while they type; tried by the minute like everything else)
async function voucherCheck(request, env) {
  const { success } = await env.CHECK_LIMIT.limit({ key: 'vc:' + (request.headers.get('cf-connecting-ip') || 'local') });
  if (!success) return json({ error: 'Terlalu banyak percobaan, tunggu sebentar' }, 429);
  const code = voucherCode((await readBody(request)).code);
  return json({ ok: !!code && (await voucherOn(env.RSVP)) && (await readVouchers(env.RSVP)).includes(code) });
}

// the optional phone number of a buyer: '' when left empty, null when it is not a number
const phoneOf = p => { const v = clean(p, 20); return !v ? '' : /^[\d+\s().-]+$/.test(v) && normPhone(v) ? v : null; };

// PayKita, called from here only: the key never reaches a browser
const PAYKITA = 'https://pay.digikita.id/api';
async function paykita(env, path, body) {
  const r = await fetch(PAYKITA + path, { method: body ? 'POST' : 'GET', headers: { 'x-api-key': env.PAYKITA_KEY, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) { console.error('paykita', path, r.status, data.error); throw Object.assign(new Error(data.error?.message || 'PayKita tidak menjawab'), { code: data.error?.code }); }
  return data.data;
}
const ORDER_ID = /^pay_[A-Za-z0-9]{4,64}$/;

// POST /api/booth/order: a QRIS with the exact amount to pay, made by PayKita
async function newOrder(request, env, ctx) {
  const { boothPrice } = await readConfig(env.RSVP);
  if (!boothPrice) return json({ error: 'Photobooth remote sedang tutup' }, 403);
  if (!env.PAYKITA_KEY) return json({ error: 'Pembayaran otomatis belum dipasang' }, 503);
  const body = await readBody(request), name = clean(body.name, 60), phone = phoneOf(body.phone);
  if (name.length < 2) return json({ error: 'Isi nama kamu dulu' }, 400);
  if (phone === null) return json({ error: 'Nomor HP tidak valid' }, 400);
  const { success } = await env.CHECK_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) return json({ error: 'Terlalu banyak percobaan, tunggu sebentar' }, 429);
  let o;
  try { o = await paykita(env, '/orders', { base_amount: boothPrice, reference: 'ikobasik-remote', ttl_seconds: 900 }); }
  catch (e) { return json({ error: 'Pembayaran sedang bermasalah, coba lagi sebentar' }, 502); }
  await booth(ctx).addOrder(o.id, name, o.pay_amount, phone);
  return json({ id: o.id, pay_amount: o.pay_amount, qris: o.qris, checkout_url: o.checkout_url, expires_at: o.expires_at });
}

// GET /api/booth/order?id=: polled by the page while the buyer pays
async function orderStatus(env, ctx, url) {
  const id = url.searchParams.get('id') || '';
  const mine = ORDER_ID.test(id) && await booth(ctx).order(id);
  if (!mine) return json({ error: 'Order tidak ditemukan' }, 404);
  if (mine.key) return json({ status: 'paid', ...(await booth(ctx).paidOrder(id)) });
  if (!env.PAYKITA_KEY) return json({ error: 'Pembayaran otomatis belum dipasang' }, 503);
  let o;
  try { o = await paykita(env, '/orders/' + id); } catch { return json({ status: 'unknown' }); } // asked again on the next poll
  if (o.status !== 'paid') return json({ status: o.status });
  return json({ status: 'paid', ...(await booth(ctx).paidOrder(id)) });
}

// POST /api/booth/order/cancel { id }: the buyer pressed Batal, so the QRIS stops working at PayKita too. Paid in the meantime: the ticket after all
async function cancelOrder(request, env, ctx) {
  const id = String((await readBody(request)).id || '');
  const mine = ORDER_ID.test(id) && await booth(ctx).order(id);
  if (!mine) return json({ error: 'Order tidak ditemukan' }, 404);
  if (mine.key) return json({ status: 'paid', ...(await booth(ctx).paidOrder(id)) });
  if (!env.PAYKITA_KEY) return json({ error: 'Pembayaran otomatis belum dipasang' }, 503);
  try { await paykita(env, `/orders/${id}/cancel`, {}); return json({ status: 'cancelled' }); }
  catch (e) {
    let o; try { o = await paykita(env, '/orders/' + id); } catch { return json({ error: 'Gagal membatalkan, coba lagi' }, 502); }
    if (o.status === 'paid') return json({ status: 'paid', ...(await booth(ctx).paidOrder(id)) });
    return o.status === 'pending' ? json({ error: 'Gagal membatalkan, coba lagi' }, 502) : json({ status: o.status }); // expired or cancelled already
  }
}

// the session a remote key may touch
const ownSession = async (ctx, key, id) => { const s = UUID.test(id) && await booth(ctx).get(id); return s && s.ticket === key ? s : null; };

async function remoteRoute(request, env, ctx, url, route, key) {
  if (route === 'GET ticket') { const t = await booth(ctx).ticketState(key); return t ? json(t) : json({ error: 'Tiket tidak ditemukan' }, 404); }
  if (route === 'POST start') {
    const s = await booth(ctx).startRemote(key);
    return !s ? json({ error: 'Tiket ini tidak berlaku' }, 404) : s.used ? json({ error: 'Sesi tiket ini sudah dipakai', used: true }, 409) : json(s);
  }
  const id = route === 'PUT upload' ? url.searchParams.get('id') || '' : String((await readBody(request.clone())).id);
  if (!(await ownSession(ctx, key, id))) return json({ error: 'Sesi tidak ditemukan' }, 404);
  return null; // the rest is the same as at the venue
}

export async function boothRoute(request, env, ctx, url) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  const route = `${request.method} ${url.pathname.slice('/api/booth/'.length)}`;

  if (route === 'POST buy') return buy(request, env, ctx);
  if (route === 'POST order') return newOrder(request, env, ctx);
  if (route === 'POST voucher') return voucher(request, env, ctx);
  if (route === 'POST voucher/check') return voucherCheck(request, env);
  if (route === 'POST pair') {
    const code = String((await readBody(request)).code ?? '').replace(/\D/g, '');
    if (code.length !== 6) return json({ error: 'Kode pairing 6 angka' }, 400);
    const token = await booth(ctx).pairWith(code);
    if (token === 'locked') return json({ error: 'Terlalu banyak kode salah. Coba lagi satu jam lagi, atau pakai kunci admin.' }, 429);
    return token ? json({ token }) : json({ error: 'Kode salah atau sudah habis. Buat kode baru di dashboard.' }, 401);
  }
  if (route.endsWith(' devices')) {
    if (!env.ADMIN_KEY && !DEV) return json({ error: 'ADMIN_KEY belum dipasang' }, 503);
    if (await getRole(request, env) !== 'admin') return json({ error: 'Kunci salah' }, 401);
    let pair = null;
    if (request.method === 'POST') pair = await booth(ctx).newPair(clean((await readBody(request)).name, 40) || 'Perangkat');
    else if (request.method === 'DELETE') { if (!await booth(ctx).unpair(Number((await readBody(request)).id) || 0)) return json({ error: 'Perangkat tidak ditemukan' }, 404); }
    else if (request.method !== 'GET') return json({ error: 'Metode tidak didukung' }, 405);
    return json({ devices: await booth(ctx).devices(), ...(pair ? { pair } : {}) });
  }
  if (route === 'POST control/command') {
    const b = await readBody(request), secret = /^Controller ([0-9a-f-]{36})$/.exec(request.headers.get('authorization') || '')?.[1];
    const actions = new Set(['scan', 'frame-next', 'use-frame', 'start-shoot', 'shoot', 'next', 'redo', 'finish', 'cancel']);
    if (!UUID.test(String(b.id)) || !secret || !actions.has(b.action) || (b.action === 'scan' && typeof b.code !== 'string') || (b.action === 'frame' && !/^[a-z]{2,20}$/.test(b.frame || ''))) return json({ error: 'Perintah tidak valid' }, 400);
    return await booth(ctx).controlCommand(b.id, secret, { action: b.action, ...(b.code ? { code: String(b.code).slice(0, 500) } : {}), ...(b.frame ? { frame: b.frame } : {}) }) ? json({ ok: true }) : json({ error: 'Sesi controller sudah berakhir' }, 404);
  }
  if (route === 'POST control/signal') {
    const b = await readBody(request), secret = /^Controller ([0-9a-f-]{36})$/.exec(request.headers.get('authorization') || '')?.[1], id = url.searchParams.get('id') || '';
    if (!UUID.test(id) || !secret) return json({ error: 'Sesi controller tidak valid' }, 400);
    const peer = await booth(ctx).controlSignal(id, 'guest', secret, b.data === undefined ? undefined : JSON.stringify(b.data));
    return peer === null ? json({ error: 'Sesi controller sudah berakhir' }, 404) : json({ peer: peer ? JSON.parse(peer) : null });
  }
  if (route === 'GET control/state') {
    const id = url.searchParams.get('id') || '', secret = /^Controller ([0-9a-f-]{36})$/.exec(request.headers.get('authorization') || '')?.[1];
    if (!UUID.test(id) || !secret) return json({ error: 'Sesi controller tidak valid' }, 400);
    const state = await booth(ctx).controlView(id, secret); return state ? json(state) : json({ error: 'Sesi controller sudah berakhir' }, 404);
  }
  if (route === 'POST camera/signal') {
    const b = await readBody(request), secret = /^Camera ([0-9a-f-]{36})$/.exec(request.headers.get('authorization') || '')?.[1], id = url.searchParams.get('id') || '';
    if (!UUID.test(id) || !secret) return json({ error: 'Sesi kamera tidak valid' }, 400);
    const r = await booth(ctx).cameraSignal(id, 'guest', secret, b.data === undefined ? undefined : JSON.stringify(b.data));
    return r ? json({ peer: r.peer }) : json({ error: 'Sesi kamera sudah berakhir' }, 404);
  }
  if (route === 'POST camera/state') {
    const b = await readBody(request), secret = /^Camera ([0-9a-f-]{36})$/.exec(request.headers.get('authorization') || '')?.[1], id = url.searchParams.get('id') || '';
    if (!UUID.test(id) || !secret || !b.state || typeof b.state !== 'object') return json({ error: 'Sesi kamera tidak valid' }, 400);
    return await booth(ctx).cameraState(id, secret, b.state) ? json({ ok: true }) : json({ error: 'Sesi kamera sudah berakhir' }, 404);
  }
  if (route === 'GET order') return orderStatus(env, ctx, url);
  if (route === 'POST order/cancel') return cancelOrder(request, env, ctx);

  if (route.endsWith(' vouchers')) { // admin: the list of codes, add one (POST { code }) or remove one (DELETE { code })
    if (!env.ADMIN_KEY && !DEV) return json({ error: 'ADMIN_KEY belum dipasang' }, 503);
    if (await getRole(request, env) !== 'admin') return json({ error: 'Kunci salah' }, 401);
    let list = await readVouchers(env.RSVP);
    if (request.method === 'PUT') { // { on: true | false }: show the field in the buy form, or hide it
      const b = await readBody(request);
      if (typeof b.on !== 'boolean') return json({ error: 'Data tidak valid' }, 400);
      await env.RSVP.put('voucher-on', b.on ? '1' : '0');
    } else if (request.method !== 'GET') {
      const code = voucherCode((await readBody(request)).code);
      if (request.method === 'POST') {
        if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return json({ error: 'Kode 3 sampai 30 karakter: huruf, angka, - atau _' }, 400);
        if (list.length >= 50) return json({ error: 'Maksimal 50 kode' }, 400);
        if (!list.includes(code)) list = [...list, code];
      } else if (request.method === 'DELETE') list = list.filter(c => c !== code);
      else return json({ error: 'Metode tidak didukung' }, 405);
      await env.RSVP.put('vouchers', JSON.stringify(list));
    }
    return json({ vouchers: list, on: await voucherOn(env.RSVP) });
  }

  if (route.endsWith(' remote')) {
    if (!env.ADMIN_KEY && !DEV) return json({ error: 'ADMIN_KEY belum dipasang' }, 503);
    if (await getRole(request, env) !== 'admin') return json({ error: 'Kunci salah' }, 401);
    if (request.method === 'PUT') {
      const b = await readBody(request);
      if (!UUID.test(String(b.key)) || typeof b.ok !== 'boolean') return json({ error: 'Data tidak valid' }, 400);
      const ids = await booth(ctx).judge(b.key, b.ok);
      if (!ids) return json({ error: 'Tiket tidak ditemukan' }, 404);
      if (!b.ok && ids.length) await env.PHOTOS.delete(ids.flatMap(id => FILES.map(f => `${id}/${f}`)));
    } else if (request.method === 'DELETE') { // a ticket and everything of it, for test sessions
      const b = await readBody(request), gone = UUID.test(String(b.key)) && await booth(ctx).drop(b.key);
      if (!gone) return json({ error: 'Tiket tidak ditemukan' }, 404);
      if (gone.ids.length) await env.PHOTOS.delete(gone.ids.flatMap(id => FILES.map(f => `${id}/${f}`)));
      await dropProof(env.RSVP, { proof: gone.proof });
    } else if (request.method !== 'GET') return json({ error: 'Metode tidak didukung' }, 405);
    return json({ tickets: await booth(ctx).tickets() });
  }

  const remote = /^Remote ([0-9a-f-]{36})$/.exec(request.headers.get('authorization') || '')?.[1];
  if (remote) {
    if (!['GET ticket', 'POST start', 'POST frame', 'POST back', 'POST done', 'PUT upload'].includes(route)) return json({ error: 'Tidak ditemukan' }, 404);
    const res = await remoteRoute(request, env, ctx, url, route, remote);
    if (res) return res;
  }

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
  if (!remote && (!token || !(await booth(ctx).hasToken(token)))) return json({ error: 'Booth belum dibuka panitia' }, 401);
  if (route === 'POST control/create') return json(await booth(ctx).createControl(token));
  if (route === 'POST control/host-signal') {
    const b = await readBody(request), id = url.searchParams.get('id') || '';
    if (!UUID.test(id)) return json({ error: 'Sesi controller tidak valid' }, 400);
    const peer = await booth(ctx).controlSignal(id, 'host', token, b.data === undefined ? undefined : JSON.stringify(b.data));
    return peer === null ? json({ error: 'Sesi controller sudah berakhir' }, 404) : json({ peer: peer ? JSON.parse(peer) : null });
  }
  if (route === 'GET control/host' || route === 'POST control/host') {
    const id = url.searchParams.get('id') || '';
    if (!UUID.test(id)) return json({ error: 'Sesi controller tidak valid' }, 400);
    if (route === 'GET control/host') {
      const room = await booth(ctx).controlHost(id, token); return room ? json({ commands: JSON.parse(room.commands || '[]') }) : json({ error: 'Sesi controller sudah berakhir' }, 404);
    }
    const b = await readBody(request), state = b.state && typeof b.state === 'object' ? b.state : {}, preview = typeof b.preview === 'string' ? b.preview : '';
    const room = await booth(ctx).controlState(id, token, state, preview);
    if (!room) return json({ error: 'Sesi controller sudah berakhir' }, 404);
    booth(ctx).controlAck(id, token, Number(b.ack) || 0);
    return json({ ok: true, commands: room.commands });
  }
  if (route === 'POST camera/create') return json(await booth(ctx).createCamera(token));
  if (route === 'POST camera/host-signal') {
    const b = await readBody(request), id = url.searchParams.get('id') || '';
    if (!UUID.test(id)) return json({ error: 'Sesi kamera tidak valid' }, 400);
    const r = await booth(ctx).cameraSignal(id, 'host', token, b.data === undefined ? undefined : JSON.stringify(b.data));
    return r ? json(r) : json({ error: 'Sesi kamera sudah berakhir' }, 404);
  }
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

// the whole gallery is for who has a day pass, the same check as the rundown; a ticket of the photobooth remote only gets its own pictures.
// With config.galleryOpen the committee has unlocked it: anyone who opens /galeri sees every session, no pass needed
export async function gallery(request, env, ctx) {
  if ((await readConfig(env.RSVP)).galleryOpen) return json({ sessions: await booth(ctx).gallery(), open: true });
  const { success } = await env.CHECK_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' }); // names and pass numbers cannot be tried by the hundred
  if (!success) return json({ error: 'Terlalu banyak percobaan, coba lagi sebentar lagi' }, 429);
  const body = await readBody(request), no = Number(body.no), name = clean(body.name, 80);
  // a ticket of the photobooth remote opens only its own pictures, with its secret key: its number and name are not a login (numbers run R01, R02, … and names can be guessed)
  if (body.key !== undefined) {
    const t = UUID.test(String(body.key)) && await booth(ctx).ticket(body.key);
    return t && t.ok >= 0 ? json({ sessions: await booth(ctx).own(body.key) }) : json({ error: 'Tiket photobooth remote tidak berlaku' }, 403);
  }
  if (/^r/i.test(String(body.no ?? '').trim())) return json({ error: 'Foto photobooth remote dibuka lewat tautan fotomu, bukan dengan nomor tiket' }, 403);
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
