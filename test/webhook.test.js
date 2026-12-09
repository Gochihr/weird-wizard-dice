import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWebhookUrl, buildPlayerLink, readHookFromHash } from '../public/webhook.js';

const WEBHOOK = 'https://discord.com/api/webhooks/123456789/abc_DEF-ghi';

test('accepts Discord webhook URLs and tidies them', () => {
  assert.equal(normalizeWebhookUrl(`  ${WEBHOOK}/?wait=true `), WEBHOOK);
  assert.equal(normalizeWebhookUrl('https://ptb.discord.com/api/webhooks/1/x-y'), 'https://discord.com/api/webhooks/1/x-y');
  assert.equal(normalizeWebhookUrl('https://discordapp.com/api/webhooks/1/x'), 'https://discord.com/api/webhooks/1/x');
  assert.equal(normalizeWebhookUrl('   '), '');
});

test('rejects anything that is not a Discord webhook', () => {
  for (const bad of [
    'not a url',
    'https://evil.example/api/webhooks/1/x',
    'http://discord.com/api/webhooks/1/x',
    'https://discord.com.evil.example/api/webhooks/1/x',
    'https://discord.com/api/webhooks/abc/x',
    'https://discord.com/api/webhooks/1',
  ]) {
    assert.throws(() => normalizeWebhookUrl(bad), /webhook URL/, bad);
  }
});

test('player link round-trips through the URL fragment', () => {
  const link = buildPlayerLink(WEBHOOK, 'https://someone.github.io/dice/index.html?x=1#old');
  assert.equal(link, 'https://someone.github.io/dice/index.html#hook=123456789.abc_DEF-ghi');
  assert.equal(readHookFromHash(new URL(link).hash), WEBHOOK);
});

test('the secret only appears after the # (never sent to a server)', () => {
  const url = new URL(buildPlayerLink(WEBHOOK, 'https://someone.github.io/dice/'));
  assert.ok(!url.pathname.includes('abc_DEF') && !url.search.includes('abc_DEF'));
  assert.ok(url.hash.includes('abc_DEF'));
});

test('hash reader ignores anything that is not a valid hook link', () => {
  for (const hash of ['', '#', '#hook=', '#hook=abc.def', '#hook=1.x/../y', '#other=1.x', '#hook=1.x&evil=1', null, undefined]) {
    assert.equal(readHookFromHash(hash), null, String(hash));
  }
});

test('buildPlayerLink refuses without a valid webhook', () => {
  assert.throws(() => buildPlayerLink('', 'https://a.example/'), /Connect a webhook/);
});
