import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterStore, cleanCharacter, safeStorage, MAX_CHARACTERS } from '../public/characters.js';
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
      { label: 'Odd', type: 'd20', attribute: 'luck', bonus: 'abc' },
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
