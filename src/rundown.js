// Event rundown, stored under its own KV key so saving the event info never touches it.
//   POST /api/rundown          body { no, name } (from the guest's day pass): only someone with an RSVP gets to see it, paid or not
//   PUT  /api/admin/rundown    body { items: [{ time: "HH:mm", title, note }] } replaces the whole list, kept in the order sent (called from adminRoute)
import { clean, json } from './admin.js';
import { findPass } from './checkin.js';

const MAX_ITEMS = 40;

export const readRundown = async kv => (await kv.get('rundown', 'json')) || [];

export async function putRundown(request, env) {
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  if (!Array.isArray(body?.items)) return json({ error: 'Data tidak valid' }, 400);
  if (body.items.length > MAX_ITEMS) return json({ error: `Rundown maksimal ${MAX_ITEMS} acara` }, 400);
  const items = body.items.map(i => ({ time: String(i?.time ?? ''), title: clean(i?.title, 80), note: clean(i?.note, 500) }));
  if (items.some(i => !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time) || !i.title)) return json({ error: 'Setiap acara perlu jam dan nama' }, 400);
  await env.RSVP.put('rundown', JSON.stringify(items));
  return json({ items });
}

export async function guestRundown(request, env) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  const no = Number(body?.no), name = clean(body?.name, 80);
  if (!Number.isInteger(no) || name.length < 2) return json({ error: 'Data tidak valid' }, 400);
  if (!(await findPass(env.RSVP, { no, name }))) return json({ error: 'RSVP kamu tidak ditemukan. Rundown hanya untuk yang sudah RSVP.' }, 403);
  return json({ items: await readRundown(env.RSVP) });
}
