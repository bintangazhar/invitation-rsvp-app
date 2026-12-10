// The QRIS picture guests pay with. KV "qris" holds the id of the uploaded picture, '' or nothing = public/assets/qris.jpeg. It has its
// own key so saving the event info never touches it; the picture itself is stored and served like the link preview's (preview.js).
//   PUT /api/admin/qris   body { image }: a base64 JPEG, or null for the default picture (called from adminRoute)
import { json } from './admin.js';
import { saveImage } from './preview.js';

export const readQris = async kv => (await kv.get('qris')) || '';

export async function putQris(request, env) {
  let body;
  try { body = await request.json(); } catch { /* handled below */ }
  if (body?.image === null) { await env.RSVP.delete('qris'); return json({ qris: '' }); }
  if (typeof body?.image !== 'string') return json({ error: 'Data tidak valid' }, 400);
  const saved = await saveImage(env.RSVP, body.image);
  if (saved.error) return json({ error: saved.error }, saved.status);
  await env.RSVP.put('qris', saved.id);
  return json({ qris: saved.id });
}
