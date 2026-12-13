/* IKOBASIK 2026 · app logic */
(() => {
  /* auto-update: every deploy stamps a build id (the ?v= on this script and /version.json). A page that was left open (a tab, the
     WhatsApp browser, an app on the home screen) checks it when it comes back to the screen and reloads itself when it is out of date. */
  const BUILD = (() => { try { return new URL(document.currentScript.src).searchParams.get('v'); } catch { return null; } })();
  let checking = false, proof = ''; // proof: the chosen proof of payment (base64 JPEG), see the form
  const checkBuild = async () => {
    if (!BUILD || checking) return;
    checking = true;
    try {
      const { v } = await (await fetch('/version.json?nc=' + Date.now(), { cache: 'no-store' })).json();
      if (v && v !== BUILD) {
        const a = document.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.value; // never wipe a half-filled form or a chosen proof of payment
        let tried = null; try { tried = sessionStorage.getItem('ikb-reload-for'); } catch {}
        if (!typing && !proof && tried !== v) { try { sessionStorage.setItem('ikb-reload-for', v); } catch {} location.reload(); } // once per version, so a stale cache can never loop
      }
    } catch {} finally { checking = false; }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkBuild(); });
  addEventListener('pageshow', e => { if (e.persisted) checkBuild(); }); // restored from the back/forward cache
  addEventListener('online', checkBuild);
  setTimeout(checkBuild, 3000); // shortly after load too, in case index.html itself came from an old cache

  const EVENT = { start: new Date('2026-12-18T16:00:00+07:00'), title: 'IKOBASIK · Seven Years Later (Ilmu Komunikasi FISIP UNTAN 2019)' };
  /* date and time come from the admin settings (start = "YYYY-MM-DDTHH:mm", WIB); `when` holds every spelling the page needs */
  const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const p2 = n => String(n).padStart(2, '0');
  const makeWhen = s => {
    const [d, t] = s.split('T'), [y, mo, da] = d.split('-').map(Number), [hh, mm] = t.split(':');
    const day = DAYS[new Date(Date.UTC(y, mo - 1, da)).getUTCDay()];
    return { date: d, full: `${day}, ${da} ${MON[mo - 1]} ${y} · ${hh}.${mm} WIB`, mid: `${day}, ${da} ${MON[mo - 1]} · ${hh}.${mm} WIB`,
      short: `${p2(da)}.${p2(mo)}.${String(y).slice(2)}`, day: day.toUpperCase(), time: `${hh}:${mm}` };
  };
  let when = makeWhen('2026-12-18T16:00');
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };

  /* toast */
  let tt;
  const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2400); };

  /* theme */
  const setTheme = t => { root.dataset.theme = t; localStorage.setItem('ikb-theme', t); $$('.js-theme').forEach(b => b.setAttribute('aria-checked', t === 'dark')); $('meta[name=theme-color]').content = t === 'dark' ? '#110E18' : '#ECEFF6'; };
  setTheme(root.dataset.theme);
  $$('.js-theme').forEach(b => b.addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark')));

  /* colourway per page, like the three story themes: card front, card back, form, pass */
  const stage = $('#stage');
  let page = 'invite';
  const applyHue = () => {
    root.dataset.hue = page === 'rsvp' || page === 'admin' || page === 'checkin' ? 'hijau' : page === 'pass' ? 'pink' : stage.classList.contains('flipped') ? 'ungu' : 'pink';
  };

  /* sparkles */
  const SP = [[8, 9, 22], [88, 8, 12], [4, 47, 14], [94, 36, 18], [10, 83, 12], [91, 82, 16], [46, 9, 10]];
  $('#sparks').innerHTML = SP.map(([x, y, s], i) =>
    `<svg class="spark" style="left:${x}%;top:${y}%;animation-delay:${-i * 0.7}s,${-i * 1.3}s" width="${s}" height="${s}" viewBox="0 0 24 24"><path d="M12 0C13 8 16 11 24 12 16 13 13 16 12 24 11 16 8 13 0 12 8 11 11 8 12 0Z"/></svg>`).join('');

  /* views */
  let wantScan = false;
  const show = id => {
    wantScan = id === 'checkin' && !getKey(); // log in first, then continue to the scanner
    if (wantScan) id = 'admin';
    page = id; applyHue();
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + id));
    $('#view-' + id).focus({ preventScroll: true }); // the button that was used is gone: continue from the new screen
    if (id === 'admin') adminInit();
    if (id === 'pass') payCheck();
    if (id === 'checkin') checkinInit(); else stopCam();
    if (id === 'rsvp') setTimeout(() => $('#f-name').focus({ preventScroll: true }), 350);
    history.replaceState(null, '', id === 'invite' ? location.pathname : '#' + id);
  };
  $$('.js-go').forEach(b => b.addEventListener('click', () => {
    const go = b.dataset.go;
    show(go === 'rsvp' && store.get('ikb-rsvp') ? 'pass' : go);
  }));

  /* flip card: tap, keyboard, swipe */
  const FLIP_MS = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 800; // same as --flip-t in styles.css
  // one turn at a time: the faces swap on a timer at 90deg, so a turn reversed half-way would show the wrong face
  let flipping = false; const flip = () => { if (flipping) return; flipping = true; setTimeout(() => { flipping = false; }, FLIP_MS); const back = stage.classList.toggle('flipped'); $('#flip').setAttribute('aria-pressed', back); $('.front').setAttribute('aria-hidden', back); $('.back').setAttribute('aria-hidden', !back); setTimeout(applyHue, FLIP_MS / 2); /* same moment the faces swap, when the card is edge-on */ };
  let sx = 0, sy = 0, moved = false;
  stage.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; moved = false; });
  stage.addEventListener('pointerup', e => {
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { moved = true; flip(); }
  });
  stage.addEventListener('click', () => { if (moved) { moved = false; return; } flip(); });

  /* fit-to-card: shrink each face's content (never enlarge) until nothing overflows the card, so no element is pushed out */
  let fitRaf;
  const fit = () => {
    $$('.front .content, .back .content').forEach(c => {
      let f = 1;
      for (let i = 0; i < 10; i++) {
        c.style.setProperty('--fit', f);
        // height needed = bottom of the last child + the bottom padding (scrollHeight alone can ignore that padding)
        const top = c.getBoundingClientRect().top, pb = parseFloat(getComputedStyle(c).paddingBottom) || 0;
        let end = 0; for (const k of c.children) end = Math.max(end, k.getBoundingClientRect().bottom);
        const over = Math.max(((end - top) / f + pb) / c.clientHeight, c.scrollWidth / c.clientWidth);
        if (over <= 1.002 || f <= .15) break;
        f = Math.max(.15, f / over * .995);
      }
    });
  };
  const scheduleFit = () => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fit); };
  new ResizeObserver(scheduleFit).observe(stage);
  document.fonts?.ready.then(scheduleFit);
  addEventListener('load', scheduleFit);

  /* hero card follows the mouse (fine pointers only; touch keeps swipe) */
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    stage.addEventListener('pointermove', e => {
      const b = stage.getBoundingClientRect();
      const x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5;
      stage.classList.add('hovering');
      stage.style.setProperty('--ty', `${x * 14}deg`);
      stage.style.setProperty('--tx', `${-y * 10}deg`);
      stage.style.setProperty('--mx', `${(x + .5) * 100}%`);
      stage.style.setProperty('--my', `${(y + .5) * 100}%`);
    });
    stage.addEventListener('pointerleave', () => { stage.classList.remove('hovering'); ['--tx', '--ty'].forEach(p => stage.style.removeProperty(p)); });
  }

  /* countdown: days as the big number, the rest on LCD cells */
  const cdEl = $('.js-countdown');
  const pad = n => String(n).padStart(2, '0');
  const tick = () => {
    let s = Math.max(0, Math.floor((EVENT.start - Date.now()) / 1000));
    const d = Math.floor(s / 86400); s %= 86400;
    const h = Math.floor(s / 3600); s %= 3600;
    const m = Math.floor(s / 60); s %= 60;
    $$('.js-clock').forEach(e => e.textContent = `D-${pad(d)} · ${pad(h)}:${pad(m)}:${pad(s)}`);
    $$('.js-days').forEach(e => e.textContent = pad(d));
    cdEl.innerHTML = [[h, 'jam'], [m, 'menit'], [s, 'detik']].map(([v, u]) => `<div class="cc"><b>${pad(v)}</b><span>${u}</span></div>`).join('');
  };
  tick(); setInterval(tick, 1000);

  /* stats + guest list */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initials = n => n.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const guestNote = g => [g.partner ? '+ pasangan' : '', g.kids ? `+ ${g.kids} anak` : ''].filter(Boolean).join(' & ') || 'datang sendiri';
  const renderStats = data => {
    const n = data.count || 0;
    $$('.js-count').forEach(e => e.textContent = `${n} manusia`);
    $$('.js-count-tag').forEach(e => e.textContent = `${n} hadir`);
    scheduleFit();
    $('#guest-list').innerHTML = (data.recent || []).map((g, i) =>
      `<li class="gr"><span class="gr-n">${i + 1}</span><span class="gr-av">${esc(initials(g.name))}</span><span><div class="gr-name">${esc(g.name)}</div><div class="gr-note">${esc(guestNote(g))}</div></span></li>`).join('');
  };
  const loadStats = async () => {
    try { const r = await fetch('/api/rsvp'); if (!r.ok) throw 0; renderStats(await r.json()); }
    catch { const me = store.get('ikb-rsvp'); renderStats({ count: me ? 1 : 0, recent: me ? [me] : [] }); }
  };
  loadStats();

  /* form */
  const counts = { partner: 0, kids: 0 };
  const LIMIT = { partner: 1, kids: 6 };
  let htm = 0; // ticket price per RSVP: covers the guest only, partner and kids are not covered and not charged here; set by applyConfig
  const people = g => 1 + (g.partner || 0) + (g.kids || 0);
  $$('[data-step]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.step; counts[k] = Math.min(LIMIT[k], Math.max(0, counts[k] + +b.dataset.d));
    $('#v-' + k).textContent = counts[k]; saveDraft();
  }));
  /* paying means leaving for a banking app, and phones may drop the page meanwhile: what was typed is kept until it is sent */
  const saveDraft = () => { try { store.set('ikb-draft', { name: $('#f-name').value, phone: $('#f-phone').value, ...counts }); } catch {} };
  ['#f-name', '#f-phone'].forEach(s => $(s).addEventListener('input', saveDraft));
  const draft = store.get('ikb-draft');
  if (draft) { $('#f-name').value = draft.name || ''; $('#f-phone').value = draft.phone || ''; for (const k in counts) { counts[k] = Math.min(LIMIT[k], Math.max(0, +draft[k] || 0)); $('#v-' + k).textContent = counts[k]; } }

  const needProof = on => { $('#pf-opt').textContent = on ? ' (wajib)' : ' (opsional)'; $('#pf-later').hidden = on; };
  /* proof of payment: any photo or screenshot becomes a JPEG of less than 40 KB. Smaller beats blurrier: the text stays readable at
     quality .35 and up, so the picture shrinks until it fits. */
  let pfRun = 0; // changes with every picture, so a late answer about an earlier one is ignored
  const pfMsg = (text, kind = '') => { const m = $('#pf-msg'); m.textContent = text; m.dataset.kind = kind; };
  const pfBusy = on => ['#pf-pick', '#f-submit', '#up-send'].forEach(s => { $(s).disabled = on; });
  const proofSet = b64 => { pfRun++; pfMsg(''); pfBusy(false); proof = b64; const i = $('#pf-img'); i.hidden = !b64; if (b64) i.src = 'data:image/jpeg;base64,' + b64; else i.removeAttribute('src'); $('#pf-pick .lbl').textContent = b64 ? 'Ganti bukti bayar' : 'Upload bukti bayar'; };
  const proofJpeg = async file => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const w = img.naturalWidth, h = img.naturalHeight;
      for (let side = Math.min(1400, Math.max(w, h)); ; side *= .88) {
        const k = side / Math.max(w, h), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
        const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.imageSmoothingQuality = 'high'; c.drawImage(img, 0, 0, cv.width, cv.height);
        for (const q of [.7, .6, .5, .35]) { const b64 = cv.toDataURL('image/jpeg', q).split(',')[1]; if (b64.length * .75 < 40_000) return b64; }
      }
    } finally { URL.revokeObjectURL(url); }
  };
  /* the QRIS picture from the admin: at most 2000px and about 400 KB, because it must stay sharp enough to scan */
  const qrisJpeg = async file => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      let b64;
      for (const [max, q] of [[2000, .85], [2000, .7], [1600, .7], [1600, .5], [1200, .5]]) {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.imageSmoothingQuality = 'high'; c.drawImage(img, 0, 0, cv.width, cv.height);
        b64 = cv.toDataURL('image/jpeg', q).split(',')[1]; if (b64.length * .75 < 400_000) break;
      }
      return b64;
    } finally { URL.revokeObjectURL(url); }
  };
  $('#pf-pick').addEventListener('click', () => $('#pf-file').click());
  $('#pf-file').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    $('#f-err').textContent = $('#up-err').textContent = '';
    try { proofSet(await proofJpeg(file)); } catch { proofSet(''); pfMsg('Gambar tidak bisa dibuka, pakai screenshot atau foto', 'bad'); return; }
    // checked right away, so a wrong picture is known before anything is sent. No answer is no problem: the server checks again on sending.
    const run = pfRun; pfBusy(true); pfMsg('Mengecek bukti bayar…');
    let res, data = {};
    try { res = await fetch('/api/proof/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ proof }), signal: AbortSignal.timeout?.(20000) }); data = await res.json(); } catch {}
    if (run !== pfRun) return;
    pfBusy(false);
    if (data.badProof) { proofSet(''); pfMsg(data.error, 'bad'); }
    else pfMsg(data.ok ? 'Bukti bayar diterima, tinggal dikirim' : 'Bukti akan dicek waktu dikirim');
    $('#pf-pick').scrollIntoView({ block: 'nearest' }); // the button right below the message
  });
  $('#pay-save').addEventListener('click', async e => {
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const r = await fetch($('#pay-qr').src); if (!r.ok) throw 0;
      const file = new File([await r.blob()], 'qris-ikobasik.jpg', { type: 'image/jpeg' });
      if (isIOS && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {}); // same as the day pass
      else { saveFile(file); toast('QRIS tersimpan'); }
    } catch { toast('Gagal menyimpan QRIS, coba lagi'); }
    btn.disabled = false;
  });
  $('#rsvp-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#f-name').value.trim().replace(/\s+/g, ' ');
    const phone = $('#f-phone').value.trim();
    const err = $('#f-err');
    const showErr = () => err.scrollIntoView({ block: 'nearest' }); // may be scrolled out of view on short screens
    const bad = el => ['#f-name', '#f-phone'].forEach(s => $(s).setAttribute('aria-invalid', s === el));
    if (name.length < 2) { bad('#f-name'); err.textContent = 'Isi nama kamu dulu ya'; $('#f-name').focus(); showErr(); return; }
    if (phone && !/^[+\d][\d\s-]{7,18}$/.test(phone)) { bad('#f-phone'); err.textContent = 'Nomor HP kayaknya belum benar'; $('#f-phone').focus(); showErr(); return; }
    err.textContent = ''; bad();
    const btn = $('#f-submit'); btn.disabled = true; btn.textContent = 'Mengirim…';
    const payload = { name, phone, partner: counts.partner, kids: counts.kids };
    const stop = msg => { err.textContent = msg; btn.disabled = false; btn.textContent = 'Kirim RSVP'; showErr(); };
    let rec;
    try {
      const r = await fetch('/api/rsvp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...payload, proof: $('#pay').hidden ? '' : proof }) });
      if (r.status >= 400 && r.status < 500) { // the server says what is wrong
        const x = await r.json().catch(() => ({}));
        if (x.badProof) proofSet(''); // pick another one, or send the RSVP without it
        if (x.needProof) { $('#pay').hidden = false; needProof(true); } // switched on after this page was opened
        return stop(x.error || 'RSVP gagal terkirim, coba lagi sebentar');
      }
      if (!r.ok) throw new Error('gagal');
      rec = await r.json();
    } catch (x) {
      if (location.protocol === 'file:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        rec = { ...payload, no: Math.floor(Math.random() * 900) + 100 }; // offline preview
      } else return stop('RSVP gagal terkirim, coba lagi sebentar');
    }
    const seen = rec.existing; delete rec.existing; if (rec.paid) rec.paidAt = Date.now();
    store.set('ikb-rsvp', rec); localStorage.removeItem('ikb-draft'); proofSet('');
    btn.disabled = false; btn.textContent = 'Kirim RSVP';
    fillPass(rec); show('pass'); loadStats();
    if (seen) toast(rec.locked ? 'Kamu sudah RSVP, tinggal upload bukti bayar' : 'Kamu sudah RSVP sebelumnya, ini pass-mu');
  });

  /* pass */
  const passNo = r => String(r.no).padStart(3, '0');
  const guestStr = r => { const extra = (r.partner || 0) + (r.kids || 0); return extra ? `1 + ${extra}` : '1'; };
  const fillPass = r => {
    $('#view-pass').classList.toggle('locked', !!r.locked); // the server decides (src/proof.js), and the door refuses a locked pass too
    $('#up-open').classList.toggle('alt', !r.locked); // the one thing left to do
    $$('.js-name').forEach(e => { e.textContent = r.name; });
    $('.js-no').textContent = 'No. ' + passNo(r);
    $('.js-guests').textContent = guestStr(r);
    $('.js-code').textContent = `IKB-${passNo(r)} · ${when.short}`;
    $('#qr-name').textContent = r.name; $('#qr-no').textContent = `No. ${passNo(r)}`;
    paintQR(r);
  };
  /* the QR on the pass is small, so a tap on the pass shows it full size */
  const qrBig = $('#qr-big');
  const openQR = () => { if (!qrBig.open) qrBig.showModal(); };
  $('#view-pass .passwrap').addEventListener('click', openQR);
  qrBig.addEventListener('click', e => { if (e.target === qrBig) qrBig.close(); }); // tap outside

  /* cancel RSVP: this device has the token from its own RSVP; an older RSVP or another device confirms with the phone number */
  const cx = $('#cx');
  $('#cx-open').addEventListener('click', () => {
    const r = store.get('ikb-rsvp'); if (!r) return show('rsvp');
    $('#cx-pf').hidden = !!r.token; $('#cx-phone').value = ''; $('#cx-err').textContent = '';
    cx.showModal(); $('#cx-keep').focus();
  });
  $('#cx-keep').addEventListener('click', () => cx.close());
  $('#cx-form').addEventListener('submit', async e => {
    e.preventDefault();
    const r = store.get('ikb-rsvp'), btn = $('#cx-yes'), err = $('#cx-err'); if (!r) return cx.close();
    btn.disabled = true; btn.textContent = 'Membatalkan…'; err.textContent = '';
    try {
      const res = await fetch('/api/rsvp', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ no: r.no, name: r.name, token: r.token, phone: $('#cx-phone').value.trim() }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok || (res.status === 404 && data.error)) { // 404: already removed, e.g. by the committee
        localStorage.removeItem('ikb-rsvp');
        $('#rsvp-form').reset(); Object.keys(counts).forEach(k => { counts[k] = 0; $('#v-' + k).textContent = 0; });
        cx.close(); show('invite'); loadStats(); toast(res.ok ? 'RSVP kamu sudah dibatalkan' : data.error);
      } else {
        err.textContent = data.error || 'Gagal membatalkan, coba lagi sebentar';
        if (data.needPhone) { $('#cx-pf').hidden = false; $('#cx-phone').focus(); }
      }
    } catch { err.textContent = 'Koneksi gagal, coba lagi sebentar'; }
    btn.disabled = false; btn.textContent = 'Ya, batalkan RSVP';
  });

  /* rundown: a little music player. Loaded each time it is opened so guests see the latest; the server only gives it to someone with
     an RSVP. The display counts down to the first item before the event, then whatever is on now (checked every 15 seconds while open). */
  const rd = $('#rd'), rdList = $('#rd-list');
  let rdItems = [], rdTimer;
  const rdLcd = (state, now, at = '', pos = '') => [['state', state], ['now', now], ['at', at], ['pos', pos]].forEach(([k, v]) => { const e = $('#rd-' + k); if (e.textContent !== v) e.textContent = v; });
  const rdAt = i => +new Date(`${when.date}T${i.time}:00+07:00`) + (i.time < '05:00' ? 864e5 : 0); // 00.00 to 04.59 is the night after the event
  const rdDot = t => t.replace(':', '.');
  // https://… in a note becomes a link; punctuation right after it is not part of the address
  const rdNote = s => s.split(/(https:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/i).map((t, x) => x % 2 ? `<a href="${esc(t)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>` : esc(t)).join('');
  const rdLeft = ms => { // "7 hari 19 jam", "5 jam 12 menit", "12 menit"
    const m = Math.max(1, Math.ceil(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), min = m % 60;
    return (d ? [[d, 'hari'], [h, 'jam']] : [[h, 'jam'], [min, 'menit']]).filter(([v]) => v).map(([v, u]) => `${v} ${u}`).join(' ');
  };
  const rdTick = () => {
    // the committee picks the order, so what is on now goes by the clock and not by the position in the list
    const now = Date.now(), n = rdItems.length, at = rdItems.map(rdAt), begun = at.filter(t => t <= now);
    const cur = begun.length ? at.lastIndexOf(Math.max(...begun)) : -1;
    const over = begun.length === n && now - at[cur] > 3 * 36e5; // the last item has no end time, so give it three hours
    const first = Math.min(...at), last = Math.max(...at), hm = t => rdDot(rdItems[at.indexOf(t)].time);
    const span = `${hm(first)}${last > first ? ' - ' + hm(last) : ''} WIB`; // first to last time in the rundown
    if (over) rdLcd('Selesai', 'Sampai ketemu lagi', when.short, span);
    else if (cur < 0) rdLcd('Mulai dalam', rdLeft(first - now), when.short, span);
    else rdLcd('Sedang berlangsung', rdItems[cur].title, `Mulai ${rdDot(rdItems[cur].time)} WIB`, `${p2(cur + 1)}/${p2(n)}`);
    [...rdList.children].forEach((li, x) => {
      const on = !over && x === cur;
      li.classList.toggle('past', at[x] <= now && !on); li.classList.toggle('on', on);
      if (on) li.setAttribute('aria-current', 'time'); else li.removeAttribute('aria-current');
    });
  };
  $('#rd-open').addEventListener('click', async () => {
    const r = store.get('ikb-rsvp'); if (!r) return show('rsvp');
    rdList.innerHTML = ''; rdLcd('Memuat', 'Sebentar ya…'); rd.showModal();
    clearInterval(rdTimer);
    try {
      const res = await fetch('/api/rundown', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ no: r.no, name: r.name }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return rdLcd('Gagal', data.error || 'Rundown gagal dimuat, coba lagi sebentar');
      rdItems = data.items;
      if (!rdItems.length) return rdLcd('Segera', 'Rundown belum diumumkan', 'Cek lagi nanti ya');
      rdList.innerHTML = rdItems.map((i, x) => `<li><span class="rd-no">${p2(x + 1)}</span><div><b>${esc(i.title)}</b>${i.note ? `<span>${rdNote(i.note)}</span>` : ''}</div><time datetime="${esc(i.time)}">${esc(rdDot(i.time))}</time></li>`).join('');
      rdTick();
      const on = $('.on', rdList); rdList.scrollTop = on ? on.offsetTop - rdList.offsetTop - 8 : 0;
      clearInterval(rdTimer); if (rd.open) rdTimer = setInterval(rdTick, 15000);
    } catch { rdLcd('Gagal', 'Koneksi gagal, coba lagi sebentar'); }
  });
  rd.addEventListener('close', () => clearInterval(rdTimer));
  rd.addEventListener('click', e => { if (e.target === rd) rd.close(); }); // tap outside

  /* proof of payment afterwards: the button is only there when a price is set and the server has no proof for this pass yet.
     Whether the pass is locked is asked at the same time, so it follows the server (e.g. when entry becomes free). */
  const up = $('#up'), payBody = $('#pay .panel-body');
  const payCheck = async () => {
    const r = store.get('ikb-rsvp'), btn = $('#up-open');
    // asked again even when paid, because the committee can refuse a proof; not right after an upload, while KV may still give the old answer
    if (!r || (!htm && !r.locked) || (r.paid && Date.now() - (r.paidAt || 0) < 9e4)) { btn.hidden = true; return; }
    if (r.locked) btn.hidden = false;
    try {
      const res = await fetch('/api/proof', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ no: r.no, name: r.name }) });
      const { paid, locked } = res.ok ? await res.json() : {}, now = store.get('ikb-rsvp');
      if (now?.no !== r.no || now.name !== r.name || now.paidAt !== r.paidAt) return; // changed while asking
      if (paid === undefined) { btn.hidden = !now.locked; return; } // no answer: stay as it was
      const next = { ...now, paid, locked }; store.set('ikb-rsvp', next); fillPass(next);
      btn.hidden = paid || (!htm && !locked);
      if (now.paid && !paid) toast('Bukti bayarmu belum diterima panitia, upload lagi ya');
    } catch { btn.hidden = !r.locked; }
  };
  $('#up-open').addEventListener('click', () => {
    const r = store.get('ikb-rsvp'); if (!r) return show('rsvp');
    $('#up-slot').append(payBody); proofSet(''); $('#up-err').textContent = ''; up.showModal(); up.scrollTop = 0;
  });
  up.addEventListener('close', () => { $('#pay').append(payBody); proofSet(''); });
  $('#up-close').addEventListener('click', () => up.close());
  $('#up-send').addEventListener('click', async () => {
    const r = store.get('ikb-rsvp'), btn = $('#up-send'), err = $('#up-err'); if (!r) return up.close();
    if (!proof) { err.textContent = 'Pilih gambar bukti bayarnya dulu ya'; return; }
    btn.disabled = true; btn.textContent = 'Mengirim…'; err.textContent = '';
    try {
      const res = await fetch('/api/proof', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ no: r.no, name: r.name, proof }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.paid) { const next = { ...r, paid: true, paidAt: Date.now(), locked: false }; store.set('ikb-rsvp', next); fillPass(next); $('#up-open').hidden = true; up.close(); $('#dl-pass').focus(); toast(r.locked ? 'Bukti bayar terkirim, day pass terbuka' : 'Bukti bayar terkirim'); }
      else { if (data.badProof) proofSet(''); err.textContent = data.error || 'Gagal mengirim, coba lagi sebentar'; err.scrollIntoView({ block: 'nearest' }); }
    } catch { err.textContent = 'Koneksi gagal, coba lagi sebentar'; }
    btn.disabled = false; btn.textContent = 'Kirim bukti bayar';
  });

  /* download pass as PNG (drawn on canvas) */
  const cssVar = n => getComputedStyle(root).getPropertyValue(n).trim();
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const spark = (c, x, y, s, col) => { c.save(); c.translate(x, y); c.scale(s / 24, s / 24); c.translate(-12, -12); c.fillStyle = col; c.fill(new Path2D('M12 0C13 8 16 11 24 12 16 13 13 16 12 24 11 16 8 13 0 12 8 11 11 8 12 0Z')); c.restore(); };
  /* QR: check-in payload for the door */
  const qrPayload = r => `IKOBASIK-2026|IKB-${passNo(r)}|${r.name}|${guestStr(r).replace(/\s/g, '')}`;
  const qrMatrix = text => {
    if (!window.qrcode) return null;
    if (qrcode.stringToBytesFuncs) qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(); return { n, at: (r, c) => q.isDark(r, c) };
  };
  const drawQR = (c, m, x, y, size, ink, paper) => {
    const quiet = 4, cell = size / (m.n + quiet * 2);
    c.fillStyle = paper; c.fillRect(x, y, size, size); c.fillStyle = ink;
    for (let r = 0; r < m.n; r++) for (let k = 0; k < m.n; k++) if (m.at(r, k)) c.fillRect(Math.floor(x + (k + quiet) * cell), Math.floor(y + (r + quiet) * cell), Math.ceil(cell), Math.ceil(cell));
  };
  const paintQR = r => { if (r.locked) { $$('.js-qr').forEach(cv => cv.getContext('2d').clearRect(0, 0, cv.width, cv.height)); return; } const m = qrMatrix(qrPayload(r)); if (!m) return; $$('.js-qr').forEach(cv => drawQR(cv.getContext('2d'), m, 0, 0, cv.width, '#16131C', '#fff')); };

  /* PNG pieces */
  const chromeText = (c, V, dark, text, x, y, font, align = 'left', outline = 5) => {
    c.save(); c.font = font; c.textAlign = align; c.textBaseline = 'alphabetic';
    const m = c.measureText(text), top = y - m.actualBoundingBoxAscent, bot = y + m.actualBoundingBoxDescent;
    const g = c.createLinearGradient(0, top, 0, bot);
    [[0, '#fff'], [.18, '#A8E9FF'], [.4, '#C7CEDB'], [.49, dark ? '#5A6072' : '#8C93A3'], [.54, '#FFB8E1'], [.62, '#fff'], [.82, '#C9B8FF'], [1, '#D8FFB0']].forEach(([o, col]) => g.addColorStop(o, col));
    c.save(); c.shadowColor = V('accent'); c.shadowBlur = 0; c.shadowOffsetX = outline * 1.4; c.shadowOffsetY = outline * 1.4; c.fillStyle = dark ? V('lcd') : V('ink');
    for (let a = 0; a < 16; a++) c.fillText(text, x + Math.cos(a / 8 * Math.PI) * outline, y + Math.sin(a / 8 * Math.PI) * outline);
    c.restore(); c.fillStyle = g; c.fillText(text, x, y); c.restore();
  };
  const sticker = (c, V, text, x, y, rot, bg, fg) => {
    c.save(); c.translate(x, y); c.rotate(rot * Math.PI / 180);
    c.font = '700 26px Unbounded'; const w = c.measureText(text).width + 48, h = 58;
    c.fillStyle = V('shadow'); rr(c, -w / 2 + 6, -h / 2 + 6, w, h, h / 2); c.fill();
    c.fillStyle = bg; rr(c, -w / 2, -h / 2, w, h, h / 2); c.fill(); c.lineWidth = 4; c.strokeStyle = V('line'); c.stroke();
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 0, 2); c.restore();
  };
  // thermal aura swirl: wobbly rainbow rings, blurred, faded out toward the bottom
  const swirl = (c, W, H, dark) => {
    const off = document.createElement('canvas'); off.width = W; off.height = H;
    const o = off.getContext('2d');
    const RING = [dark ? '#1A0B12' : '#FFF4F9', dark ? '#7D1828' : '#FFB6D5', '#E2433F', '#FF9B4C', '#FFE27C', '#A2F07C', '#35D2C8', '#3D7CFF', '#9282FF', '#ECE7FF'];
    if ('filter' in o) o.filter = 'blur(14px)';
    for (let i = 46; i > 0; i--) {
      const R = i * 22; o.beginPath();
      for (let a = 0; a <= 360; a += 4) {
        const t = a * Math.PI / 180, r = R * (1 + .13 * Math.sin(3 * t + 1.7 + i * .05) + .07 * Math.sin(5 * t + 4.1) + .04 * Math.sin(9 * t + .6 - i * .08));
        const x = W / 2 + Math.cos(t) * r * 1.35, y = -80 + Math.sin(t) * r * .9;
        a ? o.lineTo(x, y) : o.moveTo(x, y);
      }
      o.closePath(); o.fillStyle = RING[i % RING.length]; o.fill();
    }
    o.filter = 'none'; o.globalCompositeOperation = 'destination-in';
    const g = o.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.6, 'rgba(0,0,0,0)');
    o.fillStyle = g; o.fillRect(0, 0, W, H);
    c.save(); c.globalAlpha = dark ? .8 : .55; c.drawImage(off, 0, 0); c.restore();
  };
  /* download pass as PNG, 1080×1920 (9:16 story) */
  const renderPass = async r => {
    await document.fonts.ready;
    const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const V = n => cssVar('--color-' + n);
    const dark = root.dataset.theme === 'dark';
    const ink = V('ink');
    // sky + veil
    const sky = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = 'assets/sky.jpg'; });
    if (sky) { const s = Math.max(W / sky.width, H / sky.height); c.drawImage(sky, (W - sky.width * s) / 2, (H - sky.height * s) / 2, sky.width * s, sky.height * s); }
    let g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, dark ? 'rgba(11,16,38,.55)' : 'rgba(232,237,247,.15)'); g.addColorStop(1, dark ? 'rgba(11,16,38,.9)' : 'rgba(213,203,255,.55)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // aura swirl at the top + coloured edge glow (story style)
    swirl(c, W, H, dark);
    g = c.createRadialGradient(W / 2, H / 2, 520, W / 2, H / 2, 1250); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, V('glow'));
    c.save(); c.globalAlpha = dark ? .85 : .6; c.fillStyle = g; c.fillRect(0, 0, W, H); c.restore();
    // retro-futurist perspective grid on the floor
    c.save(); c.strokeStyle = dark ? 'rgba(191,231,255,.35)' : 'rgba(20,26,58,.18)'; c.lineWidth = 2;
    const hz = 1380;
    for (let i = -14; i <= 14; i++) { c.beginPath(); c.moveTo(W / 2 + i * 22, hz); c.lineTo(W / 2 + i * 190, H); c.stroke(); }
    for (let k = 0; k < 12; k++) { const yy = hz + Math.pow(k / 11, 2) * (H - hz); c.beginPath(); c.moveTo(0, yy); c.lineTo(W, yy); c.stroke(); }
    c.restore();
    // OS window title bar
    c.save(); g = c.createLinearGradient(0, 56, 0, 128); g.addColorStop(0, V('chrome-light')); g.addColorStop(1, V('chrome'));
    c.fillStyle = V('shadow'); rr(c, 66, 62, 948, 72, 18); c.fill();
    c.fillStyle = g; rr(c, 60, 56, 948, 72, 18); c.fill(); c.lineWidth = 4; c.strokeStyle = V('line'); c.stroke();
    c.fillStyle = V('lcd'); c.font = '26px Silkscreen'; c.textBaseline = 'middle'; c.fillText('ikobasik://day_pass.exe', 96, 94);
    [V('accent'), V('ice'), V('lavender')].forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.arc(900 + i * 38, 92, 13, 0, 7); c.fill(); c.lineWidth = 3; c.stroke(); });
    c.restore();
    // headline
    let fs = 96; c.font = `900 ${fs}px Unbounded`; while (c.measureText('SEVEN YEARS').width > 900) { fs -= 2; c.font = `900 ${fs}px Unbounded`; }
    chromeText(c, V, dark, 'SEVEN YEARS', W / 2, 270, `900 ${fs}px Unbounded`, 'center', 5);
    chromeText(c, V, dark, 'LATER', W / 2, 270 + fs + 8, `900 ${fs}px Unbounded`, 'center', 5);
    c.fillStyle = ink; c.font = '28px Silkscreen'; c.textAlign = 'center'; c.fillText('CHROME NOSTALGIA EDITION', W / 2, 270 + fs + 70); c.textAlign = 'left';

    // straps + clip
    const top = 500;
    c.save(); c.fillStyle = V('accent'); c.strokeStyle = V('line'); c.lineWidth = 4;
    c.beginPath(); c.moveTo(400, top - 40); c.lineTo(470, top - 40); c.lineTo(520, top + 170); c.lineTo(468, top + 170); c.closePath(); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(610, top - 40); c.lineTo(680, top - 40); c.lineTo(612, top + 170); c.lineTo(560, top + 170); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = V('on-accent'); c.font = '18px Silkscreen';
    c.save(); c.translate(452, top - 20); c.rotate(1.33); c.fillText('IKOBASIK · VIP', 0, 0); c.restore();
    c.save(); c.translate(642, top - 20); c.rotate(1.81); c.fillText('VIP · 2019', 0, 0); c.restore();
    c.restore();
    g = c.createLinearGradient(0, top + 150, 0, top + 214); g.addColorStop(0, '#fff'); g.addColorStop(.5, V('chrome-dark')); g.addColorStop(1, V('chrome-light'));
    c.fillStyle = g; rr(c, 488, top + 150, 104, 64, 16); c.fill(); c.lineWidth = 4; c.strokeStyle = V('line'); c.stroke();

    // card
    const x = 150, y = top + 190, w = 780, h = 960;
    c.save(); c.fillStyle = V('shadow'); rr(c, x + 14, y + 14, w, h, 48); c.fill(); c.restore();
    c.save(); rr(c, x, y, w, h, 48); c.clip();
    const cg = c.createConicGradient(0.6, x + w * .62, y + h * .38);
    [V('holo-1'), V('holo-2'), V('holo-3'), dark ? V('holo-2') : V('holo-4'), dark ? V('chrome') : '#fff', V('holo-1')].forEach((col, i, a) => cg.addColorStop(i / (a.length - 1), col));
    c.fillStyle = cg; c.fillRect(x, y, w, h);
    g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(.28, 'rgba(255,255,255,0)'); g.addColorStop(.44, dark ? 'rgba(238,242,250,.32)' : 'rgba(255,255,255,.8)'); g.addColorStop(.6, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(x, y, w, h);
    // scan lines on the foil
    c.fillStyle = dark ? 'rgba(0,0,0,.08)' : 'rgba(20,26,58,.035)'; for (let yy = y; yy < y + h; yy += 6) c.fillRect(x, yy, w, 2);
    // trading-card tab with vertical type
    const tbw = 64, tbh = h * .58;
    c.fillStyle = dark ? 'rgba(29,25,39,.5)' : 'rgba(255,255,255,.5)'; rr(c, x + w - tbw, y - 10, tbw + 10, tbh + 10, [0, 0, 0, 28]); c.fill();
    c.lineWidth = 4; c.strokeStyle = V('line'); c.beginPath(); c.moveTo(x + w - tbw, y); c.lineTo(x + w - tbw, y + tbh - 28); c.quadraticCurveTo(x + w - tbw, y + tbh, x + w - tbw + 28, y + tbh); c.lineTo(x + w, y + tbh); c.stroke();
    c.save(); c.translate(x + w - tbw / 2 - 11, y + 150); c.rotate(Math.PI / 2); c.fillStyle = ink; c.font = '24px Silkscreen'; c.textBaseline = 'alphabetic'; c.fillText(`IKOBASIK 2026 · NO. ${passNo(r)}`, 0, 0); c.restore();
    c.restore();
    rr(c, x, y, w, h, 48); c.lineWidth = 6; c.strokeStyle = V('line'); c.stroke();
    c.fillStyle = V('lcd'); c.globalAlpha = .75; rr(c, x + w / 2 - 70, y + 30, 140, 22, 11); c.fill(); c.globalAlpha = 1;

    const iw = w - tbw; // content width left of the tab
    c.fillStyle = ink; c.textBaseline = 'alphabetic';
    c.font = '30px Silkscreen'; c.fillText('DAY PASS', x + 56, y + 124); c.textAlign = 'right'; c.fillText('NO. ' + passNo(r), x + iw - 40, y + 124); c.textAlign = 'left';
    // guest name as the headline (chrome, 1–2 lines, auto-fit), VIP underneath
    const nameW = iw - 96, words = r.name.toUpperCase().split(' ');
    const fits = (lines, f) => { c.font = `900 ${f}px Unbounded`; return lines.every(l => c.measureText(l).width <= nameW); };
    let lines = [words.join(' ')], nfs = 130;
    while (!fits(lines, nfs) && nfs > 84) nfs -= 2;
    if (!fits(lines, nfs) && words.length > 1) {
      // split into two balanced lines at a word boundary
      let best = 1, bestD = Infinity;
      for (let i = 1; i < words.length; i++) { c.font = '900 100px Unbounded'; const d = Math.abs(c.measureText(words.slice(0, i).join(' ')).width - c.measureText(words.slice(i).join(' ')).width); if (d < bestD) { bestD = d; best = i; } }
      lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]; nfs = 112;
    }
    while (!fits(lines, nfs) && nfs > 40) nfs -= 2;
    const lh = nfs * 1.04, vipH = 84, blockH = lines.length * lh + 30 + vipH;
    const top0 = y + 150 + (380 - blockH) / 2;
    lines.forEach((l, i) => chromeText(c, V, dark, l, x + 52, top0 + nfs * .76 + i * lh, `900 ${nfs}px Unbounded`, 'left', Math.max(3, Math.round(nfs / 32))));
    // VIP as a badge, a different voice from the chrome name
    const vy = top0 + lines.length * lh + 30;
    c.save(); c.font = '900 52px Unbounded'; c.letterSpacing = '6px';
    const vw = c.measureText('VIP').width + 84;
    c.fillStyle = V('shadow'); rr(c, x + 58 + 8, vy + 8, vw, vipH, vipH / 2); c.fill();
    c.fillStyle = V('accent'); rr(c, x + 58, vy, vw, vipH, vipH / 2); c.fill(); c.lineWidth = 5; c.strokeStyle = V('line'); c.stroke();
    c.fillStyle = V('on-accent'); c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillText('VIP', x + 58 + vw / 2 + 3, vy + vipH / 2 + 3);
    c.restore(); c.textBaseline = 'alphabetic';
    // date, guests, venue (TBA until it is announced)
    const venueRaw = ($('#venue')?.textContent || '').trim();
    const venue = !venueRaw || /segera|tba/i.test(venueRaw) ? 'TBA' : venueRaw.toUpperCase();
    [['TANGGAL', when.short, x + 56], ['TAMU', guestStr(r), x + 270], ['TEMPAT', venue, x + 410]].forEach(([k, v, fx], i) => {
      c.fillStyle = ink; c.font = '26px Silkscreen'; c.fillText(k, fx, y + 566);
      if (i !== 2) { c.font = '700 40px Unbounded'; c.fillText(v, fx, y + 618); return; }
      // venue: shrink to fit on one line, else split over two lines, else cut with an ellipsis (admin can type any length)
      const maxW = x + iw - 30 - fx, set = f => { c.font = `700 ${f}px Unbounded`; }, wd = t => c.measureText(t).width;
      const fitVenue = txt => {
        for (let f = 40; f >= 24; f -= 2) { set(f); if (wd(txt) <= maxW) return { lines: [txt], f }; }
        const words = txt.split(' ');
        for (let f = 28; f >= 16; f -= 2) {
          set(f); let best = null;
          for (let k = 1; k < words.length; k++) {
            const l1 = words.slice(0, k).join(' '), l2 = words.slice(k).join(' '), m = Math.max(wd(l1), wd(l2));
            if (m <= maxW && (!best || m < best.m)) best = { lines: [l1, l2], m };
          }
          if (best) return { lines: best.lines, f };
        }
        set(16); let t = txt; while (t.length > 1 && wd(t + '…') > maxW) t = t.slice(0, -1);
        return { lines: [t + "…"], f: 16 };
      };
      const fit = fitVenue(v); set(fit.f);
      if (fit.lines.length === 1) c.fillText(fit.lines[0], fx, y + 618);
      else fit.lines.forEach((t, n) => c.fillText(t, fx, y + 600 + n * Math.round(fit.f * 1.2)));
    });
    // QR
    const qx = x + 56, qy = y + 650, qs = 230;
    c.fillStyle = V('line'); rr(c, qx - 6, qy - 6, qs + 12, qs + 12, 20); c.fill();
    const paintCardQR = () => { c.save(); rr(c, qx, qy, qs, qs, 14); c.clip(); const m = qrMatrix(qrPayload(r)); if (m) drawQR(c, m, qx, qy, qs, '#16131C', '#fff'); c.restore(); };
    // digital clock
    const lx = x + 326, lw = w - 326 - 56;
    c.fillStyle = V('lcd'); rr(c, lx, qy, lw, 140, 18); c.fill(); c.lineWidth = 4; c.strokeStyle = V('chrome-dark'); c.stroke();
    c.fillStyle = V('lcd-dim'); c.font = '20px Silkscreen'; c.fillText(`${when.day} · WIB`, lx + 24, qy + 40);
    c.fillStyle = V('accent'); c.beginPath(); c.arc(lx + lw - 30, qy + 32, 8, 0, 7); c.fill();
    c.fillStyle = V('lcd-text'); c.shadowColor = V('ice'); c.shadowBlur = 14; c.font = '62px Silkscreen'; c.fillText(when.time, lx + 22, qy + 112); c.shadowBlur = 0;
    // barcode
    c.fillStyle = ink; let bx = lx; const seed = [...('IKB' + passNo(r) + r.name)].map(ch => ch.charCodeAt(0));
    let k = 0; while (bx < lx + lw - 4) { const bw = 2 + (seed[k % seed.length] + k * 7) % 6; if (k % 2 === 0) c.fillRect(bx, qy + 160, Math.min(bw, lx + lw - bx), 56); bx += bw + 2; k++; }
    c.font = '20px Silkscreen'; c.fillText(`IKB-${passNo(r)} · IKOM UNTAN`, lx, qy + 248);

    // stickers
    sticker(c, V, 'CLASS OF 2019', 870, 624, 3, V('ice'), '#16131C');
    sticker(c, V, 'VIP ACCESS', 870, 520, -3, V('accent'), V('on-accent'));
    // pixel cursor clicking the VIP

    // footer wordmark
    chromeText(c, V, dark, 'IKOBASIK', W / 2, H - 108, '900 72px Unbounded', 'center', 4);
    c.fillStyle = ink; c.font = '22px Silkscreen'; c.textAlign = 'center'; c.fillText('ILMU KOMUNIKASI FISIP UNTAN 2019', W / 2, H - 44); c.textAlign = 'left';

    // stars
    const star = dark ? '#EEF2FA' : '#fff';
    [[48, 172, 34], [1036, 330, 30], [64, 780, 40], [1012, 1240, 48], [70, 1560, 36]].forEach(([sx, sy, ss]) => {
      c.save(); c.shadowColor = V('accent'); c.shadowBlur = 0; c.shadowOffsetX = 3; c.shadowOffsetY = 3; spark(c, sx, sy, ss, star); c.restore();
    });

    // film grain
    const id = c.getImageData(0, 0, W, H), px = id.data;
    for (let i = 0; i < px.length; i += 4) { const n = (Math.random() - .5) * 16; px[i] += n; px[i + 1] += n; px[i + 2] += n; }
    c.putImageData(id, 0, 0);
    paintCardQR(); // after the grain so it always scans
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    return new File([blob], `day-pass-ikobasik-${passNo(r)}.png`, { type: 'image/png' });
  };

  const saveFile = file => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  $('#dl-pass').addEventListener('click', async e => {
    const r = store.get('ikb-rsvp'); if (!r) return show('rsvp');
    if (r.locked) return;
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const file = await renderPass(r);
      // iOS Safari ignores download links for blobs; the share sheet has "Save Image"
      if (isIOS && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else { saveFile(file); toast('Day pass tersimpan'); }
    } catch { toast('Gagal membuat gambar, coba lagi'); }
    btn.disabled = false;
  });

  /* Google Calendar: opens a prefilled event */
  const calTime = ms => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const setCalLink = (venue, dress = 'Y2K!') => {
    const dc = dress ? `Dresscode ${dress}.` : '';
    // six hours, but never past 22.00 WIB; an event that starts at 21.00 or later gets one hour
    const start = +EVENT.start, end = Math.max(start + 36e5, Math.min(start + 6 * 36e5, +new Date(when.date + 'T22:00:00+07:00')));
    const p = { action: 'TEMPLATE', text: EVENT.title, ctz: 'Asia/Jakarta',
      dates: calTime(start) + '/' + calTime(end) };
    if (venue) { p.location = venue; p.details = dc; }
    else p.details = (dc + ' Lokasi menyusul via WhatsApp.').trim();
    $('#add-cal').href = 'https://calendar.google.com/calendar/render?' + new URLSearchParams(p);
  };
  setCalLink('');

  /* day pass reacts to mouse and finger: tilts toward it, dodges a little, glare follows */
  $$('.passwrap').forEach(wrap => {
    const pass = $('.pass', wrap);
    const move = e => {
      const b = wrap.getBoundingClientRect();
      const x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5;
      pass.classList.add('live');
      pass.style.setProperty('--ry', `${x * 36}deg`);
      pass.style.setProperty('--rx', `${-y * 30}deg`);
      pass.style.setProperty('--tx', `${-x * 14}px`);
      pass.style.setProperty('--ty', `${-y * 10}px`);
      pass.style.setProperty('--gx', `${(x + .5) * 100}%`);
      pass.style.setProperty('--gy', `${(y + .5) * 100}%`);
    };
    const leave = () => { pass.classList.remove('live'); ['--rx', '--ry', '--tx', '--ty'].forEach(p => pass.style.removeProperty(p)); };
    wrap.addEventListener('pointermove', move);
    wrap.addEventListener('pointerdown', e => { e.stopPropagation(); wrap.setPointerCapture?.(e.pointerId); move(e); });
    wrap.addEventListener('pointerup', e => { e.stopPropagation(); leave(); });
    wrap.addEventListener('pointerleave', leave);
    wrap.addEventListener('pointercancel', leave);
    // a tap on the pass gives it a little bounce instead of flipping the card
    wrap.addEventListener('click', e => { e.stopPropagation(); pass.classList.remove('pop'); void pass.offsetWidth; pass.classList.add('pop'); });
    pass.addEventListener('animationend', () => pass.classList.remove('pop'));
  });

  /* animated pixel cat cursor over anything clickable (mouse only; CSS keeps a static cat as fallback) */
  if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const cat = document.createElement('div'); cat.className = 'catcur'; cat.setAttribute('aria-hidden', 'true'); cat.innerHTML = '<i></i>';
    document.body.appendChild(cat); root.classList.add('catcur-on');
    const CLICK = 'button, a, label, [role=button], .passwrap, .stage';
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      cat.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
      cat.classList.toggle('show', !!e.target.closest?.(CLICK));
    }, { passive: true });
    document.addEventListener('pointerout', e => { if (!e.relatedTarget) cat.classList.remove('show'); });
    addEventListener('pointerdown', () => cat.classList.add('press'));
    addEventListener('pointerup', () => cat.classList.remove('press'));
  }

  /* site config: venue name + ticket price, set from admin mode */
  const rupiah = n => n === 0 ? 'Gratis' : n % 1000 === 0 ? `Rp${n / 1000}K` : 'Rp' + n.toLocaleString('id-ID');
  const qrisSrc = id => id ? `/api/og/${id}.jpg` : 'assets/qris.jpeg', QRIS_ALT = $('#pay-qr').alt; // '' = the default picture
  const setQris = id => { const i = $('#pay-qr'); i.src = qrisSrc(id); i.alt = id ? 'QRIS pembayaran IKOBASIK' : QRIS_ALT; };
  const applyConfig = c => {
    $('#venue').textContent = c.venue || 'Segera diumumkan';
    if (c.start) { // date + time: shown on the card, countdown, pass, calendar link and the PNG
      EVENT.start = new Date(c.start + ':00+07:00'); when = makeWhen(c.start);
      $('.js-d-full').textContent = when.full; $('.js-d-mid').textContent = when.mid;
      $$('.js-d-short').forEach(e => { e.textContent = when.short; });
      tick(); const me = store.get('ikb-rsvp'); if (me) fillPass(me);
    }
    if (c.deadline !== undefined) { // only shown; the form stays open after it
      const day = o => new Date(c.deadline + 'T00:00:00Z').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', timeZone: 'UTC', ...o });
      $('#dl-foot').hidden = !c.deadline; if (c.deadline) $('#dl-foot').textContent = 'Batas RSVP ' + day({ year: 'numeric' });
      $('#dl-form').textContent = c.deadline ? 'sebelum ' + day() : 'dulu';
    }
    setCalLink(c.venue || '', c.dresscode); // after the new start is applied
    $('.js-dress').textContent = c.dresscode || 'Segera diumumkan';
    const outfit = c.outfit || [], chips = $('#outfit');
    chips.innerHTML = outfit.map(o => `<span class="chip">${esc(o)}</span>`).join(''); chips.hidden = !outfit.length;
    htm = c.htm; $('#pay').hidden = !htm; needProof(!!c.needProof); $('#pay-sum').textContent = 'Rp' + htm.toLocaleString('id-ID'); if (page === 'pass') payCheck();
    if (c.qris !== undefined) setQris(c.qris); // saving the event info does not send it
    const price = $('.js-htm'); price.textContent = rupiah(c.htm);
    scheduleFit();
    price.parentElement.setAttribute('aria-label', c.htm === 0 ? 'Tiket masuk gratis' : `Harga tiket masuk ${c.htm.toLocaleString('id-ID')} rupiah`);
  };
  fetch('/api/config').then(r => r.ok ? r.json() : Promise.reject()).then(applyConfig).catch(() => {});

  /* The key is only kept for this browser tab (sessionStorage). */
  const KEYSTORE = 'ikb-admin-key';
  const getKey = () => { try { return sessionStorage.getItem(KEYSTORE) || ''; } catch { return ''; } };
  const setKey = k => { try { k ? sessionStorage.setItem(KEYSTORE, k) : sessionStorage.removeItem(KEYSTORE); } catch {} };
  const api = async (path, method = 'GET', body) => {
    const r = await fetch(path, { method, headers: { authorization: 'Bearer ' + getKey(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Gagal'), { status: r.status });
    return data;
  };
  /* admin time fields: type 16.00 (or 16:00, 1600, 16, 4 pm); on leaving the field it reads 04.00 PM, on entering it 16.00 again */
  const parseTime = s => { // "HH:mm", or '' when it is not a time
    const m = /^(\d{1,2})(?:[.:,\s]?(\d{2}))?\s*([ap]m)?$/i.exec(s.trim()); if (!m) return '';
    let h = +m[1]; const min = +(m[2] || 0), ap = (m[3] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12; else if (ap === 'am' && h === 12) h = 0;
    return h < 24 && min < 60 ? `${p2(h)}:${p2(min)}` : '';
  };
  const time12 = t => { if (!t) return ''; const [h, m] = t.split(':'); return `${p2(h % 12 || 12)}.${m} ${h < 12 ? 'AM' : 'PM'}`; };
  document.addEventListener('focusin', e => { const i = e.target; if (!i.matches?.('.js-time')) return; const t = parseTime(i.value); if (t) { i.value = t.replace(':', '.'); i.select(); } });
  document.addEventListener('focusout', e => { const i = e.target; if (!i.matches?.('.js-time')) return; const t = parseTime(i.value); if (t) i.value = time12(t); });
  let guests = [], entered = {}; // every RSVP, and { rsvp id: check-in time }
  const clock = at => new Date(at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
  const adLogin = $('#mg-login'), adMain = $('#mg-main'), adOut = $('#mg-out');
  const adState = on => { adLogin.hidden = on; adMain.hidden = !on; adOut.hidden = !on; };
  const adRender = ({ role, entries, config, checkins, preview, previewDesc, rundown, qris }) => {
    guests = entries; entered = checkins;
    const door = role === 'door';
    $('#ci-back').dataset.go = door ? 'invite' : 'admin'; $('#ci-back').setAttribute('aria-label', door ? 'Kembali ke undangan' : 'Kembali ke admin');
    $('#ci-ql').textContent = door ? 'Cari nama atau no. pass' : 'Cari nama, no. pass, atau no. HP';
    $('#pv-d').placeholder = previewDesc; pvFill(preview); qsFill(qris); if (!rdDirty) rdFill(rundown);
    $('#mg-venue').value = config.venue; $('#mg-htm').value = config.htm; $('#mg-need').checked = !!config.needProof; $('#mg-booth').value = config.boothPrice ?? 0; $('#mg-cd').value = config.countdown ?? 5; $('#mg-galeri').checked = !!config.galleryOpen;
    $('#mg-date').value = config.start.slice(0, 10); $('#mg-time').value = time12(config.start.slice(11, 16));
    $('#mg-dl').value = config.deadline; $('#mg-dress').value = config.dresscode; $('#mg-outfit').value = (config.outfit || []).join(', ');
    adHtm = config.htm; adList();
    if (!door) { rmLoad(); vcLoad(); dvLoad(); }
  };
  /* photobooth remote (src/booth.js): paid sessions from people's own phones. Approving puts the pictures in the shared gallery. */
  let tickets = [];
  const rmLoad = async () => { try { tickets = (await api('/api/booth/remote')).tickets; rmList(); } catch (x) { if (x.status !== 401) $('#rm-list').innerHTML = `<li class="mg-empty">${esc(x.message || 'Gagal memuat')}</li>`; } };
  const RM_STATE = { 0: 'Menunggu dicek', 1: 'Disetujui', '-1': 'Ditolak' };
  const rmList = () => {
    const waiting = tickets.filter(t => t.ok === 0).length;
    $('#rm-count').textContent = waiting ? `${waiting} menunggu` : `${tickets.length} sesi`;
    $('#rm-list').innerHTML = tickets.length ? tickets.map(t => {
      const s = t.session, what = t.ok < 0 ? 'foto dihapus' : !s ? 'sesi belum dipakai' : s.phase !== 'over' ? 'sedang foto' : s.files.length ? `${s.files.length} file` : 'belum ada foto';
      return `<li class="arow"><span class="gr-av">${esc(t.no)}</span><span class="arow-i"><div class="arow-n">${esc(t.name)}</div><div class="arow-m">No. ${esc(t.no)}${t.phone ? ' · ' + esc(t.phone) : ''} · ${new Date(t.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })} · ${what}${t.review && t.ok === 0 ? ' · bukti perlu dicek' : ''}</div>${t.ok !== 1 ? `<span class="arow-s">${RM_STATE[t.ok]}</span>` : ''}<div>${t.paykita ? `<span class="arow-m">Lunas lewat PayKita · ${esc(t.paykita)}</span>` : t.voucher ? `<span class="arow-m">Voucher · ${esc(t.voucher)}</span>` : `<button type="button" class="arow-p" data-key="${esc(t.key)}" aria-label="Lihat bukti bayar ${esc(t.name)}">${t.ok === 0 ? 'Cek bukti bayar' : 'Lihat bukti bayar'}</button>`}</div></span>${s?.files.length ? `<a class="arow-g" href="/galeri#${esc(s.id)}" target="_blank" rel="noopener" style="color:inherit" aria-label="Lihat foto ${esc(t.name)}" title="Lihat foto"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 2.5-2.5L20 18"/></svg></a>` : ''}<button type="button" class="arow-x" data-del="${esc(t.key)}" data-name="${esc(t.name)} · ${esc(t.no)}" aria-label="Hapus tiket ${esc(t.name)}" title="Hapus tiket"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/></svg></button></li>`;
    }).join('') : '<li class="mg-empty">Belum ada yang beli sesi.</li>';
  };
  $('#rm-link').textContent = location.host + '/remote';
  // paired booth devices: a 6 digit code makes a device a booth operator (src/booth.js)
  let dvTimer = 0;
  const dvShow = list => {
    $('#dv-count').textContent = `${list.length} perangkat`;
    $('#dv-list').innerHTML = list.length ? list.map(d => `<li class="arow"><span class="arow-i"><div class="arow-n">${esc(d.name || 'Kunci admin')}</div><div class="arow-m">Dipasangkan ${new Date(d.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}${d.seen ? ' · terakhir aktif ' + new Date(d.seen).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : ''}</div></span><button type="button" class="pill" data-id="${d.id}" aria-label="Lepas ${esc(d.name || 'perangkat')}">Lepas</button></li>`).join('') : '<li class="mg-empty">Belum ada perangkat.</li>';
  };
  const dvLoad = async () => { try { dvShow((await api('/api/booth/devices')).devices); } catch {} };
  $('#dv-add').addEventListener('click', async () => {
    try {
      const d = await api('/api/booth/devices', 'POST', { name: $('#dv-name').value.trim() }); dvShow(d.devices); $('#dv-name').value = '';
      clearInterval(dvTimer); const c = $('#dv-code'), t = $('#dv-code-t'); c.textContent = d.pair.code.replace(/(\d{3})(\d{3})/, '$1 $2'); $('#dv-box').hidden = false;
      const tick = () => { const left = Math.round((d.pair.expires - Date.now()) / 1000); if (left <= 0) { clearInterval(dvTimer); $('#dv-box').hidden = true; dvLoad(); } else t.textContent = `Masukkan kode ini di perangkat. Berlaku ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}, sekali pakai.`; };
      tick(); let n = 0; dvTimer = setInterval(() => { tick(); if (++n % 5 === 0) dvLoad(); }, 1000);
    } catch (x) { toast(x.message); }
  });
  $('#dv-list').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !confirm('Lepas perangkat ini? Perangkatnya perlu dipasangkan lagi.')) return;
    try { dvShow((await api('/api/booth/devices', 'DELETE', { id: +b.dataset.id })).devices); } catch (x) { toast(x.message); }
  });
  $('#dv-link').textContent = location.host + '/photobooth.html';
  // voucher codes: a free session each time one is used
  const vcShow = list => { $('#vc-list').innerHTML = list.length ? list.map(c => `<li class="arow"><span class="arow-i"><div class="arow-n">${esc(c)}</div></span><button type="button" class="pill" data-code="${esc(c)}" aria-label="Hapus kode ${esc(c)}">Hapus</button></li>`).join('') : '<li class="mg-empty">Belum ada kode voucher.</li>'; };
  const vcLoad = async () => { try { const d = await api('/api/booth/vouchers'); vcShow(d.vouchers); $('#vc-on').checked = d.on; } catch {} };
  $('#vc-on').addEventListener('change', async e => {
    try { await api('/api/booth/vouchers', 'PUT', { on: e.target.checked }); toast(e.target.checked ? 'Kolom voucher tampil' : 'Kolom voucher disembunyikan'); }
    catch (x) { e.target.checked = !e.target.checked; toast(x.message); }
  });
  $('#vc-add').addEventListener('click', async () => {
    const code = $('#vc-code').value.trim(); if (!code) return; $('#vc-err').textContent = '';
    try { vcShow((await api('/api/booth/vouchers', 'POST', { code })).vouchers); $('#vc-code').value = ''; } catch (x) { $('#vc-err').textContent = x.message; }
  });
  $('#vc-code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#vc-add').click(); } });
  $('#vc-list').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !confirm(`Hapus kode ${b.dataset.code}?`)) return;
    try { vcShow((await api('/api/booth/vouchers', 'DELETE', { code: b.dataset.code })).vouchers); } catch (x) { toast(x.message); }
  });
  let adHtm = 0;
  const adList = () => {
    $('#mg-count').textContent = `${guests.length} RSVP`;
    pbAllLabel(guests.filter(g => g.proof).length);
    $('#mg-list').innerHTML = guests.length ? guests.map(g =>
      `<li class="arow"><span class="gr-av">${esc(initials(g.name))}</span><span class="arow-i"><div class="arow-n">${esc(g.name)}</div><div class="arow-m">No. ${esc(passNo(g))} · ${esc(guestNote(g))}${g.phone ? ' · ' + esc(g.phone) : ''}${entered[g.id] ? ' · masuk ' + clock(entered[g.id]) : ''}${g.proof && g.review ? ' · bukti perlu dicek' : ''}</div>${!g.proof && adHtm ? `<span class="arow-s">${g.granted ? 'Day pass dikasih' : 'Belum bayar'}</span>` : ''}${g.proof ? `<button type="button" class="arow-p" data-id="${esc(g.id)}" data-proof="${esc(g.proof)}" data-name="${esc(g.name)}" aria-label="Lihat bukti bayar ${esc(g.name)}">Lihat bukti bayar</button>` : ''}</span>${!g.proof && (g.locked || g.granted) ? `<button type="button" class="arow-g" data-id="${esc(g.id)}" data-name="${esc(g.name)}" aria-pressed="${!!g.granted}" aria-label="${g.granted ? 'Cabut day pass' : 'Kasih day pass'} ${esc(g.name)}" title="${g.granted ? 'Cabut day pass' : 'Kasih day pass'}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M13 6v2M13 11v2M13 16v2"/></svg></button>` : ''}<button class="arow-x" data-id="${esc(g.id)}" data-name="${esc(g.name)}" aria-label="Hapus RSVP ${esc(g.name)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/></svg></button></li>`).join('')
      : '<li class="mg-empty">Belum ada RSVP.</li>';
  };
  const adLoad = async () => {
    try {
      const data = await api('/api/admin/rsvp'); adRender(data);
      if (data.role === 'door') show('checkin'); else adState(true); // the door key has no admin page
      return true;
    }
    catch (e) { adState(false); setKey(''); $('#mg-err').textContent = e.status === 401 ? 'Kunci salah' : e.status === 503 ? 'ADMIN_KEY belum dipasang di server' : 'Gagal terhubung, coba lagi'; return false; }
  };
  function adminInit() { if (getKey()) { adLoad(); } else adState(false); }
  adLogin.addEventListener('submit', async e => {
    e.preventDefault();
    const k = $('#mg-key').value.trim(); if (!k) { $('#mg-err').textContent = 'Isi kuncinya dulu'; return; }
    setKey(k); $('#mg-err').textContent = '';
    if (await adLoad()) { $('#mg-key').value = ''; if (wantScan) show('checkin'); }
  });
  adOut.addEventListener('click', () => { setKey(''); rdDirty = false; adState(false); $('#mg-err').textContent = ''; });
  $('#mg-config').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#mg-save'); btn.disabled = true;
    try {
      const htm = $('#mg-htm').value.trim(), date = $('#mg-date').value, time = parseTime($('#mg-time').value);
      if (!date || !time) { toast(date && $('#mg-time').value.trim() ? 'Jam belum benar, contoh: 16.00' : 'Isi tanggal dan jam dulu'); btn.disabled = false; return; }
      const cfg = await api('/api/admin/config', 'PUT', { venue: $('#mg-venue').value, htm: htm === '' ? 0 : Number(htm),
        start: `${date}T${time}`, deadline: $('#mg-dl').value, dresscode: $('#mg-dress').value, outfit: $('#mg-outfit').value, needProof: $('#mg-need').checked, boothPrice: Number($('#mg-booth').value.trim() || 0), countdown: Number($('#mg-cd').value.trim() || 5), galleryOpen: $('#mg-galeri').checked });
      applyConfig(cfg); $('#pv-d').placeholder = cfg.previewDesc; pvShow(); toast('Tersimpan');
    } catch (x) { if (x.status === 401) { adState(false); setKey(''); } toast(x.message); }
    btn.disabled = false;
  });
  /* rundown editor: one block per item. Unsaved rows survive a refresh of the guest list (rdDirty). */
  let rdDirty = false;
  const rdRows = $('#rd-rows');
  const rdRow = (i = { time: '', title: '', note: '' }) => {
    const li = document.createElement('li'); li.className = 'rd-row';
    li.innerHTML = `<div class="rd-top"><button type="button" class="rd-grip" aria-label="Geser urutan (panah atas atau bawah di keyboard)"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button><div class="field"><input class="js-time" data-k="time" inputmode="decimal" autocomplete="off" maxlength="8" placeholder="Jam, contoh 16.00" aria-label="Jam (WIB)" value="${time12(i.time)}"></div><button type="button" class="arow-x" aria-label="Hapus acara ini"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/></svg></button></div>
      <div class="field"><input data-k="title" maxlength="80" aria-label="Nama acara" placeholder="Nama acara" value="${esc(i.title)}"></div>
      <div class="field"><input data-k="note" maxlength="500" aria-label="Keterangan (opsional)" placeholder="Keterangan (opsional)" value="${esc(i.note)}"></div>
      <div><button type="button" class="arow-p" data-move="-1">Naikkan</button><button type="button" class="arow-p" data-move="1">Turunkan</button></div>`;
    rdRows.append(li); return li;
  };
  function rdFill(items) { rdRows.innerHTML = ''; items.forEach(i => rdRow(i)); rdDirty = false; $('#rd-err').textContent = ''; }
  $('#rd-add').addEventListener('click', () => { rdDirty = true; $('input', rdRow()).focus(); });
  rdRows.addEventListener('input', () => { rdDirty = true; });
  const rdMove = (li, up) => { // returns whether there was somewhere to go
    const to = up ? li.previousElementSibling : li.nextElementSibling; if (!to) return false;
    if (up) li.after(to); else li.before(to);
    rdDirty = true; li.scrollIntoView({ block: 'nearest' }); return true;
  };
  rdRows.addEventListener('click', e => { const m = e.target.closest('[data-move]'); if (m) rdMove(m.closest('li'), m.dataset.move < 0); }); // the same without dragging
  rdRows.addEventListener('click', e => {
    const b = e.target.closest('.arow-x');
    if (b && confirm('Hapus acara ini dari rundown? Perubahan baru berlaku setelah kamu menekan “Simpan rundown”.')) {
      b.closest('li').remove(); rdDirty = true;
    }
  }); // nothing is final until it is saved
  /* drag an item by its grip. The dragged block stays put in the DOM (moving it would drop the pointer) and its neighbours hop over it. */
  let drag = null;
  const rdPlace = () => {
    const { li } = drag, want = drag.y - drag.grab; li.style.transform = '';
    for (;;) {
      const prev = li.previousElementSibling, next = li.nextElementSibling, mid = e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; };
      if (prev && want < mid(prev)) li.after(prev);
      else if (next && want + li.offsetHeight > mid(next)) li.before(next);
      else break;
      rdDirty = true;
    }
    li.style.transform = `translateY(${want - li.getBoundingClientRect().top}px)`;
  };
  const rdScroll = () => { // near the top or bottom edge the page scrolls along
    if (!drag) return;
    const box = rdRows.closest('.scroll'), b = box.getBoundingClientRect(), { li, y } = drag;
    const up = b.top + 90 - y, down = y - (b.bottom - 90);
    if (up > 0 && li.previousElementSibling) box.scrollTop -= Math.min(14, up / 5); else if (down > 0 && li.nextElementSibling) box.scrollTop += Math.min(14, down / 5);
    rdPlace(); requestAnimationFrame(rdScroll);
  };
  const rdDrop = () => { if (!drag) return; drag.li.style.transform = ''; drag.li.classList.remove('drag'); drag = null; };
  rdRows.addEventListener('pointerdown', e => {
    const g = e.target.closest('.rd-grip'); if (!g || drag || e.button) return;
    const li = g.closest('li'); g.setPointerCapture(e.pointerId); li.classList.add('drag');
    drag = { li, id: e.pointerId, y: e.clientY, grab: e.clientY - li.getBoundingClientRect().top }; requestAnimationFrame(rdScroll);
  });
  rdRows.addEventListener('pointermove', e => { if (drag?.id === e.pointerId) drag.y = e.clientY; });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => rdRows.addEventListener(t, e => { if (drag?.id !== e.pointerId) return; if (t === 'pointerup') { drag.y = e.clientY; rdPlace(); } rdDrop(); }));
  rdRows.addEventListener('keydown', e => {
    const g = e.target.closest('.rd-grip'), up = e.key === 'ArrowUp'; if (!g || drag || (!up && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    rdMove(g.closest('li'), up);
  });
  $('#rd-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#rd-save'), err = $('#rd-err'), items = []; err.textContent = '';
    for (const li of $$('li', rdRows)) {
      const i = Object.fromEntries($$('input', li).map(x => [x.dataset.k, x.value.trim()]));
      if (!i.time && !i.title && !i.note) continue; // an empty block is simply dropped
      const typed = i.time; i.time = parseTime(typed);
      const miss = !i.time ? 'time' : !i.title ? 'title' : '';
      if (miss) { err.textContent = miss === 'time' ? (typed ? 'Jam belum benar, contoh: 16.00' : 'Isi jam acaranya dulu') : 'Isi nama acaranya dulu'; $(`[data-k=${miss}]`, li).focus(); return; }
      items.push(i);
    }
    btn.disabled = true;
    try { rdFill((await api('/api/admin/rundown', 'PUT', { items })).items); toast('Rundown tersimpan'); }
    catch (x) { if (x.status === 401) { adState(false); setKey(''); } err.textContent = x.message; toast(x.message); }
    btn.disabled = false;
  });
  /* QRIS picture: shown in the payment panel. Never cropped. */
  let qsSaved = '', qsNew; // same meaning as pvSaved and pvNew below
  const qsShow = () => {
    $('#qs-img').src = qsNew ? 'data:image/jpeg;base64,' + qsNew : qrisSrc(qsNew === null ? '' : qsSaved);
    $('#qs-reset').hidden = !(qsNew === undefined ? qsSaved : qsNew); $('#qs-save').disabled = qsNew === undefined;
  };
  function qsFill(id) { qsSaved = id; qsNew = undefined; qsShow(); }
  $('#qs-pick').addEventListener('click', () => $('#qs-file').click());
  $('#qs-file').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try { qsNew = await qrisJpeg(file); qsShow(); } catch { toast('Gambar tidak bisa dibuka, pakai JPG atau PNG'); }
  });
  $('#qs-reset').addEventListener('click', () => { qsNew = qsSaved ? null : undefined; qsShow(); });
  $('#qs-form').addEventListener('submit', async e => {
    e.preventDefault(); if (qsNew === undefined) return;
    $('#qs-save').disabled = true;
    try { const { qris } = await api('/api/admin/qris', 'PUT', { image: qsNew }); qsFill(qris); setQris(qris); toast('QRIS tersimpan'); }
    catch (x) { if (x.status === 401) { adState(false); setKey(''); } toast(x.message); $('#qs-save').disabled = false; }
  });
  /* link preview (og:title, og:description, og:image): the server puts these in the page for WhatsApp and friends */
  let pvSaved = '', pvNew; // id of the saved picture; pvNew: undefined = keep it, null = back to the default, string = new JPEG (base64)
  const pvShow = () => {
    const own = pvNew === undefined ? pvSaved : pvNew;
    $('#pv-img').src = !own ? 'og.jpg?v=4' : pvNew ? 'data:image/jpeg;base64,' + pvNew : `/api/og/${own}.jpg`;
    $('#pv-reset').hidden = !own;
    for (const k of ['t', 'd']) { const i = $('#pv-' + k); $(k === 't' ? '#pv-title' : '#pv-desc').textContent = i.value.trim() || i.placeholder; }
    $('#pv-host').textContent = location.host;
  };
  function pvFill(p) { pvSaved = p.image; pvNew = undefined; $('#pv-t').value = p.title; $('#pv-d').value = p.desc; pvShow(); }
  // any photo becomes a 1200×630 JPEG, kept under about 300 KB because WhatsApp skips heavy pictures
  const pvJpeg = async file => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const W = 1200, H = 630, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const c = cv.getContext('2d'), k = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.imageSmoothingQuality = 'high'; c.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      let b64;
      for (const q of [.9, .8, .7, .55, .4]) { b64 = cv.toDataURL('image/jpeg', q).split(',')[1]; if (b64.length * .75 < 300_000) break; }
      return b64;
    } finally { URL.revokeObjectURL(url); }
  };
  $('#pv-pick').addEventListener('click', () => $('#pv-file').click());
  $('#pv-file').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try { pvNew = await pvJpeg(file); pvShow(); } catch { toast('Gambar tidak bisa dibuka, pakai JPG atau PNG'); }
  });
  $('#pv-reset').addEventListener('click', () => { pvNew = null; pvShow(); });
  ['#pv-t', '#pv-d'].forEach(s => $(s).addEventListener('input', pvShow));
  $('#pv-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#pv-save'); btn.disabled = true;
    try { pvFill(await api('/api/admin/preview', 'PUT', { title: $('#pv-t').value, desc: $('#pv-d').value, image: pvNew })); toast('Preview link tersimpan'); }
    catch (x) { if (x.status === 401) { adState(false); setKey(''); } toast(x.message); }
    btn.disabled = false;
  });
  /* proof of payment: fetched with the admin key, so it cannot be a plain <img src> */
  const pb = $('#pb'), pbImg = $('#pb-img'); let pbUrl = '', pbGuest = null, pbTicket = null;
  const proofName = (no, name) => `${passNo({ no })}_` + (name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'tamu') + '_bukti-bayar_ikobasik.jpg';
  const proofFile = async ({ proof: id, no, name }) => {
    const r = await fetch('/api/admin/proof?id=' + encodeURIComponent(id), { headers: { authorization: 'Bearer ' + getKey() } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Gagal memuat bukti bayar');
    return new File([await r.blob()], proofName(no, name), { type: 'image/jpeg' });
  };
  /* all of them in one ZIP, because phones block a page that starts many downloads. JPEGs do not shrink further, so they are only stored. */
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n; });
  const zip = async files => {
    const parts = [], dir = [], d = new Date(); let at = 0, dirLen = 0;
    const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
    const rec = fields => { const v = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0))); let o = 0; for (const [size, x] of fields) { size === 2 ? v.setUint16(o, x, true) : v.setUint32(o, x, true); o += size; } return v.buffer; };
    for (const f of files) {
      const data = new Uint8Array(await f.arrayBuffer()), name = new TextEncoder().encode(f.name);
      let crc = -1; for (const b of data) crc = CRC[(crc ^ b) & 255] ^ crc >>> 8; crc = ~crc >>> 0;
      const common = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc], [4, data.length], [4, data.length], [2, name.length], [2, 0]]; // 0x800: names are UTF-8
      parts.push(rec([[4, 0x04034b50], ...common]), name, data);
      dir.push(rec([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name);
      at += 30 + name.length + data.length; dirLen += 46 + name.length;
    }
    return new Blob([...parts, ...dir, rec([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, dirLen], [4, at], [2, 0]])], { type: 'application/zip' });
  };
  $('#pb-all').addEventListener('click', async e => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Menyiapkan…';
    let n = 0;
    try {
      const list = (await api('/api/admin/rsvp')).entries.filter(g => g.proof), files = [], failed = []; n = list.length; // asked again, so the newest RSVPs are in it
      let next = 0, done = 0;
      const work = async () => { while (next < n) { const x = next++; try { files[x] = await proofFile(list[x]); } catch { failed.push(list[x].name); } btn.textContent = `Menyiapkan ${++done}/${n}…`; } };
      await Promise.all([work(), work(), work(), work()]);
      const ready = files.filter(Boolean);
      if (!ready.length) toast(n ? 'Gagal mengambil bukti bayar, coba lagi' : 'Belum ada bukti bayar');
      else {
        saveFile(new File([await zip(ready)], 'bukti-bayar_ikobasik.zip', { type: 'application/zip' }));
        if (failed.length) alert(`${failed.length} bukti gagal diambil dan tidak ada di ZIP: ${failed.join(', ')}`); else toast(`${ready.length} bukti bayar tersimpan`);
      }
    } catch (x) { n = guests.filter(g => g.proof).length; if (x.status === 401) { adState(false); setKey(''); } toast(x.message || 'Gagal, coba lagi'); }
    btn.disabled = false; pbAllLabel(n);
  });
  function pbAllLabel(n) { const b = $('#pb-all'); b.hidden = !n; if (!b.disabled) b.textContent = `Download semua bukti (${n})`; }
  const pbClear = () => { pbGuest = pbTicket = null; $('#pb-no').hidden = $('#pb-ok').hidden = $('#pb-bad').hidden = true; pbImg.hidden = true; pbImg.removeAttribute('src'); if (pbUrl) URL.revokeObjectURL(pbUrl); pbUrl = ''; };
  pb.addEventListener('close', pbClear);
  pb.addEventListener('click', e => { if (e.target === pb) pb.close(); }); // tap outside
  $('#pb-no').addEventListener('click', async e => { // the picture is not a payment
    const g = pbGuest, btn = e.currentTarget; if (!g || !confirm(`Tandai ${g.name} belum bayar? Bukti yang di-upload dihapus dan tamu harus upload lagi.`)) return;
    btn.disabled = true;
    try {
      const { locked } = await api('/api/admin/proof', 'DELETE', { id: g.id, proof: g.proof });
      guests = guests.map(x => x.id === g.id ? { ...x, proof: undefined, review: undefined, locked } : x); pb.close(); adList(); toast('Ditandai belum bayar'); // not fetched again: KV may still give the old list
      $('#mg-list').focus({ preventScroll: true });
    } catch (x) { $('#pb-note').textContent = x.message; if (x.status === 401) { pb.close(); adState(false); setKey(''); } }
    btn.disabled = false;
  });
  $('#mg-list').addEventListener('click', async e => {
    const b = e.target.closest('.arow-p'); if (!b) return;
    pbClear(); $('#pb-name').textContent = b.dataset.name; $('#pb-note').textContent = 'Memuat bukti bayar…'; pb.showModal();
    try {
      const file = await proofFile(b.dataset); if (!pb.open || $('#pb-name').textContent !== b.dataset.name) return;
      pbGuest = { ...b.dataset }; $('#pb-no').hidden = false; pbUrl = URL.createObjectURL(file); pbImg.src = pbUrl; pbImg.hidden = false; $('#pb-note').textContent = 'Bukti bayar';
    } catch (x) { $('#pb-note').textContent = x.message || 'Gagal memuat bukti bayar'; }
  });
  $('#rm-list').addEventListener('click', async e => { // delete a ticket for good (test sessions): its photos, its session and the ticket itself
    const d = e.target.closest('button[data-del]'); if (!d) return;
    if (!confirm(`Hapus tiket ${d.dataset.name} beserta fotonya? Ini tidak bisa dibatalkan.`)) return;
    d.disabled = true;
    try { tickets = (await api('/api/booth/remote', 'DELETE', { key: d.dataset.del })).tickets; rmList(); toast('Tiket dihapus'); }
    catch (x) { d.disabled = false; toast(x.message || 'Gagal, coba lagi'); }
  });
  $('#rm-list').addEventListener('click', async e => {
    const b = e.target.closest('button.arow-p:not([data-del])'), t = b && tickets.find(x => x.key === b.dataset.key); if (!t) return;
    pbClear(); $('#pb-name').textContent = `${t.name} · ${t.no}`; $('#pb-note').textContent = 'Memuat bukti bayar…'; pb.showModal();
    try {
      const file = await proofFile(t); if (!pb.open || $('#pb-name').textContent !== `${t.name} · ${t.no}`) return;
      pbTicket = t; $('#pb-ok').hidden = t.ok === 1; $('#pb-bad').hidden = t.ok === -1; pbUrl = URL.createObjectURL(file); pbImg.src = pbUrl; pbImg.hidden = false;
      $('#pb-note').textContent = `Photobooth remote · ${RM_STATE[t.ok]}. Cocokkan nominal dan jamnya dengan mutasi QRIS photobooth.`;
    } catch (x) { $('#pb-note').textContent = x.message || 'Gagal memuat bukti bayar'; }
  });
  const rmJudge = async (ok, btn) => {
    const t = pbTicket; if (!t || (!ok && !confirm(`Tolak ${t.name}? Fotonya dihapus permanen dan tiketnya tidak bisa dipakai lagi.`))) return;
    btn.disabled = true;
    try { tickets = (await api('/api/booth/remote', 'PUT', { key: t.key, ok })).tickets; rmList(); pb.close(); toast(ok ? 'Disetujui, fotonya masuk galeri' : 'Ditolak, fotonya dihapus'); $('#rm-list').focus({ preventScroll: true }); }
    catch (x) { $('#pb-note').textContent = x.message; if (x.status === 401) { pb.close(); adState(false); setKey(''); } }
    btn.disabled = false;
  };
  $('#pb-ok').addEventListener('click', e => rmJudge(true, e.currentTarget));
  $('#pb-bad').addEventListener('click', e => rmJudge(false, e.currentTarget));
  $('#mg-list').addEventListener('click', async e => { // give or take back a day pass without proof of payment
    const b = e.target.closest('.arow-g'); if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    if (!on && !confirm(`Cabut day pass ${b.dataset.name}? Day pass-nya terkunci lagi sampai bukti bayar di-upload.`)) return;
    b.disabled = true;
    try {
      const { granted, locked } = await api('/api/admin/grant', 'PUT', { id: b.dataset.id, on });
      guests = guests.map(x => x.id === b.dataset.id ? { ...x, granted, locked } : x); adList(); toast(granted ? 'Day pass dikasih' : 'Day pass dicabut'); // not fetched again: KV may still give the old list
    } catch (x) { b.disabled = false; toast(x.message || 'Gagal, coba lagi'); }
  });
  $('#mg-list').addEventListener('click', async e => {
    const b = e.target.closest('.arow-x'); if (!b) return;
    if (!confirm(`Hapus RSVP ${b.dataset.name}? Ini tidak bisa dibatalkan.`)) return;
    b.disabled = true;
    try { await api('/api/admin/rsvp', 'DELETE', { id: b.dataset.id }); adRender(await api('/api/admin/rsvp')); loadStats(); toast('RSVP dihapus'); }
    catch (x) { b.disabled = false; toast(x.message); }
  });

  /* check-in: scan the QR on a day pass, or pick the guest from the list. The server decides; nothing is accepted offline. */
  const ciVideo = $('#ci-video');
  let cam = null, camRun = 0, ciBusy = false, lastCode = '', lastSeen = 0, undoId = '', wake = null;
  const ciResult = (kind, status, name, note = '', undo = '') => {
    $('#ci-res').dataset.kind = kind; $('#ci-status').textContent = status; $('#ci-name').textContent = name; $('#ci-note').textContent = note;
    undoId = undo; $('#ci-undo').hidden = !undo;
  };
  const ciRender = () => {
    const inside = guests.filter(g => entered[g.id]); // one RSVP = one guest; partners and kids are not counted
    $('#ci-count').textContent = `${inside.length} / ${guests.length} pass`;
    $('#ci-people').textContent = `${inside.length} dari ${guests.length} tamu sudah masuk`;
    const q = $('#ci-q').value.trim().toLowerCase(), qd = q.replace(/[\s-]/g, '');
    const hit = g => !q || g.name.toLowerCase().includes(q) || (/^\+?\d+$/.test(qd) && (passNo(g).includes(qd) || String(g.phone || '').replace(/[\s-]/g, '').includes(qd)));
    const rows = guests.filter(hit);
    $('#ci-list').innerHTML = rows.map(g => {
      const at = entered[g.id];
      return `<li class="arow"><span class="arow-i"><div class="arow-n">${esc(g.name)}</div><div class="arow-m">No. ${esc(passNo(g))} · ${esc(guestNote(g))}${g.locked ? ' · belum bayar' : ''}</div></span><button type="button" class="pill${at ? ' done' : ''}" data-id="${esc(g.id)}" aria-label="${at ? `Masuk ${clock(at)}, batalkan check-in` : 'Check-in'} ${esc(g.name)}">${at ? 'Masuk ' + clock(at) : 'Check-in'}</button></li>`;
    }).join('') || `<li class="mg-empty">${q ? 'Tidak ada tamu yang cocok.' : 'Belum ada RSVP.'}</li>`;
  };
  const ciExpired = x => { if (x.status !== 401) return false; setKey(''); show('checkin'); $('#mg-err').textContent = 'Kunci salah'; return true; };
  const checkIn = async body => {
    if (ciBusy) return;
    ciBusy = true;
    try {
      const { status, at, guest, checkins } = await api('/api/admin/checkin', 'POST', body);
      entered = checkins;
      const i = guests.findIndex(g => g.id === guest.id); // someone may have RSVP'd after the list was loaded
      if (i < 0) guests.push(guest); else guests[i] = guest;
      const note = `No. ${passNo(guest)} · ${people(guest)} orang (${guestNote(guest)})`;
      if (status === 'ok') ciResult('ok', 'Silakan masuk', guest.name, note, guest.id);
      else ciResult('already', `Sudah check-in pukul ${clock(at)}`, guest.name, note);
      navigator.vibrate?.(status === 'ok' ? 120 : [80, 60, 80]);
      ciRender();
    } catch (x) {
      if (ciExpired(x)) return;
      navigator.vibrate?.([80, 60, 80]);
      if (x.status === 402) ciResult('bad', 'Belum bayar', x.message, 'Minta tamu upload bukti bayar dari HP-nya, lalu coba lagi.');
      else if (x.status === 400 || x.status === 404) ciResult('bad', 'Ditolak', x.message, x.status === 404 ? 'Cari namanya di daftar tamu di bawah.' : '');
      else { ciResult('bad', 'Belum tercatat', 'Koneksi gagal', body.code ? 'Tahan QR di depan kamera, nanti dicoba lagi.' : 'Coba tekan Check-in lagi.'); setTimeout(() => { lastCode = ''; }, 2000); }
    } finally { ciBusy = false; }
  };
  const undoCheckIn = async id => {
    const g = guests.find(x => x.id === id);
    if (!g) return;
    const sure = confirm(`Batalkan check-in ${g.name}?`);
    ciVideo.play().catch(() => {}); // the camera picture stops behind a native dialog on a phone
    if (!sure) return;
    try { entered = (await api('/api/admin/checkin', 'DELETE', { id })).checkins; ciResult('idle', 'Check-in dibatalkan', g.name); ciRender(); }
    catch (x) { if (!ciExpired(x)) toast('Gagal membatalkan, coba lagi'); }
  };
  // a pass held in front of the camera counts once: the same code is ignored until it has been out of view for 3 seconds
  const onCode = text => {
    const now = Date.now(), same = text === lastCode && now - lastSeen < 3000;
    if (same) { lastSeen = now; return; }
    if (ciBusy) return;
    lastCode = text; lastSeen = now; checkIn({ code: text });
  };

  /* QR reader: the browser's own detector where it exists (Android Chrome), otherwise jsQR (iPhone, Firefox) */
  const loadJsQR = () => window.jsQR ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/jsqr.js'; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('jsqr')); }; document.head.append(s); });
  const jsReader = async () => {
    await loadJsQR();
    const cv = document.createElement('canvas'), c = cv.getContext('2d', { willReadFrequently: true });
    // jsQR misses some codes at one size and reads them at another, so every frame tries the next size
    const SIZES = [1280, 640, 1000]; let frame = 0;
    return async () => {
      const k = Math.min(1, SIZES[frame++ % SIZES.length] / Math.max(ciVideo.videoWidth, ciVideo.videoHeight));
      cv.width = Math.round(ciVideo.videoWidth * k); cv.height = Math.round(ciVideo.videoHeight * k);
      c.drawImage(ciVideo, 0, 0, cv.width, cv.height);
      return jsQR(c.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' })?.data;
    };
  };
  const makeReader = async () => {
    try {
      if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        const d = new BarcodeDetector({ formats: ['qr_code'] });
        return async () => (await d.detect(ciVideo))[0]?.rawValue;
      }
    } catch {}
    return jsReader();
  };
  function stopCam() {
    camRun++; cam?.getTracks().forEach(t => t.stop()); cam = null; ciVideo.srcObject = null; wake?.release().catch(() => {}); wake = null;
    $('#ci-frame').hidden = true; $('#ci-off').hidden = false;
  }
  const camFail = msg => { stopCam(); $('#ci-msg').textContent = msg; $('#ci-start').hidden = false; };
  const startCam = async () => {
    stopCam();
    const run = camRun; // changes when the camera is stopped or restarted, which ends this loop
    $('#ci-msg').textContent = 'Menyalakan kamera…'; $('#ci-start').hidden = true;
    if (!navigator.mediaDevices?.getUserMedia) return camFail('Browser ini tidak bisa membuka kamera. Buka di Chrome atau Safari, atau check-in dari daftar tamu.');
    let read;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (run !== camRun) { stream.getTracks().forEach(t => t.stop()); return; }
      cam = stream; ciVideo.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => { if (run === camRun) camFail('Kamera terputus.'); });
      await ciVideo.play();
      read = await makeReader();
    } catch (x) {
      if (run === camRun) camFail(x.name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera di pengaturan browser, lalu coba lagi.' : x.name === 'NotFoundError' ? 'Kamera tidak ditemukan di perangkat ini.' : 'Kamera gagal dinyalakan.');
      return;
    }
    if (run !== camRun) return;
    $('#ci-off').hidden = true; $('#ci-frame').hidden = false;
    navigator.wakeLock?.request('screen').then(l => { if (run !== camRun) l.release(); else wake = l; }).catch(() => {});
    let errors = 0, lastT = -1, still = 0;
    while (run === camRun) {
      // A phone freezes the picture after a native dialog (confirm), a system sheet or a call: the video is paused or its frames stop. Start it again,
      // and when it still does not move after ~2.5 s (counted in turns of this loop, so the time a dialog blocked the page does not count) restart the camera.
      if (ciVideo.paused && !ciVideo.ended) ciVideo.play().catch(() => {});
      if (ciVideo.currentTime !== lastT) { lastT = ciVideo.currentTime; still = 0; }
      else if (++still >= 20 && ciVideo.videoWidth && !document.hidden) { startCam(); return; }
      try { const text = ciVideo.videoWidth && await read(); errors = 0; if (text && run === camRun) onCode(text); }
      catch { if (++errors === 5) { try { read = await jsReader(); } catch { if (run === camRun) camFail('Pembaca QR gagal dimuat.'); } } } // some Androids ship a detector that does not work
      await new Promise(r => setTimeout(r, 120));
    }
  };
  async function checkinInit() {
    ciResult('idle', 'Siap scan', 'Arahkan ke QR Code'); lastCode = '';
    ciRender(); startCam();
    try { adRender(await api('/api/admin/rsvp')); ciRender(); }
    catch (x) { if (!ciExpired(x)) toast('Daftar tamu gagal dimuat'); }
  }
  $('#ci-start').addEventListener('click', startCam);
  $('#ci-undo').addEventListener('click', () => undoCheckIn(undoId));
  $('#ci-q').addEventListener('input', ciRender);
  $('#ci-list').addEventListener('click', async e => {
    const b = e.target.closest('.pill'); if (!b) return;
    if (entered[b.dataset.id]) return undoCheckIn(b.dataset.id);
    b.disabled = true; await checkIn({ id: b.dataset.id }); b.disabled = false;
    $('#ci-res').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  // the camera is released while the tab is in the background
  document.addEventListener('visibilitychange', () => { if (page !== 'checkin') return; if (document.hidden) stopCam(); else startCam(); });

  /* initial state */
  applyHue();
  const me = store.get('ikb-rsvp');
  if (me) fillPass(me);
  const hash = location.hash.slice(1);
  const ownPage = h => { if (h === 'photobooth' || h === 'galeri') location.replace('/' + h); }; // these have a page of their own
  ownPage(hash);
  if (hash === 'pass' && me) show('pass'); else if (hash === 'rsvp') show(me ? 'pass' : 'rsvp'); else if (hash === 'admin' || hash === 'checkin') show(hash);
  addEventListener('hashchange', () => { const h = location.hash.slice(1); ownPage(h); if ((h === 'admin' || h === 'checkin') && page !== h) show(h); });
})();
