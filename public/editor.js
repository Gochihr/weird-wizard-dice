// The "New / Edit character" dialog and the "Save as quick roll" dialog.

import { $, h } from './util.js';
import { characterStore as characters } from './characters.js';
import { MAX_BOONS_BANES } from './dice.js';

const COLORS = ['#8e6bd8', '#e5484d', '#f5a524', '#3ddc84', '#3ea6ff', '#ec6cb9', '#9ca3af', '#14b8a6'];
const ATTRIBUTES = [
  ['strength', 'Strength'],
  ['agility', 'Agility'],
  ['intellect', 'Intellect'],
  ['will', 'Will'],
];
const SHORTCUT_TYPES = [
  ['d20', 'd20 roll'],
  ['damage', 'Damage'],
  ['custom', 'Other dice'],
];

let draft = null;
let callbacks = {};
let isNew = true;
let deleteArmed = null;

function showError(box, message) {
  box.textContent = message;
  box.hidden = !message;
}

/* ------------------------------ character dialog ------------------------------ */

function renderSwatches() {
  $('#c-swatches').replaceChildren(
    ...COLORS.map((color) => {
      const el = h('button', {
        class: 'swatch', type: 'button', role: 'radio', 'aria-label': `Colour ${color}`,
        'aria-checked': draft.color === color,
        onclick: () => { draft.color = color; renderSwatches(); },
      });
      el.style.background = color;
      return el;
    }),
  );
}

function renderMods() {
  $('#c-mods').replaceChildren(
    ...ATTRIBUTES.map(([key, label]) =>
      h('label', { class: 'field' },
        h('span', { text: label }),
        h('input', {
          type: 'number', min: -20, max: 20, step: 1, value: draft.mods[key] ?? 0,
          oninput: (e) => { draft.mods[key] = e.target.value; },
        })),
    ),
  );
}

function shortcutRow(s, index) {
  const field = (label, input, extra = '') => h('label', { class: `field ${extra}`.trim() }, h('span', { text: label }), input);
  const isRoll = s.type === 'd20';
  const count = (key, label) =>
    field(label, h('select', { onchange: (e) => { s[key] = Number(e.target.value); } },
      ...Array.from({ length: MAX_BOONS_BANES + 1 }, (_, n) =>
        h('option', { value: String(n), text: String(n), selected: n === (s[key] ?? 0) }))));
  // Only shown while "Roll damage together" is ticked.
  const damageInput = h('input', { value: s.damage ?? '', maxlength: 80, placeholder: '1d8+2', autocapitalize: 'off', spellcheck: false, oninput: (e) => { s.damage = e.target.value; } });
  const damageField = field('Damage dice', damageInput, 'full');
  damageField.hidden = !s.withDamage;
  const row = h('div', { class: 'sc-edit' },
    field('Name', h('input', { value: s.label ?? '', maxlength: 40, placeholder: 'Longsword', oninput: (e) => { s.label = e.target.value; } }), 'name'),
    field('Type', h('select', {
      onchange: (e) => {
        s.type = e.target.value;
        if (s.type === 'd20') { s.attribute ??= ''; s.bonus ??= 0; s.boons ??= 0; s.banes ??= 0; s.withDamage ??= false; s.damage ??= ''; } else { s.expression ??= ''; }
        renderShortcutRows();
      },
    }, ...SHORTCUT_TYPES.map(([value, text]) => h('option', { value, text, selected: value === s.type }))), 'type'),
    h('button', { class: 'btn small danger', type: 'button', 'aria-label': `Remove quick roll ${s.label || index + 1}`, text: '✕', onclick: () => { draft.shortcuts.splice(index, 1); renderShortcutRows(); } }),
    ...(isRoll
      ? [
          field('Attribute', h('select', { onchange: (e) => { s.attribute = e.target.value; } },
            ...[['', 'None'], ...ATTRIBUTES].map(([value, text]) => h('option', { value, text, selected: value === (s.attribute ?? '') })))),
          field('Bonus', h('input', { type: 'number', min: -99, max: 99, value: s.bonus ?? 0, oninput: (e) => { s.bonus = e.target.value; } })),
          count('boons', 'Boons'),
          count('banes', 'Banes'),
          h('label', { class: 'check-line full' },
            h('input', {
              type: 'checkbox', checked: Boolean(s.withDamage),
              onchange: (e) => { s.withDamage = e.target.checked; damageField.hidden = !e.target.checked; if (e.target.checked) damageInput.focus(); },
            }),
            'Roll damage together'),
          damageField,
        ]
      : [field('Dice', h('input', { value: s.expression ?? '', maxlength: 80, placeholder: '1d8+2', autocapitalize: 'off', spellcheck: false, oninput: (e) => { s.expression = e.target.value; } }), 'dice')]),
  );
  return row;
}

function renderShortcutRows() {
  $('#c-shortcuts').replaceChildren(...draft.shortcuts.map(shortcutRow));
}

function resetDeleteButton() {
  const btn = $('#c-delete');
  clearTimeout(deleteArmed);
  deleteArmed = null;
  btn.textContent = 'Delete character';
}

export function openCharacterEditor(character, handlers = {}) {
  callbacks = handlers;
  isNew = !character;
  draft = structuredClone(
    character ?? { name: '', color: COLORS[0], avatarUrl: '', mods: {}, shortcuts: [] },
  );
  $('#char-title').textContent = isNew ? 'New character' : `Edit ${character.name}`;
  $('#c-name').value = draft.name;
  $('#c-avatar').value = draft.avatarUrl ?? '';
  $('#c-health').value = draft.health ? String(draft.health) : '';
  $('#c-delete').hidden = isNew;
  showError($('#c-error'), '');
  resetDeleteButton();
  renderSwatches();
  renderMods();
  renderShortcutRows();
  $('#char-dialog').showModal();
  $('#c-name').focus();
}

async function saveCharacter(event) {
  event.preventDefault();
  const error = $('#c-error');
  draft.name = $('#c-name').value.trim();
  draft.avatarUrl = $('#c-avatar').value.trim();
  draft.health = $('#c-health').value; // damage is left as it was; it's tracked on the main page
  if (!draft.name) {
    showError(error, 'Give your character a name.');
    $('#c-name').focus();
    return;
  }
  try {
    const body = {
      ...draft,
      shortcuts: draft.shortcuts.map((s) => ({
        ...s,
        label: (s.label ?? '').trim(),
        expression: (s.expression ?? '').trim(),
        damage: (s.damage ?? '').trim(),
      })),
    };
    const character = isNew ? characters.create(body) : characters.update(draft.id, body);
    if (!character) throw new Error('That character no longer exists. Close this and reload the page.');
    $('#char-dialog').close();
    callbacks.onSaved?.(character);
  } catch (err) {
    showError(error, err.message);
  }
}

async function deleteCharacter() {
  const btn = $('#c-delete');
  if (!deleteArmed) {
    btn.textContent = 'Really delete? Tap again';
    deleteArmed = setTimeout(resetDeleteButton, 4000);
    return;
  }
  try {
    characters.remove(draft.id);
    $('#char-dialog').close();
    callbacks.onDeleted?.();
  } catch (err) {
    showError($('#c-error'), err.message);
  }
}

/* ------------------------------ save-as-quick-roll dialog ------------------------------ */

let pendingShortcut = null;

/** Ask for a name, then add `shortcut` to `character` and save it. */
export function openShortcutSaver(character, shortcut, summary, onSaved) {
  pendingShortcut = { character, shortcut, onSaved };
  $('#sc-summary').textContent = `${character.name}: ${summary}`;
  $('#sc-label').value = '';
  showError($('#sc-error'), '');
  $('#sc-dialog').showModal();
  $('#sc-label').focus();
}

async function saveShortcut(event) {
  event.preventDefault();
  const label = $('#sc-label').value.trim();
  if (!label) {
    showError($('#sc-error'), 'Give it a name so you can find it later.');
    return;
  }
  const { character, shortcut, onSaved } = pendingShortcut;
  try {
    const body = { ...character, shortcuts: [...character.shortcuts, { ...shortcut, label }] };
    const saved = characters.update(character.id, body);
    if (!saved) throw new Error('That character no longer exists. Reload the page.');
    $('#sc-dialog').close();
    onSaved?.(saved);
  } catch (err) {
    showError($('#sc-error'), err.message);
  }
}

/* ------------------------------ wiring ------------------------------ */

$('#char-form').addEventListener('submit', saveCharacter);
$('#c-cancel').addEventListener('click', () => $('#char-dialog').close());
$('#c-delete').addEventListener('click', deleteCharacter);
$('#c-add-sc').addEventListener('click', () => {
  if (draft.shortcuts.length >= 24) return showError($('#c-error'), 'That\'s the most quick rolls you can save.');
  draft.shortcuts.push({ label: '', type: 'd20', attribute: '', bonus: 0, boons: 0, banes: 0, withDamage: false, damage: '' });
  renderShortcutRows();
  $('#c-shortcuts').lastElementChild?.querySelector('input')?.focus();
});
$('#sc-form').addEventListener('submit', saveShortcut);
$('#sc-cancel').addEventListener('click', () => $('#sc-dialog').close());
