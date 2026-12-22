'use strict';
// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/logic.js');
const hasSwap = G.hasSwap;

function checkDraw(names, exclusions, pairs) {
  assert.equal(pairs.length, names.length);
  const givers = new Set(pairs.map((p) => p.giver));
  const receivers = new Set(pairs.map((p) => p.receiver));
  assert.equal(givers.size, names.length, 'every giver appears once');
  assert.equal(receivers.size, names.length, 'every receiver appears once');
  const banned = new Set();
  for (const [a, b] of exclusions) { banned.add(a + '>' + b); banned.add(b + '>' + a); }
  for (const p of pairs) {
    assert.notEqual(p.giver, p.receiver, 'nobody draws themselves');
    assert.ok(!banned.has(p.giver + '>' + p.receiver), 'excluded pair drawn: ' + p.giver + ' -> ' + p.receiver);
  }
}

test('draw is a valid derangement over many seeds', () => {
  const names = ['Ava', 'Ben', 'Chloé', 'Dev', 'Eun-ji', 'Farah', 'Gus'];
  for (let seed = 1; seed <= 500; seed++) {
    const res = G.drawSecretSanta(names, [], { rand: G.seededRandom(seed) });
    assert.ok(res.ok);
    checkDraw(names, [], res.pairs);
  }
});

test('draw respects exclusions (couples) both ways', () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const ex = [['A', 'B'], ['C', 'D'], ['E', 'F']];
  for (let seed = 1; seed <= 500; seed++) {
    const res = G.drawSecretSanta(names, ex, { rand: G.seededRandom(seed) });
    assert.ok(res.ok, res.reason);
    checkDraw(names, ex, res.pairs);
  }
});

test('tight exclusions use the matching fallback and still succeed', () => {
  // Each person may only give to the next person: exactly one valid draw.
  const names = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
  const ex = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const next = (i + 1) % names.length === j || (j + 1) % names.length === i;
      if (!next) ex.push([names[i], names[j]]);
    }
  }
  // Symmetric exclusions leave each person two neighbours, so a ring works.
  for (let seed = 1; seed <= 50; seed++) {
    const res = G.drawSecretSanta(names, ex, { rand: G.seededRandom(seed) });
    assert.ok(res.ok, res.reason);
    checkDraw(names, ex, res.pairs);
    assert.equal(res.noSwaps, !hasSwap(res.pairs), 'noSwaps flag matches the actual pairs');
  }
});

test('impossible exclusions are reported, not looped forever', () => {
  const names = ['A', 'B', 'C'];
  const res = G.drawSecretSanta(names, [['A', 'B'], ['A', 'C']]);
  assert.equal(res.ok, false);
  assert.match(res.reason, /No valid draw/);
});

test('fewer than 3 people is refused', () => {
  assert.equal(G.drawSecretSanta(['A', 'B'], []).ok, false);
});

test('every valid draw of 4 people shows up (no hidden bias to zero)', () => {
  const names = ['A', 'B', 'C', 'D'];
  const all = new Set();
  const noSwap = new Set();
  for (let seed = 1; seed <= 2000; seed++) {
    all.add(G.drawSecretSanta(names, [], { rand: G.seededRandom(seed), avoidSwaps: false }).pairs.map((p) => p.receiver).join(''));
    noSwap.add(G.drawSecretSanta(names, [], { rand: G.seededRandom(seed) }).pairs.map((p) => p.receiver).join(''));
  }
  assert.equal(all.size, 9, 'there are 9 derangements of 4 items');
  assert.equal(noSwap.size, 6, 'and 6 of them have no two-person swap');
});


test('draws avoid two-person swaps by default when possible', () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  for (let seed = 1; seed <= 300; seed++) {
    const res = G.drawSecretSanta(names, [['A', 'B']], { rand: G.seededRandom(seed) });
    assert.ok(res.ok && res.noSwaps);
    assert.ok(!hasSwap(res.pairs));
  }
});

test('swap avoidance is dropped, not fatal, when exclusions force a swap', () => {
  // A and B can only give to each other.
  const names = ['A', 'B', 'C', 'D'];
  const ex = [['A', 'C'], ['A', 'D'], ['B', 'C'], ['B', 'D']];
  const res = G.drawSecretSanta(names, ex, { rand: G.seededRandom(7) });
  assert.ok(res.ok);
  checkDraw(names, ex, res.pairs);
  assert.equal(res.noSwaps, false);
  assert.ok(hasSwap(res.pairs));
});

test('cleanNames trims, rejects duplicates case-insensitively', () => {
  const r = G.cleanNames(['  Ava ', '', 'ava', 'Ben  Lee']);
  assert.deepEqual(r.names, ['Ava', 'Ben Lee']);
  assert.equal(r.errors.length, 1);
});

test('parseCents handles common formats', () => {
  assert.equal(G.parseCents('12.34'), 1234);
  assert.equal(G.parseCents('$1,234.5'), 123450);
  assert.equal(G.parseCents('12,5'), 1250);
  assert.equal(G.parseCents('1.234'), 123400);
  assert.equal(G.parseCents('40'), 4000);
  assert.ok(Number.isNaN(G.parseCents('abc')));
});

test('balances split remainders so totals are exact', () => {
  const bal = G.computeBalances(['A', 'B', 'C'], [{ amount: 1000, paidBy: 0, split: [0, 1, 2] }]);
  assert.equal(bal.reduce((s, b) => s + b, 0), 0);
  assert.deepEqual(bal, [1000 - 334, -333, -333]);
});

test('balances respect who was in each split', () => {
  const bal = G.computeBalances(['A', 'B', 'C'], [
    { amount: 6000, paidBy: 0, split: [0, 1, 2] },
    { amount: 3000, paidBy: 1, split: [1, 2] }
  ]);
  assert.deepEqual(bal, [4000, -500, -3500]);
});

function applyPayments(balances, payments) {
  const b = balances.slice();
  for (const p of payments) {
    assert.ok(p.amount > 0);
    b[p.from] += p.amount;
    b[p.to] -= p.amount;
  }
  return b;
}

test('settle-up finds the true minimum where greedy does not', () => {
  // +5 +4 -4 -3 -2: {+4,-4} and {+5,-3,-2} settle in 3 payments; greedy needs 4.
  const bal = [500, 400, -400, -300, -200];
  const pay = G.settleUp(bal);
  assert.equal(pay.length, 3);
  assert.ok(applyPayments(bal, pay).every((x) => x === 0));
  const greedy = G.greedySettle(bal, [0, 1, 2, 3, 4]);
  assert.equal(greedy.length, 4);
});

test('settle-up zeroes random balances within n-1 payments', () => {
  const rand = G.seededRandom(42);
  for (let trial = 0; trial < 300; trial++) {
    const n = 2 + rand(10);
    const bal = [];
    let sum = 0;
    for (let i = 0; i < n - 1; i++) { const v = (rand(20001) - 10000); bal.push(v); sum += v; }
    bal.push(-sum);
    const pay = G.settleUp(bal);
    assert.ok(applyPayments(bal, pay).every((x) => x === 0));
    const nonzero = bal.filter((x) => x !== 0).length;
    assert.ok(pay.length <= Math.max(0, nonzero - 1));
    assert.ok(pay.length <= G.greedySettle(bal, bal.map((_, i) => i)).length);
  }
});

test('settle-up falls back to greedy for large groups', () => {
  const bal = [];
  for (let i = 0; i < 20; i++) bal.push(i % 2 ? -(i * 100) : i * 100 + 100);
  const sum = bal.reduce((s, b) => s + b, 0);
  bal.push(-sum);
  const pay = G.settleUp(bal);
  assert.ok(applyPayments(bal, pay).every((x) => x === 0));
});

test('settle-up rejects balances that do not sum to zero', () => {
  assert.throws(() => G.settleUp([100, -50]));
});

test('reveal links round-trip unicode and hide the name', () => {
  const obj = { v: 1, g: 'Zoë 🎄', r: 'José Ñúñez', e: 'Office party', b: '$25', d: '2026-12-20' };
  const enc = G.encodeReveal(obj);
  assert.deepEqual(G.decodeReveal(enc), obj);
  assert.ok(!enc.includes('Jos'));
  const plain = Buffer.from(enc.slice(1).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('latin1');
  assert.ok(!plain.includes('Jos'), 'recipient is not readable after base64 decoding');
});

test('state links round-trip', () => {
  const obj = { p: ['A', 'Bé'], x: [{ w: 'Dinner 🍝', a: 1234, by: 0, s: [0, 1] }], c: 'EUR' };
  assert.deepEqual(G.decodeState(G.encodeState(obj)), obj);
});

test('tampered or junk links throw instead of rendering garbage', () => {
  assert.throws(() => G.decodeReveal('garbage!'));
  assert.throws(() => G.decodeReveal('2abc'));
  assert.throws(() => G.decodeReveal('1AAAA'));
  assert.throws(() => G.decodeState('1%%%'));
});

test('splitNames accepts lines, commas and semicolons', () => {
  assert.deepEqual(G.cleanNames(G.splitNames('Ava, Ben,Chloé\nDev; Eli\n\n')).names, ['Ava', 'Ben', 'Chloé', 'Dev', 'Eli']);
  assert.deepEqual(G.splitNames(''), ['']);
  assert.deepEqual(G.cleanNames(G.splitNames(null)).names, []);
});

test('a keep-apart pair survives its name being retyped, and the draw still respects it', () => {
  const pairs = [['Ava', 'Ben']];
  const typed = (text) => G.cleanNames(G.splitNames(text)).names;
  const active = (text) => G.pairStatus(pairs, typed(text)).map((s) => s.active);

  assert.deepEqual(active('Ava, Ben, Cy, Dee'), [true]);
  assert.deepEqual(active('Ava, Be, Cy, Dee'), [false]);
  assert.deepEqual(active('ava, BEN, Cy, Dee'), [true]);
  assert.deepEqual(pairs, [['Ava', 'Ben']]);

  const kept = G.pairStatus(pairs, typed('Ava, Be, Cy, Dee')).map((s) => s.pair);
  for (let seed = 0; seed < 200; seed++) {
    const res = G.drawSecretSanta(typed('Ava, Ben, Cy, Dee'), kept, { rand: G.seededRandom(seed) });
    assert.ok(res.ok);
    res.pairs.forEach((p) => assert.notEqual([p.giver, p.receiver].sort().join(), 'Ava,Ben'));
  }
});

test('the only person who owes for an expense cannot be removed, and nothing changes', () => {
  const split = { p: ['Ava', 'Ben', 'Cy'], x: [{ w: 'Scarf', a: 2000, by: 0, s: [1] }, { w: 'Tea', a: 900, by: 0, s: [0, 1, 2] }] };
  const before = JSON.stringify(split);
  const res = G.removeFromSplit(split, 1);
  assert.equal(res.ok, false);
  assert.match(res.reason, /Ben is the only one who owes for 1 expense\. Delete it first/);
  assert.match(G.removeFromSplit(split, 0).reason, /Ava paid for 2 expenses/);
  assert.equal(JSON.stringify(split), before);
});

test('someone who shares an expense with only its payer cannot be removed either', () => {
  const split = { p: ['Ava', 'Ben', 'Cy'], x: [{ w: 'Scarf', a: 2000, by: 0, s: [0, 1] }] };
  assert.match(G.removeFromSplit(split, 1).reason, /Ben is the only one who owes for 1 expense/);
  assert.equal(G.removeFromSplit(split, 2).ok, true); // not on it, so nothing changes hands
});

test('removing someone who only shares re-splits and renumbers', () => {
  const split = { p: ['Ava', 'Ben', 'Cy'], x: [{ w: 'Tea', a: 900, by: 2, s: [0, 1, 2] }] };
  const res = G.removeFromSplit(split, 0);
  assert.deepEqual(res.p, ['Ben', 'Cy']);
  assert.deepEqual(res.x, [{ w: 'Tea', a: 900, by: 1, s: [0, 1] }]);
  const owed = res.x.map((e) => ({ amount: e.a, paidBy: e.by, split: e.s }));
  assert.deepEqual(G.computeBalances(res.p, owed), [-450, 450]);
});
