import { $, h, memory, toast } from './util.js';
import { openCharacterEditor, openShortcutSaver } from './editor.js';
import { initSettings } from './setup.js';
import { characterStore, MAX_ABILITIES, MAX_NOTES, MAX_ITEMS, MAX_QTY, MAX_SLOTS, MAX_COUNTER } from './characters.js';
import { openAbilityEditor } from './abilities.js';
import { performRoll } from './dice.js';
import { buildPayload, postToDiscord, describeOutcome, describeEffect } from './discord.js';
import { readHookFromHash } from './webhook.js';
import { SYSTEMS, SYSTEM_IDS, DEFAULT_SYSTEM, systemOf, targets, resolveTarget, swadePenalties } from './systems.js';

const TYPE_NAMES = { d20: 'd20', trait: 'Trait', damage: 'Damage', custom: 'Roll' };
const GUEST = '';

const HISTORY_LIMIT = 20;

/** Which character was picked last in a game ('' = rolling without one). Older saves only knew Weird Wizard. */
const savedSelection = (system) => memory.get(`selected:${system}`, system === DEFAULT_SYSTEM ? memory.get('selected', GUEST) : GUEST);
const savedSystem = memory.get('system', DEFAULT_SYSTEM);
const startSystem = SYSTEM_IDS.includes(savedSystem) ? savedSystem : DEFAULT_SYSTEM;

export const state = {
  system: startSystem,
  characters: [], // every saved character, from every game
  history: memory.get('history', []),
  selectedId: savedSelection(startSystem),
  guestName: memory.get('guest', ''),
  boons: 0, // Advantage in D&D 5e
  banes: 0, // Disadvantage in D&D 5e
  attr: memory.get('attr', ''), // what's picked in the roll menu ('' = nothing)
  busy: false,
};

/** The Discord webhook saved in this browser ('' if none). */
export const getWebhook = () => memory.get('webhook', '');
export const setWebhook = (url) => memory.set('webhook', url);

const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);
const sys = () => systemOf(state.system);
/** Characters of the game that's showing. */
const systemCharacters = () => state.characters.filter((c) => c.system === state.system);
export const selectedCharacter = () => systemCharacters().find((c) => c.id === state.selectedId) ?? null;
const rollerName = () => selectedCharacter()?.name ?? state.guestName.trim();

/* ------------------------------------------------------------------ */
/* Who's rolling                                                       */
/* ------------------------------------------------------------------ */

export function renderCharacters() {
  const wrap = $('#chars');
  wrap.replaceChildren();
  const list = systemCharacters();
  const choose = (id) => {
    state.selectedId = id;
    memory.set(`selected:${state.system}`, id);
    renderAll();
  };
  for (const c of list) {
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
      list.length ? 'Someone else' : 'Just me, no character'),
  );
  const isGuest = !selectedCharacter();
  $('#guest-row').hidden = !isGuest;
  $('#edit-char').hidden = isGuest;
}

/* ------------------------------------------------------------------ */
/* Boons & banes (Advantage & Disadvantage in 5e), modifiers           */
/* ------------------------------------------------------------------ */

function buildStepper(container, kind) {
  const bb = sys().bb;
  if (!bb || bb.advantage) {
    container.replaceChildren();
    container.update = () => {};
    return;
  }
  const label = kind === 'boon' ? bb.boon : bb.bane;
  const key = `${kind}s`;
  const value = h('div', { class: 'value', 'aria-live': 'polite' });
  const minus = h('button', { class: 'step-btn', type: 'button', 'aria-label': `Remove ${label.toLowerCase()}`, text: '−' });
  const plus = h('button', { class: 'step-btn', type: 'button', 'aria-label': `Add ${label.toLowerCase()}`, text: '+' });
  const update = () => {
    value.textContent = state[key];
    minus.disabled = state[key] <= 0;
    plus.disabled = state[key] >= bb.max;
  };
  minus.addEventListener('click', () => { state[key] = Math.max(0, state[key] - 1); renderBoonsBanes(); });
  plus.addEventListener('click', () => { state[key] = Math.min(bb.max, state[key] + 1); renderBoonsBanes(); });
  container.replaceChildren(minus, h('div', { class: 'mid' }, h('span', { class: 'label', text: label }), value), plus);
  container.update = update;
}

export function renderBoonsBanes() {
  $('#boon-stepper').update();
  $('#bane-stepper').update();
  renderAdvantageToggle();
  updatePreview();
}

/** D&D 5e: Advantage and Disadvantage as two buttons. Pick one, or tap it again to clear it. */
function renderAdvantageToggle() {
  const box = $('#adv-toggle');
  const on = sys().bb?.advantage === true;
  box.hidden = !on;
  if (!on) return;
  const chip = (label, key, other) =>
    h('button', {
      class: 'chip', type: 'button', role: 'radio', 'aria-checked': state[key] > 0,
      onclick: () => {
        state[key] = state[key] > 0 ? 0 : 1;
        state[other] = 0;
        renderBoonsBanes();
      },
    }, label);
  box.replaceChildren(chip(sys().bb.boon, 'boons', 'banes'), chip(sys().bb.bane, 'banes', 'boons'));
}

/** "2 boons" / "1 bane" / "1 advantage" for whatever is left after they cancel ('' if nothing is left). */
function netBoonBane(boons = 0, banes = 0) {
  const bb = sys().bb;
  const net = boons - banes;
  if (!bb || net === 0) return '';
  const n = Math.abs(net);
  return `${n} ${net > 0 ? bb.noun[0] : bb.noun[1]}${n > 1 && !bb.advantage ? 's' : ''}`;
}

/** The d20 setup as short text, e.g. "d20 + Strength +2 + Bonus +1 + 1 boon". */
function d20Summary(mods, boons, banes) {
  return ['d20', ...mods.map((m) => `${m.label} ${signed(m.value)}`), netBoonBane(boons, banes)].filter(Boolean).join(' + ');
}

/** The Savage Worlds setup as short text, e.g. "d8 + Wild d6 + Bonus +2". */
function traitSummary(target, mods, wild) {
  return [`d${target.trait.sides}`, wild ? 'Wild d6' : '', ...mods.map((m) => `${m.label} ${signed(m.value)}`)].filter(Boolean).join(' + ');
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

/** What the roll menu has picked right now (null if nothing usable). */
const currentTarget = () => resolveTarget(state.system, selectedCharacter(), state.attr);

/** Savage Worlds: the Wound and Fatigue penalties, unless the player unticked the box. */
function penaltyModifiers() {
  const c = selectedCharacter();
  if (state.system !== 'swade' || !c || !$('#sw-penalty').checked) return [];
  return swadePenalties(c.tracks);
}

/** What will be added right now, e.g. [{label:'Strength', value:2}, {label:'Bonus', value:1}]. */
function currentModifiers() {
  const bonus = getBonus();
  return [...(currentTarget()?.modifiers ?? []), ...(bonus ? [{ label: 'Bonus', value: bonus }] : [])];
}

function updatePreview() {
  const preview = $('#roll-preview');
  if (state.system === 'swade') {
    const t = currentTarget();
    preview.textContent = t ? `This will roll: ${traitSummary(t, [...currentModifiers(), ...penaltyModifiers()], $('#sw-wild').checked)}` : '';
    preview.hidden = !t;
    return;
  }
  preview.hidden = false;
  preview.textContent = `This will roll: ${d20Summary(currentModifiers(), state.boons, state.banes)}`;
}

/* ------------------------------------------------------------------ */
/* Roll menu and roll buttons                                          */
/* ------------------------------------------------------------------ */

const PICKER_TEXT = {
  ww: { label: 'Attribute', optional: true },
  dnd5e: { label: 'Roll', optional: true },
  swade: { label: 'Trait', optional: false },
};

/**
 * The "what are you rolling" picker: one toggle button per thing you can roll, grouped under small headings.
 * Tap a button to pick it, tap it again to un-pick it. Only one can be picked at a time.
 */
export function renderPicker() {
  const c = selectedCharacter();
  const s = sys();
  const text = PICKER_TEXT[s.id];
  const groups = targets(s.id, c);
  if (state.attr && !groups.some((g) => g.options.some((o) => o.key === state.attr))) state.attr = ''; // from another game, or deleted
  memory.set('attr', state.attr);

  $('#attr-label').replaceChildren(h('b', { text: text.label }), ' ', text.optional && h('span', { class: 'muted', text: '(optional)' }));
  const box = $('#attr-chips');
  box.hidden = groups.length === 0;
  $('#attr-hint').hidden = !(s.id === 'ww' && !c);
  $('#picker-field').hidden = groups.length === 0 && s.id !== 'ww'; // 5e needs a character to have anything to pick

  const choose = (key) => {
    state.attr = state.attr === key ? '' : key;
    renderPicker();
  };
  const many = groups.length > 1 || (groups[0]?.options.length ?? 0) > 6;
  box.replaceChildren(
    ...groups.map((g) =>
      h('div', { class: 'chip-group' },
        g.group && h('small', { class: 'group-label', text: g.group }),
        h('div', { class: 'chips' },
          ...g.options.map((o) =>
            h('button',
              {
                class: `chip${many ? ' compact' : ''}`, type: 'button', role: 'radio', 'aria-checked': state.attr === o.key,
                'aria-label': `${o.label} ${o.detail}`.trim(), // buttons show the short name; screen readers get the full one
                onclick: () => choose(o.key),
              },
              o.short,
              o.detail && h('span', { class: 'mod-value', text: o.detail })))))),
  );
  updatePreview();
}

/** The game-specific wording and visibility of the roll card, Abilities card and so on. */
function applyLabels() {
  const s = sys();
  $('#roll-h').textContent = s.rollTitle;
  $('#roll-d20').textContent = s.id === 'swade' ? 'Roll trait' : 'Roll d20';
  $('#bb-grid').hidden = !s.bb || s.bb.advantage;
  $('#sw-extra').hidden = s.id !== 'swade';
  $('#sw-toughness-field').hidden = s.id !== 'swade';
  $('#ab-h').textContent = s.titles.abilities;
  $('#eq-h').textContent = s.titles.equipment;
  $('#nt-h').textContent = s.titles.notes;
  $('#add-ability').textContent = `+ Add ${s.titles.add}`;
  document.body.dataset.system = s.id;
  refreshFoldLabels();
}

/** Savage Worlds: the penalty tick box, shown only while there is a penalty to apply. */
function renderSwExtras() {
  if (state.system !== 'swade') return;
  const c = selectedCharacter();
  const pen = c ? swadePenalties(c.tracks) : [];
  const total = pen.reduce((n, m) => n + m.value, 0);
  $('#sw-pen-row').hidden = pen.length === 0;
  $('#sw-pen-text').textContent = `Apply the Wound and Fatigue penalty (${signed(total)})`;
  updatePreview();
}

/** Savage Worlds: a character who isn't a Wild Card rolls without the Wild Die. */
function resetWildDie() {
  $('#sw-wild').checked = selectedCharacter()?.wildCard ?? true;
  state.wildFor = state.selectedId;
}

/** Work out the modifiers for a saved quick roll from the current character. */
function shortcutTarget(s) {
  const t = resolveTarget(state.system, selectedCharacter(), s.attribute);
  return t && { ...t, modifiers: [...t.modifiers, ...(s.bonus ? [{ label: 'Bonus', value: s.bonus }] : [])] };
}

function shortcutDetail(s) {
  if (s.type !== 'd20' && s.type !== 'trait') return s.expression;
  const t = shortcutTarget(s);
  if (!t) return 'Not available: edit this quick roll';
  const text = t.trait
    ? traitSummary(t, [...t.modifiers], selectedCharacter()?.wildCard !== false)
    : d20Summary(t.modifiers, s.boons, s.banes);
  return text + (s.withDamage ? ` · ${s.damage} damage` : '');
}

export function renderShortcuts() {
  const c = selectedCharacter();
  const list = c?.shortcuts ?? [];
  $('#shortcuts-card').hidden = list.length === 0;
  $('#shortcuts').replaceChildren(
    ...list.map((s) =>
      h(
        'button',
        { class: 'shortcut-btn roll-btn', type: 'button', disabled: state.busy, onclick: () => roll(() => shortcutRequest(s)) },
        h('b', { text: s.label }),
        h('small', { text: shortcutDetail(s) }),
      )),
  );
}

/**
 * Build the request for a d20 roll (Weird Wizard, D&D 5e) or a trait roll (Savage Worlds)
 * from a menu pick, a flat bonus, boons/banes and optional damage rolled together.
 */
function checkRequest({ key, bonus = 0, boons = 0, banes = 0, damage = '', label }) {
  const s = sys();
  const t = resolveTarget(s.id, selectedCharacter(), key);
  if (!t) {
    throw new Error(key ? 'That isn\'t on this character any more. Edit the quick roll.' : 'Pick what to roll first.');
  }
  const modifiers = [...t.modifiers, ...(bonus ? [{ label: 'Bonus', value: bonus }] : [])];
  const base = { label: label ?? t.label, damage };
  if (s.id === 'swade') {
    return {
      ...base, type: 'trait', trait: t.trait, modifiers: [...modifiers, ...penaltyModifiers()],
      wild: $('#sw-wild').checked, target: $('#sw-target').value || null, explodeDamage: true, toughness: toughness(),
    };
  }
  return { ...base, type: 'd20', modifiers, boons, banes, advantage: s.bb.advantage, crits: s.crits };
}

function shortcutRequest(s) {
  if (s.type === 'd20' || s.type === 'trait') {
    const max = sys().bb?.max ?? 0;
    // The quick roll's own boons/banes, plus any you've tapped in on the page for this roll.
    return checkRequest({
      key: s.attribute,
      bonus: s.bonus,
      boons: Math.min(max, (s.boons ?? 0) + state.boons),
      banes: Math.min(max, (s.banes ?? 0) + state.banes),
      damage: s.withDamage ? s.damage : '', // rolled together, posted as one Discord message
      label: s.label,
    });
  }
  return { type: s.type, label: s.label, expression: s.expression, explodeDamage: sys().id === 'swade', toughness: s.type === 'damage' ? toughness() : null };
}

/** Savage Worlds: the Toughness typed on the damage card (null if blank or another game). */
function toughness() {
  return sys().id === 'swade' ? $('#sw-toughness').value || null : null;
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

/** Start the next check fresh: no boons, banes, pick or bonus (and the Savage Worlds extras back to normal). */
function resetCheck() {
  state.boons = 0;
  state.banes = 0;
  state.attr = '';
  $('#sw-target').value = '';
  resetWildDie();
  setBonus(0);
  renderBoonsBanes();
  renderPicker();
}

/** Roll, show the result and post it to Discord. `requestOrBuilder` is a request, or a function that makes one. */
export async function roll(requestOrBuilder) {
  if (state.busy || nameIsMissing()) return;
  setBusy(true);
  try {
    const request = typeof requestOrBuilder === 'function' ? requestOrBuilder() : requestOrBuilder;
    const character = selectedCharacter();
    // The dice are rolled right here in the browser, then sent to Discord.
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
    if (request.type === 'd20' || request.type === 'trait') resetCheck();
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

/** A little group of dice with a caption: [d8: 6 3] */
const diceGroup = (caption, rolls, keptIndex, extraClass = '') =>
  h('span', { class: `dice-group ${extraClass}`.trim() },
    h('small', { text: caption }),
    rolls.map((v, i) => h('span', { class: `die ${keptIndex === undefined ? '' : i === keptIndex ? 'kept' : 'dropped'}`.trim() }, String(v))));

function renderBreakdown(r) {
  const wrap = h('div', { class: 'breakdown' });
  const modifiers = () => {
    for (const m of r.modifiers) {
      if (!m.value && !m.label) continue;
      wrap.append(op(m.value < 0 ? '−' : '+'), h('span', { class: 'die mod' }, h('small', { text: m.label || 'mod' }), String(Math.abs(m.value))));
    }
  };
  if (r.trait) {
    // Savage Worlds: the trait die (and any aces) beside the Wild Die; the higher total is the one used.
    wrap.append(
      diceGroup(`d${r.trait.sides}${r.trait.rolls.length > 1 ? ' (aced)' : ''}`, r.trait.rolls, undefined, r.kept === 'trait' ? 'used' : 'unused'),
    );
    if (r.wild) wrap.append(op('|'), diceGroup(`wild d6${r.wild.rolls.length > 1 ? ' (aced)' : ''}`, r.wild.rolls, undefined, r.kept === 'wild' ? 'used' : 'unused'));
    modifiers();
  } else if (r.d20 !== undefined) {
    if (r.rolled) {
      // Advantage or disadvantage: both d20s, with the one that counts highlighted.
      wrap.append(diceGroup(`d20 · ${r.advantage}`, r.rolled, r.rolled.indexOf(r.d20)));
    } else {
      wrap.append(h('span', { class: 'die d20' }, h('small', { text: 'd20' }), String(r.d20)));
    }
    modifiers();
  } else {
    r.groups.forEach((g, i) => {
      if (i > 0 || g.sign < 0) wrap.append(op(g.sign < 0 ? '−' : '+'));
      if (g.rolls) {
        wrap.append(diceGroup(`${g.count}d${g.sides}${g.aced ? ' (aced)' : ''}`, g.rolls));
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
    ? [r.label, `${TYPE_NAMES[r.type]} + Damage`].filter(Boolean).join(' · ')
    : [TYPE_NAMES[r.type], r.label].filter(Boolean).join(' · ');
}

function showResult(r) {
  const title = rollTitle(r);
  const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const cancel = r.boons && r.banes
    ? `${plural(r.boons, 'boon')} and ${plural(r.banes, 'bane')} ${r.boons === r.banes ? 'cancelled out' : 'partly cancelled'}.`
    : r.advantageCancelled && !r.advantage ? 'Advantage and disadvantage cancel out.' : '';
  const verdict = describeOutcome(r);
  const bad = r.outcome === 'failure' || r.outcome === 'critical failure' || r.natural === 'natural 1';
  const flag = r.natural
    ? (r.natural === 'critical hit' ? 'Natural 20: critical hit!' : 'Natural 1')
    : verdict;
  const effect = describeEffect(r); // Savage Worlds: Wounds from a damage roll
  $('#result').replaceChildren(
    h('div', { class: 'result' },
      h('div', { class: 'result-head' }, h('b', { text: r.name }), ` — ${title}`),
      r.damage && h('div', { class: 'to-hit', text: 'To Hit' }),
      h('div', { class: 'total pop', text: String(r.total) }),
      renderBreakdown(r),
      cancel && h('div', { class: 'cancel-note', text: cancel }),
      flag && h('div', { class: `flag ${bad ? 'bad' : 'good'}`, text: flag }),
      effect && h('div', { class: 'flag neutral', text: effect }),
      r.damage && h('div', { class: 'damage-part' },
        h('div', { class: 'damage-head' }, 'Damage ', h('b', { text: String(r.damage.total) }), r.damage.critical ? ' (dice doubled)' : ''),
        renderBreakdown(r.damage),
        describeEffect(r.damage) && h('div', { class: 'flag neutral damage-flag', text: describeEffect(r.damage) })),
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
/* Stats, health & damage (tracked separately, saved on the character) */
/* ------------------------------------------------------------------ */

const MAX_HP = 999;
const clampHp = (n) => Math.max(0, Math.min(MAX_HP, Math.trunc(Number(n)) || 0));
const TRACK_MAX = { wounds: 9, fatigue: 9, bennies: 99 };

export function renderHealth() {
  const c = selectedCharacter();
  $('#health-card').hidden = !c;
  if (!c) return;
  const s = sys();

  // Three short stat boxes whose names depend on the game.
  [1, 2, 3].forEach((i) => {
    $(`#st-${i}-label`).textContent = s.stats[i - 1];
    $(`#st-${i}`).value = c[`stat${i}`];
    $(`#st-${i}`).inputMode = i < 3 || s.id === 'swade' ? 'numeric' : 'text';
  });

  const classic = s.tracker === 'health';
  $('#health-tracker').hidden = !classic;
  $('#swade-tracker').hidden = classic;
  if (!classic) {
    for (const key of Object.keys(TRACK_MAX)) $(`#tr-${key}`).value = String(c.tracks[key]);
    renderSwExtras();
    return;
  }

  $('#hp-max-label').textContent = s.health.max;
  $('#hp-damage-label').textContent = s.health.damage;
  $('#hp-left-label').textContent = s.health.left;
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
 * and `words()` gives the wording ({ noun, plural, placeholder }), which can change with the game.
 */
function createEntryCard({ field, words, cardId, listId, addId, max }) {
  const expanded = new Set(); // which entries are open, so they stay open after an edit

  function render() {
    const c = selectedCharacter();
    $(cardId).hidden = !c;
    if (!c) return;
    const entries = c[field];
    const { noun, plural, placeholder } = words();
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
    const { noun, plural, placeholder } = words();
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
  field: 'abilities', max: MAX_ABILITIES,
  words: () => ({ noun: sys().titles.ability, plural: sys().titles.abilities_plural, placeholder: sys().abilityExample }),
  cardId: '#abilities-card', listId: '#ability-list', addId: '#add-ability',
});
export const renderNotes = createEntryCard({
  field: 'notes', max: MAX_NOTES,
  words: () => ({ noun: 'note', plural: 'notes', placeholder: 'The innkeeper owes me a favour' }),
  cardId: '#notes-card', listId: '#note-list', addId: '#add-note',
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

/* ------------------------------------------------------------------ */
/* D&D 5e spell slots                                                  */
/* ------------------------------------------------------------------ */

/** Save one level's slots (or all of them) and return what was stored. */
function saveSlots(slots) {
  saveFields({ spellSlots: slots });
  return selectedCharacter().spellSlots;
}

function slotRow(level, row) {
  const boxes = h('div', { class: 'slot-boxes' });
  const none = h('span', { class: 'slot-none', text: '—' });
  const draw = (slots, spent) => {
    boxes.replaceChildren(
      ...(slots === 0
        ? [none]
        : Array.from({ length: slots }, (_, k) =>
            h('label', { class: 'slot-box' },
              h('input', {
                type: 'checkbox', checked: k < spent, 'aria-label': `Level ${level + 1} slot ${k + 1} spent`,
                onchange: () => {
                  const spentNow = boxes.querySelectorAll('input:checked').length;
                  commit({ spent: spentNow });
                },
              })))),
    );
  };
  const input = h('input', {
    type: 'number', min: 0, max: MAX_SLOTS, step: 1, value: row.slots, inputmode: 'numeric', 'aria-label': `Level ${level + 1} slots`,
    onchange: (e) => {
      const n = Math.max(0, Math.min(MAX_SLOTS, Math.trunc(Number(e.target.value)) || 0));
      commit({ slots: n });
    },
  });
  function commit(patch) {
    const c = selectedCharacter();
    if (!c) return;
    const all = c.spellSlots.map((x, i) => (i === level ? { ...x, ...patch } : x));
    try {
      const saved = saveSlots(all)[level];
      input.value = saved.slots;
      draw(saved.slots, saved.spent);
    } catch (err) {
      toast(err.message);
    }
  }
  draw(row.slots, row.spent);
  return h('div', { class: 'slot-row' }, h('div', { class: 'slot-level', text: String(level + 1) }), input, boxes);
}

export function renderSlots() {
  const c = selectedCharacter();
  const show = state.system === 'dnd5e' && Boolean(c);
  $('#slots-card').hidden = !show;
  if (!show) return;
  $('#slots-list').replaceChildren(...c.spellSlots.map((row, i) => slotRow(i, row)));
}

function resetSlots() {
  const c = selectedCharacter();
  if (!c) return;
  try {
    saveSlots(c.spellSlots.map((x) => ({ ...x, spent: 0 })));
  } catch (err) {
    toast(err.message);
  }
  renderSlots();
}

/* ------------------------------------------------------------------ */
/* Savage Worlds Power Points and Ammo                                 */
/* ------------------------------------------------------------------ */

const RESOURCES = [
  { key: 'pp', label: 'Power Points', refill: 'Recharge' },
  { key: 'ammo', label: 'Ammo', refill: 'Reload' },
];

function resourceRow({ key, label, refill }, value) {
  const cur = h('input', { type: 'number', min: 0, max: MAX_COUNTER, step: 1, value: value.cur, inputmode: 'numeric', 'aria-label': `${label} left` });
  const max = h('input', { type: 'number', min: 0, max: MAX_COUNTER, step: 1, value: value.max, inputmode: 'numeric', 'aria-label': `${label} maximum` });
  const commit = (patch) => {
    const c = selectedCharacter();
    if (!c) return;
    try {
      saveFields({ [key]: { ...c[key], ...patch } });
    } catch (err) {
      toast(err.message);
    }
    const saved = selectedCharacter()[key];
    cur.value = saved.cur;
    max.value = saved.max;
  };
  const clamp = (n) => Math.max(0, Math.min(MAX_COUNTER, Math.trunc(Number(n)) || 0));
  cur.addEventListener('change', () => commit({ cur: clamp(cur.value) }));
  max.addEventListener('change', () => commit({ max: clamp(max.value) }));
  const bump = (by) => commit({ cur: clamp(Number(cur.value) + by) });
  return h('div', { class: 'res' },
    h('div', { class: 'res-name', text: label }),
    h('div', { class: 'res-controls' },
      h('button', { class: 'step-btn', type: 'button', text: '−', 'aria-label': `Use one ${label.toLowerCase()}`, onclick: () => bump(-1) }),
      cur,
      h('span', { class: 'slash', 'aria-hidden': 'true', text: '/' }),
      max,
      h('button', { class: 'step-btn', type: 'button', text: '+', 'aria-label': `Gain one ${label.toLowerCase()}`, onclick: () => bump(1) }),
      h('button', {
        class: 'btn small ghost refill', type: 'button', text: refill,
        title: `Fill ${label} back up to the maximum`,
        onclick: () => { const c = selectedCharacter(); if (c && c[key].max > 0) commit({ cur: c[key].max }); },
      })));
}

export function renderResources() {
  const c = selectedCharacter();
  const show = state.system === 'swade' && Boolean(c);
  $('#resources-card').hidden = !show;
  if (!show) return;
  $('#resources-list').replaceChildren(...RESOURCES.map((r) => resourceRow(r, c[r.key])));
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

  // The three stat boxes (Defense / Speed / Size and so on) are short notes saved as typed.
  for (const i of [1, 2, 3]) {
    $(`#st-${i}`).addEventListener('change', (e) => saveHealth({ [`stat${i}`]: e.target.value }));
  }

  // Savage Worlds: Wounds, Fatigue and Bennies.
  const setTrack = (key, value) => {
    const c = selectedCharacter();
    if (!c) return;
    const n = Math.max(0, Math.min(TRACK_MAX[key], Math.trunc(Number(value)) || 0));
    saveHealth({ tracks: { ...c.tracks, [key]: n } });
  };
  for (const key of Object.keys(TRACK_MAX)) {
    $(`#tr-${key}`).addEventListener('change', (e) => setTrack(key, e.target.value));
  }
  for (const btn of document.querySelectorAll('[data-track]')) {
    btn.addEventListener('click', () => {
      const c = selectedCharacter();
      if (c) setTrack(btn.dataset.track, c.tracks[btn.dataset.track] + Number(btn.dataset.by));
    });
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
  memory.set(`selected:${state.system}`, state.selectedId);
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
  if (state.wildFor !== state.selectedId) resetWildDie(); // the Wild Die tick follows whoever is picked
  renderHealth();
  renderPicker();
  renderShortcuts();
  renderSlots();
  renderResources();
  renderAbilities();
  renderEquipment();
  renderNotes();
  renderSwExtras();
  setBusy(state.busy);
}

/** Switch to another game: its characters, roll menu, stat names and card titles. */
function applySystem(id) {
  state.system = id;
  memory.set('system', id);
  state.selectedId = savedSelection(id);
  if (state.selectedId !== GUEST && !selectedCharacter()) state.selectedId = GUEST;
  // The first time a game is opened, start on its first character instead of "someone else".
  const chosenBefore = memory.get(`selected:${id}`, null) !== null || (id === DEFAULT_SYSTEM && memory.get('selected', null) !== null);
  if (!chosenBefore && systemCharacters()[0]) state.selectedId = systemCharacters()[0].id;
  state.boons = 0;
  state.banes = 0;
  state.attr = '';
  state.wildFor = null;
  $('#system-select').value = id;
  $('#sw-target').value = '';
  buildStepper($('#boon-stepper'), 'boon');
  buildStepper($('#bane-stepper'), 'bane');
  applyLabels();
  setBonus(0);
  renderBoonsBanes();
  renderAll();
}

/* ------------------------------------------------------------------ */
/* Collapsible cards (remembered in this browser)                      */
/* ------------------------------------------------------------------ */

const foldLabelers = [];
/** Card titles change with the game, so the ▾ buttons' spoken names are refreshed too. */
function refreshFoldLabels() {
  for (const fn of foldLabelers) fn();
}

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
    foldLabelers.push(apply);
    apply();
  }
}

function init() {
  initFolding();

  // The game menu at the top left.
  const menu = $('#system-select');
  menu.replaceChildren(...SYSTEM_IDS.map((id) => h('option', { value: id, text: SYSTEMS[id].name })));
  menu.addEventListener('change', () => applySystem(menu.value));

  bonusInput().addEventListener('input', updatePreview);
  bonusInput().addEventListener('change', () => setBonus(getBonus()));
  $('#bonus-minus').addEventListener('click', () => setBonus(getBonus() - 1));
  $('#bonus-plus').addEventListener('click', () => setBonus(getBonus() + 1));

  $('#sw-wild').addEventListener('change', updatePreview);
  $('#sw-penalty').addEventListener('change', updatePreview);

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
    roll(() => checkRequest({ key: state.attr, bonus: getBonus(), boons: state.boons, banes: state.banes })));
  // Savage Worlds damage dice ace (a maximum roll is rolled again and added).
  $('#roll-damage').addEventListener('click', () => roll({ type: 'damage', expression: expr.value, explodeDamage: sys().id === 'swade', toughness: toughness() }));
  $('#roll-custom').addEventListener('click', () => roll({ type: 'custom', expression: expr.value }));

  $('#new-char').addEventListener('click', () =>
    openCharacterEditor(null, {
      system: state.system,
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
    const s = sys();
    const bonus = getBonus();
    const { boons, banes } = state;
    const nothingPicked = s.id === 'swade' ? !state.attr : !state.attr && !bonus && !netBoonBane(boons, banes);
    if (nothingPicked) return toast('Pick what to roll (or set a bonus) first, then save it.');
    const t = currentTarget();
    const mods = currentModifiers();
    saveShortcutFlow(
      { type: s.rollType, attribute: state.attr, bonus, boons, banes },
      t?.trait ? traitSummary(t, mods, true) : d20Summary(mods, boons, banes),
    );
  });
  $('#save-damage').addEventListener('click', () => {
    const expression = expr.value.trim();
    if (!expression) return toast('Type some dice first, like 1d8+2.');
    saveShortcutFlow({ type: 'damage', expression }, `Damage ${expression}`);
  });

  initHealth();
  $('#slots-reset').addEventListener('click', resetSlots);
  $('#add-item').addEventListener('click', addItem);
  $('#sort-items').addEventListener('click', sortItems);

  initSettings({
    getWebhook,
    setWebhook,
    onChange: refreshStatus,
    onCharactersChanged: () => loadCharacters({ force: true }),
  });

  connectFromLink();
  characterStore.reload();
  state.characters = characterStore.list();
  state.loadedOnce = true;
  applySystem(state.system);
  refreshStatus();
  renderHistory();

  // Keep several tabs of the same browser in sync (characters / webhook changed elsewhere).
  window.addEventListener('storage', (e) => {
    if (e.key === 'sotww.characters') loadCharacters();
    if (e.key === 'sotww.webhook') refreshStatus();
  });
}

init();
