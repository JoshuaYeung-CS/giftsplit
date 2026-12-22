/*
 * GiftSplit core logic: Secret Santa draw, expense splitting, settle-up and
 * link encoding. Pure functions, no DOM. Works as a classic browser script
 * (exposes window.GiftSplit) and as a Node module (module.exports).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GiftSplit = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- randomness ---------- */

  function cryptoRandomInt(n) {
    // Uniform integer in [0, n) using rejection sampling over 32-bit values.
    var c = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
    if (!c || !c.getRandomValues) return Math.floor(Math.random() * n);
    var buf = new Uint32Array(1);
    var limit = Math.floor(0x100000000 / n) * n;
    do { c.getRandomValues(buf); } while (buf[0] >= limit);
    return buf[0] % n;
  }

  function shuffle(arr, rand) {
    rand = rand || cryptoRandomInt;
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = rand(i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // Small seeded generator (mulberry32) so tests can be reproducible.
  function seededRandom(seed) {
    var s = seed >>> 0;
    return function (n) {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      var x = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      return Math.floor(x * n);
    };
  }

  /* ---------- names ---------- */

  function normName(s) {
    return String(s).trim().replace(/\s+/g, ' ');
  }

  function nameKey(s) {
    return normName(s).toLocaleLowerCase();
  }

  // Returns { names, errors } where names are cleaned and deduplicated-checked.
  /* Split a pasted roster into names: one per line, or separated by commas or semicolons. */
  function splitNames(text) {
    return String(text == null ? '' : text).split(/[\n,;]/);
  }

  function cleanNames(list) {
    var names = [];
    var seen = Object.create(null);
    var errors = [];
    list.forEach(function (raw) {
      var n = normName(raw);
      if (!n) return;
      if (n.length > 40) { errors.push('"' + n.slice(0, 20) + '…" is longer than 40 characters.'); return; }
      var k = nameKey(n);
      if (seen[k]) { errors.push('"' + n + '" is listed twice. Add a last initial to tell them apart.'); return; }
      seen[k] = true;
      names.push(n);
    });
    return { names: names, errors: errors };
  }

  /* ---------- Secret Santa draw ---------- */

  /**
   * The "keep apart" pairs with whether each applies to the names on the list right now. Nothing is
   * dropped: a name being retyped is missing for a moment, and its pair has to come back with it.
   */
  function pairStatus(pairs, names) {
    var keys = names.map(nameKey);
    return pairs.map(function (p) {
      return { pair: p, active: keys.indexOf(nameKey(p[0])) !== -1 && keys.indexOf(nameKey(p[1])) !== -1 };
    });
  }

  /*
   * names: array of unique names.
   * exclusions: array of [a, b] pairs that must not give to each other
   *   (applied in both directions, like a couple).
   * options.rand: optional rand(n) -> int in [0, n).
   * Returns { ok: true, pairs: [{giver, receiver}] } or { ok: false, reason }.
   */
  function drawSecretSanta(names, exclusions, options) {
    options = options || {};
    var rand = options.rand || cryptoRandomInt;
    var n = names.length;
    if (n < 3) return { ok: false, reason: 'Add at least 3 people for a Secret Santa.' };

    var index = Object.create(null);
    names.forEach(function (name, i) { index[nameKey(name)] = i; });
    if (Object.keys(index).length !== n) return { ok: false, reason: 'Names must be unique.' };

    // allowed[i][j] = i may give to j
    var allowed = [];
    for (var i = 0; i < n; i++) {
      allowed.push([]);
      for (var j = 0; j < n; j++) allowed[i].push(i !== j);
    }
    (exclusions || []).forEach(function (pair) {
      var a = index[nameKey(pair[0])];
      var b = index[nameKey(pair[1])];
      if (a === undefined || b === undefined || a === b) return;
      allowed[a][b] = false;
      allowed[b][a] = false;
    });

    // First try plain rejection sampling: shuffle until the permutation
    // respects every rule. Every valid draw is equally likely this way, and
    // without heavy exclusions about 1 in 3 shuffles succeeds.
    // With 4+ people we also try to avoid two people simply swapping gifts
    // (A gives to B and B gives to A), which makes guessing too easy. If the
    // exclusions make that hard, we drop this nicety rather than fail.
    var avoidSwaps = options.avoidSwaps !== false && n >= 4;
    var passes = avoidSwaps ? [true, false] : [false];
    for (var pass = 0; pass < passes.length; pass++) {
      for (var attempt = 0; attempt < 600; attempt++) {
        var perm = shuffle(range(n), rand);
        var good = true;
        for (i = 0; i < n && good; i++) {
          if (!allowed[i][perm[i]]) good = false;
          else if (passes[pass] && perm[perm[i]] === i) good = false;
        }
        if (good) {
          return withSwapFlag(names.map(function (name, g) { return { giver: name, receiver: names[perm[g]] }; }));
        }
      }
    }

    // Fallback for tight exclusion sets: randomized augmenting-path matching
    // (Kuhn's algorithm). Givers are
    // processed in random order and candidates are tried in random order,
    // so the result is a random valid assignment; if no perfect matching
    // exists, the exclusions make a draw impossible and we say so.
    var matchOfReceiver = new Array(n).fill(-1);
    var giverOrder = shuffle(range(n), rand);
    var candidates = [];
    for (i = 0; i < n; i++) candidates.push(shuffle(range(n), rand).filter(function (j) { return allowed[this][j]; }, i));

    function tryAssign(g, visited) {
      var list = candidates[g];
      for (var k = 0; k < list.length; k++) {
        var r = list[k];
        if (visited[r]) continue;
        visited[r] = true;
        if (matchOfReceiver[r] === -1 || tryAssign(matchOfReceiver[r], visited)) {
          matchOfReceiver[r] = g;
          return true;
        }
      }
      return false;
    }

    for (var t = 0; t < n; t++) {
      if (!tryAssign(giverOrder[t], new Array(n).fill(false))) {
        return { ok: false, reason: 'No valid draw exists with these exclusions. Remove one and try again.' };
      }
    }

    var receiverOf = new Array(n);
    for (var r = 0; r < n; r++) receiverOf[matchOfReceiver[r]] = r;
    return withSwapFlag(names.map(function (name, g) { return { giver: name, receiver: names[receiverOf[g]] }; }));
  }

  function withSwapFlag(pairs) {
    return { ok: true, noSwaps: !hasSwap(pairs), pairs: pairs };
  }

  // True if any two people drew each other (A gives to B and B gives to A).
  function hasSwap(pairs) {
    var to = Object.create(null);
    pairs.forEach(function (p) { to[nameKey(p.giver)] = nameKey(p.receiver); });
    return pairs.some(function (p) { return to[nameKey(p.receiver)] === nameKey(p.giver); });
  }

  function range(n) {
    var a = [];
    for (var i = 0; i < n; i++) a.push(i);
    return a;
  }

  /* ---------- money ---------- */

  // Parse "12.34", "12,34", "$1,234.5" into integer cents. Returns NaN if invalid.
  function parseCents(text) {
    var s = String(text).trim().replace(/[^\d.,-]/g, '');
    if (!s) return NaN;
    var lastDot = s.lastIndexOf('.');
    var lastComma = s.lastIndexOf(',');
    var dec = Math.max(lastDot, lastComma);
    // Treat the last separator as decimal only if 1-2 digits follow it.
    if (dec !== -1 && s.length - dec - 1 <= 2) {
      var whole = s.slice(0, dec).replace(/[.,]/g, '');
      var frac = (s.slice(dec + 1) + '00').slice(0, 2);
      s = whole + '.' + frac;
    } else {
      s = s.replace(/[.,]/g, '');
    }
    var v = Number(s);
    if (!isFinite(v)) return NaN;
    return Math.round(v * 100);
  }

  /*
   * people: array of names.
   * expenses: [{ what, amount (cents), paidBy (index), split: [indices] }]
   * Returns balances in cents per person (positive = is owed money).
   * Each expense is split evenly; leftover cents go to the first people in
   * the split list so every expense sums to exactly zero.
   */
  function computeBalances(people, expenses) {
    var bal = people.map(function () { return 0; });
    expenses.forEach(function (e) {
      var amt = Math.round(e.amount);
      if (!(amt > 0)) return;
      var split = (e.split && e.split.length ? e.split : range(people.length))
        .filter(function (i) { return i >= 0 && i < people.length; });
      if (!split.length || !(e.paidBy >= 0 && e.paidBy < people.length)) return;
      var share = Math.floor(amt / split.length);
      var extra = amt - share * split.length;
      bal[e.paidBy] += amt;
      split.forEach(function (i, k) { bal[i] -= share + (k < extra ? 1 : 0); });
    });
    return bal;
  }

  /**
   * Take person i out of a split ({ p: names, x: expenses }). Shared expenses are split again between
   * the people left. Refused while the person paid for something or is the only one sharing an expense,
   * because either would make money somebody is owed disappear. The split passed in is not changed.
   */
  function removeFromSplit(split, i) {
    var name = split.p[i];
    function count(n) { return n + (n === 1 ? ' expense' : ' expenses'); }
    var paid = split.x.filter(function (e) { return e.by === i; }).length;
    if (paid) return { ok: false, reason: name + ' paid for ' + count(paid) + '. Delete those first.' };
    // Without this person nobody would owe the payer anything, and the debt would silently vanish.
    var alone = split.x.filter(function (e) {
      return e.s.indexOf(i) >= 0 && e.s.every(function (v) { return v === i || v === e.by; });
    }).length;
    if (alone) {
      return { ok: false, reason: name + ' is the only one who owes for ' + count(alone) + '. Delete ' + (alone === 1 ? 'it' : 'those') + ' first.' };
    }
    return {
      ok: true,
      p: split.p.filter(function (_, k) { return k !== i; }),
      x: split.x.map(function (e) {
        return {
          w: e.w, a: e.a, by: e.by > i ? e.by - 1 : e.by,
          s: e.s.filter(function (v) { return v !== i; }).map(function (v) { return v > i ? v - 1 : v; })
        };
      })
    };
  }

  /*
   * Minimal settle-up. Given balances (cents, summing to zero), returns
   * [{ from, to, amount }] using the fewest possible payments.
   *
   * The minimum number of payments equals (people with a nonzero balance)
   * minus (the largest number of disjoint groups whose balances each sum to
   * zero). For up to EXACT_LIMIT nonzero balances we find that grouping
   * exactly with a bitmask search; above it we fall back to the classic
   * greedy match, which never needs more than n - 1 payments.
   */
  var EXACT_LIMIT = 14;

  function settleUp(balances) {
    var idx = [];
    balances.forEach(function (b, i) { if (b !== 0) idx.push(i); });
    var total = balances.reduce(function (s, b) { return s + b; }, 0);
    if (total !== 0) throw new Error('Balances must sum to zero.');
    if (!idx.length) return [];
    if (idx.length > EXACT_LIMIT) return greedySettle(balances, idx);

    var m = idx.length;
    var full = (1 << m) - 1;
    var sum = new Array(full + 1).fill(0);
    for (var mask = 1; mask <= full; mask++) {
      var low = mask & -mask;
      sum[mask] = sum[mask ^ low] + balances[idx[31 - Math.clz32(low)]];
    }
    // best[mask] = max number of zero-sum groups partitioning mask (only for
    // masks whose sum is zero); choice[mask] = the group containing its
    // lowest bit in that best partition.
    var best = new Int16Array(full + 1).fill(-1);
    var choice = new Int32Array(full + 1);
    best[0] = 0;
    for (mask = 1; mask <= full; mask++) {
      if (sum[mask] !== 0) continue;
      var lowBit = mask & -mask;
      var rest = mask ^ lowBit;
      // enumerate submasks s of rest; group = s | lowBit
      for (var s = rest; ; s = (s - 1) & rest) {
        var g = s | lowBit;
        if (sum[g] === 0 && best[mask ^ g] >= 0 && best[mask ^ g] + 1 > best[mask]) {
          best[mask] = best[mask ^ g] + 1;
          choice[mask] = g;
        }
        if (s === 0) break;
      }
    }

    var payments = [];
    mask = full;
    while (mask) {
      var group = choice[mask];
      var members = [];
      for (var b = 0; b < m; b++) if (group & (1 << b)) members.push(idx[b]);
      payments = payments.concat(greedySettle(balances, members));
      mask ^= group;
    }
    return payments;
  }

  // Largest debtor pays largest creditor until everyone is square.
  function greedySettle(balances, members) {
    var debtors = [], creditors = [];
    members.forEach(function (i) {
      if (balances[i] < 0) debtors.push({ i: i, v: -balances[i] });
      else if (balances[i] > 0) creditors.push({ i: i, v: balances[i] });
    });
    var byV = function (a, b) { return b.v - a.v || a.i - b.i; };
    var out = [];
    while (debtors.length && creditors.length) {
      debtors.sort(byV); creditors.sort(byV);
      var d = debtors[0], c = creditors[0];
      var amt = Math.min(d.v, c.v);
      out.push({ from: d.i, to: c.i, amount: amt });
      d.v -= amt; c.v -= amt;
      if (!d.v) debtors.shift();
      if (!c.v) creditors.shift();
    }
    return out;
  }

  /* ---------- link encoding ---------- */

  function bytesToB64url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    var b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlToBytes(str) {
    if (!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad characters');
    var b64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    var bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function utf8(str) { return new TextEncoder().encode(str); }
  function fromUtf8(bytes) { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }

  // Plain encoding for shareable state (the splitter). Version-prefixed.
  function encodeState(obj) {
    return '1' + bytesToB64url(utf8(JSON.stringify(obj)));
  }

  function decodeState(str) {
    if (!str || str.charAt(0) !== '1') throw new Error('Unknown link version');
    return JSON.parse(fromUtf8(b64urlToBytes(str.slice(1))));
  }

  /*
   * Reveal links: lightly obfuscated so the organizer cannot read the
   * recipient at a glance when copying links. A random 4-byte key is
   * XOR-stretched over the payload. This is not encryption; it only keeps
   * the answer out of plain sight.
   */
  function keystream(key, len) {
    var out = new Uint8Array(len);
    var s = ((key[0] << 24) | (key[1] << 16) | (key[2] << 8) | key[3]) >>> 0;
    for (var i = 0; i < len; i++) {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      out[i] = s & 0xff;
    }
    return out;
  }

  function randomKey() {
    var key = new Uint8Array(4);
    for (var i = 0; i < 4; i++) key[i] = cryptoRandomInt(256);
    if (!key[0] && !key[1] && !key[2] && !key[3]) key[0] = 1; // xorshift needs a nonzero seed
    return key;
  }

  function encodeReveal(obj, key) {
    key = key || randomKey();
    var data = utf8(JSON.stringify(obj));
    var ks = keystream(key, data.length);
    var out = new Uint8Array(4 + data.length);
    out.set(key, 0);
    for (var i = 0; i < data.length; i++) out[4 + i] = data[i] ^ ks[i];
    return '1' + bytesToB64url(out);
  }

  function decodeReveal(str) {
    if (!str || str.charAt(0) !== '1') throw new Error('Unknown link version');
    var bytes = b64urlToBytes(str.slice(1));
    if (bytes.length < 5) throw new Error('Link too short');
    var key = bytes.slice(0, 4);
    var data = bytes.slice(4);
    var ks = keystream(key, data.length);
    for (var i = 0; i < data.length; i++) data[i] ^= ks[i];
    var obj = JSON.parse(fromUtf8(data));
    if (!obj || typeof obj.g !== 'string' || typeof obj.r !== 'string') throw new Error('Link is missing fields');
    return obj;
  }

  return {
    cryptoRandomInt: cryptoRandomInt,
    shuffle: shuffle,
    seededRandom: seededRandom,
    splitNames: splitNames,
    cleanNames: cleanNames,
    nameKey: nameKey,
    pairStatus: pairStatus,
    drawSecretSanta: drawSecretSanta,
    hasSwap: hasSwap,
    parseCents: parseCents,
    computeBalances: computeBalances,
    removeFromSplit: removeFromSplit,
    settleUp: settleUp,
    greedySettle: greedySettle,
    EXACT_LIMIT: EXACT_LIMIT,
    encodeState: encodeState,
    decodeState: decodeState,
    encodeReveal: encodeReveal,
    decodeReveal: decodeReveal
  };
});
