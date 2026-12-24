// The games the app knows about. Each "system" says what a character looks like and how the
// pick-a-trait menu turns into a roll. Pure data and functions, so it can be tested in Node.

export const DIE_SIDES = [4, 6, 8, 10, 12]; // Savage Worlds trait dice
export const SYSTEM_IDS = ['ww', 'dnd5e', 'swade'];
export const DEFAULT_SYSTEM = 'ww';

const sign = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

/* ------------------------------ D&D 5e tables ------------------------------ */

const ABILITIES_5E = [
  { key: 'str', label: 'Strength', short: 'Str' },
  { key: 'dex', label: 'Dexterity', short: 'Dex' },
  { key: 'con', label: 'Constitution', short: 'Con' },
  { key: 'int', label: 'Intelligence', short: 'Int' },
  { key: 'wis', label: 'Wisdom', short: 'Wis' },
  { key: 'cha', label: 'Charisma', short: 'Cha' },
];

export const SKILLS_5E = [
  { key: 'acrobatics', label: 'Acrobatics', ability: 'dex' },
  { key: 'animal', label: 'Animal Handling', ability: 'wis' },
  { key: 'arcana', label: 'Arcana', ability: 'int' },
  { key: 'athletics', label: 'Athletics', ability: 'str' },
  { key: 'deception', label: 'Deception', ability: 'cha' },
  { key: 'history', label: 'History', ability: 'int' },
  { key: 'insight', label: 'Insight', ability: 'wis' },
  { key: 'intimidation', label: 'Intimidation', ability: 'cha' },
  { key: 'investigation', label: 'Investigation', ability: 'int' },
  { key: 'medicine', label: 'Medicine', ability: 'wis' },
  { key: 'nature', label: 'Nature', ability: 'int' },
  { key: 'perception', label: 'Perception', ability: 'wis' },
  { key: 'performance', label: 'Performance', ability: 'cha' },
  { key: 'persuasion', label: 'Persuasion', ability: 'cha' },
  { key: 'religion', label: 'Religion', ability: 'int' },
  { key: 'sleight', label: 'Sleight of Hand', ability: 'dex' },
  { key: 'stealth', label: 'Stealth', ability: 'dex' },
  { key: 'survival', label: 'Survival', ability: 'wis' },
];

/** Ability score -> modifier (10-11 is +0, 12-13 is +1, 8-9 is -1...). */
export const abilityMod = (score) => Math.floor((Number(score) - 10) / 2);

/** Proficiency bonus from character level (+2 at levels 1-4, +3 at 5-8 ... +6 at 17-20). */
export const profBonus = (level) => 2 + Math.floor((Math.min(20, Math.max(1, Math.trunc(Number(level)) || 1)) - 1) / 4);

/* --------------------------- Savage Worlds tables --------------------------- */

const ATTRIBUTES_SW = [
  { key: 'agility', label: 'Agility', short: 'Agi' },
  { key: 'smarts', label: 'Smarts', short: 'Sma' },
  { key: 'spirit', label: 'Spirit', short: 'Spi' },
  { key: 'strength', label: 'Strength', short: 'Str' },
  { key: 'vigor', label: 'Vigor', short: 'Vig' },
];

/** Wound and Fatigue penalties on trait rolls (Savage Worlds: -1 per Wound up to -3, -1 per Fatigue level up to -2). */
export function swadePenalties(tracks = {}) {
  const wounds = Math.min(3, Math.max(0, Number(tracks.wounds) || 0));
  const fatigue = Math.min(2, Math.max(0, Number(tracks.fatigue) || 0));
  return [
    ...(wounds ? [{ label: 'Wounds', value: -wounds }] : []),
    ...(fatigue ? [{ label: 'Fatigue', value: -fatigue }] : []),
  ];
}

/* --------------------------------- systems --------------------------------- */

export const SYSTEMS = {
  ww: {
    id: 'ww',
    name: 'Shadow of the Weird Wizard',
    attrs: [
      { key: 'strength', label: 'Strength', short: 'Str' },
      { key: 'agility', label: 'Agility', short: 'Agi' },
      { key: 'intellect', label: 'Intellect', short: 'Int' },
      { key: 'will', label: 'Will', short: 'Wil' },
    ],
    attrKind: 'mod', attrDefault: 0, attrMin: -20, attrMax: 20, attrHelp: 'Type the modifier for each attribute, like +1 or −1.',
    rollTitle: 'd20 roll',
    rollType: 'd20',
    bb: { boon: 'Boons', bane: 'Banes', noun: ['boon', 'bane'], max: 3, advantage: false },
    crits: false,
    stats: ['Defense', 'Speed', 'Size'],
    tracker: 'health',
    health: { max: 'Health', damage: 'Damage', left: 'Left' },
    titles: { abilities: 'Abilities', equipment: 'Equipment', notes: 'Notes', ability: 'ability', abilities_plural: 'abilities', add: 'Ability' },
    abilityExample: 'Second Wind',
  },
  dnd5e: {
    id: 'dnd5e',
    name: 'D&D 5th Edition',
    attrs: ABILITIES_5E,
    attrKind: 'score', attrDefault: 10, attrMin: 1, attrMax: 30, attrHelp: 'Type the ability score for each (like 14). The modifier is worked out for you.',
    rollTitle: 'd20 roll',
    rollType: 'd20',
    bb: { boon: 'Advantage', bane: 'Disadvantage', noun: ['advantage', 'disadvantage'], max: 1, advantage: true },
    crits: true,
    stats: ['AC', 'Speed', 'Hit Dice'],
    tracker: 'health',
    health: { max: 'Max HP', damage: 'Damage', left: 'HP' },
    titles: { abilities: 'Features & Spells', equipment: 'Equipment', notes: 'Notes', ability: 'feature or spell', abilities_plural: 'features and spells', add: 'Feature or Spell' },
    abilityExample: 'Fireball',
  },
  swade: {
    id: 'swade',
    name: 'Savage Worlds',
    attrs: ATTRIBUTES_SW,
    attrKind: 'die', attrDefault: 6, attrMin: 4, attrMax: 12, attrHelp: 'Pick the die for each attribute.',
    rollTitle: 'Trait roll',
    rollType: 'trait',
    bb: null,
    crits: false,
    stats: ['Parry', 'Toughness', 'Pace'],
    tracker: 'swade',
    health: null,
    titles: { abilities: 'Edges & Powers', equipment: 'Gear', notes: 'Notes', ability: 'edge or power', abilities_plural: 'edges and powers', add: 'Edge or Power' },
    abilityExample: 'Quick',
  },
};

export const systemOf = (id) => SYSTEMS[id] ?? SYSTEMS[DEFAULT_SYSTEM];

/* ---------------------------- the roll picker menu ---------------------------- */

/**
 * What can be rolled: [{ group, options: [{ key, label, detail }] }].
 * `character` is null for someone rolling without a character.
 */
export function targets(systemId, character) {
  const sys = systemOf(systemId);
  if (!character) {
    if (sys.id === 'swade') return [{ group: 'Trait die', options: DIE_SIDES.map((s) => ({ key: `die:${s}`, label: `d${s}`, short: `d${s}`, detail: '' })) }];
    return [];
  }

  if (sys.id === 'ww') {
    return [{ group: '', options: sys.attrs.map((a) => ({ key: a.key, label: a.label, short: a.short, detail: sign(character.mods[a.key] ?? 0) })) }];
  }

  if (sys.id === 'dnd5e') {
    const mod = (k) => abilityMod(character.mods[k] ?? 10);
    const pb = profBonus(character.level);
    const abil = (k) => sys.attrs.find((a) => a.key === k);
    return [
      { group: 'Ability checks', options: sys.attrs.map((a) => ({ key: `check:${a.key}`, label: `${a.label} check`, short: a.short, detail: sign(mod(a.key)) })) },
      {
        group: 'Saving throws',
        options: sys.attrs.map((a) => ({ key: `save:${a.key}`, label: `${a.label} save`, short: a.short, detail: sign(mod(a.key) + (character.profs?.[`save:${a.key}`] ? pb : 0)) })),
      },
      {
        group: 'Skills',
        options: SKILLS_5E.map((s) => ({
          key: `skill:${s.key}`, label: s.label, short: s.label,
          detail: sign(mod(s.ability) + pb * (character.profs?.[`skill:${s.key}`] ?? 0)),
        })),
      },
      {
        group: 'Attacks',
        options: [
          { key: 'attack:str', label: `${abil('str').label} attack`, short: 'Str', detail: sign(mod('str') + pb) },
          { key: 'attack:dex', label: `${abil('dex').label} attack`, short: 'Dex', detail: sign(mod('dex') + pb) },
          { key: 'attack:spell', label: 'Spell attack', short: 'Spell', detail: sign(mod(character.castAbility || 'int') + pb) },
        ],
      },
      { group: 'Other', options: [{ key: 'initiative', label: 'Initiative', short: 'Initiative', detail: sign(mod('dex')) }] },
    ];
  }

  // Savage Worlds
  return [
    { group: 'Attributes', options: sys.attrs.map((a) => ({ key: `attr:${a.key}`, label: a.label, short: a.label, detail: `d${character.mods[a.key] ?? 6}` })) },
    ...(character.skills?.length
      ? [{ group: 'Skills', options: character.skills.map((s) => ({ key: `skill:${s.id}`, label: s.name, short: s.name, detail: `d${s.sides}` })) }]
      : []),
    { group: 'Other', options: [{ key: 'unskilled', label: 'Unskilled', short: 'Unskilled', detail: 'd4 −2' }] },
  ];
}

/**
 * Turn a picked key into the pieces of a roll: { label, modifiers, trait? }.
 * Returns null when the key is unknown (for example a skill that was since deleted).
 */
export function resolveTarget(systemId, character, key) {
  const sys = systemOf(systemId);
  const k = String(key ?? '');

  if (sys.id === 'swade') {
    if (k.startsWith('die:')) {
      const sides = Number(k.slice(4));
      return DIE_SIDES.includes(sides) ? { label: `d${sides}`, modifiers: [], trait: { sides } } : null;
    }
    if (!character) return null;
    if (k === 'unskilled') return { label: 'Unskilled', modifiers: [{ label: 'Unskilled', value: -2 }], trait: { sides: 4 } };
    if (k.startsWith('attr:')) {
      const a = sys.attrs.find((x) => x.key === k.slice(5));
      return a ? { label: a.label, modifiers: [], trait: { sides: character.mods[a.key] ?? 6 } } : null;
    }
    if (k.startsWith('skill:')) {
      const s = character.skills?.find((x) => x.id === k.slice(6));
      return s ? { label: s.name, modifiers: [], trait: { sides: s.sides } } : null;
    }
    return null;
  }

  if (!k) return { label: '', modifiers: [] }; // just a d20
  if (!character) return null;

  if (sys.id === 'ww') {
    const a = sys.attrs.find((x) => x.key === k);
    return a ? { label: a.label, modifiers: [{ label: a.label, value: character.mods[a.key] ?? 0 }] } : null;
  }

  // D&D 5e
  const mod = (ab) => abilityMod(character.mods[ab] ?? 10);
  const pb = profBonus(character.level);
  const abilityName = (ab) => sys.attrs.find((a) => a.key === ab)?.label;
  const [kind, name] = k.split(':');
  const withProf = (ab, label, prof) => ({
    label,
    modifiers: [
      { label: abilityName(ab), value: mod(ab) },
      ...(prof ? [{ label: prof === 2 ? 'Expertise' : 'Proficiency', value: pb * prof }] : []),
    ],
  });
  if (kind === 'check' && abilityName(name)) return withProf(name, `${abilityName(name)} check`, 0);
  if (kind === 'save' && abilityName(name)) return withProf(name, `${abilityName(name)} save`, character.profs?.[k] ? 1 : 0);
  if (kind === 'skill') {
    const s = SKILLS_5E.find((x) => x.key === name);
    return s ? withProf(s.ability, s.label, character.profs?.[k] ?? 0) : null;
  }
  if (kind === 'attack' && (name === 'str' || name === 'dex')) return withProf(name, `${abilityName(name)} attack`, 1);
  if (kind === 'attack' && name === 'spell') return withProf(character.castAbility || 'int', 'Spell attack', 1);
  if (k === 'initiative') return withProf('dex', 'Initiative', 0);
  return null;
}
