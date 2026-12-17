/* GiftSplit UI. Plain DOM, no dependencies. All user text goes through
 * textContent, never innerHTML, because links are shared between people. */
(function () {
  'use strict';
  var G = window.GiftSplit;

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, props, children) {
    var node = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'text') node.textContent = props[k];
      else if (k === 'class') node.className = props[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), props[k]);
      else node.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return node;
  }

  var store = {
    get: function (key) {
      try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
    },
    set: function (key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* private mode: keep working in memory */ }
    },
    del: function (key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }
  };

  function baseUrl() { return location.href.split('#')[0]; }

  var toastTimer;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function legacyCopy(text) {
    var ta = el('textarea', { readonly: '', 'aria-hidden': 'true' });
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function showCopyDialog(text) {
    var d = $('copy-dialog');
    $('copy-dialog-text').value = text;
    if (typeof d.showModal === 'function') {
      d.showModal();
      $('copy-dialog-text').select();
    } else {
      window.prompt('Copy this:', text);
    }
  }

  function copyText(text, okMsg) {
    var done = function () { toast(okMsg || 'Copied'); return true; };
    var fallback = function () {
      if (legacyCopy(text)) return done();
      showCopyDialog(text);
      return false;
    };
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(done, fallback);
    }
    return Promise.resolve(fallback());
  }

  function showError(id, msg) {
    var e = $(id);
    if (!msg) { e.hidden = true; e.textContent = ''; return; }
    e.textContent = msg;
    e.hidden = false;
  }

  /* ---------- routing ---------- */
  var views = ['santa', 'split', 'reveal', 'bad'];

  function show(view) {
    views.forEach(function (v) { $('view-' + v).hidden = v !== view; });
    var tab = view === 'split' ? 'split' : view === 'santa' ? 'santa' : null;
    document.querySelectorAll('.tabs a').forEach(function (a) {
      if (a.getAttribute('data-tab') === tab) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function route() {
    var h = location.hash || '';
    var m;
    if ((m = h.match(/^#\/r\/(.+)$/))) return showReveal(m[1]);
    if ((m = h.match(/^#\/split\/(.+)$/))) return importSplit(m[1]);
    if (h.indexOf('#/split') === 0) { document.title = 'Split a group gift · GiftSplit'; show('split'); return; }
    document.title = 'GiftSplit: Secret Santa draw and group gift splitter';
    show('santa');
  }

  function focusMain() { $('main').focus({ preventScroll: true }); window.scrollTo(0, 0); }

  window.addEventListener('hashchange', function () { route(); focusMain(); });

  /* =========================================================
   * SECRET SANTA
   * ======================================================= */
  var SANTA_KEY = 'giftsplit.santa.v1';
  var santa = store.get(SANTA_KEY) || {};
  santa.exclusions = Array.isArray(santa.exclusions) ? santa.exclusions : [];
  santa.links = Array.isArray(santa.links) ? santa.links : [];
  santa.sent = santa.sent || {};

  var santaFields = { names: 'santa-names', event: 'santa-event', budget: 'santa-budget', date: 'santa-date', note: 'santa-note' };

  function saveSanta() { store.set(SANTA_KEY, santa); }

  function currentNames() {
    return G.cleanNames(G.splitNames($('santa-names').value)).names;
  }

  function refreshSantaNames() {
    var names = currentNames();
    $('santa-count').textContent = names.length + (names.length === 1 ? ' person' : ' people');
    var keys = names.map(G.nameKey);
    // drop exclusions that refer to removed names
    santa.exclusions = santa.exclusions.filter(function (p) {
      return keys.indexOf(G.nameKey(p[0])) !== -1 && keys.indexOf(G.nameKey(p[1])) !== -1;
    });
    ['ex-a', 'ex-b'].forEach(function (id, k) {
      var sel = $(id);
      var prev = sel.value;
      sel.textContent = '';
      names.forEach(function (n) { sel.appendChild(el('option', { value: n, text: n })); });
      if (names.indexOf(prev) !== -1) sel.value = prev;
      else if (names[k]) sel.value = names[k];
    });
    $('ex-add').disabled = names.length < 2;
    renderExclusions();
  }

  function renderExclusions() {
    var ul = $('ex-list');
    ul.textContent = '';
    santa.exclusions.forEach(function (p, i) {
      ul.appendChild(el('li', null, [
        p[0] + ' & ' + p[1],
        el('button', {
          type: 'button', 'aria-label': 'Remove pair ' + p[0] + ' and ' + p[1], text: '×',
          onclick: function () { santa.exclusions.splice(i, 1); saveSanta(); renderExclusions(); }
        })
      ]));
    });
    if (santa.exclusions.length) $('santa-ex-box').open = true;
  }

  $('ex-add').addEventListener('click', function () {
    var a = $('ex-a').value, b = $('ex-b').value;
    if (!a || !b || G.nameKey(a) === G.nameKey(b)) { toast('Pick two different people'); return; }
    var dup = santa.exclusions.some(function (p) {
      var x = [G.nameKey(p[0]), G.nameKey(p[1])].sort().join('|');
      return x === [G.nameKey(a), G.nameKey(b)].sort().join('|');
    });
    if (dup) { toast('That pair is already kept apart'); return; }
    santa.exclusions.push([a, b]);
    saveSanta();
    renderExclusions();
  });

  Object.keys(santaFields).forEach(function (k) {
    var input = $(santaFields[k]);
    if (typeof santa[k] === 'string') input.value = santa[k];
    input.addEventListener('input', function () {
      santa[k] = input.value;
      if (k === 'names') refreshSantaNames();
      saveSanta();
    });
  });

  function doDraw() {
    showError('santa-error', null);
    var cleaned = G.cleanNames(G.splitNames($('santa-names').value));
    if (cleaned.errors.length) { showError('santa-error', cleaned.errors[0]); $('santa-names').focus(); return false; }
    var res = G.drawSecretSanta(cleaned.names, santa.exclusions);
    if (!res.ok) { showError('santa-error', res.reason); return false; }
    var details = {
      e: $('santa-event').value.trim().slice(0, 60),
      b: $('santa-budget').value.trim().slice(0, 20),
      d: $('santa-date').value,
      n: $('santa-note').value.trim().slice(0, 120)
    };
    santa.links = res.pairs.map(function (p) {
      var payload = { v: 1, g: p.giver, r: p.receiver };
      Object.keys(details).forEach(function (k) { if (details[k]) payload[k] = details[k]; });
      return { giver: p.giver, url: baseUrl() + '#/r/' + G.encodeReveal(payload) };
    });
    santa.sent = {};
    santa.drawnAt = Date.now();
    santa.drawNote = res.pairs.length >= 4
      ? (res.noSwaps ? 'Nobody drew themselves, and no two people simply swap gifts.' : 'Nobody drew themselves. With these exclusions, some people drew each other.')
      : 'Nobody drew themselves.';
    saveSanta();
    renderLinks();
    return true;
  }

  $('santa-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (santa.links.length && !window.confirm('Draw again? Everyone will need a new link.')) return;
    if (doDraw()) {
      $('santa-results').scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('results-title').setAttribute('tabindex', '-1');
      $('results-title').focus({ preventScroll: true });
      toast('Names drawn. Now send each link.');
    }
  });

  $('redraw').addEventListener('click', function () {
    if (!window.confirm('Draw again? Everyone will need a new link.')) return;
    if (doDraw()) toast('Drawn again. Send the new links.');
  });

  $('santa-reset').addEventListener('click', function () {
    if (!window.confirm('Clear the names and links on this device?')) return;
    santa = { exclusions: [], links: [], sent: {} };
    store.del(SANTA_KEY);
    Object.keys(santaFields).forEach(function (k) { $(santaFields[k]).value = ''; });
    refreshSantaNames();
    renderLinks();
    $('santa-names').focus();
  });

  function shareMessage(giver, url) {
    var ev = $('santa-event').value.trim();
    return 'Hi ' + giver + '! Here is your Secret Santa' + (ev ? ' for ' + ev : '') + '. Open it when nobody is looking: ' + url;
  }

  function markSent(giver, value) { santa.sent[giver] = value !== false; saveSanta(); renderLinks(); }

  function renderLinks() {
    var ul = $('link-list');
    ul.textContent = '';
    $('santa-results').hidden = !santa.links.length;
    $('draw-note').textContent = santa.drawNote || '';
    var canShare = typeof navigator.share === 'function';
    santa.links.forEach(function (l) {
      var btns = el('div', { class: 'btns' }, [
        el('button', {
          type: 'button', class: 'btn btn-ghost btn-small', text: 'Copy link',
          'aria-label': 'Copy link for ' + l.giver,
          onclick: function () {
            Promise.resolve(copyText(shareMessage(l.giver, l.url), 'Link for ' + l.giver + ' copied')).then(function (ok) { if (ok) markSent(l.giver); });
          }
        }),
        canShare ? el('button', {
          type: 'button', class: 'btn btn-primary btn-small', text: 'Send',
          'aria-label': 'Send link to ' + l.giver,
          onclick: function () {
            navigator.share({ title: 'Your Secret Santa', text: shareMessage(l.giver, '').trim(), url: l.url })
              .then(function () { markSent(l.giver); }, function () { /* cancelled */ });
          }
        }) : null
      ]);
      var box = el('input', {
        type: 'checkbox', 'aria-label': 'Link sent to ' + l.giver,
        onchange: function (ev) { markSent(l.giver, ev.target.checked); }
      });
      box.checked = !!santa.sent[l.giver];
      var tick = el('label', { class: 'sent-tick' }, [box, 'Sent']);
      btns.insertBefore(tick, btns.firstChild);
      ul.appendChild(el('li', { class: santa.sent[l.giver] ? 'sent' : '' }, [el('span', { class: 'who', text: l.giver }), btns]));
    });
  }

  $('copy-all').addEventListener('click', function () {
    var ev = $('santa-event').value.trim();
    var lines = ['Secret Santa' + (ev ? ': ' + ev : '') + '. Find your name and open only your own link.', ''];
    santa.links.forEach(function (l) { lines.push(l.giver + ': ' + l.url); });
    copyText(lines.join('\n'), 'All ' + santa.links.length + ' links copied');
  });

  /* ---------- reveal ---------- */
  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return '';
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    try { return d.toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric' }); }
    catch (e) { return iso; }
  }

  function showReveal(payload) {
    var data;
    try { data = G.decodeReveal(payload); } catch (e) { show('bad'); document.title = 'Broken link · GiftSplit'; return; }
    show('reveal');
    document.title = 'Your Secret Santa · GiftSplit';
    $('reveal-giver').textContent = String(data.g).slice(0, 40);
    $('reveal-event').textContent = data.e ? String(data.e).slice(0, 60) : 'Secret Santa';
    $('reveal-receiver').textContent = String(data.r).slice(0, 40);
    var facts = $('reveal-facts');
    facts.textContent = '';
    if (data.b) facts.appendChild(el('li', { text: 'Budget: ' + String(data.b).slice(0, 20) }));
    if (data.d && formatDate(String(data.d))) facts.appendChild(el('li', { text: 'Gift exchange: ' + formatDate(String(data.d)) }));
    if (data.n) facts.appendChild(el('li', { text: String(data.n).slice(0, 120) }));
    $('reveal-answer').hidden = true;
    $('reveal-btn').hidden = false;
    $('reveal-lead').hidden = false;
  }

  $('reveal-btn').addEventListener('click', function () {
    $('reveal-answer').hidden = false;
    $('reveal-btn').hidden = true;
    $('reveal-lead').hidden = true;
    $('reveal-receiver').focus();
  });
  $('reveal-hide').addEventListener('click', function () {
    $('reveal-answer').hidden = true;
    $('reveal-btn').hidden = false;
    $('reveal-lead').hidden = false;
    $('reveal-btn').focus();
  });

  /* =========================================================
   * SPLITTER
   * ======================================================= */
  var SPLIT_KEY = 'giftsplit.split.v1';
  var CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY'];
  var MAX_PEOPLE = 50, MAX_EXPENSES = 300, MAX_AMOUNT = 1e11;

  function validSplit(s) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.p) || !Array.isArray(s.x)) return null;
    if (s.p.length > MAX_PEOPLE || s.x.length > MAX_EXPENSES) return null;
    var cleaned = G.cleanNames(s.p.map(String));
    if (cleaned.errors.length || cleaned.names.length !== s.p.length) return null;
    var n = s.p.length;
    var okIdx = function (i) { return Number.isInteger(i) && i >= 0 && i < n; };
    var x = [];
    for (var k = 0; k < s.x.length; k++) {
      var e = s.x[k];
      if (!e || !Number.isInteger(e.a) || e.a <= 0 || e.a > MAX_AMOUNT || !okIdx(e.by)) return null;
      if (!Array.isArray(e.s) || !e.s.length || !e.s.every(okIdx)) return null;
      var uniq = e.s.filter(function (v, i, arr) { return arr.indexOf(v) === i; });
      x.push({ w: String(e.w || '').slice(0, 60), a: e.a, by: e.by, s: uniq });
    }
    return { p: cleaned.names, x: x, c: CURRENCIES.indexOf(s.c) !== -1 ? s.c : 'USD' };
  }

  var split = validSplit(store.get(SPLIT_KEY)) || { p: [], x: [], c: 'USD' };

  function saveSplit() { store.set(SPLIT_KEY, split); }

  function fractionDigits(c) {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits; }
    catch (e) { return 2; }
  }
  // Amounts are stored in the currency's minor unit (cents; whole yen for JPY).
  function money(minor) {
    var digits = fractionDigits(split.c);
    var v = minor / Math.pow(10, digits);
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: split.c }).format(v); }
    catch (e) { return v.toFixed(digits) + ' ' + split.c; }
  }
  function parseMinor(text) {
    var cents = G.parseCents(text);
    if (!isFinite(cents)) return NaN;
    var digits = fractionDigits(split.c);
    return Math.round(cents * Math.pow(10, digits) / 100);
  }

  $('person-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    showError('person-error', null);
    var input = $('person-name');
    var raw = input.value;
    if (!raw.trim()) { input.focus(); return; }
    // Allow pasting several names separated by commas or new lines.
    var incoming = G.splitNames(raw);
    var cleaned = G.cleanNames(split.p.concat(incoming));
    if (cleaned.errors.length) { showError('person-error', cleaned.errors[0]); return; }
    if (cleaned.names.length > MAX_PEOPLE) { showError('person-error', 'Up to ' + MAX_PEOPLE + ' people per split.'); return; }
    var added = cleaned.names.slice(split.p.length);
    split.p = cleaned.names;
    added.forEach(function (name) { pendingChecked[name] = true; });
    input.value = '';
    saveSplit();
    renderSplit();
    input.focus();
  });

  var pendingChecked = {};

  function removePerson(i) {
    var name = split.p[i];
    var paid = split.x.filter(function (e) { return e.by === i; }).length;
    if (paid) { showError('person-error', name + ' paid for ' + paid + (paid === 1 ? ' expense' : ' expenses') + '. Delete those first.'); return; }
    showError('person-error', null);
    var x = [];
    split.x.forEach(function (e) {
      var s = e.s.filter(function (v) { return v !== i; }).map(function (v) { return v > i ? v - 1 : v; });
      if (!s.length) return;
      x.push({ w: e.w, a: e.a, by: e.by > i ? e.by - 1 : e.by, s: s });
    });
    split.p.splice(i, 1);
    split.x = x;
    saveSplit();
    renderSplit();
  }

  function renderPeople() {
    var ul = $('people-list');
    ul.textContent = '';
    split.p.forEach(function (name, i) {
      ul.appendChild(el('li', null, [
        name,
        el('button', { type: 'button', text: '×', 'aria-label': 'Remove ' + name, onclick: function () { removePerson(i); } })
      ]));
    });

    var payer = $('exp-payer');
    var prev = payer.value;
    payer.textContent = '';
    split.p.forEach(function (name, i) { payer.appendChild(el('option', { value: String(i), text: name })); });
    if (prev && +prev < split.p.length) payer.value = prev;

    var box = $('exp-split');
    var checked = {};
    box.querySelectorAll('input').forEach(function (c) { checked[c.getAttribute('data-name')] = c.checked; });
    box.textContent = '';
    split.p.forEach(function (name, i) {
      var id = 'split-' + i;
      var on = name in checked ? checked[name] : true;
      if (pendingChecked[name]) on = true;
      var cb = el('input', { type: 'checkbox', id: id, value: String(i), 'data-name': name });
      cb.checked = on;
      box.appendChild(el('label', { for: id }, [cb, name]));
    });
    pendingChecked = {};
    var none = !split.p.length;
    box.parentNode.hidden = none;
    if (none) box.appendChild(el('span', { class: 'muted', text: 'Add people first.' }));
  }

  $('currency').addEventListener('change', function () {
    split.c = $('currency').value;
    saveSplit();
    renderSplit();
  });

  $('expense-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    showError('expense-error', null);
    if (split.p.length < 2) { showError('expense-error', 'Add at least two people first.'); $('person-name').focus(); return; }
    var a = parseMinor($('exp-amount').value);
    if (!(a > 0)) { showError('expense-error', 'Enter an amount above zero, like 24.50.'); $('exp-amount').focus(); return; }
    if (a > MAX_AMOUNT) { showError('expense-error', 'That amount is too large.'); return; }
    var s = [];
    $('exp-split').querySelectorAll('input:checked').forEach(function (c) { s.push(+c.value); });
    if (!s.length) { showError('expense-error', 'Tick at least one person to split it between.'); return; }
    if (split.x.length >= MAX_EXPENSES) { showError('expense-error', 'That is the most expenses one split can hold.'); return; }
    var w = $('exp-what').value.trim().slice(0, 60);
    split.x.push({ w: w, a: a, by: +$('exp-payer').value, s: s });
    $('exp-what').value = '';
    $('exp-amount').value = '';
    saveSplit();
    renderSplit();
    toast('Added ' + (w || 'expense') + ', ' + money(a));
    $('exp-what').focus();
  });

  function renderExpenses() {
    var ul = $('expense-list');
    ul.textContent = '';
    $('expense-empty').hidden = split.x.length > 0;
    split.x.forEach(function (e, i) {
      var among = e.s.length === split.p.length ? 'everyone' : e.s.map(function (k) { return split.p[k]; }).join(', ');
      ul.appendChild(el('li', null, [
        el('div', { class: 'exp-main' }, [
          el('div', { class: 'exp-what', text: e.w || 'Expense ' + (i + 1) }),
          el('div', { class: 'exp-meta', text: split.p[e.by] + ' paid, split between ' + among })
        ]),
        el('span', { class: 'exp-amt', text: money(e.a) }),
        el('button', {
          type: 'button', class: 'btn btn-link btn-small', text: 'Delete',
          'aria-label': 'Delete ' + (e.w || 'expense ' + (i + 1)),
          onclick: function () { split.x.splice(i, 1); saveSplit(); renderSplit(); toast('Deleted'); }
        })
      ]));
    });
  }

  function computeSettle() {
    var bal = G.computeBalances(split.p, split.x.map(function (e) { return { amount: e.a, paidBy: e.by, split: e.s }; }));
    return { balances: bal, payments: G.settleUp(bal) };
  }

  function renderSettle() {
    var out = $('settle');
    out.textContent = '';
    if (!split.x.length) return;
    var r = computeSettle();
    var block = el('div', { class: 'settle-block' });
    if (!r.payments.length) {
      block.appendChild(el('p', { class: 'all-square', text: 'Everyone is square. Nobody owes anything.' }));
    } else {
      block.appendChild(el('h3', { text: r.payments.length === 1 ? '1 payment settles everything' : r.payments.length + ' payments settle everything' }));
      var ul = el('ul', { class: 'pay-list' });
      r.payments.forEach(function (p) {
        ul.appendChild(el('li', null, [
          el('span', { text: split.p[p.from] }),
          el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }),
          el('span', { class: 'sr-only', text: ' pays ' }),
          el('span', { text: split.p[p.to] }),
          el('span', { class: 'amt', text: money(p.amount) })
        ]));
      });
      block.appendChild(ul);
    }
    var total = split.x.reduce(function (s, e) { return s + e.a; }, 0);
    var det = el('details', null, [el('summary', { text: 'Balances (total spent ' + money(total) + ')' })]);
    var table = el('table', { class: 'balances' });
    table.appendChild(el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Person' }), el('th', { scope: 'col', text: 'Is owed (+) / owes (−)' })])]));
    var tb = el('tbody');
    r.balances.forEach(function (b, i) {
      tb.appendChild(el('tr', null, [
        el('td', { text: split.p[i] }),
        el('td', { class: b > 0 ? 'pos' : b < 0 ? 'neg' : '', text: (b > 0 ? '+' : b < 0 ? '−' : '') + money(Math.abs(b)) })
      ]));
    });
    table.appendChild(tb);
    det.appendChild(table);
    block.appendChild(det);
    out.appendChild(block);
  }

  function renderSplit() {
    $('currency').value = split.c;
    $('currency').disabled = split.x.length > 0;
    $('currency').title = split.x.length ? 'Clear the expenses to change currency' : '';
    renderPeople();
    renderExpenses();
    renderSettle();
    var has = split.x.length > 0;
    $('copy-summary').disabled = !has;
    $('share-split').disabled = !split.p.length;
  }

  function shareUrl() {
    return baseUrl() + '#/split/' + G.encodeState({ v: 1, p: split.p, x: split.x, c: split.c });
  }

  $('share-split').addEventListener('click', function () {
    copyText(shareUrl(), 'Share link copied. Anyone with it sees this split.');
  });

  $('copy-summary').addEventListener('click', function () {
    var r = computeSettle();
    var total = split.x.reduce(function (s, e) { return s + e.a; }, 0);
    var lines = ['Group split, ' + money(total) + ' total', ''];
    split.x.forEach(function (e, i) {
      lines.push('- ' + (e.w || 'Expense ' + (i + 1)) + ': ' + money(e.a) + ' paid by ' + split.p[e.by]);
    });
    lines.push('');
    if (!r.payments.length) lines.push('Everyone is square.');
    else {
      lines.push('To settle up (' + r.payments.length + (r.payments.length === 1 ? ' payment' : ' payments') + '):');
      r.payments.forEach(function (p) { lines.push('- ' + split.p[p.from] + ' pays ' + split.p[p.to] + ' ' + money(p.amount)); });
    }
    lines.push('', 'Details: ' + shareUrl());
    copyText(lines.join('\n'), 'Summary copied. Paste it in your group chat.');
  });

  $('split-reset').addEventListener('click', function () {
    if (!window.confirm('Clear all people and expenses on this device?')) return;
    split = { p: [], x: [], c: split.c };
    saveSplit();
    renderSplit();
  });

  function importSplit(payload) {
    var data = null;
    try { data = validSplit(G.decodeState(payload)); } catch (e) { data = null; }
    if (!data) { show('bad'); document.title = 'Broken link · GiftSplit'; return; }
    var same = JSON.stringify(data) === JSON.stringify(split);
    var hasLocal = split.x.length > 0 || split.p.length > 0;
    if (!same && (!hasLocal || window.confirm('Open the shared split? It replaces the split saved on this device.'))) {
      split = data;
      saveSplit();
      toast('Shared split opened');
    }
    renderSplit();
    history.replaceState(null, '', baseUrl() + '#/split');
    document.title = 'Split a group gift · GiftSplit';
    show('split');
  }

  /* ---------- start ---------- */
  refreshSantaNames();
  renderLinks();
  renderSplit();
  route();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is a bonus */ });
    });
  }
})();
