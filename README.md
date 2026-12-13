# IKOBASIK 2026

Undangan dan RSVP IKOBASIK · Seven Years Later, Ilmu Komunikasi FISIP UNTAN angkatan 2019. Halaman statis (HTML, CSS, JS) dan satu Cloudflare Worker: RSVP disimpan di Workers KV, check-in di Durable Object. Dikelola dengan CLI `cf`.

```
public/index.html      tiga layar: undangan (kartu flip), form RSVP, day pass
public/styles.css      token warna terang/gelap, gaya Y2K, layout HP (di desktop tetap di tengah, latar penuh)
public/app.js          tema, flip/swipe, hitung mundur, kirim RSVP, pass PNG 9:16 + QR, link Google Calendar
public/assets/sky.jpg  latar langit (Pexels, bebas dipakai)
public/vendor/qrcode.js  qrcode-generator (MIT), untuk QR check-in
public/vendor/mp4-muxer.js  mp4-muxer (MIT), menulis video live photobooth
public/assets/denim.webp    tekstur frame Denim, foto Second Breakfast di Unsplash (Unsplash License)
public/vendor/jsqr.js  jsQR (Apache 2.0), pembaca QR untuk browser tanpa BarcodeDetector (iPhone, Firefox)
src/index.js           Worker: /api/rsvp ke handler, sisanya file statis
src/rsvp.js            GET jumlah & daftar terbaru, POST simpan RSVP, DELETE tamu membatalkan RSVP-nya
src/admin.js           admin: lihat/hapus RSVP, atur tempat, HTM, tanggal/jam, dresscode (GET /api/config publik)
src/preview.js         preview link: isi tag og:* di halaman, simpan & sajikan gambarnya
src/proof.js           bukti bayar: cek, simpan, sajikan ke admin, dan aturan day pass terkunci
src/verify.js          cek gambar bukti bayar dengan Clef (Workers AI)
src/qris.js            gambar QRIS yang bisa diganti dari admin
src/rundown.js         rundown: simpan dari admin, tampilkan ke tamu yang sudah RSVP
src/checkin.js         check-in: cocokkan QR dengan RSVP, catat siapa yang sudah masuk
src/booth.js           photobooth: sesi dan timer, upload ke R2, galeri
public/photobooth.*    halaman photobooth (laptop/tablet); photobooth-frames.js menggambar frame-nya
public/galeri.*        galeri photobooth: live 5 detik dan JPG
cloudflare.config.ts   nama Worker, binding KV (RSVP), R2 (PHOTOS), aset, Durable Object CheckinLog dan PhotoBooth
vite.config.ts         Vite + plugin Cloudflare, publicDir = public
```

## Jalankan di komputer

```bash
bun install
bun run dev        # cf dev → http://localhost:5173 (atau port yang ditampilkan)
```

KV disimulasikan secara lokal, jadi alur RSVP bisa dites penuh.

## Deploy

```bash
bun install                 # sekali saja
bunx cf auth login
bun run deploy              # cap versi (stamp-version.mjs) lalu cf deploy
```

**Update otomatis di HP.** `bun run deploy` menjalankan `scripts/stamp-version.mjs` dulu: hash isi `index.html`, `styles.css`, `app.js` dan vendor dijadikan build id, ditulis ke `?v=` pada tag di `index.html` dan ke `public/version.json`. HP yang sudah membuka halaman mengecek `/version.json` saat tab kembali tampil, dari bfcache, saat online lagi, dan 3 detik setelah load. Kalau beda, halaman reload sendiri (sekali per versi, dan dilewati selama ada kolom yang sedang terisi). `public/_headers` membuat `index.html` selalu divalidasi ulang dan `version.json` tidak di-cache. Selalu deploy lewat `bun run deploy`, bukan `cf deploy` langsung, supaya cap versinya ikut diperbarui.

Namespace KV `RSVP` dibuat otomatis waktu deploy pertama. Hasilnya ada di `https://ikobasik-2026.<subdomain>.workers.dev`. Untuk domain sendiri, tambahkan `domains` di `cloudflare.config.ts`.

### Admin mode

Setelah `bun run deploy`, pasang secret `ADMIN_KEY` dengan `cf` (pilih kunci yang panjang dan acak). Ketik kuncinya lewat prompt supaya tidak tersimpan di history shell:

```bash
read -rsp "ADMIN_KEY: " K; echo
bunx cf workers secrets update ADMIN_KEY --worker ikobasik-2026 --type secret_text --text "$K"
unset K
```

Deploy selalu ke satu akun Cloudflare walaupun login-mu punya beberapa akun. ID akunnya tidak disimpan di repo: isi variabel `CLOUDFLARE_ACCOUNT_ID`, atau taruh ID-nya di file `.account-id` (sudah di `.gitignore`).

Lalu buka `https://<domain>/#admin` dan masuk dengan kunci itu. Tidak ada tautan ke halaman ini dari undangan. Di sana bisa:

- mengatur **nama tempat**, **tanggal**, **jam** (WIB), **batas RSVP** (hanya teks di undangan dan form; RSVP tetap bisa dikirim setelah lewat), **dresscode**, **chip outfit** (dipisah koma, boleh kosong), dan **HTM** (rupiah, 0 = Gratis). Semuanya langsung tampil di kartu depan dan belakang, hitung mundur, day pass (web dan PNG), serta link Google Calendar (durasi 6 jam dari jam mulai, paling lambat sampai 22.00 WIB);
- kolom jam diketik format 24 jam (`16.00`, `1600`, atau `16`) dan otomatis tampil sebagai `04.00 PM`; tamu tetap melihat `16.00 WIB`;
- mengganti **gambar QRIS** (tidak dipotong, hanya dikecilkan). Gambar bawaannya `public/assets/qris.jpeg` (tidak ada di repo; taruh sendiri gambar QRIS-mu di sana sebelum deploy). Perubahan bisa butuh sekitar satu menit;
- mengatur **rundown** (jam, nama acara, keterangan opsional; maksimal 40; alamat `https://…` di keterangan otomatis jadi link). Urutan diatur dengan menggeser ikon garis di tiap acara (atau panah atas/bawah di keyboard), tidak disortir menurut jam. Jam dipakai untuk menandai acara yang sedang berlangsung; 00.00–04.59 dianggap lewat tengah malam. Tamu melihatnya lewat tombol **Lihat rundown** di day pass; server hanya memberikannya kalau nomor dan nama pass cocok dengan RSVP (`src/rundown.js`). Perubahan bisa butuh sekitar satu menit;
- **memasangkan perangkat photobooth** (iPhone, tablet, laptop) lewat *Perangkat photobooth*: tulis nama perangkat, tekan **Buat kode**, lalu masukkan kode 6 angka itu di `/photobooth.html` pada perangkat tersebut (berlaku 10 menit, sekali pakai; 10 kode salah dalam satu jam mengunci pairing selama satu jam). Perangkat dapat token sendiri dan bisa dilepas dari daftar. Kunci admin tetap bisa dipakai lewat "Pakai kunci admin";
- mengatur **preview link** (gambar, judul, deskripsi yang muncul saat link dibagikan). Judul dan gambar kosong = bawaan dari `public/index.html` dan `public/og.jpg`; deskripsi kosong = otomatis dari info acara. Perubahan bisa butuh sekitar satu menit; WhatsApp dan aplikasi lain menyimpan preview lama untuk link yang pernah dibagikan, jadi untuk memaksa yang baru bagikan link dengan tambahan, misalnya `/?v=2`;
- melihat semua RSVP beserta nomor HP, dan **menghapus** RSVP (jumlah, daftar publik, dan pencocokan nomor HP ikut terkoreksi).

Satu orang = satu RSVP. Nama yang sama (huruf besar/kecil dan spasi tidak dibedakan) **atau** nomor HP yang sama (`0812…`, `+62 812…`, dan `62812…` dianggap sama; nomor kosong atau terlalu pendek tidak dipakai) dianggap orang yang sama. Kalau RSVP lagi dari perangkat lain, tidak dibuat data baru: pass yang lama langsung ditampilkan dan jumlah tamu yang tersimpan tidak berubah. Dua orang yang namanya persis sama akan bentrok, jadi minta mereka memakai nama lengkap.

**Pembayaran.** Kalau HTM lebih dari 0, form RSVP menampilkan HTM (satu harga per RSVP, hanya untuk tamunya sendiri; pasangan dan anak di luar tanggungan HTM dan tidak ditagih di sini), QRIS, dan upload bukti bayar. Bawaannya RSVP cukup dengan nama dan bukti bisa menyusul, tapi **day pass terkunci sampai bukti di-upload**: tidak ada QR atau download, dan check-in ditolak server (scan maupun dari daftar). Rundown tetap bisa dibuka. Pengecualian: RSVP yang dibuat sebelum 10 Des 2026 23.00 WIB (empat tamu pertama; `PAY_FIRST_SINCE` di `src/proof.js`). Kalau salah satu dari mereka membatalkan lalu RSVP lagi, RSVP-nya dihitung baru. Centang **Wajib upload bukti bayar** di admin (lalu Simpan) supaya server menolak RSVP baru tanpa bukti; tamu yang sudah terdaftar tetap bisa mengambil pass-nya. Kalau tamu yang sudah terdaftar mengisi form lagi dengan bukti, bukti yang belum ada dilengkapi (yang sudah ada tidak bisa ditimpa). Tamu yang buktinya belum ada juga mendapat tombol **Upload bukti bayar** di day pass; tombolnya hilang setelah terkirim. Kalau HTM 0, panel ini hilang. Bukti dikecilkan di browser (JPEG, di bawah 40 KB; server menolak yang lebih besar), disimpan di KV `proof:<id>`, hanya bisa dibuka dengan kunci admin lewat "Lihat bukti bayar" di daftar RSVP, dan ikut terhapus bersama RSVP. Di daftar RSVP tiap tamu bertanda **Belum bayar** (pink) atau punya tombol **Lihat bukti bayar**. Kalau gambarnya ternyata bukan bukti bayar, buka buktinya lalu tekan **Tandai belum bayar**: buktinya dihapus, day pass terkunci lagi (kecuali empat tamu pertama), dan tamu diminta upload ulang. **Download semua bukti** menyimpan semuanya dalam `bukti-bayar_ikobasik.zip`, dengan nama file `001_nama_orang_bukti-bayar_ikobasik.jpg` (001 = nomor pass). Begitu dipilih di form (`POST /api/proof/check`, maksimal 20 kali per menit per IP) dan sekali lagi waktu dikirim, gambar dicek **Clef** (`@cf/cloudflare/clef`, `src/verify.js`): ditolak kalau jelas bukan bukti bayar, transaksinya belum berhasil, atau nominalnya di bawah HTM dari admin (lebih besar boleh, misalnya bayar untuk beberapa orang). Kalau Clef ragu atau tidak bisa dihubungi, bukti tetap diterima dan di daftar RSVP muncul "bukti perlu dicek". Clef **tidak bisa** mengenali screenshot yang diedit rapi dan tidak tahu uangnya benar-benar masuk: tetap cocokkan dengan mutasi QRIS.

**Tamu membatalkan sendiri** lewat "Batalkan RSVP" di layar day pass. Di perangkat yang dipakai RSVP cukup konfirmasi (ada token rahasia di browser itu). Untuk RSVP yang dibuat sebelum fitur ini ada, atau dibuka dari perangkat lain, tamu harus mengisi nomor HP yang dipakai waktu RSVP; kalau dulu tidak mengisi nomor, panitia yang menghapus lewat admin. Setelah check-in, RSVP tidak bisa dibatalkan. Data yang dibatalkan benar-benar dihapus, sama seperti dihapus dari admin.

Nomor pass: RSVP baru mendapat nomor terkecil yang belum dipakai. Kalau No. 4 dihapus, tamu berikutnya mendapat No. 4; kalau semua dihapus, mulai lagi dari No. 1. Artinya pass milik tamu yang sudah dihapus bisa bentrok dengan pass tamu baru, jadi hapus hanya kalau memang sudah pasti.

Kunci hanya disimpan di tab browser itu (sessionStorage) dan dikirim lewat header `Authorization`. Server menolak semua endpoint `/api/admin/*` kalau `ADMIN_KEY` belum dipasang.

### Check-in di pintu

Buka `https://<domain>/#checkin` di HP panitia (atau tombol **Scan check-in** di admin), masuk dengan kunci admin atau kunci check-in, lalu izinkan kamera. Arahkan ke QR di day pass; check-in langsung tercatat:

- **hijau**: silakan masuk, dengan nama dan jumlah orang sesuai RSVP. Salah scan bisa dibatalkan;
- **kuning**: pass ini sudah dipakai, beserta jamnya;
- **merah**: bukan QR day pass, tidak ada di daftar RSVP, belum upload bukti bayar, atau koneksi gagal (belum tercatat).

Kalau QR tidak bisa di-scan, cari tamunya di daftar dan tekan **Check-in**. Beberapa HP bisa dipakai bersamaan: satu pass hanya diterima sekali. Daftar di HP lain ikut diperbarui saat HP itu melakukan check-in berikutnya atau halamannya dibuka ulang. Perlu koneksi internet.

Tamu cukup mengetuk day pass di web supaya QR tampil besar.

**Kunci khusus penjaga pintu (opsional).** Pasang secret `DOOR_KEY`, berbeda dari `ADMIN_KEY`. Kunci ini hanya bisa check-in dan membatalkan check-in; tidak bisa menghapus RSVP atau mengubah info acara, dan nomor HP tidak ditampilkan:

```bash
read -rsp "DOOR_KEY: " K; echo
bunx cf workers secrets update DOOR_KEY --worker ikobasik-2026 --type secret_text --text "$K"
unset K
```

Nomor **dan** nama di QR harus cocok dengan RSVP. QR tidak ditandatangani, jadi orang yang tahu nama dan nomor pass tamu lain bisa membuat QR yang sama; yang masuk duluan yang tercatat. Menghapus RSVP juga menghapus check-in-nya.

Di `bun run dev` admin, check-in, dan photobooth tidak butuh kunci (di form kunci, isi apa saja). Ini hanya berlaku di dev server: `DEV` di `src/admin.js` diisi Vite waktu build dan selalu `false` di hasil deploy.

### Photobooth

Buka `https://<domain>/#photobooth` di laptop atau tablet booth, lalu masukkan kunci admin. Cukup sekali per perangkat (berlaku 14 hari); kuncinya sendiri tidak disimpan di sana.

1. Buka **Pengaturan**, pilih **Kamera foto** (DSLR lewat capture card muncul sebagai kamera biasa) dan **Kamera scan QR**.
2. Tamu menunjukkan QR day pass. Pass yang terkunci karena belum bayar ditolak. Satu pass boleh dipakai berkali-kali, satu sesi selesai dulu baru sesi berikutnya; scan ulang saat sesi masih berjalan melanjutkan sesi itu.
3. Tamu punya 3 menit untuk pilih frame dan 5 menit untuk foto (`FRAME_MS` dan `PHOTO_MS` di `src/booth.js`). Sebelum foto pertama, tombol ikon **Ganti frame** (di bawah tombol lihat penuh, dengan keterangan sebentar saat pertama muncul) membuka lagi pilihan frame dengan sisa waktunya (minimal 60 detik). Setelah tiap foto tamu memilih **Lanjut** atau **Ulang**, dan foto mana pun masih bisa diulang sebelum **Selesai**. Kalau waktu habis, slot kosong diisi foto yang sudah ada; kalau belum ada foto sama sekali, sesinya tidak terpakai. Setelah foto diambil, posisinya bisa digeser, di-zoom (tombol, scroll, atau pinch), dan di-reset; tombol itu baru muncul setelah ada foto. **Batalkan** (sekali ketuk, tanpa konfirmasi) menghapus foto sesi itu dan pass bisa dipakai lagi. Hitung mundur sebelum tiap foto (1 sampai 10 detik, awalnya 5) diatur dari admin mode, di kolom hitung mundur photobooth; klip live selalu 3 detik terakhir hitungan ditambah 2 detik sesudahnya. Spasi menekan tombol utama (Mulai sesi, Pakai frame ini, shutter, Lanjut) dan Enter menekan Ulang. Foto digeser dengan satu jari; dua jari menggeser, zoom, dan memutar sekaligus mengikuti jari. Foto mentah disimpan 3:2 seperti DSLR.
4. QR di layar hasil membuka foto tamu itu di galeri.

**Controller device (disembunyikan sementara).** Kartu **Controller device** di Pengaturan untuk sementara tidak ditampilkan: `<section class="js-venue bt-ctl" hidden>` di `public/photobooth.html`, hapus atribut `hidden` untuk memunculkannya lagi. Kalau dipakai: login booth di laptop venue, tampilkan QR controller, scan dengan HP/tablet, lalu di laptop tekan **Mirror layar** dan pilih tab booth ini. Device membuka `/admin/photobooth` yang isinya hanya layar booth yang di-mirror (WebRTC), tanpa tombol apa pun; sentuhan dan usapan di device diteruskan ke laptop, jadi tamu mengoperasikan booth dari device sementara kamera dan penyimpanan tetap di laptop. Mirror perlu dimulai ulang kalau tab laptop di-reload. Kedua perangkat memerlukan internet, dan mirror bisa gagal kalau jaringan venue tidak mengizinkan koneksi WebRTC antarperangkat.

**Kamera device.** Device apa pun (HP/tablet lain) bisa jadi kamera foto untuk `/photobooth`: di booth pilih **Pengaturan → Kamera device → Buat QR pairing** (sekaligus memilih **Kamera device** pada *Kamera foto*), lalu scan QR itu dengan device kamera. Device kamera membuka `/camera`: layar penuh kamera dengan tombol ikon ganti kamera (depan/belakang/ultra), EV, white balance (suhu dan tint), putar 90°, penuhi layar, dan berhenti; ketuk gambarnya untuk menyembunyikan tombol. Kamera diminta pada mode 4:3 terbesar, dan selama tidak diputar atau diberi EV/WB video dikirim apa adanya pada resolusi kamera; setelah diputar atau dinilai ulang warnanya, frame digambar ulang di device (sisi terpanjang 1920 px) lalu dikirim lewat WebRTC. EV memakai pengaturan exposure kamera kalau tersedia, kalau tidak (dan untuk white balance) digambar di device. Booth menerima stream itu sebagai kamera foto untuk preview, capture, dan live clip, sementara sesi dan penyimpanan tetap di booth. Device kamera harus tetap membuka halaman itu dan layarnya tidak boleh terkunci; ia melaporkan statusnya (tersambung/terputus) ke Pengaturan booth. Keduanya memerlukan internet dan koneksi WebRTC antarperangkat.

Timer dihitung server. Kalau halaman ter-reload, scan pass yang sama untuk melanjutkan. Foto disimpan dulu di browser booth dan baru dihapus setelah terupload, jadi aman kalau internet putus. Jangan pakai mode incognito dan jangan hapus data browser sebelum Pengaturan menulis semua foto sudah terupload. Mulai sesi (scan) tetap butuh internet.

**Pengaturan → Sesi tamu** (minta kunci admin): **Hapus foto** (permanen, juga dari R2).

JPG hasilnya sudah membawa ukuran cetak: strip 2×6 inci atau 4R (4×6 inci). Cetak di ukuran asli (100%).

**Galeri** ada di `https://<domain>/#galeri`. Daftarnya hanya untuk tamu dengan nama dan nomor pass yang cocok; HP yang dipakai RSVP langsung masuk. Link dari QR membuka satu sesi tanpa login. Di admin ada centang **Buka kunci galeri photobooth**: kalau aktif, siapa pun yang membuka `/galeri` langsung melihat semua sesi tanpa mengisi nama dan nomor pass (foto photobooth remote yang belum disetujui tetap tidak tampil, dan login lagi terkunci begitu centangnya dilepas). Yang bisa disimpan: hasil dengan frame (versi live dan JPG), slideshow foto tanpa frame (GIF), tiap foto tanpa frame (JPG, utuh seperti dari kamera atau galeri, tidak dipotong), atau semuanya sekaligus lewat **Simpan semua**. Live hanya untuk hasil dengan frame: video 5 detik dengan frame bergerak. Slideshow memutar semua foto mentah bergantian, 0,8 detik per foto. Keduanya MP4 di Chrome dan Safari. Versi live diprioritaskan dan ditargetkan selesai dalam kurang dari semenit; jika encoder terlalu lambat, photobooth beralih ke rekaman realtime. Slideshow dibuat setelahnya. Browser yang tidak bisa menulis MP4 membuat WebM, yang tidak bisa disimpan ke Foto di iPhone.

**Photobooth remote** untuk yang gak hadir (tidak perlu RSVP): bagikan `https://<domain>/remote`. Pembeli bayar per sesi ke QRIS photobooth (`public/assets/qris-remote.jpg`, bukan QRIS HTM), isi nama, upload bukti, lalu foto sendiri pakai kamera HP, tanpa timer (tidak ada jam di layar; server baru menutup sesi yang ditinggalkan setelah 24 jam, `REMOTE_MS`). Harganya di admin, **Photobooth remote, harga per sesi** (bawaan Rp10.000, 0 = tutup). Bukti dicek AI lebih ketat dari bukti HTM: nominal minimal harga sesi, penerimanya harus QRIS photobooth (BINTANG AZHAR, NMID ID1026520801998, `BOOTH_PAYEE` di `src/verify.js`), dan tanggalnya Desember 2026. Satu gambar bukti hanya berlaku untuk satu sesi. Sesi langsung bisa dipakai dan fotonya langsung bisa disimpan pembeli, tapi baru masuk galeri bersama setelah panitia menyetujui di admin, bagian **Photobooth remote** (cocokkan dengan mutasi QRIS). **Tolak** menghapus fotonya. Nomornya R01, R02, … dan tercetak di frame menggantikan nomor pass. Kalau sesi ditutup sebelum ada foto atau dibatalkan, tiketnya masih bisa dipakai. Kode voucher (diatur di admin, bagian Photobooth remote) memberi sesi gratis tanpa bayar dan tanpa persetujuan, bisa dipakai berkali-kali; `B1NTANG` ada sampai daftarnya pertama kali diubah. Di layar potret ada tombol ikon galeri untuk memakai foto dari HP sebagai ganti kamera: foto disimpan utuh (tidak dipotong, sisi terpanjang maksimal 3200 px) dan mengisi slot kosong, tanpa versi live (live-nya foto diam). Pembeli remote tidak punya akses ke galeri bersama: fotonya dibuka lewat tautan `/galeri#<id sesi>` (id acak, ada di layar hasil dengan tombol **Salin tautan fotoku**) atau lewat HP yang dipakai membeli. Nomor R01 dan nama bukan login. Percobaan login galeri dibatasi 20 per menit per IP (`CHECK_LIMIT`).

**Pembayaran otomatis lewat PayKita.** Kalau secret `PAYKITA_KEY` (API key `pk_live_...` project PayKita, akun dengan GoPay Merchant BINTANG AZHAR sebagai QRIS aktif) terpasang, pembeli tidak upload bukti: setelah isi nama, server membuat order PayKita dan halaman menampilkan QRIS dengan nominal persis (bisa +Rp1, +Rp2 kalau ada order lain yang sedang menunggu dengan nominal sama). Halaman mengecek status tiap beberapa detik; begitu lunas, tiket langsung jadi dan langsung disetujui, jadi fotonya otomatis masuk galeri. Order disimpan di HP pembeli, jadi pindah ke aplikasi e-wallet lalu kembali tetap lanjut. Order berlaku 15 menit. **Batal** juga membatalkan order di PayKita, jadi QRIS-nya tidak bisa dibayar lagi; kalau ternyata sudah terlanjur dibayar, pembeli tetap dapat tiketnya. Nomor HP pembeli boleh diisi (opsional) dan tampil di daftar admin. Tanpa `PAYKITA_KEY`, atau kalau PayKita error/tidak menjawab saat order dibuat, halaman beralih ke upload bukti, cek AI, dan persetujuan panitia di atas. Kalau PayKita tidak menjawab saat cek status, halaman terus menunggu dan mencoba lagi (QRIS-nya mungkin sudah dibayar, jadi tidak dialihkan).

```bash
read -rsp "PAYKITA_KEY: " K; echo
bunx cf workers secrets update PAYKITA_KEY --worker ikobasik-2026 --type secret_text --text "$K"
```

File disimpan di bucket R2 `ikobasik-2026-photos`, folder per sesi. Di dev server bucket, galeri, dan daftar sesinya lokal, QR day pass asli mana pun diterima, dan satu pass bisa dipakai berkali-kali.

## Yang perlu diganti nanti

- Tempat, tanggal, jam, dresscode, chip outfit, dan HTM: diatur dari admin mode. Nilai awalnya (sebelum pernah disimpan): tempat `Segera diumumkan`, Jumat 18 Des 2026 pukul 16.00 WIB, dresscode `Y2K!`, lima chip Y2K, HTM Rp75K (`DEFAULT_CONFIG` di `src/admin.js`, dan teks awal di `public/index.html`).
- Deskripsi preview link mengikuti tanggal, jam, dan dresscode dari admin (`defaultTexts` di `src/preview.js`), kecuali kolom deskripsi di panel preview diisi sendiri. Teks di `<head>` `public/index.html` hanya cadangan kalau KV tidak bisa dibaca. Gambar bawaan `public/og.jpg` **tidak ikut berubah**: tulisan "Jumat, 18 Des 2026 · 17.00 WIB" dan "Dresscode Y2K" ada di dalam gambarnya. Kalau jadwal berubah, ganti gambarnya dan naikkan `og.jpg?v=` di `index.html` dan `app.js`.
- Batas tamu: 1 pasangan dan 6 anak (`LIMIT` di `app.js`, dan juga di `src/rsvp.js`).
