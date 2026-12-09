// The "Add / Edit ability" popup: just a title and a description.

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
  $('#ab-delete').textContent = 'Delete ability';
}

/**
 * Open the popup. Pass an existing { title, description } to edit it, or null for a new one.
 * handlers.onSave({ title, description }) and handlers.onDelete() may throw; the message is shown in the popup.
 */
export function openAbilityEditor(ability, { onSave, onDelete } = {}) {
  handlers = { onSave, onDelete };
  const isNew = !ability;
  $('#ab-title').textContent = isNew ? 'New ability' : 'Edit ability';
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
    showError('Give the ability a title.');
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
