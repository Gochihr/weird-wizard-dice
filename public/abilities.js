// The "Add / Edit" popup shared by Abilities and Notes: just a title and a description.

import { $ } from './util.js';

let handlers = {};
let deleteArmed = null;

function showError(message) {
  const box = $('#ab-error');
  box.textContent = message;
  box.hidden = !message;
}

function resetDeleteButton() {
  clearTimeout(deleteArmed);
  deleteArmed = null;
  $('#ab-delete').textContent = $('#ab-delete').dataset.label || 'Delete ability';
}

/**
 * Open the popup. Pass an existing { title, description } to edit it, or null for a new one.
 * `noun` ('ability' or 'note') is the word used in the popup; `placeholder` is an example title.
 * handlers.onSave({ title, description }) and handlers.onDelete() may throw; the message is shown in the popup.
 */
export function openAbilityEditor(ability, { onSave, onDelete, noun = 'ability', placeholder = 'Second Wind' } = {}) {
  handlers = { onSave, onDelete, noun };
  const isNew = !ability;
  $('#ab-title').textContent = isNew ? `New ${noun}` : `Edit ${noun}`;
  $('#ab-name').placeholder = placeholder;
  $('#ab-delete').dataset.label = `Delete ${noun}`;
  $('#ab-name').value = ability?.title ?? '';
  $('#ab-desc').value = ability?.description ?? '';
  $('#ab-delete').hidden = isNew;
  showError('');
  resetDeleteButton();
  $('#ab-dialog').showModal();
  $('#ab-name').focus();
}

$('#ab-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const title = $('#ab-name').value.trim();
  if (!title) {
    showError(`Give the ${handlers.noun ?? 'ability'} a title.`);
    $('#ab-name').focus();
    return;
  }
  try {
    handlers.onSave?.({ title, description: $('#ab-desc').value });
    $('#ab-dialog').close();
  } catch (err) {
    showError(err.message);
  }
});

$('#ab-cancel').addEventListener('click', () => $('#ab-dialog').close());

// Deleting takes two taps so it can't happen by accident.
$('#ab-delete').addEventListener('click', () => {
  if (!deleteArmed) {
    $('#ab-delete').textContent = 'Really delete? Tap again';
    deleteArmed = setTimeout(resetDeleteButton, 4000);
    return;
  }
  try {
    handlers.onDelete?.();
    $('#ab-dialog').close();
  } catch (err) {
    showError(err.message);
  }
});
