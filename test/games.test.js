// D&D 5e and Savage Worlds: the menu of things to roll, and the dice rules behind them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abilityMod, profBonus, targets, resolveTarget, swadePenalties, SYSTEMS } from '../public/systems.js';
import { rollD20, rollTrait, rollExpression, rollAcing, performRoll, damageEffect, RollError } from '../public/dice.js';
import { buildPayload } from '../public/discord.js';
import { cleanCharacter } from '../public/characters.js';

const seq = (...values) => {
  const q = [...values];
  return (sides) => {
    const v = q.shift();
    assert.ok(v !== undefined && v >= 1 && v <= sides, `scripted die problem: ${v} on a d${sides}`);
    return v;
  };
};

/* ------------------------------- D&D 5e ------------------------------- */

const fighter = cleanCharacter({
  system: 'dnd5e', name: 'Brienne', level: 5, castAbility: 'wis',
  mods: { str: 16, dex: 14, con: 14, int: 8, wis: 12, cha: 10 },
  profs: { 'save:str': 1, 'skill:athletics': 1, 'skill:stealth': 2 },
});

test('5e: ability modifiers and proficiency bonus follow the book', () => {
  assert.deepEqual([1, 8, 9, 10, 11, 12, 14, 16, 20, 30].map(abilityMod), [-5, -1, -1, 0, 0, 1, 2, 3, 5, 10]);
  assert.deepEqual([1, 4, 5, 8, 9, 12, 13, 16, 17, 20].map(profBonus), [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
});

test('5e: skills, saves and attacks add the right modifier and proficiency', () => {
  const total = (key) => resolveTarget('dnd5e', fighter, key).modifiers.reduce((n, m) => n + m.value, 0);
  assert.equal(total('check:str'), 3); // 16 -> +3
  assert.equal(total('save:str'), 3 + 3); // proficient, level 5 -> +3
  assert.equal(total('save:dex'), 2); // not proficient
  assert.equal(total('skill:athletics'), 3 + 3);
  assert.equal(total('skill:stealth'), 2 + 6); // expertise doubles the bonus
  assert.equal(total('skill:arcana'), -1); // untrained, 8 -> -1
  assert.equal(total('attack:str'), 3 + 3);
  assert.equal(total('attack:spell'), 1 + 3); // casting ability is Wisdom 12 -> +1
  assert.equal(total('initiative'), 2);

  const stealth = resolveTarget('dnd5e', fighter, 'skill:stealth');
  assert.equal(stealth.label, 'Stealth');
  assert.deepEqual(stealth.modifiers.map((m) => m.label), ['Dexterity', 'Expertise']);
  assert.equal(resolveTarget('dnd5e', fighter, 'skill:nope'), null);
  assert.deepEqual(resolveTarget('dnd5e', fighter, ''), { label: '', modifiers: [] }); // just a d20
});

test('5e: the menu lists everything with the total shown', () => {
  const groups = targets('dnd5e', fighter);
  assert.deepEqual(groups.map((g) => g.group), ['Ability checks', 'Saving throws', 'Skills', 'Attacks', 'Other']);
  assert.equal(groups[2].options.length, 18);
  assert.equal(groups[2].options.find((o) => o.key === 'skill:stealth').detail, '+8');
  assert.deepEqual(targets('dnd5e', null), []); // no character: just a plain d20
});

test('5e: advantage and disadvantage roll two d20s and keep the higher or lower; they cancel', () => {
  const adv = rollD20({ advantage: true, boons: 1, modifiers: [{ label: 'Bonus', value: 2 }] }, seq(7, 15));
  assert.deepEqual([adv.d20, adv.rolled, adv.advantage, adv.total], [15, [7, 15], 'advantage', 17]);
  const dis = rollD20({ advantage: true, banes: 1 }, seq(7, 15));
  assert.deepEqual([dis.d20, dis.advantage], [7, 'disadvantage']);
  const plain = rollD20({ advantage: true, boons: 1, banes: 1 }, seq(9)); // would throw if it rolled a second die
  assert.deepEqual([plain.d20, plain.rolled, plain.advantageCancelled], [9, undefined, true]);
  assert.equal(rollD20({ advantage: true, boons: 3 }, seq(2, 3)).advantage, 'advantage'); // never stacks
});

test('5e: natural 20 is noted and doubles the damage dice; natural 1 is noted', () => {
  const crit = performRoll({ type: 'd20', crits: true, advantage: true, damage: '1d8+3' }, { rand: seq(20, 5, 6), name: 'Ann' });
  assert.equal(crit.natural, 'critical hit');
  assert.equal(crit.damage.critical, true);
  assert.deepEqual(crit.damage.groups[0].rolls, [5, 6]); // 1d8 became 2d8
  assert.equal(crit.damage.total, 5 + 6 + 3);

  const miss = performRoll({ type: 'd20', crits: true, damage: '1d8' }, { rand: seq(1, 4), name: 'Ann' });
  assert.equal(miss.natural, 'natural 1');
  assert.equal(miss.damage.critical, undefined);

  // Other games ignore a natural 20.
  assert.equal(performRoll({ type: 'd20' }, { rand: seq(20), name: 'Ann' }).natural, undefined);
});

/* ---------------------------- Savage Worlds ---------------------------- */

const hero = cleanCharacter({
  system: 'swade', name: 'Hana',
  mods: { agility: 8, smarts: 6, spirit: 6, strength: 5, vigor: 10 }, // 5 is not a die, so it becomes d6
  skills: [{ id: 'fight', name: 'Fighting', sides: 8 }, { id: 'odd', name: 'Odd', sides: 7 }],
});

test('SW: characters keep dice for attributes and skills; bad sizes become d6', () => {
  assert.deepEqual(hero.mods, { agility: 8, smarts: 6, spirit: 6, strength: 6, vigor: 10 });
  assert.deepEqual(hero.skills.map((s) => [s.name, s.sides]), [['Fighting', 8], ['Odd', 6]]);
  assert.equal(hero.wildCard, true);
});

test('SW: the menu lists attributes, skills and Unskilled; picks become a trait die', () => {
  const groups = targets('swade', hero);
  assert.deepEqual(groups.map((g) => g.group), ['Attributes', 'Skills', 'Other']);
  assert.deepEqual(resolveTarget('swade', hero, 'attr:agility'), { label: 'Agility', modifiers: [], trait: { sides: 8 } });
  assert.deepEqual(resolveTarget('swade', hero, 'skill:fight').trait, { sides: 8 });
  assert.deepEqual(resolveTarget('swade', hero, 'unskilled'), { label: 'Unskilled', modifiers: [{ label: 'Unskilled', value: -2 }], trait: { sides: 4 } });
  assert.equal(resolveTarget('swade', hero, 'skill:gone'), null);
  assert.equal(resolveTarget('swade', hero, ''), null);
  assert.deepEqual(resolveTarget('swade', null, 'die:10').trait, { sides: 10 }); // no character
  assert.equal(targets('swade', null)[0].options.length, 5);
});

test('SW: wound and fatigue penalties', () => {
  assert.deepEqual(swadePenalties({ wounds: 0, fatigue: 0 }), []);
  assert.deepEqual(swadePenalties({ wounds: 2, fatigue: 1 }), [{ label: 'Wounds', value: -2 }, { label: 'Fatigue', value: -1 }]);
  assert.deepEqual(swadePenalties({ wounds: 7, fatigue: 5 }), [{ label: 'Wounds', value: -3 }, { label: 'Fatigue', value: -2 }]); // capped
});

test('SW: dice ace, rolling again on a maximum', () => {
  assert.deepEqual(rollAcing(6, seq(6, 6, 2)), [6, 6, 2]);
  assert.deepEqual(rollAcing(8, seq(5)), [5]);
  assert.equal(rollAcing(4, () => 4).length, 12); // never loops forever
});

test('SW: trait roll keeps the higher of the trait die and the Wild Die, then adds modifiers', () => {
  const r = rollTrait({ sides: 8, modifiers: [{ label: 'Bonus', value: 2 }] }, seq(3, 5)); // trait 3, wild 5
  assert.deepEqual([r.kept, r.total, r.outcome, r.target], ['wild', 7, 'success', 4]);
  const t = rollTrait({ sides: 8 }, seq(5, 5)); // tie goes to the trait die
  assert.equal(t.kept, 'trait');
  const noWild = rollTrait({ sides: 6, wild: false }, seq(4));
  assert.deepEqual([noWild.wild, noWild.total], [null, 4]);
  assert.throws(() => rollTrait({ sides: 7 }, seq(1)), RollError);
});

test('SW: aces add up on the trait die and the Wild Die', () => {
  const r = rollTrait({ sides: 8 }, seq(8, 8, 3, 2)); // trait 8+8+3 = 19, wild 2
  assert.deepEqual([r.trait.rolls, r.trait.total, r.kept, r.total], [[8, 8, 3], 19, 'trait', 19]);
  const w = rollTrait({ sides: 4 }, seq(2, 6, 6, 1)); // trait 2, wild 6+6+1 = 13
  assert.deepEqual([w.wild.rolls, w.kept, w.total], [[6, 6, 1], 'wild', 13]);
});

test('SW: success and raises against a target number; snake eyes is a critical failure', () => {
  const outcome = (rolls, extra = {}) => {
    const r = rollTrait({ sides: 6, target: 4, ...extra }, seq(...rolls));
    return [r.total, r.outcome, r.raises];
  };
  assert.deepEqual(outcome([2, 3]), [3, 'failure', 0]);
  assert.deepEqual(outcome([4, 1]), [4, 'success', 0]);
  assert.deepEqual(outcome([5, 2]), [5, 'success', 0]); // 1 over is not a raise yet
  assert.deepEqual(outcome([6, 1, 2]), [7, 'success', 0]); // 6 aces and adds the 1; 3 over is not yet a raise
  assert.deepEqual(outcome([6, 2, 1]), [8, 'raise', 1]); // 8 is 4 over
  assert.deepEqual(outcome([6, 3, 2]), [9, 'raise', 1]);
  assert.deepEqual(outcome([6, 6, 6, 2, 2]), [20, 'raise', 4]);
  assert.deepEqual(outcome([1, 1]), [1, 'critical failure', 0]);
  // Modifiers can't save a critical failure, and a one with a Wild Die that isn't also a one is fine.
  assert.equal(rollTrait({ sides: 6, target: 4, modifiers: [{ label: 'Bonus', value: 9 }] }, seq(1, 1)).outcome, 'critical failure');
  assert.equal(rollTrait({ sides: 6, target: 4 }, seq(1, 4)).outcome, 'success');
  // No target number given means 4.
  const plain = rollTrait({ sides: 6 }, seq(2, 3));
  assert.deepEqual([plain.target, plain.outcome], [4, 'failure']);
  assert.equal(rollTrait({ sides: 6, target: '' }, seq(4, 1)).outcome, 'success');
  assert.equal(rollTrait({ sides: 6, target: 8 }, seq(4, 1)).outcome, 'failure'); // an explicit target still wins
  // Extras (no Wild Die) cannot roll snake eyes.
  assert.equal(rollTrait({ sides: 6, wild: false, target: 4 }, seq(1)).outcome, 'failure');
});

test('SW: damage dice ace', () => {
  const r = rollExpression({ expression: '2d6+2', explode: true }, seq(6, 3, 4));
  assert.deepEqual(r.groups[0].rolls, [6, 3, 4]);
  assert.equal(r.groups[0].aced, true);
  assert.equal(r.total, 6 + 3 + 4 + 2);
  assert.equal(rollExpression({ expression: '1d6' }, seq(6)).groups[0].aced, undefined); // plain dice don't ace
});

test('SW: a trait roll with damage together rolls both, aced damage included', () => {
  const r = performRoll(
    { type: 'trait', label: 'Fighting', trait: { sides: 8 }, modifiers: [{ label: 'Wounds', value: -1 }], target: 4, damage: 'd8+d6', explodeDamage: true },
    { rand: seq(5, 3, 8, 2, 4), name: 'Hana' },
  );
  assert.equal(r.total, 5 - 1);
  assert.deepEqual(r.damage.groups[0].rolls, [8, 2]);
  assert.equal(r.damage.total, 10 + 4);
});

/* ------------------------------ Discord text ------------------------------ */

test('Discord: a trait roll shows both dice, the verdict and the target', () => {
  const r = performRoll(
    { type: 'trait', label: 'Fighting', trait: { sides: 8 }, modifiers: [{ label: 'Bonus', value: 2 }], target: 4 },
    { rand: seq(8, 3, 2), name: 'Hana' },
  );
  const p = buildPayload(r);
  assert.equal(p.embeds[0].title, 'Trait · Fighting');
  assert.match(p.embeds[0].description, /^# 13\n/); // 8+3 = 11, +2
  assert.match(p.embeds[0].description, /Trait d8 \*\*11\*\* \(8\+3\) · Wild d6 ~~2~~ \+ \*\*2\*\* Bonus/);
  assert.match(p.embeds[0].description, /\*\*Success with 2 raises \(target 4\)\*\*/);
  const crit = buildPayload(performRoll({ type: 'trait', trait: { sides: 6 }, target: 4 }, { rand: seq(1, 1), name: 'Hana' }));
  assert.match(crit.embeds[0].description, /\*\*Critical failure!\*\*/);
});

test('Discord: advantage shows both d20s and a critical hit is announced with the doubled damage', () => {
  const adv = performRoll({ type: 'd20', advantage: true, boons: 1, crits: true }, { rand: seq(4, 17), name: 'Ann' });
  assert.match(buildPayload(adv).embeds[0].description, /d20 \*\*17\*\* \(rolled 4 and 17, advantage\)/);

  const crit = performRoll({ type: 'd20', label: 'Greatsword', crits: true, damage: '2d6+3' }, { rand: seq(20, 1, 2, 3, 4), name: 'Ann' });
  const text = buildPayload(crit).embeds[0].description;
  assert.match(text, /^# To Hit 20\n/);
  assert.match(text, /Natural 20 — critical hit!/);
  assert.match(text, /### Damage 13 \(critical hit: dice doubled\)\n4d6 \[1, 2, 3, 4\] \+ 3/);
  assert.equal(buildPayload(crit).embeds[0].title, 'Greatsword · d20 + Damage');
});

test('systems list', () => {
  assert.deepEqual(Object.keys(SYSTEMS), ['ww', 'dnd5e', 'swade']);
  assert.ok(Object.values(SYSTEMS).every((s) => s.name && s.stats.length === 3 && s.attrs.length >= 4));
});

test('SW: damage against Toughness: Shaken at Toughness, a Wound for every 4 over', () => {
  const fx = (total, t) => damageEffect(total, t);
  assert.equal(fx(9, null), null);
  assert.equal(fx(9, ''), null);
  assert.deepEqual(fx(5, 6), { toughness: 6, effect: 'no effect', wounds: 0 });
  assert.deepEqual(fx(6, 6), { toughness: 6, effect: 'shaken', wounds: 0 });
  assert.deepEqual(fx(9, 6), { toughness: 6, effect: 'shaken', wounds: 0 });
  assert.deepEqual(fx(10, 6), { toughness: 6, effect: 'wounds', wounds: 1 });
  assert.deepEqual(fx(14, 6), { toughness: 6, effect: 'wounds', wounds: 2 });
  assert.equal(fx(30, 6).wounds, 6);
});

test('SW: a damage roll reports its Wounds when Toughness is given, and so does damage rolled together', () => {
  // 2d6+2 with aces: the first die rolls 6 then 3, the second 2, so 6+3+2+2 = 13 against Toughness 6.
  const r = performRoll({ type: 'damage', expression: '2d6+2', toughness: 6, explodeDamage: true }, { rand: seq(6, 3, 2), name: 'Hana' });
  assert.deepEqual([r.total, r.effect, r.wounds, r.toughness], [13, 'wounds', 1, 6]);
  assert.equal(performRoll({ type: 'damage', expression: '1d6' }, { rand: seq(4), name: 'Hana' }).effect, undefined); // no Toughness, no verdict

  const together = performRoll(
    { type: 'trait', trait: { sides: 8 }, damage: 'd8', explodeDamage: true, toughness: 4 },
    { rand: seq(5, 3, 5), name: 'Hana' }, // trait 5, wild 3, damage 5 -> exactly Toughness
  );
  assert.deepEqual([together.damage.total, together.damage.effect], [5, 'shaken']);
});

test('Discord: Toughness results are spelled out', () => {
  const dmg = performRoll({ type: 'damage', expression: '2d6+2', toughness: 6, explodeDamage: true }, { rand: seq(6, 3, 2), name: 'Hana' });
  assert.match(buildPayload(dmg).embeds[0].description, /\*\*1 Wound \(Toughness 6\)\*\*/);
  const miss = performRoll({ type: 'damage', expression: '1d6', toughness: 6 }, { rand: seq(3), name: 'Hana' });
  assert.match(buildPayload(miss).embeds[0].description, /\*\*No effect \(Toughness 6\)\*\*/);
  const hit = performRoll({ type: 'trait', label: 'Fighting', trait: { sides: 8 }, damage: 'd8', toughness: 4 }, { rand: seq(5, 3, 5), name: 'Hana' });
  assert.match(buildPayload(hit).embeds[0].description, /### Damage 5\n.*\n\*\*Shaken \(Toughness 4\)\*\*/);
});
