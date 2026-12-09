import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveBoonsBanes,
  rollD20,
  rollExpression,
  parseExpression,
  performRoll,
  defaultRand,
  RollError,
} from '../public/dice.js';

/** A rand() that returns the given values in order. */
const seq = (...values) => {
  const queue = [...values];
  return (sides) => {
    const v = queue.shift();
    assert.ok(v !== undefined, 'ran out of scripted dice');
    assert.ok(v >= 1 && v <= sides, `scripted ${v} is not a valid d${sides}`);
    return v;
  };
};

test('boons and banes cancel one-for-one', () => {
  assert.deepEqual(resolveBoonsBanes(2, 2), { boons: 2, banes: 2, net: 0, kind: null, count: 0 });
  assert.deepEqual(resolveBoonsBanes(3, 1), { boons: 3, banes: 1, net: 2, kind: 'boon', count: 2 });
  assert.deepEqual(resolveBoonsBanes(0, 3), { boons: 0, banes: 3, net: -3, kind: 'bane', count: 3 });
});

test('boons and banes are capped at 3 each', () => {
  const r = resolveBoonsBanes(10, -5);
  assert.equal(r.boons, 3);
  assert.equal(r.banes, 0);
  assert.equal(r.count, 3);
});

test('plain d20 with no modifiers', () => {
  const r = rollD20({}, seq(12));
  assert.equal(r.total, 12);
  assert.deepEqual(r.modifiers, []);
});

test('an attribute and a flat bonus both add, and keep their labels', () => {
  const r = rollD20({ modifiers: [{ label: 'Strength', value: 2 }, { label: 'Bonus', value: -1 }] }, seq(12));
  assert.equal(r.d20, 12);
  assert.equal(r.modifier, 1);
  assert.equal(r.total, 13);
  assert.deepEqual(r.modifiers, [{ label: 'Strength', value: 2 }, { label: 'Bonus', value: -1 }]);
  assert.equal(r.boonBane, null);
});

test('modifiers are cleaned: junk values, long labels and extras are limited', () => {
  const r = rollD20({ modifiers: [{ label: 'x'.repeat(100), value: 'abc' }, { label: 'Big', value: 5000 }, ...Array(10).fill({ label: 'n', value: 1 })] }, seq(1));
  assert.equal(r.modifiers.length, 6);
  assert.equal(r.modifiers[0].label.length, 24);
  assert.equal(r.modifiers[0].value, 0);
  assert.equal(r.modifiers[1].value, 99);
  assert.deepEqual(rollD20({ modifiers: 'nope' }, seq(4)).modifiers, []);
});

test('results carry no target or success/failure fields', () => {
  const r = rollD20({ modifiers: [{ label: 'Will', value: 3 }] }, seq(20));
  assert.ok(!('target' in r) && !('success' in r));
});

test('a boon adds only the highest of the d6s', () => {
  const r = rollD20({ modifiers: [{ label: 'Bonus', value: 1 }], boons: 3 }, seq(10, 2, 6, 4));
  assert.equal(r.boonBane.kind, 'boon');
  assert.deepEqual(r.boonBane.dice, [2, 6, 4]);
  assert.equal(r.boonBane.kept, 6);
  assert.equal(r.total, 10 + 1 + 6);
});

test('a bane subtracts only the highest of the d6s', () => {
  const r = rollD20({ banes: 2 }, seq(15, 3, 5));
  assert.equal(r.boonBane.kind, 'bane');
  assert.equal(r.total, 15 - 5);
});

test('cancelled boons/banes roll no extra dice', () => {
  const r = rollD20({ boons: 2, banes: 2 }, seq(9)); // would throw if it asked for more dice
  assert.equal(r.boonBane, null);
  assert.equal(r.total, 9);
});

test('leftover after cancelling decides how many d6s are rolled', () => {
  const r = rollD20({ boons: 3, banes: 2 }, seq(10, 4));
  assert.equal(r.boonBane.dice.length, 1);
  assert.equal(r.total, 14);
});

test('natural 20 and 1 have no special crit handling (just numbers)', () => {
  assert.equal(rollD20({ modifiers: [{ label: 'x', value: 2 }] }, seq(20)).total, 22);
  assert.equal(rollD20({ modifiers: [{ label: 'x', value: -5 }] }, seq(1)).total, -4);
});

test('expressions parse with flats, multiple dice groups and spacing', () => {
  assert.deepEqual(parseExpression('2D6 + 3'), [{ sign: 1, count: 2, sides: 6 }, { sign: 1, flat: 3 }]);
  assert.deepEqual(parseExpression('d8-1d4-2'), [
    { sign: 1, count: 1, sides: 8 },
    { sign: -1, count: 1, sides: 4 },
    { sign: -1, flat: 2 },
  ]);
});

test('bad expressions give friendly errors', () => {
  for (const bad of ['', 'banana', '2d', '2d6 3', '0d6', '51d6', '1d1', '1d5000', '2d6++3']) {
    assert.throws(() => parseExpression(bad), RollError, `expected "${bad}" to be rejected`);
  }
  assert.throws(() => parseExpression('50d6+50d6+1d4'), /too many dice/);
});

test('expression totals add dice, flats, and the boon die', () => {
  const r = rollExpression({ expression: '2d6+3', boons: 1 }, seq(4, 5, 2));
  assert.equal(r.expression, '2d6+3');
  assert.deepEqual(r.groups[0].rolls, [4, 5]);
  assert.equal(r.total, 4 + 5 + 3 + 2);
});

test('subtracted dice reduce the total', () => {
  const r = rollExpression({ expression: '1d8-1d4' }, seq(7, 3));
  assert.equal(r.total, 4);
});

test('performRoll: a d20 roll with an attribute and bonus', () => {
  const r = performRoll(
    { type: 'd20', label: 'Strength', modifiers: [{ label: 'Strength', value: 2 }, { label: 'Bonus', value: 1 }] },
    { rand: seq(8), name: 'Thorin' },
  );
  assert.equal(r.total, 11);
  assert.equal(r.name, 'Thorin');
  assert.equal(r.label, 'Strength');
  assert.equal(r.type, 'd20');
});

test('performRoll: rejects unknown (including the old attack/challenge) types and cleans names', () => {
  assert.throws(() => performRoll({ type: 'fireball' }), RollError);
  assert.throws(() => performRoll({ type: 'attack' }), RollError);
  const r = performRoll({ type: 'custom', expression: 'd20' }, { rand: seq(1), name: '  @everyone\n\nhi  ' });
  assert.equal(r.name, '@everyone hi');
});

test('default rand stays in range', () => {
  for (let i = 0; i < 500; i++) {
    const v = defaultRand(20);
    assert.ok(Number.isInteger(v) && v >= 1 && v <= 20);
  }
});
