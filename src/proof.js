// Proof of payment: a JPEG sent along with the RSVP, kept in KV as "proof:<random id>"; the RSVP holds the id in `proof`.
// Only the admin key can open one (GET /api/admin/proof?id=…), and it is deleted together with the RSVP.
import { isOwner, json, readConfig } from './admin.js';

// An RSVP made after this moment has no day pass until its proof of payment is in: no QR, no download, refused at the door. The rundown stays open. The four
// guests who were registered by then keep theirs. Nothing is locked while entry is free.
const PAY_FIRST_SINCE = '2026-12-10T16:00:37.000Z';
// `granted`: the committee gave this guest a day pass without proof of payment (PUT /api/admin/grant)
export const isLocked = (rec, htm) => htm > 0 && !rec.proof && !rec.granted && !isOwner(rec.name) && String(rec.at) > PAY_FIRST_SINCE;
export const checkLocked = async (kv, rec) => !rec.proof && isLocked(rec, (await readConfig(kv)).htm);

const MAX_PROOF = 40_960; // bytes; the page shrinks every picture to less than 40 KB (smaller made the amount and date unreadable for Clef)
export const MAX_BODY = 60_000; // the same as base64, plus the other fields
export const TOO_BIG = 'Gambar bukti bayar terlalu besar. Muat ulang halaman ini, lalu coba lagi'; // only a page from before the shrinking sends one

// base64 → { bytes } or { error }
export function readProof(b64) {
  let bytes;
  try { bytes = Uint8Array.from(atob(String(b64)), c => c.charCodeAt(0)); } catch { return { error: 'Bukti bayar tidak valid' }; }
  if (bytes.length > MAX_PROOF) return { error: TOO_BIG };
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { error: 'Bukti bayar harus berupa gambar' };
  return { bytes, b64: String(b64) };
}

export async function saveProof(kv, bytes) {
  const id = crypto.randomUUID();
  await kv.put('proof:' + id, bytes);
  return id;
}

export const dropProof = async (kv, rec) => { if (rec?.proof) await kv.delete('proof:' + rec.proof); };

export async function getProof(request, env) {
  const id = new URL(request.url).searchParams.get('id') || '';
  const bytes = /^[0-9a-f-]{36}$/.test(id) && await env.RSVP.get('proof:' + id, 'arrayBuffer');
  if (!bytes) return json({ error: 'Bukti bayar tidak ditemukan' }, 404);
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

// DELETE /api/admin/proof, body { id, proof }: the committee looked at this proof and it is not a payment. It is removed, so the guest
// counts as unpaid again and can upload another one. `proof` is the one they looked at: a newer upload is left alone.
export async function rejectProof(request, env) {
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  const id = String(body?.id || '');
  if (!id.startsWith('rsvp:') || !body.proof) return json({ error: 'Data tidak valid' }, 400);
  const rec = await env.RSVP.get(id, 'json');
  if (!rec) return json({ error: 'RSVP tidak ditemukan' }, 404);
  if (rec.proof && rec.proof !== body.proof) return json({ error: 'Tamu ini sudah upload bukti lain. Muat ulang halaman dulu' }, 409);
  const { proof, review, ...rest } = rec;
  await env.RSVP.put(id, JSON.stringify(rest));
  await dropProof(env.RSVP, body);
  return json({ locked: await checkLocked(env.RSVP, rest) });
}

// PUT /api/admin/grant, body { id, on }: the committee gives (on) or takes back (!on) a day pass for a guest who has not uploaded proof of payment,
// e.g. paid in cash or a guest of the committee. The proof can still be uploaded later.
export async function grantPass(request, env) {
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  const id = String(body?.id || '');
  if (!id.startsWith('rsvp:')) return json({ error: 'Data tidak valid' }, 400);
  const rec = await env.RSVP.get(id, 'json');
  if (!rec) return json({ error: 'RSVP tidak ditemukan' }, 404);
  const { granted, ...rest } = rec;
  const next = body.on ? { ...rest, granted: true } : rest;
  await env.RSVP.put(id, JSON.stringify(next));
  return json({ granted: !!next.granted, locked: await checkLocked(env.RSVP, next) });
}
