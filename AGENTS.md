# AGENTS.md — IKOBASIK 2026

Undangan + RSVP + check-in + photobooth untuk IKOBASIK (angkatan 2019). Satu Cloudflare Worker (`src/index.js`) melayani halaman statis di `public/` dan semua API. RSVP di KV, check-in dan photobooth session di Durable Objects, foto photobooth di R2. Detail perilaku ada di `README.md` — file ini pegangan ringkas untuk agent yang mengerjakan repo ini.

## Tooling: Bun, bukan npm

- **Selalu pakai Bun. Jangan pakai npm/npx/pnpm/yarn.**
- Install: `bun install` (lockfile aktif: `bun.lock`. `package-lock.json` adalah sisa sebelum migrasi Bun — abaikan, jangan diperbarui/dipakai).
- Dev server: `bun run dev` → http://localhost:5173 (perintah `bunx cf dev`).
- Deploy: **`bun run deploy` saja.** Script ini menjalankan `scripts/stamp-version.mjs` lalu `bunx cf deploy`. Jangan pernah `cf deploy` langsung — cap versi (`?v=` + `public/version.json`) tidak akan ikut terbarui.
- Secret: `bunx cf workers secrets update <KEY> --worker ikobasik-2026 --type secret_text --text "$K"` (ketik lewat prompt `read -rsp`, jangan sampai masuk history/argumen yang tercatat).
- Cek sintaks JS tanpa menjalankan: `bun build <file.js> --no-bundle --outfile=/tmp/opencode/check.js`.
- Akun Cloudflare deploy selalu satu akun: ID-nya dari env `CLOUDFLARE_ACCOUNT_ID` atau file `.account-id` (gitignored, **jangan pernah di-commit**).

## Peta kode

| File | Isi |
| --- | --- |
| `cloudflare.config.ts` | Nama worker, binding (KV `RSVP`, R2 `PHOTOS`, AI — remote saat dev, rate limit `CHECK_LIMIT`), Durable Objects, dan `assets.runWorkerFirst` |
| `src/index.js` | Routing worker: `/api/rsvp`, `/api/config`, `/api/proof`, `/api/admin/*`, `/api/booth/*`, `/api/galeri`, `/api/foto/*`, `/api/og/*`, `/`, `/remote` (redirect), `/admin/photobooth`, `/camera`, sisanya aset statis |
| `src/rsvp.js` | RSVP: GET jumlah/daftar terbaru, POST simpan, DELETE batalkan sendiri |
| `src/admin.js` | Admin: config acara (GET `/api/config` publik), lihat/hapus RSVP, pairing perangkat booth. Juga `DEV` (hanya true di dev build) |
| `src/proof.js` | Bukti bayar: cek/simpan/sajikan ke admin, aturan day pass terkunci |
| `src/verify.js` | Cek gambar bukti dengan Workers AI (Clef); ragu/gagal = tetap diterima, ditandai perlu dicek |
| `src/qris.js` | Gambar QRIS yang bisa diganti dari admin |
| `src/rundown.js` | Rundown dari admin; hanya diberikan kalau nomor+nama pass cocok RSVP |
| `src/checkin.js` | Durable Object `CheckinLog`: cocokkan QR dengan RSVP, catat masuk/batal |
| `src/booth.js` | Durable Object `PhotoBooth`: token & pairing perangkat, sesi + timer server, upload ke R2, galeri, order PayKita, photobooth remote (?remote), room controller (`booth_control`) dan room kamera device (`booth_camera`) |
| `src/preview.js` | Tag `og:*` dan gambar preview link |
| `public/index.html`, `app.js`, `styles.css` | Undangan (kartu flip), form RSVP, day pass + QR/PNG, tema, hitung mundur |
| `public/photobooth.*` | Aplikasi booth: mode venue (perangkat booth) dan mode `?remote` (HP tamu, satu sesi per tiket berbayar) |
| `public/photobooth-frames.js` | Menggambar frame/strip/4R dari foto |
| `public/booth-controller.html` | Halaman device controller, disajikan worker di `/admin/photobooth` |
| `public/camera-device.html` | Halaman device kamera, disajikan worker di `/camera` |
| `public/galeri.*` | Galeri photobooth (JPG + live clip 5 detik) |
| `scripts/stamp-version.mjs` | Build id dari konten `index.html` + aset; menulis `?v=` dan `public/version.json` |
| `DESIGN.md` | Referensi desain — baca sebelum mengubah tampilan |

## Konvensi yang dijaga

- Teks UI dan pesan error dalam **Bahasa Indonesia**. Identifier dan komentar kode sebagian besar Inggris, ringkas dan datar — pertahankan gaya sekitarnya, jangan tambah komentar panjang.
- JS halaman vanilla tanpa framework/build step: satu IIFE, helper `$`/`$$`, di photobooth helper `call()` dan `store` (localStorage prefix `ikb-booth-`). Perubahan kecil dan konsisten lebih baik daripada refactor menyentuh banyak tempat.
- Halaman di `public/` memakai `?v=<build id>` pada `styles.css`/`app.js`/vendor. **Jangan edit hash `?v=` dengan tangan** — itu hasil `bun run deploy`. Halaman photobooth/galeri/controller/camera direvalidasi tiap load, aset berversi yang di-cache lama.
- Perilaku jangan diubah diam-diam: baca dulu `README.md` bagian terkait sebelum menyentuh RSVP/pembayaran/check-in/photobooth.

## Invariant penting

- **Foto tidak boleh hilang:** foto booth ditulis ke IndexedDB perangkat booth begitu diambil dan baru dihapus setelah server memilikinya. Reload/crash/internet putus di tengah jalan tidak boleh menghilangkan foto. Jangan sarankan incognito.
- **Timer sesi di server** (`src/booth.js`): jam client booth tidak dipercaya.
- **Satu orang = satu RSVP** (nama ternormalisasi sama **atau** nomor HP sama). Nomor pass terkecil yang bebas dipakai ulang setelah RSVP dihapus.
- **Day pass terkunci sampai bukti bayar ter-upload** (pengecualian di `src/proof.js`). Bukti dikecilkan client (<40 KB, server menolak lebih besar) dan dicek AI dua kali: saat dipilih dan saat dikirim.
- **QR check-in tidak ditandatangani**: nomor dan nama di QR harus cocok dengan RSVP; yang scan duluan yang tercatat. Ini keterbatasan yang disadari, bukan bug baru.
- **Secret tidak pernah di repo**: kunci admin hanya di sessionStorage browser dan dikirim via header `Authorization`. Server menolak `/api/admin/*` kalau `ADMIN_KEY` belum dipasang.
- **Mode dev terbuka:** di `bun run dev`, admin/check-in/photobooth tidak butuh kunci (`DEV` di `src/admin.js`, selalu `false` di hasil deploy; login booth dev menerima kunci apa saja). Jangan jadikan perilaku ini jalur prod.

## Photobooth: mode dan pairing device

Satu aplikasi `public/photobooth.*`, beberapa peran. Jangan tertukar:

- **Booth host** (`/photobooth`): perangkat venue dipasangkan sekali (kode 6 angka 10 menit dari admin, atau kunci admin) → token sendiri (14 hari). Kamera foto dan kamera scan QR dipilih di Pengaturan (hanya kamera lokal perangkat ini yang muncul di `enumerateDevices`).
- **Remote tamu** (`/remote` → `/photobooth?remote`): HP tamu sendiri, bayar per sesi, kamera/galeri HP tamu. Ini produk terpisah — jangan dipakai sebagai dasar fitur pairing antar-device.
- **Controller device** (mirror): kartunya sedang disembunyikan (`hidden` di `public/photobooth.html`). Kalau dinyalakan: di host, **Pengaturan → Controller device → Tampilkan QR**; device lain scan QR itu dan membuka `/admin/photobooth#room.secret`. Host menekan **Mirror layar** (berbagi tab via `getDisplayMedia`/WebRTC, signaling di `booth_control`), sentuhan di device diteruskan host sebagai pointer events. Halaman device hanya menampilkan mirror (tanpa tombol scan). Host yang iOS tidak bisa mirror (tidak ada screen capture ke web).
- **Kamera device** (remote camera): di host, **Pengaturan → Kamera device → Buat QR pairing** (sekali jalan memilih *Kamera foto* = “Kamera device (perangkat lain)”); device apa pun scan QR itu dan membuka `/camera#room.secret`, mengizinkan kameranya, lalu mempublikasikan video lewat WebRTC (signaling `sig_c`/`sig_b` di `booth_camera`). Halaman kamera: layar penuh, tombol ikon (ganti kamera, EV, WB, putar, penuhi layar, berhenti). Tanpa grade/putaran, track kamera dikirim utuh; grade/putaran digambar di kanvas device (maks 1920 px sisi panjang, `MAXSIDE`) lalu `replaceTrack`. Host menerimanya sebagai kamera `shot`: preview, capture, dan live clip memakai video stream itu, sesi dan penyimpanan tetap di host. Di `openCam` ada cabang khusus `remote`; `stopCam` hanya melepas stream remote, **tidak boleh menghentikannya**.

Pola pairing yang sama untuk ketiganya: room dibuat host yang terautentikasi token booth, secret UUID hanya di hash URL QR, header guest `Controller <secret>` / `Camera <secret>`, room kedaluwarsa 12 jam dan dibersihkan saat room baru dibuat, SDP dikirim non-trickle (tunggu ICE complete atau timeout) dengan nonce `n` per sesi.

## Checklist saat mengubah kode

- **URL bersih baru yang disajikan worker** (mis. `/camera`): tambahkan route di `src/index.js`, daftarkan di `runWorkerFirst` pada `cloudflare.config.ts` (tanpa ini prod tidak pernah sampai ke worker), dan kalau halaman memuat `/styles.css`/`/vendor/...` tambahkan ke daftar di `scripts/stamp-version.mjs`. Ambil aset dengan nama bersih tanpa `.html` (`/booth-controller`, bukan `/booth-controller.html`) supaya tidak kena redirect 307 clean-url.
- **Skema Durable Object**: tabel DO prod sudah terlanjur ada — pola wajib `CREATE TABLE IF NOT EXISTS` + migrasi kolom via `PRAGMA table_info(...)` seperti `tokens`/`booth_control` di `src/booth.js`. Jangan mengandalkan tabel baru saja.
- **Kamera**: daftar pilihan dibuat di `camList()` (lokal dari `enumerateDevices` + opsi virtual `remote` khusus kamera foto); `openCam(kind, video, off)` adalah satu pintu untuk semua pemakaian kamera.
- **Jangan commit push/deploy kecuali diminta user.** Deploy selalu `bun run deploy`, lalu verifikasi prod (di bawah).

## Verifikasi sebelum selesai

- `bun run dev`, lalu curl halaman/endpoint terkait (dev login booth: `POST /api/booth/login` dengan header `Authorization: Bearer -` memberi token).
- Cek sintaks file yang disentuh: `bun build <file> --no-bundle --outfile=/tmp/opencode/check.js`.
- Alur WebRTC (mirror/kamera) butuh browser sungguhan dua halaman: Chrome headless via CDP bisa — stub `getDisplayMedia` dengan `canvas.captureStream()` untuk mirror, dan flag `--use-fake-device-for-media-stream` untuk kamera palsu di camera-device.
- Setelah deploy wajib cek prod: `version.json` prod sama dengan `public/version.json`, route bersih (`/camera`, `/admin/photobooth`) balas 200 tanpa redirect, `/api/config` 200.
- Laporkan dengan jujur apa yang **belum** teruji di perangkat asli (kamera DSLR/iPhone, scan QR fisik, picker share screen).
- Matikan dev server sisa dengan `fuser -k 5173/tcp` (hindari `pkill -f` — pola bisa mengenai shell sendiri).

## Jebakan yang diketahui

- Tidak ada TURN: WebRTC controller/kamera bersifat direct. Jaringan yang sama biasanya langsung tersambung; client isolation/NAT ketat bisa gagal ("device tidak menjawab") — laporkan sebagai keterbatasan, jangan diam-diam klaim pasti jalan.
- `getDisplayMedia` hanya andal di Chrome/Edge desktop; iOS Safari/iPadOS tidak mendukung screen capture ke halaman web.
- `/photobooth.html` di prod balas 307 ke `/photobooth` (clean URL aset) — itu normal, bukan error.
- Build id stamp hanya berubah kalau `index.html`/asetnya berubah; mengubah `README.md`/`package.json`/`AGENTS.md` saja tidak mengubahnya.
- Server dev `cf dev` memakai binding AI **remote** sungguhan (`dev: { remote: true }`) — sadari panggilan verify di dev bisa memanggil AI asli.
