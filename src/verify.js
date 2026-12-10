// Looks at an uploaded proof of payment with Clef (Workers AI, a decision model that reads images and keeps no data), before it is stored.
// It keeps out pictures that are not a payment at all. It cannot tell a real receipt from a well edited one: only the QRIS statement can.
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

// The photobooth remote is paid to its own QRIS (public/assets/qris-remote.jpg), so its proof must also show who was paid and when.
// Merchant name and NMID are what that QR code holds; the name is cut off at 24 characters there, so receipts may show more or less of it.
const BOOTH_PAYEE = { name: 'BINTANG AZHAR, Digital &', nmid: 'ID1026520801998' };
const boothQuestions = {
  payee: {
    type: 'noul',
    instructions: `Was the money paid to the merchant "${BOOTH_PAYEE.name}" (Bintang Azhar), the QRIS of the photobooth?`,
    criteria: {
      true: `The recipient or merchant name in the image is Bintang Azhar, in any letter case, possibly with "Digital" after it or cut off, or the merchant ID (NMID) is ${BOOTH_PAYEE.nmid}`,
      false: 'The recipient or merchant is someone or something else, or no recipient or merchant name is visible',
    },
  },
  date: {
    type: 'noul',
    instructions: 'Is the date of the transaction in December 2026?',
    criteria: {
      true: 'The transaction date is in December 2026, in any format, for example 18/12/2026, 18-12-26, 18 Des 2026 or Dec 18, 2026',
      false: 'The date is in another month or another year, or no date is visible',
    },
  },
};

// what was paid for: the entry fee of the event, or one session of the photobooth remote (src/booth.js)
const STATES = {
  entry: htm => `A guest uploaded this image as proof of paying the entry fee of an event in Indonesia by QRIS. The fee is ${rp(htm)} per person, and one payment may cover several people. In Indonesian amounts the dot separates thousands.`,
  booth: htm => `Someone uploaded this image as proof of paying for one session of an online photobooth of an event in Indonesia by QRIS. The price is ${rp(htm)} per session. In Indonesian amounts the dot separates thousands.`,
};

// probabilities from 0 to 1. `amount`: at least the price, because one payment may cover several guests.
export async function askClef(ai, b64, htm, kind = 'entry') {
  const { answers } = await ai.run(MODEL, {
    model: 'clef',
    images: ['data:image/jpeg;base64,' + b64],
    state: STATES[kind](htm),
    questions: {
      ...QUESTIONS,
      amount: {
        type: 'noul',
        instructions: `Is the amount paid in the image ${rp(htm)} or more?`,
        criteria: {
          true: `The amount or total is ${htm} rupiah or higher, for example ${[1, 2, 3, 4].map(n => rp(htm * n)).join(', ')}, with or without an admin fee`,
          false: `The amount is lower than ${htm} rupiah, for example ${[.1, .5, .9].map(n => rp(Math.round(htm * n))).join(', ')}, or no amount is visible`,
        },
      },
      ...(kind === 'booth' ? boothQuestions : {}),
    },
  });
  const p = { receipt: answers.receipt.noul, done: answers.done.noul, amount: answers.amount.noul };
  if (kind === 'booth') { p.payee = answers.payee.noul; p.date = answers.date.noul; }
  return p;
}

// Clef is billed in neurons per call, and the same picture is checked twice: right after the guest chooses it (/api/proof/check) and again when
// the form is sent. The verdict is kept in KV for an hour under "clef:<sha-256 of the picture>:<price>", so the second check costs nothing.
// Only a real answer is kept, never the fallback after an outage or a timeout.
const HOUR = 3600;
async function cacheKey(b64, htm, kind) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b64));
  return 'clef:' + [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('') + ':' + htm + (kind === 'entry' ? '' : ':' + kind);
}

// → { error } when it is clearly not a (sufficient) payment, otherwise { review }: true when the committee should look at it themselves.
// A guest who paid must never be stuck because of the model, so doubt, an outage or a slow answer lets the picture through for review.
export async function checkProof(env, b64, htm, kind = 'entry') {
  if (!htm) return { review: false };
  let key;
  try {
    key = await cacheKey(b64, htm, kind);
    const hit = await env.RSVP.get(key, 'json');
    if (hit) return hit;
  } catch (e) { console.error('clef cache read', e); key = null; }
  let timer;
  try {
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), MAX_WAIT); });
    const p = await Promise.race([askClef(env.AI, b64, htm, kind), late]);
    if (!Object.values(p).every(Number.isFinite)) throw new Error('unexpected answer');
    let verdict;
    if (p.receipt < .3) verdict = { error: 'Gambar ini sepertinya bukan bukti bayar. Upload screenshot transaksi yang berhasil ye, budak!' };
    else if (p.done < .15) verdict = { error: 'Transaksi di gambar ini belum berhasil. Upload bukti setelah pembayarannya sukses ye, budak!' };
    else if (p.amount < .15) verdict = { error: `Nominal di gambar ini kurang dari ${rp(htm)} atau tidak terlihat. Upload bukti yang nominalnya jelas ye, budak!` };
    else if (kind === 'booth' && p.payee < .3) verdict = { error: 'Pembayaran di gambar ini bukan ke QRIS photobooth (Bintang Azhar), atau nama penerimanya tidak terlihat. Bayar lewat QRIS di halaman ini, lalu upload buktinya ye, budak!' };
    else if (kind === 'booth' && p.date < .3) verdict = { error: 'Tanggal transaksi di gambar ini bukan Desember 2026, atau tidak terlihat. Upload bukti pembayaran yang baru ye, budak!' };
    else verdict = { review: Math.min(...Object.values(p)) < .7 };
    if (key) await env.RSVP.put(key, JSON.stringify(verdict), { expirationTtl: HOUR }).catch(e => console.error('clef cache write', e));
    return verdict;
  } catch (e) {
    console.error('proof not checked', e);
    return { review: true };
  } finally { clearTimeout(timer); }
}
