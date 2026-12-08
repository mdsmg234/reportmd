# MD REPORT CENTER

Pusat akses laporan Merchandising. **One Link, All Reports.**

Alamat publik (setelah GitHub Pages aktif): https://mdsmg234.github.io/reportmd

## Arsitektur

    Pengguna -> GitHub Pages (index.html, hanya redirect)
             -> Apps Script Web App (app/Index.html + Scripts + Styles)
             -> google.script.run -> app/Code.gs
             -> Spreadsheet MD_REPORT_CENTER_DATABASE

| Folder | Isi |
|---|---|
| `app/` | 4 file yang disalin ke project Google Apps Script |
| `index.html` | Redirect yang dipakai GitHub Pages (**edit URL di sini**) |
| `github-pages/` | Salinan templat redirect |
| `docs/` | Instalasi, deployment & keamanan, panduan pengguna |
| `tools/` | Konfigurasi untuk membangun ulang `app/Styles.html` |

Semuanya memakai layanan gratis. Jangan pernah menyimpan PIN atau token di repository ini.

## Dokumentasi
- [Instalasi](docs/INSTALLATION.md)
- [Deployment & keamanan](docs/DEPLOYMENT.md)
- [Panduan pengguna](docs/USER_GUIDE.md)
