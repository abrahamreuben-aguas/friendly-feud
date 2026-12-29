import { bundledAudio } from './game.js';
import { serveLive } from './live-server.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ...Object.values(bundledAudio).map(path => ['/' + path, [path, path.endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg']]),
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/live.js', ['live.js', 'text/javascript; charset=utf-8']],
  ['/game.js', ['game.js', 'text/javascript; charset=utf-8']],
  ['/assets/BarlowCondensed-Bold.ttf', ['assets/BarlowCondensed-Bold.ttf', 'font/ttf']],
  ['/assets/classic-logo.png', ['assets/classic-logo.png', 'image/png']],
  ['/assets/reverse-logo.png', ['assets/reverse-logo.png', 'image/png']],
  ['/assets/classic-logo.webp', ['assets/classic-logo.webp', 'image/webp']],
  ['/assets/reverse-logo.webp', ['assets/reverse-logo.webp', 'image/webp']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
]);
const port = Number(process.env.PORT || 4173);
createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname.startsWith('/api/live')) {
    try { await serveLive(request, response, url); }
    catch { if (!response.headersSent) response.writeHead(400); response.end(); }
    return;
  }
  const entry = files.get(request.url.split('?')[0]);
  if (!entry) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(new URL(entry[0], import.meta.url));
    response.writeHead(200, { 'Content-Type': entry[1] }).end(body);
  } catch {
    response.writeHead(500).end('Unable to load file');
  }
}).listen(port, () => console.log('Friendly Feud · http://localhost:' + port));
