// Captures déterministes (animations réduites) de tous les écrans, pour comparer avant/après.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { kindOf, loadTitles, svgFor } from './art.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const titles = loadTitles(new URL('../../src/shared/demo.ts', import.meta.url).pathname);
const OUT = new URL(`../../screenshots/visual/${process.argv[2] ?? 'latest'}/`, import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const BASE = 'http://127.0.0.1:4175/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MISSING_COVER = new Set(['391540', '250900']);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await ctx.route(/steamstatic\.com/, (route) => {
  const m = /\/apps\/(\d+)\/([^/?]+)$/.exec(new URL(route.request().url()).pathname);
  const kind = kindOf(m[2]);
  if (kind === 'cover' && MISSING_COVER.has(m[1])) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(kind, m[1], titles.get(m[1])) });
});
const errs = [];
async function shot(name, hash, act) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await p.goto(BASE + hash);
  await sleep(1300);
  if (act) await act(p);
  await sleep(500);
  await p.mouse.move(1430, 890);
  await sleep(200);
  if (name.includes('tooltip')) {} 
  await p.screenshot({ path: OUT + name + '.png' });
  await p.close();
}
const scroll = (y) => async (p) => { await p.evaluate((v) => { document.querySelector('main').scrollTop = v; }, y); };
await shot('home', '#/');
await shot('home-rows', '#/', scroll(650));
await shot('library', '#/library');
await shot('library-bottom', '#/library', scroll(99999));
await shot('library-menu', '#/library', async (p) => { await p.locator('article').first().click({ button: 'right' }); });
await shot('library-sort', '#/library', async (p) => { await p.getByRole('button', { name: /Trier par/ }).click(); });
await shot('detail', '#/game/steam%3A1030300');
await shot('detail-mid', '#/game/steam%3A1030300', scroll(650));
await shot('detail-news', '#/game/steam%3A1030300', scroll(1300));
await shot('detail-ach', '#/game/steam%3A1030300', async (p) => { await p.getByRole('button', { name: /Tous les \d+/ }).click(); });
await shot('detail-epic', '#/game/epic%3ACalluna');
await shot('detail-epic-mid', '#/game/epic%3ACalluna', scroll(600));
await shot('stats', '#/stats');
await shot('stats-mid', '#/stats', scroll(700));
await shot('stats-bottom', '#/stats', scroll(99999));
await shot('settings', '#/settings');
await shot('settings-bottom', '#/settings', scroll(99999));
await shot('search', '#/library', async (p) => { await p.keyboard.press('Control+k'); await p.keyboard.type('ho'); });
await shot('updates', '#/library', async (p) => { await p.getByRole('button', { name: /Mises à jour :/ }).click(); });
await shot('pill', '#/', async (p) => { await p.evaluate(() => localStorage.setItem('steammm.demoAppUpdate', '1')); await p.reload(); await sleep(1300); await p.getByRole('button', { name: /Nouvelle version/ }).click().catch(() => {}); });
await shot('welcome', '#/settings?welcome=1');
console.log('captures OK, erreurs :', errs);
await b.close();
