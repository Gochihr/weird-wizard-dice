// Characters live in the browser's own storage (GitHub Pages has no server to keep them).
// Each player's characters stay on their device; use Settings -> backup to move them around.

import { cleanText, parseExpression, RollError, ROLL_TYPES, makeId } from './dice.js';
import { SYSTEMS, SYSTEM_IDS, DEFAULT_SYSTEM, DIE_SIDES, SKILLS_5E } from './systems.js';

export const MAX_CHARACTERS = 40;
export const MAX_SHORTCUTS = 24;
export const MAX_HEALTH = 999; // also the cap for damage
export const MAX_ABILITIES = 60;
export const MAX_NOTES = 60;
export const MAX_ITEMS = 100;
export const MAX_QTY = 9999;
export const MAX_STAT_LENGTH = 10;
export const MAX_SLOTS = 9; // spell slots per level
export const MAX_COUNTER = 999; // Power Points and Ammo
const DEFAULT_COLOR = '#8e6bd8';

function intIn(value, lo, hi, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, Math.trunc(n)));
}

/** A Savage Worlds die size (4, 6, 8, 10 or 12), falling back to d6. */
const dieSides = (v, fallback = 6) => (DIE_SIDES.includes(Number(v)) ? Number(v) : fallback);

function cleanShortcut(input, sys) {
  const type = String(input?.type ?? '');
  if (!ROLL_TYPES.includes(type)) throw new RollError('A quick roll has an unknown type.');
  const label = cleanText(input.label, 40);
  if (!label) throw new RollError('Every quick roll needs a name.');
  const shortcut = { id: cleanText(input.id, 40) || makeId(), label, type };
  if (type === 'd20' || type === 'trait') {
    // What to roll (a key from the system's roll menu, looked up on the character at roll time) and/or a flat bonus.
    const pick = String(input.attribute ?? '');
    shortcut.attribute = /^[\w:.-]{1,60}$/.test(pick) ? pick : '';
    shortcut.bonus = intIn(input.bonus, -99, 99);
    // Boons and banes (Advantage and Disadvantage in 5e) saved with the roll; they cancel out when it's rolled.
    const max = sys.bb?.max ?? 0;
    shortcut.boons = intIn(input.boons, 0, max);
    shortcut.banes = intIn(input.banes, 0, max);
    // Optionally roll damage dice together with the d20 (one Discord message for both).
    shortcut.withDamage = input.withDamage === true;
    shortcut.damage = '';
    if (shortcut.withDamage) {
      const damage = cleanText(input.damage, 80);
      try {
        parseExpression(damage);
      } catch (err) {
        throw new RollError(`"${label}": ${err.message.replace(/^Type some dice to roll/, 'Type the damage dice to roll')}`);
      }
      shortcut.damage = damage;
    }
  } else {
    const expression = cleanText(input.expression, 80);
    parseExpression(expression); // throws a friendly RollError if it's no good
    shortcut.expression = expression;
  }
  return shortcut;
}

/** An ability is a title plus a free-text description (line breaks kept). Anything unusable is dropped. */
function cleanAbility(input) {
  const title = cleanText(input?.title, 60);
  if (!title) return null;
  const description = String(input?.description ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 2000);
  return { id: cleanText(input.id, 40) || makeId(), title, description };
}

/** An equipment line is a name (may be blank while it's being typed) and a count. */
function cleanItem(input) {
  if (!input || typeof input !== 'object') return null;
  return { id: cleanText(input.id, 40) || makeId(), name: cleanText(input.name, 60), qty: intIn(input.qty, 0, MAX_QTY, 1) };
}

const cleanList = (list, clean, max) =>
  (Array.isArray(list) ? list : []).slice(0, max).map(clean).filter(Boolean);

/** A list of 5e proficiencies: { 'save:dex': 1, 'skill:stealth': 2 }. Only valid, non-zero entries are kept. */
function cleanProfs(input) {
  const out = {};
  for (const a of SYSTEMS.dnd5e.attrs) {
    if (Number(input?.[`save:${a.key}`]) >= 1) out[`save:${a.key}`] = 1;
  }
  for (const k of SKILLS_5E) {
    const v = intIn(input?.[`skill:${k.key}`], 0, 2);
    if (v) out[`skill:${k.key}`] = v;
  }
  return out;
}

/** Savage Worlds skills: a name and a die. */
function cleanSkill(input) {
  const name = cleanText(input?.name, 30);
  if (!name) return null;
  return { id: cleanText(input.id, 40) || makeId(), name, sides: dieSides(input.sides) };
}

export function cleanCharacter(input, id = makeId()) {
  const name = cleanText(input?.name, 40);
  if (!name) throw new RollError('Give your character a name.');
  const color = /^#[0-9a-f]{6}$/i.test(input?.color ?? '') ? input.color.toLowerCase() : DEFAULT_COLOR;
  const avatar = String(input?.avatarUrl ?? '').trim();
  const avatarUrl = /^https:\/\/[^\s]{1,280}$/i.test(avatar) ? avatar : '';
  // Characters saved before there were several games are Shadow of the Weird Wizard characters.
  const system = SYSTEM_IDS.includes(input?.system) ? input.system : DEFAULT_SYSTEM;
  const sys = SYSTEMS[system];
  const mods = {};
  for (const a of sys.attrs) {
    mods[a.key] = sys.attrKind === 'die' ? dieSides(input?.mods?.[a.key], sys.attrDefault) : intIn(input?.mods?.[a.key], sys.attrMin, sys.attrMax, sys.attrDefault);
  }
  const shortcuts = Array.isArray(input?.shortcuts) ? input.shortcuts.slice(0, MAX_SHORTCUTS).map((s) => cleanShortcut(s, sys)) : [];
  // Health (the maximum) and Damage (taken so far) are tracked separately. 0 health = not set yet.
  const health = intIn(input?.health, 0, MAX_HEALTH);
  const damage = intIn(input?.damage, 0, MAX_HEALTH);
  const abilities = cleanList(input?.abilities, cleanAbility, MAX_ABILITIES);
  const equipment = cleanList(input?.equipment, cleanItem, MAX_ITEMS);
  const notes = cleanList(input?.notes, cleanAbility, MAX_NOTES); // same shape as an ability: title + description
  // Three short free-text stats whose names depend on the game (Defense / Speed / Size, AC / Speed / Hit Dice ...).
  // Size can be a fraction like 1/2 and Speed might be "10 (fly 20)", so there's no number-only rule.
  // Characters saved before there were several games kept them as defense, speed and size.
  const stat = (v) => cleanText(v, MAX_STAT_LENGTH);
  const stats = [input?.stat1 ?? input?.defense, input?.stat2 ?? input?.speed, input?.stat3 ?? input?.size].map(stat);
  const tracks = {
    wounds: intIn(input?.tracks?.wounds, 0, 9),
    fatigue: intIn(input?.tracks?.fatigue, 0, 9),
    bennies: intIn(input?.tracks?.bennies, 0, 99),
  };
  // D&D 5e spell slots: for each spell level 1 to 9, how many slots there are and how many are spent.
  const spellSlots = Array.from({ length: 9 }, (_, i) => {
    const slots = intIn(input?.spellSlots?.[i]?.slots, 0, MAX_SLOTS);
    return { slots, spent: intIn(input?.spellSlots?.[i]?.spent, 0, slots) };
  });
  // Savage Worlds Power Points and Ammo: what's left and the most there can be (0 = no limit set).
  const counter = (v) => {
    const max = intIn(v?.max, 0, MAX_COUNTER);
    return { cur: intIn(v?.cur, 0, max > 0 ? max : MAX_COUNTER), max };
  };
  return {
    id, system, name, color, avatarUrl, mods, health, damage, spellSlots, pp: counter(input?.pp), ammo: counter(input?.ammo),
    stat1: stats[0], stat2: stats[1], stat3: stats[2],
    level: intIn(input?.level, 1, 20, 1),
    castAbility: SYSTEMS.dnd5e.attrs.some((a) => a.key === input?.castAbility) ? input.castAbility : 'int',
    profs: cleanProfs(input?.profs),
    skills: cleanList(input?.skills, cleanSkill, 40),
    wildCard: input?.wildCard !== false,
    tracks,
    abilities, equipment, notes, shortcuts,
  };
}

const validId = (id) => (typeof id === 'string' && /^[\w-]{1,64}$/.test(id) ? id : undefined);

/** localStorage if it works, otherwise a throwaway in-memory stand-in (private windows, blocked storage). */
export function safeStorage() {
  try {
    const s = globalThis.localStorage;
    if (s) {
      s.setItem('__sotww_probe', '1');
      s.removeItem('__sotww_probe');
      return s;
    }
  } catch {
    /* fall through */
  }
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

export function createCharacterStore(storage, key = 'sotww.characters') {
  let characters = [];

  function reload() {
    try {
      const data = JSON.parse(storage.getItem(key) ?? '{}');
      characters = (Array.isArray(data.characters) ? data.characters : []).flatMap((c) => {
        try {
          return [cleanCharacter(c, validId(c?.id))];
        } catch {
          return []; // skip anything corrupt rather than losing everything
        }
      });
    } catch {
      characters = [];
    }
  }

  function save() {
    try {
      storage.setItem(key, JSON.stringify({ characters }));
    } catch {
      throw new RollError('This browser wouldn\'t save your characters (storage is full or blocked).');
    }
  }

  reload();

  return {
    reload,
    list: () => characters,
    get: (id) => characters.find((c) => c.id === id) ?? null,
    create(input) {
      if (characters.length >= MAX_CHARACTERS) throw new RollError('The character list is full.');
      const c = cleanCharacter(input);
      characters.push(c);
      save();
      return c;
    },
    update(id, input) {
      const i = characters.findIndex((c) => c.id === id);
      if (i < 0) return null;
      characters[i] = cleanCharacter(input, id);
      save();
      return characters[i];
    },
    remove(id) {
      const i = characters.findIndex((c) => c.id === id);
      if (i < 0) return false;
      characters.splice(i, 1);
      save();
      return true;
    },
    exportData: () => ({ app: 'sotww-dice', version: 1, characters }),
    /** Merge characters from a backup file's text. Same id = replace, new id = add. */
    importText(text) {
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new RollError('That file isn\'t a character backup.');
      }
      if (!data || data.app !== 'sotww-dice' || !Array.isArray(data.characters)) {
        throw new RollError('That file isn\'t a character backup from this app.');
      }
      let added = 0;
      let updated = 0;
      let skipped = 0;
      for (const raw of data.characters) {
        let c;
        try {
          c = cleanCharacter(raw, validId(raw?.id));
        } catch {
          skipped++;
          continue;
        }
        const i = characters.findIndex((x) => x.id === c.id);
        if (i >= 0) {
          characters[i] = c;
          updated++;
        } else if (characters.length < MAX_CHARACTERS) {
          characters.push(c);
          added++;
        } else {
          skipped++;
        }
      }
      save();
      return { added, updated, skipped };
    },
  };
}

/** The one shared store the page uses. */
export const characterStore = createCharacterStore(safeStorage());
