import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, buildTestPayload, postToDiscord } from '../public/discord.js';
import { performRoll } from '../public/dice.js';

const WEBHOOK = 'https://discord.com/api/webhooks/123456789/abc_DEF-ghi';

const seq = (...values) => {
  const q = [...values];
  return (sides) => {
    const v = q.shift();
    assert.ok(v !== undefined && v <= sides, 'scripted dice problem');
    return v;
  };
};

test('payload: title, total and labelled modifiers, with no verdict', () => {
  const result = performRoll(
    { type: 'd20', label: 'Strength', modifiers: [{ label: 'Strength', value: 3 }, { label: 'Bonus', value: 1 }], boons: 1 },
    { rand: seq(11, 4), name: '@everyone' },
  );
  const p = buildPayload(result);
  assert.equal(p.username, '@everyone');
  assert.deepEqual(p.allowed_mentions, { parse: [] }); // names can never ping anyone
  assert.equal(p.embeds[0].title, 'd20 · Strength');
  assert.match(p.embeds[0].description, /^# 19\n/); // 11 + 3 + 1 + 4
  assert.match(p.embeds[0].description, /\*\*3\*\* Strength/);
  assert.match(p.embeds[0].description, /\*\*1\*\* Bonus/);
  assert.doesNotMatch(p.embeds[0].description, /success|failure|hit|miss|needed/i);
});

test('payload: negative modifiers and the default colour', () => {
  const p = buildPayload(performRoll({ type: 'd20', label: 'Sword', modifiers: [{ label: 'Bonus', value: -2 }] }, { rand: seq(12), name: 'Ann' }));
  assert.equal(p.embeds[0].color, 0x8e6bd8);
  assert.match(p.embeds[0].description, /^# 10\nd20 \*\*12\*\* − \*\*2\*\* Bonus/);
});

test('payload: the card takes the character colour and avatar', () => {
  const result = { ...performRoll({ type: 'd20' }, { rand: seq(5), name: 'Thorin' }), color: '#aa3300' };
  const p = buildPayload(result, { avatarUrl: 'https://example.com/a.png' });
  assert.equal(p.embeds[0].color, 0xaa3300);
  assert.equal(p.avatar_url, 'https://example.com/a.png');
});

test('payload: damage breakdown, boons and banes cancelling', () => {
  const dmg = buildPayload(performRoll({ type: 'damage', expression: '2d6+1', banes: 2 }, { rand: seq(3, 4, 2, 5), name: 'Ann' }));
  assert.match(dmg.embeds[0].description, /2d6 \[3, 4\]/);
  assert.match(dmg.embeds[0].description, /highest of 2, 5/);
  assert.match(dmg.embeds[0].description, /^# 3\n/); // 3+4+1-5

  const cancel = buildPayload(performRoll({ type: 'd20', boons: 2, banes: 1 }, { rand: seq(10, 3), name: 'Ann' }));
  assert.match(cancel.embeds[0].description, /2 boons and 1 bane cancel — 1 boon left/);
});

test('payload: a d20 and its damage go out together in one message', () => {
  // d20 = 14, boon die = 5, then damage 1d8 = 6.
  const result = performRoll(
    { type: 'd20', label: 'Sneak', modifiers: [{ label: 'Agility', value: 1 }], boons: 1, damage: '1d8+2' },
    { rand: seq(14, 5, 6), name: 'Ann' },
  );
  assert.equal(result.total, 20); // damage is not added into the d20 total
  assert.equal(result.damage.total, 8);
  const p = buildPayload(result);
  assert.equal(p.embeds.length, 1);
  assert.equal(p.embeds[0].title, 'Sneak · d20 + Damage');
  assert.match(p.embeds[0].description, /^# To Hit 20\n/);
  assert.match(p.embeds[0].description, /\n### Damage 8\n1d8 \[6\] \+ 2/);

  // No damage asked for = the old message, unchanged.
  const plain = buildPayload(performRoll({ type: 'd20', damage: '  ' }, { rand: seq(9), name: 'Ann' }));
  assert.equal(plain.embeds[0].title, 'd20');
  assert.doesNotMatch(plain.embeds[0].description, /Damage|To Hit/);

  // A plain d20 keeps "d20 · Label"; a combined roll with no label is just "d20 + Damage".
  assert.equal(buildPayload(performRoll({ type: 'd20', label: 'Sword' }, { rand: seq(9), name: 'Ann' })).embeds[0].title, 'd20 · Sword');
  assert.equal(buildPayload(performRoll({ type: 'd20', damage: '1d6' }, { rand: seq(9, 2), name: 'Ann' })).embeds[0].title, 'd20 + Damage');
});

test('a bad damage expression stops the whole roll before anything is sent', () => {
  assert.throws(() => performRoll({ type: 'd20', damage: 'nope' }, { rand: seq(9) }), /couldn't read/);
});

test('test message is harmless', () => {
  const p = buildTestPayload();
  assert.deepEqual(p.allowed_mentions, { parse: [] });
});

test('post: success sends JSON to the webhook', async () => {
  const calls = [];
  const res = await postToDiscord(WEBHOOK, { hello: 'world' }, async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  });
  assert.deepEqual(res, { ok: true });
  assert.ok(calls[0].url.startsWith(WEBHOOK));
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), { hello: 'world' });
});

test('post: friendly errors for a deleted webhook, server errors and no connection', async () => {
  const gone = await postToDiscord(WEBHOOK, {}, async () => new Response('{}', { status: 404 }));
  assert.equal(gone.ok, false);
  assert.match(gone.error, /no longer exists/);

  const broken = await postToDiscord(WEBHOOK, {}, async () => new Response('{}', { status: 500 }));
  assert.match(broken.error, /500/);

  const offline = await postToDiscord(WEBHOOK, {}, async () => { throw new TypeError('Failed to fetch'); });
  assert.match(offline.error, /Could not reach Discord/);
});

test('post: retries once when rate limited, then succeeds', async () => {
  let n = 0;
  const res = await postToDiscord(WEBHOOK, {}, async () => {
    n++;
    return n === 1 ? new Response(JSON.stringify({ retry_after: 0.01 }), { status: 429 }) : new Response(null, { status: 204 });
  });
  assert.equal(n, 2);
  assert.deepEqual(res, { ok: true });
});
