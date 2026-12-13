/* IKOBASIK photobooth. Server side: src/booth.js. Pictures are written to this device (IndexedDB) the moment they are taken and only
   removed once the server has them, so a reload, a crash or a lost connection never costs a guest their pictures. */
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const { FRAMES, draw, ready, printSize, RAW, window32, turned, minZoom } = window.BoothFrames;
  const store = { get(k) { try { return localStorage.getItem('ikb-booth-' + k); } catch { return null; } }, set(k, v) { try { v === null ? localStorage.removeItem('ikb-booth-' + k) : localStorage.setItem('ikb-booth-' + k, v); } catch {} } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const no3 = n => String(n).padStart(3, '0');
  // photobooth remote (/remote): someone's own phone, one paid session per ticket. The ticket's key is kept as 'remote', and per session
  // as 'key-<session>', so pictures of an earlier ticket still upload after a new one is bought
  const REMOTE = new URLSearchParams(location.search).has('remote');
  document.body.classList.toggle('remote', REMOTE);
  let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4000); };

  let screen = '', ses = null, frame = FRAMES[0], shots = []; // ses: the running session; shots: one canvas (or null) per slot
  const show = id => {
    screen = id;
    $$('.scr').forEach(s => { s.hidden = s.id !== 's-' + id; });
    document.body.dataset.scr = REMOTE ? id : ''; $('#open-set').hidden = REMOTE ? id !== 'pay' && id !== 'ready' : id !== 'scan'; $('#cancel').hidden = id !== 'frame' && id !== 'shoot'; $('#set-ic').hidden = REMOTE || (id !== 'frame' && id !== 'shoot'); $('#quit').close(); $('#big').close();
    $('#guest').textContent = ses ? `${ses.name} · No. ${no3(ses.no)}` : '';
    $('#s-' + id).focus({ preventScroll: true });
  };

  /* server */
  const call = async (path, { method = 'POST', body, raw, auth = REMOTE ? 'Remote ' + store.get('remote') : 'Booth ' + store.get('token') } = {}) => {
    const r = await fetch('/api/booth/' + path, { method, headers: { authorization: auth }, body: raw ?? (body && JSON.stringify(body)), signal: AbortSignal.timeout(raw ? 90_000 : 12_000) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Gagal'), { status: r.status });
    return data;
  };

  // The laptop remains the booth/camera host. The controller device mirrors this tab (WebRTC below) and can also send a scanned pass here.
  let controllerAck = 0, controllerBusy = false;
  const controllerState = () => {
    const shootAction = !$('#shutter').hidden ? 'shoot' : !$('#go').hidden ? 'start-shoot' : '';
    return { screen, name: ses?.name || '', no: ses?.no || '', frame: frame?.id || '', result: screen === 'done' ? $('#qr').href : '', actions: screen === 'frame' ? ['frame-next', 'use-frame', 'cancel'] : screen === 'shoot' ? [shootAction, ...(!$('#redo').hidden ? ['redo'] : []), ...(!$('#finish').hidden ? ['finish'] : []), 'cancel'].filter(Boolean) : [] };
  };
  const handleController = async c => {
    if (c.action === 'scan') return onPass(c.code);
    if (c.action === 'frame-next' && screen === 'frame') { const bs = $$('.bt-f'), at = bs.findIndex(b => b.getAttribute('aria-checked') === 'true'); bs[(at + 1) % bs.length]?.click(); }
    if (c.action === 'use-frame' && screen === 'frame') $('#use-frame').click();
    if (c.action === 'start-shoot' && screen === 'shoot') $('#go').click();
    if (c.action === 'shoot' && screen === 'shoot') $('#shutter').click();
    if (c.action === 'next' && screen === 'shoot') $('#next').click();
    if (c.action === 'redo' && screen === 'shoot') $('#redo').click();
    if (c.action === 'finish' && screen === 'shoot') $('#finish').click();
    if (c.action === 'cancel' && (screen === 'frame' || screen === 'shoot')) { $('#cancel').click(); $('#quit-yes').click(); }
  };
  // mirror: this tab is shared over WebRTC; touches on the other device come back over a data channel and are replayed here as pointer events, so taps, drags and pinches behave like on this screen
  const ICE = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] };
  let rtc = null;
  const gathered = pc => new Promise(ok => {
    if (pc.iceGatheringState === 'complete') return ok(); const t = setTimeout(ok, 3500);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } });
  });
  const replay = ({ t, id, x, y }) => {
    if (!['d', 'm', 'u'].includes(t) || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
    const cx = x * innerWidth, cy = y * innerHeight, el = document.elementFromPoint(cx, cy);
    if (!el) return;
    const init = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: window, pointerId: Number(id) || 1, isPrimary: (Number(id) || 1) === 1, pointerType: 'touch', button: 0, buttons: t === 'u' ? 0 : 1 };
    el.dispatchEvent(new PointerEvent({ d: 'pointerdown', m: 'pointermove', u: 'pointerup' }[t], init));
    el.dispatchEvent(new MouseEvent({ d: 'mousedown', m: 'mousemove', u: 'mouseup' }[t], init));
    if (t === 'u') el.dispatchEvent(new MouseEvent('click', init));
  };
  const mirrorBtn = () => $('#controller-mirror');
  async function startMirror() {
    const id = store.get('controller-room'); if (!id) return toast('Tampilkan QR controller dulu');
    let stream; try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 20 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' }); } catch { return toast('Mirror dibatalkan. Coba lagi, lalu pilih tab booth ini'); }
    if ($('#set').open) $('#set').close(); // the guest sees the booth, not this settings page
    rtc?.close(); const pc = rtc = new RTCPeerConnection(ICE), n = Date.now(), btn = mirrorBtn();
    stream.getTracks().forEach(t => { pc.addTrack(t, stream); t.addEventListener('ended', () => pc.close()); });
    const ch = pc.createDataChannel('ctl'); ch.onmessage = e => { try { replay(JSON.parse(e.data)); } catch {} };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed') { stream.getTracks().forEach(t => t.stop()); if (rtc === pc) { rtc = null; btn.textContent = 'Mirror layar'; } return; }
      if (rtc !== pc) return;
      btn.textContent = st === 'connected' ? 'Mirror aktif · hentikan' : st === 'disconnected' ? 'Terputus, menyambung…' : 'Menyambung…';
      if (st === 'connected') toast('Mirror ke device aktif');
    };
    btn.textContent = 'Menunggu device…';
    try {
      await pc.setLocalDescription(await pc.createOffer()); await gathered(pc);
      await call(`control/host-signal?id=${encodeURIComponent(id)}`, { body: { data: { n, sdp: pc.localDescription.sdp } } });
      for (let i = 0; i < 150 && rtc === pc; i++) {
        const { peer } = await call(`control/host-signal?id=${encodeURIComponent(id)}`, { body: {} });
        if (peer?.n === n && peer.sdp) { await pc.setRemoteDescription({ type: 'answer', sdp: peer.sdp }); return; }
        await new Promise(r => setTimeout(r, 1200));
      }
      if (rtc === pc) { pc.close(); toast('Device tidak menjawab, coba lagi'); }
    } catch (e) { pc.close(); btn.textContent = 'Mirror layar'; toast(e.status ? e.message : 'Mirror gagal, coba lagi'); }
  }
  $('#controller-mirror').addEventListener('click', () => { if (rtc && !['closed', 'failed'].includes(rtc.connectionState)) rtc.close(); else startMirror(); });
  async function controllerLoop() {
    const id = store.get('controller-room'); if (!id || REMOTE || !store.get('token') || controllerBusy) return;
    controllerBusy = true;
    try {
      const result = await call(`control/host?id=${encodeURIComponent(id)}`, { method: 'POST', body: { state: controllerState(), preview: '', ack: controllerAck } });
      for (const c of result.commands || []) { if (c.id <= controllerAck) continue; await handleController(c); controllerAck = c.id; }
    } catch (e) { if (e.status === 404) { store.set('controller-room', null); store.set('controller-secret', null); } }
    finally { controllerBusy = false; setTimeout(controllerLoop, 1800); }
  }
  $('#controller-create').addEventListener('click', async () => {
    try {
      const { id, secret } = await call('control/create'); store.set('controller-room', id); store.set('controller-secret', secret); controllerAck = 0;
      const link = `${location.origin}/admin/photobooth#${id}.${secret}`, qr = qrcode(0, 'M'); qr.addData(link); qr.make();
      $('#controller-qr').href = link; $('#controller-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); $('#controller-url').textContent = link; $('#controller-box').hidden = false;
      controllerLoop();
    } catch (e) { toast(e.status ? e.message : 'Gagal membuat controller'); }
  });

  // remote camera: another device paired over QR publishes its camera (WebRTC) and replaces the local 'shot' camera while selected; the pictures still live here
  let remoteStream = null, remotePc = null, camSeenN = null, camBusy = false, camDeviceState = {};
  const remoteWanted = () => !REMOTE && store.get('cam-shot') === 'remote';
  const camSay = () => {
    const el = $('#camera-status'); if (!el) return;
    const vel = ['#v-shot', '#v-test', '#v-ready'].map(s => $(s)).find(v => v.videoWidth);
    const size = vel ? `${vel.videoWidth}×${vel.videoHeight}` : (camDeviceState.w ? `${camDeviceState.w}×${camDeviceState.h}` : '');
    if (remoteStream && remotePc?.connectionState === 'connected') el.textContent = `Kamera device tersambung${size ? ' (' + size + ')' : ''}.` + (camDeviceState.label ? ` ${camDeviceState.label}` : '');
    else if (!store.get('camera-room')) el.textContent = remoteWanted() ? 'Kamera device dipilih, tapi belum dipasangkan. Buat QR pairing lalu scan dengan device kamera.' : 'Belum dipasangkan. Buat QR pairing, lalu scan dengan device kamera.';
    else if (camDeviceState.link === 'connecting') el.textContent = 'Device kamera membuka kamera…';
    else if (camDeviceState.link === 'connected') el.textContent = `Kamera device tersambung${size ? ' (' + size + ')' : ''}.`;
    else if (camDeviceState.link === 'disconnected') el.textContent = 'Kamera device terputus sesaat, menyambung lagi…';
    else if (['failed', 'off'].includes(camDeviceState.link)) el.textContent = 'Kamera device tidak tersambung. Di device kamera tekan Mulai kamera lagi.';
    else el.textContent = 'Menunggu device kamera membuka QR pairing…';
  };
  function answerCamera(offer) {
    remotePc?.close();
    const p = remotePc = new RTCPeerConnection(ICE);
    p.ontrack = e => {
      if (p !== remotePc) return;
      remoteStream = e.streams[0];
      e.track.onended = () => {
        if (p !== remotePc) return;
        const was = remoteStream; remoteStream = null;
        if (was && stream === was) stopCam();
        toast('Kamera device terputus');
        if (remoteWanted() && (screen === 'frame' || screen === 'shoot' || screen === 'ready' || $('#set').open)) openHere();
        camSay();
      };
      if (camDeviceState.facing === 'user') setMirror(true); else if (camDeviceState.facing === 'environment') setMirror(false);
      if (remoteWanted()) openHere();
      camSay();
    };
    p.onconnectionstatechange = () => {
      if (p !== remotePc) return;
      if (['failed', 'closed'].includes(p.connectionState)) { const was = remoteStream; remoteStream = null; if (was && stream === was) stopCam(); }
      camSay();
    };
    return (async () => {
      await p.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
      await p.setLocalDescription(await p.createAnswer());
      await gathered(p);
      if (p !== remotePc) return;
      await call(`camera/host-signal?id=${encodeURIComponent(store.get('camera-room'))}`, { body: { data: { n: offer.n, sdp: p.localDescription.sdp } } });
    })();
  }
  async function cameraLoop() {
    const id = store.get('camera-room'); if (!id || REMOTE || !store.get('token') || camBusy) return;
    camBusy = true;
    try {
      const r = await call(`camera/host-signal?id=${encodeURIComponent(id)}`, { body: {} });
      camDeviceState = r.state || {};
      if (r.peer?.sdp && r.peer.n !== camSeenN) { camSeenN = r.peer.n; answerCamera(r.peer).catch(() => {}); }
    } catch (e) { if (e.status === 404) { store.set('camera-room', null); store.set('camera-secret', null); camDeviceState = {}; } }
    finally { camBusy = false; camSay(); if (store.get('camera-room')) setTimeout(cameraLoop, 1800); }
  }
  function showCameraQr(id, secret) {
    const link = `${location.origin}/camera#${id}.${secret}`, qr = qrcode(0, 'M'); qr.addData(link); qr.make();
    $('#camera-qr').href = link; $('#camera-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); $('#camera-url').textContent = link; $('#camera-box').hidden = false;
  }
  $('#camera-create').addEventListener('click', async () => {
    try {
      const { id, secret } = await call('camera/create'); store.set('camera-room', id); store.set('camera-secret', secret); camSeenN = null; camDeviceState = {};
      store.set('cam-shot', 'remote'); camList(); showCameraQr(id, secret); camSay(); toast('Kamera foto sekarang dari device kamera');
      if ($('#set').open) openTest();
      cameraLoop();
    } catch (e) { toast(e.status ? e.message : 'Gagal membuat pairing kamera'); }
  });

  /* device storage. drafts: { id, no, name, frame, until, shots, clips: [Blob|null] } of a session in progress;
     lives: { id, no, name, frame, clips, shots } whose live version still has to be made; queue: { sid, file, blob } waiting to be uploaded */
  const db = new Promise((ok, no) => {
    const r = indexedDB.open('ikb-booth', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('drafts', { keyPath: 'id' }); r.result.createObjectStore('lives', { keyPath: 'id' }); r.result.createObjectStore('queue', { keyPath: 'key', autoIncrement: true }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  db.catch(() => toast('Browser ini tidak bisa menyimpan foto. Jangan pakai mode incognito'));
  const tx = async (stores, mode, run) => { const t = (await db).transaction(stores, mode); const req = run(t); return new Promise((ok, no) => { t.oncomplete = () => ok(req?.result); t.onerror = t.onabort = () => no(t.error); }); };
  const all = name => tx([name], 'readonly', t => t.objectStore(name).getAll());
  navigator.storage?.persist?.().catch(() => {});

  /* cameras: 'shot' takes the pictures, 'scan' reads the QR. Only one is open at a time (tablets allow no more). */
  let stream = null, camRun = 0, cams = [];
  const stopCam = () => { camRun++; if (stream && stream !== remoteStream) stream.getTracks().forEach(t => t.stop()); stream = null; ['#v-scan', '#v-shot', '#v-test', '#v-ready'].forEach(v => { $(v).srcObject = null; }); }; // a paired camera device's stream is only detached here, never stopped
  const mirrored = () => store.get('mirror') !== '0';
  // mirror: how the camera is shown while taking pictures (like a mirror); the pictures are saved the same way (see asShown), so the setting decides whether they come out mirrored
  const showMirror = () => {
    const on = mirrored(); ['#v-shot', '#v-test', '#v-ready', '#v-scan'].forEach(v => $(v).classList.toggle('mirror', on)); $('#mirror').checked = on;
    $$('.js-mirror').forEach(b => { b.setAttribute('aria-pressed', on); });
  };
  const setMirror = on => { store.set('mirror', on ? '1' : '0'); showMirror(); };
  // front ('user') or back ('environment') camera, when no camera is picked from the list; flipping picks the other and mirrors only the front one
  const facing = () => store.get('facing') === 'environment' ? 'environment' : 'user';
  const camList = async () => {
    cams = (await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? []).filter(d => d.kind === 'videoinput' && d.deviceId);
    $$('.js-sel').forEach(sel => {
      const cur = store.get('cam-' + sel.dataset.cam) || '';
      sel.innerHTML = '<option value="">Otomatis</option>' + (!REMOTE && sel.dataset.cam === 'shot' ? '<option value="remote">Kamera device (perangkat lain)</option>' : '') + cams.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Kamera ' + (i + 1))}</option>`).join('') + (cur && cur !== 'remote' && !cams.some(d => d.deviceId === cur) ? `<option value="${esc(cur)}">Tidak tersambung</option>` : '');
      sel.value = cur;
    });
    // Phones can expose only one camera in enumerateDevices even when facingMode
    // can switch between the front and rear cameras. Keep the remote flip control
    // available and let getUserMedia decide whether the other side exists.
    $$('.js-pick').forEach(p => { p.hidden = p.id === 'pick' ? !cams.length : cams.length < 2; }); /* the icon in the camera row of the shoot view is always there on a computer, even with one camera */ $$('.js-flip').forEach(b => { b.hidden = cams.length < 2 && !REMOTE && !matchMedia('(pointer:coarse)').matches; }); // a phone often lists one camera but still has a front and a back
  };
  const CAM_ERR = { NotAllowedError: 'Izin kamera ditolak. Izinkan kamera di pengaturan browser, lalu coba lagi.', NotFoundError: 'Kamera tidak ditemukan. Cek kabelnya, lalu coba lagi.', NotReadableError: 'Kamera sedang dipakai aplikasi lain. Tutup aplikasinya, lalu coba lagi.' };
  // opens the camera for `kind` in `video`; true when the picture is running
  const openCam = async (kind, video, off) => {
    stopCam();
    const run = camRun, msg = (t, again) => { if (off) { off.hidden = !t; off.querySelector('p').textContent = t; off.querySelector('button').hidden = !again; } if (t && again && (!off || screen === 'frame')) toast(t); };
    if (kind === 'shot' && remoteWanted()) {
      if (!remoteStream) { msg('Menunggu kamera device. Scan QR di Pengaturan → Kamera device dengan device kameranya.', true); return false; }
      msg('Menyalakan kamera device…', false);
      stream = remoteStream; video.srcObject = remoteStream;
      try { await video.play(); } catch {}
      if (run !== camRun) return false;
      if (!video.videoWidth) await new Promise(r => { const t = setTimeout(r, 2500); video.addEventListener('loadedmetadata', () => { clearTimeout(t); r(); }, { once: true }); });
      if (run !== camRun) return false;
      if (!video.videoWidth) { msg('Kamera device belum mengirim gambar. Cek device kameranya, lalu coba lagi.', true); return false; }
      camSay(); msg('', false); return true;
    }
    msg('Menyalakan kamera…', false);
    const size = kind === 'shot' ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
    const want = store.get('cam-' + kind);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
      let s;
      try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...size, ...(want ? { deviceId: { exact: want } } : { facingMode: facing(kind) }) } }); }
      catch (e) {
        if (!want || (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError')) throw e;
        s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...size, facingMode: facing(kind) } });
        toast(`Kamera ${kind === 'shot' ? 'foto' : 'scan'} yang dipilih tidak tersambung, memakai kamera lain`);
      }
      if (run !== camRun) { s.getTracks().forEach(t => t.stop()); return false; }
      stream = s; video.srcObject = s;
      s.getVideoTracks()[0].addEventListener('ended', () => { if (run === camRun) { stopCam(); msg('Kamera terputus. Cek kabelnya, lalu coba lagi.', true); } });
      await video.play();
      if (run !== camRun) return false;
      const side = s.getVideoTracks()[0].getSettings?.().facingMode; if ((side === 'user' || side === 'environment') && side !== store.get('side')) { store.set('side', side); setMirror(side === 'user'); }
      msg('', false); camList();
      return true;
    } catch (e) {
      if (run === camRun) { stopCam(); msg(CAM_ERR[e.name] || 'Kamera gagal dinyalakan.', true); camList(); }
      return false;
    }
  };
  const openHere = () => {
    if ($('#set').open) return openTest();
    if (screen === 'scan') return scanLoop();
    if (screen === 'ready') return openCam('shot', $('#v-ready'), $('#ready-off'));
    if (screen === 'frame' || screen === 'shoot') return openCam('shot', $('#v-shot'), $('#shot-off'));
  };
  $$('.js-cam').forEach(b => b.addEventListener('click', openHere));
  $$('.js-sel').forEach(sel => sel.addEventListener('change', () => { store.set('cam-' + sel.dataset.cam, sel.value || null); camList(); if (sel.dataset.cam === 'shot') { camSay(); openHere(); } }));
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { camList(); if (!stream && !busy) openHere(); }); // plugged back in
  let wake = null; const stayAwake = async () => { try { if (!wake || wake.released) wake = await navigator.wakeLock.request('screen'); } catch {} };
  document.addEventListener('visibilitychange', () => { if (document.hidden) wentAway = true; else { stayAwake(); makeLives(); if (!stream && !busy) openHere(); } });

  /* QR reader: the browser's own where it works, otherwise jsQR (same approach as check-in in app.js) */
  const jsReader = async v => {
    if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/jsqr.js?v=1'; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('jsqr')); }; document.head.append(s); });
    const cv = document.createElement('canvas'), c = cv.getContext('2d', { willReadFrequently: true }), SIZES = [1280, 640, 1000]; let n = 0;
    return async () => {
      const k = Math.min(1, SIZES[n++ % SIZES.length] / Math.max(v.videoWidth, v.videoHeight));
      cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k); c.drawImage(v, 0, 0, cv.width, cv.height);
      return jsQR(c.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' })?.data;
    };
  };
  const makeReader = async v => {
    try { if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) { const d = new BarcodeDetector({ formats: ['qr_code'] }); return async () => (await d.detect(v))[0]?.rawValue; } } catch {}
    return jsReader(v);
  };

  /* 1 · scan */
  const scanSay = (kind, name, note = '') => {
    if (REMOTE) { if (kind !== 'idle' || name !== 'Siap scan') toast(name === 'Sesi dibatalkan' ? 'Sesi dibatalkan. Tiketmu masih bisa dipakai.' : note || name); return; } $('#scan-res').dataset.kind = kind; $('#scan-name').textContent = name; $('#scan-note').textContent = note; };
  const toScan = () => { ses = null; shots = []; $('#clock').hidden = true; if (REMOTE) { remoteHome(); pump(); makeLives(); return; } show('scan'); showMirror(); scanSay('idle', 'Siap scan'); scanLoop(); pump(); makeLives(); };
  async function scanLoop() {
    const v = $('#v-scan');
    if (!(await openCam('scan', v, $('#scan-off')))) return;
    const run = camRun; let read, errors = 0, last = '', seen = Date.now();
    try { read = await makeReader(v); } catch { errors = 4; }
    while (run === camRun) {
      try {
        const code = v.videoWidth && await read(); errors = 0;
        if (code && run === camRun) {
          const same = code === last && Date.now() - seen < 4000; last = code; seen = Date.now(); // a refused pass held still is asked once
          if (!same && await onPass(code)) return;
        } else if ($('#scan-res').dataset.kind !== 'idle' && Date.now() - seen > 8000) scanSay('idle', 'Siap scan');
      } catch { if (++errors >= 5) { errors = 0; try { read = await jsReader(v); } catch { await wait(2000); } } }
      await wait(120);
    }
  }
  const onPass = async code => {
    scanSay('idle', 'Mengecek day pass…');
    let s;
    try { s = await call('scan', { body: { code } }); }
    catch (e) {
      if (e.status === 401) { store.set('token', null); stopCam(); show('login'); return true; }
      if (e.status === 409) scanSay('already', e.message, 'Satu day pass untuk satu sesi. Kalau ada kendala, panggil panitia.');
      else if (e.status === 402) scanSay('bad', e.message, 'Upload dulu dari day pass di HP, lalu scan lagi.');
      else if (e.status === 400 || e.status === 404) scanSay('bad', e.message);
      else scanSay('bad', 'Koneksi gagal', 'Tunggu sebentar, lalu tunjukkan QR-nya lagi.');
      return false;
    }
    if ($('#set').open) return false;
    beep(880); ses = s;
    const draft = (await all('drafts').catch(() => [])).find(d => d.id === s.id); // the page was reloaded halfway: go on with the pictures already taken
    if (s.phase === 'photo') toShoot(FRAMES.find(f => f.id === s.frame) || FRAMES[0], s.left, draft); else toFrame(s.left);
    return true;
  };

  /* clock */
  let clockT;
  const startClock = (label, left, onEnd) => {
    clearInterval(clockT);
    if (REMOTE) { $('#clock').hidden = true; return; } // the remote has no clock: guests take their time
    const end = Date.now() + left, el = $('#clock'); let warned = false;
    $('#clock-k').textContent = label; el.hidden = false;
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      $('#clock-v').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      el.classList.toggle('low', s <= 20);
      if (s === 20 && !warned) { warned = true; beep(520); }
      if (Date.now() >= end) { clearInterval(clockT); onEnd(); }
    };
    clockT = setInterval(tick, 200); tick();
  };

  /* 2 · choose a frame, with the live camera in it */
  const live = $('#v-shot');
  // three kinds; "2 strip" and 4R are split once more by the number of pictures
  const GROUPS = { strip: [['', 4, 4]], duo: [['4 foto', 4, 4], ['6 foto', 6, 6]], '4r': [['4 foto', 4, 4], ['5–6 foto', 5, 6], ['8 foto', 8, 8]] };
  const kindOf = f => f.h === 3 * f.w ? 'strip' : f.w === 2000 && f.slots.length < 8 ? 'duo' : '4r', partOf = f => GROUPS[kindOf(f)].findIndex(([, a, b]) => f.slots.length >= a && f.slots.length <= b);
  const inGroup = (kind, part) => FRAMES.filter(f => kindOf(f) === kind && partOf(f) === part);
  // phone: the frames are one row that scrolls sideways; a small hint says so until it has been scrolled
  let swiped = false;
  const swipeHint = () => { const l = $('#frames'); $('#swipe').hidden = swiped || l.scrollWidth <= l.clientWidth + 4; };
  $('#frames').addEventListener('scroll', () => { if (!swiped && $('#frames').scrollLeft > 8) { swiped = true; swipeHint(); } }, { passive: true });
  const pickFrame = f => {
    frame = f; const kind = kindOf(f), part = partOf(f), group = kind + part;
    if ($('#frames').dataset.group !== group) {
      const list = inGroup(kind, part); $('#frames').dataset.group = group; $('#frames').classList.toggle('many', list.length > (GROUPS[kind].length > 1 ? 5 : 10)); $('#frames').classList.toggle('most', list.length > 12); $('#frames').scrollTop = 0;
      $('#counts').hidden = GROUPS[kind].length < 2; $('#counts').innerHTML = GROUPS[kind].map(([label], i) => `<button type="button" data-part="${i}" aria-pressed="${i === part}">${label}</button>`).join('');
      $('#frames').innerHTML = list.map(x => `<button type="button" class="bt-f" role="radio" data-id="${x.id}"><canvas></canvas><b>${x.name}</b><em>${x.slots.length} foto</em></button>`).join('');
      setTimeout(swipeHint, 0);
      const cvs = $$('.bt-f canvas'); let i = 0; // one at a time, so the preview keeps moving
      const next = () => { if (i < cvs.length && cvs[i].isConnected) { draw(cvs[i], list[i], ses || { no: 0 }, [], { width: Math.round(list[i].w / list[i].h * 400) }); i++; setTimeout(next, 0); } }; next();
    }
    $$('.bt-f').forEach(b => { const on = b.dataset.id === f.id; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
    $$('#kinds button').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === kind));
    $('#pv').style.setProperty('--ar', f.w / f.h);
  };
  $('#kinds').addEventListener('click', e => { const k = e.target.dataset.kind; if (k && k !== kindOf(frame)) pickFrame(inGroup(k, 0)[0]); });
  $('#counts').addEventListener('click', e => { const n = e.target.dataset.part; if (!n || +n === partOf(frame)) return; const l = inGroup(kindOf(frame), +n); pickFrame(l.find(f => f.name === frame.name) || l[0]); $(`#counts [data-part="${n}"]`).focus(); }); // the same design if it has one
  const toFrame = (left, f = FRAMES[0]) => {
    delete $('#frames').dataset.group; // the thumbnails carry the number of this guest
    pickFrame(f); $('#use-frame').disabled = false; show('frame');
    openCam('shot', live, $('#shot-off'));
    startClock('Pilih frame', left, useFrame); // time is up: the frame on screen is the one
    const loop = () => {
      if (screen !== 'frame') return;
      const cv = $('#c-frame'), width = Math.min(900, Math.round(cv.clientWidth * Math.min(devicePixelRatio, 1.5)));
      if (width) draw(cv, frame, ses, frame.slots.map(() => live.videoWidth && stream ? live : null), { width, mirror: mirrored(), t: performance.now() / 1000 });
      setTimeout(() => requestAnimationFrame(loop), 50);
    };
    loop();
  };
  $('#frames').addEventListener('click', e => { const b = e.target.closest('.bt-f'); if (b) pickFrame(FRAMES.find(f => f.id === b.dataset.id)); });
  $('#frames').addEventListener('keydown', e => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!d) return;
    e.preventDefault(); const l = inGroup(kindOf(frame), partOf(frame)); pickFrame(l[(l.indexOf(frame) + d + l.length) % l.length]); $('.bt-f[aria-checked=true]').focus();
  });
  // full view: the frame as large as the screen allows, to see it clearly on a phone. Live camera while choosing, the pictures taken while shooting.
  $$('.js-full').forEach(b => b.addEventListener('pointerdown', e => e.stopPropagation()));
  $$('.js-full').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); const d = $('#big'), cv = $('#c-big'); cv.style.setProperty('--ar', frame.w / frame.h); d.showModal();
    const loop = () => {
      if (!d.open) return;
      const width = Math.min(frame.w, Math.round(cv.clientWidth * Math.min(devicePixelRatio, 2)));
      if (width) draw(cv, frame, ses, screen === 'frame' ? frame.slots.map(() => live.videoWidth && stream ? live : null) : shots, { width, mirror: mirrored(), t: performance.now() / 1000, pos: screen === 'frame' ? [] : pos });
      setTimeout(() => requestAnimationFrame(loop), screen === 'frame' ? 50 : 250);
    };
    loop();
  }));
  $('#big').addEventListener('click', () => $('#big').close()); // a tap anywhere closes it
  let choosing = false;
  async function useFrame() {
    if (choosing || screen !== 'frame') return;
    choosing = true; clearInterval(clockT); $('#use-frame').disabled = true;
    const f = frame; let left = 300_000;
    try { const s = await call('frame', { body: { id: ses.id, frame: f.id } }); if (s.phase === 'photo') left = s.left; } catch {} // no connection: the booth's own clock is good enough
    choosing = false; toShoot(f, left, null);
  }
  $('#use-frame').addEventListener('click', useFrame);
  // changed their mind: possible until the first picture is taken
  $('#reframe').addEventListener('click', async () => {
    if (busy || timeUp || shots.some(Boolean)) return;
    busy = true; paint(-1); $('#tip').textContent = '';
    let s; try { s = await call('back', { body: { id: ses.id } }); } catch (e) { toast(e.status ? e.message : 'Koneksi gagal, coba lagi'); }
    busy = false;
    if (s?.phase === 'frame') toFrame(s.left, frame); else if (timeUp) finish(); else paint(-1);
  });

  /* 3 · take the pictures */
  let picking = false, busy = false, answer = null, timeUp = false, quit = false, blobs = [], clips = [], pos = [], aim = -1, sel = -1, until = 0; // pos: which part of each picture is in the frame; aim: the slot shown in the large view; sel: the finished picture being adjusted
  const jpeg = (cv, q) => new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('jpeg')), 'image/jpeg', q));
  const saveDraft = () => tx(['drafts'], 'readwrite', t => { t.objectStore('drafts').put({ id: ses.id, no: ses.no, name: ses.name, frame: frame.id, until, shots: blobs, clips, pos }); });
  const MAXPX = 3200; // longest side of a picture that is kept
  const toCanvas = async blob => { const b = await createImageBitmap(blob), cv = document.createElement('canvas'); cv.width = b.width; cv.height = b.height; cv.getContext('2d').drawImage(b, 0, 0); b.close(); return cv; };
  // pictures are kept whole: the large view has the shape of the picture (the camera before it is taken), with a window around what ends up in the frame
  const liveRatio = () => live.videoWidth ? live.videoWidth / live.videoHeight : RAW, arOf = i => shots[i] ? shots[i].width / shots[i].height : liveRatio();
  const fitView = i => {
    aim = i; const box = $('#view').parentElement.getBoundingClientRect(), v = $('#view'), ar = canMove() ? arOf(aim) : liveRatio();
    let w;
    if (matchMedia('(orientation:portrait) and (max-width:600px)').matches) w = Math.min(box.width, innerHeight * .72 * ar); // a phone: as wide as the screen, as high as most of it at most
    else { v.style.width = v.style.height = '100%'; w = Math.min(box.width, v.clientHeight * ar); }
    v.style.width = $('#pick2').style.width = w + 'px'; v.style.height = w / ar + 'px'; showCrop(); placeZoom();
  };
  // the zoom buttons stand in a column just right of the picture, at its bottom; with no room beside it (a wide picture) they sit over its right edge
  const placeZoom = () => {
    const z = $('#zoom'), v = $('#view');
    if (matchMedia('(orientation:portrait) and (max-width:600px)').matches) { z.style.left = v.offsetLeft + v.offsetWidth - (z.offsetWidth || 34) - 8 + 'px'; z.style.top = v.offsetTop + 8 + 'px'; return; } // a phone: small, at the top right of the picture, clear of the buttons at its bottom
    const room = (v.parentElement.clientWidth - v.offsetWidth) / 2, ZW = 48, ZH = z.offsetHeight || 150, beside = room >= ZW + 10, edge = beside ? 0 : 10;
    z.style.left = (beside ? v.offsetLeft + v.offsetWidth + 10 : v.offsetLeft + v.offsetWidth - ZW - edge) + 'px';
    z.style.top = Math.max(v.offsetTop, v.offsetTop + v.offsetHeight - ZH - edge) + 'px'; // at the bottom right, where a thumb reaches
  };
  // moving and zooming is for a picture that has been taken; before that the window only shows what will be in the frame
  const canMove = () => aim >= 0 && !!shots[aim] && !$('#still').hidden;
  const showCrop = () => {
    const el = $('#crop'), s = frame.slots[aim]; el.hidden = !s; $('#zoom').hidden = !canMove(); if (!s) return;
    const guide = !canMove(), p = guide ? { x: .5, y: .5, z: 1 } : pos[aim], ar = guide ? liveRatio() : arOf(aim), r = p.r || 0, zmin = minZoom(s, r, ar), t = turned(s, Math.max(p.z, zmin), r, ar);
    el.classList.toggle('guide', guide); el.tabIndex = guide ? -1 : 0;
    const cx = t.bw / 2 + (1 - t.bw) * p.x, cy = t.bh / 2 + (1 - t.bh) * p.y, st = $('#still');
    if (guide) { // over the live camera the window is shown on the picture, turned the other way
      Object.assign(el.style, { left: (cx - t.w / 2) * 100 + '%', top: (cy - t.h / 2) * 100 + '%', width: t.w * 100 + '%', height: t.h * 100 + '%', transform: r ? `rotate(${-r}rad)` : '' }); el.classList.toggle('full', t.w > .99 && t.h > .99); st.style.cssText = '';
    } else { // a picture that is taken: the window stays put, in the middle, and the picture moves, zooms and turns under it, as under the fingers
      const w = window32(s, 1, ar);
      Object.assign(el.style, { left: (1 - w.w) / 2 * 100 + '%', top: (1 - w.h) / 2 * 100 + '%', width: w.w * 100 + '%', height: w.h * 100 + '%', transform: '' }); el.classList.toggle('full', w.w > .99 && w.h > .99);
      Object.assign(st.style, { translate: 'none', width: Math.max(p.z, zmin) * 100 + '%', height: Math.max(p.z, zmin) * 100 + '%', left: (.5 - cx * Math.max(p.z, zmin)) * 100 + '%', top: (.5 - cy * Math.max(p.z, zmin)) * 100 + '%', transformOrigin: `${cx * 100}% ${cy * 100}%`, transform: r ? `rotate(${r}rad)` : '' });
    }
    $('#zoom [data-z="-1"]').disabled = p.z <= zmin + 1e-6; $('#zoom [data-z="1"]').disabled = p.z >= ZMAX; $('#zoom [data-z="0"]').disabled = p.z === 1 && p.x === .5 && p.y === .5 && !r; const mb = $('#view .js-mirror'); mb.setAttribute('aria-pressed', guide ? mirrored() : !!p.f); mb.title = guide ? 'Mirror kamera' : 'Mirror foto'; mb.setAttribute('aria-label', mb.title); // one mirror button: the camera while taking, the picture once it is taken
  };
  const ZMAX = 3;
  const strip = () => draw($('#c-strip'), frame, ses, shots, { width: Math.min(frame.w, 700), pos });
  // where the middle of the window is, in parts of the picture, and what the picture looks like to it (turn r, zoom z, never below what that turn needs)
  const look = i => { const p = pos[i], s = frame.slots[i], ar = arOf(i), r = p.r || 0, z = Math.max(p.z, minZoom(s, r, ar)), t = turned(s, z, r, ar); return { p, s, ar, r, z, t, cx: t.bw / 2 + (1 - t.bw) * p.x, cy: t.bh / 2 + (1 - t.bh) * p.y }; };
  const clamp01 = q => Math.max(0, Math.min(1, q)), at = (c, m) => m > .99 ? .5 : clamp01((c - m / 2) / (1 - m)); // the position that puts the middle of a box of size m at c
  const move = (i, dx, dy) => { // dx, dy: how far the window goes, in parts of the picture
    const { p, t, r } = look(i), to = (q, d, size) => size > .99 ? q : clamp01(q + d / (1 - size));
    pos[i] = { x: to(p.x, dx, t.bw), y: to(p.y, dy, t.bh), z: p.z, f: p.f, r }; showCrop(); if (shots[i]) strip();
  };
  // zoom and turn, around the middle of the window; the turn is kept to ±180° and the zoom never goes below what the turn needs
  const reframe = (i, { z, r }) => {
    const { p, s, ar, r: r0, cx, cy } = look(i); r = r === undefined ? r0 : Math.atan2(Math.sin(r), Math.cos(r)); z = Math.max(minZoom(s, r, ar), Math.min(ZMAX, z === undefined ? p.z : z));
    const t = turned(s, z, r, ar); pos[i] = { x: at(cx, t.bw), y: at(cy, t.bh), z, f: p.f, r }; showCrop(); if (shots[i]) strip();
  };
  const zoom = (i, to) => reframe(i, { z: to });
  const moved = () => { if (blobs.some(Boolean)) saveDraft().catch(() => {}); };
  // dragging: `grab` gives what to do with every movement in pixels, or nothing when there is nothing to move. A short tap stays a tap.
  const draggable = (el, grab) => el.addEventListener('pointerdown', e => {
    const act = e.isPrimary && grab(e); if (!act) return;
    let x = e.clientX, y = e.clientY, on = false;
    const go = m => {
      if (m.pointerId !== e.pointerId) return;
      if (!on) { if (Math.hypot(m.clientX - x, m.clientY - y) < 6) return; on = true; try { el.setPointerCapture(e.pointerId); } catch {} }
      act(m.clientX - x, m.clientY - y); x = m.clientX; y = m.clientY;
    };
    const end = m => { if (m.pointerId !== e.pointerId) return; el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); if (on) { dragged = performance.now(); moved(); } };
    el.addEventListener('pointermove', go); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  });
  let dragged = -1000, zoomT;
  $('#zoom').addEventListener('click', e => { const d = e.target.closest('button')?.dataset.z; if (!d || !canMove()) return;
    if (+d) zoom(aim, Math.round(pos[aim].z * 5 + +d) / 5); else { pos[aim] = { x: .5, y: .5, z: 1, f: pos[aim].f, r: 0 }; showCrop(); if (shots[aim]) strip(); } moved(); });
  $('#view').addEventListener('wheel', e => { if (!canMove()) return; e.preventDefault(); const m = { x: e.clientX, y: e.clientY }; gesture(aim, m, m, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)), 0); clearTimeout(zoomT); zoomT = setTimeout(moved, 400); }, { passive: false }); // zoom around the pointer
  // The picture follows the fingers. One finger drags it; two fingers drag, zoom and turn it together, around the point between them, so the spot under the fingers stays under the fingers.
  // Picture units: its height is 1 and its width `ar`; one unit is `vh * z` screen pixels; the picture is turned by r around the middle of the window, which is the middle of the view.
  const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const gesture = (i, m0, m1, ks, dr) => {
    const { p, s, ar, r, z, cx, cy } = look(i), v = $('#view'), rc = v.getBoundingClientRect(), vx = rc.left + v.clientLeft + v.clientWidth / 2, vy = rc.top + v.clientTop + v.clientHeight / 2, sc = v.clientHeight * z;
    const [qx, qy] = rot(m0.x - vx, m0.y - vy, -r), px = cx * ar + qx / sc, py = cy + qy / sc; // the spot of the picture under the fingers
    const r2 = Math.atan2(Math.sin(r + dr), Math.cos(r + dr)), z2 = Math.max(minZoom(s, r2, ar), Math.min(ZMAX, z * ks)), sc2 = v.clientHeight * z2, [ux, uy] = rot(m1.x - vx, m1.y - vy, -r2), t = turned(s, z2, r2, ar);
    pos[i] = { x: at((px - ux / sc2) / ar, t.bw), y: at(py - uy / sc2, t.bh), z: z2, f: p.f, r: r2 }; showCrop(); if (shots[i]) strip();
  };
  const hands = new Map(); let hand = null; // the fingers on the picture; hand: the state of a gesture with two
  const mid = () => { const [a, b] = [...hands.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  const apart = () => { const [a, b] = [...hands.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const slant = () => { const [a, b] = [...hands.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };
  const TWIST = 2 * Math.PI / 180; // a pinch that only zooms does not turn by itself: the turn starts after a couple of degrees, then follows the fingers exactly
  const grip = () => { hand = hands.size === 2 ? { m: mid(), d: apart(), a: slant(), tw: 0, used: 0 } : null; for (const f of hands.values()) { f.lx = f.x; f.ly = f.y; } };
  $('#view').addEventListener('pointerdown', e => {
    if (!canMove() || e.target.closest('.bt-tools,button,input') || hands.size >= 2) return;
    hands.set(e.pointerId, { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, on: false }); try { $('#view').setPointerCapture(e.pointerId); } catch {} grip();
  });
  $('#view').addEventListener('pointermove', e => {
    const f = hands.get(e.pointerId); if (!f || !canMove()) return; f.x = e.clientX; f.y = e.clientY;
    if (hands.size === 2) {
      const m = mid(), d = apart(), a = slant(), da = Math.atan2(Math.sin(a - hand.a), Math.cos(a - hand.a));
      hand.tw += da; const to = Math.sign(hand.tw) * Math.max(0, Math.abs(hand.tw) - TWIST);
      gesture(aim, hand.m, m, Math.max(.5, Math.min(2, d / hand.d)), to - hand.used); hand.m = m; hand.d = d; hand.a = a; hand.used = to; f.on = true; return;
    }
    if (!f.on && Math.hypot(f.x - f.lx, f.y - f.ly) < 4) return; // a tap stays a tap
    f.on = true; gesture(aim, { x: f.lx, y: f.ly }, { x: f.x, y: f.y }, 1, 0); f.lx = f.x; f.ly = f.y;
  });
  for (const type of ['pointerup', 'pointercancel']) $('#view').addEventListener(type, e => { const f = hands.get(e.pointerId); if (!f) return; hands.delete(e.pointerId); grip(); if (f.on) { dragged = performance.now(); moved(); } });
  $('#crop').addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || !canMove()) return; e.preventDefault(); move(aim, d[0] * .03, d[1] * .03); moved(); });
  draggable($('#strip'), e => { // in the frame the picture itself follows the finger
    const b = $('#strip').getBoundingClientRect(), k = frame.w / b.width, x = (e.clientX - b.left) * k, y = (e.clientY - b.top) * k, i = frame.slots.findIndex(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
    if (i < 0 || !shots[i] || finishing) return null;
    if (!busy && sel !== i) choose(i);
    return (dx, dy) => { if (!shots[i] || finishing) return; const { s, ar, r, t } = look(i), u = t.w * ar / s.w * k, a = -dx * u, b = -dy * u; move(i, (a * Math.cos(r) + b * Math.sin(r)) / ar, -a * Math.sin(r) + b * Math.cos(r)); }; // the picture follows the finger, whatever its turn
  });
  const showStill = (cv, i) => { const st = $('#still'), c = st.getContext('2d'); st.width = cv.width; st.height = cv.height; c.setTransform(1, 0, 0, 1, 0, 0); if (pos[i]?.f) { c.translate(cv.width, 0); c.scale(-1, 1); } c.drawImage(cv, 0, 0); st.hidden = false; }; // a mirrored picture is drawn mirrored
  const choose = i => { sel = i; picking = false; showStill(shots[i], i); paint(-1); }; // a finished picture, back in the large view to move, zoom or take again
  let hinted = false;
  const paint = now => {
    const full = shots.every(Boolean);
    $('#strip').style.setProperty('--ar', frame.w / frame.h);
    strip();
    $$('.bt-slot').forEach((b, i) => { b.disabled = busy || (!shots[i] && !REMOTE); b.classList.toggle('now', i === (now >= 0 ? now : sel)); });
    $('#go').hidden = busy ? !answer : full; $('#redo').hidden = REMOTE || (!answer && (busy || sel < 0)); $('#cancel').disabled = busy && !answer; $('#set-ic').disabled = busy && !answer; $('#reframe').hidden = busy || shots.some(Boolean); if (!$('#reframe').hidden && !hinted) { hinted = true; const b = $('#reframe'); setTimeout(() => { b.classList.add('tip-on'); setTimeout(() => b.classList.remove('tip-on'), 3500); }, 600); } /* the first time, the icon says what it does */ $('#finish').hidden = busy || !full; $('#gallery').hidden = !REMOTE || busy || !!answer || (full && sel < 0);
    $('#view .bt-tools').hidden = busy && !answer; // during the countdown and the picture: no buttons over the camera
    $('#shutter').hidden = REMOTE ? busy || !!answer || (full && sel < 0) : busy || !!answer || $('#go').hidden; // the shutter is the big button, when the camera is live and a picture can be taken
    $('#next').hidden = !REMOTE || $('#go').hidden || !!answer || busy; if (!answer) $('#go').hidden = true; // remote: going on is the arrow beside the camera buttons, no bar button
    if (REMOTE && (picking || (sel >= 0 && !shots[sel])) && !answer && !busy) $('#next').hidden = true; // remote: camera or gallery are the two round buttons on the camera, no bar button
    $('#go').textContent = answer ? 'Lanjut' : REMOTE ? 'Lanjut' : shots.some(Boolean) ? 'Lanjut foto' : 'Mulai foto'; $('#redo').textContent = REMOTE && !answer ? 'Ulang kamera' : 'Ulang';
    $('#tip').textContent = answer ? `Foto ${now + 1} dari ${shots.length}. Geser atau zoom kalau belum pas.` : busy ? `Foto ${now + 1} dari ${shots.length}` : sel >= 0 ? (REMOTE ? (shots[sel] ? `Foto ${sel + 1}. Ulang foto ini dengan kamera atau pilih dari galeri. Kalau sudah oke, ${full ? 'tekan Selesai' : 'tekan panah hijau untuk lanjut'}.` : `Foto ${sel + 1}: ketuk shutter untuk mulai ambil gambar dari kamera, atau pilih dari galerimu.`) : `Foto ${sel + 1}. Geser, zoom, atau ulang. Shutter untuk foto berikutnya.`) : shots.some(Boolean) ? (REMOTE ? (picking ? `Foto ${shots.findIndex(x => !x) + 1}: ketuk shutter untuk mulai ambil gambar dari kamera, atau pilih dari galerimu.` : 'Ketuk shutter untuk mulai ambil gambar dari kamera, atau pilih dari galerimu.') : 'Ketuk foto di frame untuk mengaturnya, atau tekan shutter untuk foto berikutnya.') : REMOTE ? `${shots.length} foto. Ketuk shutter untuk mulai ambil gambar dari kamera, atau pilih dari galerimu.` : `${shots.length} foto, hitungan ${CD} detik tiap foto. Tekan shutter, lalu lihat ke kamera.`;
    { const t = $('#tip'), m = t.textContent.match(/^(Foto \d+(?: dari \d+)?)[.:]?\s*([\s\S]*)$/); if (m) t.innerHTML = `<span><b class="tip-n">${m[1]}</b> ${esc(m[2].charAt(0).toUpperCase() + m[2].slice(1))}</span>`; } // the picture number stands out, in the pixel letters
    fitView(now >= 0 ? now : sel >= 0 ? sel : shots.findIndex(s => !s)); // last: the bar under the picture has its final height only now
  };
  async function toShoot(f, left, draft) {
    frame = f; busy = timeUp = quit = false; sel = -1; answer = null; until = Date.now() + left;
    blobs = f.slots.map((_, i) => draft?.frame === f.id && draft.shots[i] || null);
    clips = f.slots.map((_, i) => blobs[i] && draft.clips[i] || null); pos = f.slots.map((_, i) => blobs[i] && draft.pos?.[i] || { x: .5, y: .5, z: 1, f: false });
    shots = await Promise.all(blobs.map(b => b && toCanvas(b).catch(() => null)));
    picking = REMOTE && !shots.some(Boolean); // the first picture goes straight to the choice; after that Lanjut comes first
    $$('.bt-slot').forEach(b => b.remove());
    $('#strip').insertAdjacentHTML('beforeend', f.slots.map((s, i) => `<button type="button" class="bt-slot" data-i="${i}" aria-label="Atur foto ${i + 1}" style="left:${s.x / f.w * 100}%;top:${s.y / f.h * 100}%;width:${s.w / f.w * 100}%;height:${s.h / f.h * 100}%"><span>Ulang</span></button>`).join(''));
    showMirror(); $('#still').hidden = true; $('#count').textContent = '';
    show('shoot'); if (shots.every(Boolean)) choose(shots.length - 1); else paint(-1);
    startClock('Waktu foto', until - Date.now(), () => { timeUp = true; if (answer) answer(false); else if (!busy) finish(); }); // a countdown that is already running may still take its picture
    if (stream && live.videoWidth) $('#shot-off').hidden = true; else openCam('shot', live, $('#shot-off'));
  }
  addEventListener('resize', () => { if (screen === 'shoot') fitView(aim); });
  for (const type of ['loadedmetadata', 'resize']) live.addEventListener(type, () => { if (screen === 'shoot') fitView(aim); }); // the camera has its own shape

  /* live photo: every picture also gets a 5 second clip, the 3 seconds of counting down and 2 after it. The clips are then played inside the
     frame and recorded as one video (renderLive). MP4/H.264 where the browser can write it, because iPhones cannot save WebM. */
  const LIVE_MS = 5000;
  // baseline profile first: the simplest to encode, three times as fast as high on a laptop without a video chip
  const VIDEO = ['video/mp4;codecs=avc1.42E028', 'video/mp4;codecs=avc1.4D0028', 'video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp8', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported(t));
  // records a canvas that `paintIt` keeps drawing; stop() gives the Blob
  const record = (cv, paintIt, bits) => {
    let on = true; const parts = [], track = cv.captureStream(30);
    const rec = new MediaRecorder(track, { mimeType: VIDEO, videoBitsPerSecond: bits });
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    const loop = () => { if (on) { paintIt(); requestAnimationFrame(loop); } };
    loop(); rec.start();
    return () => new Promise((ok, no) => { rec.onstop = () => { on = false; track.getTracks().forEach(t => t.stop()); const b = new Blob(parts, { type: VIDEO.split(';')[0] }); b.size ? ok(b) : no(new Error('empty clip')); }; rec.onerror = no; rec.stop(); });
  };
  const even = n => Math.round(n / 2) * 2; // H.264 wants even sizes
  const startClip = () => {
    if (!VIDEO || !live.videoWidth) return null;
    try { const cv = document.createElement('canvas'), k = Math.min(1, 1280 / live.videoWidth); cv.width = even(live.videoWidth * k); cv.height = even(live.videoHeight * k); const c = cv.getContext('2d'); return record(cv, () => { if (stream) c.drawImage(live, 0, 0, cv.width, cv.height); }, 6_000_000); }
    catch (e) { console.error(e); return null; }
  };

  let CD = 5; // seconds of counting before each picture, set in admin mode (config.countdown)
  const setCd = c => { const n = Math.round(Number(c?.countdown)); if (n >= 1 && n <= 10) CD = n; };
  const snap = async i => {
    sel = -1; $('#still').hidden = true; paint(i);
    const cd = CD;
    let stopClip = null;
    if (cd > 3) { for (let n = cd; n > 3; n--) { $('#count').textContent = n; beep(660); await wait(1000); if (!stream) break; } } // the live clip is always the last 3 seconds of counting and 2 after it
    stopClip = startClip();
    for (let n = Math.min(cd, 3); n >= 1; n--) { $('#count').textContent = n; beep(660); await wait(1000); if (!stream) break; }
    $('#count').textContent = '';
    if (!stream || !live.videoWidth) { stopClip?.().catch(() => {}); return false; } // camera pulled out halfway
    const cv = document.createElement('canvas'), vw = live.videoWidth, vh = live.videoHeight, k = Math.min(1, MAXPX / Math.max(vw, vh)); cv.width = Math.round(vw * k); cv.height = Math.round(vh * k); cv.getContext('2d').drawImage(live, 0, 0, cv.width, cv.height); // the whole picture, whatever shape the camera has
    const fl = $('#flash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on'); beep(1320, .18);
    shots[i] = cv; pos[i] = { x: .5, y: .5, z: 1, f: mirrored() }; // taken as it was shown: mirrored when the preview was
    showStill(cv, i); paint(i);
    const shown = wait(LIVE_MS - Math.min(cd, 3) * 1000); clips[i] = null;
    try { blobs[i] = await jpeg(cv, .92); await saveDraft(); } catch { toast('Foto belum tersimpan di perangkat, jangan tutup halaman ini'); }
    await shown;
    try { clips[i] = await stopClip?.() ?? null; await saveDraft(); } catch (e) { console.error(e); } // without a clip the live version shows the still picture
    return true;
  };
  // after every picture the guest decides: keep it and go on, or take it again. The clock keeps running; when it ends, the picture is kept.
  const ask = async i => {
    const again = await new Promise(ok => { answer = ok; paint(i); $('#go').focus({ preventScroll: true }); if (timeUp) ok(false); });
    answer = null; return again && !timeUp;
  };
  const shoot = async list => {
    if (busy || !stream || timeUp) return;
    busy = true; let redoing = -1;
    try {
      for (const i of list) {
        let ok, again; do { ok = await snap(i); if (ok && REMOTE) { redoing = i; break; } again = ok && await ask(i); } while (again); // remote: no keep-or-again question, the picture opens to be set right, and the shutter takes it again
        if (!ok || timeUp || quit || REMOTE) break; // remote: after every picture the guest chooses camera or gallery for the next one, nothing starts by itself
      }
    } finally { busy = false; answer = null; $('#count').textContent = ''; $('#still').hidden = true; }
    picking = REMOTE && redoing < 0 && !shots.every(Boolean); // remote: Lanjut after a picture leads straight to the choice of camera or gallery
    if (quit) return; if (timeUp) finish(); else if (redoing >= 0) choose(redoing); else if (shots.every(Boolean)) choose(list.at(-1)); else paint(-1);
  };
  // remote: pictures from the phone's own gallery instead of the camera. A picture is kept whole, like a camera picture, and can be moved and zoomed in the frame. They fill the empty slots in order, or replace the one picked in the frame. They have no live clip: the live version shows them still.
  $('#gallery').addEventListener('click', () => { if (!busy && !timeUp) $('#photo-file').click(); });
  $('#photo-file').addEventListener('change', async e => {
    const files = [...e.target.files].filter(f => f.type.startsWith('image/')); e.target.value = '';
    if (!files.length || busy || timeUp || !frame) return;
    const slots = sel >= 0 ? [sel] : shots.map((s, i) => s ? -1 : i).filter(i => i >= 0), n = Math.min(files.length, slots.length); let bad = 0;
    busy = true; paint(-1);
    try {
      for (let k = 0; k < n; k++) {
        const i = slots[k];
        try {
          const b = await createImageBitmap(files[k]), m = Math.min(1, MAXPX / Math.max(b.width, b.height)), cv = document.createElement('canvas'); cv.width = Math.round(b.width * m); cv.height = Math.round(b.height * m);
          cv.getContext('2d').drawImage(b, 0, 0, cv.width, cv.height); b.close();
          shots[i] = cv; pos[i] = { x: .5, y: .5, z: 1, f: false }; clips[i] = null; blobs[i] = await jpeg(cv, .92);
        } catch { bad++; }
      }
      await saveDraft().catch(() => toast('Foto belum tersimpan di perangkat, jangan tutup halaman ini'));
    } finally { busy = false; }
    if (bad) toast(bad === n ? 'Fotonya tidak bisa dibuka, coba foto lain' : `${bad} foto tidak bisa dibuka`);
    else if (files.length > n) toast(`Frame ini hanya muat ${slots.length} foto, sisanya tidak dipakai`);
    picking = false; const last = slots.slice(0, n).filter(i => shots[i]).at(-1);
    if (last !== undefined && (sel >= 0 || shots.every(Boolean))) choose(last); else paint(-1);
  });
  $('#go').addEventListener('click', () => { if (answer) answer(false); else if (REMOTE && !busy && !picking) { picking = true; sel = -1; $('#still').hidden = true; paint(-1); } else shoot(shots.map((s, i) => s ? -1 : i).filter(i => i >= 0)); });
  $('#next').addEventListener('click', () => $('#go').click());
  $('#shutter').addEventListener('click', () => { if (!REMOTE) return $('#go').click(); if (busy || timeUp) return; const i = sel >= 0 ? sel : shots.findIndex(s => !s); if (i >= 0) shoot([i]); });
  // the space bar presses the shutter (or the button that stands in for it: Mulai sesi, Pakai frame ini, Lanjut); Enter is Ulang
  addEventListener('keydown', e => {
    const t = e.target, free = !t.closest?.('input, textarea, select, [contenteditable], dialog, [role=dialog]');
    if (e.code === 'Enter' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && free && (t.tagName !== 'BUTTON' || ['go', 'redo', 'shutter', 'next'].includes(t.id))) { // Enter takes the picture again
      const b = screen === 'shoot' && $('#redo'); if (b && !b.hidden && !b.disabled) { e.preventDefault(); b.click(); } return;
    }
    if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable], dialog, [role=dialog]')) return;
    const b = screen === 'ready' ? $('#ready-go') : screen === 'frame' ? $('#use-frame') : screen === 'shoot' ? ['#shutter', '#go', '#next'].map($).find(x => !x.hidden && !x.disabled) : null;
    if (!b || b.disabled) return; e.preventDefault(); b.click();
  });
  $('#redo').addEventListener('click', () => { if (answer) answer(true); else if (sel >= 0) shoot([sel]); });
  $('#strip').addEventListener('click', e => { const b = e.target.closest('.bt-slot'); if (!b || b.disabled || performance.now() - dragged < 300) return; const i = +b.dataset.i; if (e.target.closest('span') && !REMOTE) shoot([i]); else if (shots[i]) choose(i); else if (REMOTE && !busy) { sel = i; picking = false; $('#still').hidden = true; paint(-1); } }); // remote: an empty box is picked to fill it, with the shutter or the gallery

  /* 4 · put it together, hand it to the upload queue */
  // out of time with slots left: the pictures there are fill them
  const filled = (f, pics, pos = []) => { const have = pics.map((p, i) => p ? i : -1).filter(i => i >= 0), from = f.slots.map((_, i) => pics[i] ? i : have[i % have.length]); return { pics: from.map(i => pics[i]), pos: from.map(i => pos[i]) }; };
  // the separate pictures are saved the way they were shown: mirrored when the camera's mirror was on (or the picture was flipped), plain when it was off
  const asShown = async (blob, flip) => { if (!blob || !flip) return blob; const b = await createImageBitmap(blob), cv = document.createElement('canvas'); cv.width = b.width; cv.height = b.height; const c = cv.getContext('2d'); c.translate(cv.width, 0); c.scale(-1, 1); c.drawImage(b, 0, 0); b.close(); return jpeg(cv, .95); };
  const compose = async (f, g, pics, files, vids, pos) => {
    const all = filled(f, pics, pos), cv = draw(document.createElement('canvas'), f, g, all.pics, { pos: all.pos }), strip = await printSize(await jpeg(cv, .93), f);
    const small = document.createElement('canvas'); small.width = 480; small.height = Math.round(480 * f.h / f.w); const c = small.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(cv, 0, 0, small.width, small.height);
    files = await Promise.all(files.map((b, i) => asShown(b, pos?.[i]?.f).catch(() => b)));
    const items = [{ file: 'thumb.jpg', blob: await jpeg(small, .82) }, { file: 'strip.jpg', blob: strip }, ...files.map((blob, i) => blob && { file: `foto-${i + 1}.jpg`, blob }).filter(Boolean)];
    await tx(['drafts', 'queue', 'lives'], 'readwrite', t => {
      items.forEach(x => t.objectStore('queue').add({ sid: g.id, no: g.no, name: g.name, ...x }));
      t.objectStore('lives').put({ id: g.id, no: g.no, name: g.name, frame: f.id, clips: vids, shots: files, pos });
      t.objectStore('drafts').delete(g.id);
    });
    return strip;
  };
  /* The live video is written frame by frame at 30 fps while the clips play; how fast they play is chosen per render (see renderLive). */
  let slowOk = !!window.VideoEncoder, stalls = 0;
  const slowConfig = async (width, height, framerate) => {
    if (!slowOk) return null;
    try {
      if (!window.Mp4Muxer) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/mp4-muxer.js?v=5.2.2'; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('mp4-muxer')); }; document.head.append(s); });
      // in software where possible: fast enough at this pace, and some video chips stall on these tall sizes
      for (const hardwareAcceleration of ['prefer-software', 'no-preference']) for (const codec of ['avc1.42E028', 'avc1.4D0028', 'avc1.640028']) { const c = { codec, width, height, bitrate: 7_000_000, framerate, hardwareAcceleration }; if ((await VideoEncoder.isConfigSupported(c)).supported) return c; }
    } catch (e) { console.error(e); }
    return null;
  };
  // rate: how fast the clips play meanwhile; 0 = nothing plays, go as fast as the machine can
  // how far the live version is, shown under the result while the guest waits: a bar and about how many seconds are left
  // sending: files of this session still being uploaded once its live version is made. The bar stays full until the last one is up, because
  // a bar that is gone while the text still says "1 file lagi" looks like it finished and then went on
  let prog = null, sending = 0;
  const showProg = () => {
    const live = !!prog && prog.name === 'live' && screen === 'done' && ses?.id === prog.id, up = !live && !prog && sending > 0 && screen === 'done';
    const el = $('#prog'), on = live || up; el.hidden = !on; if (!on) return;
    if (up) { el.style.setProperty('--p', '100%'); el.querySelector('i').style.width = '100%'; el.querySelector('.bt-prog-t').textContent = 'Versi live 100% · mengupload ke galeri'; return; }
    const p = Math.max(0, Math.min(1, prog.p)), took = (performance.now() - prog.t0) / 1000, left = p > .08 ? Math.max(1, Math.round(took * (1 - p) / p)) : 0;
    el.style.setProperty('--p', Math.round(p * 100) + '%'); el.querySelector('i').style.width = Math.max(3, p * 100) + '%';
    el.querySelector('.bt-prog-t').textContent = `Versi live ${Math.round(p * 100)}%` + (p >= 1 ? ' · hampir selesai' : left ? ` · ±${left} detik lagi` : ' · menyiapkan…');
  };
  const onProg = p => { if (!prog) return; prog.p = p; if (performance.now() - (prog.shown || 0) > 200 || p >= 1) { prog.shown = performance.now(); showProg(); } };
  const encodeSlow = async (cv, paintAt, config, ms, rate, keyEvery) => {
    const { Muxer, ArrayBufferTarget } = Mp4Muxer, target = new ArrayBufferTarget(), mux = new Muxer({ target, video: { codec: 'avc', width: config.width, height: config.height }, fastStart: 'in-memory' });
    let bad = null, last = performance.now(); const enc = new VideoEncoder({ output: (chunk, meta) => { last = performance.now(); mux.addVideoChunk(chunk, meta); }, error: e => { bad = e; } });
    // frames go to the encoder through ordinary memory: handed over from the graphics chip, the first video after opening the page got stuck
    const copy = document.createElement('canvas'), cc = copy.getContext('2d', { willReadFrequently: true }); copy.width = config.width; copy.height = config.height;
    try {
      enc.configure(config);
      const t0 = performance.now(), deadline = t0 + (rate ? ms / rate + 7000 : 12_000), FPS = config.framerate, total = Math.round(ms / 1000 * FPS);
      for (let i = 0, key = -99; i < total;) {
        if (performance.now() >= deadline) throw new Error('encoder time limit');
        paintAt(i / FPS);
        cc.drawImage(cv, 0, 0); const vf = new VideoFrame(cc.getImageData(0, 0, copy.width, copy.height).data, { format: 'RGBX', codedWidth: copy.width, codedHeight: copy.height, timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) }), keyFrame = i - key >= keyEvery; if (keyFrame) key = i;
        enc.encode(vf, { keyFrame }); vf.close();
        const next = i + 1, sent = performance.now();
        // an encoder may hold on to several frames until it gets more, so the wait for a shorter queue has an end
        do await new Promise(requestAnimationFrame); while (!bad && ((rate && (performance.now() - t0) * rate < next * 1000 / FPS) || (enc.encodeQueueSize > 20 && performance.now() - sent < 400)));
        if (enc.encodeQueueSize > 3 && performance.now() - last > 4000) bad = new Error('encoder stuck');
        if (bad) throw bad;
        i = Math.max(next, Math.floor((performance.now() - t0) * rate * FPS / 1000)); // too slow even so: skip, the clips do not wait
        onProg(.05 + .93 * Math.min(1, i / total));
      }
      await Promise.race([enc.flush(), wait(Math.max(1, deadline - performance.now())).then(() => { throw new Error('encoder time limit'); })]); if (bad) throw bad; mux.finalize();
      return new Blob([target.buffer], { type: 'video/mp4' });
    } catch (e) { slowOk = ++stalls < 2; throw e; } // an encoder sometimes stalls: once more, and after that it is recorded as it plays
    finally { if (enc.state !== 'closed') enc.close(); }
  };
  // the pictures without the frame, one after the other, as one short video that loops like a GIF
  const SLIDE_MS = 800;
  const renderSlides = async job => {
    const pics = await Promise.all(job.shots.filter(Boolean).map(toCanvas)), cv = document.createElement('canvas'), c = cv.getContext('2d');
    // the slideshow is 3:2: a wider picture loses its sides, a taller one its top and bottom (a little more of the bottom, where faces are not)
    const cuts = pics.map(p => { const sw = Math.min(p.width, p.height * RAW), sh = sw / RAW; return [p, (p.width - sw) / 2, (p.height - sh) * (p.height > p.width ? .35 : .5), sw, sh]; });
    cv.height = even(Math.min(1024, ...cuts.map(x => x[4]))); cv.width = even(cv.height * RAW);
    c.imageSmoothingQuality = 'high'; const paintAt = t => c.drawImage(...cuts[Math.min(cuts.length - 1, Math.floor((t * 1000 + 1) / SLIDE_MS))], 0, 0, cv.width, cv.height), ms = pics.length * SLIDE_MS;
    paintAt(0); const config = await slowConfig(cv.width, cv.height, 10); if (config) return encodeSlow(cv, paintAt, config, ms, 0, SLIDE_MS / 100);
    const t0 = performance.now(), stop = record(cv, () => paintAt((performance.now() - t0) / 1000), 7_000_000); await wait(ms); return stop();
  };
  const renderLive = async job => {
    const f = FRAMES.find(x => x.id === job.frame), vids = [], urls = [], pen = document.createElement('div');
    pen.className = 'bt-pen'; document.body.append(pen); // off-screen videos do not play everywhere, so they sit in a 1px corner
    try {
      const pics = await Promise.all(f.slots.map(async (_, i) => {
        if (!job.clips[i]) return job.shots[i] ? toCanvas(job.shots[i]) : null;
        const v = document.createElement('video'); v.muted = v.playsInline = true; v.src = URL.createObjectURL(job.clips[i]); urls.push(v.src); pen.append(v); vids.push(v);
        try {
          await Promise.race([new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('clip')); }), wait(8000).then(() => { throw new Error('clip timeout'); })]);
          return v;
        } catch {
          // The still image is enough to produce a framed live video if an individual clip cannot be decoded.
          v.pause(); v.removeAttribute('src');
          return job.shots[i] ? toCanvas(job.shots[i]) : null;
        }
      }));
      // Smaller canvases keep 30 fps encoding manageable, especially for tall photo strips.
      const cv = document.createElement('canvas'), seam = document.createElement('canvas'), { pics: slots, pos } = filled(f, pics, job.pos), width = f.w > f.h ? 1000 : f.h > 2 * f.w ? 480 : 720, fps = 30;
      const paintAt = t => {
        const loopT = ((t % (LIVE_MS / 1000)) + (LIVE_MS / 1000)) % (LIVE_MS / 1000);
        draw(cv, f, job, slots, { width, t: loopT, pos });
        // Crossfade only the frame animation into its first pose over the final 200 ms.
        // The photo videos are unchanged because both draws use their current frame.
        if (loopT >= 4.8) {
          draw(seam, f, job, slots, { width, t: 0, pos });
          const c = cv.getContext('2d'); c.save(); c.globalAlpha = Math.min(1, (loopT - 4.8) / .15); c.drawImage(seam, 0, 0); c.restore();
        }
      };
      paintAt(0); const config = await slowConfig(cv.width, cv.height, fps);
      // One frame must be drawn within 1/30 s or frames get skipped and the motion judders. A heavy frame on a slow machine therefore plays the
      // clips slower while it is written (the video is still 5 seconds, 30 fps): the time it takes to draw one frame, read back, sets the pace.
      let cost = 0; for (let i = 1; i <= 4; i++) { const a = performance.now(); paintAt(i * .37); cv.getContext('2d').getImageData(0, 0, 1, 1); cost = Math.max(cost, performance.now() - a); }
      const RATE = cost < 24 ? 1 : cost < 48 ? .5 : .25;
      if (config) vids.forEach(v => { v.playbackRate = RATE; });
      await Promise.all(vids.map(v => v.play()));
      if (config) return await encodeSlow(cv, paintAt, config, LIVE_MS, RATE, fps * 2);
      const t0 = performance.now(), stop = record(cv, () => { paintAt((performance.now() - t0) / 1000); onProg(.05 + .93 * Math.min(1, (performance.now() - t0) / LIVE_MS)); }, 7_000_000);
      await wait(LIVE_MS);
      return await stop();
    } finally { vids.forEach(v => { v.pause(); v.removeAttribute('src'); }); urls.forEach(u => URL.revokeObjectURL(u)); pen.remove(); }
  };
  // one at a time, between sessions: it takes about 15 seconds of a busy machine
  let making = false, wentAway = false; const failed = new Map();
  async function makeLives() {
    if (making) return;
    making = true;
    try {
      for (;;) {
        const jobs = (await all('lives')).filter(j => (failed.get(j.id) || 0) < 3), job = jobs.find(j => j.id === ses?.id) || jobs[0];
        if (!job || document.hidden || !['done', 'scan', 'pay', 'ready'].includes(screen)) break;
        // Render the live video first so its wait does not include the slideshow render time.
        const name = !job.liveDone && job.clips.some(Boolean) ? 'live' : !job.slidesDone && !job.slides && job.shots.some(Boolean) ? 'slide' : '';
        if (!name) { await tx(['lives'], 'readwrite', t => t.objectStore('lives').delete(job.id)); continue; }
        let blob = null; wentAway = false; prog = { name, id: job.id, t0: performance.now(), p: 0 }; showProg();
        try { if (name === 'slide') blob = await renderSlides(job); else blob = await renderLive(job); } catch (e) { if (wentAway) continue; console.error(e); if (name === 'slide' && failed.get(job.id) === 1) { failed.delete(job.id); await tx(['lives'], 'readwrite', t => { t.objectStore('lives').put({ ...job, slidesDone: true }); }); continue; }
          failed.set(job.id, (failed.get(job.id) || 0) + 1); await wait(1000); continue; }
        prog = null; showProg();
        if (wentAway) continue; // another tab was in front (the QR was clicked): the browser stopped drawing, so make it again
        failed.delete(job.id);
        await tx(['queue', 'lives'], 'readwrite', t => { if (blob) t.objectStore('queue').add({ sid: job.id, no: job.no, name: job.name, file: `${name}.${blob.type.split('/')[1]}`, blob }); t.objectStore('lives').put({ ...job, [name === 'live' ? 'liveDone' : 'slidesDone']: true }); });
        if (blob && name === 'live' && screen === 'done' && ses?.id === job.id) { const v = $('#result-live'); URL.revokeObjectURL(v.src); v.src = URL.createObjectURL(blob); v.style.setProperty('--ar', frame.w / frame.h); v.hidden = false; $('#result').hidden = true; v.play().catch(() => {}); }
        pump();
      }
    } catch (e) { console.error(e); } finally { making = false; prog = null; showProg(); }
  }
  // sessions this device never finished (browser closed halfway): their pictures are still uploaded once the time is over
  const sweep = async () => {
    for (const d of await all('drafts')) {
      if (d.id === ses?.id || Date.now() < d.until + 15_000) continue;
      const f = FRAMES.find(x => x.id === d.frame), pics = f && await Promise.all(d.shots.map(b => b && toCanvas(b).catch(() => null)));
      if (pics?.some(Boolean)) await compose(f, d, pics, d.shots, d.clips, d.pos); else await tx(['drafts'], 'readwrite', t => { t.objectStore('drafts').delete(d.id); });
    }
  };
  // cancelled: the pictures are dropped and the pass gets its session back
  $('#cancel').addEventListener('click', () => $('#quit').showModal());
  $('#quit-no').addEventListener('click', () => $('#quit').close());
  let quitting = false;
  $('#quit-yes').addEventListener('click', async () => {
    if (quitting || (screen !== 'frame' && screen !== 'shoot')) return;
    if (choosing || finishing) { $('#quit').close(); toast('Sebentar, sesinya sedang diproses. Coba lagi sesaat lagi.'); return; }
    quitting = true; $('#quit').close(); $('#cancel').disabled = true; toast('Membatalkan sesi…'); // the remote asks the server before it changes screen: say it at once, so nobody taps twice
    try {
      const id = ses.id; clearInterval(clockT); quit = true; answer?.(false);
      await tx(['drafts'], 'readwrite', t => { t.objectStore('drafts').delete(id); }).catch(() => {});
      const closed = call('done', { body: { id, empty: true } }).catch(() => {}); // no connection: scanning the pass again continues this session
      if (REMOTE) await closed; // the remote looks at the server for its ticket next: wait until the session is closed there, or it finds it still running and walks back into it (the second cancel)
      toScan(); scanSay('idle', 'Sesi dibatalkan');
    } finally { quitting = false; }
  });
  let finishing = false, resultUrl = '', resultBlob = null, closeT;
  async function finish() {
    if (finishing || screen !== 'shoot') return;
    finishing = true; clearInterval(clockT); $('#finish').disabled = $('#go').disabled = true; $$('.bt-slot').forEach(b => { b.disabled = true; });
    const g = ses, empty = !shots.some(Boolean);
    call('done', { body: { id: g.id, empty } }).catch(() => {});
    try {
      if (empty) { toScan(); seenEmpty(); return; }
      $('#tip').textContent = 'Menyusun fotomu…';
      const strip = await compose(frame, g, shots, blobs, clips, pos);
      stopCam(); $('#clock').hidden = true;
      URL.revokeObjectURL(resultUrl); resultUrl = URL.createObjectURL(strip); resultBlob = strip;
      const img = $('#result'); img.src = resultUrl; img.hidden = false; $('#result-live').hidden = true; img.style.setProperty('--ar', frame.w / frame.h);
      const link = `${location.origin}/galeri#${g.id}`; $('#open-mine').href = link;
      const qr = qrcode(0, 'M'); $('#qr').href = link; qr.addData(link); qr.make(); $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
      if (REMOTE) {
        const t = JSON.parse(store.get('ticket') || 'null');
        $('#mine-hint').textContent = 'Simpan tautan fotomu. Siapa pun yang punya tautan ini bisa membuka fotomu, jadi jangan dibagikan sembarangan.';
        $('#up').textContent = 'Mengupload fotomu…'; show('done'); pump(); makeLives(); $('#close').textContent = 'Selesai'; return; }
      $('#up').textContent = 'Mengupload fotomu…';
      show('done'); pump(); makeLives();
      let s = 120; clearInterval(closeT);
      const tick = () => { $('#close').textContent = `Selesai (${s})`; if (s-- <= 0) closeDone(); };
      closeT = setInterval(tick, 1000); tick();
    } catch (e) { console.error(e); $('#tip').textContent = 'Fotonya gagal disusun. Tekan Selesai untuk coba lagi.'; $('#finish').hidden = false; $('#go').hidden = true; }
    finally { finishing = false; $('#finish').disabled = $('#go').disabled = false; }
  }
  const seenEmpty = () => REMOTE ? toast('Waktu habis sebelum ada foto. Tiketmu belum terpakai, mulai lagi kalau sudah siap.') : scanSay('already', 'Waktu habis sebelum ada foto', 'Sesimu belum terpakai. Scan lagi kalau sudah siap.');
  const closeDone = () => { clearInterval(closeT); if (screen === 'done') toScan(); };
  $('#finish').addEventListener('click', finish); $('#close').addEventListener('click', closeDone);

  /* upload queue */
  let pumping = false, pumpT, problem = '';
  async function pump() {
    if (pumping || !(REMOTE || store.get('token'))) return;
    pumping = true; clearTimeout(pumpT); problem = '';
    const skip = new Set();
    try {
      await ready; await sweep();
      for (;;) {
        const left = await all('queue'); tell(left);
        const x = left.find(i => !skip.has(i.key)); if (!x) break;
        try { await call(`upload?id=${x.sid}&file=${x.file}`, { method: 'PUT', raw: x.blob, ...(REMOTE ? { auth: 'Remote ' + (store.get('key-' + x.sid) || store.get('remote')) } : {}) }); await tx(['queue'], 'readwrite', t => { t.objectStore('queue').delete(x.key); }); }
        catch (e) { problem = e.status ? e.message : 'Internet terputus'; if ([400, 404, 413].includes(e.status)) skip.add(x.key); else break; } // one bad file does not hold up the rest
      }
    } catch (e) { console.error(e); }
    finally { pumping = false; const left = await all('queue').catch(() => []); tell(left); pumpT = setTimeout(pump, left.length ? 15_000 : 60_000); }
  }
  const tell = async left => {
    const todo = (await all('lives').catch(() => [])).filter(j => (failed.get(j.id) || 0) < 3);
    if (screen === 'done' && ses) {
      const mine = left.filter(x => x.sid === ses.id).length;
      const was = sending; sending = mine && !problem && !todo.some(j => j.id === ses.id && !j.liveDone && j.clips.some(Boolean)) ? mine : 0; if (!!was !== !!sending) showProg();
      $('#up').textContent = REMOTE
        ? (mine && problem ? 'Fotomu aman di HP ini dan diupload otomatis begitu tersambung. Jangan tutup halaman ini dulu.' : mine ? `Mengupload fotomu, ${mine} file lagi… Jangan tutup halaman ini dulu.` : todo.some(j => j.id === ses.id) ? 'Foto sudah siap. Versi live sedang dibuat, jangan tutup halaman ini dulu…' : (autoPay ? 'Foto dan versi live sudah siap, dan sudah masuk galeri bersama.' : 'Foto dan versi live sudah siap. Fotomu masuk galeri bersama setelah panitia mengecek pembayaranmu.'))
        : mine && problem ? 'Fotomu aman di sini dan diupload otomatis begitu tersambung. Scan QR-nya sekarang, buka lagi nanti.' : mine ? `Mengupload fotomu, ${mine} file lagi…` : todo.some(j => j.id === ses.id) ? 'Foto sudah siap. Versi live sedang dibuat…' : 'Foto dan versi live sudah siap di HP kamu.';
    }
    if (screen !== 'done' && sending) { sending = 0; showProg(); }
    const n = left.length; $('#open-set').textContent = n && problem ? `Pengaturan · ${n} belum terupload` : 'Pengaturan';
    if ($('#set').open) queueText(n);
  };
  addEventListener('online', pump);

  /* settings */
  const queueText = n => { $('#queue').textContent = n ? `${n} file menunggu upload${problem ? ` (${problem})` : ''}. Dicoba lagi otomatis.` : 'Semua foto di perangkat ini sudah terupload.'; $('#retry').hidden = $('#save').hidden = !n; };
  const openTest = async () => {
    const v = $('#v-test'); $('#test-k').textContent = ''; $('#test-ok').textContent = ''; showMirror();
    if (await openCam('shot', v, $('#test-off'))) { $('#test-k').textContent = `${v.videoWidth} × ${v.videoHeight}`; $('#test-ok').textContent = 'Kamera nyala, siap foto!'; }
  };
  $('#cam-check').addEventListener('click', () => $('#open-set').click());
  $('#set-ic').addEventListener('click', () => $('#open-set').click()); // the booth's settings stay one tap away during a session
  $('#open-set').addEventListener('click', async () => {
    $('#set').showModal(); showMirror(); $('#sessions').innerHTML = ''; $('#staff').hidden = false; $('#staff-err').textContent = '';
    openTest(); queueText((await all('queue').catch(() => [])).length);
  });
  $('#set-x').addEventListener('click', () => $('#set').close());
  $('#set').addEventListener('close', () => { staffKey = ''; $('#skey').value = ''; $('#sessions').innerHTML = ''; if (screen === 'scan') toScan(); else if (REMOTE) stopCam(); else if (screen === 'frame' || screen === 'shoot') { openHere(); if (screen === 'shoot' && frame) showCrop(); } }); // back in a session: the shoot camera again, with the mirror set there // the remote's camera stays off until the session starts
  // flip: the other side of the phone. The list is set back to "Otomatis", because a camera picked there always wins over the side
  $$('.js-flip').forEach(b => b.addEventListener('click', () => {
    if (remoteWanted() && !b.closest('#s-scan') && !b.closest('#v-scan')) return toast('Kamera device: balik kamera dari device kameranya');
    if (busy && !answer) return; // not in the middle of a countdown
    const back = store.get('facing') !== 'environment'; store.set('facing', back ? 'environment' : 'user'); store.set('cam-shot', null); store.set('cam-scan', null); setMirror(!back);
    camList(); openHere();
  }));
  $('#mirror').addEventListener('change', e => setMirror(e.target.checked));
  const flipPic = () => { const p = pos[aim]; pos[aim] = { ...p, x: 1 - p.x, f: !p.f, r: -(p.r || 0) }; showStill(shots[aim], aim); showCrop(); strip(); moved(); }; // mirror this picture; the same part of it stays in the frame
  $$('.js-mirror').forEach(b => b.addEventListener('click', () => { if (b.closest('#view') && canMove()) flipPic(); else { setMirror(!mirrored()); if (screen === 'shoot' && frame) showCrop(); } }));
  $('#retry').addEventListener('click', pump);
  $('#save').addEventListener('click', async () => {
    for (const x of await all('queue')) { const a = document.createElement('a'); a.href = URL.createObjectURL(x.blob); a.download = `${no3(x.no)}_${x.name.replace(/[^\p{L}\p{N}]+/gu, '_')}_${x.file}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); await wait(400); }
  });
  // giving a pass another session asks for the key every time the window is opened: guests stand at this screen
  let staffKey = '';
  const listSessions = ({ sessions }) => {
    $('#staff').hidden = true; $('#staff-err').textContent = '';
    $('#sessions').innerHTML = sessions.map(s => `<li class="arow"><span class="arow-i"><div class="arow-n">${esc(s.name)}</div><div class="arow-m">No. ${no3(s.no)} · ${new Date(s.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })} · ${s.phase === 'over' ? s.files.length ? `${s.files.length} file` : 'tidak ada foto' : 'sedang berjalan'}</div></span>${s.files.length ? `<button type="button" class="pill" data-id="${s.id}" data-del="${esc(s.name)}" aria-label="Hapus foto ${esc(s.name)}">Hapus foto</button>` : ''}</li>`).join('') || '<li class="mg-empty">Belum ada sesi.</li>';
  };
  const staffCall = async opt => { try { listSessions(await call('sessions', { ...opt, auth: 'Bearer ' + staffKey })); } catch (e) { $('#staff-err').textContent = e.status ? e.message : 'Gagal terhubung, coba lagi'; } };
  $('#staff').addEventListener('submit', e => { e.preventDefault(); staffKey = $('#skey').value.trim(); $('#skey').value = ''; staffCall({ method: 'GET' }); });
  $('#sessions').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || (b.dataset.del && !confirm(`Hapus semua foto ${b.dataset.del} dari galeri? Tidak bisa dikembalikan.`))) return; b.disabled = true; staffCall({ method: b.dataset.del ? 'DELETE' : 'POST', body: { id: b.dataset.id } }); });

  /* photobooth remote: pay (s-pay), then start the ticket's one session when ready (s-ready) */
  const rupiah = n => 'Rp' + n.toLocaleString('id-ID');
  const enter = async s => {
    ses = s; store.set('key-' + s.id, store.get('remote'));
    const draft = (await all('drafts').catch(() => [])).find(d => d.id === s.id); // the page was reloaded halfway: go on with the pictures already taken
    if (s.phase === 'photo') toShoot(FRAMES.find(f => f.id === s.frame) || FRAMES[0], s.left, draft); else toFrame(s.left);
  };
  const showReady = t => { $('#ready-no').textContent = `tiket_${t.no}.exe`; $('#ready-t').textContent = `Siap, ${t.name.split(' ')[0]}?`; $('#ready-err').textContent = ''; $('#ready-go').disabled = false; show('ready'); showMirror(); openHere(); };
  let homeRun = 0;
  async function remoteHome() {
    stopCam(); const run = ++homeRun; let t = null, offline = false;
    if (store.get('remote')) {
      try { t = await call('ticket', { method: 'GET' }); } catch (e) { if (e.status === 404) store.set('remote', null); else offline = true; }
    }
    if (run !== homeRun) return;
    const s = t?.session;
    if (s && s.phase !== 'over') return enter(s); // still running: go on with it
    if (offline || (t && t.ok >= 0 && !s?.files.length)) { if (offline) toast('Koneksi gagal, cek internetmu'); return showReady(t || JSON.parse(store.get('ticket') || '{"no":"","name":""}')); }
    $('#had').hidden = !s?.files.length; if (s) $('#had-link').href = '/galeri#' + s.id;
    $('#buy-name').value ||= store.get('name') || ''; $('#buy-phone').value ||= store.get('phone') || '';
    show('pay'); $('#s-pay').scrollTop = 0;
    if (store.get('order')) showOrder(JSON.parse(store.get('order'))); // came back from the payment app
  }
  $('#ready-go').addEventListener('click', async e => {
    const btn = e.currentTarget; btn.disabled = true; $('#ready-err').textContent = '';
    try { await enter(await call('start')); }
    catch (x) { btn.disabled = false; if (x.status === 409 || x.status === 404) { if (x.status === 404) store.set('remote', null); toast(x.message); remoteHome(); } else $('#ready-err').textContent = x.status ? x.message : 'Koneksi gagal, coba lagi'; }
  });
  // proof of payment: any photo or screenshot becomes a JPEG of less than 40 KB, the same as on the RSVP form (app.js)
  let proof = '';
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
  const proofSet = b64 => { proof = b64; const i = $('#buy-img'); i.hidden = !b64; if (b64) i.src = 'data:image/jpeg;base64,' + b64; else i.removeAttribute('src'); $('#buy-pick .lbl').textContent = b64 ? 'Ganti bukti bayar' : 'Upload bukti bayar'; $('#buy-pick').classList.toggle('nudge', !b64); };
  $('#buy-pick').addEventListener('click', () => $('#buy-file').click());
  $('#buy-file').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    $('#buy-err').textContent = '';
    try { proofSet(await proofJpeg(file)); } catch { proofSet(''); $('#buy-err').textContent = 'Gambar tidak bisa dibuka, pakai screenshot atau foto'; }
  });
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('#buy-save').addEventListener('click', async e => {
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const r = await fetch($('#buy-qr').src); if (!r.ok) throw 0;
      const file = new File([await r.blob()], 'qris-photobooth-ikobasik.jpg', { type: 'image/jpeg' });
      if (isIOS && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('QRIS tersimpan'); }
    } catch { toast('Gagal menyimpan QRIS, coba lagi'); }
    btn.disabled = false;
  });
  /* PayKita (config.autoPay): the server makes an order with a QRIS of the exact amount, and this page asks every few seconds whether it is paid.
     The order is kept on this phone, so leaving for the payment app and coming back goes on with it. */
  let autoPay = false, price = 0, orderT, cfgOk;
  const config = new Promise(ok => { cfgOk = ok; });
  const ticketIn = d => { store.set('remote', d.key); store.set('ticket', JSON.stringify({ no: d.no, name: d.name })); proofSet(''); showReady(d); };
  const clearOrder = () => { clearTimeout(orderT); store.set('order', null); $('#buy').classList.remove('paying'); $('#order').hidden = true; $('#order-qr').innerHTML = ''; };
  function showOrder(o) {
    $('#buy').classList.add('paying'); $('#order').hidden = false; $('#buy-err').textContent = '';
    $('#order-sum').textContent = rupiah(o.pay_amount);
    $('#order-note').textContent = o.pay_amount !== o.base ? `Ada tambahan Rp${(o.pay_amount - o.base).toLocaleString('id-ID')} sebagai penanda supaya pembayaranmu dikenali otomatis. Bayar persis nominal ini.` : 'Bayar persis nominal ini supaya pembayaranmu dikenali otomatis.';
    const qr = qrcode(0, 'M'); qr.addData(o.qris); qr.make(); $('#order-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    poll();
  }
  const left = o => { const s = Math.max(0, Math.round((Date.parse(o.expires_at) - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  async function poll() {
    clearTimeout(orderT);
    const o = JSON.parse(store.get('order') || 'null'); if (!o || screen !== 'pay') return;
    let r, d = {};
    try { r = await fetch('/api/booth/order?id=' + encodeURIComponent(o.id), { signal: AbortSignal.timeout(20_000) }); d = await r.json(); } catch {}
    if (store.get('order') !== JSON.stringify(o)) return; // cancelled meanwhile
    if (d.status === 'paid') { clearOrder(); beep(880); toast('Pembayaran diterima!'); return ticketIn(d); }
    if (r?.status === 404 || d.status === 'expired' || d.status === 'cancelled') { clearOrder(); $('#buy-err').textContent = 'Waktu bayarnya habis. Kalau sudah terlanjur bayar, hubungi panitia.'; return; }
    $('#order-st').textContent = `Menunggu pembayaran… sisa ${left(o)}`;
    orderT = setTimeout(poll, document.hidden ? 15_000 : 4000);
  }
  addEventListener('visibilitychange', () => { if (!document.hidden && store.get('order')) poll(); });
  $('#order-x').addEventListener('click', async e => {
    const o = JSON.parse(store.get('order') || 'null'); if (!o || !confirm('Batalkan pembayaran ini? QRIS-nya tidak bisa dipakai lagi. Kalau sudah terlanjur bayar, jangan dibatalkan, tunggu saja di halaman ini.')) return;
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Membatalkan…';
    let r, d = {};
    try { r = await fetch('/api/booth/order/cancel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: o.id }), signal: AbortSignal.timeout(30_000) }); d = await r.json(); } catch {}
    btn.disabled = false; btn.textContent = 'Batal';
    if (d.status === 'paid') { clearOrder(); toast('Pembayaranmu sudah masuk, jadi tidak dibatalkan'); return ticketIn(d); }
    if (r?.ok || r?.status === 404) { clearOrder(); toast('Pembayaran dibatalkan'); return; }
    toast(d.error || 'Gagal membatalkan, cek internetmu lalu coba lagi'); // the QRIS may still work, so the order stays here
  });
  $('#order-save').addEventListener('click', async e => {
    const o = JSON.parse(store.get('order') || 'null'); if (!o) return;
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const qr = qrcode(0, 'M'); qr.addData(o.qris); qr.make();
      const n = qr.getModuleCount(), cell = 12, pad = 4 * cell, size = n * cell + 2 * pad, cv = document.createElement('canvas'); cv.width = size; cv.height = size + 90;
      const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#000';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) c.fillRect(pad + x * cell, pad + y * cell, cell, cell);
      c.font = '700 44px sans-serif'; c.textAlign = 'center'; c.fillText(rupiah(o.pay_amount), size / 2, size + 50);
      const file = new File([await new Promise(ok => cv.toBlob(ok, 'image/png'))], `qris-photobooth-${o.pay_amount}.png`, { type: 'image/png' });
      if (isIOS && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('QRIS tersimpan'); }
    } catch { toast('Gagal menyimpan QRIS, coba lagi'); }
    btn.disabled = false;
  });

  // back to the first design for this visit: the static QRIS, a proof, the AI check and the committee's approval (POST /api/booth/buy)
  const manualPay = () => {
    autoPay = false; $('#buy').classList.remove('auto');
    $('#buy-err').textContent = 'Pembayaran otomatis lagi bermasalah. Bayar ke QRIS di atas, lalu upload bukti bayarnya ya.'; toast('Pembayaran otomatis lagi bermasalah, pakai upload bukti dulu ya');
    $('#buy-qr').scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  // a valid voucher code: nothing to pay, so the button and the form say so (checked on the server a moment after typing stops)
  const goText = () => $('#buy').classList.contains('free') ? 'Mulai gratis' : 'Bayar & mulai';
  let vcT = 0;
  const vcFree = on => { $('#buy').classList.toggle('free', on); $('#buy-vok').hidden = !on; $('#buy-go').textContent = goText(); };
  $('#buy-code').addEventListener('input', () => {
    clearTimeout(vcT); const code = $('#buy-code').value.trim(); vcFree(false); if (!code) return;
    vcT = setTimeout(async () => {
      try {
        const r = await fetch('/api/booth/voucher/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
        const d = await r.json().catch(() => ({}));
        if ($('#buy-code').value.trim() === code) vcFree(r.ok && !!d.ok);
      } catch {}
    }, 450);
  });
  $('#buy').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#buy-name').value.trim().replace(/\s+/g, ' '), phone = $('#buy-phone').value.trim(), err = $('#buy-err');
    if (name.length < 2) { err.textContent = 'Isi nama kamu dulu'; $('#buy-name').focus(); return; }
    if (phone && phone.replace(/\D/g, '').length < 8) { err.textContent = 'Nomor HP belum benar, atau kosongkan saja'; $('#buy-phone').focus(); return; }
    await config;
    const code = $('#buy-code').value.trim();
    if (code) { // a voucher: a free session, nothing to pay
      err.textContent = ''; const btn = $('#buy-go'); btn.disabled = true; btn.textContent = 'Mengecek kode…';
      try {
        const r = await fetch('/api/booth/voucher', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, phone, code }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) err.textContent = d.error || 'Gagal, coba lagi';
        else { store.set('name', name); store.set('phone', phone || null); $('#buy-code').value = ''; ticketIn(d); }
      } catch { err.textContent = 'Koneksi gagal, coba lagi'; }
      btn.disabled = false; btn.textContent = goText(); return;
    }
    if (autoPay) {
      err.textContent = ''; const btn = $('#buy-go'); btn.disabled = true; btn.textContent = 'Menyiapkan QRIS…';
      try {
        const r = await fetch('/api/booth/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, phone }), signal: AbortSignal.timeout(30_000) });
        const d = await r.json().catch(() => ({}));
        if (r.status >= 500) manualPay(); // PayKita is down or slow: pay to the static QRIS and upload the proof instead
        else if (!r.ok) err.textContent = d.error || 'Gagal, coba lagi';
        else { store.set('name', name); store.set('phone', phone || null); const o = { ...d, base: price }; store.set('order', JSON.stringify(o)); showOrder(o); }
      } catch (x) { if (x.name === 'TimeoutError') manualPay(); else err.textContent = 'Koneksi gagal, coba lagi'; }
      btn.disabled = false; btn.textContent = goText(); return;
    }
    if (!proof) { err.textContent = 'Upload bukti bayarnya dulu ya'; return; }
    err.textContent = ''; const btn = $('#buy-go'); btn.disabled = true; btn.textContent = 'Mengecek bukti bayar…';
    try {
      const r = await fetch('/api/booth/buy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, phone, proof }), signal: AbortSignal.timeout(40_000) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { if (data.badProof) proofSet(''); err.textContent = data.error || 'Gagal, coba lagi'; }
      else { store.set('name', name); store.set('phone', phone || null); ticketIn(data); }
    } catch { err.textContent = 'Koneksi gagal, coba lagi'; }
    btn.disabled = false; btn.textContent = goText();
  });
  /* photobooth remote: the picture straight from this phone, before the upload is even done (on an iPhone through the share sheet, so it lands in Photos) */
  $('#copy-mine').addEventListener('click', async () => {
    const link = $('#open-mine').href; let ok = false;
    try { await navigator.clipboard.writeText(link); ok = true; } catch { try { const i = document.createElement('input'); i.value = link; document.body.append(i); i.select(); ok = document.execCommand('copy'); i.remove(); } catch {} }
    toast(ok ? 'Tautan fotomu disalin' : link);
    if (ok) { const b = $('#copy-mine'); b.classList.add('ok'); clearTimeout(b.okT); b.okT = setTimeout(() => b.classList.toggle('ok', false), 1600); } // a tick for a moment
  });
  $('#dl-mine').addEventListener('click', async () => {
    if (!resultBlob) return;
    const f = new File([resultBlob], `IKOBASIK_photobooth_${(ses?.name || JSON.parse(store.get('ticket') || '{}').name || 'foto').replace(/[^\p{L}\p{N}]+/gu, '_')}.${resultBlob.type === 'image/png' ? 'png' : 'jpg'}`, { type: resultBlob.type });
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  });
  if (REMOTE) {
    $('#done-t').textContent = 'Fotomu sudah jadi'; $('#open-mine').hidden = false;
    $('#quit-p').textContent = 'Foto di sesi ini dihapus. Tiketmu masih bisa dipakai lagi.';
    document.title = 'Photobooth remote · IKOBASIK 4.0';
    fetch('/api/config').then(r => r.json()).then(c => {
      $('#buy-code').closest('.field').hidden = c.voucherOn === false; setCd(c); price = c.boothPrice; autoPay = !!c.autoPay; $('#buy').classList.toggle('auto', autoPay);
      $$('.js-price').forEach(el => { el.textContent = c.boothPrice ? rupiah(c.boothPrice) : 'Tutup'; });
      if (!c.boothPrice) { $('#buy-go').disabled = true; $('#buy-err').textContent = 'Photobooth remote sedang tutup.'; }
    }).catch(() => {}).finally(cfgOk);
  } else fetch('/api/config').then(r => r.json()).then(setCd).catch(() => {});

  /* sound: a short beep; browsers allow it after the first tap on the page */
  let ac; addEventListener('pointerdown', () => { try { ac ??= new AudioContext(); ac.resume(); } catch {} });
  function beep(hz, len = .09) { if (ac?.state !== 'running') return; const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = hz; g.gain.setValueAtTime(.06, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + len); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + len); }

  /* start */
  $('#login').addEventListener('submit', async e => {
    e.preventDefault(); const k = $('#key').value.trim(), code = $('#pair').value.replace(/\D/g, ''), err = $('#login-err');
    if (!k && !code) { err.textContent = 'Isi kode pairing dulu'; return; }
    err.textContent = '';
    try { store.set('token', (k ? await call('login', { auth: 'Bearer ' + k }) : await call('pair', { body: { code }, auth: '' })).token); $('#key').value = $('#pair').value = ''; toScan(); }
    catch (x) { err.textContent = x.status ? x.message : 'Gagal terhubung, coba lagi'; }
  });
  $('#pair').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 6); e.target.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d; });
  addEventListener('beforeunload', e => { if (screen === 'shoot' || screen === 'frame') e.preventDefault(); });
  ready.then(async () => {
    stayAwake();
    if (REMOTE) return toScan();
    if (!store.get('token')) try { store.set('token', (await call('login', { auth: 'Bearer -' })).token); } catch { return show('login'); } // only the local dev server lets anyone in
    toScan(); controllerLoop(); cameraLoop();
    if (store.get('camera-room') && store.get('camera-secret')) showCameraQr(store.get('camera-room'), store.get('camera-secret'));
  });
})();
