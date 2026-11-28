import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { _electron } = require('playwright');
const APP = new URL('../..', import.meta.url).pathname;
const userData = mkdtempSync(join(tmpdir(), 'steammm-ud-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await _electron.launch({
  executablePath: `${APP}/node_modules/electron/dist/electron`,
  args: [APP, '--no-sandbox', `--user-data-dir=${userData}`],
  env: { ...process.env, STEAMMM_DEMO: '1' },
});
const win = await app.firstWindow();
const errs = [];
win.on('pageerror', (e) => errs.push(e.message));
win.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
await sleep(4000);
console.log('titre:', await win.title());
console.log('h1/hero:', await win.evaluate(() => !!document.querySelector('[data-testid="hero"]')));
const srcs = await win.evaluate(() => [...document.querySelectorAll('img')].map((i) => i.getAttribute('src')).slice(0, 3));
console.log('img src:', srcs);
const probe = await win.evaluate(async () => {
  const ok = await fetch('steammm-img://img/?u=' + encodeURIComponent('https://evil.example.com/x.jpg')).then((r) => r.status).catch((e) => 'err ' + e);
  const steam = await fetch('steammm-img://img/?u=' + encodeURIComponent('https://cdn.cloudflare.steamstatic.com/steam/apps/367520/header.jpg')).then((r) => r.status).catch((e) => 'err ' + e);
  return { refused: ok, steamCdn: steam };
});
console.log('protocole:', probe);
await win.screenshot({ path: 'electron-home.png' });
console.log('dossier images:', existsSync(join(userData, 'cache', 'images')) ? readdirSync(join(userData, 'cache', 'images')).length + ' fichiers' : 'absent');
console.log('erreurs:', errs.filter((e) => !/Failed to load resource/.test(e)));
await app.close();
