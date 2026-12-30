import { cp, mkdir } from 'node:fs/promises';

await mkdir('public/assets', { recursive: true });
for (const file of ['index.html', 'app.js', 'live.js', 'game.js', 'styles.css', 'manifest.webmanifest']) {
  await cp(file, `public/${file}`);
}
await cp('assets', 'public/assets', { recursive: true });
