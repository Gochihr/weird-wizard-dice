// The "New / Edit character" dialog and the "Save as quick roll" dialog.
// What the dialog shows depends on the game the character belongs to.

import { $, h } from './util.js';
import { characterStore as characters } from './characters.js';
import { makeId } from './dice.js';
import { systemOf, targets, abilityMod, SKILLS_5E, DIE_SIDES } from './systems.js';

const COLORS = ['#8e6bd8', '#e5484d', '#f5a524', '#3ddc84', '#3ea6ff', '#ec6cb9', '#9ca3af', '#14b8a6'];

let draft = null;
let sys = null;
let callbacks = {};
let isNew = true;
let deleteArmed = null;

function showError(box, message) {
  box.textContent = message;
  box.hidden = !message;
}

const field = (label, input, extra = '') => h('label', { class: `field ${extra}`.trim() }, h('span', { text: label }), input);
const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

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

const ATTR_TITLES = { ww: 'Attribute modifiers', dnd5e: 'Ability scores', swade: 'Attributes' };

/** Attributes: a modifier (Weird Wizard), a score (5e) or a die (Savage Worlds) for each. */
function renderMods() {
  $('#c-mods').replaceChildren(
    ...sys.attrs.map((a) => {
      let control;
      let hint = null;
      const current = draft.mods[a.key] ?? sys.attrDefault;
      if (sys.attrKind === 'die') {
        control = h('select', { onchange: (e) => { draft.mods[a.key] = Number(e.target.value); renderShortcutRows(); } },
          ...DIE_SIDES.map((n) => h('option', { value: String(n), text: `d${n}`, selected: n === Number(current) })));
      } else {
        control = h('input', {
          type: 'number', min: sys.attrMin, max: sys.attrMax, step: 1, value: current,
          oninput: (e) => {
            draft.mods[a.key] = e.target.value;
            if (hint) hint.textContent = `(${signed(abilityMod(e.target.value))})`;
          },
          onchange: () => renderShortcutRows(),
        });
        if (sys.attrKind === 'score') hint = h('span', { class: 'muted', text: `(${signed(abilityMod(current))})` });
      }
      return h('label', { class: 'field' }, h('span', {}, a.label, hint && ' ', hint), control);
    }),
  );
}

/** The part of the dialog that only some games have: 5e level and proficiencies, Savage Worlds skills. */
function renderExtra() {
  const box = $('#c-extra');
  if (sys.id === 'dnd5e') {
    const saves = h('div', { class: 'mods-grid' },
      ...sys.attrs.map((a) =>
        h('label', { class: 'check-line' },
          h('input', {
            type: 'checkbox', checked: Boolean(draft.profs?.[`save:${a.key}`]),
            onchange: (e) => { (draft.profs ??= {})[`save:${a.key}`] = e.target.checked ? 1 : 0; renderShortcutRows(); },
          }),
          a.label)));
    const skills = h('div', { class: 'prof-grid' },
      ...SKILLS_5E.map((k) =>
        h('label', { class: 'prof-row' },
          h('span', {}, k.label, ' ', h('span', { class: 'muted', text: k.ability.toUpperCase() })),
          h('select', { onchange: (e) => { (draft.profs ??= {})[`skill:${k.key}`] = Number(e.target.value); renderShortcutRows(); } },
            ...[['0', '—'], ['1', 'Proficient'], ['2', 'Expertise']].map(([v, t]) =>
              h('option', { value: v, text: t, selected: Number(draft.profs?.[`skill:${k.key}`] ?? 0) === Number(v) }))))));
    box.replaceChildren(
      h('div', { class: 'mods-grid' },
        field('Level', h('input', {
          type: 'number', min: 1, max: 20, step: 1, value: draft.level ?? 1,
          oninput: (e) => { draft.level = e.target.value; },
          onchange: () => renderShortcutRows(),
        })),
        field('Spellcasting ability', h('select', { onchange: (e) => { draft.castAbility = e.target.value; renderShortcutRows(); } },
          ...sys.attrs.map((a) => h('option', { value: a.key, text: a.label, selected: a.key === (draft.castAbility ?? 'int') }))))),
      h('details', { class: 'field' },
        h('summary', { text: 'Proficiencies (saving throws and skills)' }),
        h('h3', { text: 'Saving throws' }), saves,
        h('h3', { text: 'Skills' }), skills),
    );
    return;
  }

  if (sys.id === 'swade') {
    const rows = h('div', { id: 'c-skill-rows' });
    const drawRows = () => rows.replaceChildren(
      ...draft.skills.map((s, i) =>
        h('div', { class: 'skill-edit' },
          h('input', {
            value: s.name ?? '', maxlength: 30, placeholder: 'Fighting', 'aria-label': 'Skill name',
            oninput: (e) => { s.name = e.target.value; },
            onchange: () => renderShortcutRows(),
          }),
          h('select', { 'aria-label': 'Skill die', onchange: (e) => { s.sides = Number(e.target.value); renderShortcutRows(); } },
            ...DIE_SIDES.map((n) => h('option', { value: String(n), text: `d${n}`, selected: n === Number(s.sides) }))),
          h('button', {
            class: 'btn small danger', type: 'button', text: '✕', 'aria-label': `Remove ${s.name || 'skill'}`,
            onclick: () => { draft.skills.splice(i, 1); drawRows(); renderShortcutRows(); },
          }))));
    drawRows();
    box.replaceChildren(
      h('label', { class: 'check-line' },
        h('input', { type: 'checkbox', checked: draft.wildCard !== false, onchange: (e) => { draft.wildCard = e.target.checked; } }),
        'Wild Card (rolls the Wild Die)'),
      h('h3', { text: 'Skills' }),
      h('p', { class: 'hint', text: 'Add the skills your character has, with their dice. Anything else can be rolled as Unskilled.' }),
      rows,
      h('div', { class: 'row' },
        h('button', {
          class: 'btn small ghost', type: 'button', text: '+ Add a skill',
          onclick: () => {
            if (draft.skills.length >= 40) return;
            draft.skills.push({ id: makeId(), name: '', sides: 6 });
            drawRows();
            rows.lastElementChild?.querySelector('input')?.focus();
          },
        })),
    );
    return;
  }

  box.replaceChildren();
}

function shortcutRow(s, index) {
  const isRoll = s.type === 'd20' || s.type === 'trait';
  const bb = sys.bb;
  const pickerLabel = { ww: 'Attribute', dnd5e: 'Roll', swade: 'Trait' }[sys.id];
  const blank = { ww: 'None', dnd5e: 'Just a d20', swade: 'Choose…' }[sys.id];
  const count = (key, label) =>
    field(label, h('select', { onchange: (e) => { s[key] = Number(e.target.value); } },
      ...Array.from({ length: bb.max + 1 }, (_, n) =>
        h('option', { value: String(n), text: String(n), selected: n === (s[key] ?? 0) }))));
  // Only shown while "Roll damage together" is ticked.
  const damageInput = h('input', { value: s.damage ?? '', maxlength: 80, placeholder: '1d8+2', autocapitalize: 'off', spellcheck: false, oninput: (e) => { s.damage = e.target.value; } });
  const damageField = field('Damage dice', damageInput, 'full');
  damageField.hidden = !s.withDamage;
  const groups = targets(sys.id, draft);

  return h('div', { class: 'sc-edit' },
    field('Name', h('input', { value: s.label ?? '', maxlength: 40, placeholder: 'Longsword', oninput: (e) => { s.label = e.target.value; } }), 'name'),
    field('Type', h('select', {
      onchange: (e) => {
        s.type = e.target.value;
        if (s.type === sys.rollType) { s.attribute ??= ''; s.bonus ??= 0; s.boons ??= 0; s.banes ??= 0; s.withDamage ??= false; s.damage ??= ''; } else { s.expression ??= ''; }
        renderShortcutRows();
      },
    }, ...[[sys.rollType, sys.id === 'swade' ? 'Trait roll' : 'd20 roll'], ['damage', 'Damage'], ['custom', 'Other dice']]
      .map(([value, text]) => h('option', { value, text, selected: value === s.type }))), 'type'),
    h('button', { class: 'btn small danger', type: 'button', 'aria-label': `Remove quick roll ${s.label || index + 1}`, text: '✕', onclick: () => { draft.shortcuts.splice(index, 1); renderShortcutRows(); } }),
    ...(isRoll
      ? [
          field(pickerLabel, h('select', { onchange: (e) => { s.attribute = e.target.value; } },
            h('option', { value: '', text: blank, selected: !s.attribute }),
            ...groups.map((g) =>
              h('optgroup', { label: g.group || pickerLabel },
                ...g.options.map((o) => h('option', { value: o.key, text: o.detail ? `${o.label} (${o.detail})` : o.label, selected: o.key === s.attribute }))))), sys.picker === 'select' ? 'attr-wide' : ''),
          field('Bonus', h('input', { type: 'number', min: -99, max: 99, value: s.bonus ?? 0, oninput: (e) => { s.bonus = e.target.value; } })),
          ...(bb ? [count('boons', bb.boon), count('banes', bb.bane)] : []),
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
  sys = systemOf(character?.system ?? handlers.system);
  draft = structuredClone(
    character ?? {
      system: sys.id, name: '', color: COLORS[0], avatarUrl: '', mods: {}, level: 1, castAbility: 'int',
      profs: {}, skills: [], wildCard: true, shortcuts: [],
    },
  );
  $('#char-title').textContent = isNew ? `New ${sys.name} character` : `Edit ${character.name}`;
  $('#c-name').value = draft.name;
  $('#c-avatar').value = draft.avatarUrl ?? '';
  $('#c-health-field').hidden = sys.tracker !== 'health';
  $('#c-health-label').textContent = sys.health?.max ?? 'Health';
  $('#c-health').value = draft.health ? String(draft.health) : '';
  $('#c-attr-h').textContent = ATTR_TITLES[sys.id];
  $('#c-attr-help').textContent = `${sys.attrHelp} These are used when you pick what to roll.`;
  $('#c-delete').hidden = isNew;
  showError($('#c-error'), '');
  resetDeleteButton();
  renderSwatches();
  renderMods();
  renderExtra();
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
  draft.shortcuts.push({ label: '', type: sys.rollType, attribute: '', bonus: 0, boons: 0, banes: 0, withDamage: false, damage: '' });
  renderShortcutRows();
  $('#c-shortcuts').lastElementChild?.querySelector('input')?.focus();
});
$('#sc-form').addEventListener('submit', saveShortcut);
$('#sc-cancel').addEventListener('click', () => $('#sc-dialog').close());
