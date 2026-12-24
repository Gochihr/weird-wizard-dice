// Dice engine for the tabletop systems the app supports. Runs in the browser (and in Node for tests).
//
// Rules implemented here:
//   * Shadow of the Weird Wizard: d20 + modifiers. No target numbers or crits: the DM reads the
//     total. Boons and banes cancel one-for-one; if any remain (max 3), roll that many d6, keep
//     only the highest, and add it (boons) or subtract it (banes).
//   * D&D 5e: d20 + modifiers, where "boons" are Advantage and "banes" are Disadvantage (roll two
//     d20s, keep the higher or lower; they cancel and never stack). A natural 20 or 1 is noted, and
//     a natural 20 doubles the damage dice when damage is rolled together with the attack.
//   * Savage Worlds: a trait die plus a d6 Wild Die (keep the higher), both "acing" (a maximum roll
//     is rolled again and added), plus modifiers. An optional target number gives success/raises,
//     and snake eyes on the first rolls is a critical failure. Damage dice ace too.
//
// Everything takes an injectable `rand(sides) -> 1..sides` so it can be tested.

import { DIE_SIDES } from './systems.js';

export const MAX_BOONS_BANES = 3;
export const MAX_DICE_PER_TERM = 50;
export const MAX_DICE_TOTAL = 100;
export const MAX_SIDES = 1000;
export const MAX_MODIFIERS = 6;
export const ROLL_TYPES = ['d20', 'trait', 'damage', 'custom'];
export const MAX_ACES = 12; // a die can ace at most this many times in a row
export const DEFAULT_TARGET = 4; // Savage Worlds target number when none is given

export class RollError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RollError';
  }
}

/** Unbiased random integer 1..sides from the browser's cryptographic generator. */
export function defaultRand(sides) {
  const limit = Math.floor(0x100000000 / sides) * sides; // reject the biased tail
  const buf = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return (buf[0] % sides) + 1;
}

/** Random 32-character id (works on plain-http pages too, unlike crypto.randomUUID). */
export function makeId() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function clampInt(value, lo, hi, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, Math.trunc(n)));
}

export function cleanText(value, max = 60) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** [{ label: 'Strength', value: 2 }, { label: 'Bonus', value: -1 }] -> cleaned copy. */
export function cleanModifiers(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_MODIFIERS).map((m) => ({
    label: cleanText(m?.label, 24),
    value: clampInt(m?.value, -99, 99),
  }));
}

/** Cancel boons against banes. Returns what's left over. */
export function resolveBoonsBanes(boons = 0, banes = 0) {
  const b = clampInt(boons, 0, MAX_BOONS_BANES);
  const n = clampInt(banes, 0, MAX_BOONS_BANES);
  const net = b - n;
  return {
    boons: b,
    banes: n,
    net,
    kind: net > 0 ? 'boon' : net < 0 ? 'bane' : null,
    count: Math.abs(net),
  };
}

/** Roll the d6s for whatever boons/banes remain after cancelling; keep the highest. */
export function rollBoonsBanes(resolved, rand = defaultRand) {
  if (!resolved.kind) return null;
  const dice = Array.from({ length: resolved.count }, () => rand(6));
  const kept = Math.max(...dice);
  return {
    kind: resolved.kind,
    dice,
    kept,
    value: resolved.kind === 'boon' ? kept : -kept,
  };
}

/** Roll a die and, while it shows its maximum, roll again and add ("acing"). Returns every roll made. */
export function rollAcing(sides, rand = defaultRand) {
  const rolls = [];
  let r;
  do {
    r = rand(sides);
    rolls.push(r);
  } while (r === sides && rolls.length < MAX_ACES);
  return rolls;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

/**
 * d20 + labelled modifiers (+/- the boon/bane die). No target: just the total.
 * With `advantage: true` the boons count as Advantage and the banes as Disadvantage instead:
 * roll two d20s and keep the higher (or lower). They cancel and never stack.
 */
export function rollD20({ modifiers = [], boons = 0, banes = 0, advantage = false } = {}, rand = defaultRand) {
  const mods = cleanModifiers(modifiers);
  const modifier = mods.reduce((sum, m) => sum + m.value, 0);
  if (advantage) {
    const net = clampInt(boons, 0, MAX_BOONS_BANES) - clampInt(banes, 0, MAX_BOONS_BANES);
    const first = rand(20);
    const rolled = net === 0 ? [first] : [first, rand(20)];
    const d20 = net > 0 ? Math.max(...rolled) : net < 0 ? Math.min(...rolled) : first;
    return {
      d20,
      modifiers: mods,
      modifier,
      boons: 0,
      banes: 0,
      boonBane: null,
      ...(net === 0 ? {} : { rolled, advantage: net > 0 ? 'advantage' : 'disadvantage' }),
      ...(boons > 0 && banes > 0 ? { advantageCancelled: true } : {}),
      total: d20 + modifier,
    };
  }
  const resolved = resolveBoonsBanes(boons, banes);
  const d20 = rand(20);
  const boonBane = rollBoonsBanes(resolved, rand);
  return {
    d20,
    modifiers: mods,
    modifier,
    boons: resolved.boons,
    banes: resolved.banes,
    boonBane,
    total: d20 + modifier + (boonBane ? boonBane.value : 0),
  };
}

/** Parse "2d6+3", "d8 + 1d6 - 1", "5" ... into terms. Throws RollError with a friendly message. */
export function parseExpression(expression) {
  const raw = String(expression ?? '');
  const src = raw.replace(/\s+/g, '').toLowerCase();
  if (!src) throw new RollError('Type some dice to roll, like 1d8+2.');
  if (src.length > 80) throw new RollError('That dice expression is too long.');
  // "2d6 3" would otherwise collapse into "2d63"; make people be explicit.
  if (/\d\s+\d/.test(raw)) {
    throw new RollError(`I couldn't read "${cleanText(raw, 40)}". Try something like 2d6+3.`);
  }

  const re = /([+-]?)(?:(\d*)d(\d+)|(\d+))/y;
  const terms = [];
  let pos = 0;
  let totalDice = 0;
  while (pos < src.length) {
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m || (pos > 0 && !m[1])) {
      throw new RollError(`I couldn't read "${cleanText(raw, 40)}". Try something like 2d6+3.`);
    }
    pos = re.lastIndex;
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3] !== undefined) {
      const count = m[2] === '' ? 1 : Number(m[2]);
      const sides = Number(m[3]);
      if (count < 1 || count > MAX_DICE_PER_TERM) {
        throw new RollError(`You can roll between 1 and ${MAX_DICE_PER_TERM} dice at a time.`);
      }
      if (sides < 2 || sides > MAX_SIDES) {
        throw new RollError(`Dice need between 2 and ${MAX_SIDES} sides.`);
      }
      totalDice += count;
      if (totalDice > MAX_DICE_TOTAL) {
        throw new RollError(`That's too many dice (max ${MAX_DICE_TOTAL}).`);
      }
      terms.push({ sign, count, sides });
    } else {
      const flat = Number(m[4]);
      if (flat > 9999) throw new RollError('That number is too big.');
      terms.push({ sign, flat });
    }
  }
  return terms;
}

function formatTerms(terms) {
  return terms
    .map((t, i) => {
      const body = t.sides ? `${t.count}d${t.sides}` : String(t.flat);
      if (i === 0) return t.sign < 0 ? `-${body}` : body;
      return `${t.sign < 0 ? '-' : '+'}${body}`;
    })
    .join('');
}

/**
 * Roll a dice expression, then add/subtract the boon/bane die if there is one.
 * `explode`: every die aces (Savage Worlds damage). `doubleDice`: roll twice as many dice (a 5e critical hit).
 */
export function rollExpression({ expression, boons = 0, banes = 0, explode = false, doubleDice = false } = {}, rand = defaultRand) {
  const terms = parseExpression(expression);
  const groups = terms.map((t) => {
    if (!t.sides) return { sign: t.sign, flat: t.flat };
    const count = doubleDice ? t.count * 2 : t.count;
    const rolls = [];
    for (let i = 0; i < count; i++) {
      if (explode) rolls.push(...rollAcing(t.sides, rand));
      else rolls.push(rand(t.sides));
    }
    return { sign: t.sign, count, sides: t.sides, rolls, ...(rolls.length > count ? { aced: true } : {}) };
  });
  const subtotal = groups.reduce(
    (sum, g) => sum + g.sign * (g.rolls ? g.rolls.reduce((a, b) => a + b, 0) : g.flat),
    0,
  );
  const resolved = resolveBoonsBanes(boons, banes);
  const boonBane = rollBoonsBanes(resolved, rand);
  return {
    expression: formatTerms(terms),
    groups,
    boons: resolved.boons,
    banes: resolved.banes,
    boonBane,
    total: subtotal + (boonBane ? boonBane.value : 0),
  };
}

/**
 * Savage Worlds trait roll: the trait die and (for Wild Cards) a d6 Wild Die, both acing. Keep the
 * higher, add the modifiers. With a target number: success, and a raise for every 4 over it.
 */
export function rollTrait({ sides, wild = true, modifiers = [], target = null } = {}, rand = defaultRand) {
  const s = Number(sides);
  if (!DIE_SIDES.includes(s)) throw new RollError('Pick a trait to roll first.');
  const mods = cleanModifiers(modifiers);
  const modifier = mods.reduce((total, m) => total + m.value, 0);
  const traitRolls = rollAcing(s, rand);
  const wildRolls = wild ? rollAcing(6, rand) : null;
  const traitTotal = sum(traitRolls);
  const wildTotal = wildRolls ? sum(wildRolls) : 0;
  const kept = wildRolls && wildTotal > traitTotal ? 'wild' : 'trait';
  const total = (kept === 'wild' ? wildTotal : traitTotal) + modifier;
  const criticalFailure = Boolean(wildRolls) && traitRolls[0] === 1 && wildRolls[0] === 1;

  // No target number given means the usual 4.
  const tn = target === null || target === '' || target === undefined ? DEFAULT_TARGET : clampInt(target, 1, 99, DEFAULT_TARGET);
  let outcome;
  let raises = 0;
  if (criticalFailure) {
    outcome = 'critical failure';
  } else {
    raises = total >= tn ? Math.floor((total - tn) / 4) : 0;
    outcome = total < tn ? 'failure' : raises > 0 ? 'raise' : 'success';
  }
  return {
    trait: { sides: s, rolls: traitRolls, total: traitTotal },
    wild: wildRolls ? { sides: 6, rolls: wildRolls, total: wildTotal } : null,
    kept,
    modifiers: mods,
    modifier,
    total,
    target: tn,
    outcome,
    raises,
  };
}

/**
 * Savage Worlds: what a damage total does to a target with this Toughness (null if none was given).
 * Damage that equals or beats Toughness leaves the target Shaken; every full 4 over it is a Wound.
 */
export function damageEffect(total, toughness) {
  if (toughness === null || toughness === undefined || toughness === '') return null;
  const t = clampInt(toughness, 1, 99, null);
  if (t === null) return null;
  if (total < t) return { toughness: t, effect: 'no effect', wounds: 0 };
  const wounds = Math.floor((total - t) / 4);
  return { toughness: t, effect: wounds > 0 ? 'wounds' : 'shaken', wounds };
}

/** The damage rolled together with an attack. Returns just what's needed to show it. */
function rollTogetherDamage(request, rand, { explode = false, doubleDice = false } = {}) {
  const expr = String(request.damage ?? '').trim();
  if (!expr) return null;
  const { expression, groups, total } = rollExpression({ expression: expr, explode, doubleDice }, rand);
  return { expression, groups, total, ...(doubleDice ? { critical: true } : {}), ...damageEffect(total, request.toughness) };
}

/**
 * Perform a roll request from the page.
 * request: { type: 'd20' | 'trait' | 'damage' | 'custom', label, name, modifiers, expression, boons, banes,
 *            advantage, crits, trait: { sides }, wild, target, damage, explodeDamage, toughness }
 *   advantage: d20 only. Treat boons/banes as Advantage/Disadvantage.
 *   crits:     d20 only. Note a natural 20 / 1, and double the damage dice on a natural 20.
 *   damage:    optional dice expression rolled together with a d20 or trait roll.
 *   explodeDamage: damage dice ace (Savage Worlds), for damage rolls and damage rolled together.
 *   toughness: Savage Worlds target Toughness; damage is then reported as no effect, Shaken, or N Wounds.
 * Returns a plain, JSON-friendly result object.
 */
export function performRoll(request = {}, { rand = defaultRand, name } = {}) {
  const type = String(request.type ?? '');
  if (!ROLL_TYPES.includes(type)) throw new RollError('Pick a type of roll first.');

  const base = {
    id: makeId(),
    at: new Date().toISOString(),
    type,
    name: cleanText(name ?? request.name, 40) || 'Someone',
    label: cleanText(request.label, 60),
  };
  const explode = request.explodeDamage === true;

  if (type === 'd20') {
    const result = {
      ...base,
      ...rollD20({ modifiers: request.modifiers, boons: request.boons, banes: request.banes, advantage: request.advantage === true }, rand),
    };
    if (request.crits === true && result.d20 === 20) result.natural = 'critical hit';
    if (request.crits === true && result.d20 === 1) result.natural = 'natural 1';
    // "Roll damage together": rolled in the same breath (no boons/banes on damage). A 5e natural 20 doubles the dice.
    const damage = rollTogetherDamage(request, rand, { explode, doubleDice: result.natural === 'critical hit' });
    if (damage) result.damage = damage;
    return result;
  }
  if (type === 'trait') {
    const result = {
      ...base,
      ...rollTrait({ sides: request.trait?.sides, wild: request.wild !== false, modifiers: request.modifiers, target: request.target }, rand),
    };
    const damage = rollTogetherDamage(request, rand, { explode });
    if (damage) result.damage = damage;
    return result;
  }
  const result = {
    ...base,
    ...rollExpression({ expression: request.expression, boons: request.boons, banes: request.banes, explode }, rand),
  };
  // Savage Worlds: a damage roll against a known Toughness says how many Wounds it causes.
  if (type === 'damage') Object.assign(result, damageEffect(result.total, request.toughness));
  return result;
}
