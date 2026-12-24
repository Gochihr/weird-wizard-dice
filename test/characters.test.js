import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterStore, cleanCharacter, safeStorage, MAX_CHARACTERS, MAX_HEALTH } from '../public/characters.js';
import { RollError } from '../public/dice.js';

/** Minimal stand-in for localStorage. */
const fakeStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
};

test('create, validate, update and delete', () => {
  const store = createCharacterStore(fakeStorage());
  assert.deepEqual(store.list(), []);
  assert.throws(() => store.create({ name: '   ' }), RollError);

  const c = store.create({
    name: 'Thorin', color: '#AA3300', mods: { strength: 2, agility: '-1', will: 'abc' },
    shortcuts: [
      { label: 'Axe', type: 'damage', expression: '1d8+2' },
      { label: 'Sneak', type: 'd20', attribute: 'agility', bonus: '2' },
      { label: 'Odd', type: 'd20', attribute: '<b>luck</b>', bonus: 'abc' }, // not a usable key
    ],
  });
  assert.equal(c.color, '#aa3300');
  assert.deepEqual(c.mods, { strength: 2, agility: -1, intellect: 0, will: 0 });
  assert.deepEqual(
    c.shortcuts.slice(1).map(({ type, attribute, bonus }) => ({ type, attribute, bonus })),
    [{ type: 'd20', attribute: 'agility', bonus: 2 }, { type: 'd20', attribute: '', bonus: 0 }],
  );

  assert.throws(() => store.update(c.id, { ...c, shortcuts: [{ label: 'x', type: 'damage', expression: 'nope' }] }), RollError);
  assert.throws(() => store.update(c.id, { ...c, shortcuts: [{ label: 'x', type: 'attack' }] }), RollError);

  const updated = store.update(c.id, { ...c, name: 'Thorin II' });
  assert.equal(updated.name, 'Thorin II');
  assert.equal(updated.id, c.id);
  assert.equal(store.update('missing', c), null);

  assert.equal(store.remove(c.id), true);
  assert.equal(store.remove(c.id), false);
});

test('quick d20 rolls can carry boons and banes (capped at 3); other types ignore them', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({
    name: 'Thorin',
    shortcuts: [
      { label: 'Sneak', type: 'd20', attribute: 'agility', boons: '2', banes: 1 },
      { label: 'Wild', type: 'd20', boons: 9, banes: -4 },
      { label: 'Old', type: 'd20', attribute: 'will' },
      { label: 'Axe', type: 'damage', expression: '1d8', boons: 2 },
    ],
  });
  const [sneak, wild, old, axe] = c.shortcuts;
  assert.deepEqual([sneak.boons, sneak.banes], [2, 1]);
  assert.deepEqual([wild.boons, wild.banes], [3, 0]);
  assert.deepEqual([old.boons, old.banes], [0, 0]); // quick rolls saved before this feature
  assert.equal('boons' in axe, false);

  // They survive an edit and a backup.
  const again = store.update(c.id, { ...c, name: 'Thorin II' });
  assert.deepEqual([again.shortcuts[0].boons, again.shortcuts[0].banes], [2, 1]);
  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(store.exportData()));
  assert.deepEqual([b.list()[0].shortcuts[0].boons, b.list()[0].shortcuts[0].banes], [2, 1]);
});

test('the three stat boxes are short text, cleaned, and survive edits and backups', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({ name: 'Thorin', stat1: ' 12 ', stat2: 10, stat3: '1/2' });
  assert.deepEqual([c.stat1, c.stat2, c.stat3], ['12', '10', '1/2']);

  const long = store.create({ name: 'Long', stat1: 'x'.repeat(40), stat3: null });
  assert.equal(long.stat1.length, 10);
  assert.deepEqual([long.stat2, long.stat3], ['', '']);
  assert.deepEqual([store.create({ name: 'Old' }).stat1, store.create({ name: 'Old2' }).stat3], ['', '']);

  // Characters saved when the boxes were called Defense / Speed / Size are carried over.
  const legacy = store.create({ name: 'Legacy', defense: '14', speed: '30', size: '1' });
  assert.deepEqual([legacy.stat1, legacy.stat2, legacy.stat3], ['14', '30', '1']);

  const again = store.update(c.id, { ...c, health: 15 });
  assert.deepEqual([again.stat1, again.stat2, again.stat3], ['12', '10', '1/2']);
  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(store.exportData()));
  assert.deepEqual([b.get(c.id).stat1, b.get(c.id).stat3], ['12', '1/2']);
});

test('abilities: title and description are cleaned, line breaks kept, unusable ones dropped', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({
    name: 'Thorin',
    abilities: [
      { title: '  Second   Wind ', description: ' Heal 1d6.\r\nOnce a day.  ' },
      { title: '   ', description: 'no title' },
      { title: 'No text' },
      'junk',
      null,
      { title: 'x'.repeat(100), description: 'y'.repeat(5000) },
    ],
  });
  assert.equal(c.abilities.length, 3);
  assert.deepEqual([c.abilities[0].title, c.abilities[0].description], ['Second Wind', 'Heal 1d6.\nOnce a day.']);
  assert.equal(c.abilities[1].description, '');
  assert.equal(c.abilities[2].title.length, 60);
  assert.equal(c.abilities[2].description.length, 2000);
  assert.ok(c.abilities.every((a) => /^[\w-]{1,40}$/.test(a.id)));

  // Ids stay put across edits; characters saved before this feature have none.
  const again = store.update(c.id, { ...c, name: 'Thorin II' });
  assert.deepEqual(again.abilities.map((a) => a.id), c.abilities.map((a) => a.id));
  assert.deepEqual(store.create({ name: 'Old' }).abilities, []);
});

test('notes work like abilities: title and description, cleaned, kept, and backed up', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({
    name: 'Thorin',
    abilities: [{ title: 'Climb', description: 'Up walls.' }],
    notes: [{ title: ' Innkeeper ', description: 'Owes me\r\na favour.' }, { title: '' }, 'junk', { title: 'Map', description: '' }],
  });
  assert.deepEqual(c.notes.map((n) => [n.title, n.description]), [['Innkeeper', 'Owes me\na favour.'], ['Map', '']]);
  assert.deepEqual(c.abilities.map((a) => a.title), ['Climb']); // the two lists are separate
  assert.deepEqual(store.create({ name: 'Old' }).notes, []);

  const again = store.update(c.id, { ...c, name: 'Thorin II' });
  assert.deepEqual(again.notes.map((n) => n.id), c.notes.map((n) => n.id));
  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(store.exportData()));
  assert.equal(b.get(c.id).notes[0].title, 'Innkeeper');
});

test('equipment: names and counts are cleaned and capped; blank lines are allowed', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({
    name: 'Thorin',
    equipment: [
      { name: ' Rope ', qty: '3' },
      { name: '', qty: 1 },
      { name: 'Torch', qty: 0 },
      { name: 'Junk', qty: 'lots' },
      { name: 'Gold', qty: 999999 },
      { name: 'Neg', qty: -4 },
      7,
    ],
  });
  assert.deepEqual(c.equipment.map(({ name, qty }) => [name, qty]), [
    ['Rope', 3], ['', 1], ['Torch', 0], ['Junk', 1], ['Gold', 9999], ['Neg', 0],
  ]);
  assert.deepEqual(store.create({ name: 'Old' }).equipment, []);

  // Both lists travel in a backup.
  const withAbility = store.update(c.id, { ...c, abilities: [{ title: 'Climb', description: 'Up walls.' }] });
  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(store.exportData()));
  assert.equal(b.get(withAbility.id).equipment.length, 6);
  assert.equal(b.get(withAbility.id).abilities[0].title, 'Climb');
});

test('a quick d20 roll can also roll damage together', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({
    name: 'Thorin',
    shortcuts: [
      { label: 'Axe attack', type: 'd20', attribute: 'strength', withDamage: true, damage: ' 1d8+2 ' },
      { label: 'Unchecked', type: 'd20', withDamage: false, damage: '1d6' },
      { label: 'Old', type: 'd20' },
      { label: 'Plain damage', type: 'damage', expression: '1d6', withDamage: true, damage: '1d4' },
    ],
  });
  const [axe, off, old, plain] = c.shortcuts;
  assert.deepEqual([axe.withDamage, axe.damage], [true, '1d8+2']);
  assert.deepEqual([off.withDamage, off.damage], [false, '']); // the dice are dropped while unchecked
  assert.deepEqual([old.withDamage, old.damage], [false, '']);
  assert.equal('withDamage' in plain, false);

  // Ticked but empty or unreadable dice give a friendly error naming the roll.
  assert.throws(() => store.update(c.id, { ...c, shortcuts: [{ label: 'Axe attack', type: 'd20', withDamage: true, damage: '' }] }), /Axe attack.*damage dice/);
  assert.throws(() => store.update(c.id, { ...c, shortcuts: [{ label: 'Axe attack', type: 'd20', withDamage: true, damage: 'zzz' }] }), /Axe attack/);

  // Survives a backup.
  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(store.exportData()));
  assert.deepEqual([b.list()[0].shortcuts[0].withDamage, b.list()[0].shortcuts[0].damage], [true, '1d8+2']);
});

test('health and damage are separate numbers, cleaned and capped', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({ name: 'Thorin', health: '12', damage: 3 });
  assert.equal(c.health, 12);
  assert.equal(c.damage, 3);

  // Defaults for characters made before this feature (or with junk values).
  const old = store.create({ name: 'Old' });
  assert.deepEqual([old.health, old.damage], [0, 0]);
  const junk = store.create({ name: 'Junk', health: 'lots', damage: -5 });
  assert.deepEqual([junk.health, junk.damage], [0, 0]);
  const huge = store.create({ name: 'Huge', health: 100000, damage: 5000 });
  assert.deepEqual([huge.health, huge.damage], [MAX_HEALTH, MAX_HEALTH]);
});

test('changing damage leaves health (and everything else) alone, and survives a reload', () => {
  const storage = fakeStorage();
  const store = createCharacterStore(storage);
  const c = store.create({ name: 'Thorin', health: 12, mods: { strength: 2 }, shortcuts: [{ label: 'Axe', type: 'damage', expression: '1d8' }] });

  store.update(c.id, { ...c, damage: 5 });
  store.update(c.id, { ...store.get(c.id), damage: 7 });
  const again = createCharacterStore(storage).get(c.id);
  assert.equal(again.health, 12);
  assert.equal(again.damage, 7);
  assert.equal(again.mods.strength, 2);
  assert.equal(again.shortcuts.length, 1);

  // Editing the character (name/health) keeps the damage taken when the form sends it back.
  store.update(c.id, { ...store.get(c.id), health: 15, name: 'Thorin II' });
  assert.deepEqual([store.get(c.id).health, store.get(c.id).damage], [15, 7]);
});

test('health and damage travel in a backup', () => {
  const a = createCharacterStore(fakeStorage());
  a.create({ name: 'Thorin', health: 12, damage: 4 });
  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(a.exportData()));
  assert.deepEqual([b.list()[0].health, b.list()[0].damage], [12, 4]);
});

test('characters persist across store instances (a page reload)', () => {
  const storage = fakeStorage();
  const a = createCharacterStore(storage);
  const c = a.create({ name: 'Ann', mods: { will: 3 } });
  const b = createCharacterStore(storage);
  assert.equal(b.list().length, 1);
  assert.equal(b.get(c.id).mods.will, 3);
});

test('corrupt storage does not crash and bad entries are skipped', () => {
  assert.deepEqual(createCharacterStore(fakeStorage({ 'sotww.characters': '{not json' })).list(), []);
  const mixed = fakeStorage({ 'sotww.characters': JSON.stringify({ characters: [{ name: 'Good' }, { name: '' }, 7, null] }) });
  assert.deepEqual(createCharacterStore(mixed).list().map((c) => c.name), ['Good']);
});

test('storage that refuses writes gives a friendly error', () => {
  const storage = fakeStorage();
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => createCharacterStore(storage).create({ name: 'Ann' }), /wouldn't save/);
});

test('the character list has a size limit', () => {
  const store = createCharacterStore(fakeStorage());
  for (let i = 0; i < MAX_CHARACTERS; i++) store.create({ name: `C${i}` });
  assert.throws(() => store.create({ name: 'One too many' }), /full/);
});

test('backup: export then import into a fresh browser', () => {
  const a = createCharacterStore(fakeStorage());
  const c = a.create({ name: 'Thorin', mods: { strength: 2 }, shortcuts: [{ label: 'Axe', type: 'damage', expression: '1d8' }] });
  const text = JSON.stringify(a.exportData());

  const b = createCharacterStore(fakeStorage());
  assert.deepEqual(b.importText(text), { added: 1, updated: 0, skipped: 0 });
  assert.equal(b.get(c.id).shortcuts[0].label, 'Axe');
  // Importing again replaces rather than duplicating.
  assert.deepEqual(b.importText(text), { added: 0, updated: 1, skipped: 0 });
  assert.equal(b.list().length, 1);
});

test('backup: junk files are rejected and bad entries skipped', () => {
  const store = createCharacterStore(fakeStorage());
  assert.throws(() => store.importText('hello'), /backup/);
  assert.throws(() => store.importText('{"characters":[]}'), /backup from this app/);
  const res = store.importText(JSON.stringify({ app: 'sotww-dice', characters: [{ name: 'Ok' }, { name: '' }, 5] }));
  assert.deepEqual(res, { added: 1, updated: 0, skipped: 2 });
});

test('ids from a backup cannot smuggle odd characters', () => {
  const c = createCharacterStore(fakeStorage());
  c.importText(JSON.stringify({ app: 'sotww-dice', characters: [{ id: '../../x"><script>', name: 'Evil' }] }));
  assert.match(c.list()[0].id, /^[\w-]{1,64}$/);
});

test('cleanCharacter limits avatar to https and trims names', () => {
  assert.equal(cleanCharacter({ name: 'A', avatarUrl: 'http://x.example/a.png' }).avatarUrl, '');
  assert.equal(cleanCharacter({ name: 'A', avatarUrl: 'https://x.example/a.png' }).avatarUrl, 'https://x.example/a.png');
  assert.equal(cleanCharacter({ name: '  A\n B  ' }).name, 'A B');
});

test('safeStorage falls back to memory when localStorage is unavailable', () => {
  const s = safeStorage(); // no localStorage in Node
  s.setItem('k', 'v');
  assert.equal(s.getItem('k'), 'v');
  s.removeItem('k');
  assert.equal(s.getItem('k'), null);
});

test('5e spell slots: nine levels, spent never goes over the slots, and they travel in a backup', () => {
  const store = createCharacterStore(fakeStorage());
  const none = store.create({ name: 'Plain', system: 'dnd5e' });
  assert.equal(none.spellSlots.length, 9);
  assert.ok(none.spellSlots.every((s) => s.slots === 0 && s.spent === 0));

  const c = store.create({
    name: 'Merlin', system: 'dnd5e',
    spellSlots: [{ slots: 4, spent: 9 }, { slots: '3', spent: 1 }, { slots: 99, spent: 'x' }, { slots: -2, spent: 2 }],
  });
  assert.deepEqual(c.spellSlots.slice(0, 4), [{ slots: 4, spent: 4 }, { slots: 3, spent: 1 }, { slots: 9, spent: 0 }, { slots: 0, spent: 0 }]);

  const lowered = store.update(c.id, { ...c, spellSlots: c.spellSlots.map((s, i) => (i === 0 ? { slots: 2, spent: 4 } : s)) });
  assert.deepEqual(lowered.spellSlots[0], { slots: 2, spent: 2 });

  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(store.exportData()));
  assert.deepEqual(b.get(c.id).spellSlots[1], { slots: 3, spent: 1 });
});

test('Savage Worlds Power Points and Ammo: what is left never goes over the maximum', () => {
  const store = createCharacterStore(fakeStorage());
  const c = store.create({ name: 'Hana', system: 'swade', pp: { cur: 20, max: 15 }, ammo: { cur: 6, max: 0 } });
  assert.deepEqual(c.pp, { cur: 15, max: 15 });
  assert.deepEqual(c.ammo, { cur: 6, max: 0 }); // no maximum set yet, so no cap
  assert.deepEqual(store.create({ name: 'Old', system: 'swade' }).pp, { cur: 0, max: 0 });
  assert.deepEqual(store.create({ name: 'Junk', pp: { cur: 'x', max: -4 } }).pp, { cur: 0, max: 0 });
  assert.deepEqual(store.create({ name: 'Big', pp: { cur: 5000, max: 5000 } }).pp, { cur: 999, max: 999 });

  const again = store.update(c.id, { ...c, pp: { ...c.pp, max: 10 } });
  assert.deepEqual(again.pp, { cur: 10, max: 10 }); // lowering the maximum pulls the count down with it
  const b = createCharacterStore(fakeStorage());
  b.importText(JSON.stringify(store.exportData()));
  assert.deepEqual(b.get(c.id).ammo, { cur: 6, max: 0 });
});
