#!/usr/bin/env node
/**
 * Exploratory QA pass over the web preview (demo mode, French UI).
 * Builds the web bundle, serves it with `vite preview`, drives it with Playwright,
 * prints OK/FAIL lines + layout audits, saves screenshots to screenshots/qa/.
 * Exit code is non-zero if any step FAILs or any console/page error occurs.
 * Requires the `playwright` package (not a project dependency: install it globally or locally).
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const PORT = 4174;
const URL_BASE = `http://127.0.0.1:${PORT}/`;
const OUT = resolve('screenshots', 'qa');
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // retry
    }
    await sleep(200);
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function loadPlaywright() {
  for (const load of [() => import('playwright'), () => import('playwright-core'), () => createRequire(import.meta.url)('playwright')]) {
    try {
      const mod = await load();
      return mod.chromium ? mod : mod.default;
    } catch {
      // try next
    }
  }
  throw new Error('Playwright is not installed (npm i -g playwright, or npm i -D playwright).');
}

// Vite lancé par Node lui-même : sous Windows, Node refuse d'exécuter `vite.cmd` sans shell (EINVAL).
const VITE_JS = resolve('node_modules', 'vite', 'bin', 'vite.js');

console.log('Building web preview bundle…');
execFileSync(process.execPath, [VITE_JS, 'build', '--config', 'vite.web.config.ts'], { stdio: 'inherit' });

const preview = spawn(
  process.execPath,
  [VITE_JS, 'preview', '--config', 'vite.web.config.ts', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { stdio: 'ignore', detached: process.platform !== 'win32' },
);

let exitCode = 0;
try {
  await waitForServer(URL_BASE);
  const { chromium } = await loadPlaywright();
  const BASE = URL_BASE;
  const log = [];
  const ok = (m) => log.push('OK   ' + m);
  const ko = (m) => { log.push('FAIL ' + m); exitCode = 1; };
  const b = await chromium.launch();
  try {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  // External artwork (Steam/Epic CDN) is unreachable offline; the fallbacks are what we test.
  const external = (t) => /steamstatic\.com|epicgames\.com|akamaihd\.net|igdb\.com/.test(t);
  p.on('console', (m) => { if (m.type() === 'error' && !external(m.text()) && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e));
  p.on('requestfailed', (r) => { if (!external(r.url())) errs.push('REQFAIL ' + r.url().slice(0, 120) + ' ' + (r.failure() || {}).errorText); });
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
  const go = async (h) => { await p.goto(BASE + h); await p.waitForTimeout(1200); };
  const step = async (name, fn) => { try { await fn(); ok(name); } catch (e) { ko(name + ' :: ' + String(e).split('\n')[0]); } };
  const audit = async (name) => {
    const r = await p.evaluate(() => {
      const main = document.querySelector('main') || document.documentElement;
      const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1 || main.scrollWidth > main.clientWidth + 1;
      const imgs = [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getBoundingClientRect().width > 0).map((i) => i.src.slice(0, 90));
      const tinyText = [...document.querySelectorAll('body *')].filter((el) => {
        if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        return r.width > 0 && parseFloat(cs.fontSize) < 11;
      }).length;
      const textOverflow = [...document.querySelectorAll('h1,h2,h3,button,a,span')].filter((el) => {
        const cs = getComputedStyle(el);
        return el.scrollWidth > el.clientWidth + 2 && cs.overflow === 'visible' && cs.whiteSpace === 'nowrap' && el.clientWidth > 0;
      }).map((el) => el.textContent.trim().slice(0, 40)).slice(0, 5);
      return { overflowX, brokenImgs: imgs, tinyText, textOverflow };
    });
    log.push(`AUDIT ${name}: overflowX=${r.overflowX} brokenImgs=${r.brokenImgs.length}${r.brokenImgs.length ? ' ' + JSON.stringify(r.brokenImgs.slice(0, 3)) : ''} tinyText=${r.tinyText} textOverflow=${JSON.stringify(r.textOverflow)}`);
  };

  // HOME
  await step('home loads', async () => { await go('#/'); await p.waitForSelector('text=REPRENDRE', { timeout: 5000 }).catch(() => p.waitForSelector('text=/Reprendre/i')); });
  await p.waitForTimeout(1500); await shot('01-home'); await audit('home');
  await step('home scroll rows (top bar solid)', async () => {
    await p.mouse.move(700, 500); await p.mouse.wheel(0, 800); await p.waitForTimeout(700); await shot('02-home-scrolled');
    if ((await p.getByRole('banner').getAttribute('data-scrolled')) !== 'true') throw new Error('data-scrolled not true');
  });
  await step('hero "Fiche du jeu" -> game page', async () => {
    await go('#/'); await p.getByRole('link', { name: /Fiche du jeu/ }).or(p.getByRole('button', { name: /Fiche du jeu/ })).first().click();
    await p.waitForTimeout(1200); if (!p.url().includes('#/game/')) throw new Error('url=' + p.url());
  });

  // GAME DETAIL
  await step('game detail render', async () => { await go('#/game/steam%3A1030300'); await p.waitForTimeout(1500); await shot('03-game'); });
  await audit('game');
  await step('top bar solid when scrolled (game)', async () => {
    const bg = () => p.evaluate(() => getComputedStyle(document.querySelector('header')).backgroundColor);
    await p.mouse.move(700, 500); await p.mouse.wheel(0, 600); await p.waitForTimeout(700);
    const header = p.getByRole('banner');
    if ((await header.getAttribute('data-scrolled')) !== 'true') throw new Error('data-scrolled not true');
    if (/rgba\(0, 0, 0, 0\)|transparent/.test(await bg())) throw new Error('header transparent: ' + (await bg()));
    await p.mouse.wheel(0, -3000); await p.waitForTimeout(700);
    if ((await header.getAttribute('data-scrolled')) !== 'false') throw new Error('data-scrolled not reset');
  });
  await step('game detail scroll', async () => { await p.mouse.wheel(0, 900); await p.waitForTimeout(700); await shot('04-game-scrolled'); await p.mouse.wheel(0, 900); await p.waitForTimeout(700); await shot('05-game-bottom'); });
  await step('carousel next', async () => {
    const media = p.getByRole('region', { name: 'Médias' }).getByRole('button', { expanded: false });
    if (await media.count()) { await media.first().click(); await p.waitForTimeout(500); }
    const n = p.getByRole('button', { name: 'Captures suivantes' }); if (await n.count()) { await n.click(); await p.waitForTimeout(500); }
  });
  await step('lightbox open/arrow/escape', async () => {
    await p.getByRole('button', { name: /Agrandir la capture 1/ }).first().click(); await p.waitForTimeout(500);
    await shot('06-lightbox'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    if (await p.getByRole('dialog', { name: "Capture d'écran" }).count()) throw new Error('lightbox still open');
  });
  await step('Play button gives demo toast', async () => {
    await p.mouse.wheel(0, -3000); await p.waitForTimeout(400);
    await p.getByRole('button', { name: /^Jouer|Mettre à jour|Installer/ }).first().click(); await p.waitForTimeout(500);
    await shot('07-toast'); if (!(await p.getByText(/Mode démo/).count())) throw new Error('no demo toast');
  });
  await step('Epic game page', async () => {
    await go('#/library'); await p.getByRole('button', { name: /^Epic/ }).first().click(); await p.waitForTimeout(500);
    await p.locator('main article').first().click(); await p.waitForTimeout(1500); await shot('08-game-epic'); await audit('game-epic');
  });
  await step('back button', async () => { await p.getByRole('button', { name: 'Retour' }).or(p.getByRole('link', { name: 'Retour' })).first().click(); await p.waitForTimeout(800); log.push('     back -> ' + p.url()); });

  // LIBRARY
  await step('library render', async () => { await go('#/library'); await p.waitForTimeout(1500); await shot('09-library'); });
  await audit('library');
  const count = () => p.locator('main article').count();
  for (const chip of ['Tous', 'Installés', 'Steam', 'Epic', 'Favoris', 'Mises à jour']) {
    await step(`chip ${chip}`, async () => {
      const c = p.getByRole('toolbar', { name: 'Filtres' }).getByRole('button', { name: new RegExp('^' + chip) });
      if (!(await c.count())) throw new Error('chip missing');
      await c.first().click(); await p.waitForTimeout(400); log.push(`     ${chip}: ${await count()} jeux, header="${(await p.locator('main').innerText()).split('\n').slice(0, 2).join(' | ')}"`);
    });
  }
  await step('category chips', async () => {
    const chips = p.getByRole('toolbar', { name: 'Filtres' }).getByRole('button');
    const n = await chips.count(); const names = [];
    for (let i = 0; i < n; i++) names.push((await chips.nth(i).innerText()).trim());
    log.push('     chips: ' + names.join(', '));
    await chips.nth(n - 1).click(); await p.waitForTimeout(400); log.push(`     last chip "${names[n - 1]}": ${await count()} jeux`);
    await shot('10-library-category');
  });
  await step('sort options', async () => {
    await p.getByRole('toolbar', { name: 'Filtres' }).getByRole('button', { name: /^Tous/ }).click();
    for (let i = 0; i < 6; i++) {
      await p.getByRole('button', { name: /Trier par/ }).click(); await p.waitForTimeout(250);
      const items = p.getByRole('menuitemradio'); const label = (await items.nth(i).innerText()).trim();
      await items.nth(i).click(); await p.waitForTimeout(350);
      const first = (await p.locator('main article').first().innerText()).split('\n')[0];
      log.push(`     sort "${label}" -> first: ${first}`);
    }
    await shot('11-library-sorted');
  });
  await step('hover cover', async () => { await p.locator('main article').nth(2).hover(); await p.waitForTimeout(500); await shot('12-cover-hover'); });
  await step('context menu: favorite + new collection', async () => {
    const card = p.locator('main article').first();
    await card.click({ button: 'right' }); await p.waitForTimeout(300); await shot('13-context-menu');
    const fav = p.getByRole('menuitem', { name: /favori/i }); await fav.first().click(); await p.waitForTimeout(300);
    await card.click({ button: 'right' }); await p.waitForTimeout(300);
    const newCol = p.getByRole('menuitem', { name: /Nouvelle collection/ });
    await newCol.click();
    await p.getByLabel('Nom de la collection').fill('À finir'); await p.getByRole('button', { name: 'Créer la collection' }).click(); await p.waitForTimeout(400);
    await p.keyboard.press('Escape');
    const favChip = p.getByRole('toolbar', { name: 'Filtres' }).getByRole('button', { name: /^Favoris/ }); await favChip.click(); await p.waitForTimeout(300);
    log.push(`     favoris after toggle: ${await count()}`);
    await p.getByRole('toolbar', { name: 'Filtres' }).getByRole('button', { name: /^Collections/ }).click(); await p.waitForTimeout(300);
    const col = p.getByRole('menuitemcheckbox', { name: /À finir/ });
    if (!(await col.count())) throw new Error('collection missing in the Collections menu'); await col.click(); await p.waitForTimeout(300);
    await p.keyboard.press('Escape');
    log.push(`     "À finir": ${await count()}`); await shot('14-collection');
  });

  // UPDATES PANEL
  await step('updates panel', async () => {
    await go('#/library'); await p.getByRole('button', { name: /^Mises à jour/ }).first().click(); await p.waitForTimeout(600); await shot('15-updates');
    const btn = p.getByRole('button', { name: /^Mettre à jour/ }); if (await btn.count()) { await btn.first().click(); await p.waitForTimeout(400); }
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  });

  // AMIS STEAM
  await step('friends: top bar button opens the list', async () => {
    await go('#/library'); await p.waitForTimeout(800);
    const btn = p.getByRole('button', { name: /^Amis Steam/ });
    if (!(await btn.count())) throw new Error('friends button missing');
    if (!/2 en jeu/.test((await btn.getAttribute('aria-label')) ?? '')) throw new Error('label ' + (await btn.getAttribute('aria-label')));
    await btn.click(); await p.waitForTimeout(500);
    const dlg = p.getByRole('dialog', { name: 'Amis Steam' });
    if (!(await dlg.getByText('Karim').count())) throw new Error('Karim missing');
    await dlg.getByRole('button', { name: /Hors ligne/ }).click(); await p.waitForTimeout(300);
    await shot('15b-friends');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  });
  await step('friends: game page section', async () => {
    await go('#/game/steam%3A1030300'); await p.waitForTimeout(1500);
    const card = p.getByRole('complementary', { name: 'Tes amis' });
    await card.scrollIntoViewIfNeeded(); await p.waitForTimeout(400);
    if (!(await card.getByText('41/52').count())) throw new Error('friend achievements missing');
    await shot('15c-game-friends');
  });

  await step('friends: profile page from the list', async () => {
    await go('#/library'); await p.waitForTimeout(800);
    await p.getByRole('button', { name: /^Amis Steam/ }).click(); await p.waitForTimeout(400);
    await p.getByRole('dialog', { name: 'Amis Steam' }).getByRole('button', { name: 'Karim', exact: true }).click(); await p.waitForTimeout(1500);
    if (!(await p.getByRole('heading', { level: 1, name: 'Karim' }).count())) throw new Error('profile heading missing');
    if (!(await p.getByRole('region', { name: 'Jeux en commun' }).count())) throw new Error('common games missing');
    await shot('15d-friend-profile'); await p.mouse.wheel(0, 1400); await p.waitForTimeout(500); await shot('15e-friend-profile-bottom');
    await go('#/friend/demo-tom'); await p.waitForTimeout(1000);
    if (!(await p.getByRole('heading', { name: 'Profil privé' }).count())) throw new Error('private profile text missing');
  });

  await step('friends: hub page (leaderboards, activity, all friends)', async () => {
    await go('#/library'); await p.waitForTimeout(600);
    await p.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name: 'Amis' }).click(); await p.waitForTimeout(1200);
    for (const name of ['Classements', 'Activité de tes amis', 'Tous tes amis']) if (!(await p.getByRole('region', { name }).count())) throw new Error(name + ' missing');
    await shot('15f-friends-hub'); await p.mouse.wheel(0, 1200); await p.waitForTimeout(400); await shot('15g-friends-hub-activity');
  });
  await step('friends: home activity row and library filter', async () => {
    await go('#/'); await p.waitForTimeout(1200);
    if (!(await p.getByRole('region', { name: 'Activité de tes amis' }).count())) throw new Error('home activity row missing');
    await go('#/library'); await p.waitForTimeout(800);
    await p.getByRole('button', { name: 'Joué par tes amis' }).click(); await p.waitForTimeout(500);
    const n = await count(); log.push(`     joué par tes amis: ${n}`);
    await shot('15h-library-friends');
    await p.getByRole('button', { name: 'Tous' }).click(); await p.waitForTimeout(300);
  });

  // SEARCH
  await step('search palette keyboard', async () => {
    await go('#/stats'); await p.keyboard.press('Control+k'); await p.keyboard.type('dredge'); await p.waitForTimeout(300); await shot('16-search');
    await p.keyboard.press('Enter'); await p.waitForTimeout(1000); if (!p.url().includes('1562430')) throw new Error('url=' + p.url());
  });
  await step('search no result', async () => { await p.keyboard.press('Control+k'); await p.keyboard.type('zzzzqq'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300); await shot('17-search-empty'); await p.keyboard.press('Escape'); });
  await step('search via topbar field click', async () => { await p.getByText(/Rechercher parmi/).first().click(); await p.waitForTimeout(300); if (!(await p.getByRole('dialog').count())) throw new Error('palette not opened'); await p.keyboard.press('Escape'); });

  // STATS / SETTINGS
  await step('stats', async () => { await go('#/stats'); await p.waitForTimeout(1800); await shot('18-stats'); await p.mouse.wheel(0, 900); await p.waitForTimeout(600); await shot('19-stats-bottom'); });
  await audit('stats');
  await step('settings', async () => { await go('#/settings'); await p.waitForTimeout(1000); await shot('20-settings'); await p.mouse.wheel(0, 900); await p.waitForTimeout(400); await shot('21-settings-bottom'); });
  await audit('settings');
  await step('nav pills', async () => {
    await go('#/settings'); await p.getByRole('link', { name: 'Stats' }).first().click(); await p.waitForTimeout(600); log.push('     -> ' + p.url());
    await p.getByRole('link', { name: 'Bibliothèque' }).first().click(); await p.waitForTimeout(600); log.push('     -> ' + p.url());
    const home = p.getByRole('link', { name: /Accueil/ }).or(p.getByRole('button', { name: /Accueil/ })); if (await home.count()) { await home.first().click(); await p.waitForTimeout(600); log.push('     home -> ' + p.url()); }
  });
  await step('unknown game id', async () => { await go('#/game/steam%3A999999'); await p.waitForTimeout(1000); await shot('22-unknown-game'); });
  await step('unknown route redirects home', async () => {
    await go('#/nope'); await shot('23-unknown-route');
    if (!/#\/$/.test(p.url())) throw new Error('url=' + p.url());
  });

  // APP SELF-UPDATE (web demo: unsupported, unless the QA flag simulates a 0.9.9 release)
  const pastille = () => p.getByRole('button', { name: /Nouvelle version/ });
  await step('app update: no pastille, settings card says unsupported', async () => {
    await go('#/library');
    if (await pastille().count()) throw new Error('pastille visible without flag');
    await go('#/settings');
    if (!(await p.getByText(/^Version actuelle : \d+\.\d+\.\d+$/).count())) throw new Error('current version missing');
    if (!(await p.getByText("Mises à jour automatiques disponibles dans l'appli installée").count())) throw new Error('unsupported text missing');
  });
  await step('app update: pastille → download → restart (demo flag)', async () => {
    await p.evaluate(() => localStorage.setItem('steammm.demoAppUpdate', '1'));
    await go('#/library'); await p.reload(); await p.waitForTimeout(1200);
    await pastille().click(); await p.waitForTimeout(400);
    const dlg = p.getByRole('dialog', { name: /Nouvelle version d.ArcadeX/ });
    if (!(await dlg.getByText('ArcadeX 0.9.9 est disponible').count())) throw new Error('popover title missing');
    await shot('33-app-update'); await audit('app-update');
    await dlg.getByRole('button', { name: 'Télécharger et installer' }).click(); await p.waitForTimeout(600);
    if (!(await dlg.getByRole('progressbar', { name: /Téléchargement/ }).count())) throw new Error('no progress bar');
    await shot('34-app-update-progress');
    const restart = dlg.getByRole('button', { name: 'Redémarrer pour installer' });
    await restart.waitFor({ timeout: 5000 }); await shot('35-app-update-ready');
    await restart.click(); await p.waitForTimeout(400);
    if (!(await p.getByText(/Mode démo/).count())) throw new Error('no demo toast on install');
    await p.keyboard.press('Escape');
  });
  await step('app update: settings card shows the ready version', async () => {
    await go('#/settings');
    if (!(await p.getByText(/ArcadeX 0\.9\.9 est prêt/).count())) throw new Error('settings status missing');
    await p.mouse.wheel(0, 3000); await p.waitForTimeout(400); await shot('36-settings-app-update');
  });
  await step('app update: top bar stays on one line at 1100 px with the pastille', async () => {
    await p.setViewportSize({ width: 1100, height: 700 }); await go('#/library'); await p.reload(); await p.waitForTimeout(1200);
    if (!(await pastille().count())) throw new Error('pastille missing');
    const h = await p.evaluate(() => document.querySelector('header').getBoundingClientRect().height);
    await shot('37-s-app-update');
    if (h > 84) throw new Error('header height ' + h);
  });
  await p.evaluate(() => localStorage.removeItem('steammm.demoAppUpdate'));
  await p.reload();

  // SMALL WINDOW
  await p.setViewportSize({ width: 1100, height: 700 });
  for (const [n, h] of [['24-s-home', '#/'], ['25-s-library', '#/library'], ['26-s-game', '#/game/steam%3A1030300'], ['27-s-stats', '#/stats'], ['28-s-settings', '#/settings']]) {
    await step('small ' + n, async () => { await go(h); await p.waitForTimeout(1200); await shot(n); await audit(n); });
  }
  // LARGE WINDOW
  await p.setViewportSize({ width: 1920, height: 1080 });
  for (const [n, h] of [['29-l-home', '#/'], ['30-l-library', '#/library'], ['31-l-game', '#/game/steam%3A1030300']]) {
    await step('large ' + n, async () => { await go(h); await p.waitForTimeout(1200); await shot(n); await audit(n); });
  }
  // KEYBOARD focus visibility
  await p.setViewportSize({ width: 1440, height: 900 });
  await step('tab focus visible', async () => { await go('#/library'); for (let i = 0; i < 8; i++) await p.keyboard.press('Tab'); await p.waitForTimeout(200); await shot('32-focus'); });


  log.push('CONSOLE/PAGE ERRORS (' + errs.length + '):');
  [...new Set(errs)].slice(0, 30).forEach((e) => log.push('  ' + e.slice(0, 220)));
  if (errs.length) exitCode = 1;
  console.log(log.join('\n'));
  console.log(exitCode === 0 ? 'QA passed.' : 'QA FAILED.');
  } finally {
    await b.close();
  }
} catch (e) {
  console.error(String(e));
  exitCode = 1;
} finally {
  try {
    if (process.platform !== 'win32' && preview.pid) process.kill(-preview.pid, 'SIGTERM');
    else preview.kill('SIGTERM');
  } catch {
    // already stopped
  }
}
process.exit(exitCode);
