(function () {
  'use strict';
  var main = document.getElementById('main');
  var page = document.body.dataset.page, root = document.body.dataset.root;
  var param = function (k) { return new URLSearchParams(location.search).get(k) || ''; };

  var ERRORS = {
    no_visit: 'Прошло је превише времена. Поново прислони телефон на цвет на картици и ова књига ће се сама отворити.',
    bad_cabinet: 'Ова картица више не важи.',
    not_found: 'Не можемо да пронађемо ову књигу или позајмицу.',
    already_loaned: 'Неко је у међувремену узео ову књигу.',
    not_loaned: 'Ова књига је већ враћена.',
    limit: 'Већ имаш највећи дозвољени број књига. Врати једну да би узео/ла нову.',
    inactive: 'Ова књига тренутно не може да се узме.',
    bad_name: 'Провери име и презиме.',
    bad_email: 'Провери мејл адресу.',
    bad_period: 'Изабери рок.',
    busy: 'Библиотека је тренутно заузета. Покушај поново.',
    network: 'Нема везе са библиотеком. Провери интернет и покушај поново.',
    setup: 'Библиотека још није повезана.'
  };
  var message = function (e) { return ERRORS[e.code] || 'Дошло је до грешке. Покушај поново.'; };

  // Storage can be blocked (private browsing), so failures are ignored.
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem('s66.' + k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('s66.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem('s66.' + k); } catch (e) { /* ignored */ } }
  };

  function problem(code) { var e = new Error(code); e.code = code; return e; }

  // Sent as plain text on purpose: Apps Script cannot answer the browser's extra check for JSON requests.
  async function api(action, data) {
    if (!window.SAMIZDAT_API) throw problem('setup');
    var reply;
    try {
      var res = await fetch(window.SAMIZDAT_API, { method: 'POST', body: JSON.stringify(Object.assign({ action: action }, data)) });
      reply = await res.json();
    } catch (e) { throw problem('network'); }
    if (!reply.ok) throw problem(reply.error);
    return reply.data;
  }

  // el('p', {class: 'x'}, 'text', child…); text is never treated as HTML.
  function el(tag, attrs) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (typeof attrs[k] === 'function') n.addEventListener(k, attrs[k]);
      else if (attrs[k] === true) n.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
    });
    n.append.apply(n, Array.prototype.slice.call(arguments, 2).filter(function (c) { return c != null && c !== '' && c !== false; }));
    return n;
  }
  function show() { main.replaceChildren.apply(main, Array.prototype.filter.call(arguments, Boolean)); }
  function showError(e) { show(el('p', { class: 'error' }, message(e))); }

  var MONTHS = ['јануара', 'фебруара', 'марта', 'априла', 'маја', 'јуна', 'јула', 'августа', 'септембра', 'октобра', 'новембра', 'децембра'];
  function longDate(day) { var p = day.split('-').map(Number); return p[2] + '. ' + MONTHS[p[1] - 1] + ' ' + p[0] + '.'; }
  function dana(n) { return n + (n % 10 === 1 && n % 100 !== 11 ? ' дан' : ' дана'); }
  function dueText(b) {
    if (b.daysLeft < 0) return 'Рок је био ' + longDate(b.due) + ' Касни ' + dana(-b.daysLeft) + '.';
    return 'Враћа се до ' + longDate(b.due) + (b.daysLeft === 0 ? ' Рок је данас.' : ' Преостало: ' + dana(b.daysLeft) + '.');
  }
  function status(b) { return el('p', { class: 'tagline' + (b.available ? '' : ' taken') }, b.available ? 'Слободна' : 'Узета'); }

  // The card's frame and dashed circle: "put your phone here next".
  function tapFrame(circle, text) {
    return el('div', { class: 'frame tap' }, el('div', {}, el('p', { class: 'start' }, 'Следећи корак'), el('div', { class: 'circle' }, circle), el('p', {}, text)));
  }
  function framed() { var box = el('div'); box.append.apply(box, arguments); return el('div', { class: 'frame' }, box); }
  function browseLink() { return el('p', {}, el('a', { href: root }, 'Види шта је слободно')); }

  // Lets people search in Latin or Cyrillic, with or without diacritics.
  var LATIN = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'dj', е: 'e', ж: 'z', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'dz', ш: 's', đ: 'dj' };
  function plain(s) {
    return s.toLowerCase().replace(/[а-џđ]/g, function (c) { return LATIN[c] || c; }).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // ------------------------------------------------------------ catalogue
  async function catalog() {
    var books = await api('catalog');
    books.forEach(function (b) { b.key = plain([b.title, b.author, b.category, b.provider].join(' ')); });
    books.sort(function (a, b) { return a.title.localeCompare(b.title, 'sr'); });
    var cats = Array.from(new Set(books.map(function (b) { return b.category; }).filter(Boolean))).sort(function (a, b) { return a.localeCompare(b, 'sr'); });
    var q = el('input', { type: 'search', input: draw });
    var cat = el('select', { change: draw }, el('option', { value: '' }, 'Све категорије'));
    cats.forEach(function (c) { cat.append(el('option', { value: c }, c)); });
    var free = el('input', { type: 'checkbox', change: draw });
    var count = el('p', { class: 'small' }), list = el('ul', { class: 'books' });

    function draw() {
      var words = plain(q.value).split(/\s+/).filter(Boolean);
      var found = books.filter(function (b) {
        return (!cat.value || b.category === cat.value) && (!free.checked || b.available) && words.every(function (w) { return b.key.includes(w); });
      });
      count.textContent = books.length ? 'Пронађено: ' + found.length : 'На полици још нема књига.';
      list.replaceChildren.apply(list, found.map(function (b) {
        return el('li', {}, cover(b), el('h2', {}, b.title), b.author && el('p', {}, b.author),
          el('p', { class: 'small' }, b.category + ' / обезбедио/ла: ' + b.provider),
          !b.available && el('p', { class: 'small' }, dueText(b)), status(b));
      }));
    }
    draw();
    show(el('p', {}, 'Мала студентска библиотека на поверење. Свака књига има свој цвет.'),
      el('h2', { class: 'label' }, 'Узимаш књигу:'), el('ol', { class: 'steps' }, el('li', {}, 'Прислони телефон на цвет на картици на полици.'),
        el('li', {}, 'Затим прислони телефон на цвет на књизи.'), el('li', {}, 'Упиши име и мејл и изабери рок.')),
      el('h1', { class: 'label' }, 'Књиге:'),
      el('div', { class: 'filters' }, el('label', {}, 'Претрага', q), el('label', {}, 'Категорија', cat), el('label', { class: 'check' }, free, 'Само слободне')), count, list);
  }

  function cover(b) {
    return b.cover ? el('img', { class: 'cover', src: b.cover, alt: '', loading: 'lazy', error: function () { this.remove(); } }) : null;
  }

  // ------------------------------------------------------------ cabinet tag
  async function cabinet() {
    var v = await api('visit', { cabinet: param('c') });
    if (!store.set('visit', v.visit)) return show(el('h1', {}, 'Приватни режим'), el('p', {}, 'Прегледач је у приватном режиму, па не може да запамти да си код полице. Отвори страницу у обичном прозору.'));
    var pending = store.get('pending');
    store.del('pending');
    if (pending && Date.now() - pending.at < v.minutes * 60000) return location.replace('../t/?c=' + encodeURIComponent(pending.code));
    show(el('h1', {}, 'Код полице си.'), el('p', {}, 'Узимаш или враћаш књигу?'), tapFrame('цвет на књизи', 'Прислони телефон на цвет на књизи.'),
      el('p', { class: 'small' }, 'Имаш ' + v.minutes + ' минута. После тога поново прислони телефон на цвет на картици.'), browseLink());
  }

  // ------------------------------------------------------------ book tag
  async function book() {
    var code = param('c');
    var b = await api('book', { code: code, visit: store.get('visit') });
    document.title = b.title + ' · Самиздат 66';
    var state = el('section', { class: 'state' });
    show(cover(b), el('h1', {}, b.title), b.author && el('p', {}, b.author + (b.year ? ', ' + b.year + '.' : '')),
      el('p', { class: 'small' }, b.category + ' / обезбедио/ла: ' + b.provider), b.description && el('p', {}, b.description), state);

    if (b.available && !b.active) return state.append(el('p', {}, ERRORS.inactive), browseLink());
    state.append(status(b));
    if (!b.available) state.append(el('p', {}, dueText(b)));
    if (!b.atCabinet) {
      store.set('pending', { code: code, at: Date.now() });
      return state.append(tapFrame('цвет на картици', b.available
        ? 'Узимаш је? Прислони телефон на цвет на картици на полици.'
        : 'Враћаш је? Остави је на полицу, па прислони телефон на цвет на картици.'), browseLink());
    }
    store.del('pending');
    state.append(b.available ? checkoutForm(code) : returnForm(code));
  }

  function submitter(form, button, error, run) {
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      button.disabled = true; error.hidden = true;
      try { await run(); } catch (err) {
        if (err.code === 'no_visit') store.set('pending', { code: param('c'), at: Date.now() });
        error.textContent = message(err); error.hidden = false; button.disabled = false;
      }
    });
    return form;
  }

  function returnForm(code) {
    var button = el('button', {}, 'Врати књигу'), error = el('p', { class: 'error', role: 'alert', hidden: true });
    return submitter(el('form', {}, el('p', {}, 'Остави књигу на полицу, па притисни дугме.'), error, button), button, error, async function () {
      var r = await api('return', { code: code, visit: store.get('visit') });
      show(framed(el('h1', {}, 'Књига је враћена.'), el('p', {}, '„' + r.title + '“ је поново на полици. Хвала ти!')),
        el('p', {}, 'За следећу књигу само прислони телефон на њен цвет.'), browseLink());
    });
  }

  function checkoutForm(code) {
    var me = store.get('me') || {};
    var first = el('input', { autocomplete: 'given-name', required: true, maxlength: 60, value: me.first });
    var last = el('input', { autocomplete: 'family-name', required: true, maxlength: 60, value: me.last });
    var email = el('input', { type: 'email', autocomplete: 'email', required: true, maxlength: 254, value: me.email });
    var period = el('select', {}, el('option', { value: '2w' }, '2 недеље'), el('option', { value: '1m', selected: true }, '1 месец'),
      el('option', { value: '2m' }, '2 месеца'), el('option', { value: '3m' }, '3 месеца'));
    var remember = el('input', { type: 'checkbox', checked: !!me.email });
    var button = el('button', {}, 'Узми књигу'), error = el('p', { class: 'error', role: 'alert', hidden: true });
    var form = el('form', {}, el('label', {}, 'Име', first), el('label', {}, 'Презиме', last), el('label', {}, 'Мејл', email),
      el('label', {}, 'Рок', period), el('label', { class: 'check' }, remember, 'Запамти моје податке на овом телефону'),
      el('p', { class: 'small' }, 'Име и мејл види само библиотека, због ове позајмице и подсетника. Бришемо их 12 месеци пошто се књига врати.'), error, button);
    return submitter(form, button, error, async function () {
      var r = await api('checkout', { code: code, visit: store.get('visit'), first: first.value, last: last.value, email: email.value, period: period.value });
      if (remember.checked) store.set('me', { first: first.value, last: last.value, email: email.value }); else store.del('me');
      show(framed(el('h1', {}, 'Књига је код тебе до ' + longDate(r.due)), el('p', {}, '„' + r.title + '“'),
        el('p', {}, el('a', { href: r.calendar, target: '_blank', rel: 'noopener' }, 'Додај рок у Google календар'))),
        el('p', {}, r.emailSent ? 'Потврда ти стиже на мејл.' : 'Књига је твоја, али мејл са потврдом није послат. Запиши рок.'),
        el('p', {}, 'Имаш ' + r.held + ' од највише ' + r.limit + '. За следећу само прислони телефон на њен цвет.'), browseLink());
    });
  }

  // ------------------------------------------------------------ "this wasn't me"
  function report() {
    var button = el('button', {}, 'Нисам ја'), error = el('p', { class: 'error', role: 'alert', hidden: true });
    show(el('h1', {}, 'Ниси ти узео/ла књигу?'), submitter(el('form', {}, el('p', {}, 'Притисни дугме и јавићемо библиотеци да је неко уписао твоју адресу.'), error, button),
      button, error, async function () {
        await api('report', { loan: param('l') });
        show(el('h1', {}, 'Хвала на пријави'), el('p', {}, 'Библиотека зна да ово ниси био/ла ти.'));
      }));
  }

  Promise.resolve().then({ catalog: catalog, cabinet: cabinet, book: book, report: report }[page]).catch(showError);
})();
