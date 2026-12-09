import { $, h, memory, toast } from './util.js';
import { openCharacterEditor, openShortcutSaver } from './editor.js';
import { initSettings } from './setup.js';
import { characterStore } from './characters.js';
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
const DICE = [4, 6, 8, 10, 12, 20];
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
  keepBB: memory.get('keepBB', false),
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
  const { boons, banes } = state;
  const net = boons - banes;
  let text = 'No boons or banes — just the d20.';
  if (boons && banes) {
    text = `${boons} boon${boons > 1 ? 's' : ''} and ${banes} bane${banes > 1 ? 's' : ''} cancel` +
      (net === 0 ? ' out — just the d20.' : ` — ${Math.abs(net)} ${net > 0 ? 'boon' : 'bane'} left.`);
  } else if (net !== 0) {
    text = `${Math.abs(net)} ${net > 0 ? 'boon' : 'bane'}${Math.abs(net) > 1 ? 's' : ''}: roll ${Math.abs(net)}d6, ` +
      `${net > 0 ? 'add' : 'subtract'} the highest.`;
  }
  $('#bb-summary').textContent = text;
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
  const parts = currentModifiers().map((m) => `${m.label} ${signed(m.value)}`);
  $('#roll-preview').textContent = `This will roll: d20${parts.map((p) => ` + ${p}`).join('')}`;
}

function renderDiceChips() {
  const expr = $('#expr');
  $('#dice-chips').replaceChildren(
    ...DICE.map((sides) =>
      h('button', {
        class: 'chip die-chip', type: 'button', text: `+d${sides}`,
        onclick: () => {
          expr.value = expr.value.trim() ? `${expr.value.trim()}+1d${sides}` : `1d${sides}`;
          memory.set('expr', expr.value);
        },
      }),
    ),
    h('button', { class: 'chip die-chip', type: 'button', text: 'Clear', onclick: () => { expr.value = ''; memory.set('expr', ''); expr.focus(); } }),
  );
}

/* ------------------------------------------------------------------ */
/* Roll buttons                                                        */
/* ------------------------------------------------------------------ */

/** Attribute picker: "None" plus one chip per attribute showing the character's modifier. */
export function renderAttributeChips() {
  const c = selectedCharacter();
  const choose = (key) => {
    state.attr = key;
    memory.set('attr', key);
    renderAttributeChips();
  };
  if (!c) state.attr = '';
  $('#attr-hint').hidden = Boolean(c);
  $('#attr-chips').hidden = !c;
  $('#attr-chips').replaceChildren(
    ...(c
      ? [['', 'None'], ...ATTRIBUTES].map(([key, label]) =>
          h('button',
            { class: 'chip', type: 'button', role: 'radio', 'aria-checked': state.attr === key, onclick: () => choose(key) },
            label,
            key && h('span', { class: 'mod-value', text: signed(c.mods[key] ?? 0) })))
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
        ? ['d20', ...shortcutModifiers(s).map((m) => `${m.label} ${signed(m.value)}`)].join(' + ')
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
  if (s.type === 'd20') return roll({ ...base, modifiers: shortcutModifiers(s) });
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
    const result = performRoll(
      { ...request, boons: state.boons, banes: state.banes },
      { name: rollerName() },
    );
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
    if (!state.keepBB) {
      state.boons = 0;
      state.banes = 0;
      renderBoonsBanes();
      state.attr = '';
      memory.set('attr', '');
      renderAttributeChips();
      setBonus(0);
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

function showResult(r) {
  const title = [TYPE_NAMES[r.type], r.label].filter(Boolean).join(' · ');
  const cancel = r.boons && r.banes
    ? `${r.boons} boon${r.boons > 1 ? 's' : ''} and ${r.banes} bane${r.banes > 1 ? 's' : ''} ${r.boons === r.banes ? 'cancelled out' : 'partly cancelled'}.`
    : '';
  $('#result').replaceChildren(
    h('div', { class: 'result' },
      h('div', { class: 'result-head' }, h('b', { text: r.name }), ` — ${title}`),
      h('div', { class: 'total pop', text: String(r.total) }),
      renderBreakdown(r),
      cancel && h('div', { class: 'cancel-note', text: cancel }),
      postNote(r)),
  );
}

/* ------------------------------------------------------------------ */
/* Your recent rolls (kept in this browser; Discord has the full log)  */
/* ------------------------------------------------------------------ */

function addHistory(result) {
  // Keep only what the list needs.
  const { id, at, type, label, name, total, color } = result;
  state.history = [{ id, at, type, label, name, total, color }, ...state.history].slice(0, HISTORY_LIMIT);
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
      const what = [TYPE_NAMES[r.type], r.label].filter(Boolean).join(' · ');
      const li = h('li', {},
        h('span', { class: 'who', text: r.name }),
        h('span', { class: 'num', text: String(r.total) }),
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

  $('#hp-note').textContent = !hasMax
    ? 'Type your Health above to see how much is left.'
    : left === 0
      ? `Out of health: ${c.damage} damage against ${c.health} Health.`
      : c.damage === 0
        ? 'No damage taken.'
        : `${c.damage} damage taken, ${left} of ${c.health} Health left.`;
}

/** Save a change to the selected character's health and/or damage, then redraw the card. */
function saveHealth(changes) {
  const c = selectedCharacter();
  if (!c) return;
  try {
    characterStore.update(c.id, { ...c, ...changes });
    state.characters = characterStore.list();
  } catch (err) {
    toast(err.message);
  }
  renderHealth();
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
  $('#hp-clear').addEventListener('click', () => saveHealth({ damage: 0 }));

  // Health and Damage can also be typed in directly.
  $('#hp-max').addEventListener('change', (e) => saveHealth({ health: clampHp(e.target.value) }));
  $('#hp-damage').addEventListener('change', (e) => saveHealth({ damage: clampHp(e.target.value) }));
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
  setBusy(state.busy);
}

function init() {
  buildStepper($('#boon-stepper'), 'boon');
  buildStepper($('#bane-stepper'), 'bane');
  renderBoonsBanes();
  renderDiceChips();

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

  const keep = $('#keep-bb');
  keep.checked = state.keepBB;
  keep.addEventListener('change', () => {
    state.keepBB = keep.checked;
    memory.set('keepBB', keep.checked);
  });

  const expr = $('#expr');
  expr.value = memory.get('expr', '');
  expr.addEventListener('input', () => memory.set('expr', expr.value));
  expr.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#roll-damage').click(); }
  });

  $('#roll-d20').addEventListener('click', () =>
    roll({ type: 'd20', label: state.attr && selectedCharacter() ? attributeLabel(state.attr) : '', modifiers: currentModifiers() }));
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
    if (!mods.length) return toast('Pick an attribute or add a bonus first, then save it.');
    saveShortcutFlow(
      { type: 'd20', attribute: selectedCharacter() ? state.attr : '', bonus: getBonus() },
      ['d20', ...mods.map((m) => `${m.label} ${signed(m.value)}`)].join(' + '),
    );
  });
  $('#save-damage').addEventListener('click', () => {
    const expression = expr.value.trim();
    if (!expression) return toast('Type some dice first, like 1d8+2.');
    saveShortcutFlow({ type: 'damage', expression }, `Damage ${expression}`);
  });

  initHealth();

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
