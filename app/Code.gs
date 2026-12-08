/**
 * MD REPORT CENTER - Backend Google Apps Script
 *
 * PENTING (keamanan): setiap fungsi TANPA akhiran "_" bisa dipanggil siapa pun
 * dari browser lewat google.script.run. Karena itu fungsi publik dibatasi pada:
 *   doGet, include, getPublicData, getFormToken, submitReport, adminLogin, adminCall
 * serta setup dan resetPinAdmin yang menolak pemanggil selain pemilik.
 */

var CFG = {
  DB_NAME: 'MD_REPORT_CENTER_DATABASE',
  SHEETS: {
    MASTER_LAPORAN: ['ID', 'NAMA_LAPORAN', 'KATEGORI', 'DESKRIPSI', 'URL_SPREADSHEET', 'STATUS', 'CREATED_AT', 'UPDATED_AT', 'SORT_ORDER'],
    KATEGORI: ['ID', 'NAMA_KATEGORI', 'STATUS'],
    AUDIT_LOG: ['TIMESTAMP', 'USER_ACTION', 'REPORT_ID', 'REPORT_NAME', 'DESCRIPTION'],
    SETTINGS: ['KEY', 'VALUE', 'KETERANGAN']
  },
  CATEGORIES: ['DAILY', 'WEEKLY', 'MONTHLY', 'MONITORING', 'PLU', 'SUPPLIER', 'BUYING', 'ADMINISTRASI', 'LAINNYA'],
  MAX_NAME: 100,
  MAX_DESC: 300,
  MAX_CATEGORY: 30,
  MAX_REPORTS: 1000,
  MAX_AUDIT: 5000,
  LIMIT_MINUTE: 5,
  LIMIT_HOUR: 30,
  LIMIT_DAY: 100,
  FORM_MIN_SECONDS: 2,
  CACHE_SECONDS: 300,
  SESSION_SECONDS: 1800,
  PIN_MIN: 8,
  PIN_MAX_FAIL: 5,
  PIN_LOCK_MINUTES: 15,
  HASH_ROUNDS: 500
};

/* ===================== WEB APP ===================== */

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.startPage = e && e.parameter && e.parameter.page === 'admin' ? 'admin' : 'home';
  return t.evaluate()
    .setTitle('MD REPORT CENTER')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(name) {
  if (name !== 'Styles' && name !== 'Scripts') throw new Error('File tidak diizinkan.');
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/* ===================== INSTALASI (khusus pemilik) ===================== */

/** Jalankan sekali dari editor Apps Script. Aman dijalankan ulang. */
function setup() {
  assertOwner_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var props = PropertiesService.getScriptProperties();
    var ss;
    var id = props.getProperty('DB_ID');
    if (id) {
      ss = SpreadsheetApp.openById(id);
    } else {
      ss = SpreadsheetApp.create(CFG.DB_NAME);
      props.setProperty('DB_ID', ss.getId());
    }

    Object.keys(CFG.SHEETS).forEach(function (name) {
      var headers = CFG.SHEETS[name];
      var sh = ss.getSheetByName(name) || ss.insertSheet(name);
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sh.setFrozenRows(1);
    });
    var blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('Sheet 1');
    if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);

    if (readTable_('KATEGORI').length === 0) {
      writeTable_('KATEGORI', CFG.CATEGORIES.map(function (n) {
        return { ID: newId_('KAT'), NAMA_KATEGORI: n, STATUS: 'AKTIF' };
      }));
    }
    if (readTable_('SETTINGS').length === 0) {
      writeTable_('SETTINGS', [
        { KEY: 'PUBLIC_SUBMIT', VALUE: 'AKTIF', KETERANGAN: 'AKTIF / NONAKTIF: pengunjung boleh menambah laporan' }
      ]);
    }

    Logger.log('Database: ' + ss.getUrl());
    if (!props.getProperty('PIN_HASH')) {
      var pin = randomPin_();
      storePin_(pin);
      Logger.log('PIN ADMIN SEMENTARA: ' + pin + '  (catat sekarang, lalu ganti di halaman Admin)');
    } else {
      Logger.log('PIN admin sudah ada dan tidak diubah.');
    }
    bumpCache_();
  } finally {
    lock.releaseLock();
  }
}

/** Jika lupa PIN atau login terkunci: jalankan dari editor, lihat PIN baru di log. */
function resetPinAdmin() {
  assertOwner_();
  var pin = randomPin_();
  storePin_(pin);
  PropertiesService.getScriptProperties().deleteProperty('PIN_FAIL');
  Logger.log('PIN ADMIN BARU: ' + pin);
}

function assertOwner_() {
  var active = Session.getActiveUser().getEmail();
  if (!active || active !== Session.getEffectiveUser().getEmail()) {
    throw new Error('Akses ditolak.');
  }
}

/* ===================== API PUBLIK ===================== */

function getPublicData() {
  return respond_(function () {
    var cache = CacheService.getScriptCache();
    var key = 'PUBLIC_' + cacheVersion_();
    var hit = cacheGet_(cache, key);
    if (hit) return hit;

    var all = readTable_('MASTER_LAPORAN');
    var active = all.filter(function (r) { return r.STATUS === 'AKTIF'; });
    var data = {
      reports: sortReports_(active).map(publicReport_),
      categories: readTable_('KATEGORI')
        .filter(function (c) { return c.STATUS === 'AKTIF'; })
        .map(function (c) { return String(c.NAMA_KATEGORI); }),
      total: all.length,
      publicSubmit: publicSubmitOn_()
    };
    cachePut_(cache, key, data);
    return data;
  });
}

/** Token sekali pakai untuk form publik (menyulitkan bot sederhana). */
function getFormToken() {
  return respond_(function () {
    var token = Utilities.getUuid();
    CacheService.getScriptCache().put('FORM_' + token, String(Date.now()), 3600);
    return { token: token };
  });
}

function submitReport(form) {
  return respond_(function () {
    form = form || {};
    if (form.website) fail_('Permintaan ditolak.'); // honeypot
    var cache = CacheService.getScriptCache();
    var tokenKey = 'FORM_' + String(form.token || '').slice(0, 64);
    var issued = Number(cache.get(tokenKey));
    if (!issued) fail_('Sesi formulir kedaluwarsa. Tutup lalu buka kembali formulir.');
    if (Date.now() - issued < CFG.FORM_MIN_SECONDS * 1000) fail_('Terlalu cepat. Tunggu beberapa detik lalu simpan lagi.');

    return withLock_(function () {
      if (!publicSubmitOn_()) fail_('Penambahan laporan sedang ditutup oleh admin.');
      if (!cache.get(tokenKey)) fail_('Formulir ini sudah terkirim.');
      checkRate_();
      var report = insertReport_(form, 'PUBLIK');
      countRate_();
      cache.remove(tokenKey);
      return { report: publicReport_(report) };
    });
  });
}

function adminLogin(pin) {
  return respond_(function () {
    var props = PropertiesService.getScriptProperties();
    checkPinLock_(props);
    return withLock_(function () {
      checkPinLock_(props);
      if (!verifyPin_(String(pin || '').slice(0, 64))) {
        registerPinFail_(props);
        fail_('PIN salah.');
      }
      props.deleteProperty('PIN_FAIL');
      audit_('ADMIN_LOGIN', '', '', 'Login admin berhasil');
      return { token: newSession_() };
    });
  });
}

/** Satu-satunya pintu fungsi admin. Token diperiksa sebelum aksi apa pun. */
function adminCall(token, action, payload) {
  return respond_(function () {
    requireSession_(token);
    var actions = {
      data: adminData_,
      addReport: adminAddReport_,
      updateReport: adminUpdateReport_,
      deleteReport: adminDeleteReport_,
      toggleReport: adminToggleReport_,
      moveReport: adminMoveReport_,
      addCategory: adminAddCategory_,
      renameCategory: adminRenameCategory_,
      toggleCategory: adminToggleCategory_,
      deleteCategory: adminDeleteCategory_,
      setPublicSubmit: adminSetPublicSubmit_,
      changePin: adminChangePin_,
      logout: function () {
        CacheService.getScriptCache().remove(sessionKey_(token));
        return {};
      }
    };
    if (!Object.prototype.hasOwnProperty.call(actions, action)) fail_('Aksi tidak dikenal.');
    if (action === 'data' || action === 'logout') return actions[action](payload || {});
    return withLock_(function () { return actions[action](payload || {}); });
  });
}

/* ===================== AKSI ADMIN ===================== */

function adminData_() {
  var reports = sortReports_(readTable_('MASTER_LAPORAN')).map(function (r) {
    var o = publicReport_(r);
    o.status = r.STATUS;
    o.updatedAt = iso_(r.UPDATED_AT);
    return o;
  });
  var categories = readTable_('KATEGORI').map(function (c) {
    return {
      id: String(c.ID),
      name: String(c.NAMA_KATEGORI),
      status: c.STATUS,
      count: reports.filter(function (r) { return r.category === String(c.NAMA_KATEGORI); }).length
    };
  });
  var log = readTable_('AUDIT_LOG').slice(-200).reverse().map(function (a) {
    return {
      time: iso_(a.TIMESTAMP),
      action: String(a.USER_ACTION),
      name: String(a.REPORT_NAME),
      description: String(a.DESCRIPTION)
    };
  });
  return { reports: reports, categories: categories, log: log, publicSubmit: publicSubmitOn_() };
}

function adminAddReport_(p) {
  insertReport_(p, 'ADMIN');
  return {};
}

function adminUpdateReport_(p) {
  var rows = readTable_('MASTER_LAPORAN');
  var row = findById_(rows, p.id);
  var clean = validateReport_(p, rows, row.ID, row.KATEGORI);
  row.NAMA_LAPORAN = clean.name;
  row.KATEGORI = clean.category;
  row.DESKRIPSI = clean.description;
  row.URL_SPREADSHEET = clean.url;
  row.UPDATED_AT = new Date();
  writeTable_('MASTER_LAPORAN', rows);
  audit_('ADMIN_EDIT', row.ID, clean.name, clean.url);
  bumpCache_();
  return {};
}

function adminDeleteReport_(p) {
  var rows = readTable_('MASTER_LAPORAN');
  var row = findById_(rows, p.id);
  writeTable_('MASTER_LAPORAN', rows.filter(function (r) { return r !== row; }));
  audit_('ADMIN_HAPUS', row.ID, row.NAMA_LAPORAN, row.URL_SPREADSHEET);
  bumpCache_();
  return {};
}

function adminToggleReport_(p) {
  var rows = readTable_('MASTER_LAPORAN');
  var row = findById_(rows, p.id);
  row.STATUS = row.STATUS === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
  row.UPDATED_AT = new Date();
  writeTable_('MASTER_LAPORAN', rows);
  audit_('ADMIN_STATUS', row.ID, row.NAMA_LAPORAN, row.STATUS);
  bumpCache_();
  return {};
}

function adminMoveReport_(p) {
  var rows = sortReports_(readTable_('MASTER_LAPORAN'));
  var row = findById_(rows, p.id);
  var i = rows.indexOf(row);
  var j = i + (p.direction === 'up' ? -1 : 1);
  if (j < 0 || j >= rows.length) return {};
  rows[i] = rows[j];
  rows[j] = row;
  rows.forEach(function (r, n) { r.SORT_ORDER = (n + 1) * 10; });
  writeTable_('MASTER_LAPORAN', rows);
  audit_('ADMIN_URUTAN', row.ID, row.NAMA_LAPORAN, p.direction === 'up' ? 'Naik' : 'Turun');
  bumpCache_();
  return {};
}

function adminAddCategory_(p) {
  var rows = readTable_('KATEGORI');
  var name = validateCategoryName_(p.name, rows, null);
  rows.push({ ID: newId_('KAT'), NAMA_KATEGORI: name, STATUS: 'AKTIF' });
  writeTable_('KATEGORI', rows);
  audit_('KATEGORI_TAMBAH', '', '', name);
  bumpCache_();
  return {};
}

function adminRenameCategory_(p) {
  var rows = readTable_('KATEGORI');
  var row = findById_(rows, p.id);
  var old = String(row.NAMA_KATEGORI);
  var name = validateCategoryName_(p.name, rows, row.ID);
  row.NAMA_KATEGORI = name;
  writeTable_('KATEGORI', rows);
  var reports = readTable_('MASTER_LAPORAN');
  reports.forEach(function (r) { if (String(r.KATEGORI) === old) r.KATEGORI = name; });
  writeTable_('MASTER_LAPORAN', reports);
  audit_('KATEGORI_UBAH', '', '', old + ' -> ' + name);
  bumpCache_();
  return {};
}

function adminToggleCategory_(p) {
  var rows = readTable_('KATEGORI');
  var row = findById_(rows, p.id);
  row.STATUS = row.STATUS === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
  writeTable_('KATEGORI', rows);
  audit_('KATEGORI_STATUS', '', '', row.NAMA_KATEGORI + ': ' + row.STATUS);
  bumpCache_();
  return {};
}

function adminDeleteCategory_(p) {
  var rows = readTable_('KATEGORI');
  var row = findById_(rows, p.id);
  var used = readTable_('MASTER_LAPORAN').some(function (r) { return String(r.KATEGORI) === String(row.NAMA_KATEGORI); });
  if (used) fail_('Kategori masih dipakai laporan. Pindahkan laporannya atau nonaktifkan kategori.');
  writeTable_('KATEGORI', rows.filter(function (r) { return r !== row; }));
  audit_('KATEGORI_HAPUS', '', '', row.NAMA_KATEGORI);
  bumpCache_();
  return {};
}

function adminSetPublicSubmit_(p) {
  var rows = readTable_('SETTINGS').filter(function (r) { return r.KEY !== 'PUBLIC_SUBMIT'; });
  var value = p.enabled === true ? 'AKTIF' : 'NONAKTIF';
  rows.push({ KEY: 'PUBLIC_SUBMIT', VALUE: value, KETERANGAN: 'AKTIF / NONAKTIF: pengunjung boleh menambah laporan' });
  writeTable_('SETTINGS', rows);
  audit_('PENGATURAN', '', '', 'Tambah laporan publik: ' + value);
  bumpCache_();
  return {};
}

function adminChangePin_(p) {
  var props = PropertiesService.getScriptProperties();
  checkPinLock_(props);
  if (!verifyPin_(String(p.oldPin || '').slice(0, 64))) {
    registerPinFail_(props);
    fail_('PIN lama salah.');
  }
  var pin = String(p.newPin || '');
  if (pin.length < CFG.PIN_MIN || pin.length > 64) fail_('PIN baru harus ' + CFG.PIN_MIN + '-64 karakter.');
  if (/^(.)\1+$/.test(pin) || '01234567890123456789'.indexOf(pin) >= 0) fail_('PIN terlalu mudah ditebak.');
  storePin_(pin); // sekaligus membatalkan semua sesi lama
  audit_('PIN_DIGANTI', '', '', 'PIN admin diganti');
  return { token: newSession_() };
}

/* ===================== LOGIKA LAPORAN ===================== */

function insertReport_(input, source) {
  var rows = readTable_('MASTER_LAPORAN');
  if (rows.length >= CFG.MAX_REPORTS) fail_('Batas jumlah laporan tercapai. Hubungi admin.');
  var clean = validateReport_(input, rows, null, null);
  var max = rows.reduce(function (m, r) { return Math.max(m, Number(r.SORT_ORDER) || 0); }, 0);
  var now = new Date();
  var report = {
    ID: newId_('LAP'),
    NAMA_LAPORAN: clean.name,
    KATEGORI: clean.category,
    DESKRIPSI: clean.description,
    URL_SPREADSHEET: clean.url,
    STATUS: 'AKTIF',
    CREATED_AT: now,
    UPDATED_AT: now,
    SORT_ORDER: max + 10
  };
  appendRow_('MASTER_LAPORAN', report);
  audit_(source === 'ADMIN' ? 'ADMIN_TAMBAH' : 'PUBLIK_TAMBAH', report.ID, report.NAMA_LAPORAN, report.URL_SPREADSHEET);
  bumpCache_();
  return report;
}

function validateReport_(input, rows, ownId, currentCategory) {
  var name = cleanText_(input.name);
  var description = cleanText_(input.description);
  var category = String(input.category || '').trim();
  if (!name) fail_('Nama laporan wajib diisi.');
  if (name.length > CFG.MAX_NAME) fail_('Nama laporan maksimal ' + CFG.MAX_NAME + ' karakter.');
  if (description.length > CFG.MAX_DESC) fail_('Deskripsi maksimal ' + CFG.MAX_DESC + ' karakter.');
  var categoryOk = category === currentCategory || readTable_('KATEGORI').some(function (c) {
    return String(c.NAMA_KATEGORI) === category && c.STATUS === 'AKTIF';
  });
  if (!category || !categoryOk) fail_('Pilih kategori yang tersedia.');
  var parsed = parseSheetUrl_(input.url);
  var duplicate = rows.some(function (r) {
    if (r.ID === ownId) return false;
    var other = matchSheetUrl_(r.URL_SPREADSHEET);
    return other && other.id === parsed.id;
  });
  if (duplicate) fail_('Spreadsheet ini sudah terdaftar. Cek daftar laporan atau hubungi admin.');
  return { name: name, description: description, category: category, url: parsed.url };
}

function matchSheetUrl_(raw) {
  var m = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/(e\/)?([A-Za-z0-9_-]{20,})(\/[^?#\s]*)?(\?[^#\s]*)?(#\S*)?$/.exec(String(raw || '').trim());
  if (!m) return null;
  return { published: !!m[1], id: m[2], query: m[4] || '', hash: m[5] || '' };
}

/** Menerima hanya link Google Spreadsheet lalu membakukannya. */
function parseSheetUrl_(raw) {
  var text = String(raw || '').trim();
  if (!text) fail_('Link Spreadsheet wajib diisi.');
  var m = text.length <= 500 ? matchSheetUrl_(text) : null;
  if (!m) fail_('Link tidak valid. Gunakan link seperti https://docs.google.com/spreadsheets/d/...');
  var base = 'https://docs.google.com/spreadsheets/d/';
  if (m.published) return { id: m.id, url: base + 'e/' + m.id + '/pubhtml' };
  var url = base + m.id + '/edit';
  var key = /[?&]resourcekey=([A-Za-z0-9_-]+)/.exec(m.query);
  if (key) url += '?resourcekey=' + key[1];
  var gid = /gid=(\d+)/.exec(m.hash) || /[?&]gid=(\d+)/.exec(m.query);
  if (gid) url += '#gid=' + gid[1];
  return { id: m.id, url: url };
}

function validateCategoryName_(raw, rows, ownId) {
  var name = cleanText_(raw).toUpperCase();
  if (!name) fail_('Nama kategori wajib diisi.');
  if (name.length > CFG.MAX_CATEGORY) fail_('Nama kategori maksimal ' + CFG.MAX_CATEGORY + ' karakter.');
  if (rows.some(function (c) { return c.ID !== ownId && String(c.NAMA_KATEGORI).toUpperCase() === name; })) {
    fail_('Kategori sudah ada.');
  }
  return name;
}

/** Membuang tag HTML, karakter kontrol, dan tanda < >. */
function cleanText_(value) {
  return String(value == null ? '' : value)
    .slice(0, 2000)
    .replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, ' ')
    .replace(/[\u0000-\u001F\u007F​-‏‪-‮]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function publicReport_(r) {
  return {
    id: String(r.ID),
    name: String(r.NAMA_LAPORAN),
    category: String(r.KATEGORI),
    description: String(r.DESKRIPSI),
    url: String(r.URL_SPREADSHEET),
    createdAt: iso_(r.CREATED_AT)
  };
}

function sortReports_(rows) {
  return rows.slice().sort(function (a, b) { return (Number(a.SORT_ORDER) || 0) - (Number(b.SORT_ORDER) || 0); });
}

function publicSubmitOn_() {
  return !readTable_('SETTINGS').some(function (r) { return r.KEY === 'PUBLIC_SUBMIT' && r.VALUE === 'NONAKTIF'; });
}

/* ===================== PEMBATASAN SPAM ===================== */

function rateWindows_() {
  var now = Date.now();
  return [
    { key: 'm', slot: Math.floor(now / 60000), max: CFG.LIMIT_MINUTE },
    { key: 'h', slot: Math.floor(now / 3600000), max: CFG.LIMIT_HOUR },
    { key: 'd', slot: Math.floor(now / 86400000), max: CFG.LIMIT_DAY }
  ];
}

function rateState_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('RATE') || '{}');
}

/* Batas berlaku GLOBAL karena Apps Script tidak memberi alamat IP pengunjung. */
function checkRate_() {
  var state = rateState_();
  rateWindows_().forEach(function (w) {
    var s = state[w.key];
    if (s && s.slot === w.slot && s.n >= w.max) fail_('Terlalu banyak laporan baru saat ini. Coba lagi nanti.');
  });
}

function countRate_() {
  var state = rateState_();
  rateWindows_().forEach(function (w) {
    var s = state[w.key];
    state[w.key] = { slot: w.slot, n: s && s.slot === w.slot ? s.n + 1 : 1 };
  });
  PropertiesService.getScriptProperties().setProperty('RATE', JSON.stringify(state));
}

/* ===================== PIN DAN SESI ===================== */

function randomPin_() {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  var pin = '';
  for (var i = 0; i < 10; i++) pin += String((bytes[i] + 256) % 10);
  return pin;
}

function hashPin_(pin, salt) {
  var value = pin;
  for (var i = 0; i < CFG.HASH_ROUNDS; i++) {
    value = Utilities.base64Encode(Utilities.computeHmacSha256Signature(value, salt));
  }
  return value;
}

function storePin_(pin) {
  var props = PropertiesService.getScriptProperties();
  var salt = Utilities.getUuid();
  props.setProperties({
    PIN_SALT: salt,
    PIN_HASH: hashPin_(pin, salt),
    SESSION_GEN: Utilities.getUuid()
  });
}

function verifyPin_(pin) {
  var props = PropertiesService.getScriptProperties();
  var hash = props.getProperty('PIN_HASH');
  return !!hash && hashPin_(pin, props.getProperty('PIN_SALT')) === hash;
}

function checkPinLock_(props) {
  var f = JSON.parse(props.getProperty('PIN_FAIL') || '{}');
  if (f.until && Date.now() < f.until) {
    fail_('Terlalu banyak percobaan. Coba lagi dalam ' + Math.ceil((f.until - Date.now()) / 60000) + ' menit.');
  }
}

function registerPinFail_(props) {
  var f = JSON.parse(props.getProperty('PIN_FAIL') || '{}');
  var n = (f.n || 0) + 1;
  var next = n >= CFG.PIN_MAX_FAIL ? { n: 0, until: Date.now() + CFG.PIN_LOCK_MINUTES * 60000 } : { n: n };
  props.setProperty('PIN_FAIL', JSON.stringify(next));
  audit_('ADMIN_GAGAL', '', '', 'Percobaan PIN salah');
}

function sessionKey_(token) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token));
  return 'SES_' + Utilities.base64Encode(digest);
}

function newSession_() {
  var token = Utilities.getUuid() + Utilities.getUuid();
  var gen = PropertiesService.getScriptProperties().getProperty('SESSION_GEN');
  CacheService.getScriptCache().put(sessionKey_(token), gen, CFG.SESSION_SECONDS);
  return token;
}

function requireSession_(token) {
  var cache = CacheService.getScriptCache();
  var gen = token ? cache.get(sessionKey_(token)) : null;
  if (!gen || gen !== PropertiesService.getScriptProperties().getProperty('SESSION_GEN')) {
    var err = new Error('Sesi admin berakhir. Silakan login lagi.');
    err.expose = true;
    err.code = 'AUTH';
    throw err;
  }
  cache.put(sessionKey_(token), gen, CFG.SESSION_SECONDS);
}

/* ===================== DATABASE ===================== */

function db_() {
  var id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (!id) fail_('Aplikasi belum diinstal. Pemilik harus menjalankan fungsi setup().');
  return SpreadsheetApp.openById(id);
}

function sheet_(name) {
  var sh = db_().getSheetByName(name);
  if (!sh) fail_('Sheet ' + name + ' tidak ditemukan. Jalankan setup() lagi.');
  return sh;
}

function readTable_(name) {
  var sh = sheet_(name);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var headers = CFG.SHEETS[name];
  return sh.getRange(2, 1, last - 1, headers.length).getValues()
    .filter(function (row) { return row[0] !== ''; })
    .map(function (row) {
      var o = {};
      headers.forEach(function (h, i) { o[h] = row[i]; });
      return o;
    });
}

/** Awalan apostrof memaksa teks, sehingga input tidak pernah menjadi rumus. */
function toRow_(name, obj) {
  return CFG.SHEETS[name].map(function (h) {
    var v = obj[h];
    return typeof v === 'string' && v !== '' ? "'" + v : (v == null ? '' : v);
  });
}

function writeTable_(name, objects) {
  var sh = sheet_(name);
  var width = CFG.SHEETS[name].length;
  var oldRows = Math.max(sh.getLastRow() - 1, 0);
  if (objects.length) {
    sh.getRange(2, 1, objects.length, width).setValues(objects.map(function (o) { return toRow_(name, o); }));
  }
  if (oldRows > objects.length) {
    sh.getRange(2 + objects.length, 1, oldRows - objects.length, width).clearContent();
  }
}

function appendRow_(name, obj) {
  sheet_(name).appendRow(toRow_(name, obj));
}

function audit_(action, reportId, reportName, description) {
  appendRow_('AUDIT_LOG', {
    TIMESTAMP: new Date(),
    USER_ACTION: action,
    REPORT_ID: String(reportId || ''),
    REPORT_NAME: String(reportName || ''),
    DESCRIPTION: String(description || '')
  });
  var sh = sheet_('AUDIT_LOG');
  if (sh.getLastRow() > CFG.MAX_AUDIT + 500) sh.deleteRows(2, 500);
}

function findById_(rows, id) {
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].ID === id) return rows[i];
  }
  fail_('Data tidak ditemukan. Muat ulang halaman.');
}

/* ===================== CACHE ===================== */

function cacheVersion_() {
  return PropertiesService.getScriptProperties().getProperty('CACHE_VER') || '0';
}

function bumpCache_() {
  SpreadsheetApp.flush();
  PropertiesService.getScriptProperties().setProperty('CACHE_VER', Utilities.getUuid());
}

/* CacheService membatasi 100 KB per kunci, jadi data dipecah. */
function cachePut_(cache, key, data) {
  var text = JSON.stringify(data);
  var size = 30000;
  var parts = {};
  var n = Math.ceil(text.length / size);
  for (var i = 0; i < n; i++) parts[key + '_' + i] = text.substr(i * size, size);
  parts[key] = String(n);
  cache.putAll(parts, CFG.CACHE_SECONDS);
}

function cacheGet_(cache, key) {
  var n = Number(cache.get(key));
  if (!n) return null;
  var keys = [];
  for (var i = 0; i < n; i++) keys.push(key + '_' + i);
  var parts = cache.getAll(keys);
  var text = '';
  for (var j = 0; j < n; j++) {
    if (parts[keys[j]] == null) return null;
    text += parts[keys[j]];
  }
  return JSON.parse(text);
}

/* ===================== UTILITAS ===================== */

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) fail_('Server sedang sibuk. Coba lagi.');
  try {
    var result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function respond_(fn) {
  try {
    return { ok: true, data: fn() };
  } catch (err) {
    if (!err.expose) console.error(err && err.stack ? err.stack : err);
    return {
      ok: false,
      code: err.code || '',
      error: err.expose ? err.message : 'Terjadi kesalahan di server. Coba lagi.'
    };
  }
}

function fail_(message) {
  var err = new Error(message);
  err.expose = true;
  throw err;
}

function newId_(prefix) {
  return prefix + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
}

function iso_(value) {
  if (!value) return '';
  var d = new Date(value);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}
