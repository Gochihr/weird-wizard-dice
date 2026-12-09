import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStaticServer } from '../src/server.js';

let dir, server, base;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sotww-'));
  mkdirSync(join(dir, 'public'));
  writeFileSync(join(dir, 'public', 'index.html'), '<h1>hi</h1>');
  writeFileSync(join(dir, 'public', 'app.js'), 'export {};');
  writeFileSync(join(dir, 'secret.txt'), 'top secret');
  server = createStaticServer({ publicDir: join(dir, 'public') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

test('serves the page and scripts with the right types', async () => {
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /<h1>hi<\/h1>/);

  const js = await fetch(base + '/app.js');
  assert.match(js.headers.get('content-type'), /text\/javascript/);
});

test('unknown files are 404 and writes are refused', async () => {
  assert.equal((await fetch(base + '/nope.html')).status, 404);
  assert.equal((await fetch(base + '/', { method: 'POST', body: 'x' })).status, 405);
});

test('files outside the public folder cannot be reached', async () => {
  for (const path of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..\\secret.txt']) {
    const res = await fetch(base + path);
    assert.notEqual(res.status, 200, path);
    assert.ok(!(await res.text()).includes('top secret'), path);
  }
});
