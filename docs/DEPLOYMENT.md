# Deployment

## 1. Web App Apps Script
1. **Deploy** > **Deployment baru** > jenis **Aplikasi web**.
2. Jalankan sebagai: **Saya**. Yang memiliki akses: **Siapa saja**.
3. Deploy, lalu salin URL yang berakhiran `/exec`.

Saat memperbarui kode: **Deploy** > **Kelola deployment** > ikon pensil > **Versi baru**. URL tetap sama.

## 2. Repository GitHub
1. Login sebagai `mdsmg234`, buat repository **Public** bernama `reportmd`.
2. Unggah isi folder `MD-REPORT-CENTER` (isinya, bukan folder pembungkusnya).
3. Edit `index.html` di root: ganti `GANTI_DENGAN_URL_WEB_APP` dengan URL `/exec`.

## 3. GitHub Pages
1. **Settings** > **Pages** > **Deploy from a branch** > `main` / `(root)` > Save.
2. Tunggu beberapa menit, lalu buka https://mdsmg234.github.io/reportmd di jendela penyamaran.
3. Halaman admin langsung: tambahkan `?page=admin`.

## 4. Daftar uji setelah deploy
- [ ] Dashboard tampil
- [ ] Tambah laporan, baris muncul di sheet MASTER_LAPORAN
- [ ] Kartu langsung tampil; pencarian dan filter berjalan
- [ ] Klik kartu membuka Spreadsheet
- [ ] Admin bisa login, edit, urutkan, hapus
- [ ] Ganti PIN sementara
- [ ] URL GitHub Pages mengarahkan dengan benar (coba juga di HP)

# Keamanan dan risiko

**Aplikasi ini terbuka untuk siapa saja di internet.** Kode berjalan sebagai akun pemilik.

| Risiko | Perlindungan yang ada | Sisa risiko |
|---|---|---|
| Orang luar melihat daftar dan link laporan | Peringatan di aplikasi | **Tetap terlihat.** Set tiap Spreadsheet ke "Dibatasi" dan bagikan hanya ke email tim |
| Spam laporan | Honeypot, token form, batas global 5/menit, 30/jam, 100/hari, tombol tutup di Admin | Bot yang dibuat khusus masih bisa lolos sampai batas, dan bisa menghabiskan kuota sehingga tim ikut tertahan |
| Tebak PIN | PIN di-hash, kunci 15 menit setelah 5 salah | Penyerang bisa sengaja membuat admin terkunci; pulihkan dengan `resetPinAdmin` |
| Banjir permintaan | Cache, LockService | Kuota Apps Script bisa habis; tidak bisa dicegah dari dalam script |
| Link menyesatkan | Hanya `docs.google.com/spreadsheets` | Spreadsheet milik orang luar tetap bisa didaftarkan. Periksa Riwayat secara berkala |

Apps Script tidak memberikan alamat IP pengunjung, sehingga pembatasan per orang tidak bisa diandalkan.

## Jika spam terjadi (opsi gratis)
1. **Tutup tambah publik** di Admin > Pengaturan. Paling cepat.
2. **Kode tim** bersama pada form. Efektif, tetapi anggota harus hafal kode (perlu tambahan kode).
3. **Cloudflare Turnstile / Google reCAPTCHA** (ada paket gratis). Perlu akun, kunci rahasia di Script Properties, dan verifikasi di server. Kecocokannya dengan domain sandbox Apps Script harus diuji dulu.
4. **Batasi akses Web App** ke akun Google yang login. Pengunjung wajib login, dan pada Gmail biasa tidak bisa dibatasi hanya ke tim.
