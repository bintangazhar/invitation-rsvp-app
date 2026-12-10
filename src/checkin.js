// Door check-in. RSVPs live in KV; who has entered lives in one Durable Object, because KV is eventually consistent and
// two phones at the door could both accept the same pass. Routes are called from adminRoute, after the key check (ADMIN_KEY or DOOR_KEY).
//   POST   /api/admin/checkin   body { code } (QR text from the day pass) or { id } (picked from the list)
//   DELETE /api/admin/checkin   body { id } undoes a check-in
import { DurableObject } from 'cloudflare:workers';
import { forAdmin, forDoor, json, nameKey } from './admin.js';
import { checkLocked } from './proof.js';

export class CheckinLog extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS checkins (id TEXT PRIMARY KEY, at TEXT NOT NULL)');
  }
  // first one wins: `fresh` is true only for the call that actually recorded the entry
  add(id) {
    const { rowsWritten } = this.ctx.storage.sql.exec('INSERT INTO checkins (id, at) VALUES (?, ?) ON CONFLICT (id) DO NOTHING', id, new Date().toISOString());
    const checkins = this.all();
    return { fresh: rowsWritten > 0, at: checkins[id], checkins };
  }
  remove(id) {
    this.ctx.storage.sql.exec('DELETE FROM checkins WHERE id = ?', id);
    return this.all();
  }
  all() {
    return Object.fromEntries(this.ctx.storage.sql.exec('SELECT id, at FROM checkins').toArray().map(r => [r.id, r.at]));
  }
}

export const checkinLog = ctx => ctx.exports.CheckinLog.getByName('main');

// QR text: IKOBASIK-2026|IKB-<no>|<name>|<guests>. The guest count is ignored, the stored RSVP is what counts.
export function parsePass(code) {
  const m = /^IKOBASIK-2026\|IKB-(\d{1,6})\|(.{2,80})\|1(?:\+\d+)?$/u.exec(String(code ?? '').trim());
  return m && { no: Number(m[1]), name: m[2] };
}

// Both number and name must match: a deleted guest's number is handed out again, so the number alone is not enough.
export async function findPass(kv, { no, name }) {
  const key = 'rsvp:' + nameKey(name);
  const rec = await kv.get(key, 'json');
  if (rec?.no === no) return { id: key, ...rec };
  const legacy = await kv.list({ prefix: key + '|' }); // older records were keyed "name|phone"
  for (const k of legacy.keys) {
    const r = await kv.get(k.name, 'json');
    if (r?.no === no) return { id: k.name, ...r };
  }
  return null;
}

const validId = id => typeof id === 'string' && id.startsWith('rsvp:') && new TextEncoder().encode(id).length <= 512;

export async function checkinRoute(request, env, ctx, role) {
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  if (!body || typeof body !== 'object') return json({ error: 'Data tidak valid' }, 400);

  if (request.method === 'DELETE') {
    if (!validId(body.id)) return json({ error: 'ID tidak valid' }, 400);
    return json({ checkins: await checkinLog(ctx).remove(body.id) });
  }
  if (request.method !== 'POST') return json({ error: 'Metode tidak didukung' }, 405);

  let guest;
  if (body.code !== undefined) {
    const pass = parsePass(body.code);
    if (!pass) return json({ error: 'Ini bukan QR day pass IKOBASIK' }, 400);
    guest = await findPass(env.RSVP, pass);
  } else {
    if (!validId(body.id)) return json({ error: 'ID tidak valid' }, 400);
    const rec = await env.RSVP.get(body.id, 'json');
    guest = rec && { id: body.id, ...rec };
  }
  if (!guest) return json({ error: 'Pass tidak ada di daftar RSVP' }, 404);
  // scanned or picked from the list: the QR text can be made by hand, so this is where an unpaid pass is really stopped
  if (await checkLocked(env.RSVP, guest)) return json({ error: `${guest.name} belum upload bukti bayar` }, 402);

  const { fresh, at, checkins } = await checkinLog(ctx).add(guest.id);
  return json({ status: fresh ? 'ok' : 'already', at, guest: (role === 'door' ? forDoor : forAdmin)(guest), checkins });
}
