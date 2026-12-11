/* IKOBASIK photobooth · frames. Each frame: size, photo slots { x, y, w, h, r (corner radius) }, base() drawn under the photos, over() on top.
   Two print sizes: strips of 2 × 6 inch (1000 × 3000) and 4R, 4 × 6 inch (1200 × 1800). Optional, and moving in the live version: under(c, t) below the
   photos, anim(c, t) and the `sparks` above them; t is in seconds, null in a still picture.
   The number of slots is the number of pictures. `g` is the guest: { no }; their name is not on the frames. */
(() => {
  const INK = '#16131C', PINK = '#FF3EA5', ICE = '#A8E9FF', LAV = '#C9B8FF', ROSE = '#FFB8E1', LIME = '#D8FFB0';
  const D = 'Unbounded, sans-serif', B = '"Space Grotesk", sans-serif', P = 'Silkscreen, monospace';
  const DATE = '18.12.2026';
  const no3 = g => String(g.no).padStart(3, '0');
  const sky = new Image(); sky.src = 'assets/sky.jpg'; const night = new Image(); night.src = 'assets/night-sky.webp'; const jeans = new Image(); jeans.src = 'assets/denim.webp'; // photo: Second Breakfast on Unsplash
  const fonts = Promise.all([sky.decode().catch(() => {}), night.decode().catch(() => {}), jeans.decode().catch(() => {}), ...['900 40px Unbounded', '700 40px Unbounded', '500 40px "Space Grotesk"', '700 40px "Space Grotesk"', '40px Silkscreen', '40px Pacifico'].map(f => document.fonts.load(f).catch(() => {}))]);

  /* drawing helpers */
  const box = (c, x, y, w, h, fill, r = 0, line = 0, stroke = INK) => {
    c.beginPath(); c.roundRect(x, y, w, h, r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (line) { c.lineWidth = line; c.strokeStyle = stroke; c.stroke(); }
  };
  const lin = (c, x0, y0, x1, y1, ...stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  // one line of text that shrinks to fit `max`
  let words = null; // while the right one of two strips is drawn: what it says instead (see RIGHT)
  const say = s => words?.[s] ?? s;
  let side = 0, paired = false; // side is 1 while the right one of two strips is drawn; paired while either is
  const text = (c, s, x, y, { size, font = B, weight = 500, color = INK, align = 'left', max = 0, gap = 0 }) => {
    s = say(s); c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillStyle = color; c.letterSpacing = gap + 'px';
    c.font = `${weight} ${size}px ${font}`;
    const w = c.measureText(s).width;
    if (max && w > max) c.font = `${weight} ${size * max / w}px ${font}`;
    c.fillText(s, x, y); c.letterSpacing = '0px';
  };
  const chrome = (c, s, x, y, size, { align = 'center', max = 0, shadow = PINK } = {}) => {
    s = say(s);
    c.save(); c.textAlign = align; c.textBaseline = 'alphabetic'; c.lineJoin = 'round'; c.font = `900 ${size}px ${D}`;
    const w = c.measureText(s).width;
    if (max && w > max) { size *= max / w; c.font = `900 ${size}px ${D}`; }
    const k = size / 100;
    c.lineWidth = 8 * k; c.strokeStyle = shadow; c.fillStyle = shadow; c.strokeText(s, x + 6 * k, y + 8 * k); c.fillText(s, x + 6 * k, y + 8 * k);
    c.strokeStyle = INK; c.strokeText(s, x, y);
    const g = c.createLinearGradient(0, y - size * .74, 0, y);
    [[0, '#fff'], [.18, ICE], [.4, '#C7CEDB'], [.49, '#8C93A3'], [.53, ROSE], [.62, '#fff'], [.8, LAV], [1, LIME]].forEach(([p, q]) => g.addColorStop(p, q));
    c.fillStyle = g; c.fillText(s, x, y); c.restore();
  };
  // chrome words on a gentle arch (centre at x, top of the arch at y), with a short motion trail to the left
  const arch = (c, s, x, y, size, { max = 800, bend = 1400, trail = 6 } = {}) => {
    s = say(s); c.save(); c.font = `900 ${size}px ${D}`; let w = c.measureText(s).width; if (w > max) { size *= max / w; c.font = `900 ${size}px ${D}`; w = max; }
    const widths = [...s].map(ch => c.measureText(ch).width), all = widths.reduce((a, b) => a + b, 0); c.restore();
    const W = Math.ceil(w + size * 2), H = Math.ceil(size * 2.2), cv = document.createElement('canvas'); cv.width = W; cv.height = H; const m = cv.getContext('2d');
    let a = -all / 2 / bend; [...s].forEach((ch, i) => { const k = widths[i] / bend; a += k / 2; m.save(); m.translate(W / 2 + Math.sin(a) * bend, size * 1.15 + bend - Math.cos(a) * bend); m.rotate(a); chrome(m, ch, 0, 0, size); m.restore(); a += k / 2; });
    const left = x - W / 2, top = y - size * 1.15;
    return { size, paint: c => { c.save(); for (let k = trail; k > 0; k--) { c.globalAlpha = .22 * (1 - k / (trail + 1)); c.drawImage(cv, left - k * size * .07, top); } c.globalAlpha = 1; c.drawImage(cv, left, top); c.restore(); } };
  };
  const star = (c, x, y, r, fill = '#fff', line = 0) => {
    c.beginPath(); c.moveTo(x, y - r);
    for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) c.quadraticCurveTo(x, y, x + a * r, y + b * r);
    c.closePath(); if (line) { c.lineWidth = line; c.lineJoin = 'round'; c.strokeStyle = INK; c.stroke(); } c.fillStyle = fill; c.fill();
  };
  // pixel art: one character per pixel, looked up in `key`
  const pix = (c, rows, x, y, s, key) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (key[ch]) { c.fillStyle = key[ch]; c.fillRect(x + i * s, y + j * s, s + .7, s + .7); } }));
  const CURSOR = ['#', '##', '#o#', '#oo#', '#ooo#', '#oooo#', '#ooooo#', '#oooooo#', '#ooooo##', '#oo#oo#', '#o# #oo#', '##  #oo#', '     ##'];
  const HEART = [' ## ## ', '#oo#oo#', '#ooooo#', '#ooooo#', ' #ooo# ', '  #o#  ', '   #   '];
  const CAT = ['#         #', '##       ##', '#o#######o#', '#ooooooooo#', '#o#ooooo#o#', '#o#ooooo#o#', '#*ooo#ooo*#', '#oooo#oooo#', ' #ooooooo# ', '  #######  '];
  const FOLDER = [' ####      ', '#oooo##### ', '#ooooooooo#', '###########', '#ooooooooo#', '#ooooooooo#', '#ooooooooo#', '###########'];
  const DISK = ['##########', '#o######o#', '#o######o#', '#oooooooo#', '#oooooooo#', '#o******o#', '#o******o#', '#o******o#', '##########'];
  const bars = (c, x, y, w, h, color = INK) => { c.fillStyle = color; for (let i = 0, p = x; p < x + w - 8; i++) { const t = [3, 6, 3, 9, 4, 3, 7][i % 7]; c.fillRect(p, y, t, h); p += t + [4, 3, 6, 3][i % 4]; } };
  // raised or sunken edge of a 2000s interface
  const bevel = (c, x, y, w, h, t = 4, up = true, lo = '#6F7688', hi = '#fff') => {
    const a = up ? hi : lo, b = up ? lo : hi;
    c.fillStyle = a; c.fillRect(x, y, w, t); c.fillRect(x, y, t, h);
    c.fillStyle = b; c.fillRect(x, y + h - t, w, t); c.fillRect(x + w - t, y, t, h);
  };
  const winButtons = (c, right, y, s) => ['x', 'o', '_'].forEach((k, i) => {
    const x = right - (i + 1) * (s + 6); c.fillStyle = '#D5DAE5'; c.fillRect(x, y, s, s); bevel(c, x, y, s, s, 3);
    c.strokeStyle = INK; c.lineWidth = 4; c.beginPath(); const p = s * .3;
    if (k === 'x') { c.moveTo(x + p, y + p); c.lineTo(x + s - p, y + s - p); c.moveTo(x + s - p, y + p); c.lineTo(x + p, y + s - p); } else if (k === 'o') c.rect(x + p, y + p, s - 2 * p, s - 2 * p); else { c.moveTo(x + p, y + s - p); c.lineTo(x + s - p, y + s - p); }
    c.stroke();
  });
  // window around a slot: 10px edge, title bar of `bar` px
  const win = (c, s, title, bar, colors) => {
    const x = s.x - 12, y = s.y - bar - 12, w = s.w + 24, h = s.h + bar + 24;
    c.fillStyle = 'rgba(22,19,28,.32)'; c.fillRect(x + 12, y + 14, w, h);
    c.fillStyle = '#D5DAE5'; c.fillRect(x, y, w, h); bevel(c, x, y, w, h);
    c.fillStyle = lin(c, x, 0, x + w, 0, ...colors); c.fillRect(x + 8, y + 8, w - 16, bar - 4);
    text(c, title, x + 20, y + bar - 9, { size: 24, font: P, color: '#fff' });
    winButtons(c, x + w - 10, y + 11, bar - 10);
  };
  // real denim: the photo in tiles, every other one mirrored so the joins do not show, darker towards the edges
  const denimBg = (c, w, h) => {
    c.fillStyle = '#4B78B8'; c.fillRect(0, 0, w, h);
    if (jeans.naturalWidth) for (let y = 0, j = 0; y < h; y += 800, j++) for (let x = 0, i = 0; x < w; x += 600, i++) { c.save(); c.translate(x + (i % 2) * 600, y + (j % 2) * 800); c.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1); c.drawImage(jeans, 0, 0, 600, 800); c.restore(); }
    c.fillStyle = lin(c, 0, 0, w, 0, 'rgba(10,25,70,.38)', 'rgba(10,25,70,0)', 'rgba(255,255,255,.06)', 'rgba(10,25,70,0)', 'rgba(10,25,70,.38)'); c.fillRect(0, 0, w, h);
  };
  const cover = (c, img, x, y, w, h) => {
    const iw = img.videoWidth || img.naturalWidth || img.width, ih = img.videoHeight || img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k;
    c.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  };

  const grid = (cols, rows, x, y, w, h, gx, gy, r = 0) => Array.from({ length: cols * rows }, (_, i) => ({ x: x + (i % cols) * (w + gx), y: y + Math.floor(i / cols) * (h + gy), w, h, r }));

  const tau = Math.PI * 2;
  /* bling: gems, glitter and sparkles. Positions come from a seeded random, so a frame looks the same every time it is drawn. */
  const rng = seed => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const gem = (c, x, y, r, [hi, mid, lo]) => {
    const g = c.createRadialGradient(x - r * .3, y - r * .4, r * .1, x, y, r); g.addColorStop(0, '#fff'); g.addColorStop(.3, hi); g.addColorStop(.7, mid); g.addColorStop(1, lo);
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = g; c.fill();
    const P = (a, k) => [x + Math.cos(a) * r * k, y + Math.sin(a) * r * k];
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + .39; c.beginPath(); c.moveTo(...P(a, .5)); c.lineTo(...P(a + .39, .96)); c.lineTo(...P(a + .785, .5)); c.closePath(); c.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,.6)' : i % 3 === 1 ? 'rgba(255,255,255,.12)' : 'rgba(40,0,50,.16)'; c.fill(); }
    c.beginPath(); for (let i = 0; i < 8; i++) c.lineTo(...P(i * Math.PI / 4 + .39, .5)); c.closePath(); c.fillStyle = 'rgba(255,255,255,.42)'; c.fill();
  };
  const CRYSTAL = ['#F3FAFF', '#C3D4EE', '#7C8BB4'], RUBY = ['#FFC1E4', '#FF3EA5', '#A0005F'], AQUA = ['#D3F8FF', '#4FCBF0', '#14709E'], GRAPE = ['#E7DCFF', '#9A7BFF', '#4B2BB0'];
  // a row of gems all the way round a slot
  const studs = (c, s, pad, step, r, kinds) => {
    const x = s.x - pad, y = s.y - pad, w = s.w + pad * 2, h = s.h + pad * 2, nx = Math.round(w / step), ny = Math.round(h / step); let k = 0;
    for (let i = 0; i < nx; i++) gem(c, x + w * i / nx, y, r, kinds[k++ % kinds.length]);
    for (let i = 0; i < ny; i++) gem(c, x + w, y + h * i / ny, r, kinds[k++ % kinds.length]);
    for (let i = 0; i < nx; i++) gem(c, x + w - w * i / nx, y + h, r, kinds[k++ % kinds.length]);
    for (let i = 0; i < ny; i++) gem(c, x, y + h - h * i / ny, r, kinds[k++ % kinds.length]);
  };
  const glitter = (c, w, h, n, colors, seed, size = 5) => {
    const R = rng(seed);
    for (let i = 0; i < n; i++) { const s = 1.5 + R() * size; c.save(); c.translate(R() * w, R() * h); c.rotate(R() * 3); c.globalAlpha = .35 + R() * .65; c.fillStyle = colors[Math.floor(R() * colors.length)]; c.fillRect(-s / 2, -s / 2, s, s); c.restore(); }
  };
  // sparkles [x, y, size]: each swells and fades on its own beat, all beats fit the 5 seconds of a live video. t = null is the still picture.
  const sparkle = (c, list, t) => list.forEach(([x, y, r], i) => {
    const beat = [1.25, 5 / 3, 1, 2.5][i % 4], k = t === null ? [.62, .42, .55, .34][i % 4] : Math.max(0, Math.sin(Math.PI * 2 * (t / beat + i * .37))) ** 1.5;
    if (k < .05) return;
    put(c, sprite('spark', 256, 256, m => { const g = m.createRadialGradient(0, 0, 0, 0, 0, 102); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(.3, 'rgba(255,255,255,.3)'); g.addColorStop(1, 'rgba(255,255,255,0)'); m.fillStyle = g; m.fillRect(-128, -128, 256, 256); star(m, 0, 0, 128); m.rotate(Math.PI / 4); star(m, 0, 0, 54); }), x, y, 2 * r * k);
  });
  const heart = (c, x, y, s) => { c.beginPath(); c.moveTo(x, y + s * .9); c.bezierCurveTo(x - s * 1.5, y - s * .1, x - s * .8, y - s * 1.2, x, y - s * .4); c.bezierCurveTo(x + s * .8, y - s * 1.2, x + s * 1.5, y - s * .1, x, y + s * .9); c.closePath(); };
  const gemHeart = (c, x, y, s, kinds) => {
    heart(c, x, y, s * 1.16); c.fillStyle = INK; c.fill(); heart(c, x, y, s); const p = s / 4.2; c.save(); c.clip(); c.fillStyle = kinds[0][2]; c.fillRect(x - s * 2, y - s * 2, s * 4, s * 4);
    for (let j = -6; j < 6; j++) for (let i = -6; i < 7; i++) gem(c, x + (i + (j & 1) / 2) * p, y + j * p * .88, p * .52, kinds[(i + j + 24) % kinds.length]); c.restore();
  };
  const butterfly = (c, x, y, s, rot, t, [a, b, d], shift = 0) => {
    const flap = t === null ? 1 : .62 + .38 * Math.cos(tau * (t / (5 / 6) + x / 400 + shift)), k = s / 100;
    const wing = sprite('wing' + b, 280, 280, m => {
      m.lineJoin = 'round'; m.translate(-130, 20); m.scale(1.2, 1.2);
      const up = new Path2D('M4 -6 C18 -70 78 -112 108 -84 C128 -62 98 -8 6 6Z'), low = new Path2D('M5 4 C60 2 88 34 74 66 C60 96 18 72 4 14Z');
      for (const p of [up, low]) { m.lineWidth = 12; m.strokeStyle = INK; m.stroke(p); }
      m.fillStyle = lin(m, 0, 20, 105, -90, d, b, a, '#fff'); m.fill(up); m.fillStyle = lin(m, 0, 0, 75, 80, d, a, b); m.fill(low);
      m.strokeStyle = 'rgba(255,255,255,.75)'; m.lineWidth = 3; m.stroke(new Path2D('M8 -4 C40 -40 70 -66 96 -74 M10 0 C46 -22 76 -34 100 -48 M10 10 C34 24 52 40 62 62'));
      for (const [gx, gy, r] of [[92, -78, 9], [74, -52, 6], [58, 56, 8], [40, 34, 5]]) gem(m, gx, gy, r, CRYSTAL);
    });
    c.save(); c.translate(x, y); c.rotate(rot);
    for (const m of [-1, 1]) { c.save(); c.scale(m * flap * k / 1.2, k / 1.2); c.drawImage(wing, -10, -160); c.restore(); }
    c.lineCap = 'round'; c.strokeStyle = INK; c.lineWidth = s * .13; c.beginPath(); c.moveTo(0, -s * .22); c.lineTo(0, s * .42); c.stroke();
    c.lineWidth = s * .035; c.beginPath(); c.moveTo(0, -s * .2); c.quadraticCurveTo(-s * .05, -s * .6, -s * .25, -s * .7); c.moveTo(0, -s * .2); c.quadraticCurveTo(s * .05, -s * .6, s * .25, -s * .7); c.stroke(); c.restore();
  };
  const once = make => { let cv; return () => cv ??= make(); };
  /* the CDs: four kinds, so a strip never shows the same disc twice. Silver with a white label, black and scratched, a gold CD-R written on by hand, a printed one in soft bands. */
  const DISCS = ['silver', 'dark', 'gold', 'print'], discs = {};
  const disc = kind => discs[kind] ??= (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 560; const c = cv.getContext('2d'); c.translate(280, 280);
    const T = rng(97 + kind.length * 31), circle = (r, fill, line = 0, color = INK) => { c.beginPath(); c.arc(0, 0, r, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.lineWidth = line; c.strokeStyle = color; c.stroke(); } };
    const ring = (words, r, size, color, font = P) => { c.save(); c.font = `${size}px ${font}`; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; const k = tau / c.measureText(words).width; let a = -Math.PI / 2; for (const ch of words) { const w = c.measureText(ch).width * k; a += w / 2; c.save(); c.rotate(a + Math.PI / 2); c.fillText(ch, 0, -r); c.restore(); a += w / 2; } c.restore(); };
    const sheen = (stops, alpha) => { const g = c.createConicGradient(T() * 6, 0, 0); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); c.save(); c.globalAlpha = alpha; circle(272, g); c.restore(); };
    const dark = kind === 'dark';
    // the shiny side
    if (dark) { const g = c.createRadialGradient(0, 0, 60, 0, 0, 274); g.addColorStop(0, '#2A2550'); g.addColorStop(1, '#0C0A1C'); circle(274, g); sheen(['#0C0A1C', '#5B3FA8', '#0C0A1C', '#1E6E8C', '#0C0A1C', '#7A2B6E', '#0C0A1C'], .55); }
    else if (kind === 'gold') { const g = c.createRadialGradient(0, 0, 60, 0, 0, 274); g.addColorStop(0, '#F8E7AE'); g.addColorStop(1, '#C99A3E'); circle(274, g); sheen(['#fff', '#B8E0A0', '#F4D27A', '#fff', '#E0B860', '#A8D8C0', '#fff'], .45); }
    else sheen(['#F4F6FA', '#C7CEDB', '#BFE6F5', '#E6DDF7', '#F4F6FA', '#9FB0C8', '#F7E6F0', '#DDE4F0', '#F4F6FA'], 1);
    c.lineWidth = 1; c.strokeStyle = dark ? 'rgba(255,255,255,.07)' : 'rgba(60,70,110,.14)'; for (let r = 70; r < 266; r += 5) { c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); }
    if (kind === 'print') { // printed face: soft bands and dots, words round the edge
      [[272, '#C9D6F2'], [226, '#E6DDF7'], [180, '#FFE3EF'], [134, '#F7F9FD']].forEach(([r, k]) => circle(r, k, 3, 'rgba(42,35,80,.35)'));
      c.fillStyle = 'rgba(42,35,80,.22)'; for (let r = 150; r < 176; r += 9) for (let a = 0; a < tau; a += 10 / r) { c.beginPath(); c.arc(Math.cos(a) * r, Math.sin(a) * r, 1.6, 0, 7); c.fill(); }
      ring("SEVEN YEARS LATER * CLASS OF 2019 * IKOM FISIP UNTAN * ", 248, 22, '#2A2350'); ring("TRACK 01  TRACK 02  TRACK 03  TRACK 04  ", 203, 16, 'rgba(42,35,80,.7)');
      text(c, "'19", 0, -78, { size: 40, font: D, weight: 900, color: '#2A2350', align: 'center' });
    } else if (kind === 'silver') { // a plain white label, like a real album
      circle(150, '#F7F9FD', 3, 'rgba(42,35,80,.5)'); circle(124, null, 1.5, 'rgba(42,35,80,.3)');
      ring("IKOM FISIP UNTAN * CLASS OF 2019 * ", 137, 17, '#2A2350');
      text(c, "HITS OF '19", 0, -82, { size: 26, font: D, weight: 900, color: '#2A2350', align: 'center' }); text(c, 'Vol. 4.0', 0, 96, { size: 18, font: P, color: '#6C7393', align: 'center' });
    } else if (dark) { // black label with silver words
      circle(150, '#15122A', 3, 'rgba(200,210,235,.4)'); circle(140, null, 2, LIME);
      ring("SIDE B * SEVEN YEARS LATER * ", 122, 18, '#C7CEDB');
      text(c, "IKOM '19", 0, -78, { size: 24, font: D, weight: 900, color: '#E8EDF6', align: 'center' });
    } else { // gold CD-R, no label: written on with a marker
      c.save(); c.rotate(-.18); text(c, "ikom '19 mix", 0, -168, { size: 44, font: SCRIPT, color: '#1B1840', align: 'center' }); text(c, 'vol. 4', 40, 196, { size: 34, font: SCRIPT, color: '#1B1840', align: 'center' }); c.restore();
    }
    if (dark || kind === 'gold') { // scratches: short bright arcs and a few straight lines
      c.lineCap = 'round'; for (let i = 0; i < (dark ? 26 : 14); i++) { const r = 70 + T() * 196, a = T() * tau; c.strokeStyle = dark ? `rgba(220,225,255,${.18 + T() * .3})` : `rgba(90,60,10,${.15 + T() * .2})`; c.lineWidth = .8 + T() * 1.4; c.beginPath(); c.arc(0, 0, r, a, a + .08 + T() * .4); c.stroke(); }
      for (let i = 0; i < (dark ? 6 : 3); i++) { const a = T() * tau, r = 90 + T() * 160, l = 30 + T() * 90, x = Math.cos(a) * r, y = Math.sin(a) * r, d = T() * tau; c.strokeStyle = dark ? 'rgba(230,235,255,.35)' : 'rgba(90,60,10,.25)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(d) * l, y + Math.sin(d) * l); c.stroke(); }
    }
    // a rim with a bevel, the clear middle and the hole
    circle(266, null, 3, dark ? 'rgba(255,255,255,.25)' : 'rgba(255,255,255,.85)'); circle(274, null, 6);
    circle(62, dark ? 'rgba(70,70,100,.92)' : 'rgba(236,243,255,.88)', 4); circle(44, null, 2, dark ? 'rgba(255,255,255,.2)' : 'rgba(60,70,110,.35)');
    circle(24, '#2A2350', 4); return cv;
  })();
  const glint = once(() => { // two streaks of light on the shiny part; they stay where they are while the disc turns
    const cv = document.createElement('canvas'); cv.width = cv.height = 560; const c = cv.getContext('2d'); c.translate(280, 280);
    const g = c.createConicGradient(-.4, 0, 0); [[0, 0], [.07, .9], [.14, 0], [.5, 0], [.56, .7], [.62, 0], [1, 0]].forEach(([p, a]) => g.addColorStop(p, `rgba(255,255,255,${a})`));
    c.beginPath(); c.arc(0, 0, 266, 0, 7); c.arc(0, 0, 64, 0, 7, true); c.fillStyle = g; c.fill(); return cv;
  });
  /* moving parts. Everything that is redrawn for every video frame comes from a small canvas that is painted once (sprite), which keeps a modest laptop smooth.
     All movements fit the 5 seconds of a live video, so it loops without a jump. */
  const sprites = {};
  const sprite = (key, w, h, paint) => sprites[key] ??= (() => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'); x.translate(w / 2, h / 2); paint(x); return cv; })();
  const put = (c, img, x, y, w, { rot = 0, sx = 1, sy = 1, a = 1 } = {}) => { const h = w * img.height / img.width; c.save(); c.globalAlpha *= a; c.translate(x, y); if (rot) c.rotate(rot); c.scale(sx, sy); c.drawImage(img, -w / 2, -h / 2, w, h); c.restore(); };
  const wave = (t, beat, shift = 0) => t === null ? 0 : Math.sin(tau * (t / beat + shift));
  const px = {}; // the pixel cat, heart and star of the invitation: the same drawings, taken from styles.css
  const loadPx = Promise.all([['walk', 640, 220], ['heart', 100, 100], ['star', 60, 60]].map(async ([k, w, h]) => {
    const m = /url\((["']?)(data:.*)\1\)/s.exec(getComputedStyle(document.documentElement).getPropertyValue('--px-' + k)); if (!m) return;
    const i = new Image(); i.src = m[2].replace('viewBox=', `width='${w}' height='${h}' viewBox=`); await i.decode(); px[k] = i;
  })).catch(() => {});
  // the cat walks from x0 to x1 and back with its feet on y, and says meow on the way
  const walker = (c, x, y, h, kind, t, shift = 0) => {
    const ph = t === null ? .6 : tau * (t / (5 / 6) + shift), sw = Math.sin(ph), bob = t === null ? 0 : Math.abs(Math.cos(ph)) * 2.4;
    const parts = [], shape = (d, fill) => parts.push([new Path2D(d), fill]), limb = (x0, y0, x1, y1, w, fill) => parts.push([new Path2D(`M${x0} ${y0} L${x1} ${y1}`), fill, w]), ball = (cx, cy, r, fill) => { const p = new Path2D(); p.arc(cx, cy, r, 0, 7); parts.push([p, fill]); };
    const skin = { toga: '#E8B08A', press: '#C98B5E', pr: '#D9A07A' }[kind], legs = kind === 'pr' ? '#1B2340' : kind === 'toga' ? '#2A2350' : '#3B5B9A';
    limb(-4, -34, -4 + 10 * sw, -2, 8, legs); limb(4, -34, 4 - 10 * sw, -2, 8, legs);
    limb(-4 + 10 * sw, -2, 2 + 10 * sw, -2, 7, INK); limb(4 - 10 * sw, -2, 10 - 10 * sw, -2, 7, INK); // shoes
    limb(-2, -60, -8 - 8 * sw, -40, 7, kind === 'toga' ? '#1B1840' : kind === 'pr' ? '#22305C' : '#F4F6FA'); // the arm behind swings
    if (kind === 'toga') {
      shape('M-12 -66 L12 -66 L19 -24 L-19 -24Z', '#1B1840'); limb(-4, -64, -7, -34, 4, PINK); limb(4, -64, 7, -34, 4, PINK);
      ball(1, -78, 11, skin); shape('M-11 -80 C-12 -92 12 -94 12 -82 L6 -86 L-8 -84Z', '#2A2016');
      shape('M-20 -91 L1 -98 L22 -91 L1 -85Z', '#1B1840'); limb(1, -92, 15, -90, 2, SUN); limb(15, -90, 16, -78, 2, SUN);
      limb(2, -60, 14, -46, 7, '#1B1840'); shape('M10 -54 L26 -42 L22 -37 L6 -49Z', '#F4F6FA'); limb(16, -46, 20, -43, 2, PINK);
    } else if (kind === 'press') {
      shape('M-12 -66 L12 -66 L14 -32 L-14 -32Z', '#F4F6FA'); shape('M-12 -66 L-4 -66 L-6 -32 L-14 -32Z M12 -66 L4 -66 L6 -32 L14 -32Z', '#C9A66B'); // a vest over a white shirt
      limb(-3, -66, 3, -50, 2, PINK); shape('M-1 -52 L9 -52 L9 -44 L-1 -44Z', LIME);
      shape('M-13 -74 C-14 -94 14 -96 14 -76 C14 -66 10 -60 0 -60 C-10 -60 -13 -66 -13 -74Z', LAV); ball(3, -78, 8, skin); // hijab
      limb(2, -60, 12, -54, 7, '#F4F6FA'); shape('M8 -62 L24 -62 L24 -50 L8 -50Z', '#2A2350'); ball(26, -56, 4.5, '#8FE8FF');
    } else {
      shape('M-12 -66 L12 -66 L13 -32 L-13 -32Z', '#22305C'); shape('M-5 -66 L5 -66 L0 -54Z', '#F4F6FA'); shape('M-1.5 -62 L1.5 -62 L2.5 -46 L0 -43 L-2.5 -46Z', PINK); // a suit and a tie
      ball(1, -78, 11, skin); shape('M-11 -80 C-12 -94 13 -95 12 -80 C8 -86 -4 -87 -11 -80Z', '#2A2016');
      limb(2, -60, 14, -48, 7, '#22305C'); shape('M12 -58 L20 -58 L20 -42 L12 -42Z', '#F4F6FA'); limb(14, -54, 18, -54, 1.5, INK); limb(14, -50, 18, -50, 1.5, INK); // a clipboard
    }
    c.save(); c.translate(x, y - bob * h / 100); c.scale(h / 100, h / 100); c.lineJoin = c.lineCap = 'round';
    for (const [p, , w] of parts) { c.strokeStyle = '#fff'; c.lineWidth = (w || 0) + 9; c.stroke(p); }
    for (const [p, fill, w] of parts) { c.strokeStyle = INK; if (w) { c.lineWidth = w + 3.5; c.stroke(p); c.strokeStyle = fill; c.lineWidth = w; c.stroke(p); } else { c.lineWidth = 3.5; c.stroke(p); c.fillStyle = fill; c.fill(p); } }
    c.restore();
  };
  const cat = (c, x0, x1, y, t, size = 110) => {
    if (!px.walk) return;
    const p = t === null ? words ? .68 : .25 : (t / 5) % 1, go = p < .5, x = x0 + (x1 - x0) * (go ? p * 2 : 2 - p * 2), step = t === null ? 0 : Math.floor(t / (5 / 28)) % 2, h = size * 11 / 16, hop = Math.abs(wave(t, 5 / 14)) * size * .06;
    c.save(); c.translate(x, y - hop); if (!go) c.scale(-1, 1); c.drawImage(px.walk, step * 320, 0, 320, 220, -size / 2, -h, size, h); c.restore();
    const high = y - h - size * .6 < 0; // no room above its head: the words go beside it
    if (t === null || (p > .12 && p < .36) || (p > .62 && p < .84)) put(c, sprite('meow', 190, 76, m => { box(m, -88, -31, 172, 54, '#fff', 12, 6); m.fillStyle = '#fff'; text(m, 'Meow!', 0, 10, { size: 38, font: P, align: 'center' }); }), x + size * (high ? 1.15 : .7), high ? y - h * .6 : y - h - size * .28, size * 1.15);
  };
  // pixel hearts that float up from [x, y] and fade
  const loves = (c, list, t, size = 56, rise = 260) => { if (px.heart) list.forEach(([x, y], i) => { const p = t === null ? [.15, .4, .62, .3][i % 4] : (t / 2.5 + i * .31) % 1; put(c, px.heart, x + Math.sin(p * 7 + i) * 16, y - rise * p, size * (.7 + .3 * ((i * 7) % 3) / 2), { a: Math.min(1, p * 8, (1 - p) * 2.5) }); }); };
  const beatHeart = (c, x, y, s, key, kinds, t, shift = 0) => put(c, sprite('heart-' + key, 260, 240, m => gemHeart(m, 0, 0, 86, kinds)), x, y, s * 260 / 86, { sx: 1 + .13 * Math.max(0, wave(t, 5 / 6, shift)), sy: 1 + .13 * Math.max(0, wave(t, 5 / 6, shift)) });
  const reel = (c, x, y, w, t, dir = 1) => put(c, sprite('reel', 120, 120, m => { m.beginPath(); m.arc(0, 0, 54, 0, 7); m.fillStyle = '#fff'; m.fill(); m.fillStyle = INK; for (let i = 0; i < 4; i++) { m.beginPath(); m.moveTo(0, 0); m.arc(0, 0, 54, i * Math.PI / 2, i * Math.PI / 2 + Math.PI / 4); m.fill(); } m.beginPath(); m.arc(0, 0, 54, 0, 7); m.lineWidth = 10; m.strokeStyle = INK; m.stroke(); m.beginPath(); m.arc(0, 0, 17, 0, 7); m.fillStyle = '#fff'; m.fill(); m.lineWidth = 6; m.stroke(); }), x, y, w, { rot: t === null ? .3 : dir * tau * t / 2.5 });
  // the cassette of the invitation, with turning reels
  const tape = (c, x, y, w, rot, t, label = 'Side A') => {
    label = say(label);
    const k = w / 420;
    c.save(); c.translate(x, y); c.rotate(rot); c.scale(k, k);
    c.drawImage(sprite('tape-' + label, 460, 320, m => { box(m, -202, -128, 420, 272, 'rgba(22,19,28,.5)', 30); box(m, -210, -136, 420, 272, lin(m, 0, -136, 0, 136, '#fff', '#C7CEDB', '#F4F6FA'), 30, 9); box(m, -176, -108, 352, 66, PINK, 12, 6); text(m, label, 0, -62, { size: 42, font: P, align: 'center', max: 320 }); box(m, -150, -22, 300, 104, '#5A3A2C', 52, 7); box(m, -50, -4, 100, 68, '#8A6048', 8); m.fillStyle = '#8C93A3'; m.beginPath(); m.moveTo(-120, 132); m.lineTo(-100, 98); m.lineTo(100, 98); m.lineTo(120, 132); m.fill(); }), -230, -160);
    reel(c, -98, 30, 88, t); reel(c, 98, 30, 88, t); c.restore();
  };
  // the little VIP media pass on its lanyard, swinging from (x, y)
  const miniPass = (c, x, y, w, t) => { const cv = sprite('pass', 260, 440, m => {
    m.save(); m.lineWidth = 22; m.strokeStyle = PINK; m.beginPath(); m.moveTo(-44, -220); m.lineTo(0, -110); m.lineTo(44, -220); m.stroke(); m.restore(); box(m, -24, -124, 48, 34, lin(m, 0, -124, 0, -90, '#fff', '#8C93A3', '#F4F6FA'), 8, 5);
    const g = m.createConicGradient(.5, 30, 20); [ROSE, LAV, ICE, LIME, '#fff', ROSE].forEach((s, i) => g.addColorStop(i / 5, s)); box(m, -112, -92, 224, 300, g, 24, 8); box(m, -30, -76, 60, 14, INK, 7);
    text(m, 'Media pass', 0, -28, { size: 28, font: P, align: 'center' }); chrome(m, 'VIP', 0, 62, 92, { max: 190 }); text(m, 'IKOBASIK 4.0', 0, 110, { size: 24, font: D, weight: 900, align: 'center', max: 190 }); bars(m, -88, 130, 180, 46); }); const h = w * 440 / 260; c.save(); c.translate(x, y); c.rotate(.13 * wave(t, 2.5)); c.drawImage(cv, -w / 2, 0, w, h); c.restore(); };
  // a band of light that crosses the frame twice
  const sheen = (c, w, h, t) => { if (t === null) return; const p = (t / 2.5) % 1; c.save(); c.globalCompositeOperation = 'soft-light'; c.beginPath(); c.rect(0, 0, w, h); c.clip(); put(c, sprite('sheen', 64, 4, m => { m.fillStyle = lin(m, -32, 0, 32, 0, 'rgba(255,255,255,0)', '#fff', 'rgba(255,255,255,0)'); m.fillRect(-32, -2, 64, 4); }), w / 2, -h * .3 + p * h * 1.6, h * .16, { rot: Math.PI / 2 + .35, sy: w * 170 / h }); c.restore(); };
  const cursor = (c, x, y, s) => c.drawImage(sprite('cursor', 180, 260, m => pix(m, CURSOR, -90, -130, 18, { '#': INK, o: '#fff' })), x, y, s * 10, s * 10 * 26 / 18);

  const strip = (y, h, step, x = 80, w = 840, r = 0) => grid(1, 4, x, y, w, h, 0, step - h, r);

  /* two strips side by side on one 4×6 inch sheet; cut down the middle they are two ordinary 2×6 strips. `rows` photos per strip. */
  const duoSlots = rows => rows === 2 ? grid(2, 2, 80, 340, 840, 880, 160, 60, 24) : rows === 3 ? grid(2, 3, 80, 340, 840, 660, 160, 50, 24) : grid(2, 4, 80, 340, 840, 510, 160, 44, 24);
  const nightDuo = (id, rows) => ({
    id, name: 'Night sky', w: 2000, h: 3000, slots: duoSlots(rows), foot: [2160, 2420, 2512][rows - 2],
    base(c, g) {
      c.fillStyle = '#110E18'; c.fillRect(0, 0, 2000, 3000); cover(c, night, 0, 0, 2000, 3000);
      for (const x of [0, 1000]) {
        const cg = c.createConicGradient(.6, x + 500, 1500); [ROSE, LAV, ICE, LIME, '#fff', ROSE, ICE, LAV, '#fff', LIME, ROSE].forEach((s, i, a) => cg.addColorStop(i / (a.length - 1), s));
        box(c, x + 34, 34, 932, 2932, null, 48, 14, cg);
      }
      chrome(c, 'IKOBASIK 4.0', 500, 222, 130, { max: 800 }); // the arched title on the right is painted with the moving parts, over the people walking behind it
      text(c, 'Chrome Nostalgia Edition', 500, 296, { size: 38, font: P, color: ICE, align: 'center', max: 780 }); text(c, 'Class of 2019', 1500, 296, { size: 38, font: P, color: LIME, align: 'center' });
      this.slots.forEach((s, i) => { const col = [PINK, ICE, LAV, LIME, ROSE, PINK, ICE, LAV][i]; c.save(); c.shadowColor = col; c.shadowBlur = 40; box(c, s.x - 10, s.y - 10, s.w + 20, s.h + 20, col, s.r + 10); c.restore(); });
      text(c, 'Seven Years Later', 500, 2852, { size: 54, font: D, weight: 900, color: '#fff', align: 'center', max: 780 }); text(c, `${DATE}  No. ${no3(g)}`, 500, 2914, { size: 38, font: P, color: ICE, align: 'center' });
      text(c, 'Chrome Nostalgia Edition', 1500, 2852, { size: 54, font: D, weight: 900, color: '#fff', align: 'center', max: 780 }); text(c, `${DATE}  No. ${no3(g)}`, 1500, 2914, { size: 38, font: P, color: LIME, align: 'center' });
      c.fillStyle = PINK; c.fillRect(80, 2772, 840, 8); c.fillRect(1080, 2772, 840, 8);
    },
    over() {},
    anim(c, t) {
      const y = this.foot, big = rows === 2, title = this.title ??= arch(c, 'SEVEN YEARS LATER', 1500, 236, 110, { max: 820 }), on = x => 236 - title.size * .74 + (x - 1500) ** 2 / 2800 + 2;
      [['toga', 1400], ['press', 1510], ['pr', 1620]].forEach(([k, x], i) => walker(c, x, on(x), 96, k, t, i * .3));
      if (px.walk) { const step = t === null ? 0 : Math.floor(t / (5 / 28)) % 2; c.drawImage(px.walk, step * 320, 0, 320, 220, 1250, on(1290) - 55, 80, 55); }
      title.paint(c);
      cat(c, 180, 720, 2772, t, big ? 230 : rows === 3 ? 190 : 150); loves(c, [[150, 2740], [470, 2740], [850, 2740], [1120, 2740]], t, big ? 84 : 64, big ? 460 : 260);
      if (big) { miniPass(c, 1270, y + 40, 320, t); tape(c, 1660, y + 360, 440, -.1, t, 'Mixtape 2019'); } else { miniPass(c, 1220, y + 10, rows === 4 ? 140 : 188, t); tape(c, 1640, rows === 4 ? 2650 : 2612, rows === 4 ? 290 : 390, -.08, t, 'Mixtape 2019'); }
    },
    sparks: [[70, 80, 120], [930, 90, 110], [1070, 90, 110], [1930, 80, 130], [80, 340, 110], [920, 1290, 110], [1080, 1260, 110], [1920, 340, 110], [1920, 1900, 120], [80, 1880, 110], [880, 2480, 140], [1440, 2560, 110], [130, 2560, 110], [1890, 2700, 120], [500, 2500, 100]],
  });
  const loveDuo = (id, rows) => ({
    id, name: 'Love', w: 2000, h: 3000, slots: duoSlots(rows), foot: [2160, 2420, 2512][rows - 2],
    base(c, g) {
      c.fillStyle = '#FFD3EA'; c.fillRect(0, 0, 2000, 3000); c.fillStyle = 'rgba(255,79,174,.28)'; for (let i = 0; i < 20; i += 2) c.fillRect(i * 100, 0, 100, 3000); for (let j = 0; j < 30; j += 2) c.fillRect(0, j * 100, 2000, 100);
      glitter(c, 2000, 3000, 3000, ['#fff', '#FFE3F3', '#FF9AD3'], 41, 7);
      for (const x of [0, 1000]) studs(c, { x: x + 58, y: 58, w: 884, h: 2884 }, 24, 52, 18, [RUBY, CRYSTAL, CRYSTAL]);
      chrome(c, "Love, '19", 500, 222, 130, { max: 780 });
      this.slots.forEach((s, i) => { box(c, s.x - 14 + 10, s.y - 14 + 12, s.w + 28, s.h + 28, INK, s.r + 14); box(c, s.x - 14, s.y - 14, s.w + 28, s.h + 28, i % 2 ? '#fff' : PINK, s.r + 14, 8); });
      [['Seven Years Later', 500], ['Class of 2019', 1500]].forEach(([s, x]) => { box(c, x - 400, 2772, 800, 138, INK, 69); text(c, s, x, 2842, { size: 50, font: D, weight: 900, color: '#fff', align: 'center', max: 680 }); text(c, `${DATE}  No. ${no3(g)}`, x, 2888, { size: 32, font: P, color: ROSE, align: 'center' }); });
    },
    over() {},
    anim(c, t) {
      const y = this.foot, big = rows === 2, m = (y + 2772) / 2, s = big ? 180 : rows === 3 ? 100 : 70, bf = [['#FF9AD3', '#FF3EA5', '#6C1B8C'], ['#A8E9FF', '#38B6E8', '#2A1E8C'], ['#D9CCFF', '#8E7BFF', '#3A1E8C']];
      beatHeart(c, 1500, 180, 92, 'ruby', [RUBY, RUBY, CRYSTAL], t); beatHeart(c, 1330, 200, 56, 'aqua', [AQUA, CRYSTAL], t, .25); beatHeart(c, 1670, 200, 56, 'grape', [GRAPE, CRYSTAL], t, .25); beatHeart(c, 1210, 216, 34, 'ruby', [RUBY, RUBY, CRYSTAL], t, .5); beatHeart(c, 1790, 216, 34, 'ruby', [RUBY, RUBY, CRYSTAL], t, .5);
      beatHeart(c, 500, m, s, 'ruby', [RUBY, RUBY, CRYSTAL], t); beatHeart(c, 226, m + 60, s * .5, 'aqua', [AQUA, CRYSTAL], t, .5); beatHeart(c, 774, m + 60, s * .5, 'grape', [GRAPE, CRYSTAL], t, .5);
      cat(c, 1230, 1720, 2776, t, big ? 250 : rows === 3 ? 200 : 150); loves(c, [[1160, 2740], [1480, 2740], [1840, 2740], [960, 1500]], t, big ? 92 : 68, big ? 460 : 260);
      [[100, 420, 110, -.4, 0], [1900, 420, 110, .4, 1], [900, this.slots[2].y - 30, 110, .35, 1], [1104, this.slots[2].y - 30, 110, -.35, 2]].forEach(([x, yy, z, r, k]) => butterfly(c, x, yy, z, r, t, bf[k]));
    },
    sparks: [[90, 90, 120], [920, 90, 120], [1080, 90, 110], [1910, 90, 120], [920, 344, 100], [80, 1240, 120], [1920, 1240, 110], [1090, 1800, 110], [910, 1860, 110], [330, 2520, 120], [690, 2480, 130], [1890, 2540, 120], [1130, 2500, 110]],
  });

  const STRIPS = [
    {
      id: 'media', name: 'Media pass', w: 1000, h: 3000, slots: strip(640, 466, 500, 84, 752, 16),
      base(c, g) {
        c.fillStyle = '#110E18'; c.fillRect(0, 0, 1000, 3000); cover(c, night, 0, 0, 1000, 3000);
        // lanyard
        for (const [m, word] of [[-1, 'IKOBASIK 4.0   IKOBASIK'], [1, 'VIP   VIP   VIP   VIP']]) { c.save(); c.translate(500 + m * 26, 214); c.rotate(-m * .62); c.fillStyle = lin(c, -38, 0, 38, 0, '#B81C74', '#FF4FAE', '#FF9AD3', '#FF4FAE'); c.fillRect(-38, -420, 76, 430); c.strokeStyle = INK; c.lineWidth = 5; c.strokeRect(-38, -420, 76, 430); c.rotate(-Math.PI / 2 * m); text(c, word, m > 0 ? 20 : -20, 12, { size: 34, font: P, align: m > 0 ? 'left' : 'right' }); c.restore(); }
        // the pass itself
        const cg = c.createConicGradient(.6, 640, 1500); [ROSE, LAV, ICE, LIME, '#fff', ROSE, ICE, LAV, '#fff', LIME, ROSE].forEach((s, i, a) => cg.addColorStop(i / (a.length - 1), s));
        box(c, 30, 250, 940, 2720, cg, 56, 10); box(c, 50, 270, 900, 2680, null, 42, 8, 'rgba(255,255,255,.65)'); box(c, 420, 284, 160, 34, INK, 17);
        box(c, 446, 176, 108, 126, lin(c, 0, 176, 0, 302, '#fff', '#C7CEDB', '#8C93A3', '#F4F6FA'), 20, 7);
        text(c, 'Media pass', 84, 380, { size: 42, font: P }); text(c, `No. ${no3(g)}`, 836, 380, { size: 42, font: P, align: 'right' });
        const vip = say('VIP').split('\n'); if (vip.length > 1) { c.font = `900 224px ${D}`; const wide = Math.min(420, c.measureText('VIP').width); c.font = `900 100px ${D}`; const size = Math.min(100, 100 * wide / Math.max(...vip.map(v => c.measureText(v).width))); vip.forEach((v, i) => chrome(c, v, 84, 578 - (1 - i) * size * .92, size, { align: 'left' })); } else chrome(c, 'VIP', 84, 578, 224, { align: 'left', max: 420 }); text(c, 'Akses', 540, 468, { size: 32, font: P }); text(c, 'IKOBASIK', 540, 522, { size: 54, font: D, weight: 900, max: 296 }); text(c, '4.0', 540, 590, { size: 66, font: D, weight: 900 });
        c.fillStyle = 'rgba(255,255,255,.5)'; c.beginPath(); c.roundRect(866, 250, 104, 2150, [0, 56, 0, 40]); c.fill(); c.lineWidth = 6; c.strokeStyle = INK; c.stroke();
        c.save(); c.translate(936, 2330); c.rotate(-Math.PI / 2); text(c, 'Seven Years Later  *  Chrome Nostalgia Edition  *  Class of 2019', 0, 0, { size: 46, font: P, max: 1960 }); c.restore();
        this.slots.forEach(s => { box(c, s.x + 8, s.y + 10, s.w, s.h, INK, s.r, 10); box(c, s.x, s.y, s.w, s.h, '#fff', s.r, 10); });
        c.fillStyle = INK; c.fillRect(84, 2752, 832, 6); bars(c, 84, 2780, 420, 74);
        text(c, 'Seven Years Later', 84, 2914, { size: 50, font: D, weight: 900, max: 520 }); text(c, DATE, 916, 2914, { size: 40, font: P, align: 'right' });
      },
      over() {},
      anim(c, t) { sheen(c, 1000, 3000, t); cat(c, 170, 620, 2752, t, 120); tape(c, 786, 2690, 218, -.1, t, '4.0'); loves(c, [[660, 2740], [120, 2730]], t, 50, 120); },
      sparks: [[500, 240, 100], [60, 300, 90], [836, 640, 90], [88, 1106, 80], [900, 1500, 70], [836, 1640, 80], [84, 2140, 90], [120, 110, 100], [860, 130, 110], [430, 440, 80], [900, 2560, 80]],
    },
    {
      id: 'kaset', name: 'Boombox', w: 1000, h: 3000, slots: strip(640, 480, 520, 92, 816, 14),
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 1000, 3000, '#FF8CCB', '#C9B8FF', '#8FE0FF', '#C9B8FF', '#FF8CCB'); c.fillRect(0, 0, 1000, 3000); glitter(c, 1000, 3000, 900, ['#fff'], 77, 5);
        // handle, then the body
        box(c, 150, 26, 700, 190, null, 60, 50); box(c, 150, 26, 700, 190, null, 60, 36, '#E9EDF5');
        box(c, 24, 96, 952, 2880, lin(c, 0, 96, 976, 2976, '#FDFEFF', '#C7CEDB', '#F4F6FA', '#AEB6C8', '#EEF1F7', '#B9C1D1'), 54, 10); box(c, 42, 114, 916, 2844, null, 40, 5, 'rgba(255,255,255,.9)');
        chrome(c, paired ? 'IKOM UNTAN' : "IKOM '19", 500, 222, 96, { max: 760 }); // the single strip says IKOM '19
        for (const x of [196, 804]) { for (const [r, f] of [[142, INK], [130, '#8C93A3'], [116, '#2B2640']]) { c.beginPath(); c.arc(x, 420, r, 0, 7); c.fillStyle = f; c.fill(); } }
        box(c, 360, 270, 280, 216, '#2B2640', 18, 7); box(c, 360, 506, 280, 62, '#07060B', 10, 6);
        this.slots.forEach(s => { box(c, s.x - 20, s.y - 16, s.w + 40, s.h + 32, '#2B2640', 24, 6); box(c, s.x - 8, s.y - 8, s.w + 16, s.h + 16, '#07060B', 18, 3, LIME); });
        // piano keys
        ['M14 -18V18M36 -18L16 0L36 18Z', 'M12 -20L40 0L12 20Z', 'M14 -18V18M34 -18V18', 'M10 -16H38V16H10Z', 'M34 -18V18M10 -18L30 0L10 18Z'].forEach((d, i) => { const x = 82 + i * 168; box(c, x + 5, 2721, 156, 92, INK, 14); box(c, x, 2714, 156, 92, i === 1 ? lin(c, 0, 2714, 0, 2806, '#FF9AD3', PINK) : lin(c, 0, 2714, 0, 2806, '#fff', '#B9C1D1'), 14, 6); c.save(); c.translate(x + 54, 2760); c.lineWidth = 8; c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = INK; const p = new Path2D(d); c.stroke(p); if (i !== 2) c.fill(p); c.restore(); });
        box(c, 82, 2834, 828, 108, '#07060B', 14, 6); text(c, 'Seven Years Later', 112, 2884, { size: 44, font: P, color: LIME, max: 560 }); text(c, `Class of 2019  No. ${no3(g)}`, 112, 2924, { size: 28, font: P, color: '#9BC46A' }); text(c, DATE, 882, 2924, { size: 28, font: P, color: '#9BC46A', align: 'right' });
      },
      over() {},
      anim(c, t) {
        const cone = sprite('cone', 240, 240, m => { const g = m.createRadialGradient(0, 0, 10, 0, 0, 112); g.addColorStop(0, '#6F688F'); g.addColorStop(.36, '#3B3558'); g.addColorStop(.4, '#FF4FAE'); g.addColorStop(.5, '#FF9AD3'); g.addColorStop(.55, '#3B3558'); g.addColorStop(1, '#16131C'); m.beginPath(); m.arc(0, 0, 112, 0, 7); m.fillStyle = g; m.fill(); m.beginPath(); m.arc(-12, -14, 16, 0, 7); m.fillStyle = 'rgba(255,255,255,.35)'; m.fill(); });
        const thump = 1 + .07 * Math.max(0, wave(t, 5 / 10)); for (const x of [196, 804]) put(c, cone, x, 420, 226, { sx: thump, sy: thump });
        tape(c, 500, 380, 240, 0, t, 'Mixtape 2019');
        for (let i = 0; i < 13; i++) { const n = t === null ? [2, 4, 3, 5, 4, 2, 5, 3, 4, 5, 3, 2, 4][i] : 1 + Math.round(2.4 + 2.4 * Math.sin(tau * (t / [1, 5 / 7, 5 / 4][i % 3] + i * .23))); for (let j = 0; j < n; j++) { c.fillStyle = j > 3 ? PINK : j > 2 ? '#FFD95A' : LIME; c.fillRect(374 + i * 20, 554 - j * 8, 15, 5); } }
        cat(c, 250, 640, 100, t, 112); loves(c, [[300, 520], [700, 520], [70, 2700], [930, 2700]], t, 54, 220);
      },
      sparks: [[90, 130, 100], [905, 130, 100], [92, 640, 80], [908, 1120, 90], [92, 1640, 80], [908, 2160, 90], [100, 2690, 80], [720, 190, 80], [500, 300, 60]],
    },
    {
      id: 'bling', name: 'Bling', w: 1000, h: 3000, slots: strip(300, 540, 628, 92, 816, 10),
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 1000, 3000, '#FF6FBE', '#F22C95', '#FF7CC6', '#D91682'); c.fillRect(0, 0, 1000, 3000);
        glitter(c, 1000, 3000, 5200, ['#fff', '#FFC1E4', '#FF9AD3', '#B8006B', '#FFE3F3'], 11, 5);
        studs(c, { x: 60, y: 60, w: 880, h: 2880 }, 26, 44, 17, [CRYSTAL, CRYSTAL, RUBY]);
        chrome(c, 'IKOBASIK 4.0', 500, 178, 124, { max: 800, shadow: '#7A0048' });
        text(c, 'Seven Years Later', 500, 238, { size: 40, font: D, weight: 900, color: '#fff', align: 'center', max: 760 });
        this.slots.forEach(s => { box(c, s.x - 40, s.y - 40, s.w + 80, s.h + 80, INK, 26); studs(c, s, 21, 37, 17, [CRYSTAL]); });
        text(c, 'Class of 2019', 500, 2862, { size: 52, font: D, weight: 900, color: '#fff', align: 'center', max: 500 });
        text(c, `${DATE} · No. ${no3(g)}`, 500, 2914, { size: 28, font: P, color: '#fff', align: 'center' });
      },
      over() {},
      anim(c, t) {
        if (t !== null) for (let i = 0; i < 26; i++) { const d = ((i / 26 + t / 130 * 5) % 1) * 7728, [x, y] = d < 932 ? [34 + d, 34] : d < 3864 ? [966, 34 + d - 932] : d < 4796 ? [966 - (d - 3864), 2966] : [34, 2966 - (d - 4796)]; sparkle(c, [[x, y, 62]], null); }
        loves(c, [[70, 960], [930, 1600], [70, 2240], [930, 2780]], t, 60, 300);
        beatHeart(c, 158, 2876, 46, 'ruby', [RUBY, RUBY, CRYSTAL], t); beatHeart(c, 842, 2876, 46, 'ruby', [RUBY, RUBY, CRYSTAL], t, .5); beatHeart(c, 896, 288, 58, 'aqua', [AQUA, CRYSTAL], t); beatHeart(c, 104, this.fit(1586), 58, 'grape', [GRAPE, CRYSTAL], t, .5);
      },
      sparks: [[110, 300, 100], [905, 860, 110], [96, 968, 80], [912, 1500, 100], [92, 2144, 110], [900, 2240, 80], [884, 2780, 120], [240, 150, 90], [780, 110, 110], [180, 2820, 80], [500, 2780, 70], [930, 290, 70]],
    },
    {
      id: 'disc', name: 'CD', w: 1000, h: 3000, slots: [0, 1, 2, 3].map(i => ({ x: i % 2 ? 270 : 60, y: 340 + i * 610, w: 670, h: 520, r: 4 })),
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 1000, 3000, '#54C4F0', '#8E7BFF', '#FF7CC6', '#8E7BFF', '#38B6E8'); c.fillRect(0, 0, 1000, 3000);
        c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 3; for (let i = 0; i <= 10; i++) { c.beginPath(); c.moveTo(i * 100, 0); c.lineTo(i * 100, 3000); c.stroke(); } for (let i = 0; i <= 30; i++) { c.beginPath(); c.moveTo(0, i * 100); c.lineTo(1000, i * 100); c.stroke(); }
        glitter(c, 1000, 3000, 1400, ['#fff', LIME, ICE], 5, 5);
        chrome(c, "Hits of '19", 500, 180, 140, { max: 880, shadow: '#2A1E8C' });
        box(c, 190, 218, 620, 62, INK, 31); text(c, 'The best of 2019', 500, 264, { size: 42, font: P, color: LIME, align: 'center', max: 560 });
        box(c, 60, 2790, 880, 150, 'rgba(255,255,255,.9)', 10, 6);
        text(c, 'Seven Years Later', 90, 2858, { size: 54, font: D, weight: 900, max: 560 }); text(c, `Vol. 4.0 · Track ${no3(g)}`, 90, 2912, { size: 32, font: P }); bars(c, 690, 2816, 220, 70); text(c, DATE, 910, 2922, { size: 26, font: P, align: 'right' });
      },
      under(c, t) { // the discs turn behind the cases
        this.slots.forEach((s, i) => { c.save(); c.translate(i % 2 ? s.x + 40 : s.x + s.w - 40, s.y + s.h / 2); const kind = DISCS[(i + side * 2) % 4]; c.fillStyle = 'rgba(20,10,60,.3)'; c.beginPath(); c.arc(12, 16, 268, 0, 7); c.fill(); c.fillStyle = kind === 'dark' ? '#05040C' : kind === 'gold' ? '#8A6420' : '#7C84A3'; c.beginPath(); c.arc(0, 7, 268, 0, 7); c.fill(); // a shadow and the edge, so the disc has some thickness
        c.save(); c.rotate((t === null ? .5 + i : tau * t / 5 + i) * (i % 2 ? -1 : 1)); c.drawImage(disc(kind), -268, -268, 536, 536); c.restore(); c.globalAlpha = { dark: .45, print: .4, gold: .7, silver: .9 }[kind]; c.drawImage(glint(), -268, -268, 536, 536); c.restore(); });
        this.slots.forEach((s, i) => { box(c, s.x - 16, s.y - 16, s.w + 32, s.h + 32, 'rgba(236,243,255,.96)', 8, 6); });
      },
      over(c) { this.slots.forEach(s => { c.save(); c.beginPath(); c.rect(s.x, s.y, s.w, s.h); c.clip(); c.fillStyle = lin(c, s.x, s.y, s.x + 300, s.y + 220, 'rgba(255,255,255,.34)', 'rgba(255,255,255,.05)'); c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(s.x + 170, s.y); c.lineTo(s.x, s.y + 250); c.fill(); c.restore(); }); },
      sparks: [[905, 480, 100], [90, 1090, 90], [930, 1720, 110], [80, 2340, 100], [840, 720, 60], [170, 1330, 70], [130, 100, 80], [890, 90, 100], [500, 2740, 60], [850, 1940, 60]],
    },
    {
      id: 'kupu', name: 'Butterfly', w: 1000, h: 3000, slots: strip(340, 540, 610, 80, 840, 70),
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 600, 3000, '#C9B8FF', '#9CDCFF', '#E6C8FF', '#FFB8E1', '#A9B8FF'); c.fillRect(0, 0, 1000, 3000);
        glitter(c, 1000, 3000, 8500, ['#fff', '#fff', '#8E7BFF', '#54C4F0', '#FF9AD3', '#E9F8FF'], 23, 6);
        chrome(c, "Class of '19", 500, 190, 136, { max: 780, shadow: '#6C5CFF' });
        text(c, 'Seven Years Later', 500, 272, { size: 48, font: D, weight: 900, color: '#2A1E8C', align: 'center', max: 640 });
        this.slots.forEach(s => { c.save(); c.shadowColor = '#6C5CFF'; c.shadowBlur = 40; box(c, s.x, s.y, s.w, s.h, '#fff', s.r, 24, '#fff'); c.restore(); box(c, s.x - 14, s.y - 14, s.w + 28, s.h + 28, null, s.r + 14, 5, '#6C5CFF'); });
        text(c, 'Ikom Fisip Untan', 500, 2856, { size: 60, font: D, weight: 900, color: '#2A1E8C', align: 'center', max: 470 }); text(c, `${DATE} · No. ${no3(g)}`, 500, 2916, { size: 32, font: P, color: '#2A1E8C', align: 'center' });
      },
      over() {},
      anim(c, t) { const R = rng(7 + side * 13); for (let i = 0; i < 6; i++) { const right = (i + side) % 2, y = 380 + i * 420 + R() * 150, big = R(), inner = paired && right !== side, z = Math.min(inner ? 80 : 999, big > .8 ? 130 + R() * 30 : big > .35 ? 80 + R() * 30 : 46 + R() * 20), x = right ? 905 + R() * 60 : 35 + R() * 60; butterfly(c, inner ? (right ? Math.min(x, 1000 - z * 1.15) : Math.max(x, z * 1.15)) : x, y, z, (right ? 1 : -1) * (.15 + R() * .45), t, KUPU[Math.floor(R() * KUPU.length)], (i * .37 + side * .23) % 1); } }, // each one flaps a little out of step
      sparks: [[900, 330, 90], [90, 910, 90], [920, 1500, 90], [80, 2120, 100], [500, 900, 50], [920, 2700, 70], [90, 130, 90], [930, 120, 110], [300, 2750, 60], [700, 1510, 50]],
    },
    {
      id: 'disko', name: 'Disco', w: 1000, h: 3000, slots: strip(460, 520, 576, 80, 840, 24),
      ball: [500, 138, 116],
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 0, 3000, '#2B0B57', '#12062E', '#3B0B5C', '#12062E'); c.fillRect(0, 0, 1000, 3000);
        const [X, Y, R] = this.ball; c.save(); c.globalCompositeOperation = 'lighter';
        ['#FF3EA5', '#38B6E8', '#8E7BFF', '#7CC41F', '#FF3EA5', '#FFB020', '#38B6E8', '#8E7BFF', '#FF3EA5'].forEach((k, i) => { const a = .25 + i * .33; c.beginPath(); c.moveTo(X, Y); c.lineTo(X + Math.cos(a) * 3300, Y + Math.sin(a) * 3300); c.lineTo(X + Math.cos(a + .13) * 3300, Y + Math.sin(a + .13) * 3300); c.globalAlpha = .34; c.fillStyle = k; c.fill(); }); c.restore();
        glitter(c, 1000, 3000, 900, ['#fff', '#FF9AD3', '#8FE8FF', '#FFE48A'], 31, 8);
        c.fillStyle = '#C7CEDB'; c.fillRect(X - 4, 0, 8, Y - R); c.save(); c.beginPath(); c.arc(X, Y, R, 0, 7); c.fillStyle = '#1B1638'; c.fill(); c.clip(); this.tiles((x, y, w, h, n) => { c.fillStyle = ['#F4F6FA', '#A8E9FF', '#8C93A3', '#FFB8E1', '#C7CEDB', '#6C6FA0', '#C9B8FF', '#4A4F78'][n % 8]; c.fillRect(x, y, w, h); });
        const sh = c.createRadialGradient(X - 40, Y - 45, 10, X, Y, R); sh.addColorStop(0, 'rgba(255,255,255,.55)'); sh.addColorStop(.4, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(10,0,40,.65)'); c.fillStyle = sh; c.fillRect(X - R, Y - R, R * 2, R * 2); c.restore();
        chrome(c, "IKOM '19", 500, 396, 132, { max: 860 });
        this.slots.forEach((s, i) => { const k = ['#FF3EA5', '#38D6FF', '#B6F36A', '#FFB020'][i]; c.save(); c.shadowColor = k; c.shadowBlur = 46; box(c, s.x, s.y, s.w, s.h, '#000', s.r, 22, k); c.shadowBlur = 20; box(c, s.x, s.y, s.w, s.h, null, s.r, 22, k); c.restore(); box(c, s.x - 7, s.y - 7, s.w + 14, s.h + 14, null, s.r + 6, 5, '#fff'); });
        c.save(); c.shadowColor = PINK; c.shadowBlur = 34; text(c, 'Seven Years Later', 500, 2838, { size: 78, font: D, weight: 900, color: '#FFD3EA', align: 'center', max: 840 }); c.restore();
        text(c, `Class of 2019 · ${DATE} · No. ${no3(g)}`, 500, 2910, { size: 32, font: P, color: '#8FE8FF', align: 'center', max: 840 });
      },
      // the mirrors of the ball: rows that get narrower towards the edge
      tiles(put) { const [X, Y, R] = this.ball; let n = 0; for (let j = 0; j < 11; j++) { const y0 = -Math.cos(Math.PI * j / 11) * R, y1 = -Math.cos(Math.PI * (j + 1) / 11) * R, half = Math.sqrt(R * R - ((y0 + y1) / 2) ** 2); for (let i = 0; i < 12; i++) { const x0 = -Math.cos(Math.PI * i / 12) * half, x1 = -Math.cos(Math.PI * (i + 1) / 12) * half; n += 5 + (i * j) % 3; put(X + x0 + 1.5, Y + y0 + 1.5, x1 - x0 - 3, y1 - y0 - 3, n); } } },
      over() {},
      anim(c, t) {
        if (t === null) return; const f = Math.floor(t * 8), [X, Y, R] = this.ball;
        c.save(); c.beginPath(); c.arc(X, Y, R, 0, 7); c.clip(); this.tiles((x, y, w, h, n) => { if ((n * 7 + f * 5) % 11 === 0) { c.fillStyle = 'rgba(255,255,255,.95)'; c.fillRect(x, y, w, h); } }); c.restore();
      },
      sparks: [[430, 80, 130], [575, 190, 100], [90, 470, 90], [915, 970, 110], [85, 1560, 100], [915, 2120, 100], [90, 2700, 100], [150, 130, 90], [860, 170, 110], [900, 2780, 70]],
    },
    {
      id: 'denim', name: 'Denim', w: 1000, h: 3000, slots: strip(424, 530, 600, 96, 808, 6),
      base(c, g) {
        denimBg(c, 1000, 3000); const R = rng(41);
        const stitch = (x, y, w, h, r) => { c.save(); c.setLineDash([22, 11]); c.lineCap = 'round'; box(c, x + 2, y + 3, w, h, null, r, 7, 'rgba(10,20,50,.55)'); box(c, x, y, w, h, null, r, 6, '#FFB454'); c.restore(); };
        // belt with gems and a star buckle
        c.fillStyle = 'rgba(10,20,50,.45)'; c.fillRect(0, 62, 1000, 120); c.fillStyle = lin(c, 0, 46, 0, 166, '#FF8CCB', PINK, '#C4177A'); c.fillRect(0, 46, 1000, 120); c.fillStyle = INK; c.fillRect(0, 42, 1000, 5); c.fillRect(0, 165, 1000, 5);
        for (let i = 0; i < 17; i++) for (const y of [78, 134]) if (Math.abs(30 + i * 59 - 500) > 130) gem(c, 30 + i * 59, y, 19, CRYSTAL);
        box(c, 385, 22, 230, 168, lin(c, 385, 22, 615, 190, '#fff', '#C7CEDB', '#8C93A3', '#F4F6FA', '#A0A8BA'), 34, 7); box(c, 407, 44, 186, 124, INK, 20);
        for (const x of [190, 766]) { box(c, x, 14, 46, 184, '#4B78B8', 6, 5); stitch(x + 9, 22, 28, 168, 2); }
        chrome(c, 'IKOBASIK 4.0', 500, 338, 130, { max: 840 });
        this.slots.forEach(s => {
          c.fillStyle = 'rgba(10,20,50,.4)'; c.fillRect(s.x - 20, s.y - 16, s.w + 52, s.h + 48);
          c.strokeStyle = '#EEF3FB'; c.lineWidth = 2.5; for (let i = 0; i < 620; i++) { const top = i % 2, x = s.x - 22 + R() * (s.w + 44), y = top ? s.y - 12 : s.y + s.h + 12; c.beginPath(); c.moveTo(x, y); c.lineTo(x + R() * 12 - 6, y + (top ? -1 : 1) * (8 + R() * 18)); c.stroke(); }
          c.fillStyle = '#F7F9FD'; c.fillRect(s.x - 22, s.y - 18, s.w + 44, s.h + 36); stitch(s.x - 12, s.y - 10, s.w + 24, s.h + 20, 4);
        });
        stitch(40, 2800, 920, 400, 60); stitch(56, 2816, 888, 400, 48);
        if (side) { // ripped jeans: a dark hole with white threads across and frayed edges
          const T = rng(77), rip = (x, y, w, h) => {
            const fade = c.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * .85); fade.addColorStop(0, 'rgba(225,235,250,.45)'); fade.addColorStop(1, 'rgba(225,235,250,0)'); c.save(); c.translate(x, y); c.scale(w / Math.max(w, h), h / Math.max(w, h)); c.translate(-x, -y); c.fillStyle = fade; c.fillRect(x - w * 2, y - h * 2, w * 4, h * 4); c.restore();
            const p = new Path2D(); for (let i = 0; i < 30; i++) { const a = i / 30 * tau, k = .68 + T() * .4; p[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * w / 2 * k, y + Math.sin(a) * h / 2 * (.85 + T() * .2)); } p.closePath();
            c.save(); c.translate(0, 5); c.fillStyle = 'rgba(10,20,50,.5)'; c.fill(p); c.restore(); c.fillStyle = '#132447'; c.fill(p);
            c.save(); c.clip(p); c.lineCap = 'round'; for (let yy = y - h / 2 + 8; yy < y + h / 2 - 4; yy += 8 + T() * 5) { const d = () => T() * 8 - 4; c.strokeStyle = 'rgba(10,20,50,.6)'; c.lineWidth = 4; c.beginPath(); c.moveTo(x - w / 2, yy + 3); c.bezierCurveTo(x - w / 6, yy + 3 + d(), x + w / 6, yy + 3 + d(), x + w / 2, yy + 3); c.stroke(); c.strokeStyle = '#F2F5FA'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(x - w / 2, yy); c.bezierCurveTo(x - w / 6, yy + d(), x + w / 6, yy + d(), x + w / 2, yy + d() / 2); c.stroke(); } c.restore();
            c.strokeStyle = '#DCE6F4'; c.lineWidth = 2.2; c.lineCap = 'round'; for (let i = 0; i < 46; i++) { const a = T() * tau, ex = x + Math.cos(a) * w / 2 * .92, ey = y + Math.sin(a) * h / 2 * .92, dy = Math.sin(a) > 0 ? 1 : -1; c.beginPath(); c.moveTo(ex, ey); c.lineTo(ex + T() * 10 - 5, ey + dy * (6 + T() * 14)); c.stroke(); }
          };
          rip(300, 212, 150, 44); rip(688, 214, 128, 40); rip(26, 720, 84, 170); rip(974, 1320, 84, 150); rip(26, 1900, 84, 160); rip(974, 2500, 84, 170);
        }
        text(c, 'Seven Years Later', 503, 2896, { size: 70, font: D, weight: 900, color: 'rgba(10,20,50,.6)', align: 'center', max: 570 }); text(c, 'Seven Years Later', 500, 2892, { size: 70, font: D, weight: 900, color: '#fff', align: 'center', max: 570 });
        text(c, `Class of 2019 · ${DATE} · No. ${no3(g)}`, 500, 2950, { size: 28, font: P, color: '#fff', align: 'center', max: 580 });
      },
      over(c) {
        const gemStar = (x, y0, r, turn = 0) => { const y = this.fit(y0); for (let i = 0; i < 5; i++) { const p = k => { const a = -Math.PI / 2 + turn + k * Math.PI / 5, q = k % 2 ? r * .45 : r; return [x + Math.cos(a) * q, y + Math.sin(a) * q]; }; for (const k of [2 * i, 2 * i + 1]) { const [a, b] = p(k), [d, e] = p(k + 1); for (let m = 0; m < 3; m++) gem(c, a + (d - a) * m / 3, b + (e - b) * m / 3, r * .135, k % 2 ? CRYSTAL : AQUA); } } gem(c, x, y, r * .24, RUBY); };
        gemStar(896, 420, 74, .26); gemStar(100, 1580, 70, -.79); gemStar(904, 2180, 70, .52); gemStar(124, 2890, 62, -.26); gemStar(876, 2890, 62, .79); // each turned its own way: 15°, 45°, 30°
        this.slots.forEach(s => [[s.x - 5, s.y - 2], [s.x + s.w + 5, s.y - 2], [s.x - 5, s.y + s.h + 2], [s.x + s.w + 5, s.y + s.h + 2]].forEach(([x, y]) => gem(c, x, y, 15, ['#FFE3C2', '#D98B4A', '#7A3E14'])));
      },
      anim(c, t) { beatHeart(c, 500, 104, 44, 'belt', [RUBY, CRYSTAL], t); cat(c, 230, 720, 2802, t, 124); loves(c, [[70, 1000], [930, 1000], [70, 2200], [930, 2780]], t, 52, 300); },
      sparks: [[90, 80, 80], [870, 130, 90], [896, 400, 100], [98, 966, 80], [100, 1560, 100], [906, 1570, 80], [904, 2170, 100], [96, 2760, 80], [876, 2870, 90], [124, 2870, 70], [240, 300, 80]],
    },
    {
      id: 'holo', name: 'Holo strip', w: 1000, h: 3000,
      slots: grid(1, 4, 60, 330, 880, 560, 0, 30, 28),
      base(c, g) {
        c.fillStyle = '#fff'; c.fillRect(0, 0, 1000, 3000);
        const cg = c.createConicGradient(.6, 620, 1300); [ROSE, LAV, ICE, LIME, '#fff', ROSE, ICE, LAV, '#fff', LIME, ROSE].forEach((s, i, a) => cg.addColorStop(i / (a.length - 1), s)); c.fillStyle = cg; c.fillRect(0, 0, 1000, 3000);
        c.save(); c.globalAlpha = .55; c.fillStyle = lin(c, 0, 400, 1000, 1500, 'rgba(255,255,255,0)', '#fff', 'rgba(255,255,255,0)'); c.fillRect(0, 0, 1000, 3000); c.restore();
        box(c, 14, 14, 972, 2972, null, 40, 6);
        box(c, 400, 44, 200, 34, INK, 17);
        text(c, 'Day pass', 64, 78, { size: 34, font: P }); text(c, `No. ${no3(g)}`, 936, 78, { size: 34, font: P, align: 'right' });
        chrome(c, 'IKOBASIK 4.0', 500, 226, 146, { max: 860 });
        text(c, 'Chrome Nostalgia Edition', 500, 296, { size: 44, font: D, weight: 700, align: 'center', max: 860 });
        this.slots.forEach(s => { box(c, s.x + 8, s.y + 10, s.w, s.h, INK, s.r); box(c, s.x, s.y, s.w, s.h, '#fff', s.r, 10); });
        text(c, 'Seven Years Later', 60, 2760, { size: 78, font: D, weight: 900, max: 880 });
        text(c, 'Ilmu Komunikasi FISIP UNTAN 2019', 60, 2824, { size: 36, weight: 700, max: 660 });
        bars(c, 60, 2858, 500, 84); text(c, DATE, 940, 2950, { size: 40, font: P, align: 'right' });
      },
      over() {},
      anim(c, t) {
        sheen(c, 1000, 3000, t);
        [[944, 338, 62, '#fff', 0], [62, 1494, 46, LIME, .3], [938, 2084, 54, ICE, .6]].forEach(([x, y, r, col, p]) => put(c, sprite('star' + col, 240, 240, m => star(m, 0, 0, 100, col, 20)), x, this.fit(y), r * 2.4, { rot: .5 * wave(t, 2.5, p), sx: 1 + .2 * wave(t, 5 / 4, p), sy: 1 + .2 * wave(t, 5 / 4, p) }));
        cat(c, 150, 640, 2660, t, 124); tape(c, 838, 2836, 190, -.1, t, '4.0'); loves(c, [[70, 900], [930, 1500], [70, 2100]], t, 56, 320);
      },
      sparks: [[34, 34, 80], [960, 260, 80], [60, 890, 80], [940, 1480, 80], [60, 2080, 80], [640, 2840, 70]],
    },
    // nearly plain white: the pictures come first, the event is in the small things
    {
      id: 'putih', name: 'White', w: 1000, h: 3000, slots: strip(250, 570, 606, 70, 860, 0),
      base(c, g) {
        c.fillStyle = '#fff'; c.fillRect(0, 0, 1000, 3000);
        text(c, "Class of '19", 70, 160, { size: 66, font: D, weight: 900, max: 600 }); text(c, `No. ${no3(g)}`, 930, 158, { size: 40, font: P, align: 'right' });
        c.fillStyle = lin(c, 70, 0, 930, 0, PINK, '#FF9AD3', '#C9B8FF', '#8FE0FF', '#B6F36A'); c.fillRect(70, 196, 860, 12);
        this.slots.forEach(s => box(c, s.x, s.y, s.w, s.h, '#F1EEF6'));
        c.fillStyle = INK; c.fillRect(70, 2806, 860, 6); text(c, 'Seven Years Later', 70, 2888, { size: 50, font: D, weight: 900, max: 600 }); text(c, 'Ikom Fisip Untan', 70, 2936, { size: 34, font: P }); text(c, DATE, 930, 2936, { size: 34, font: P, align: 'right' });
      },
      over() {},
      anim(c, t) { cat(c, 160, 780, 2806, t, 130); loves(c, [[900, 2790], [970, 1400], [32, 2000]], t, 50, 240); },
    },
    {
      id: 'mutiara', name: 'Pearl', w: 1000, h: 3000, slots: strip(330, 540, 572, 80, 840, 36),
      base(c, g) {
        c.fillStyle = '#fff'; c.fillRect(0, 0, 1000, 3000); c.globalAlpha = .34; c.fillStyle = lin(c, 0, 0, 1000, 3000, '#fff', ROSE, '#fff', LAV, '#fff', ICE, '#fff', ROSE, '#fff'); c.fillRect(0, 0, 1000, 3000); c.globalAlpha = 1;
        chrome(c, 'IKOBASIK 4.0', 500, 206, 128, { max: 820 }); text(c, 'Chrome Nostalgia Edition', 500, 278, { size: 36, font: P, align: 'center' });
        this.slots.forEach(s => box(c, s.x, s.y, s.w, s.h, '#fff', s.r, 14));
        text(c, 'Seven Years Later', 80, 2776, { size: 56, font: D, weight: 900, max: 560 }); text(c, `${DATE}  No. ${no3(g)}`, 80, 2838, { size: 36, font: P }); bars(c, 80, 2868, 460, 64);
      },
      over() {},
      anim(c, t) {
        sheen(c, 1000, 3000, t); if (side) beatHeart(c, 800, 2800, 84, 'pearl', [CRYSTAL, CRYSTAL, AQUA], t); else tape(c, 790, 2800, 280, -.08, t, '2019');
        [[922, 338, 54, '#fff', 0], [78, 1478, 48, ROSE, .3], [922, 2048, 50, ICE, .6]].forEach(([x, y, r, col, p]) => put(c, sprite('star' + col, 240, 240, m => star(m, 0, 0, 100, col, 20)), x, this.fit(y), r * 2.4, { rot: .5 * wave(t, 2.5, p), sx: 1 + .2 * wave(t, 5 / 4, p), sy: 1 + .2 * wave(t, 5 / 4, p) }));
        loves(c, [[40, 2500], [960, 1400]], t, 50, 260);
      },
    },
  ];

  const ready = Promise.all([fonts, loadPx]);

  /* "Retro pop": pictures instead of words. Waves of colour, tape that runs across it, a smiley, a peace hand. cols: 1 strip or 2, rows: pictures in each. */
  const SUN = '#FFC400', ACID = '#C8FF4D', SCRIPT = 'Pacifico, cursive';
  const grain = c => c.createPattern(sprite('grain', 256, 256, m => { const R = rng(5); for (let i = 0; i < 9000; i++) { m.fillStyle = R() > .5 ? 'rgba(255,255,255,.2)' : 'rgba(60,0,60,.13)'; m.fillRect(R() * 256 - 128, R() * 256 - 128, 2, 2); } }), 'repeat');
  const band = (c, x, y, rot, t, label, dir, length = 0) => { // with a length: a piece stuck on a corner
    const cv = sprite('band-' + label, 3000, 112, m => { m.fillStyle = ACID; m.fillRect(-1500, -56, 3000, 112); m.fillStyle = grain(m); m.fillRect(-1500, -56, 3000, 112); m.fillStyle = INK; m.fillRect(-1500, -56, 3000, 7); m.fillRect(-1500, 49, 3000, 7); const parts = label.split('·').map(p => p.trim()).filter(Boolean), n = parts.length, w = 1000 / n; for (let i = -3 * n; i < 3 * n; i++) text(m, n > 1 ? parts[((i % n) + n) % n] + ' ·' : label, i * w + (n > 1 ? w / 2 : 0), 25, { size: 68, font: D, weight: 900, color: INK, align: 'center', max: w - 40 }); });
    c.save(); c.translate(x, y); c.rotate(rot); if (length) { c.beginPath(); c.rect(-length / 2, -56, length, 112); c.clip(); } c.drawImage(cv, -1500 + (t === null ? 0 : dir * 1000 * ((t / 5) % 1)), -56); c.restore();
  };
  const smiley = (c, x, y, r, t) => put(c, sprite('smiley', 360, 400, m => {
    m.translate(0, -20); m.lineCap = 'round'; m.strokeStyle = SUN; m.lineWidth = 24; m.beginPath(); m.arc(0, 0, 140, .3, 6.9); m.stroke(); m.lineWidth = 11; m.beginPath(); m.arc(4, 5, 151, 3.4, 5.6); m.stroke();
    m.lineWidth = 26; for (const a of [-38, 40]) { m.beginPath(); m.moveTo(a + 8, -66); m.lineTo(a - 4, -14); m.stroke(); } m.lineWidth = 24; m.beginPath(); m.arc(0, 10, 82, .12, Math.PI - .12); m.stroke();
    m.lineWidth = 10; for (const [a, b, l] of [[74, 52, 40], [60, 128, 56], [-70, 124, 36], [38, -20, 36]]) { m.beginPath(); m.moveTo(a, b); m.lineTo(a, b + l); m.stroke(); }
  }), x, y, r * 2.4, { rot: -.08 + .14 * wave(t, 2.5), sx: 1 + .05 * wave(t, 5 / 4), sy: 1 + .05 * wave(t, 5 / 4) });
  const peace = (c, x, y, h, rot, t, flip = 1) => {
    const cv = sprite('peace', 580, 680, m => {
      m.lineCap = m.lineJoin = 'round';
      const limbs = [[-56, 20, -79, -240, 70], [34, 10, 62, -270, 70], [76, 60, 108, -34, 64], [112, 96, 136, 14, 56]], fist = new Path2D('M-112 34 C-124 130 -84 190 -62 222 L-66 330 L86 330 L84 222 C128 180 152 120 140 50 C100 -10 -70 -20 -112 34Z'), thumb = [-60, 176, -236, -20, 60];
      const line = ([a, b, d, e, w], k, s) => { m.lineWidth = w + k; m.strokeStyle = s; m.beginPath(); m.moveTo(a, b); m.lineTo(d, e); m.stroke(); };
      m.lineWidth = 34; m.strokeStyle = '#fff'; m.stroke(fist); [...limbs, thumb].forEach(l => line(l, 34, '#fff')); m.lineWidth = 16; m.strokeStyle = '#7A0048'; m.stroke(fist); [...limbs, thumb].forEach(l => line(l, 16, '#7A0048'));
      m.fillStyle = lin(m, -120, 0, 150, 120, '#FF9AD3', PINK, '#D61C84'); m.fill(fist); limbs.forEach((l, i) => { if (i > 1) line(l, 10, '#7A0048'); line(l, 0, i > 1 ? '#FF6FBE' : '#FF7CC6'); line([l[0] - 13, l[1], l[2] - 13, l[3] + 4, 14], 0, '#FFC1E4'); });
      line(thumb, 0, '#FF7CC6'); line([-128, 76, -238, -26, 13], 0, '#FFC1E4');
      m.lineWidth = 6; m.strokeStyle = '#B8126F'; for (const [a, b, d, e] of [[-104, -120, -66, -128], [-94, -54, -54, -60], [44, -126, 84, -120], [32, -62, 72, -54], [-30, 190, 60, 206], [-56, 96, 20, 70]]) { m.beginPath(); m.moveTo(a, b); m.quadraticCurveTo((a + d) / 2, b + 12, d, e); m.stroke(); }
      m.fillStyle = 'rgba(122,0,72,.4)'; for (let j = 0; j < 11; j++) for (let i = 0; i < 9 - j % 2; i++) { const a = 4 + i * 14 + (j % 2) * 7, b = 178 + j * 14; if (a < 76 + (j < 4 ? 30 : 0)) { m.beginPath(); m.arc(a, b, 1.5 + i * .5, 0, 7); m.fill(); } }
      m.fillStyle = '#fff'; m.fillRect(-92, 316, 206, 24);
    });
    // motion blur: the hand smeared sideways (the average of many shifted copies), then softened by drawing it small and back up
    const smear = sprite('peace-blur', 660, 680, m => {
      for (let i = 0; i < 16; i++) { m.globalAlpha = 1 / (i + 1); m.drawImage(cv, -290 + 30 - i * 5, -340); }
      const small = document.createElement('canvas'); small.width = 165; small.height = 170; const q = small.getContext('2d'); q.drawImage(m.canvas, 0, 0, 165, 170);
      m.globalAlpha = 1; m.clearRect(-330, -340, 660, 680); m.imageSmoothingQuality = 'high'; m.drawImage(small, -330, -340, 660, 680);
    });
    const w = h * 580 / 680; c.save(); c.translate(x, y); c.scale(flip, 1); c.rotate(rot + .1 * wave(t, 5 / 4)); c.drawImage(smear, -w / 2 - w * 50 / 580, -h * .62, w * 660 / 580, h); c.globalAlpha = .55; c.drawImage(cv, -w / 2, -h * .62, w, h); c.restore();
  };
  // the same sticker look for the other things: white edge, dark outline, pink
  const sticker = (m, parts) => { m.lineJoin = m.lineCap = 'round'; for (const [w, s] of [[36, '#fff'], [16, '#7A0048']]) parts.forEach(([p]) => { m.lineWidth = w; m.strokeStyle = s; m.stroke(p); }); parts.forEach(([p, fill]) => { m.lineWidth = 8; m.strokeStyle = '#7A0048'; m.stroke(p); m.fillStyle = fill; m.fill(p); }); };
  const dots = (m, x, y, cols, rows) => { m.fillStyle = 'rgba(122,0,72,.4)'; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { m.beginPath(); m.arc(x + i * 14 + (j % 2) * 7, y + j * 13, 1.5 + i * .45, 0, 7); m.fill(); } };
  const megaphone = (c, x, y, w, rot, t) => { // speaks to the left; the waves come out of it
    const cv = sprite('megaphone', 520, 420, m => {
      const g = lin(m, 0, -130, 0, 130, '#FF9AD3', PINK, '#D61C84');
      sticker(m, [[new Path2D('M60 50 L120 50 L146 172 Q148 188 132 188 L92 188 Q78 188 76 174Z'), '#D61C84'], [new Path2D('M-112 -132 L96 -62 L96 62 L-112 132Z'), g], [new Path2D('M96 -66 L162 -66 Q196 -66 196 -32 L196 32 Q196 66 162 66 L96 66Z'), '#FFC1E4'], [new Path2D('M-112 -146 C-74 -146 -74 146 -112 146 C-150 146 -150 -146 -112 -146Z'), '#7A0048'], [new Path2D('M196 -22 L214 -22 L214 22 L196 22Z'), SUN]]);
      m.fillStyle = '#FF6FBE'; m.beginPath(); m.ellipse(-112, 0, 15, 96, 0, 0, 7); m.fill(); m.strokeStyle = '#FFD3EA'; m.lineWidth = 12; m.beginPath(); m.moveTo(-64, -92); m.lineTo(70, -48); m.stroke(); dots(m, -50, 34, 9, 4); text(m, 'PR', 146, 20, { size: 46, font: D, weight: 900, color: '#B0127A', align: 'center' });
    });
    c.save(); c.translate(x, y); c.rotate(rot + .05 * wave(t, 5 / 4)); c.scale(w / 520, w / 520); c.drawImage(cv, -260, -210); c.lineCap = 'round';
    for (let i = 0; i < 3; i++) { c.globalAlpha = t === null ? 1 : .25 + .75 * Math.max(0, wave(t, 5 / 6, -i * .2)); for (const [lw, s] of [[26, '#7A0048'], [14, SUN]]) { c.lineWidth = lw; c.strokeStyle = s; c.beginPath(); c.arc(-130, 0, 70 + i * 42, Math.PI - .5, Math.PI + .5); c.stroke(); } } c.restore();
  };
  const reporter = (c, x, y, h, rot, t) => {
    const cv = sprite('reporter', 340, 640, m => {
      const ball = new Path2D(); ball.arc(0, -200, 88, 0, 7);
      sticker(m, [[new Path2D('M-44 10 L44 10 L28 282 Q26 296 12 296 L-12 296 Q-26 296 -28 282Z'), lin(m, -44, 0, 44, 0, '#FF9AD3', PINK, '#D61C84')], [ball, lin(m, -88, -288, 88, -112, '#FFD3EA', '#FF6FBE', '#B0127A')], [new Path2D('M-116 -116 L116 -116 L116 30 L-116 30Z'), SUN]]);
      m.save(); m.clip(ball); m.strokeStyle = 'rgba(122,0,72,.45)'; m.lineWidth = 5; for (let i = -7; i < 8; i++) { m.beginPath(); m.moveTo(i * 24 - 100, -300); m.lineTo(i * 24 + 100, -100); m.moveTo(i * 24 + 100, -300); m.lineTo(i * 24 - 100, -100); m.stroke(); } m.restore(); box(m, -116, -116, 232, 146, SUN, 0, 8, '#7A0048');
      text(m, 'PRESS', 0, -38, { size: 58, font: D, weight: 900, color: '#E3122B', align: 'center', max: 200 }); text(m, "IKOM '19", 0, 8, { size: 34, font: P, color: '#7A0048', align: 'center', max: 200 }); box(m, -13, 74, 26, 46, '#7A0048', 13); box(m, -7, 80, 14, 16, LIME, 7);
    });
    const w = h * 340 / 640; c.save(); c.translate(x, y); c.rotate(rot + .07 * wave(t, 5 / 3)); c.drawImage(cv, -w / 2, -h / 2, w, h); c.restore();
  };
  const script = (c, big, small, x) => {
    c.save(); c.translate(x, 176); c.rotate(-.07); c.textAlign = 'center'; c.lineJoin = 'round'; c.font = `150px ${SCRIPT}`; const w = c.measureText(big).width; if (w > 700) c.font = `${150 * 700 / w}px ${SCRIPT}`;
    for (const [lw, s] of [[52, '#B0127A'], [40, '#FFB8E1']]) { c.lineWidth = lw; c.strokeStyle = s; c.strokeText(big, 0, 20); } c.fillStyle = SUN; c.fillText(big, 0, 20); c.lineWidth = 3; c.strokeStyle = '#D98A00'; c.strokeText(big, 0, 20);
    for (const [a, b, r] of [[-410, 10, 46], [414, -14, 40]]) { star(c, a, b, r * 1.35, '#FFB8E1'); star(c, a, b, r, lin(c, a, b - r, a, b + r, '#fff', '#C7CEDB', '#8C93A3', '#F4F6FA'), 5); } c.restore();
    box(c, x - 250, 244, 500, 56, INK, 28); text(c, small, x, 284, { size: 36, font: P, color: '#fff', align: 'center', max: 440 });
  };
  const TAPE = "STILL US · IKOM '19 ·";
  const popFrame = (id, cols, rows) => {
    const [y, h, gap] = [0, 0, [350, 1140, 80], [350, 750, 70], [350, 548, 64]][rows], edge = k => y + k * (h + gap) - gap / 2, W = cols * 1000;
    const clip = (c, i, fn) => { c.save(); c.translate(i * 1000, 0); c.beginPath(); c.rect(0, 0, 1000, 3000); c.clip(); fn(); c.restore(); };
    return {
      id, name: 'Retro pop', w: W, h: 3000, slots: grid(cols, rows, 90, y, 820, h, 180, gap, 20),
      base(c) {
        // waves of colour, other colours on each strip, with dots and daisies
        for (let i = 0; i < cols; i++) clip(c, i, () => {
          const col = i ? ['#FF5DB8', '#FFB3E0', '#FF8A5C', '#FFD1EC', '#B14DFF'] : ['#6A4BFF', '#A78BFF', '#2FC4F5', '#C9F3FF', '#FF5DB8'], wave = (x, y) => x + 80 * Math.sin(y / 210 + i * 2) + 34 * Math.sin(y / 97);
          for (let n = -1; n < 13; n++) { c.beginPath(); c.moveTo(wave(n * 96, 0), 0); for (let y = 0; y <= 3000; y += 20) c.lineTo(wave(n * 96, y), y); c.lineTo(1200, 3000); c.lineTo(1200, 0); c.fillStyle = col[(n + 5) % 5]; c.fill(); }
          c.fillStyle = 'rgba(255,255,255,.5)'; for (let y = 0; y < 20; y++) for (let x = 0; x < 29; x++) for (const Y of [y * 18, 3000 - y * 18]) { c.beginPath(); c.arc(x * 36 + (y % 2) * 18, Y, 9 * (1 - y / 20), 0, 7); c.fill(); }
          const R = rng(31 + i), outer = i ? 1 : 0, face = sprite('cat', 132, 120, m => pix(m, CAT, -66, -60, 12, { '#': INK, o: '#fff', '*': '#FF8CCB' })), grin = sprite('grin', 120, 120, m => { m.beginPath(); m.arc(0, 0, 54, 0, 7); m.fillStyle = SUN; m.fill(); m.lineWidth = 7; m.strokeStyle = INK; m.stroke(); m.fillStyle = INK; m.fillRect(-22, -26, 11, 22); m.fillRect(11, -26, 11, 22); m.beginPath(); m.arc(0, 4, 30, .3, Math.PI - .3); m.stroke(); });
          for (let n = 0; n < 26; n++) {
            const side = cols > 1 ? (n % 2 ? outer : 1 - outer) : n % 2, x = side ? 920 + R() * 60 : 20 + R() * 60, y = 60 + n * 115, z = 38 + R() * 26, a = R() * 6, inner = cols > 1 ? side !== outer : side === 1;
            if (inner) { if (y < 300) continue; const k = Math.floor(n / 2) % 3; c.save(); c.translate(x, y); c.rotate((a / 6 - .5) * 1.4); if (k === 0) star(c, 0, 0, z * .95, lin(c, 0, -z, 0, z, '#fff', '#C7CEDB', '#8C93A3', '#F4F6FA'), 6); else c.drawImage(k === 1 ? face : grin, -z * .8, -z * .75, z * 1.6, z * 1.6 * (k === 1 ? 120 / 132 : 1)); c.restore(); continue; } // each one tipped its own way
            for (const [k, f] of [[1.2, INK], [1, ['#fff', '#FFE66B', '#C8FF4D'][n % 3]]]) for (let p = 0; p < 6; p++) { c.beginPath(); c.arc(x + Math.cos(a + p * tau / 6) * z * .6, y + Math.sin(a + p * tau / 6) * z * .6, z * .36 * k, 0, 7); c.fillStyle = f; c.fill(); } c.beginPath(); c.arc(x, y, z * .4, 0, 7); c.fillStyle = PINK; c.fill(); c.lineWidth = 5; c.strokeStyle = INK; c.stroke();
          }
        });
        c.fillStyle = grain(c); c.fillRect(0, 0, W, 3000);
      },
      // the tape runs behind the pictures at one gap and over them at the next
      gaps(c, t, front) { for (let i = 0; i < cols; i++) clip(c, i, () => { for (let k = 1; k <= rows; k++) if (((k + i) % 2 === 0) === front) band(c, 500, edge(k) + (front ? 0 : 20), (k + i) % 4 < 2 ? .1 : -.12, t, TAPE, k % 2 ? 1 : -1); if (front) band(c, i ? 892 : 108, edge(rows) - gap / 2 - 24, i ? -.78 : .78, null, "IKOM '19", 1, 480); else band(c, 900, y + h * .62, (i ? 1 : -1) * 1.2, t, TAPE, -1); }); },
      under(c, t) { c.save(); c.beginPath(); c.rect(0, y, W, 3000); c.clip(); this.gaps(c, t, false); c.restore(); },
      over(c, g) {
        this.slots.forEach((s, i) => { box(c, s.x - 10, s.y - 10, s.w + 20, s.h + 20, null, 30, 40, INK); box(c, s.x - 10, s.y - 10, s.w + 20, s.h + 20, null, 30, 26, ['#fff', '#C8FF4D', '#FFB3E0', '#A8E9FF'][(i + Math.floor(i / 2)) % 4]); box(c, s.x - 1, s.y - 1, s.w + 2, s.h + 2, null, 22, 6, lin(c, 0, s.y, 0, s.y + s.h, '#fff', '#8C93A3', '#F4F6FA', '#AEB6C8', '#fff')); });
        script(c, "Class of '19", 'Ikom Fisip Untan', 500); if (cols > 1) script(c, 'Seven Years Later', 'Chrome Nostalgia Edition', 1500);
        for (let i = 0; i < cols; i++) { box(c, i * 1000 + 250, 2880, 500, 66, INK, 33); text(c, i ? `${DATE}` : `Still us  No. ${no3(g)}`, i * 1000 + 500, 2926, { size: 34, font: P, color: i ? LIME : '#fff', align: 'center', max: 440 }); }
      },
      anim(c, t) {
        this.gaps(c, t, true);
        clip(c, 0, () => { smiley(c, 120, 400, 108, t); peace(c, 880, edge(1) + 30, 290, .42, t); if (cols > 1) tape(c, 150, rows > 2 ? edge(2) + 10 : edge(2) - 330, 250, -.22, t, "Ikom '19"); else { reporter(c, 130, edge(2), 400, -.2, t); megaphone(c, 846, edge(3) + 10, 330, .1, t); } if (cols > 1 && rows > 3) reporter(c, 880, edge(3) + 10, 360, .2, t); cat(c, 200, 760, 2880, t, 150); });
        if (cols > 1) clip(c, 1, () => { const u = t === null ? null : t + 1.7; megaphone(c, 840, edge(1), 360, .1, u); reporter(c, 130, rows > 2 ? edge(2) + 10 : 2600, 420, -.18, u); smiley(c, 880, 400, 104, u); loves(c, [[80, 700], [930, 2000], [500, 2880]], u, 70, 260); });
      },
      sparks: [[910, 350, 90], [90, edge(1), 80], ...(cols > 1 ? [[1090, 350, 90], [1910, edge(2), 80]] : [])],
    };
  };

  // the right strip has its own words, so the two are a pair and not a copy
  const RIGHT = {
    media: { VIP: 'IKOM\n2019', Akses: 'Class of', IKOBASIK: 'FISIP', '4.0': 'UNTAN', 'Media pass': 'Press crew', 'Seven Years Later': 'Long Time No See', 'Seven Years Later  *  Chrome Nostalgia Edition  *  Class of 2019': 'Still the same crew  *  Back like 2019  *  Long time no see' },
    kaset: { 'IKOM UNTAN': "CLASS OF '19", 'Seven Years Later': 'The same song on repeat', 'Mixtape 2019': 'Side B' },
    bling: { 'IKOBASIK 4.0': "IKOM '19", 'Seven Years Later': 'Still Shining', 'Class of 2019': 'Chrome Nostalgia Edition' },
    disc: { "Hits of '19": "Back 2 '19", 'The best of 2019': 'Our Greatest Hits', 'Seven Years Later': 'Long Time No See' },
    kupu: { "Class of '19": 'Butterfly Era', 'Seven Years Later': 'Chrome Nostalgia Edition', 'Ikom Fisip Untan': 'Long Time No See' },
    disko: { "IKOM '19": "CLASS OF '19", 'Seven Years Later': 'Chrome Nostalgia Edition' },
    holo: { 'IKOBASIK 4.0': "CLASS OF '19", 'Chrome Nostalgia Edition': 'Ikom Fisip Untan', 'Seven Years Later': 'Long Time No See', 'Ilmu Komunikasi FISIP UNTAN 2019': 'Same People, New Stories', 'Day pass': 'Back pass', '4.0': "'19" },
    putih: { "Class of '19": 'Back in Frame', 'Seven Years Later': 'Chrome Nostalgia Edition', 'Ikom Fisip Untan': 'Long Time No See' },
    mutiara: { 'IKOBASIK 4.0': "CLASS OF '19", 'Chrome Nostalgia Edition': 'Ikom Fisip Untan', 'Seven Years Later': 'Long Time No See', '2019': 'Side B' },
  };
  const TINT = { bling: ['hue', '#8E6BFF', 1], kaset: ['color', '#FF8CCB', .5] }; // and some their own colour: violet, a pink boombox
  /* every strip also as "2 strip": twice the same strip on a 4×6 inch sheet, with 2, 3 or 4 pictures in each */
  const pair = (f, rows) => {
    const a = f.slots, gap = a[1].y - a[0].y - a[0].h, h = (a[3].y + a[3].h - a[0].y - gap * (rows - 1)) / rows, bottom = a[3].y + a[3].h;
    // decorations sit on the corners between two pictures: with fewer pictures they move along, so they never cover a face
    const fit = y => { if (y < a[0].y + 60 || y > bottom - 60) return y; const k = [1, 2, 3].reduce((m, n) => Math.abs(a[n].y - gap / 2 - y) < Math.abs(a[m].y - gap / 2 - y) ? n : m, 1), off = y - a[k].y + gap / 2; return (rows === 4 ? a[k].y - gap / 2 : k === 3 ? bottom : a[0].y + Math.min(k, rows - 1) * (h + gap) - gap / 2) + (rows === 4 ? off : Math.max(-50, Math.min(50, off))); };
    const one = { ...f, fit, sparks: f.sparks?.map(([x, y, r]) => [x, fit(y), r]), slots: a.slice(0, rows).map((s, i) => ({ ...s, y: a[0].y + i * (h + gap), h })) };
    const both = fn => function (c, x) { for (const dx of [0, 1000]) { c.save(); c.translate(dx, 0); c.beginPath(); c.rect(0, 0, 1000, 3000); c.clip(); words = dx ? RIGHT[f.id] : null; side = dx ? 1 : 0; paired = true; try { one[fn](c, dx && typeof x === 'number' ? x + 1.7 : x); } finally { words = null; side = 0; paired = false; } if (dx && fn === 'base' && TINT[f.id]) { const [mode, color, a] = TINT[f.id]; c.globalCompositeOperation = mode; c.globalAlpha = a; c.fillStyle = color; c.fillRect(0, 0, 1000, 3000); } c.restore(); } }; // the right one also moves a little later
    return { id: f.id + { 2: 'empat', 3: 'enam', 4: 'lapan' }[rows], name: f.name, w: 2000, h: 3000, slots: one.slots.flatMap(s => [s, { ...s, x: s.x + 1000 }]), base: both('base'), over: both('over'), under: f.under && both('under'), anim: f.anim && both('anim'), sparks: one.sparks && [...one.sparks, ...one.sparks.map(([x, y, r]) => [2000 - x, y, r])] };
  };
  STRIPS.forEach(f => { f.fit = y => y; });

  /* 4R designs: one sheet, the pictures in different sizes. Between y = 270 and 1610; the title is above it, the footer below. */
  const LAYOUT = {
    hero: [[60, 270, 1080, 800], [60, 1098, 341, 512], [429, 1098, 342, 512], [799, 1098, 341, 512]],
    steps: [[60, 270, 526, 780], [614, 270, 526, 532], [60, 1078, 526, 532], [614, 830, 526, 780]],
    middle: [[60, 270, 526, 390], [614, 270, 526, 390], [60, 688, 1080, 504], [60, 1220, 526, 390], [614, 1220, 526, 390]],
    six: [[60, 270, 711, 884], [799, 270, 341, 428], [799, 726, 341, 428], [60, 1182, 341, 428], [429, 1182, 342, 428], [799, 1182, 341, 428]],
  };
  const sheet = (id, name, layout, r, rest) => ({ id, name, w: 1200, h: 1800, slots: LAYOUT[layout].map(([x, y, w, h]) => ({ x, y, w, h, r })), over() {}, ...rest });
  const footer = (c, g, color, { x = 60, align = 'left' } = {}) => { text(c, 'Seven Years Later', x, 1712, { size: 50, font: D, weight: 900, color, align, max: 640 }); text(c, `${DATE}  No. ${no3(g)}`, x, 1758, { size: 30, font: P, color, align }); };
  const holoFill = (c, x, y) => { const g = c.createConicGradient(.6, x, y); [ROSE, LAV, ICE, LIME, '#fff', ROSE, ICE, LAV, '#fff', LIME, ROSE].forEach((s, i, a) => g.addColorStop(i / (a.length - 1), s)); return g; };
  const KUPU = [['#FF9AD3', '#FF3EA5', '#6C1B8C'], ['#A8E9FF', '#38B6E8', '#2A1E8C'], ['#D9CCFF', '#8E7BFF', '#3A1E8C'], ['#C8FFF4', '#3ED6B8', '#0E5A6C'], ['#FFD6C2', '#FF7A8A', '#8C1B3A'], ['#FFF2B8', '#FFB020', '#7A4A00']];
  const FLY = [['#FF9AD3', '#FF3EA5', '#6C1B8C'], ['#A8E9FF', '#38B6E8', '#2A1E8C'], ['#D9CCFF', '#8E7BFF', '#3A1E8C']];
  const SHEETS = [
    sheet('mediabesar', 'Media pass', 'steps', 20, {
      base(c, g) {
        cover(c, night, 0, 0, 1200, 1800); box(c, 18, 18, 1164, 1764, holoFill(c, 700, 900), 54, 8); box(c, 34, 34, 1132, 1732, null, 42, 6, 'rgba(255,255,255,.7)'); box(c, 520, 44, 160, 30, INK, 15);
        chrome(c, 'VIP', 60, 228, 190, { align: 'left', max: 380 }); text(c, 'Media pass', 1140, 118, { size: 36, font: P, align: 'right' }); text(c, 'IKOBASIK 4.0', 1140, 178, { size: 56, font: D, weight: 900, align: 'right', max: 620 }); text(c, 'Chrome Nostalgia Edition', 1140, 226, { size: 30, font: P, align: 'right' });
        this.slots.forEach(s => { box(c, s.x + 7, s.y + 8, s.w, s.h, INK, s.r, 8); box(c, s.x, s.y, s.w, s.h, '#fff', s.r, 10); }); footer(c, g, INK); bars(c, 60, 1640, 300, 26);
      },
      anim(c, t) { sheen(c, 1200, 1800, t); tape(c, 1010, 1690, 220, -.08, t, '2019'); cat(c, 430, 800, 1664, t, 100); loves(c, [[600, 820], [600, 1500]], t, 50, 240); },
      sparks: [[60, 60, 90], [1140, 60, 80], [586, 268, 70], [614, 1610, 80], [1140, 830, 80], [60, 1070, 70]],
    }),
    sheet('kasetbesar', 'Boombox', 'hero', 12, {
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 1200, 1800, '#FF8CCB', '#C9B8FF', '#8FE0FF', '#FF8CCB'); c.fillRect(0, 0, 1200, 1800); box(c, 16, 16, 1168, 1768, lin(c, 0, 16, 1184, 1784, '#FDFEFF', '#C7CEDB', '#F4F6FA', '#AEB6C8', '#EEF1F7'), 48, 9);
        for (const x of [142, 1058]) for (const [r, f] of [[104, INK], [95, '#8C93A3'], [84, '#2B2640']]) { c.beginPath(); c.arc(x, 144, r, 0, 7); c.fillStyle = f; c.fill(); }
        chrome(c, 'IKOM UNTAN', 600, 142, 92, { max: 660 }); box(c, 290, 172, 620, 62, '#07060B', 10, 5);
        this.slots.forEach(s => { box(c, s.x - 10, s.y - 10, s.w + 20, s.h + 20, '#2B2640', 18, 4); box(c, s.x - 4, s.y - 4, s.w + 8, s.h + 8, '#07060B', 14, 3, LIME); });
        box(c, 60, 1640, 1080, 122, '#07060B', 14, 5); text(c, 'Seven Years Later', 90, 1700, { size: 46, font: P, color: LIME, max: 640 }); text(c, `${DATE}  No. ${no3(g)}`, 90, 1744, { size: 28, font: P, color: '#9BC46A' });
      },
      anim(c, t) {
        const cone = sprite('cone2', 200, 200, m => { const g = m.createRadialGradient(0, 0, 8, 0, 0, 94); g.addColorStop(0, '#6F688F'); g.addColorStop(.36, '#3B3558'); g.addColorStop(.4, '#FF4FAE'); g.addColorStop(.5, '#FF9AD3'); g.addColorStop(.55, '#3B3558'); g.addColorStop(1, '#16131C'); m.beginPath(); m.arc(0, 0, 94, 0, 7); m.fillStyle = g; m.fill(); });
        const k = 1 + .07 * Math.max(0, wave(t, .5)); for (const x of [142, 1058]) put(c, cone, x, 144, 170, { sx: k, sy: k });
        for (let i = 0; i < 29; i++) { const n = t === null ? 1 + (i * 7) % 5 : 1 + Math.round(2.2 + 2.2 * Math.sin(tau * (t / [1, 5 / 7, 5 / 4][i % 3] + i * .23))); for (let j = 0; j < n; j++) { c.fillStyle = j > 3 ? PINK : j > 2 ? '#FFD95A' : LIME; c.fillRect(304 + i * 20.6, 220 - j * 9, 15, 6); } }
        tape(c, 1020, 1700, 170, 0, t, 'Side A'); cat(c, 180, 860, 1640, t, 110); loves(c, [[415, 1600], [785, 1600]], t, 50, 260);
      },
      sparks: [[60, 270, 80], [1140, 1070, 90], [60, 1600, 70], [1140, 270, 60]],
    }),
    sheet('blingbesar', 'Bling', 'hero', 6, {
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 1200, 1800, '#FF6FBE', '#F22C95', '#FF7CC6', '#D91682'); c.fillRect(0, 0, 1200, 1800); glitter(c, 1200, 1800, 4200, ['#fff', '#FFC1E4', '#FF9AD3', '#B8006B'], 13, 5);
        studs(c, { x: 36, y: 36, w: 1128, h: 1728 }, 14, 40, 14, [CRYSTAL, CRYSTAL, RUBY]); chrome(c, 'IKOBASIK 4.0', 600, 196, 140, { max: 860, shadow: '#7A0048' });
        this.slots.forEach(s => { box(c, s.x - 13, s.y - 13, s.w + 26, s.h + 26, INK, 16); studs(c, s, 5, 24, 10, [CRYSTAL]); }); text(c, 'Seven Years Later', 600, 1700, { size: 50, font: D, weight: 900, color: '#fff', align: 'center' }); text(c, `${DATE}  No. ${no3(g)}`, 600, 1742, { size: 28, font: P, color: '#fff', align: 'center' });
      },
      anim(c, t) { beatHeart(c, 136, 1684, 42, 'ruby', [RUBY, RUBY, CRYSTAL], t); beatHeart(c, 1064, 1684, 42, 'ruby', [RUBY, RUBY, CRYSTAL], t, .5); beatHeart(c, 1120, 286, 46, 'aqua', [AQUA, CRYSTAL], t); beatHeart(c, 84, 1084, 46, 'grape', [GRAPE, CRYSTAL], t, .5); loves(c, [[415, 1600], [785, 1600]], t, 50, 260); },
      sparks: [[70, 270, 100], [1140, 1070, 110], [240, 110, 90], [970, 190, 100], [60, 1610, 90], [1130, 1600, 100], [600, 1090, 80]],
    }),
    sheet('kupubesar', 'Butterfly', 'steps', 56, {
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 900, 1800, '#C9B8FF', '#9CDCFF', '#E6C8FF', '#FFB8E1', '#A9B8FF'); c.fillRect(0, 0, 1200, 1800); glitter(c, 1200, 1800, 6000, ['#fff', '#fff', '#8E7BFF', '#54C4F0', '#FF9AD3'], 29, 5);
        chrome(c, "Class of '19", 600, 190, 136, { max: 880, shadow: '#6C5CFF' }); this.slots.forEach(s => { c.save(); c.shadowColor = '#6C5CFF'; c.shadowBlur = 30; box(c, s.x, s.y, s.w, s.h, '#fff', s.r, 20, '#fff'); c.restore(); box(c, s.x - 11, s.y - 11, s.w + 22, s.h + 22, null, s.r + 11, 4, '#6C5CFF'); });
        footer(c, g, '#2A1E8C', { x: 600, align: 'center' });
      },
      anim(c, t) { [[92, 290, 124, -.4, 0], [1112, 300, 70, .4, 3], [584, 1066, 52, .1, 2], [130, 1690, 92, -.25, 4], [1070, 1690, 132, .3, 1], [40, 980, 58, -.5, 5]].forEach(([x, y, s, r, k]) => butterfly(c, x, y, s, r, t, KUPU[k])); },
      sparks: [[600, 270, 80], [60, 1050, 90], [1140, 820, 90], [600, 1600, 80], [160, 110, 90], [1050, 110, 90]],
    }),
    sheet('malambesar', 'Night sky', 'middle', 20, {
      base(c, g) {
        c.fillStyle = '#110E18'; c.fillRect(0, 0, 1200, 1800); cover(c, night, 0, 0, 1200, 1800); box(c, 22, 22, 1156, 1756, null, 40, 10, holoFill(c, 600, 900)); chrome(c, 'IKOBASIK 4.0', 600, 180, 140, { max: 920 }); text(c, 'Chrome Nostalgia Edition', 600, 238, { size: 32, font: P, color: ICE, align: 'center' });
        this.slots.forEach((s, i) => { const col = [PINK, ICE, LAV, LIME, ROSE][i]; c.save(); c.shadowColor = col; c.shadowBlur = 34; box(c, s.x - 7, s.y - 7, s.w + 14, s.h + 14, col, s.r + 7); c.restore(); }); footer(c, g, '#fff');
      },
      anim(c, t) { tape(c, 1010, 1700, 200, -.08, t, 'Side A'); cat(c, 160, 780, 1650, t, 100); loves(c, [[600, 640], [600, 1560]], t, 54, 240); },
      sparks: [[70, 80, 110], [1130, 90, 120], [60, 688, 90], [1140, 1190, 100], [600, 270, 70], [1140, 270, 80], [60, 1610, 80], [800, 1720, 70]],
    }),
    sheet('denimbesar', 'Denim', 'middle', 4, {
      base(c, g) {
        denimBg(c, 1200, 1800); const R = rng(43);
        const stitch = (x, y, w, h, r) => { c.save(); c.setLineDash([18, 9]); c.lineCap = 'round'; box(c, x + 2, y + 3, w, h, null, r, 6, 'rgba(10,20,50,.55)'); box(c, x, y, w, h, null, r, 5, '#FFB454'); c.restore(); };
        stitch(22, 22, 1156, 1756, 30); chrome(c, 'IKOBASIK 4.0', 600, 190, 140, { max: 900 });
        this.slots.forEach(s => { c.fillStyle = 'rgba(10,20,50,.45)'; c.fillRect(s.x - 4, s.y - 2, s.w + 18, s.h + 18); c.fillStyle = '#F7F9FD'; c.fillRect(s.x - 10, s.y - 10, s.w + 20, s.h + 20); stitch(s.x - 5, s.y - 5, s.w + 10, s.h + 10, 4); });
        box(c, 256, 1648, 688, 116, '#B0713C', 10, 5); stitch(268, 1660, 664, 92, 6); text(c, 'Seven Years Later', 600, 1710, { size: 44, font: D, weight: 900, align: 'center', max: 600 }); text(c, `${DATE}  No. ${no3(g)}`, 600, 1742, { size: 24, font: P, align: 'center' });
      },
      anim(c, t) { beatHeart(c, 146, 1700, 46, 'belt', [RUBY, CRYSTAL], t); beatHeart(c, 1054, 1700, 46, 'belt', [RUBY, CRYSTAL], t, .5); cat(c, 330, 800, 1650, t, 100); loves(c, [[600, 640], [600, 1200]], t, 50, 220); },
      sparks: [[60, 270, 90], [1140, 660, 90], [60, 1200, 90], [1140, 1610, 90], [230, 110, 80], [960, 190, 90]],
    }),
    sheet('lovebesar', 'Love', 'six', 20, {
      base(c, g) {
        c.fillStyle = '#FFD3EA'; c.fillRect(0, 0, 1200, 1800); c.fillStyle = 'rgba(255,79,174,.28)'; for (let i = 0; i < 20; i += 2) c.fillRect(i * 60, 0, 60, 1800); for (let j = 0; j < 30; j += 2) c.fillRect(0, j * 60, 1200, 60);
        chrome(c, "Love, '19", 600, 190, 140, { max: 860 }); this.slots.forEach((s, i) => { box(c, s.x - 1, s.y + 1, s.w + 12, s.h + 14, INK, s.r + 8); box(c, s.x - 8, s.y - 8, s.w + 16, s.h + 16, i % 2 ? '#fff' : PINK, s.r + 8, 5); });
        box(c, 250, 1652, 700, 112, INK, 56); text(c, 'Seven Years Later', 600, 1712, { size: 44, font: D, weight: 900, color: '#fff', align: 'center', max: 600 }); text(c, `${DATE}  No. ${no3(g)}`, 600, 1746, { size: 26, font: P, color: ROSE, align: 'center' });
      },
      anim(c, t) { beatHeart(c, 110, 130, 48, 'ruby', [RUBY, RUBY, CRYSTAL], t); beatHeart(c, 1090, 130, 48, 'ruby', [RUBY, RUBY, CRYSTAL], t, .5); beatHeart(c, 140, 1700, 48, 'aqua', [AQUA, CRYSTAL], t, .5); beatHeart(c, 1060, 1700, 48, 'grape', [GRAPE, CRYSTAL], t); cat(c, 340, 800, 1654, t, 104); loves(c, [[785, 1150], [415, 1600], [785, 1600]], t, 54, 280); },
      sparks: [[60, 270, 90], [770, 1154, 100], [1140, 270, 80], [60, 1610, 80], [1140, 1180, 90]],
    }),
    sheet('diskobesar', 'Disco', 'six', 18, {
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 0, 1800, '#2B0B57', '#12062E', '#3B0B5C', '#12062E'); c.fillRect(0, 0, 1200, 1800); c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = .34;
        ['#FF3EA5', '#38B6E8', '#8E7BFF', '#7CC41F', '#FF3EA5', '#FFB020', '#38B6E8', '#8E7BFF'].forEach((k, i) => { const a = .2 + i * .37; c.beginPath(); c.moveTo(600, -60); c.lineTo(600 + Math.cos(a) * 2400, -60 + Math.sin(a) * 2400); c.lineTo(600 + Math.cos(a + .14) * 2400, -60 + Math.sin(a + .14) * 2400); c.fillStyle = k; c.fill(); }); c.restore();
        glitter(c, 1200, 1800, 700, ['#fff', '#FF9AD3', '#8FE8FF', '#FFE48A'], 37, 7); chrome(c, "IKOM '19", 600, 190, 146, { max: 960 });
        this.slots.forEach((s, i) => { const k = ['#FF3EA5', '#38D6FF', '#B6F36A', '#FFB020', '#FF3EA5', '#38D6FF'][i]; c.save(); c.shadowColor = k; c.shadowBlur = 34; box(c, s.x, s.y, s.w, s.h, '#000', s.r, 14, k); c.restore(); box(c, s.x - 4, s.y - 4, s.w + 8, s.h + 8, null, s.r + 4, 3, '#fff'); }); footer(c, g, '#FFD3EA');
      },
      anim(c, t) { // the floor lights change on the beat
        const f = t === null ? 1 : Math.floor(t * 4); for (let i = 0; i < 10; i++) for (let j = 0; j < 2; j++) { const on = (i + j * 2 + f) % 4; box(c, 742 + i * 40, 1672 + j * 40, 34, 34, ['#FF3EA5', '#38D6FF', '#B6F36A', '#3B2468'][on], 6); } cat(c, 780, 1080, 1672, t, 96);
      },
      sparks: [[60, 270, 100], [770, 1154, 110], [1140, 270, 90], [1140, 1180, 90], [60, 1610, 90], [130, 90, 100], [1080, 110, 110], [415, 1182, 70]],
    }),
    sheet('mutiarabesar', 'Pearl', 'six', 24, {
      base(c, g) {
        c.fillStyle = '#fff'; c.fillRect(0, 0, 1200, 1800); c.globalAlpha = .34; c.fillStyle = lin(c, 0, 0, 1200, 1800, '#fff', ROSE, '#fff', LAV, '#fff', ICE, '#fff', ROSE, '#fff'); c.fillRect(0, 0, 1200, 1800); c.globalAlpha = 1;
        chrome(c, 'IKOBASIK 4.0', 60, 190, 120, { align: 'left', max: 720 }); text(c, 'Class of 2019', 1140, 186, { size: 34, font: P, align: 'right' }); this.slots.forEach(s => box(c, s.x, s.y, s.w, s.h, '#fff', s.r, 10)); footer(c, g, INK);
      },
      anim(c, t) { sheen(c, 1200, 1800, t); tape(c, 1010, 1700, 210, -.08, t, '2019'); [[1132, 278, 44, '#fff', 0], [770, 1168, 48, ROSE, .3], [66, 1604, 40, ICE, .6]].forEach(([x, y, r, col, p]) => put(c, sprite('star' + col, 240, 240, m => star(m, 0, 0, 100, col, 20)), x, y, r * 2.4, { rot: .5 * wave(t, 2.5, p), sx: 1 + .2 * wave(t, 5 / 4, p), sy: 1 + .2 * wave(t, 5 / 4, p) })); loves(c, [[820, 1760], [30, 900]], t, 44, 200); },
    }),
  ];

  const FRAMES = [
    popFrame('pop', 1, 4), ...STRIPS, ...[['empat', 2], ['enam', 3], ['lapan', 4]].flatMap(([n, rows]) => [popFrame('pop' + n, 2, rows), nightDuo('malam' + n, rows), loveDuo('love' + n, rows), ...STRIPS.map(f => pair(f, rows))]),
    {
      id: 'homepage', name: 'Homepage', w: 1200, h: 1800,
      slots: [{ x: 70, y: 348, w: 1060, h: 590 }, ...grid(2, 2, 70, 1000, 518, 300, 24, 24)],
      base(c, g) {
        c.fillStyle = '#D5DAE5'; c.fillRect(0, 0, 1200, 1800); bevel(c, 0, 0, 1200, 1800, 6);
        c.fillStyle = lin(c, 0, 0, 1200, 0, '#2A1E8C', '#6C5CFF', '#54C4F0'); c.fillRect(12, 12, 1176, 54);
        text(c, 'IKOBASIK 4.0 - Seven Years Later', 30, 50, { size: 28, font: P, color: '#fff', max: 900 }); winButtons(c, 1184, 18, 42);
        // address bar
        [['M24 -14 L4 0 L24 14'], ['M4 -14 L24 0 L4 14']].forEach(([d], i) => { c.save(); c.translate(34 + i * 62, 107); c.fillStyle = '#D5DAE5'; c.fillRect(-12, -26, 54, 52); bevel(c, -12, -26, 54, 52, 3); c.strokeStyle = INK; c.lineWidth = 6; c.stroke(new Path2D(d)); c.restore(); });
        c.fillStyle = '#fff'; c.fillRect(156, 80, 1022, 54); bevel(c, 156, 80, 1022, 54, 4, false);
        text(c, `ikobasik://angkatan2019/tamu/${no3(g)}`, 176, 117, { size: 28, font: B, color: '#2A1E8C' });
        // the page itself: starry wallpaper, as every homepage had
        c.save(); c.beginPath(); c.rect(22, 150, 1156, 1628); c.clip();
        c.fillStyle = '#120B45'; c.fillRect(22, 150, 1156, 1628);
        for (let y = 0; y < 14; y++) for (let x = 0; x < 10; x++) { const X = 40 + x * 124 + (y % 2) * 62, Y = 170 + y * 124; star(c, X, Y, 13, ['#FFE66B', '#8FE8FF', '#FF9AD3'][(x + y) % 3]); c.fillStyle = '#fff'; c.fillRect(X + 48, Y + 40, 4, 4); c.fillRect(X + 80, Y - 22, 4, 4); }
        c.restore(); bevel(c, 18, 146, 1164, 1636, 4, false);
        c.fillStyle = 'rgba(18,11,69,.88)'; c.fillRect(70, 170, 1060, 152);
        text(c, 'Selamat datang di homepage', 600, 212, { size: 30, font: P, color: '#FFE66B', align: 'center' });
        chrome(c, 'Seven Years Later', 600, 296, 78, { max: 980 });
        c.fillStyle = '#120B45'; c.fillRect(62, 992, 1076, 640);
        this.slots.forEach((s, i) => { c.fillStyle = i ? '#8FE8FF' : '#FF9AD3'; c.fillRect(s.x - 8, s.y - 8, s.w + 16, s.h + 16); });
        c.fillStyle = '#120B45'; c.fillRect(70, 946, 1060, 46);
        text(c, 'Foto-foto terbaru', 78, 978, { size: 26, font: P, color: '#8FE8FF' });
        text(c, `Update terakhir ${DATE}`, 1122, 978, { size: 26, font: P, color: '#FFE66B', align: 'right' });
        // footer: visitor counter and little badges
        c.fillStyle = '#120B45'; c.fillRect(70, 1640, 1060, 126);
        text(c, 'Pengunjung ke', 80, 1674, { size: 24, font: P, color: '#fff' });
        [...('000' + no3(g))].forEach((d, i) => { box(c, 80 + i * 46, 1688, 42, 62, '#000', 0, 3, '#6F7688'); text(c, d, 101 + i * 46, 1735, { size: 46, font: P, color: '#7CFF5B', align: 'center' }); });
        [['IKOBASIK', '4.0', PINK, INK], ['Class of', '2019', '#FFE66B', INK], ['Best viewed', '1024×768', '#54C4F0', INK]].forEach(([a, b, f, t], i) => { const x = 400 + i * 246; c.fillStyle = f; c.fillRect(x, 1660, 232, 90); bevel(c, x, 1660, 232, 90, 5, true, '#2b2440'); text(c, a, x + 116, 1698, { size: 25, font: P, color: t, align: 'center' }); text(c, b, x + 116, 1733, { size: 31, font: P, color: t, align: 'center' }); });
      },
      over() {},
      anim(c, t) {
        if (t !== null) { // blinking wallpaper stars and a blinking badge, as it should be
          for (let y = 0; y < 13; y++) for (const x of [46, 1154]) if ((y + Math.floor(t * 4) + (x > 600)) % 3 === 0) sparkle(c, [[x, 190 + y * 124, 60]], null);
          if (Math.floor(t * 2) % 2) { const b = Math.floor(t * 2 / 2) % 3; c.save(); c.globalCompositeOperation = 'difference'; c.fillStyle = '#fff'; c.fillRect(405 + b * 246, 1665, 222, 80); c.restore(); }
        }
        cat(c, 160, 900, 938, t, 120); loves(c, [[1090, 930], [1030, 940], [110, 930]], t, 60, 300);
        cursor(c, 1040 + 46 * wave(t, 5), 420 + 30 * wave(t, 2.5), 8);
      },
    },
    {
      id: 'desktop', name: 'Desktop', w: 1800, h: 1200,
      slots: [{ x: 196, y: 92, w: 744, h: 446 }, { x: 1010, y: 124, w: 744, h: 446 }, { x: 166, y: 634, w: 744, h: 446 }, { x: 980, y: 666, w: 744, h: 414 }],
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 0, 1200, '#7FC8F5', '#FFD0EA'); c.fillRect(0, 0, 1800, 1200); cover(c, sky, 0, 0, 1800, 1200);
        [[FOLDER, 'Foto', '#FFD95A'], [DISK, 'Skripsi', '#6C5CFF'], [FOLDER, 'Kenangan', ROSE]].forEach(([art, label, col], i) => { const y = 50 + i * 212; pix(c, art, 75 - art[1].length * 4, y, 8, { '#': INK, o: col, '*': '#fff' }); c.fillStyle = 'rgba(255,255,255,.82)'; c.fillRect(6, y + 80, 138, 32); text(c, label, 75, y + 104, { size: 23, font: P, align: 'center', max: 130 }); });
        const bar = [['#6C5CFF', '#54C4F0'], ['#C4177A', '#FF8CCB'], ['#1F7A4D', '#8FD94A'], ['#2A1E8C', '#B58CFF']];
        ['foto_01.jpg', 'foto_02.jpg', 'foto_03.jpg', 'foto_final_revisi.jpg'].forEach((t, i) => win(c, this.slots[i], t, 42, bar[i]));
        // taskbar
        c.fillStyle = lin(c, 0, 1118, 0, 1200, '#F4F6FA', '#B9C1D1'); c.fillRect(0, 1118, 1800, 82); c.fillStyle = '#fff'; c.fillRect(0, 1118, 1800, 4);
        box(c, 14, 1130, 250, 58, lin(c, 0, 1130, 0, 1188, '#FF8CCB', PINK), 29, 4); star(c, 52, 1159, 20); text(c, 'Mulai', 84, 1171, { size: 30, font: D, weight: 700 });
        c.fillStyle = '#DDE2EC'; c.fillRect(284, 1130, 620, 58); bevel(c, 284, 1130, 620, 58, 4, false); text(c, 'Seven Years Later', 304, 1169, { size: 28, weight: 700, max: 580 });
        text(c, `IKOBASIK 4.0 · No. ${no3(g)}`, 936, 1169, { size: 28, font: D, weight: 700, max: 560 });
        c.fillStyle = INK; c.fillRect(1526, 1130, 260, 58); text(c, DATE, 1656, 1171, { size: 34, font: P, color: LIME, align: 'center' });
      },
      over() {},
      anim(c, t) {
        miniPass(c, 78, 680, 136, t); tape(c, 75, 1010, 120, -.1, t, '2019');
        cat(c, 320, 1440, 1120, t, 110); loves(c, [[960, 640], [1770, 640], [952, 1080], [1764, 1090]], t, 56, 320);
        cursor(c, 894 + (t === null ? 0 : 40 * (1 - Math.cos(tau * t / 5))), 604 - (t === null ? 0 : 34 * (1 - Math.cos(tau * t / 2.5))), 9);
      },
      sparks: [[52, 1159, 46], [950, 70, 80], [1770, 100, 90], [150, 590, 70], [930, 1090, 70], [1740, 640, 80]],
    },
    {
      id: 'player', name: 'Player', w: 1200, h: 1800,
      slots: grid(2, 2, 60, 388, 528, 440, 24, 24),
      base(c, g) {
        c.fillStyle = lin(c, 0, 0, 1200, 1800, '#4A5064', '#23263A', '#3A3F55', '#191B2A'); c.fillRect(0, 0, 1200, 1800); bevel(c, 0, 0, 1200, 1800, 8, true, '#0B0C14', '#8C94AD');
        c.fillStyle = '#B6F36A'; for (let i = 0; i < 4; i++) { c.fillRect(30, 30 + i * 11, 330, 4); c.fillRect(840, 30 + i * 11, 176, 4); }
        text(c, 'ikobasik 4.0 player', 600, 66, { size: 34, font: P, color: '#fff', align: 'center' }); winButtons(c, 1180, 26, 42);
        // LCD
        c.fillStyle = '#07060B'; c.fillRect(40, 92, 1120, 258); bevel(c, 40, 92, 1120, 258, 6, false, '#0B0C14', '#737B95');
        text(c, '20:19', 76, 214, { size: 116, font: P, color: '#B6F36A' });
        text(c, 'stereo   192 kbps   44 khz', 78, 258, { size: 24, font: P, color: '#7FA84C' });
        text(c, `${no3(g)}. IKOBASIK 4.0 - Seven Years Later`, 78, 322, { size: 36, font: P, color: '#B6F36A', max: 1040 });
        this.slots.forEach(s => { c.fillStyle = '#07060B'; c.fillRect(s.x - 8, s.y - 8, s.w + 16, s.h + 16); bevel(c, s.x - 8, s.y - 8, s.w + 16, s.h + 16, 5, false, '#0B0C14', '#737B95'); });
        // transport buttons and seek bar
        c.fillStyle = '#07060B'; c.fillRect(60, 1326, 1080, 16);
        ['M10 -16V16M34 -16L14 0L34 16Z', 'M12 -18L38 0L12 18Z', 'M14 -16V16M32 -16V16', 'M10 -14H36V14H10Z', 'M34 -16V16M10 -16L30 0L10 16Z'].forEach((d, i) => { const x = 60 + i * 116; box(c, x, 1376, 104, 72, lin(c, 0, 1376, 0, 1448, '#F4F6FA', '#9AA2B5'), 8, 4, '#0B0C14'); c.save(); c.translate(x + 28, 1412); c.lineWidth = 7; c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = INK; const p = new Path2D(d); c.stroke(p); if (i !== 2) c.fill(p); c.restore(); });
        chrome(c, 'IKOBASIK 4.0', 1136, 1440, 70, { align: 'right', max: 470 });
        // playlist
        c.fillStyle = '#07060B'; c.fillRect(40, 1476, 1120, 284); bevel(c, 40, 1476, 1120, 284, 6, false, '#0B0C14', '#737B95');
        this.songs.forEach((_, i) => this.song(c, i, false));
      },
      songs: [['Titip absen', '20:19'], ['Kantin jam dua belas', '20:20'], ['Revisi bab dua', '20:22'], ['Toga dan bunga', '20:23'], ['Seven years later', '20:26']],
      song(c, i, on) { const y = 1530 + i * 50, [t, d] = this.songs[i], color = on ? '#fff' : '#B6F36A'; if (on) { c.fillStyle = '#2C3D7A'; c.fillRect(50, y - 35, 1100, 48); } text(c, `${i + 1}. ${t}`, 70, y, { size: 34, weight: 700, color }); text(c, d, 1130, y, { size: 32, font: P, color, align: 'right' }); },
      over() {},
      anim(c, t) {
        const rest = [4, 7, 9, 6, 8, 10, 7, 5, 8, 9, 6, 4, 7, 5, 3, 6, 4, 2];
        rest.forEach((r, i) => { const n = t === null ? r : Math.max(1, Math.round(r * .6 + 4 * Math.sin(tau * (t / [5 / 6, 5 / 8, 1, 5 / 7][i % 4] + i * .19)))); for (let j = 0; j < Math.min(10, n); j++) { c.fillStyle = j > 7 ? PINK : j > 5 ? '#FFD95A' : '#B6F36A'; c.fillRect(560 + i * 32, 244 - j * 14, 26, 10); } });
        const at = t === null ? .66 : (t / 5) % 1; box(c, 60 + at * 988, 1314, 92, 40, '#E4E8F0', 6, 4); this.song(c, t === null ? 4 : Math.floor(t) % 5, true);
        cat(c, 130, 1000, 1324, t, 110); tape(c, 1076, 306, 104, -.08, t, 'A'); loves(c, [[600, 820], [600, 1290]], t, 52, 320);
      },
      sparks: [[60, 388, 70], [1136, 826, 80], [64, 1290, 80], [1130, 1400, 70], [700, 1400, 60]],
    },
    ...SHEETS,
    {
      id: 'putihbesar', name: 'White', w: 1200, h: 1800, slots: grid(2, 2, 60, 60, 528, 650, 24, 24),
      base(c, g) {
        c.fillStyle = '#fff'; c.fillRect(0, 0, 1200, 1800); this.slots.forEach(s => box(c, s.x, s.y, s.w, s.h, '#F1EEF6'));
        c.fillStyle = lin(c, 60, 0, 1140, 0, PINK, '#FF9AD3', '#C9B8FF', '#8FE0FF', '#B6F36A'); c.fillRect(60, 1530, 1080, 10);
        chrome(c, "Class of '19", 60, 1650, 96, { align: 'left', max: 700 }); text(c, 'Seven Years Later', 60, 1712, { size: 40, font: D, weight: 900 }); text(c, `${DATE}  No. ${no3(g)}`, 60, 1756, { size: 30, font: P });
      },
      over() {},
      anim(c, t) { tape(c, 990, 1666, 250, -.08, t, 'Side A'); cat(c, 160, 900, 1530, t, 116); loves(c, [[1080, 1510], [600, 900], [30, 1200]], t, 50, 260); },
    },
    {
      id: 'stiker', name: 'Photo sticker', w: 1200, h: 1800,
      slots: grid(2, 3, 56, 250, 530, 430, 28, 32, 48),
      base(c, g) {
        c.fillStyle = '#FF8CCB'; c.fillRect(0, 0, 1200, 1800); c.fillStyle = '#FFB3DC';
        for (let y = 0; y < 30; y++) for (let x = y % 2; x < 20; x += 2) c.fillRect(x * 60, y * 60, 60, 60);
        chrome(c, 'IKOBASIK 4.0', 600, 144, 138, { max: 800, shadow: '#6C5CFF' });
        box(c, 330, 174, 540, 52, '#fff', 26, 5); text(c, `Seven Years Later · ${DATE}`, 600, 211, { size: 30, weight: 700, align: 'center', max: 490 });
        this.slots.forEach((s, i) => { box(c, s.x, s.y, s.w, s.h, null, s.r, 26, '#fff'); box(c, s.x - 14, s.y - 14, s.w + 28, s.h + 28, null, s.r + 14, 6, [PINK, '#6C5CFF', '#1FA9D8'][i % 3]); });
        box(c, 190, 1660, 820, 104, INK, 52); text(c, 'Class of 2019', 600, 1730, { size: 54, font: D, weight: 900, color: LIME, align: 'center', max: 700 });
      },
      over() {},
      anim(c, t) {
        const face = sprite('cat', 132, 120, m => pix(m, CAT, -66, -60, 12, { '#': INK, o: '#fff', '*': '#FF8CCB' })), h = sprite('pixheart', 98, 98, m => pix(m, HEART, -49, -49, 14, { '#': INK, o: PINK }));
        [122, 1078].forEach((x, i) => put(c, face, x, 1700 - 16 * Math.abs(wave(t, 5 / 4, i / 4)), 132, { rot: .12 * wave(t, 5 / 4, i / 2) }));
        [[111, 113, 98, 0], [1089, 113, 98, .5], [598, 706, 84, .25]].forEach(([x, y, w, p]) => { const k = 1 + .18 * Math.max(0, wave(t, 5 / 6, p)); put(c, h, x, y, w, { sx: k, sy: k }); });
        [[600, 1158, 62, '#FFE66B', 0], [1136, 690, 46, '#fff', .4], [64, 1150, 46, ICE, .7]].forEach(([x, y, r, col, p]) => put(c, sprite('star' + col, 240, 240, m => star(m, 0, 0, 100, col, 20)), x, y, r * 2.4, { rot: .6 * wave(t, 2.5, p), sx: 1 + .22 * wave(t, 5 / 4, p), sy: 1 + .22 * wave(t, 5 / 4, p) }));
        cat(c, 280, 860, 1662, t, 110); loves(c, [[44, 660], [1156, 1150], [600, 1600]], t, 60, 300);
      },
      sparks: [[300, 60, 70], [900, 130, 80], [60, 260, 70], [1140, 1600, 80]],
    },
  ];
  const noise = once(() => { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const m = cv.getContext('2d'), d = m.createImageData(256, 256), R = rng(99); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = R() * 255; d.data[i + 3] = 255; } m.putImageData(d, 0, 0); return cv; });
  const rough = (c, w, h, { grain = 0, lines = 0, scratch = 0 }) => {
    c.save();
    if (grain) { const p = c.createPattern(noise(), 'repeat'); p.setTransform(new DOMMatrix().scale(2)); c.globalCompositeOperation = 'overlay'; c.globalAlpha = grain; c.fillStyle = p; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    if (lines) { c.fillStyle = `rgba(10,5,30,${.06 * lines})`; for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 2); }
    if (scratch) { const R = rng(31), n = Math.round(w * h / 75000 * scratch); c.lineCap = 'round';
      for (let i = 0; i < n; i++) { const x = R() * w, y = R() * h, l = 40 + R() * 200, a = R() * tau; c.strokeStyle = R() > .5 ? `rgba(255,255,255,${.1 + R() * .14})` : `rgba(40,20,50,${.08 + R() * .1})`; c.lineWidth = .8 + R(); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l / 2 + (R() - .5) * 30, y + Math.sin(a) * l / 2 + (R() - .5) * 30, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
      for (let i = 0; i < n * 5; i++) { c.fillStyle = R() > .5 ? 'rgba(255,255,255,.22)' : 'rgba(40,20,50,.18)'; c.fillRect(R() * w, R() * h, 1.5 + R() * 2, 1.5 + R() * 2); } }
    c.restore();
  };
  const ROUGH = [[/^kaset/, { grain: .45, scratch: 1 }], [/^disc/, { grain: .35, scratch: .4 }], [/^holo/, { grain: .25, lines: 1 }], [/^media/, { grain: .3 }], [/^player$/, { grain: .25, lines: 1 }], [/^desktop$/, { lines: .7 }], [/^malam/, { grain: .3 }]];
  FRAMES.forEach(f => { const r = ROUGH.find(([re]) => re.test(f.id)); if (!r) return; const base = f.base; f.base = function (c, g) { base.call(this, c, g); rough(c, this.w, this.h, r[1]); }; });

  // A picture is kept whole, whatever its shape (RAW, 3:2, only stands in where there is no picture yet). A slot shows `w` × `h` of it (parts of 1),
  // and `pos` { x, y, z } says which part: 0 = left or top, 1 = right or bottom; z = zoom, 1 and up.
  const RAW = 3 / 2, MID = { x: .5, y: .5, z: 1 };
  const window32 = (s, z = 1, ar = RAW) => { const r = s.w / s.h / ar; return r < 1 ? { w: r / z, h: 1 / z } : { w: 1 / z, h: 1 / r / z }; };
  // r: the picture is turned by r radians (clockwise as it is shown). The window turns with it, so `turned` also gives the box around the window
  // (bw × bh, parts of the picture) that has to stay inside the picture, and `minZoom` the zoom below which that is not possible at that angle.
  const turned = (s, z, r, ar = RAW) => { const v = window32(s, z, ar), c = Math.abs(Math.cos(r)), n = Math.abs(Math.sin(r)); return { w: v.w, h: v.h, bw: v.w * c + v.h * n / ar, bh: v.w * ar * n + v.h * c }; };
  const minZoom = (s, r, ar = RAW) => { const t = turned(s, 1, r, ar); return Math.max(1, Math.round(Math.max(t.bw, t.bh) * 1e6) / 1e6); };
  // f: the picture is mirrored. x is where the window sits as it is shown, so a mirrored picture reads it from the other side
  const photo = (c, img, s, { x, y, z, f, r = 0 }) => {
    const iw = img.videoWidth || img.naturalWidth || img.width, ih = img.videoHeight || img.naturalHeight || img.height; if (!iw || !ih) return;
    const t = turned(s, Math.max(z, minZoom(s, r, iw / ih)), r, iw / ih);
    if (f) { c.save(); c.translate(2 * s.x + s.w, 0); c.scale(-1, 1); }
    if (!r) c.drawImage(img, iw * (1 - t.w) * (f ? 1 - x : x), ih * (1 - t.h) * y, iw * t.w, ih * t.h, s.x, s.y, s.w, s.h);
    else {
      const cx = t.bw / 2 + (1 - t.bw) * x, cy = t.bh / 2 + (1 - t.bh) * y, k = s.w / (t.w * iw); // where the middle of the window is, as shown
      c.save(); c.translate(s.x + s.w / 2, s.y + s.h / 2); c.rotate(f ? -r : r); c.scale(k, k); c.translate(-(f ? 1 - cx : cx) * iw, -cy * ih); c.drawImage(img, 0, 0, iw, ih); c.restore();
    }
    if (f) c.restore();
  };
  // photos: canvas, image, video or null per slot. `mirror` flips a live video, so the preview behaves like a mirror.
  let layers = []; // the last few { f, key, base, over }: the drawing itself only changes with the guest and the size
  function draw(cv, f, g, photos, { width = f.w, mirror = false, t = null, pos = [] } = {}) {
    const k = width / f.w, W = Math.round(width), H = Math.round(f.h * k), key = `${W},${g.no}`;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    let l = layers.find(x => x.f === f && x.key === key);
    if (!l) {
      const make = part => { const x = document.createElement('canvas'); x.width = W; x.height = H; const c = x.getContext('2d'); c.scale(k, k); f[part](c, g); return x; };
      l = { f, key, base: make('base'), over: make('over') }; layers = [l, ...layers].slice(0, 3);
    }
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(l.base, 0, 0); c.setTransform(k, 0, 0, k, 0, 0); f.under?.(c, t);
    f.slots.forEach((s, i) => {
      c.save(); c.beginPath(); c.roundRect(s.x, s.y, s.w, s.h, s.r || 0); c.clip();
      c.fillStyle = INK; c.fillRect(s.x, s.y, s.w, s.h);
      const p = photos[i];
      if (p) {
        if (mirror && p instanceof HTMLVideoElement) { c.translate(2 * s.x + s.w, 0); c.scale(-1, 1); }
        photo(c, p, s, pos[i] || MID);
      } else text(c, String(i + 1), s.x + s.w / 2, s.y + s.h / 2 + 50, { size: 140, font: P, color: LIME, align: 'center' });
      c.restore();
    });
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(l.over, 0, 0);
    if (f.anim || f.sparks) { c.setTransform(k, 0, 0, k, 0, 0); f.anim?.(c, t); if (f.sparks) sparkle(c, f.sparks, t); c.setTransform(1, 0, 0, 1, 0, 0); }
    return cv;
  }
  // print size: writes the dots per inch into the JPEG (JFIF header), so a strip prints at exactly 2 × 6 inch and the others at 4 × 6
  const printSize = async (blob, f) => {
    const b = new Uint8Array(await blob.arrayBuffer()), dpi = Math.round(Math.max(f.w, f.h) / 6);
    if (String.fromCharCode(...b.slice(6, 10)) === 'JFIF') { b[13] = 1; b[14] = b[16] = dpi >> 8; b[15] = b[17] = dpi & 255; }
    return new Blob([b], { type: 'image/jpeg' });
  };
  window.BoothFrames = { FRAMES, draw, ready, printSize, RAW, window32, turned, minZoom };
})();
