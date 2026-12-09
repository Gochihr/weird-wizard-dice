// Characters live in the browser's own storage (GitHub Pages has no server to keep them).
// Each player's characters stay on their device; use Settings -> backup to move them around.

import { cleanText, parseExpression, RollError, ROLL_TYPES, makeId, MAX_BOONS_BANES } from './dice.js';

export const ATTRIBUTES = ['strength', 'agility', 'intellect', 'will'];
export const MAX_CHARACTERS = 40;
export const MAX_SHORTCUTS = 24;
export const MAX_HEALTH = 999; // also the cap for damage
export const MAX_ABILITIES = 60;
export const MAX_NOTES = 60;
export const MAX_ITEMS = 100;
export const MAX_QTY = 9999;
export const MAX_STAT_LENGTH = 10;
const DEFAULT_COLOR = '#8e6bd8';

function intIn(value, lo, hi, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, Math.trunc(n)));
}

function cleanShortcut(input) {
  const type = String(input?.type ?? '');
  if (!ROLL_TYPES.includes(type)) throw new RollError('A quick roll has an unknown type.');
  const label = cleanText(input.label, 40);
  if (!label) throw new RollError('Every quick roll needs a name.');
  const shortcut = { id: cleanText(input.id, 40) || makeId(), label, type };
  if (type === 'd20') {
    // An attribute (looked up on the character at roll time) and/or a flat bonus.
    shortcut.attribute = ATTRIBUTES.includes(input.attribute) ? input.attribute : '';
    shortcut.bonus = intIn(input.bonus, -99, 99);
    // Boons and banes saved with the roll (they cancel out when it's rolled).
    shortcut.boons = intIn(input.boons, 0, MAX_BOONS_BANES);
    shortcut.banes = intIn(input.banes, 0, MAX_BOONS_BANES);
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

export function cleanCharacter(input, id = makeId()) {
  const name = cleanText(input?.name, 40);
  if (!name) throw new RollError('Give your character a name.');
  const color = /^#[0-9a-f]{6}$/i.test(input?.color ?? '') ? input.color.toLowerCase() : DEFAULT_COLOR;
  const avatar = String(input?.avatarUrl ?? '').trim();
  const avatarUrl = /^https:\/\/[^\s]{1,280}$/i.test(avatar) ? avatar : '';
  const mods = {};
  for (const a of ATTRIBUTES) mods[a] = intIn(input?.mods?.[a], -20, 20);
  const shortcuts = Array.isArray(input?.shortcuts) ? input.shortcuts.slice(0, MAX_SHORTCUTS).map(cleanShortcut) : [];
  // Health (the maximum) and Damage (taken so far) are tracked separately. 0 health = not set yet.
  const health = intIn(input?.health, 0, MAX_HEALTH);
  const damage = intIn(input?.damage, 0, MAX_HEALTH);
  const abilities = cleanList(input?.abilities, cleanAbility, MAX_ABILITIES);
  const equipment = cleanList(input?.equipment, cleanItem, MAX_ITEMS);
  const notes = cleanList(input?.notes, cleanAbility, MAX_NOTES); // same shape as an ability: title + description
  // Short free-text stats (Size can be a fraction like 1/2, Speed might be "10 (fly 20)"), so no number-only rule.
  const stat = (v) => cleanText(v, MAX_STAT_LENGTH);
  return {
    id, name, color, avatarUrl, mods, health, damage,
    defense: stat(input?.defense), speed: stat(input?.speed), size: stat(input?.size),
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
