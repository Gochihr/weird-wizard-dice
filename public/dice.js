// Dice engine for Shadow of the Weird Wizard. Runs in the browser (and in Node for tests).
//
// Rules implemented here:
//   * Core roll: d20 + modifiers (an attribute and/or flat bonuses). There are no target
//     numbers or success/failure verdicts: the DM reads the total. Crits are ignored.
//   * Boons and banes cancel each other one-for-one. If any remain (max 3), roll that
//     many d6, keep only the highest, and add it (boons) or subtract it (banes).
//   * Boons/banes work the same way on damage and custom dice expressions.
//
// Everything takes an injectable `rand(sides) -> 1..sides` so it can be tested.

export const MAX_BOONS_BANES = 3;
export const MAX_DICE_PER_TERM = 50;
export const MAX_DICE_TOTAL = 100;
export const MAX_SIDES = 1000;
export const MAX_MODIFIERS = 6;
export const ROLL_TYPES = ['d20', 'damage', 'custom'];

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

/** d20 + labelled modifiers (+/- the boon/bane die). No target: just the total. */
export function rollD20({ modifiers = [], boons = 0, banes = 0 } = {}, rand = defaultRand) {
  const mods = cleanModifiers(modifiers);
  const modifier = mods.reduce((sum, m) => sum + m.value, 0);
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

/** Roll a dice expression, then add/subtract the boon/bane die if there is one. */
export function rollExpression({ expression, boons = 0, banes = 0 } = {}, rand = defaultRand) {
  const terms = parseExpression(expression);
  const groups = terms.map((t) =>
    t.sides
      ? { sign: t.sign, count: t.count, sides: t.sides, rolls: Array.from({ length: t.count }, () => rand(t.sides)) }
      : { sign: t.sign, flat: t.flat },
  );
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
 * Perform a roll request from the page.
 * request: { type: 'd20' | 'damage' | 'custom', label, name, modifiers, expression, boons, banes,
 *            damage }   (damage: optional dice expression, only used with type 'd20')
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

  if (type === 'd20') {
    const result = {
      ...base,
      ...rollD20({ modifiers: request.modifiers, boons: request.boons, banes: request.banes }, rand),
    };
    // "Roll damage together": the damage dice are rolled in the same breath (no boons/banes on damage).
    if (String(request.damage ?? '').trim()) {
      const { expression, groups, total } = rollExpression({ expression: request.damage }, rand);
      result.damage = { expression, groups, total };
    }
    return result;
  }
  return {
    ...base,
    ...rollExpression({ expression: request.expression, boons: request.boons, banes: request.banes }, rand),
  };
}
