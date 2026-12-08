# Instalasi (sekitar 15 menit)

Gunakan akun **mdsmg234@gmail.com**. Sebaiknya pakai profil Chrome yang hanya login akun ini.

## A. Project Apps Script
1. Buka https://script.google.com lalu klik **Project baru**. Beri nama `MD REPORT CENTER`.
2. File `Code.gs` bawaan: hapus semua isinya, tempel isi `app/Code.gs`.
3. Klik **+** > **HTML**, buat tiga file bernama persis `Index`, `Styles`, `Scripts` (tanpa `.html`).
4. Tempel isi file yang sesuai dari folder `app/`, menggantikan isi bawaan. Simpan semua.

## B. Buat database
1. Di editor, pilih fungsi **setup** pada daftar fungsi, klik **Jalankan**.
2. Setujui izin Google. Jika muncul "Google belum memverifikasi aplikasi ini", klik **Lanjutan** > **Buka MD REPORT CENTER**. Ini wajar karena script milik Anda sendiri.
3. Buka **Log eksekusi**. Catat **PIN ADMIN SEMENTARA** dan link database.
4. Jangan membagikan database `MD_REPORT_CENTER_DATABASE` kepada siapa pun selain admin.

Lanjut ke [DEPLOYMENT.md](DEPLOYMENT.md).

## Lupa PIN / login terkunci
Jalankan fungsi **resetPinAdmin** dari editor, lalu lihat PIN baru di log.
