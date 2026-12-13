/* IKOBASIK photobooth gallery. /galeri lists everything for who has a day pass; /galeri#<session> (the QR at the booth) opens one session. */
(() => {
  const $ = s => document.querySelector(s);
  const RATIO = { desktop: 3 / 2 }; for (const id of ['pop', 'media', 'kaset', 'bling', 'disc', 'kupu', 'disko', 'denim', 'holo', 'putih', 'mutiara']) RATIO[id] = 1 / 3; // width / height where it is not 2 / 3, see photobooth-frames.js
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const src = (s, file) => `/api/foto/${s.id}/${file}`;
  const ratio = s => RATIO[s.frame] || 2 / 3;
  let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3000); };
  let list = [], cur = null, tab = 'live', pollT;

  /* the list */
  const remoteKey = () => { try { return localStorage.getItem('ikb-booth-remote'); } catch { return null; } }; // a ticket of the photobooth remote (photobooth.js)
  const pass = () => read('ikb-galeri') || read('ikb-rsvp') || (remoteKey() && { key: remoteKey() }); // a guest who made the RSVP on this phone is let in without typing anything
  let openGallery = false; // the committee can unlock the whole gallery in the admin (config.galleryOpen): then no pass is needed
  const isOpen = async () => { try { const r = await fetch('/api/config'); return r.ok && !!(await r.json()).galleryOpen; } catch { return false; } };
  async function load() {
    const p = pass();
    if (!p) openGallery = await isOpen();
    if (!p && !openGallery) { $('#login').hidden = false; return; }
    if (!list.length) $('#msg').textContent = 'Memuat foto…';
    let r, data = {};
    try { r = await fetch('/api/galeri', { method: 'POST', body: JSON.stringify(p ? p.key ? { key: p.key } : { no: Number(p.no), name: p.name } : {}) }); data = await r.json(); } catch {}
    if (!r || r.status >= 500) { $('#msg').textContent = 'Galeri gagal dimuat. Cek internetmu, lalu muat ulang halaman ini.'; return; }
    if (!r.ok) { try { localStorage.removeItem(p?.key ? 'ikb-booth-remote' : 'ikb-galeri'); } catch {} $('#msg').textContent = ''; $('#login').hidden = false; if (typed) $('#err').textContent = data.error; return; }
    $('#login').hidden = true; list = data.sessions;
    $('#count').textContent = list.length ? `${list.length} sesi` : '';
    $('#msg').textContent = list.length ? '' : 'Belum ada foto. Galeri ini terisi begitu photobooth mulai dipakai.';
    $('#grid').innerHTML = list.map(s => `<li><button type="button" class="gl-c" data-id="${s.id}" style="--ar:${ratio(s)}"><img loading="lazy" src="${src(s, s.files.includes('thumb.jpg') ? 'thumb.jpg' : 'strip.jpg')}" alt="Foto ${esc(s.name)}"><b>${esc(s.name)}</b></button></li>`).join('');
  }
  let typed = false;
  $('#login').addEventListener('submit', e => {
    e.preventDefault(); const name = $('#name').value.trim().replace(/\s+/g, ' '), raw = $('#no').value.trim(), n = parseInt(raw.replace(/\D/g, ''), 10), no = /^r/i.test(raw) && n ? 'R' + n : n; // a day pass number, or R01 for a ticket of the photobooth remote
    if (/^r/i.test(raw)) { $('#err').textContent = 'Foto photobooth remote dibuka lewat tautan fotomu (dari layar hasil), bukan dengan nomor tiket.'; return; }
    if (name.length < 2 || !no) { $('#err').textContent = 'Isi nama dan nomor pass'; return; }
    $('#err').textContent = ''; typed = true; try { localStorage.setItem('ikb-galeri', JSON.stringify({ no, name })); } catch {}
    load();
  });
  $('#grid').addEventListener('click', e => { const b = e.target.closest('.gl-c'); if (b) location.hash = b.dataset.id; });
  // the list is fetched again when the page comes back to the front, and every minute: new sessions appear, deleted ones go
  addEventListener('visibilitychange', () => { if (!document.hidden && !$('#view').open) load(); });
  setInterval(() => { if (!document.hidden && !$('#view').open && (pass() || openGallery)) load(); }, 60_000);
  $('#grid').addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.closest('li')?.remove(); }, true); // deleted in the meantime

  /* one session */
  // pick: 0 = the finished frame (live and still), 'slide' = the pictures without it as a slideshow, 1–8 = one of those pictures
  let shown = '', pick = 0;
  const liveFile = (s, kind = 'live') => s.files.find(f => f.startsWith(kind + '.'));
  const render = () => {
    const ready = cur.files.includes('strip.jpg'), still = pick === 'slide' ? 'foto-1.jpg' : pick ? `foto-${pick}.jpg` : 'strip.jpg', has = cur.files.includes(still), lf = pick === 'slide' ? liveFile(cur, 'slide') : pick ? null : liveFile(cur), v = (pick === 'slide' || tab === 'live') && lf ? 'live' : 'foto', key = [cur.id, pick, v, has].join();
    $('#v-name').textContent = cur.name;
    $('#tabs').hidden = !!pick; $('#tabs').querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.v === v); b.disabled = b.dataset.v === 'live' ? !lf : !has; });
    if (key !== shown) { // left alone while polling, so a playing video does not start over
      shown = key; $('#media').style.setProperty('--ar', pick ? 3 / 2 : ratio(cur));
      $('#media').innerHTML = v === 'live' ? `<video src="${src(cur, lf)}"${has ? ` poster="${src(cur, still)}"` : ''} autoplay loop muted playsinline aria-label="Versi live ${esc(cur.name)}"></video>` : has ? `<img src="${src(cur, still)}" alt="Foto ${esc(cur.name)}">` : '';
    }
    $('#v-msg').textContent = !ready ? 'Fotomu masih diupload dari photobooth. Halaman ini memperbarui sendiri.' : !pick && !lf && fresh(cur) ? 'Versi live masih diproses, sebentar lagi muncul di sini.' : '';
    const b = $('#save'); b.hidden = !has; $('#save-all').hidden = !ready; b.dataset.file = v === 'live' ? lf : still;
    const one = cur.files.filter(f => f.startsWith('foto-')).map(f => +f[5]), slide = liveFile(cur, 'slide'), k = cur.id + one + ready + slide, box = $('#singles');
    if (box.dataset.k !== k) { box.dataset.k = k; box.innerHTML = [...(ready ? [0] : []), ...(slide ? ['slide'] : []), ...one].map(n => `<button type="button" data-n="${n}" aria-label="${n === 'slide' ? 'Slideshow tanpa frame' : n ? 'Foto ' + n + ' tanpa frame' : 'Dengan frame'}">${n === 'slide' ? '<span>GIF</span>' : ''}<img loading="lazy" src="${src(cur, n ? `foto-${n === 'slide' ? one[0] : n}.jpg` : cur.files.includes('thumb.jpg') ? 'thumb.jpg' : 'strip.jpg')}" alt=""></button>`).join(''); }
    box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.n === String(pick)));
  };
  const fresh = s => Date.now() - s.at < 15 * 60_000;
  async function open() {
    clearTimeout(pollT);
    const id = location.hash.slice(1);
    if (!/^[0-9a-f-]{36}$/.test(id)) { if ($('#view').open) $('#view').close(); return; }
    if (cur?.id !== id) { cur = list.find(s => s.id === id) || null; tab = 'live'; pick = 0; if (cur) { render(); if (!$('#view').open) $('#view').showModal(); } }
    let r; try { r = await fetch('/api/foto/' + id); } catch {}
    if (location.hash.slice(1) !== id) return;
    if (r?.status === 404) { toast('Foto ini tidak ada atau sudah dihapus'); history.replaceState(null, '', '/galeri'); cur = null; if ($('#view').open) $('#view').close(); return; }
    if (r?.ok) { cur = await r.json(); render(); if (!$('#view').open) $('#view').showModal(); }
    if (!cur || !cur.files.includes('strip.jpg') || (fresh(cur) && (!liveFile(cur) || !liveFile(cur, 'slide')))) pollT = setTimeout(open, 5000); // still coming in from the booth
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { tab = b.dataset.v; render(); } });
  $('#v-x').addEventListener('click', () => $('#view').close());
  $('#view').addEventListener('close', () => { clearTimeout(pollT); cur = null; shown = ''; kept = {}; $('#media').innerHTML = ''; if (location.hash) history.replaceState(null, '', '/galeri'); if (!list.length) load(); });
  addEventListener('hashchange', open);

  /* save: on an iPhone through the share sheet ("Simpan Gambar/Video"), because Safari puts downloads in Files instead of Photos */
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let kept = {}; // files already fetched: Safari may refuse the share sheet when the download took too long, the second tap then has them at once
  const save = async (files, btn) => {
    const lbl = btn.querySelector('.lbl') || btn, s = cur, label = lbl.textContent, who = `${String(s.no).padStart(3, '0')}_${s.name.replace(/[^\p{L}\p{N}]+/gu, '_')}`, out = [];
    $('#save').disabled = $('#save-all').disabled = true;
    try {
      for (const file of files) {
        if (files.length > 1) lbl.textContent = `Mengambil ${out.length + 1} dari ${files.length}`;
        const url = src(s, file);
        const blob = kept[url] ??= await fetch(url).then(r => { if (!r.ok) throw new Error('http'); return r.blob(); });
        out.push(new File([blob], `${who}_${file.replace('strip', 'photobooth')}`, { type: blob.type }));
      }
      if (cur?.id !== s.id) return; // closed while fetching
      if (isIOS && navigator.canShare?.({ files: out })) {
        try { await navigator.share({ files: out }); } catch (e) { if (e.name === 'NotAllowedError') toast('File sudah siap, ketuk sekali lagi untuk menyimpan'); }
      } else {
        for (const f of out) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); if (out.length > 1) await new Promise(r => setTimeout(r, 400)); } // browsers drop downloads that start at the same moment
        toast(out.length > 1 ? `${out.length} file tersimpan` : 'Tersimpan');
      }
    } catch { toast('Gagal menyimpan, coba lagi'); }
    finally { lbl.textContent = label; $('#save').disabled = $('#save-all').disabled = false; if (cur) render(); }
  };
  $('#save').addEventListener('click', e => save([e.currentTarget.dataset.file], e.currentTarget));
  $('#save-all').addEventListener('click', e => save(cur.files.filter(f => f !== 'thumb.jpg'), e.currentTarget));
  $('#singles').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { pick = b.dataset.n === 'slide' ? 'slide' : +b.dataset.n; render(); } });

  // who comes from the QR sees their own pictures first; the rest of the gallery loads behind it
  load(); open();
})();
