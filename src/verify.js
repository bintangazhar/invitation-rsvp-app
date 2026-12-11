// Looks at an uploaded proof of payment with Clef (Workers AI, a decision model that reads images and keeps no data), before it is stored.
// It keeps out pictures that are not a payment at all. It cannot tell a real receipt from a well edited one: only the QRIS statement can.
import { readQris } from './qris.js';

const MODEL = '@cf/cloudflare/clef', MAX_WAIT = 15_000;

const QUESTIONS = {
  receipt: {
    type: 'noul',
    instructions: 'Is the image a proof of payment: a screenshot or photo of a receipt, transfer or QRIS transaction detail from a bank, e-wallet or payment app?',
    criteria: {
      true: 'A transaction result or receipt that shows an amount of money paid or transferred, in any language, light or dark, cropped or photographed from a screen',
      false: 'Anything else: a person, animal, scenery, meme, blank picture, chat, event invitation, or only a QRIS code to be scanned without a completed transaction',
    },
  },
  done: {
    type: 'noul',
    instructions: 'Does the image show that the payment was completed successfully?',
    criteria: { true: 'Successful, completed, paid (berhasil, sukses, selesai)', false: 'Failed, cancelled, pending, still waiting for payment or confirmation, or no payment at all' },
  },
};

const rp = n => 'Rp' + n.toLocaleString('id-ID');

// Who must have been paid: the merchant name and NMID each QR code holds. The photobooth remote has its own QRIS (public/assets/qris-remote.jpg);
// the entry fee uses public/assets/qris.jpeg, unless the admin uploaded another QRIS (qris.js): then the name is unknown here and not checked.
// Names are cut off at 24 characters in the QR code, so receipts may show more or less of them.
const PAYEES = {
  entry: { name: 'Muhammad Aqil Khairullah, Service', short: 'Muhammad Aqil Khairullah', extra: 'Service', nmid: 'ID1026660336151' },
  booth: { name: 'BINTANG AZHAR, Digital &', short: 'Bintang Azhar', extra: 'Digital', nmid: 'ID1026520801998' },
};
const payeeQuestion = (kind, { name, short, extra, nmid }) => ({
  type: 'noul',
  instructions: `Was the money paid to the merchant "${name}" (${short}), the QRIS of the ${kind === 'booth' ? 'photobooth' : 'event'}?`,
  criteria: {
    true: `The recipient or merchant name in the image is ${short}, in any letter case, possibly with "${extra}" after it or cut off, or the merchant ID (NMID) is ${nmid}`,
    false: 'The recipient or merchant is someone or something else, or no recipient or merchant name is visible',
  },
});

// the month and year of today in Indonesia (WIB): a proof must be from this month
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export function thisMonth(now = Date.now()) {
  const d = new Date(now + 7 * 3600_000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
}
const dateQuestion = ({ y, m }) => {
  const mm = String(m + 1).padStart(2, '0'), yy = String(y).slice(2), id = BULAN[m].slice(0, 3), en = MONTHS[m].slice(0, 3);
  return {
    type: 'noul',
    instructions: `Is the date of the transaction in ${MONTHS[m]} ${y}?`,
    criteria: {
      true: `The transaction date is in ${MONTHS[m]} ${y}, in any format, for example 18/${mm}/${y}, 18-${mm}-${yy}, 18 ${id} ${y} or ${en} 18, ${y}`,
      false: 'The date is in another month or another year, or no date is visible',
    },
  };
};

// what was paid for: the entry fee of the event, or one session of the photobooth remote (src/booth.js)
const STATES = {
  entry: htm => `A guest uploaded this image as proof of paying the entry fee of an event in Indonesia by QRIS. The fee is ${rp(htm)} per person, and one payment may cover several people. In Indonesian amounts the dot separates thousands.`,
  booth: htm => `Someone uploaded this image as proof of paying for one session of an online photobooth of an event in Indonesia by QRIS. The price is ${rp(htm)} per session. In Indonesian amounts the dot separates thousands.`,
};

// probabilities from 0 to 1. `amount`: at least the price, because one payment may cover several guests.
// `payee`: whether to ask who was paid (false for an entry fee paid to a QRIS the admin uploaded)
export async function askClef(ai, b64, htm, kind = 'entry', payee = true, month = thisMonth()) {
  const { answers } = await ai.run(MODEL, {
    model: 'clef',
    images: ['data:image/jpeg;base64,' + b64],
    state: STATES[kind](htm),
    questions: {
      ...QUESTIONS,
      // asked the other way round ("less than the price?"): Clef answered "at least the price?" for Rp10.000 against Rp95.000 with 0.88, but this one 0.96 vs 0.04
      under: {
        type: 'noul',
        instructions: `Is the amount paid in the image LESS than ${rp(htm)}?`,
        criteria: {
          true: `The amount paid shown in the image is below ${rp(htm)}, for example ${[.01, .05, .1, .5, .9].map(n => rp(Math.round(htm * n))).join(', ')}`,
          false: `The amount paid shown in the image is ${rp(htm)} or more, for example ${[1, 2, 3, 4].map(n => rp(htm * n)).join(', ')}, with or without an admin fee`,
        },
      },
      // a second look at the same thing, because the answers drift when more questions are asked in one call: the lower of the two counts
      big: {
        type: 'noul',
        instructions: `The amount paid is the largest number on the receipt, usually at the top. Is that amount ${rp(htm)} or more?`,
        criteria: { true: `That amount is ${rp(htm)} or more`, false: `That amount is below ${rp(htm)}, or is not visible` },
      },
      ...(payee ? { payee: payeeQuestion(kind, PAYEES[kind]) } : {}),
      date: dateQuestion(month),
    },
  });
  const p = { receipt: answers.receipt.noul, done: answers.done.noul, amount: Math.min(1 - answers.under.noul, answers.big.noul) };
  if (payee) p.payee = answers.payee.noul;
  p.date = answers.date.noul;
  return p;
}

// Clef is billed in neurons per call, and the same picture is checked twice: right after the guest chooses it (/api/proof/check) and again when
// the form is sent. The verdict is kept in KV for an hour under "clef:<sha-256 of the picture>:<price>[:booth]:<year-month>[:any]", so the second check costs nothing.
// Only a real answer is kept, never the fallback after an outage or a timeout.
const HOUR = 3600;
async function cacheKey(b64, htm, kind, extra) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b64));
  return 'clef:' + [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('') + ':' + htm + (kind === 'entry' ? '' : ':' + kind) + ':' + extra;
}

// → { error } when it is clearly not a (sufficient) payment, otherwise { review }: true when the committee should look at it themselves.
// A guest who paid must never be stuck because of the model, so doubt, an outage or a slow answer lets the picture through for review.
export async function checkProof(env, b64, htm, kind = 'entry') {
  if (!htm) return { review: false };
  const month = thisMonth();
  let key, payee = true;
  try {
    if (kind === 'entry') payee = !(await readQris(env.RSVP));
    key = await cacheKey(b64, htm, kind, `${month.y}-${month.m + 1}${payee ? '' : ':any'}`);
    const hit = await env.RSVP.get(key, 'json');
    if (hit) return hit;
  } catch (e) { console.error('clef cache read', e); key = null; }
  let timer;
  try {
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), MAX_WAIT); });
    const p = await Promise.race([askClef(env.AI, b64, htm, kind, payee, month), late]);
    if (!Object.values(p).every(Number.isFinite)) throw new Error('unexpected answer');
    let verdict;
    if (p.receipt < .3) verdict = { error: 'Gambar ini sepertinya bukan bukti bayar. Upload screenshot transaksi yang berhasil ye, budak!' };
    else if (p.done < .15) verdict = { error: 'Transaksi di gambar ini belum berhasil. Upload bukti setelah pembayarannya sukses ye, budak!' };
    else if (p.amount < .15) verdict = { error: `Nominal di gambar ini kurang dari ${rp(htm)} atau tidak terlihat. Upload bukti yang nominalnya jelas ye, budak!` };
    else if (payee && p.payee < .3) verdict = { error: `Pembayaran di gambar ini bukan ke QRIS ${kind === 'booth' ? 'photobooth' : 'IKOBASIK'} (${PAYEES[kind].short}), atau nama penerimanya tidak terlihat. Bayar lewat QRIS di halaman ini, lalu upload buktinya ye, budak!` };
    else if (p.date < .3) verdict = { error: `Tanggal transaksi di gambar ini bukan ${BULAN[month.m]} ${month.y}, atau tidak terlihat. Upload bukti pembayaran yang baru ye, budak!` };
    else verdict = { review: Math.min(...Object.values(p)) < .7 };
    if (key) await env.RSVP.put(key, JSON.stringify(verdict), { expirationTtl: HOUR }).catch(e => console.error('clef cache write', e));
    return verdict;
  } catch (e) {
    console.error('proof not checked', e);
    return { review: true };
  } finally { clearTimeout(timer); }
}
