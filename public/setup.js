// The Settings dialog: connect to Discord, copy a link for players, back up characters.
//
// The webhook lives only in this browser's storage. Players get it through a link whose #hook=…
// part is never sent to any server (see webhook.js).

import { $ } from './util.js';
import { buildTestPayload, postToDiscord } from './discord.js';
import { normalizeWebhookUrl, buildPlayerLink } from './webhook.js';
import { characterStore } from './characters.js';

export function initSettings({ getWebhook, setWebhook, onChange, onCharactersChanged }) {
  const dialog = $('#setup-dialog');
  const input = $('#webhook-url');
  const error = $('#setup-error');
  const ok = $('#setup-ok');

  const say = (box, text) => {
    box.textContent = text;
    box.hidden = !text;
  };

  function refreshState() {
    const connected = Boolean(getWebhook());
    $('#setup-state').textContent = connected
      ? 'Discord is connected in this browser. Paste a new webhook to replace it, or disconnect.'
      : 'Not connected yet.';
    $('#setup-disconnect').hidden = !connected;
    $('#share-box').hidden = !connected;
    $('#share-link').hidden = true;
  }

  $('#setup-btn').addEventListener('click', () => {
    input.value = '';
    for (const box of [error, ok, $('#backup-msg')]) say(box, '');
    refreshState();
    dialog.showModal();
  });
  $('#setup-close').addEventListener('click', () => dialog.close());

  $('#setup-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    say(error, '');
    say(ok, '');
    let url;
    try {
      url = normalizeWebhookUrl(input.value);
    } catch (err) {
      return say(error, err.message);
    }
    if (!url) return say(error, 'Paste the webhook URL first.');
    const previous = getWebhook();
    setWebhook(url);
    onChange();
    const sent = await postToDiscord(url, buildTestPayload());
    refreshState();
    if (sent.ok) {
      input.value = '';
      say(ok, 'Connected! A test message was sent. Check your Discord channel.');
    } else {
      setWebhook(previous); // don't keep a webhook that doesn't work
      onChange();
      refreshState();
      say(error, sent.error);
    }
  });

  $('#setup-disconnect').addEventListener('click', () => {
    setWebhook('');
    onChange();
    refreshState();
    say(error, '');
    say(ok, 'Disconnected from Discord in this browser.');
  });

  $('#copy-link').addEventListener('click', async () => {
    say(error, '');
    say(ok, '');
    let link;
    try {
      link = buildPlayerLink(getWebhook(), location.href);
    } catch (err) {
      return say(error, err.message);
    }
    const box = $('#share-link');
    box.value = link;
    box.hidden = false;
    try {
      await navigator.clipboard.writeText(link);
      say(ok, 'Link copied. Send it to your players privately (text or direct message).');
    } catch {
      box.focus();
      box.select();
      say(ok, 'Select the link above and copy it. Send it to your players privately.');
    }
  });

  $('#backup-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(characterStore.exportData(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'weird-wizard-characters.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say($('#backup-msg'), `Saved ${characterStore.list().length} character(s) to a file.`);
  });

  $('#backup-import').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const msg = $('#backup-msg');
    try {
      if (file.size > 1_000_000) throw new Error('That file is too big to be a character backup.');
      const { added, updated, skipped } = characterStore.importText(await file.text());
      onCharactersChanged();
      say(msg, `Restored: ${added} added, ${updated} updated${skipped ? `, ${skipped} skipped` : ''}.`);
    } catch (err) {
      say(msg, err.message);
    }
  });
}
