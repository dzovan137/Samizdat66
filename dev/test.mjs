import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './fake-google.mjs';

function library(now = '2027-01-31T10:00:00Z') {
  const lib = load();
  lib.state.now = new Date(now);
  lib.gs.setup();
  lib.cabinet = lib.gs.settings_()['Шифра ормана'];
  lib.add = title => lib.gs.addBook({ title, category: 'Роман', provider: 'Јован' }).code;
  lib.visit = () => lib.post('visit', { cabinet: lib.cabinet }).data.visit;
  lib.take = (code, over = {}) => lib.post('checkout', { code, visit: lib.visit(), first: 'Ана', last: 'Анић', email: 'Ana@Example.com', period: '1m', ...over });
  lib.day = d => { lib.state.now = new Date(d + 'T08:00:00Z'); lib.state.mails.length = 0; lib.gs.dailyJob(); lib.state.mails.forEach(m => assert.ok(!m.body.includes('..'))); return lib.state.mails.map(m => m.subject); };
  return lib;
}

test('setup can run twice', () => {
  const l = library(); l.gs.setup();
  assert.equal(l.gs.settings_()['Шифра ормана'], l.cabinet);
  assert.deepEqual(l.state.triggers, ['dailyJob']);
  assert.equal(l.gs.rows_('Подешавања').length, 4);
});

test('adding a book gives a unique tag link', () => {
  const l = library(); const a = l.gs.addBook({ title: 'А', category: 'К', provider: 'П' }), b = l.gs.addBook({ title: 'А', category: 'К', provider: 'П' });
  assert.match(a.link, /^https:\/\/dzovan137\.github\.io\/Samizdat66\/t\/\?c=[A-Z][A-Z2-9]{7}$/);
  assert.notEqual(a.code, b.code);
  assert.equal(l.gs.rows_('Категорије').length, 1);
});

test('rows pasted by hand get links', () => {
  const l = library(); l.gs.append_('Књиге', { 'Наслов': 'Ручно' }); l.gs.fillMissingLinks();
  assert.equal(l.post('catalog').data[0].title, 'Ручно');
  assert.ok(l.gs.rows_('Књиге')[0]['Линк за таг']);
});

test('checkout and return need a cabinet visit, which expires', () => {
  const l = library(), c = l.add('Књига');
  assert.equal(l.take(c, { visit: undefined }).error, 'no_visit');
  assert.equal(l.take(c, { visit: '9999999999999.fake' }).error, 'no_visit');
  assert.equal(l.post('visit', { cabinet: 'X' }).error, 'bad_cabinet');
  const v = l.visit();
  assert.equal(l.post('book', { code: c, visit: v }).data.atCabinet, true);
  l.state.now = new Date(l.state.now.getTime() + 11 * 60000);
  assert.equal(l.take(c, { visit: v }).error, 'no_visit');
  assert.equal(l.post('return', { code: c, visit: v }).error, 'no_visit');
  assert.equal(l.post('book', { code: c, visit: v }).data.atCabinet, false);
});

test('full loan: checkout, blocked second checkout, return, checkout again', () => {
  const l = library(), c = l.add('Књига');
  const r = l.take(c);
  assert.equal(r.data.due, '2027-02-28'); // 31 January + 1 month
  assert.equal(r.data.emailSent, true);
  assert.equal(l.take(c).error, 'already_loaned');
  assert.equal(l.post('return', { code: c, visit: l.visit() }).ok, true);
  assert.equal(l.post('return', { code: c, visit: l.visit() }).error, 'not_loaned');
  assert.equal(l.take(c, { period: '3m' }).data.due, '2027-04-30');
  assert.equal(l.state.mails.length, 3);
});

test('loan lengths', () => {
  const l = library('2026-12-26T23:30:00Z'); // already the 27th in Belgrade
  const due = p => { const c = l.add(p); return l.take(c, { period: p, email: p + '@a.rs' }).data?.due; };
  assert.deepEqual(['2w', '1m', '2m', '3m'].map(due), ['2027-01-10', '2027-01-27', '2027-02-27', '2027-03-27']);
  assert.equal(l.take(l.add('x'), { period: '9m' }).error, 'bad_period');
});

test('three books per email, whatever its capitals', () => {
  const l = library(); const cs = ['1', '2', '3', '4'].map(l.add);
  cs.slice(0, 3).forEach(c => assert.equal(l.take(c).ok, true));
  assert.equal(l.take(cs[3], { email: 'ANA@example.com' }).error, 'limit');
  l.post('return', { code: cs[0], visit: l.visit() });
  assert.equal(l.take(cs[3]).ok, true);
});

test('bad input is refused', () => {
  const l = library(), c = l.add('Књига');
  for (const email of ['', 'a', 'a@b', 'a@b.rs,c@d.rs', 'a b@c.rs']) assert.equal(l.take(c, { email }).error, 'bad_email', email);
  for (const first of ['', '=HYPERLINK("x")', 'http://x.rs', '<b>']) assert.equal(l.take(c, { first }).error, 'bad_name', first);
  assert.equal(l.post('constructor').error, 'bad_request');
  assert.equal(l.gs.safe_('=1+1'), "'=1+1");
});

test('public answers never contain borrowers or tag codes', () => {
  const l = library(), c = l.add('Књига'); l.take(c);
  const text = JSON.stringify([l.post('catalog'), l.post('book', { code: c })]);
  for (const secret of ['Ана', 'Анић', 'example.com', c]) assert.ok(!text.includes(secret), secret);
});

test('withdrawn books are hidden and not lent', () => {
  const l = library(), c = l.add('Књига');
  l.gs.set_('Књиге', 2, 'Активна', 'не');
  assert.equal(l.post('catalog').data.length, 0);
  assert.equal(l.take(c).error, 'inactive');
});

test('reminders: 7 days, due day, weekly when late, none after return', () => {
  const l = library(), c = l.add('К'); l.take(c); // due 28 February
  assert.deepEqual(l.day('2027-02-20'), []);
  assert.deepEqual(l.day('2027-02-21'), ['Рок за књигу „К“ истиче за 7 дана']);
  assert.deepEqual(l.day('2027-02-22'), []);
  assert.deepEqual(l.day('2027-02-28'), ['Данас је рок за књигу „К“']);
  assert.deepEqual(l.day('2027-03-01'), []);
  assert.deepEqual(l.day('2027-03-07'), ['Књига „К“ касни 7 дана']);
  assert.deepEqual(l.day('2027-03-08'), []);
  assert.deepEqual(l.day('2027-03-14'), ['Књига „К“ касни 14 дана']);
  l.post('return', { code: c, visit: l.visit() });
  assert.deepEqual(l.day('2027-03-21'), []);
});

test('a failed reminder is tried again; a failed confirmation keeps the loan', () => {
  const l = library(), c = l.add('К'); l.state.failMail = true;
  assert.equal(l.take(c).data.emailSent, false);
  assert.deepEqual(l.day('2027-02-21'), []);
  l.state.failMail = false;
  assert.deepEqual(l.day('2027-02-22'), ['Рок за књигу „К“ истиче за 6 дана']);
});

test('confirmation has calendar link, valid .ics and a working report link', () => {
  const l = library(), c = l.add('Веома дугачак наслов, са зарезом; и још понечим & <b>'); l.take(c);
  const m = l.state.mails[0], ics = m.attachments[0].data;
  assert.ok(m.body.includes('28. фебруара 2027.') && !m.body.includes('..'));
  assert.ok(m.body.includes('dates=20270228/20270301'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20270228') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.split('\r\n').every(x => Buffer.byteLength(x) <= 75));
  assert.ok(ics.replace(/\r\n /g, '').includes('наслов\\, са зарезом\\;'));
  assert.ok(!m.htmlBody.includes('<b>'));
  const loan = m.body.match(/\/n\/\?l=(\S+)/)[1];
  l.state.mails.length = 0;
  assert.equal(l.post('report', { loan }).ok, true); l.post('report', { loan });
  assert.deepEqual(l.state.mails.map(x => x.to), ['admin@example.com']);
  assert.equal(l.post('report', {}).error, 'not_found');
});

test('names are forgotten 12 months after return; statistics still work', () => {
  const l = library(), c = l.add('К'); l.take(c); l.post('return', { code: c, visit: l.visit() });
  l.day('2028-01-30'); assert.equal(l.gs.rows_('Корисници').length, 1);
  l.day('2028-01-31'); assert.equal(l.gs.rows_('Корисници').length, 0);
  assert.equal(l.gs.rows_('Позајмице')[0]['Имејл'], '');
  assert.ok(l.state.sheets.get('Статистика').grid().some(r => r[0] === 'К' && r[1] === 1));
});

test('the menu windows contain valid scripts', () => {
  const l = library(); l.gs.showAddBook(); l.gs.showCabinetLink();
  new Function(l.state.dialogs[0].match(/<script>([\s\S]*)<\/script>/)[1]);
  assert.ok(l.state.dialogs[1].includes('/p/?c=' + l.cabinet));
});
