import { $, h, memory, toast } from './util.js';
import { openCharacterEditor, openShortcutSaver } from './editor.js';
import { initSettings } from './setup.js';
import { characterStore, MAX_ABILITIES, MAX_NOTES, MAX_ITEMS, MAX_QTY } from './characters.js';
import { openAbilityEditor } from './abilities.js';
import { performRoll, MAX_BOONS_BANES } from './dice.js';
import { buildPayload, postToDiscord } from './discord.js';
import { readHookFromHash } from './webhook.js';

const TYPE_NAMES = { d20: 'd20', damage: 'Damage', custom: 'Roll' };
const ATTRIBUTES = [
  ['strength', 'Strength'],
  ['agility', 'Agility'],
  ['intellect', 'Intellect'],
  ['will', 'Will'],
];
const ATTRIBUTE_SHORT = { strength: 'Str', agility: 'Agi', intellect: 'Int', will: 'Wil' };
const GUEST = '';

const HISTORY_LIMIT = 20;

export const state = {
  maxBoonsBanes: MAX_BOONS_BANES,
  characters: [],
  history: memory.get('history', []),
  selectedId: memory.get('selected', GUEST),
  guestName: memory.get('guest', ''),
  boons: 0,
  banes: 0,
  attr: memory.get('attr', ''), // '' = no attribute, else strength / agility / intellect / will
  busy: false,
};

/** The Discord webhook saved in this browser ('' if none). */
export const getWebhook = () => memory.get('webhook', '');
export const setWebhook = (url) => memory.set('webhook', url);

const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
export const selectedCharacter = () => state.characters.find((c) => c.id === state.selectedId) ?? null;
const rollerName = () => selectedCharacter()?.name ?? state.guestName.trim();

/* ------------------------------------------------------------------ */
/* Who's rolling                                                       */
/* ------------------------------------------------------------------ */

export function renderCharacters() {
  const wrap = $('#chars');
  wrap.replaceChildren();
  const choose = (id) => {
    state.selectedId = id;
    memory.set('selected', id);
    renderAll();
  };
  for (const c of state.characters) {
    const el = h(
      'button',
      { class: 'chip', type: 'button', role: 'radio', 'aria-checked': c.id === state.selectedId, onclick: () => choose(c.id) },
      h('span', { class: 'dot' }),
      c.name,
    );
    el.querySelector('.dot').style.background = c.color;
    wrap.append(el);
  }
  wrap.append(
    h('button', { class: 'chip', type: 'button', role: 'radio', 'aria-checked': state.selectedId === GUEST, onclick: () => choose(GUEST) },
      state.characters.length ? 'Someone else' : 'Just me, no character'),
  );
  const isGuest = !selectedCharacter();
  $('#guest-row').hidden = !isGuest;
  $('#edit-char').hidden = isGuest;
}

/* ------------------------------------------------------------------ */
/* Boons & banes, modifiers, dice chips                                */
/* ------------------------------------------------------------------ */

function buildStepper(container, kind) {
  const label = kind === 'boon' ? 'Boons' : 'Banes';
  const max = () => state.maxBoonsBanes;
  const key = `${kind}s`;
  const value = h('div', { class: 'value', 'aria-live': 'polite' });
  const minus = h('button', { class: 'step-btn', type: 'button', 'aria-label': `Fewer ${label.toLowerCase()}`, text: '−' });
  const plus = h('button', { class: 'step-btn', type: 'button', 'aria-label': `More ${label.toLowerCase()}`, text: '+' });
  const update = () => {
    value.textContent = state[key];
    minus.disabled = state[key] <= 0;
    plus.disabled = state[key] >= max();
  };
  minus.addEventListener('click', () => { state[key] = Math.max(0, state[key] - 1); renderBoonsBanes(); });
  plus.addEventListener('click', () => { state[key] = Math.min(max(), state[key] + 1); renderBoonsBanes(); });
  container.replaceChildren(minus, h('div', { class: 'mid' }, h('span', { class: 'label', text: label }), value), plus);
  container.update = update;
}

export function renderBoonsBanes() {
  $('#boon-stepper').update();
  $('#bane-stepper').update();
  updatePreview();
}

/** "2 boons" / "1 bane" for whatever is left after boons and banes cancel ('' if nothing is left). */
function netBoonBane(boons = 0, banes = 0) {
  const net = boons - banes;
  return net === 0 ? '' : `${Math.abs(net)} ${net > 0 ? 'boon' : 'bane'}${Math.abs(net) > 1 ? 's' : ''}`;
}

/** The d20 setup as short text, e.g. "d20 + Strength +2 + Bonus +1 + 1 boon". */
function d20Summary(mods, boons, banes) {
  return ['d20', ...mods.map((m) => `${m.label} ${signed(m.value)}`), netBoonBane(boons, banes)].filter(Boolean).join(' + ');
}

/* The flat bonus box (a number input with − / + buttons). */
const bonusInput = () => $('#bonus');

function getBonus() {
  const n = Math.trunc(Number(bonusInput().value));
  return Number.isFinite(n) ? Math.max(-99, Math.min(99, n)) : 0;
}

function setBonus(n) {
  bonusInput().value = String(Math.max(-99, Math.min(99, n)));
  updatePreview();
}

/** What will be added to the d20 right now, e.g. [{label:'Strength', value:2}, {label:'Bonus', value:1}]. */
function currentModifiers() {
  const mods = [];
  const c = selectedCharacter();
  if (c && state.attr) mods.push({ label: attributeLabel(state.attr), value: c.mods[state.attr] ?? 0 });
  const bonus = getBonus();
  if (bonus) mods.push({ label: 'Bonus', value: bonus });
  return mods;
}

const attributeLabel = (key) => ATTRIBUTES.find(([k]) => k === key)?.[1] ?? '';

function updatePreview() {
  $('#roll-preview').textContent = `This will roll: ${d20Summary(currentModifiers(), state.boons, state.banes)}`;
}

/* ------------------------------------------------------------------ */
/* Roll buttons                                                        */
/* ------------------------------------------------------------------ */

/** Attribute picker: "None" plus one chip per attribute showing the character's modifier. */
export function renderAttributeChips() {
  const c = selectedCharacter();
  // Tapping the chosen attribute again un-picks it (back to "no attribute").
  const choose = (key) => {
    state.attr = state.attr === key ? '' : key;
    memory.set('attr', state.attr);
    renderAttributeChips();
  };
  if (!c) state.attr = '';
  $('#attr-hint').hidden = Boolean(c);
  $('#attr-chips').hidden = !c;
  $('#attr-chips').replaceChildren(
    ...(c
      ? ATTRIBUTES.map(([key, label]) =>
          h('button',
            {
              class: 'chip', type: 'button', role: 'radio', 'aria-checked': state.attr === key,
              'aria-label': `${label} ${signed(c.mods[key] ?? 0)}`, // buttons show the short name; screen readers get the full one
              onclick: () => choose(key),
            },
            ATTRIBUTE_SHORT[key],
            h('span', { class: 'mod-value', text: signed(c.mods[key] ?? 0) })))
      : []),
  );
  updatePreview();
}

/** Work out the modifiers for a saved quick roll from the current character. */
function shortcutModifiers(s) {
  const c = selectedCharacter();
  const mods = [];
  if (c && s.attribute) mods.push({ label: attributeLabel(s.attribute), value: c.mods[s.attribute] ?? 0 });
  if (s.bonus) mods.push({ label: 'Bonus', value: s.bonus });
  return mods;
}

export function renderShortcuts() {
  const c = selectedCharacter();
  const list = c?.shortcuts ?? [];
  $('#shortcuts-card').hidden = list.length === 0;
  $('#shortcuts').replaceChildren(
    ...list.map((s) => {
      const detail = s.type === 'd20'
        ? d20Summary(shortcutModifiers(s), s.boons, s.banes) + (s.withDamage ? ` · ${s.damage} damage` : '')
        : s.expression;
      return h(
        'button',
        { class: 'shortcut-btn roll-btn', type: 'button', disabled: state.busy, onclick: () => rollShortcut(s) },
        h('b', { text: s.label }),
        h('small', { text: detail }),
      );
    }),
  );
}

function rollShortcut(s) {
  const base = { type: s.type, label: s.label };
  if (s.type === 'd20') {
    // The quick roll's own boons/banes, plus any you've tapped in on the page for this roll.
    return roll({
      ...base,
      modifiers: shortcutModifiers(s),
      boons: Math.min(MAX_BOONS_BANES, (s.boons ?? 0) + state.boons),
      banes: Math.min(MAX_BOONS_BANES, (s.banes ?? 0) + state.banes),
      damage: s.withDamage ? s.damage : '', // rolled together, posted as one Discord message
    });
  }
  return roll({ ...base, expression: s.expression });
}

function setBusy(busy) {
  state.busy = busy;
  document.body.toggleAttribute('data-busy', busy);
  for (const b of document.querySelectorAll('.roll-btn')) b.disabled = busy;
}

function nameIsMissing() {
  if (rollerName()) return false;
  toast('Type your name first so Discord knows who rolled.');
  $('#guest-name').focus();
  return true;
}

export async function roll(request) {
  if (state.busy || nameIsMissing()) return;
  setBusy(true);
  try {
    const character = selectedCharacter();
    // The dice are rolled right here in the browser, then sent to Discord.
    // (Boons and banes belong to d20 rolls; damage and other dice are rolled plain.)
    const result = performRoll(request, { name: rollerName() });
    result.characterId = character?.id ?? null;
    result.color = character?.color ?? null;

    const webhook = getWebhook();
    if (!webhook) {
      result.posted = 'not-configured';
    } else {
      const sent = await postToDiscord(webhook, buildPayload(result, character));
      result.posted = sent.ok ? 'sent' : 'failed';
      if (!sent.ok) result.postError = sent.error;
    }
    addHistory(result);
    showResult(result);
    if (result.posted === 'failed') toast(`Rolled, but couldn't post to Discord: ${result.postError}`);
    if (request.type === 'd20') {
      // Start the next d20 roll fresh: no boons, banes, attribute or bonus.
      state.boons = 0;
      state.banes = 0;
      state.attr = '';
      memory.set('attr', '');
      setBonus(0);
      renderBoonsBanes();
      renderAttributeChips();
    }
  } catch (err) {
    toast(err.message);
  } finally {
    setBusy(false);
  }
}

/* ------------------------------------------------------------------ */
/* Showing results                                                     */
/* ------------------------------------------------------------------ */

const op = (symbol) => h('span', { class: 'op', 'aria-hidden': 'true', text: symbol });

function renderBreakdown(r) {
  const wrap = h('div', { class: 'breakdown' });
  if (r.d20 !== undefined) {
    wrap.append(h('span', { class: 'die d20' }, h('small', { text: 'd20' }), String(r.d20)));
    for (const m of r.modifiers) {
      if (!m.value && !m.label) continue;
      wrap.append(op(m.value < 0 ? '−' : '+'), h('span', { class: 'die mod' }, h('small', { text: m.label || 'mod' }), String(Math.abs(m.value))));
    }
  } else {
    r.groups.forEach((g, i) => {
      if (i > 0 || g.sign < 0) wrap.append(op(g.sign < 0 ? '−' : '+'));
      if (g.rolls) {
        wrap.append(
          h('span', { class: 'dice-group' },
            h('small', { text: `${g.count}d${g.sides}` }),
            g.rolls.map((v) => h('span', { class: 'die' }, String(v)))),
        );
      } else {
        wrap.append(h('span', { class: 'die mod' }, String(g.flat)));
      }
    });
  }
  if (r.boonBane) {
    const { kind, dice, kept } = r.boonBane;
    const keptIndex = dice.indexOf(kept);
    wrap.append(
      op(kind === 'boon' ? '+' : '−'),
      h('span', { class: `dice-group ${kind}` },
        h('small', { text: kind === 'boon' ? 'boon' : 'bane' }),
        dice.map((v, i) => h('span', { class: `die ${i === keptIndex ? 'kept' : 'dropped'}`, title: i === keptIndex ? 'Highest — used' : 'Not used' }, String(v)))),
    );
  }
  return wrap;
}

function postNote(r) {
  if (r.posted === 'sent') return h('p', { class: 'post-note ok', text: '✓ Posted to Discord' });
  if (r.posted === 'failed') return h('p', { class: 'post-note err', text: `⚠ Couldn't post to Discord: ${r.postError}` });
  return h('p', { class: 'post-note', text: 'Discord isn\'t connected yet, so only this page shows the roll. Open Settings to connect.' });
}

/** Same wording as Discord: "d20 · Sword", or "Sword · d20 + Damage" when both were rolled together. */
function rollTitle(r) {
  return r.damage || r.damageTotal !== undefined
    ? [r.label, 'd20 + Damage'].filter(Boolean).join(' · ')
    : [TYPE_NAMES[r.type], r.label].filter(Boolean).join(' · ');
}

function showResult(r) {
  const title = rollTitle(r);
  const cancel = r.boons && r.banes
    ? `${r.boons} boon${r.boons > 1 ? 's' : ''} and ${r.banes} bane${r.banes > 1 ? 's' : ''} ${r.boons === r.banes ? 'cancelled out' : 'partly cancelled'}.`
    : '';
  $('#result').replaceChildren(
    h('div', { class: 'result' },
      h('div', { class: 'result-head' }, h('b', { text: r.name }), ` — ${title}`),
      r.damage && h('div', { class: 'to-hit', text: 'To Hit' }),
      h('div', { class: 'total pop', text: String(r.total) }),
      renderBreakdown(r),
      cancel && h('div', { class: 'cancel-note', text: cancel }),
      r.damage && h('div', { class: 'damage-part' },
        h('div', { class: 'damage-head' }, 'Damage ', h('b', { text: String(r.damage.total) })),
        renderBreakdown(r.damage)),
      postNote(r)),
  );
}

/* ------------------------------------------------------------------ */
/* Your recent rolls (kept in this browser; Discord has the full log)  */
/* ------------------------------------------------------------------ */

function addHistory(result) {
  // Keep only what the list needs.
  const { id, at, type, label, name, total, color } = result;
  const entry = { id, at, type, label, name, total, color };
  if (result.damage) entry.damageTotal = result.damage.total;
  state.history = [entry, ...state.history].slice(0, HISTORY_LIMIT);
  memory.set('history', state.history);
  renderHistory();
}

export function renderHistory() {
  const list = $('#history');
  if (!state.history.length) {
    list.replaceChildren(h('li', { class: 'empty', text: 'You haven\'t rolled yet.' }));
    return;
  }
  list.replaceChildren(
    ...state.history.map((r) => {
      const what = rollTitle(r);
      const li = h('li', {},
        h('span', { class: 'who', text: r.name }),
        h('span', { class: 'num', text: r.damageTotal === undefined ? String(r.total) : `${r.total} / ${r.damageTotal}` }),
        h('span', { class: 'what', text: what }));
      if (r.color) li.style.borderLeftColor = r.color;
      return li;
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Health & damage (tracked separately, saved on the character)        */
/* ------------------------------------------------------------------ */

const MAX_HP = 999;
const clampHp = (n) => Math.max(0, Math.min(MAX_HP, Math.trunc(Number(n)) || 0));

export function renderHealth() {
  const c = selectedCharacter();
  $('#health-card').hidden = !c;
  if (!c) return;

  $('#st-defense').value = c.defense;
  $('#st-speed').value = c.speed;
  $('#st-size').value = c.size;

  const hasMax = c.health > 0;
  const left = Math.max(0, c.health - c.damage);
  $('#hp-max').value = hasMax ? String(c.health) : '';
  $('#hp-damage').value = String(c.damage);
  $('#hp-left').textContent = hasMax ? String(left) : '–';
  document.querySelector('.hp-tile.left').classList.toggle('down', hasMax && left === 0);

  const bar = $('#hp-bar');
  bar.hidden = !hasMax;
  if (hasMax) {
    const pct = Math.round((left / c.health) * 100);
    $('#hp-fill').style.width = `${pct}%`;
    $('#hp-fill').className = `hp-fill ${pct <= 25 ? 'low' : pct <= 50 ? 'mid' : 'ok'}`;
    bar.setAttribute('aria-valuenow', String(pct));
  }

}

/** Save changes to fields of the selected character (throws a friendly error if it can't). */
function saveFields(changes) {
  const c = selectedCharacter();
  if (!c) throw new Error('Pick a character first.');
  if (!characterStore.update(c.id, { ...c, ...changes })) throw new Error('That character no longer exists. Reload the page.');
  state.characters = characterStore.list();
}

/** Save a change to the selected character's health and/or damage, then redraw the card. */
function saveHealth(changes) {
  try {
    saveFields(changes);
  } catch (err) {
    toast(err.message);
  }
  renderHealth();
}

/* ------------------------------------------------------------------ */
/* Abilities and Notes: a title with a description you can expand      */
/* ------------------------------------------------------------------ */

/**
 * One expandable list card. `field` is the character field it edits ('abilities' or 'notes'),
 * and `noun` / `plural` are the words shown to the player.
 */
function createEntryCard({ field, noun, plural, cardId, listId, addId, max, placeholder }) {
  const expanded = new Set(); // which entries are open, so they stay open after an edit

  function render() {
    const c = selectedCharacter();
    $(cardId).hidden = !c;
    if (!c) return;
    const entries = c[field];
    const edit = (entry) =>
      openAbilityEditor(entry, {
        noun, placeholder,
        onSave: (data) => {
          saveFields({ [field]: entries.map((x) => (x.id === entry.id ? { ...x, ...data } : x)) });
          render();
        },
        onDelete: () => {
          saveFields({ [field]: entries.filter((x) => x.id !== entry.id) });
          render();
        },
      });
    $(listId).replaceChildren(
      ...(entries.length
        ? entries.map((entry) =>
            h('details',
              {
                class: 'ability', open: expanded.has(entry.id),
                ontoggle: (e) => { if (e.target.open) expanded.add(entry.id); else expanded.delete(entry.id); },
              },
              h('summary', { text: entry.title }),
              h('div', { class: 'ability-body' },
                h('p', { text: entry.description || 'No description yet.' }),
                h('button', { class: 'btn small ghost', type: 'button', text: 'Edit', onclick: () => edit(entry) }))))
        : [h('p', { class: 'empty', text: `No ${plural} yet.` })]),
    );
  }

  function add() {
    const c = selectedCharacter();
    if (!c) return;
    if (c[field].length >= max) return toast(`That's the most ${plural} you can add.`);
    openAbilityEditor(null, {
      noun, placeholder,
      onSave: (data) => {
        saveFields({ [field]: [...c[field], data] });
        expanded.add(characterStore.get(c.id)[field].at(-1).id); // show the new one open
        render();
      },
    });
  }

  $(addId).addEventListener('click', add);
  return render;
}

export const renderAbilities = createEntryCard({
  field: 'abilities', noun: 'ability', plural: 'abilities', max: MAX_ABILITIES,
  cardId: '#abilities-card', listId: '#ability-list', addId: '#add-ability', placeholder: 'Second Wind',
});
export const renderNotes = createEntryCard({
  field: 'notes', noun: 'note', plural: 'notes', max: MAX_NOTES,
  cardId: '#notes-card', listId: '#note-list', addId: '#add-note', placeholder: 'The innkeeper owes me a favour',
});

/* ------------------------------------------------------------------ */
/* Equipment (a name and a count per line)                             */
/* ------------------------------------------------------------------ */

const clampQty = (n) => Math.max(0, Math.min(MAX_QTY, Math.trunc(Number(n)) || 0));

/** Change one line and save, without redrawing (so typing and tapping + / − keep their place). */
function changeItem(id, patch) {
  try {
    const c = selectedCharacter();
    if (c) saveFields({ equipment: c.equipment.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  } catch (err) {
    toast(err.message);
  }
}

function itemRow(item) {
  const qty = h('input', {
    type: 'number', min: 0, max: MAX_QTY, step: 1, value: item.qty, inputmode: 'numeric',
    'aria-label': `Amount of ${item.name || 'this item'}`,
    onchange: (e) => { e.target.value = clampQty(e.target.value); changeItem(item.id, { qty: Number(e.target.value) }); },
  });
  const bump = (by) => { qty.value = clampQty(Number(qty.value) + by); changeItem(item.id, { qty: Number(qty.value) }); };
  return h('div', { class: 'eq-row' },
    h('input', {
      class: 'eq-name', value: item.name, maxlength: 60, placeholder: 'Item name', autocomplete: 'off', 'aria-label': 'Item name',
      onchange: (e) => changeItem(item.id, { name: e.target.value }),
    }),
    h('div', { class: 'eq-qty' },
      h('button', { class: 'step-btn', type: 'button', text: '−', 'aria-label': 'One fewer', onclick: () => bump(-1) }),
      qty,
      h('button', { class: 'step-btn', type: 'button', text: '+', 'aria-label': 'One more', onclick: () => bump(1) })),
    h('button', {
      class: 'btn danger remove-btn', type: 'button', text: '✕', 'aria-label': `Remove ${item.name || 'this item'}`,
      onclick: () => {
        try {
          saveFields({ equipment: selectedCharacter().equipment.filter((i) => i.id !== item.id) });
        } catch (err) {
          toast(err.message);
        }
        renderEquipment();
      },
    }));
}

export function renderEquipment() {
  const c = selectedCharacter();
  $('#equipment-card').hidden = !c;
  if (!c) return;
  $('#equipment-list').replaceChildren(
    ...(c.equipment.length ? c.equipment.map(itemRow) : [h('p', { class: 'empty', text: 'No items yet.' })]),
  );
  $('#sort-items').disabled = c.equipment.length < 2;
}

function addItem() {
  const c = selectedCharacter();
  if (!c) return;
  if (c.equipment.length >= MAX_ITEMS) return toast('That\'s the most items you can list.');
  try {
    saveFields({ equipment: [...c.equipment, { name: '', qty: 1 }] });
  } catch (err) {
    return toast(err.message);
  }
  renderEquipment();
  const names = document.querySelectorAll('#equipment-list .eq-name');
  names[names.length - 1]?.focus(); // ready to type
}

/** Sort A to Z by name (ignoring capitals; numbers sort naturally; blank lines go last). */
function sortItems() {
  const c = selectedCharacter();
  if (!c) return;
  const key = (i) => i.name.trim();
  const sorted = [...c.equipment].sort((a, b) => {
    if (!key(a) !== !key(b)) return key(a) ? -1 : 1;
    return key(a).localeCompare(key(b), undefined, { sensitivity: 'base', numeric: true });
  });
  try {
    saveFields({ equipment: sorted });
  } catch (err) {
    toast(err.message);
  }
  renderEquipment();
}

function initHealth() {
  const amountEl = $('#hp-amount');
  const amount = () => Math.max(1, clampHp(amountEl.value));
  const setAmount = (n) => { amountEl.value = String(Math.max(1, Math.min(MAX_HP, n))); };
  amountEl.addEventListener('change', () => setAmount(amount()));
  $('#hp-amt-minus').addEventListener('click', () => setAmount(amount() - 1));
  $('#hp-amt-plus').addEventListener('click', () => setAmount(amount() + 1));

  $('#hp-hurt').addEventListener('click', () => {
    const c = selectedCharacter();
    if (c) saveHealth({ damage: clampHp(c.damage + amount()) });
  });
  $('#hp-heal').addEventListener('click', () => {
    const c = selectedCharacter();
    if (c) saveHealth({ damage: clampHp(c.damage - amount()) });
  });
  // Health and Damage can also be typed in directly.
  $('#hp-max').addEventListener('change', (e) => saveHealth({ health: clampHp(e.target.value) }));
  $('#hp-damage').addEventListener('change', (e) => saveHealth({ damage: clampHp(e.target.value) }));

  // Defense, Speed and Size are short notes saved as typed.
  for (const key of ['defense', 'speed', 'size']) {
    $(`#st-${key}`).addEventListener('change', (e) => saveHealth({ [key]: e.target.value }));
  }
}

/* ------------------------------------------------------------------ */
/* Loading & wiring                                                    */
/* ------------------------------------------------------------------ */

/** Header pill and Settings button reflect whether a webhook is saved in this browser. */
export function refreshStatus() {
  const connected = Boolean(getWebhook());
  const pill = $('#discord-pill');
  pill.textContent = connected ? 'Discord connected' : 'Discord not connected';
  pill.className = `pill ${connected ? 'ok' : 'warn'}`;
  // Make the button stand out until Discord is connected.
  $('#setup-btn').classList.toggle('ghost', connected);
  $('#setup-btn').textContent = connected ? 'Settings' : 'Connect Discord';
}

/** Re-read characters from this browser's storage and redraw if anything changed. */
export function loadCharacters({ force = false } = {}) {
  characterStore.reload();
  const next = characterStore.list();
  // Only redraw when something changed, so focus isn't stolen while someone is tabbing around.
  if (!force && state.loadedOnce && JSON.stringify(next) === JSON.stringify(state.characters)) return;
  state.loadedOnce = true;
  state.characters = next;
  if (state.selectedId !== GUEST && !selectedCharacter()) state.selectedId = GUEST;
  renderAll();
}

/** A player link (…/#hook=id.token) connects this browser to Discord, then tidies the address bar. */
function connectFromLink() {
  const url = readHookFromHash(location.hash);
  if (!url) return;
  setWebhook(url);
  history.replaceState(null, '', location.pathname + location.search);
  toast('Connected to Discord! Your rolls will appear in the channel.', 'info', 6000);
}

function chooseCharacter(character) {
  state.selectedId = character ? character.id : GUEST;
  memory.set('selected', state.selectedId);
}

function saveShortcutFlow(shortcut, summary) {
  const character = selectedCharacter();
  if (!character) {
    toast('Make a character first, then you can save quick rolls for them.', 'info');
    return;
  }
  openShortcutSaver(character, shortcut, summary, () => {
    toast('Saved! Find it under "My quick rolls".', 'info', 3000);
    loadCharacters({ force: true });
  });
}

export function renderAll() {
  renderCharacters();
  renderHealth();
  renderAttributeChips();
  renderShortcuts();
  renderAbilities();
  renderEquipment();
  renderNotes();
  setBusy(state.busy);
}

/* ------------------------------------------------------------------ */
/* Collapsible cards (remembered in this browser)                      */
/* ------------------------------------------------------------------ */

function initFolding() {
  const folded = new Set(memory.get('folded', []));
  for (const card of document.querySelectorAll('main .card')) {
    const title = card.querySelector('h2');
    if (!title?.id) continue;
    const key = title.id;
    // Wrap everything under the title in a body, and put the title and a ▾ button in a header row.
    const body = h('div', { class: 'card-body', id: `${key}-body` }, ...[...card.childNodes].filter((n) => n !== title));
    const button = h('button', { class: 'fold-btn', type: 'button', 'aria-controls': body.id, text: '▾' });
    const head = h('div', { class: 'card-head' }, title, button);
    card.replaceChildren(head, body);

    const apply = () => {
      const collapsed = folded.has(key);
      card.classList.toggle('collapsed', collapsed);
      button.setAttribute('aria-expanded', String(!collapsed));
      button.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${title.textContent.replace('★', '').trim()}`);
    };
    button.addEventListener('click', () => {
      if (folded.has(key)) folded.delete(key); else folded.add(key);
      memory.set('folded', [...folded]);
      apply();
    });
    apply();
  }
}

function init() {
  initFolding();
  buildStepper($('#boon-stepper'), 'boon');
  buildStepper($('#bane-stepper'), 'bane');
  renderBoonsBanes();

  bonusInput().addEventListener('input', updatePreview);
  bonusInput().addEventListener('change', () => setBonus(getBonus()));
  $('#bonus-minus').addEventListener('click', () => setBonus(getBonus() - 1));
  $('#bonus-plus').addEventListener('click', () => setBonus(getBonus() + 1));

  const guest = $('#guest-name');
  guest.value = state.guestName;
  guest.addEventListener('input', () => {
    state.guestName = guest.value;
    memory.set('guest', guest.value);
  });

  const expr = $('#expr');
  expr.value = memory.get('expr', '');
  expr.addEventListener('input', () => memory.set('expr', expr.value));
  expr.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#roll-damage').click(); }
  });

  $('#roll-d20').addEventListener('click', () =>
    roll({
      type: 'd20',
      label: state.attr && selectedCharacter() ? attributeLabel(state.attr) : '',
      modifiers: currentModifiers(),
      boons: state.boons,
      banes: state.banes,
    }));
  $('#roll-damage').addEventListener('click', () => roll({ type: 'damage', expression: expr.value }));
  $('#roll-custom').addEventListener('click', () => roll({ type: 'custom', expression: expr.value }));

  $('#new-char').addEventListener('click', () =>
    openCharacterEditor(null, {
      onSaved: (character) => { chooseCharacter(character); loadCharacters({ force: true }); },
    }));
  $('#edit-char').addEventListener('click', () => {
    const c = selectedCharacter();
    if (!c) return;
    openCharacterEditor(c, {
      onSaved: () => loadCharacters({ force: true }),
      onDeleted: () => { chooseCharacter(null); loadCharacters({ force: true }); },
    });
  });

  $('#save-d20').addEventListener('click', () => {
    const mods = currentModifiers();
    const { boons, banes } = state;
    if (!mods.length && !netBoonBane(boons, banes)) return toast('Pick an attribute, add a bonus or add a boon or bane first, then save it.');
    saveShortcutFlow(
      { type: 'd20', attribute: selectedCharacter() ? state.attr : '', bonus: getBonus(), boons, banes },
      d20Summary(mods, boons, banes),
    );
  });
  $('#save-damage').addEventListener('click', () => {
    const expression = expr.value.trim();
    if (!expression) return toast('Type some dice first, like 1d8+2.');
    saveShortcutFlow({ type: 'damage', expression }, `Damage ${expression}`);
  });

  initHealth();
  $('#add-item').addEventListener('click', addItem);
  $('#sort-items').addEventListener('click', sortItems);

  initSettings({
    getWebhook,
    setWebhook,
    onChange: refreshStatus,
    onCharactersChanged: () => loadCharacters({ force: true }),
  });

  connectFromLink();
  loadCharacters({ force: true });
  refreshStatus();
  renderHistory();

  // Keep several tabs of the same browser in sync (characters / webhook changed elsewhere).
  window.addEventListener('storage', (e) => {
    if (e.key === 'sotww.characters') loadCharacters();
    if (e.key === 'sotww.webhook') refreshStatus();
  });
}

init();
