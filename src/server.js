// A tiny static file server for trying the site on your own computer (`npm start` / start.bat).
// The real thing is just the files in public/, which is exactly what GitHub Pages serves.
// No dependencies, no API: everything happens in the browser.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize, extname, sep, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export function createStaticServer({ publicDir = join(ROOT, 'public') } = {}) {
  const base = resolve(publicDir);
  return createServer(async (req, res) => {
    const fail = (status, message) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(message);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Method not allowed.');

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return fail(400, 'Bad address.');
    }
    if (pathname.endsWith('/')) pathname += 'index.html';

    const filePath = normalize(join(base, pathname));
    if (filePath !== base && !filePath.startsWith(base + sep)) return fail(403, 'Forbidden.');

    let data;
    try {
      data = await readFile(filePath);
    } catch {
      return fail(404, 'Not found.');
    }
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

function main() {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const server = createStaticServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\nPort ${port} is already in use. Is the dice roller already running in another window?\n`);
    } else {
      console.error(err);
    }
    process.exit(1);
  });
  server.listen(port, host, () => {
    console.log('\n  Shadow of the Weird Wizard — Dice Roller (local preview)');
    console.log('  --------------------------------------------------------');
    console.log(`  Open:  http://localhost:${port}`);
    console.log('\n  Keep this window open while you use it. Press Ctrl+C to stop.\n');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
