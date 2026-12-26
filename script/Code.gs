/**
 * Самиздат66 - self-service NFC library.
 * Lives inside the library's Google Sheet (Extensions > Apps Script).
 * The website in /docs calls doPost(); you use the "Самиздат66" menu.
 *
 * @OnlyCurrentDoc
 */

var TZ = 'Europe/Belgrade';
var VISIT_MINUTES = 10;
var KEEP_NAMES_MONTHS = 12;
var LOANS = { '2w': { days: 14 }, '1m': { months: 1 }, '2m': { months: 2 }, '3m': { months: 3 } };

var MAIL_FONT = "font:15px/1.55 'IBM Plex Mono',Menlo,Consolas,'Courier New',monospace";
var STAMP_HTML = '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border:3px solid #000;border-collapse:collapse;font:bold 18px/1 \'Rubik Mono One\',\'Arial Black\',Arial,sans-serif"><tr>' +
  '<td style="padding:9px 10px;background:#fff;color:#000">САМИЗДАТ</td><td style="padding:6px 10px;background:#000;color:#fff;font-size:23px">66</td></tr></table>';

var BOOKS = 'Књиге';
var LOANS_TAB = 'Позајмице';
var BORROWERS = 'Корисници';
var PROVIDERS = 'Обезбедили';
var CATEGORIES = 'Категорије';
var SETTINGS = 'Подешавања';
var STATS = 'Статистика';

var HEADERS = {};
HEADERS[BOOKS] = ['Шифра', 'Наслов', 'Аутор', 'Категорија', 'Обезбедио', 'ISBN', 'Година', 'Опис', 'Корице', 'Активна', 'Линк за таг', 'Додата'];
HEADERS[LOANS_TAB] = ['ИД', 'Шифра', 'Наслов', 'Име', 'Презиме', 'Имејл', 'Позајмљено', 'Рок', 'Враћено', 'Подсетник 7 дана', 'Подсетник на дан', 'Последња опомена', 'Пријављено'];
HEADERS[BORROWERS] = ['Имејл', 'Име', 'Презиме', 'Прва позајмица', 'Последња позајмица'];
HEADERS[PROVIDERS] = ['Име', 'Контакт', 'Напомена'];
HEADERS[CATEGORIES] = ['Категорија'];
HEADERS[SETTINGS] = ['Подешавање', 'Вредност'];

var S_SITE = 'Адреса сајта';
var S_CABINET = 'Шифра ормана';
var S_LIMIT = 'Највише књига по особи';
var S_ADMIN = 'Имејл за обавештења';

// ---------------------------------------------------------------- menu

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Самиздат66')
    .addItem('Додај књигу', 'showAddBook')
    .addItem('Направи линкове за унете редове', 'fillMissingLinks')
    .addItem('Линк за орман', 'showCabinetLink')
    .addItem('Освежи статистику', 'refreshStats')
    .addSeparator()
    .addItem('Почетно подешавање', 'setup')
    .addToUi();
}

/** Safe to run again: it only adds what is missing. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);
  Object.keys(HEADERS).forEach(function (name) {
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS[name]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, HEADERS[name].length).setFontWeight('bold');
    }
  });

  var current = settings_();
  var defaults = {};
  defaults[S_SITE] = 'https://dzovan137.github.io/Samizdat66';
  defaults[S_CABINET] = newCode_();
  defaults[S_LIMIT] = 3;
  defaults[S_ADMIN] = Session.getEffectiveUser().getEmail();
  Object.keys(defaults).forEach(function (key) {
    if (!(key in current)) append_(SETTINGS, { 'Подешавање': key, 'Вредност': defaults[key] });
  });

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyJob') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('dailyJob').timeBased().everyDays(1).atHour(9).inTimezone(TZ).create();
  ss.toast('Све је спремно.', 'Самиздат66');
}

function showCabinetLink() {
  showDialog_('Линк за орман', '<p>Упиши овај линк у цвет (NFC таг) на картици:</p>' + linkBox_(cabinetLink_()), 260);
}

function showAddBook() {
  var options = function (values) {
    return values.map(function (v) { return '<option value="' + esc_(v) + '">'; }).join('');
  };
  var cats = rows_(CATEGORIES).map(function (r) { return r['Категорија']; });
  var provs = rows_(PROVIDERS).map(function (r) { return r['Име']; });
  showDialog_('Додај књигу',
    '<form id="f">' +
    '<label>ISBN (није обавезно)<span class="row"><input name="isbn"><button type="button" id="find">Пронађи</button></span></label>' +
    '<label>Наслов *<input name="title" required></label>' +
    '<label>Аутор<input name="author"></label>' +
    '<label>Категорија *<input name="category" list="cats" required></label><datalist id="cats">' + options(cats) + '</datalist>' +
    '<label>Књигу обезбедио/ла *<input name="provider" list="provs" required></label><datalist id="provs">' + options(provs) + '</datalist>' +
    '<label>Година<input name="year"></label>' +
    '<label>Опис<textarea name="description" rows="3"></textarea></label>' +
    '<input type="hidden" name="cover">' +
    '<button id="save">Сачувај и направи линк</button></form><p id="msg"></p><div id="out" hidden>' +
    '<p>Упиши овај линк у цвет (NFC таг) на књизи:</p><input id="link" readonly onclick="this.select()">' +
    '<p><button type="button" id="next">Додај следећу</button></p></div>' +
    '<script>var f=document.getElementById("f"),msg=document.getElementById("msg"),out=document.getElementById("out"),save=document.getElementById("save");' +
    'function fail(e){save.disabled=false;msg.textContent=e.message||"Грешка.";}' +
    'document.getElementById("find").onclick=function(){msg.textContent="Тражим…";google.script.run.withFailureHandler(fail).withSuccessHandler(function(b){' +
    'if(!b){msg.textContent="Књига није пронађена. Упиши податке ручно.";return;}msg.textContent="";' +
    '["title","author","year","cover"].forEach(function(k){if(b[k])f.elements[k].value=b[k];});}).lookupIsbn(f.elements.isbn.value);};' +
    'f.onsubmit=function(e){e.preventDefault();save.disabled=true;msg.textContent="Чувам…";var d={};new FormData(f).forEach(function(v,k){d[k]=v;});' +
    'google.script.run.withFailureHandler(fail).withSuccessHandler(function(r){msg.textContent="";f.hidden=true;out.hidden=false;document.getElementById("link").value=r.link;}).addBook(d);};' +
    'document.getElementById("next").onclick=function(){f.reset();f.elements.cover.value="";save.disabled=false;f.hidden=false;out.hidden=true;};</script>', 680);
}

function linkBox_(link) {
  return '<input readonly onclick="this.select()" value="' + esc_(link) + '">';
}

function showDialog_(title, body, height) {
  var css = '<style>body{margin:4px;color:#000;font:14px/1.45 "IBM Plex Mono",Menlo,Consolas,monospace}label{font-weight:bold;display:block;margin:0 0 10px}input,textarea{box-sizing:border-box;width:100%;padding:8px;margin-top:3px;border:1.5px solid #000;border-radius:0;font:inherit;font-weight:normal}' +
    '.row{display:flex;gap:6px}button{padding:10px 14px;border:2px solid #000;background:#000;color:#fff;font:inherit;font-weight:bold;cursor:pointer}button:disabled{background:#fff;color:#000}[hidden]{display:none}</style>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(css + STAMP_HTML + body).setWidth(460).setHeight(height), title);
}

/** Called by the "Додај књигу" window. */
function lookupIsbn(isbn) {
  isbn = String(isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (isbn.length !== 10 && isbn.length !== 13) throw new Error('ISBN треба да има 10 или 13 цифара.');
  var res = UrlFetchApp.fetch('https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=ISBN:' + isbn, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Open Library тренутно не одговара. Упиши податке ручно.');
  var b = JSON.parse(res.getContentText())['ISBN:' + isbn];
  if (!b) return null;
  return {
    title: b.title || '',
    author: (b.authors || []).map(function (a) { return a.name; }).join(', '),
    year: (String(b.publish_date || '').match(/\d{4}/) || [''])[0],
    cover: (b.cover && b.cover.medium) || ''
  };
}

/** Called by the "Додај књигу" window. */
function addBook(d) {
  var title = clean_(d.title, 300), category = clean_(d.category, 100), provider = clean_(d.provider, 150);
  if (!title || !category || !provider) throw new Error('Наслов, категорија и ко је обезбедио књигу су обавезни.');
  return withLock_(function () {
    if (!rows_(CATEGORIES).some(function (r) { return r['Категорија'] === category; })) append_(CATEGORIES, { 'Категорија': category });
    if (!rows_(PROVIDERS).some(function (r) { return r['Име'] === provider; })) append_(PROVIDERS, { 'Име': provider });
    var code = newCode_();
    append_(BOOKS, {
      'Шифра': code, 'Наслов': title, 'Аутор': clean_(d.author, 300), 'Категорија': category, 'Обезбедио': provider,
      'ISBN': clean_(d.isbn, 20), 'Година': clean_(d.year, 10), 'Опис': clean_(d.description, 2000),
      'Корице': clean_(d.cover, 500), 'Активна': 'да', 'Линк за таг': bookLink_(code), 'Додата': new Date()
    });
    return { code: code, link: bookLink_(code) };
  });
}

/** For books typed or pasted straight into the tab: gives each row without a code its code and link. */
function fillMissingLinks() {
  var n = withLock_(function () {
    var count = 0;
    rows_(BOOKS).forEach(function (b) {
      if (b['Шифра'] || !b['Наслов']) return;
      var code = newCode_();
      set_(BOOKS, b._row, 'Шифра', code);
      set_(BOOKS, b._row, 'Линк за таг', bookLink_(code));
      if (!b['Активна']) set_(BOOKS, b._row, 'Активна', 'да');
      if (!b['Додата']) set_(BOOKS, b._row, 'Додата', new Date());
      count++;
    });
    return count;
  });
  SpreadsheetApp.getActiveSpreadsheet().toast('Нових линкова: ' + n, 'Самиздат66');
}

// ---------------------------------------------------------------- web API

function doGet() {
  return json_({ ok: true, name: 'Самиздат66' });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var actions = { catalog: catalog_, visit: visit_, book: book_, checkout: checkout_, 'return': return_, report: report_ };
    if (!Object.prototype.hasOwnProperty.call(actions, req.action)) throw fail_('bad_request');
    return json_({ ok: true, data: actions[req.action](req) });
  } catch (err) {
    if (!err.code) console.error(err && err.stack || err);
    return json_({ ok: false, error: err.code || 'server' });
  }
}

function catalog_() {
  var open = openLoansByCode_();
  return rows_(BOOKS).filter(function (b) { return b['Шифра'] && isActive_(b); }).map(function (b) {
    return publicBook_(b, open[b['Шифра']]);
  });
}

function visit_(req) {
  if (!req.cabinet || String(req.cabinet) !== String(settings_()[S_CABINET])) throw fail_('bad_cabinet');
  var exp = Date.now() + VISIT_MINUTES * 60000;
  return { visit: exp + '.' + sign_(exp), minutes: VISIT_MINUTES };
}

function book_(req) {
  var b = findBook_(req.code);
  var info = publicBook_(b, openLoansByCode_()[b['Шифра']]);
  info.atCabinet = visitOk_(req.visit);
  info.active = isActive_(b);
  return info;
}

function checkout_(req) {
  if (!visitOk_(req.visit)) throw fail_('no_visit');
  var first = clean_(req.first, 60), last = clean_(req.last, 60), email = clean_(req.email, 254).toLowerCase();
  var name = /^\p{L}[\p{L}\p{M} .'’\-]*$/u;
  if (!name.test(first) || !name.test(last)) throw fail_('bad_name');
  if (!/^[^\s@,;:<>"'()\[\]\\]+@[^\s@,;:<>"'()\[\]\\]+\.[^\s@,;:<>"'()\[\]\\.]{2,}$/.test(email)) throw fail_('bad_email');
  if (!Object.prototype.hasOwnProperty.call(LOANS, req.period)) throw fail_('bad_period');

  var limit = Number(settings_()[S_LIMIT]) || 3;
  var held;
  var loan = withLock_(function () {
    var b = findBook_(req.code);
    if (!isActive_(b)) throw fail_('inactive');
    var open = rows_(LOANS_TAB).filter(function (l) { return !l['Враћено']; });
    if (open.some(function (l) { return l['Шифра'] === b['Шифра']; })) throw fail_('already_loaned');
    held = open.filter(function (l) { return l['Имејл'] === email; }).length;
    if (held >= limit) throw fail_('limit');
    var now = new Date();
    var row = {
      'ИД': 'Z' + Utilities.getUuid(), 'Шифра': b['Шифра'], 'Наслов': b['Наслов'], 'Име': first, 'Презиме': last,
      'Имејл': email, 'Позајмљено': now, 'Рок': noon_(dueDay_(day_(now), LOANS[req.period]))
    };
    append_(LOANS_TAB, row);
    var known = rows_(BORROWERS).filter(function (r) { return r['Имејл'] === email; })[0];
    if (known) {
      set_(BORROWERS, known._row, 'Име', first);
      set_(BORROWERS, known._row, 'Презиме', last);
      set_(BORROWERS, known._row, 'Последња позајмица', now);
    } else {
      append_(BORROWERS, { 'Имејл': email, 'Име': first, 'Презиме': last, 'Прва позајмица': now, 'Последња позајмица': now });
    }
    return row;
  });

  return {
    title: String(loan['Наслов']), due: day_(loan['Рок']), calendar: calendarLink_(loan),
    emailSent: trySend_(function () { sendCheckout_(loan); }), held: held + 1, limit: limit
  };
}

function return_(req) {
  if (!visitOk_(req.visit)) throw fail_('no_visit');
  var loan = withLock_(function () {
    var b = findBook_(req.code);
    var l = openLoansByCode_()[b['Шифра']];
    if (!l) throw fail_('not_loaned');
    set_(LOANS_TAB, l._row, 'Враћено', new Date());
    return l;
  });
  trySend_(function () { sendReceipt_(loan); });
  return { title: String(loan['Наслов']) };
}

/** "This wasn't me" button. It alerts the library and changes nothing about the loan itself. */
function report_(req) {
  var fresh = false;
  var loan = withLock_(function () {
    var l = rows_(LOANS_TAB).filter(function (r) { return req.loan && r['ИД'] === String(req.loan); })[0];
    if (!l) throw fail_('not_found');
    if (!l['Пријављено']) { set_(LOANS_TAB, l._row, 'Пријављено', new Date()); fresh = true; }
    return l;
  });
  if (fresh) trySend_(function () {
    mail_(settings_()[S_ADMIN], 'Пријава: „Нисам ја узео/ла књигу“', [
      'Власник адресе ' + loan['Имејл'] + ' каже да није узео/ла књигу „' + loan['Наслов'] + '“.',
      'На обрасцу је уписано: ' + loan['Име'] + ' ' + loan['Презиме'] + '.'
    ]);
  });
  return {};
}

function publicBook_(b, loan) {
  var due = loan ? day_(loan['Рок']) : null;
  return {
    title: String(b['Наслов']), author: String(b['Аутор']), category: String(b['Категорија']), provider: String(b['Обезбедио']),
    year: String(b['Година']), description: String(b['Опис']), cover: /^https:\/\//.test(b['Корице']) ? b['Корице'] : '',
    available: !loan, due: due, daysLeft: due ? daysBetween_(day_(new Date()), due) : null
  };
}

function visitOk_(token) {
  var parts = String(token || '').split('.');
  return parts.length === 2 && Number(parts[0]) > Date.now() && parts[1] === sign_(parts[0]);
}

function sign_(text) {
  var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret) throw new Error('Run setup first.');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(String(text), secret)).replace(/=+$/, '');
}

// ---------------------------------------------------------------- daily job

function dailyJob() {
  var today = day_(new Date());
  rows_(LOANS_TAB).forEach(function (l) {
    if (l['Враћено'] || !l['Рок']) return;
    var left = daysBetween_(today, day_(l['Рок']));
    var column, send;
    if (left > 0 && left <= 7 && !l['Подсетник 7 дана']) {
      column = 'Подсетник 7 дана'; send = function () { sendSoon_(l, left); };
    } else if (left === 0 && !l['Подсетник на дан']) {
      column = 'Подсетник на дан'; send = function () { sendDueToday_(l); };
    } else if (left < 0) {
      var last = l['Последња опомена'] || l['Подсетник на дан'];
      if (last && daysBetween_(day_(last), today) < 7) return;
      column = 'Последња опомена'; send = function () { sendOverdue_(l, -left); };
    } else {
      return;
    }
    // Recorded only when sent, so a failed one is tried again tomorrow.
    if (trySend_(send)) set_(LOANS_TAB, l._row, column, new Date());
  });
  forgetOldNames_(today);
  refreshStats();
}

/** Removes names and emails from loans returned more than KEEP_NAMES_MONTHS ago. */
function forgetOldNames_(today) {
  withLock_(function () {
    rows_(LOANS_TAB).forEach(function (l) {
      if (!l['Враћено'] || !l['Имејл']) return;
      if (addMonths_(day_(l['Враћено']), KEEP_NAMES_MONTHS) > today) return;
      ['Име', 'Презиме', 'Имејл'].forEach(function (h) { set_(LOANS_TAB, l._row, h, ''); });
    });
    var inUse = {};
    rows_(LOANS_TAB).forEach(function (l) { inUse[l['Имејл']] = true; });
    var sheet = sheet_(BORROWERS);
    rows_(BORROWERS).reverse().forEach(function (r) { if (r['Имејл'] && !inUse[r['Имејл']]) sheet.deleteRow(r._row); });
  });
}

function refreshStats() {
  var today = day_(new Date());
  var people = {}, books = {}, current = [];
  rows_(LOANS_TAB).forEach(function (l) {
    var due = day_(l['Рок']);
    var late = (l['Враћено'] ? day_(l['Враћено']) : today) > due;
    var b = books[l['Шифра']] = books[l['Шифра']] || { title: l['Наслов'], n: 0 };
    b.n++;
    if (l['Имејл']) {
      var p = people[l['Имејл']] = people[l['Имејл']] || { n: 0, now: 0, late: 0 };
      p.name = l['Име'] + ' ' + l['Презиме'];
      p.n++;
      if (!l['Враћено']) p.now++;
      if (late) p.late++;
    }
    if (!l['Враћено']) current.push([l['Наслов'], l['Име'] + ' ' + l['Презиме'], l['Имејл'], longDate_(due), late ? 'КАСНИ ' + dana_(daysBetween_(due, today)) : '', due]);
  });
  current.sort(function (a, b) { return a[5] < b[5] ? -1 : a[5] > b[5] ? 1 : 0; });
  var out = [['Освежено: ' + longDate_(today)], [], ['ТРЕНУТНО ПОЗАЈМЉЕНО'], ['Књига', 'Особа', 'Имејл', 'Рок', 'Стање']]
    .concat(current.map(function (r) { return r.slice(0, 5); }))
    .concat([[], ['ПО ОСОБИ'], ['Особа', 'Имејл', 'Укупно позајмица', 'Тренутно', 'Са кашњењем']])
    .concat(Object.keys(people).sort(function (a, b) { return people[b].n - people[a].n; }).map(function (k) { var p = people[k]; return [p.name, k, p.n, p.now, p.late]; }))
    .concat([[], ['НАЈЧИТАНИЈЕ КЊИГЕ'], ['Књига', 'Укупно позајмица']])
    .concat(Object.keys(books).map(function (k) { return books[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 20).map(function (b) { return [b.title, b.n]; }));
  out = out.map(function (r) { r = r.map(safe_); while (r.length < 5) r.push(''); return r; });
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(STATS) || ss.insertSheet(STATS);
  sheet.clear();
  sheet.getRange(1, 1, out.length, 5).setValues(out);
}

// ---------------------------------------------------------------- emails

function sendCheckout_(l) {
  mail_(l['Имејл'], 'Књига „' + l['Наслов'] + '“ је код тебе до ' + longDate_(day_(l['Рок'])), [
    'Здраво, ' + l['Име'] + '!',
    'Књига „' + l['Наслов'] + '“ је код тебе. Рок за враћање је ' + longDate_(day_(l['Рок'])),
    { text: 'Додај рок у Google календар', url: calendarLink_(l) },
    'За друге календаре отвори приложену датотеку.',
    'Враћаш књигу: остави је на полицу, прислони телефон на цвет на картици, па на цвет на књизи. Подсетићемо те 7 дана пре рока.',
    { text: 'Ниси ти узео/ла ову књигу? Јави нам', url: site_() + '/n/?l=' + encodeURIComponent(l['ИД']) }
  ], [Utilities.newBlob(ics_(l), 'text/calendar', 'samizdat66.ics')]);
}

function sendSoon_(l, left) {
  mail_(l['Имејл'], 'Још ' + dana_(left) + ' за књигу „' + l['Наслов'] + '“', [
    'Здраво, ' + l['Име'] + '!',
    'Врати књигу „' + l['Наслов'] + '“ до ' + longDate_(day_(l['Рок'])),
    'Треба ти још времена? Врати је код полице, па је поново узми.'
  ]);
}

function sendDueToday_(l) {
  mail_(l['Имејл'], 'Данас је рок за књигу „' + l['Наслов'] + '“', [
    'Здраво, ' + l['Име'] + '!',
    'Данас истиче рок за књигу „' + l['Наслов'] + '“. Врати је на полицу.'
  ]);
}

function sendOverdue_(l, late) {
  mail_(l['Имејл'], 'Књига „' + l['Наслов'] + '“ касни ' + dana_(late), [
    'Здраво, ' + l['Име'] + '!',
    'Рок за књигу „' + l['Наслов'] + '“ био је ' + longDate_(day_(l['Рок'])) + ' Врати је што пре, можда је неко чека.'
  ]);
}

function sendReceipt_(l) {
  if (!l['Имејл']) return;
  mail_(l['Имејл'], 'Књига „' + l['Наслов'] + '“ је враћена', [
    'Здраво, ' + l['Име'] + '!',
    'Књига „' + l['Наслов'] + '“ је поново на полици. Хвала ти!',
    'Ако је ниси вратио/ла, одговори на ову поруку.'
  ]);
}

/** parts: plain strings, or {text, url} for links. The look follows the printed card; styles are inline because mail apps need that. */
function mail_(to, subject, parts, attachments) {
  var text = parts.map(function (p) { return p.url ? p.text + ':\n' + p.url : p; }).join('\n\n') + '\n\nСамиздат 66';
  var html = '<div lang="sr-Cyrl" style="background:#fff;color:#000;padding:16px;' + MAIL_FONT + '">' +
    '<div style="max-width:560px;margin:0 auto;border:2px solid #000;padding:4px"><div style="border:1px solid #000;padding:24px 20px">' + STAMP_HTML +
    parts.map(function (p) {
      return '<p style="margin:0 0 16px">' + (p.url ? '<a style="color:#000;font-weight:bold" href="' + esc_(p.url) + '">' + esc_(p.text) + '</a>' : esc_(p)) + '</p>';
    }).join('') + '</div></div></div>';
  MailApp.sendEmail({ to: String(to), subject: subject, body: text, htmlBody: html, name: 'Самиздат 66', attachments: attachments || [] });
}

function trySend_(send) {
  try { send(); return true; } catch (err) { console.error(err && err.stack || err); return false; }
}

function calendarLink_(l) {
  var due = day_(l['Рок']);
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    '&text=' + encodeURIComponent('Врати књигу „' + l['Наслов'] + '“') +
    '&dates=' + due.replace(/-/g, '') + '/' + addDays_(due, 1).replace(/-/g, '') +
    '&details=' + encodeURIComponent('Самиздат 66: остави књигу на полицу, прислони телефон на цвет на картици, па на цвет на књизи.');
}

function ics_(l) {
  var due = day_(l['Рок']);
  var t = function (s) { return String(s).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, ' '); };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Samizdat66//SR', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + l['ИД'] + '@samizdat66',
    'DTSTAMP:' + Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'"),
    'DTSTART;VALUE=DATE:' + due.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + addDays_(due, 1).replace(/-/g, ''),
    'SUMMARY:' + t('Врати књигу „' + l['Наслов'] + '“'), 'DESCRIPTION:' + t('Самиздат 66: остави књигу на полицу, прислони телефон на цвет на картици, па на цвет на књизи.'),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-P7D', 'DESCRIPTION:' + t('Врати књигу'), 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''].map(foldIcs_).join('\r\n');
}

/** Calendar files allow at most 75 bytes per line; a Cyrillic letter takes two, so 24 characters is always safe. */
function foldIcs_(line) {
  if (/^[\x00-\x7f]{0,75}$/.test(line)) return line;
  return Array.from(line).reduce(function (parts, ch, i) {
    if (i % 24 === 0) parts.push('');
    parts[parts.length - 1] += ch;
    return parts;
  }, []).join('\r\n ');
}

// ---------------------------------------------------------------- dates (days are 'yyyy-MM-dd' strings)

function day_(date) { return Utilities.formatDate(new Date(date), TZ, 'yyyy-MM-dd'); }
function noon_(day) { return Utilities.parseDate(day + ' 12:00', TZ, 'yyyy-MM-dd HH:mm'); }
function utc_(day) { var p = day.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); }
function addDays_(day, n) { return new Date(utc_(day) + n * 86400000).toISOString().slice(0, 10); }
function daysBetween_(from, to) { return Math.round((utc_(to) - utc_(from)) / 86400000); }

function addMonths_(day, n) {
  var p = day.split('-').map(Number);
  var lastDay = new Date(Date.UTC(p[0], p[1] - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(p[0], p[1] - 1 + n, Math.min(p[2], lastDay))).toISOString().slice(0, 10);
}

function dueDay_(from, period) { return period.days ? addDays_(from, period.days) : addMonths_(from, period.months); }

function longDate_(day) {
  var months = ['јануара', 'фебруара', 'марта', 'априла', 'маја', 'јуна', 'јула', 'августа', 'септембра', 'октобра', 'новембра', 'децембра'];
  var p = day.split('-').map(Number);
  return p[2] + '. ' + months[p[1] - 1] + ' ' + p[0] + '.';
}

function dana_(n) { return n + (n % 10 === 1 && n % 100 !== 11 ? ' дан' : ' дана'); }

// ---------------------------------------------------------------- sheet helpers

function sheet_(name) {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!s) throw new Error('Недостаје картица „' + name + '“. Покрени Почетно подешавање.');
  return s;
}

function rows_(name) {
  var values = sheet_(name).getDataRange().getValues();
  var head = values.shift();
  return values.map(function (v, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, c) { o[h] = v[c]; });
    return o;
  });
}

function append_(name, obj) {
  var sheet = sheet_(name);
  var head = sheet.getDataRange().getValues()[0];
  sheet.appendRow(head.map(function (h) { return h in obj ? safe_(obj[h]) : ''; }));
}

function set_(name, row, header, value) {
  var sheet = sheet_(name);
  var col = sheet.getDataRange().getValues()[0].indexOf(header) + 1;
  if (!col) throw new Error('Недостаје колона „' + header + '“.');
  sheet.getRange(row, col).setValue(safe_(value));
}

/** Text typed by strangers must never run as a spreadsheet formula. */
function safe_(v) { return typeof v === 'string' && /^[=+\-@']/.test(v) ? "'" + v : v; }

function settings_() {
  var o = {};
  rows_(SETTINGS).forEach(function (r) { if (r['Подешавање']) o[r['Подешавање']] = r['Вредност']; });
  return o;
}

function findBook_(code) {
  code = String(code || '').toUpperCase();
  var b = code && rows_(BOOKS).filter(function (r) { return r['Шифра'] === code; })[0];
  if (!b) throw fail_('not_found');
  return b;
}

function openLoansByCode_() {
  var o = {};
  rows_(LOANS_TAB).forEach(function (l) { if (l['Шифра'] && !l['Враћено']) o[l['Шифра']] = l; });
  return o;
}

function isActive_(b) { return String(b['Активна']).trim().toLowerCase() !== 'не'; }
function site_() { return String(settings_()[S_SITE]).replace(/\/+$/, ''); }
function bookLink_(code) { return site_() + '/t/?c=' + code; }
function cabinetLink_() { return site_() + '/p/?c=' + settings_()[S_CABINET]; }

/** 8 characters, no vowels or look-alikes, starting with a letter so the Sheet keeps it as text. */
function newCode_() {
  var letters = 'BCDFGHJKLMNPQRSTVWXZ', all = letters + '23456789';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  return bytes.slice(0, 8).map(function (b, i) { var set = i ? all : letters; return set.charAt((b & 255) % set.length); }).join('');
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw fail_('busy');
  try {
    var result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function clean_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function fail_(code) { var e = new Error(code); e.code = code; return e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
