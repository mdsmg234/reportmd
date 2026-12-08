# Catatan untuk Claude

- Bahasa UI dan dokumentasi: Indonesia.
- URL publik tetap: https://mdsmg234.github.io/reportmd (repo mdsmg234/reportmd). Jangan diganti.
- Jangan mengarang URL deployment Apps Script.
- Setiap fungsi di `Code.gs` tanpa akhiran `_` bisa dipanggil publik. Fungsi baru harus berakhiran `_`; aksi admin didaftarkan di `adminCall`.
- Tulis data hanya lewat `writeTable_` / `appendRow_` (mencegah injeksi rumus), di dalam `withLock_`, lalu `bumpCache_`.
- Di frontend render teks dengan `textContent`, bukan `innerHTML`. Hindari template literal (HtmlService bisa merusaknya).
- `app/Styles.html` adalah hasil build. Jika kelas Tailwind berubah, jalankan dari folder `tools/`:
  `npx tailwindcss@3 -c tailwind.config.js -i input.css --minify`, lalu bungkus hasilnya dengan `<style>`.
- `index.html` (root) dipakai GitHub Pages.
