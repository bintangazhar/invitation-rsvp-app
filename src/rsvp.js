// /api/rsvp handlers. KV binding: RSVP (cloudflare.config.ts).
// Admin access (phone numbers, delete) lives in admin.js.
import { isOwner, json, listAll, nameKey, normPhone, readConfig } from './admin.js';
import { checkinLog, findPass } from './checkin.js';
import { checkLocked, dropProof, isLocked, MAX_BODY, readProof, saveProof, TOO_BIG } from './proof.js';
import { checkProof } from './verify.js';

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

async function readIndex(kv) {
  return (await kv.get('index', 'json')) || { count: 0, seq: 0, recent: [] };
}

export async function getRsvp(request, env) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  const idx = await readIndex(env.RSVP);
  if ((idx.recent || []).length < idx.count) { // an index from before every name was kept: fill the list in once
    const left = (await listAll(env.RSVP)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const fresh = await readIndex(env.RSVP);
    fresh.recent = [...(fresh.recent || []), ...left.filter(r => !(fresh.recent || []).some(x => x.name === r.name))].map(({ name, partner, kids }) => ({ name, partner, kids }));
    if (fresh.recent.length >= (fresh.count || 0)) await env.RSVP.put('index', JSON.stringify(fresh));
    idx.recent = fresh.recent;
  }
  // public: count + names only, no phone numbers
  return json({ count: idx.count, recent: idx.recent.map(({ name, partner, kids }) => ({ name, partner, kids })) });
}

export async function postRsvp(request, env) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  if (Number(request.headers.get('content-length')) > MAX_BODY) return json({ error: TOO_BIG }, 413);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Data tidak valid' }, 400); }

  const name = clean(body.name, 80);
  const phone = clean(body.phone, 20).replace(/[^\d+\s-]/g, '');
  const partner = Math.min(1, Math.max(0, parseInt(body.partner, 10) || 0));
  const kids = Math.min(6, Math.max(0, parseInt(body.kids, 10) || 0));
  if (name.length < 2) return json({ error: 'Nama wajib diisi' }, 400);
  const proof = body.proof ? readProof(body.proof) : null;
  if (proof?.error) return json({ error: proof.error }, 400);

  const idx = await readIndex(env.RSVP);
  // older indexes lack `nums` (pass numbers in use) and `phones` (normalised phone -> record key); build them once from the entries
  if (!idx.nums || !idx.phones) {
    const all = await listAll(env.RSVP);
    idx.nums = all.map(r => r.no);
    idx.phones = Object.fromEntries(all.filter(r => normPhone(r.phone)).map(r => [normPhone(r.phone), r.id]));
  }

  // One person = one RSVP. The same NAME *or* the same PHONE NUMBER (from any device) is the same person: nothing is created and
  // the existing pass is returned. Older records were keyed "name|phone", so look for those by name too.
  const ph = normPhone(phone);
  let key = 'rsvp:' + nameKey(name);
  let existing = await env.RSVP.get(key, 'json');
  if (!existing) {
    const legacy = await env.RSVP.list({ prefix: key + '|', limit: 1 });
    if (legacy.keys[0]) { key = legacy.keys[0].name; existing = await env.RSVP.get(key, 'json'); }
  }
  if (!existing && ph && idx.phones[ph]) { key = idx.phones[ph]; existing = await env.RSVP.get(key, 'json'); }
  if (existing) {
    if (proof && !existing.proof) { // someone who RSVP'd before paying: only fills a missing proof, never replaces one
      const check = await checkProof(env, proof.b64, (await readConfig(env.RSVP)).htm);
      if (check.error) return json({ error: check.error, badProof: true }, 400);
      existing.proof = await saveProof(env.RSVP, proof.bytes);
      if (check.review) existing.review = true;
      await env.RSVP.put(key, JSON.stringify(existing));
    }
    if (ph && !normPhone(existing.phone)) { // only fills a missing number, never overwrites one. phoneLate: anyone could have added it, so it cannot prove who is cancelling
      await env.RSVP.put(key, JSON.stringify({ ...existing, phone, phoneLate: true }));
      idx.phones[ph] = key;
      await env.RSVP.put('index', JSON.stringify(idx));
    }
    return json({ no: existing.no, name: existing.name, partner: existing.partner, kids: existing.kids, paid: !!existing.proof, locked: await checkLocked(env.RSVP, existing), existing: true });
  }

  // the committee can require proof of payment for a new RSVP (never when entry is free); otherwise the RSVP is taken and its day pass
  // stays locked until the proof is added. Checked after the lookup above, so a guest can always get back to an existing RSVP.
  const { htm, needProof } = await readConfig(env.RSVP);
  if (!proof && needProof && htm > 0) return json({ error: 'Upload bukti bayar dulu ya', needProof: true }, 400);
  const check = proof && await checkProof(env, proof.b64, htm);
  if (check?.error) return json({ error: check.error, badProof: true }, 400);

  // pass numbers: a new RSVP takes the smallest number nobody is using, so a deleted number is reused
  // (and numbering restarts at 2 when everything was deleted). 001 is kept for the organiser (isOwner).
  const used = new Set(idx.nums);
  let no = isOwner(name) ? 1 : 2; while (used.has(no)) no += 1;
  idx.nums = [...idx.nums, no].sort((a, b) => a - b);
  idx.count = idx.nums.length;
  if (ph) idx.phones[ph] = 'rsvp:' + nameKey(name);

  const token = crypto.randomUUID(); // returned once, to the device that made the RSVP; needed to cancel it
  const rec = { no, name, phone, partner, kids, token, at: new Date().toISOString() };
  if (proof) rec.proof = await saveProof(env.RSVP, proof.bytes);
  if (check?.review) rec.review = true; // the committee should look at this one
  await env.RSVP.put(key, JSON.stringify(rec));

  idx.recent = [{ name, partner, kids }, ...(idx.recent || []).filter(r => r.name !== name)];
  await env.RSVP.put('index', JSON.stringify(idx));

  return json({ no, name, partner, kids, token, paid: !!proof, locked: isLocked(rec, htm) });
}

// POST /api/proof, body { no, name, proof? } from the day pass: says whether this RSVP has proof of payment and whether its pass is
// locked, and adds the proof when it is missing. Like the form, it never replaces one and never sends one back.
export async function guestProof(request, env) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  if (Number(request.headers.get('content-length')) > MAX_BODY) return json({ error: TOO_BIG }, 413);
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  const no = Number(body?.no), name = clean(body?.name, 80);
  if (!Number.isInteger(no) || name.length < 2) return json({ error: 'Data tidak valid' }, 400);
  const proof = body.proof ? readProof(body.proof) : null;
  if (proof?.error) return json({ error: proof.error }, 400);
  const found = await findPass(env.RSVP, { no, name });
  if (!found) return json({ error: 'RSVP kamu tidak ditemukan' }, 404);
  if (found.proof || !proof) return json({ paid: !!found.proof, locked: await checkLocked(env.RSVP, found) });
  const check = await checkProof(env, proof.b64, (await readConfig(env.RSVP)).htm);
  if (check.error) return json({ error: check.error, badProof: true }, 400);
  const { id, ...rec } = found;
  if (check.review) rec.review = true;
  rec.proof = await saveProof(env.RSVP, proof.bytes);
  await env.RSVP.put(id, JSON.stringify(rec));
  return json({ paid: true, locked: false });
}

// POST /api/proof/check, body { proof }: tells the guest right after choosing a picture whether it will be accepted. Nothing is stored,
// and the picture is checked again when it is really sent, because this answer passes through the browser.
export async function precheckProof(request, env) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) return json({ error: TOO_BIG }, 413);
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  const proof = readProof(body?.proof);
  if (proof.error) return json({ error: proof.error, badProof: true }, 400);
  const { success } = await env.CHECK_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) return json({ error: 'Terlalu banyak percobaan' }, 429);
  const check = await checkProof(env, proof.b64, (await readConfig(env.RSVP)).htm);
  return check.error ? json({ error: check.error, badProof: true }, 400) : json({ ok: true, review: check.review });
}

// DELETE /api/rsvp, body { no, name, token?, phone? }: a guest cancels their own RSVP. Names are public and a pass number can be
// looked up by name, so the guest must also have the token from their RSVP, or know the phone number they gave with it.
export async function cancelRsvp(request, env, ctx) {
  if (!env.RSVP) return json({ error: 'KV belum di-bind' }, 500);
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  const no = Number(body?.no), name = clean(body?.name, 80);
  if (!Number.isInteger(no) || name.length < 2) return json({ error: 'Data tidak valid' }, 400);

  const rec = await findPass(env.RSVP, { no, name });
  if (!rec) return json({ error: 'RSVP ini sudah tidak ada' }, 404);
  const ownPhone = rec.phoneLate ? '' : normPhone(rec.phone);
  const byToken = !!rec.token && body.token === rec.token;
  const byPhone = !!ownPhone && normPhone(body.phone) === ownPhone;
  if (!byToken && !byPhone) {
    if (!ownPhone) return json({ error: 'RSVP ini tidak bisa dibatalkan dari sini. Hubungi panitia ya' }, 403);
    return json({ error: body.phone ? 'Nomor HP tidak cocok dengan RSVP' : 'Isi nomor HP yang dipakai waktu RSVP', needPhone: true }, 403);
  }
  if ((await checkinLog(ctx).all())[rec.id]) return json({ error: 'Kamu sudah check-in, jadi RSVP tidak bisa dibatalkan' }, 409);

  await env.RSVP.delete(rec.id);
  await dropProof(env.RSVP, rec);
  // take only this guest out of the index: KV listings lag, so a full rebuild could drop someone who RSVP'd a moment ago
  const idx = await readIndex(env.RSVP);
  if (idx.nums) { const i = idx.nums.indexOf(rec.no); if (i >= 0) idx.nums.splice(i, 1); }
  if (idx.phones) for (const [p, id] of Object.entries(idx.phones)) if (id === rec.id) delete idx.phones[p];
  idx.count = idx.nums ? idx.nums.length : Math.max(0, idx.count - 1);
  idx.recent = (idx.recent || []).filter(r => r.name !== rec.name);
  if (idx.recent.length < idx.count) { // the page shows every name
    const left = (await listAll(env.RSVP)).filter(r => r.id !== rec.id && !idx.recent.some(x => x.name === r.name)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    idx.recent = [...idx.recent, ...left.map(({ name, partner, kids }) => ({ name, partner, kids }))];
  }
  await env.RSVP.put('index', JSON.stringify(idx));
  return json({ ok: true, count: idx.count });
}
