# IKOBASIK 2026 · Design

Panduan desain undangan dan RSVP IKOBASIK · Seven Years Later (Chrome Nostalgia Edition), Ilmu Komunikasi FISIP UNTAN angkatan 2019. Semua nilai di sini sama dengan yang dipakai di `public/styles.css`.

## Arah

- **Produk:** undangan digital satu layar dan RSVP untuk angkatan 2019, Jumat 18 Desember 2026, 16.00 WIB.
- **Karakter:** nostalgia Y2K, retro-futuristik, mewah, sedikit iseng. Kata "reuni" tidak dipakai; nama acaranya "Seven Years Later".
- **Dunia:** era 2000-an dan dunia komunikasi: chrome, hologram, kaset dan tape recorder, kursor pixel, jam digital, film grain. Kartu pers, rilis media, kartu akses acara, chrome, hologram, langit senja.
- **Momen utama:** day pass VIP holografik yang tergantung di lanyard. Tampil di depan kartu undangan, di layar konfirmasi, dan di gambar PNG yang bisa diunduh dan dibagikan.
- **Ciri khas:** bahasa jurnalistik dan kehumasan sebagai bumbu copy: "Media pass", "Day pass", "Press release · untuk disiarkan". Dipakai seperlunya.

Prinsip: bagian antarmuka (tombol, teks, label) tetap tenang. Warna holo, chrome, dan kilau disimpan untuk day pass, bingkai kartu, dan judul IKOBASIK.

## Warna

Token didefinisikan di `:root` (terang) dan `[data-theme=dark]` (gelap).

| Token | Terang | Gelap | Dipakai untuk |
|---|---|---|---|
| `--color-ground` | `#ECEFF6` | `#110E18` | latar halaman |
| `--color-surface` | `#FFFFFF` | `#1D1927` | kartu, input |
| `--color-ink` | `#16131C` | `#F4F1FA` | teks utama, garis |
| `--color-ink-soft` | `#5D5868` | `#ABA4BC` | teks sekunder, label |
| `--color-line` | `#16131C` | `#F4F1FA` | border tebal Y2K |
| `--color-chrome` | `#C7CEDB` | `#4B5263` | gradien chrome |
| `--color-chrome-light` | `#F4F6FA` | `#A3ABBD` | sorotan chrome |
| `--color-chrome-dark` | `#8C93A3` | `#262A35` | bayangan chrome |
| `--color-accent` | `#FF3EA5` | `#FF4FAE` | tombol utama, lanyard, nomor track |
| `--color-accent-soft` | `#FFD3EA` | `#4D1A3C` | avatar, tombol plus |
| `--color-ice` / `--color-lavender` | `#A8E9FF` / `#C9B8FF` | `#1C6584` / `#47379A` | stiker, tombol jendela di PNG |
| `--color-on-accent` | `#FFFFFF` | `#07060B` | teks di atas pink |
| `--color-holo-1…4` | `#FFB8E1` `#C9B8FF` `#A8E9FF` `#D8FFB0` | `#7A2A64` `#47379A` `#1C6584` `#3E6E1A` | hologram: pass, bingkai kartu, foil |
| `--color-shadow` | `#16131C` | `#5B4C82` | bayangan keras tombol dan panel |
| `--color-lcd` / `--color-lcd-text` | `#16131C` / `#D8FFB0` | `#07060B` / `#B6F36A` | sel hitung mundur |

Aturan:
- Pink hanya untuk satu aksi utama per layar, lanyard, dan penanda kecil (nomor track, fokus).
- Holo hanya di day pass, bingkai kartu, foil, tag jumlah hadir, dan bar judul rundown.
- Teks di atas tombol pink: putih di tema terang, `--color-lcd` di tema gelap.

## Tipografi

Tiga keluarga huruf, semuanya dari Google Fonts. Jangan menambah font lain.

| Token | Font | Dipakai untuk |
|---|---|---|
| `--font-display` | Unbounded 400–900 | judul, IKOBASIK, VIP, nilai info, tombol |
| `--font-body` | Space Grotesk 400–700 | paragraf, teks form, catatan tamu |
| `--font-pixel` | Silkscreen | label kecil, kicker, petunjuk; selalu kapital dengan spasi huruf `.08em` |

Skala: `--text-xs` 11 · `--text-sm` 13 · `--text-base` 15 · `--text-lg` 18 · `--text-xl` 24 · `--text-2xl` 34. Judul IKOBASIK di kartu memakai `clamp(34px, 11vw, 44px)`.

Teks chrome (`.chrome-text`): gradien chrome iridescent (putih, biru es, silver, pink, lavender, hijau muda) di-clip ke teks, outline 1px, bayangan keras pink 2×3px, dan cahaya lavender. Bukan silver polos. Dipakai untuk IKOBASIK, SEVEN YEARS LATER, dan VIP.

## Bentuk dan kedalaman

- Radius: `--radius-sm` 8 (input, sel), `--radius-md` 14 (panel), `--radius-lg` 22, kartu undangan 26, pill 999 (tombol, tag, chip).
- Border khas Y2K: 2px `--color-line` di tombol, input, panel, avatar.
- Bayangan keras: tombol `4px 4px 0 var(--color-shadow)`, kontrol kecil `2px 2px 0`. Saat ditekan, elemen bergeser sejauh bayangannya.
- Kartu undangan: bingkai conic chrome-holo 1.5px, garis dalam 1px dengan opasitas 14%, bayangan lembut yang panjang. Di tema gelap, bayangannya jadi cahaya ungu.
- Noise: tekstur `feTurbulence` (`--noise`) dengan blend `overlay` di atas langit, kartu, dan pass, plus noise piksel di PNG pass. Opasitas 0.22–0.45, cukup supaya gambar tidak terasa terlalu mulus.

## Komponen

- **Kartu undangan (flip):** depan berisi lanyard + pass, IKOBASIK dan "Seven Years Later", tanggal dan jam. Belakang berisi "Press release · untuk disiarkan", tracklist 01–03 (tanggal, tempat, dresscode), chip outfit, hitung mundur, dan jumlah konfirmasi. Dibalik dengan ketuk, geser horizontal lebih dari 40px, atau Enter/Spasi.
- **Day pass:** kartu holo dengan lubang slot, "Day pass · No. xxx" (di halaman depan "Media pass", akses "IKOBASIK 4.0"), VIP chrome, akses atau nama tamu, field (tanggal, tamu, akses), dan barcode. Bergoyang pelan saat diam. Saat di-hover atau disentuh, kartu miring ke arah pointer hingga sekitar 18°, bergeser menjauh 10–14px, dan kilaunya mengikuti pointer. Ketukan memberi efek pantul.
- **Lanyard:** dua tali pink miring ±10° dengan teks pixel vertikal (IKOBASIK / VIP) dan klip chrome.
- **Tombol utama:** pill 56px, pink, teks Unbounded kapital, bayangan keras. Satu per layar.
- **Toggle tema:** pill 56×30, kenop pink dengan ikon matahari/bulan. Pilihan disimpan di `localStorage`.
- **Panel form (`data_tamu.exe`):** jendela ala OS 2000-an dengan bar chrome dan tiga titik.
- **Stepper tamu:** label (Pasangan / Anak), tombol bulat − dan +, angka tabular.
- **Sel hitung mundur:** kotak LCD gelap dengan angka hijau neon, diperbarui tiap detik.
- **Baris tamu:** avatar inisial bulat dengan latar pink lembut, nama, dan catatan jumlah tamu.

- **QR besar:** ketuk day pass membuka dialog putih dengan QR selebar layar, nama, dan nomor. Selalu hitam di atas putih di kedua tema supaya mudah di-scan.
- **Disket:** ikon di tombol Download Day Pass (`.disk`), pasangan kaset di tombol rundown. Penutup logamnya bergeser, dua baris label tertulis, lalu disketnya turun sedikit; loop 3 detik.
- **Pembayaran (`bayar_htm.exe`):** panel di bawah data tamu, dan dialog di day pass kalau buktinya belum ada: HTM besar, gambar QRIS utuh (tidak diberi gaya, supaya dikenali dan mudah di-scan), pill "Simpan gambar QRIS", lalu upload bukti bayar dengan pratinjau.
- **Rundown (`rundown.exe`):** tombol sekunder "Lihat rundown" (dengan kaset mini) membuka jendela pemutar musik 2000-an: bar judul holo, badan chrome, layar LCD dengan equalizer, kaset dan tulisan RUNDOWN chrome, lalu playlist bernomor dengan jam di label LCD. LCD menampilkan hitung mundur ke acara pertama sebelum mulai, acara yang sedang berlangsung saat hari H, dan pesan memuat/kosong/gagal. Baris yang sedang berlangsung berlatar `--color-accent-soft` dengan garis pink; yang sudah lewat diredupkan. Kalau panjang, playlist yang scroll.
- **Check-in (`scan_pass.exe`):** jendela kamera dengan bingkai sudut hijau LCD dan blok hasil di bawahnya. Warna hasil sama di kedua tema dengan teks `#16131C`: hijau `#3DDC8A` (silakan masuk), kuning `#FFC83D` (sudah check-in), merah `#FF7A6B` (ditolak). Status selalu ditulis, tidak hanya lewat warna.
- **Photobooth dan galeri:** halaman sendiri selebar layar, selalu tema gelap (langit malam). Label pendek tanpa keterangan tambahan. Tiga pilihan ukuran: **Strip** 2×6 inci (Media pass, Boombox, Bling, CD, Butterfly, Disco, Denim, Holo strip, White, Pearl; 4 foto), **2 strip** 4×6 inci yang bisa dipotong di tengah (Night sky, Love, dan semua desain strip; 4 atau 6 foto), dan **4R** 4×6 inci dengan tab 4 foto, 5–6 foto, dan 8 foto (Homepage, Desktop, Player, White, Photo sticker, versi besar tiap desain strip, dan semua desain 2 strip dengan 8 foto). **Retro pop** ada di semua ukuran: pita warna bergelombang, stiker peace, megafon PR, mikrofon PRESS, dan pita "STILL US · IKOM '19" di depan dan belakang foto. Sebagian frame tanpa tulisan IKOBASIK; judulnya "Class of '19", "Dance '19", atau "Love, '19". Di 2 strip, tulisan kiri dan kanan boleh berbeda (mis. "Seven Years Later", "Chrome Nostalgia Edition", "Back in Frame"), tapi gaya hurufnya sama: kalau kiri kapital semua, kanan juga. Denim sama di kiri dan kanan; kanannya sobek. Night sky kanan: "SEVEN YEARS LATER" melengkung dengan sedikit motion blur, dan di belakangnya berjalan wisudawan, jurnalis, humas, dan kucing. CD punya empat jenis keping (silver, hitam tergores, gold CD-R tulisan tangan, print), sedikit 3D. Boombox, CD, Holo strip, Media pass, Night sky, Player, dan Desktop diberi grain, garis CRT, atau goresan halus; frame lain tetap mulus. White dan Pearl hampir polos putih; elemen acaranya kecil saja. Semua frame bergerak di pratinjau dan versi live, memakai elemen undangan: kaset, media pass, kucing, love, dan kilau. Gerakannya pas 5 detik supaya videonya berulang mulus. Nama tamu tidak ada di frame, tulisannya "Seven Years Later".
- **Plat nama (`.plate`):** nama di header photobooth dan galeri, meniru tombol 88×31 di homepage lama: kamera pixel di atas chrome, nama, label pink, bayangan keras pink. Judul galeri ada di jendela `galeri.exe` berlatar holo dengan DSLR dan bilik photobooth pixel: kamera nge-flash, lalu strip foto keluar.

## Gerak

| Gerak | Durasi | Catatan |
|---|---|---|
| Flip kartu | 0.8s `cubic-bezier(.6,0,.4,1)` | rotateY −180°: ke belakang dari kanan ke kiri, ke depan arah sebaliknya. Easing harus simetris: sisi kartu ditukar tepat di tengah durasi, saat kartu menyamping 90° |
| Kucing pixel | 11s linear, bolak-balik | selalu tampil di depan dan belakang kartu, di semua ukuran layar |
| Pindah layar | 0.45s | fade + naik 12px |
| Goyang pass | 6s loop | rotasi kecil, berhenti saat disentuh |
| Bintang | 2.8s kedip + 7s melayang | delay berbeda tiap bintang |
| Tombol ditekan | 0.12s | geser ke arah bayangan |

Semua animasi loop dimatikan saat `prefers-reduced-motion: reduce`.

## Layout

- **Satu layout untuk semua ukuran layar:** tampilan HP. Topbar, kartu flip yang mengisi sisa tinggi, tombol RSVP, dan catatan batas RSVP. Tidak ada scroll halaman.
- **Desktop/tablet (≥600px):** kolom aplikasi tetap selebar HP (maks. 430px, tinggi maks. 932px) dan berada di tengah layar. Yang melebar hanya latar langit, lapisan tipis, noise, dan bintang, yang mengisi seluruh layar.
- Padding tepi 24px. Semua jarak memakai kelipatan 4.

## Copy

- Bahasa Indonesia santai, sapaan "kamu".
- Tanpa tanda seru di antarmuka, kecuali "Y2K!" di dresscode, yang memang sengaja.
- Label pendek dalam huruf pixel: "Hitung mundur", "Bawa tamu (opsional)", "Batas RSVP 17 Desember 2026".
- Istilah komunikasi dipakai sebagai bumbu, bukan di setiap kalimat.

## Gambar yang dibagikan

PNG day pass 1080×1920 (9:16, untuk story), digambar di canvas dan mengikuti tema aktif. Satu tombol, "Download Day Pass"; di iPhone tombol ini membuka menu share karena Safari tidak bisa mengunduh langsung. Tidak ada tombol "Bagikan" terpisah.

Ramai, tapi tidak ada elemen yang saling tumpuk. Urutan dari atas:
- bar jendela `ikobasik://day_pass.exe` dengan tiga tombol (pink, biru es, lavender);
- SEVEN YEARS LATER dalam chrome iridescent, lalu "Chrome Nostalgia Edition";
- baris tengah: tape recorder di kiri, lanyard di tengah, stiker VIP ACCESS dan CLASS OF 2019 di kanan;
- kartu holo: DAY PASS dan nomor, VIP chrome, kursor pixel di sebelah VIP, nama (mengecil otomatis), tanggal/tamu/akses, QR check-in, jam digital 16:00, barcode;
- lantai grid retro di belakang kartu, lima bintang di tepi;
- footer IKOBASIK chrome dan "Ilmu Komunikasi FISIP UNTAN 2019";
- film grain di seluruh gambar, kecuali QR yang digambar paling akhir supaya selalu terbaca.

QR berisi `IKOBASIK-2026|IKB-<no>|<nama>|<tamu>` untuk check-in. Di layar konfirmasi, QR yang sama tampil kecil di pass.

## Kursor

Kursor gaya Bibata versi pixel: panah hitam tebal dengan garis putih dan ekor pendek. Di atas elemen yang bisa diklik, isinya pink. Bentuk yang sama dipakai di PNG.

## Aksesibilitas

Target: WCAG 2.2 AA, kecuali 2.2.2 (lihat animasi di bawah).

- `--color-accent` hanya untuk bidang (tombol, strap, label). Teks dan outline fokus memakai `--color-accent-text`, yang cukup gelap (atau terang) untuk dibaca di atas langit. Teks di atas aksen pink berwarna tinta, bukan putih.
- Teks kecil tidak langsung di atas langit: daftar tamu ada di panel. Tautan di bawah day pass bergaris bawah tanpa latar, dengan bayangan lembut sewarna latar supaya tetap terbaca.
- Kartu flip dan day pass punya tombol transparan (`.cover`) untuk keyboard dan screen reader. Sisi kartu yang tidak terlihat `aria-hidden`.
- Animasi selalu jalan, kecuali perangkatnya memakai "reduce motion". Tidak ada tombol jeda di halaman (keputusan desain; WCAG 2.2.2 memintanya).
- Pindah layar memindahkan fokus ke layar baru. Error form memakai `role="alert"` dan `aria-invalid`; toast memakai `role="status"`.
- Target sentuh 44px, tombol utama 56px. Urutan rundown bisa diubah tanpa menggeser (Naikkan / Turunkan).
- Layar sangat pendek atau zoom 200%: kartu tetap setinggi 600px dan halamannya scroll.

## Fusion: sentuhan story "year in review"

Gaya Y2K di atas tetap jadi dasar. Unsur story tahunan (inspirasi dari kit Wrapped 2026) ditambahkan di atasnya, tanpa logo atau nama merek pihak lain.

- **Warna per halaman:** `data-hue` di `<html>` diatur `app.js`. Depan kartu `pink`, belakang kartu `ungu`, form `hijau`, day pass `pink`. Token `--color-accent`, `--color-accent-soft`, `--color-on-accent`, `--color-glow` didaftarkan dengan `@property` sehingga berganti halus (0.8s). Tema terang/gelap tetap lewat toggle.
- **Aura swirl:** cincin pelangi "thermal" di bagian atas depan kartu (`.swirl`, filter SVG `#warp`), juga di PNG.
- **Edge glow:** cahaya warna halaman di tepi kartu dan langit (`--color-glow`).
- **Angka besar:** sisa hari di belakang kartu (`.bignum`) dengan bayangan keras Y2K dan sinar berputar (`.rays`); jam/menit/detik tetap di sel LCD.
- **Day pass:** tab vertikal ala kartu koleksi (`.ptab`) dan kaset mini dengan gulungan berputar (`.tape`).
- **Daftar tamu bernomor** seperti daftar "top".
- **Kursor:** panah pixel kecil (18×26) untuk umum. Saat hover link/tombol muncul kucing pixel pink beranimasi (kedip, mata senang, sedikit memantul, mengecil saat diklik); dibuat dengan elemen `.catcur` yang mengikuti mouse karena kursor CSS tidak bisa beranimasi. Di layar sentuh atau dengan reduced motion, kucingnya statis lewat `--cur-pointer`.
- **HTM:** baris 04 di belakang kartu, berdampingan dengan Dresscode, memakai label price tag (`.pricetag`) miring warna aksen halaman: Rp75K.
- **Petunjuk kartu:** "Flip this card".
- **PNG day pass:** tanpa tape recorder dan tanpa kursor. Nama tamu jadi judul chrome (1–2 baris, ukuran menyesuaikan), di bawahnya badge "VIP" (pil warna aksen, garis tepi, bayangan keras). Field: Tanggal, Tamu, Tempat (TBA sampai `#venue` diisi).
- **Film grain:** noise monokrom (`--noise-mono`) bergerak di atas seluruh halaman (`body::after`, blend overlay, 0.16 terang / 0.22 gelap), juga di kartu dan day pass. PNG memakai grain ±20 plus sedikit "debu".
