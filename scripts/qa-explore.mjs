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
  const req = createRequire(import.meta.url);
  const extra = process.env.PLAYWRIGHT_PATH ? [() => req(process.env.PLAYWRIGHT_PATH)] : [];
  for (const load of [...extra, () => import('playwright'), () => import('playwright-core'), () => req('playwright'), () => req('playwright-core')]) {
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
  const b = await chromium.launch(process.env.QA_CHROME_PATH ? { executablePath: process.env.QA_CHROME_PATH } : undefined);
  try {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  // Ce parcours vérifie les textes français : l'interface démarre en anglais par défaut.
  await ctx.addInitScript(() => { try { localStorage.setItem('steammm.language', 'fr'); } catch {} });
  const p = await ctx.newPage();
  const errs = [];
  // External artwork (Steam/Epic/ITAD CDN) is unreachable offline; the fallbacks are what we test.
  const external = (t) => /steamstatic\.com|epicgames\.com|akamaihd\.net|igdb\.com|isthereanydeal\.com/.test(t);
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
    const dlg = p.getByRole('dialog', { name: 'Ce qui change pour toi' });
    if (!(await dlg.getByText('Nouvelle version · 0.9.9').count())) throw new Error('dialog title missing');
    if ((await dlg.getByRole('heading', { level: 4 }).count()) !== 3) throw new Error('3 highlights expected');
    await shot('33-app-update'); await audit('app-update');
    // Thème Néon (thème utilisé sur le PC) et thème Clair
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    await p.keyboard.press('Control+k'); await p.keyboard.type('néon'); await p.waitForTimeout(250);
    await p.getByRole('option', { name: 'Thème : Néon', exact: true }).click(); await p.waitForTimeout(300);
    await pastille().click(); await p.waitForTimeout(350);
    await shot('33b-app-update-neon'); await audit('app-update-neon');
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    await p.keyboard.press('Control+k'); await p.keyboard.type('clair'); await p.waitForTimeout(250);
    await p.getByRole('option', { name: 'Thème : Clair', exact: true }).click(); await p.waitForTimeout(300);
    await pastille().click(); await p.waitForTimeout(350);
    await shot('33c-app-update-light'); await audit('app-update-light');
    // Retour au thème Nuit puis test du téléchargement et redémarrage
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    await p.keyboard.press('Control+k'); await p.keyboard.type('nuit'); await p.waitForTimeout(250);
    await p.getByRole('option', { name: 'Thème : Nuit', exact: true }).click(); await p.waitForTimeout(300);
    await pastille().click(); await p.waitForTimeout(350);
    await dlg.getByRole('button', { name: 'Installer la mise à jour' }).click(); await p.waitForTimeout(600);
    if (!(await dlg.getByRole('progressbar', { name: /Téléchargement/ }).count())) throw new Error('no progress bar');
    await shot('34-app-update-progress');
    const restart = dlg.getByRole('button', { name: 'Redémarrer maintenant' });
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
  await step('app update: top bar & illustrated dialog fit at 1100x700 and 880x560', async () => {
    await p.setViewportSize({ width: 1100, height: 700 }); await go('#/library'); await p.reload(); await p.waitForTimeout(1200);
    if (!(await pastille().count())) throw new Error('pastille missing');
    const h = await p.evaluate(() => document.querySelector('header').getBoundingClientRect().height);
    await shot('37-s-app-update');
    if (h > 84) throw new Error('header height ' + h);
    await pastille().click(); await p.waitForTimeout(350);
    await shot('37c-s-app-update-dialog'); await audit('s-app-update-dialog');
    await p.setViewportSize({ width: 880, height: 560 }); await p.waitForTimeout(350);
    await shot('37d-xs-app-update-dialog'); await audit('xs-app-update-dialog');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  });
  await step('top bar at 1100 px: nothing spills out of its button or overlaps its neighbour', async () => {
    await p.setViewportSize({ width: 1100, height: 700 }); await go('#/library'); await p.waitForTimeout(1000);
    const issues = await p.evaluate(() => {
      const header = document.querySelector('header'); const out = [];
      for (const b of header.querySelectorAll('button, a')) {
        const r = b.getBoundingClientRect(); if (!r.width) continue;
        for (const c of b.querySelectorAll('*')) {
          const cr = c.getBoundingClientRect();
          if (cr.width && (cr.right > r.right + 1 || cr.left < r.left - 1)) out.push(`${(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 24)} > ${c.tagName}`);
        }
      }
      return out;
    });
    await shot('37b-s-topbar');
    if (issues.length) throw new Error('spills: ' + JSON.stringify(issues));
  });
  await p.evaluate(() => localStorage.removeItem('steammm.demoAppUpdate'));
  // AMIS MULTI-PLATEFORMES (spec 2026-12-06-amis-multiplateformes)
  await step('cross-platform friends: hub (per platform, same person, other platforms)', async () => {
    await go('#/friends'); await p.waitForTimeout(1000);
    for (const name of ['Tes amis par plateforme', 'Même personne ?', 'Sur d’autres plateformes']) if (!(await p.getByRole('region', { name }).count())) throw new Error(name + ' missing');
    const chips = await p.getByRole('region', { name: 'Tes amis par plateforme' }).getByRole('listitem').allTextContents();
    if (chips[0] !== 'Steam 7' || chips.length !== 8) throw new Error('per platform ' + JSON.stringify(chips));
    const karim = p.getByRole('region', { name: 'Tous tes amis' }).getByRole('link', { name: /Karim/ });
    if (!(await karim.getByText('Riot Games').count())) throw new Error('other platforms missing on the Steam card');
    if (!(await p.getByRole('heading', { name: 'Sur d’autres plateformes (3)' }).count())) throw new Error('other platforms count');
    await shot('15i-friends-cross'); await p.mouse.wheel(0, 3000); await p.waitForTimeout(400); await shot('15j-friends-other-platforms');
  });
  await step('cross-platform friends: « Même personne ? » → Associer', async () => {
    await go('#/friends'); await p.waitForTimeout(1000);
    await p.getByRole('region', { name: 'Même personne ?' }).getByRole('button', { name: /^Associer Nora/ }).click(); await p.waitForTimeout(600);
    if (await p.getByRole('region', { name: 'Même personne ?' }).count()) throw new Error('suggestion still shown');
    if (!(await p.getByRole('heading', { name: 'Sur d’autres plateformes (2)' }).count())) throw new Error('Nora still under other platforms');
  });
  await step('cross-platform friends: add a friend, associate an account, remove the friend', async () => {
    await go('#/friends'); await p.waitForTimeout(800);
    await p.getByRole('button', { name: 'Ajouter un ami' }).click(); await p.waitForTimeout(300);
    const form = p.getByRole('region', { name: 'Ajouter un ami' });
    await form.getByLabel('Nom').fill('Léa');
    await form.getByLabel('Plateforme').selectOption('riot');
    await form.getByLabel('Riot ID').fill('lea #euw');
    await shot('15k-add-friend');
    await form.getByRole('button', { name: 'Ajouter' }).click(); await p.waitForTimeout(900);
    if (!/#\/ami\/ami%3A[0-9a-f]{12}$/.test(p.url())) throw new Error('not on the new card: ' + p.url());
    if (!(await p.getByRole('heading', { level: 1, name: 'Léa' }).count())) throw new Error('card heading missing');
    const accounts = p.getByRole('region', { name: 'Ses comptes' });
    if (!(await accounts.getByText('lea#euw').count())) throw new Error('riot id not cleaned: ' + (await accounts.textContent()));
    await accounts.getByRole('button', { name: 'Associer un compte' }).click(); await p.waitForTimeout(200);
    await accounts.getByLabel('Plateforme').selectOption('battlenet');
    await accounts.getByLabel('BattleTag').fill('Lea2194');
    await accounts.getByRole('button', { name: 'Associer' }).click(); await p.waitForTimeout(200);
    if (!(await accounts.getByRole('alert').count())) throw new Error('malformed BattleTag accepted');
    await accounts.getByLabel('BattleTag').fill('Lea#2194');
    await accounts.getByRole('button', { name: 'Associer' }).click(); await p.waitForTimeout(500);
    if (!(await accounts.getByText('Lea#2194').count())) throw new Error('BattleTag not added');
    await shot('15l-person-card');
    await p.getByRole('button', { name: 'Retirer cet ami' }).click(); await p.waitForTimeout(200);
    await p.getByRole('button', { name: 'Confirmer le retrait de Léa' }).click(); await p.waitForTimeout(800);
    if (!/#\/friends$/.test(p.url())) throw new Error('not back on friends: ' + p.url());
    if (await p.getByText('Léa').count()) throw new Error('Léa still listed');
  });
  await step('cross-platform friends: « Ses comptes » and « Ensemble » on a Steam profile', async () => {
    await go('#/friend/demo-karim'); await p.waitForTimeout(1500);
    const accounts = p.getByRole('region', { name: 'Ses comptes' });
    for (const id of ['Karim#EUW', 'Karim#2194']) if (!(await accounts.getByText(id).count())) throw new Error(id + ' missing');
    if (!(await accounts.getByRole('link', { name: 'Voir le profil Riot ID Karim#EUW' }).count())) throw new Error('public page link missing');
    await accounts.getByRole('button', { name: 'Copier Riot ID Karim#EUW' }).click(); await p.waitForTimeout(400);
    if (!(await p.getByText(/Identifiant copié|Copie impossible/).count())) throw new Error('no copy feedback');
    if (!(await p.getByRole('region', { name: 'Ensemble' }).count())) throw new Error('Ensemble missing');
    if (!(await p.getByRole('region', { name: 'Jeux en commun' }).getByText(/toi sur /).count())) throw new Error('cross-platform common game missing');
    await accounts.scrollIntoViewIfNeeded(); await shot('15m-steam-friend-accounts');
  });
  await step('cross-platform friends: card of a friend without Steam', async () => {
    await go('#/ami/ami%3Ade0000000004'); await p.waitForTimeout(1000);
    if (!(await p.getByRole('heading', { level: 1, name: 'Mehdi' }).count())) throw new Error('heading missing');
    for (const name of ['Ses comptes', 'Ensemble', 'C’est aussi un ami Steam ?']) if (!(await p.getByRole('region', { name }).count())) throw new Error(name + ' missing');
    await shot('15n-person-mehdi');
    await go('#/ami/ami%3Aunknown'); await p.waitForTimeout(800);
    if (!(await p.getByRole('heading', { name: 'Ami introuvable' }).count())) throw new Error('unknown card not handled');
  });
  await step('cross-platform friends: « Tes amis sur Riot Games » on VALORANT', async () => {
    await go('#/game/riot%3Avalorant'); await p.waitForTimeout(1500);
    const card = p.getByRole('complementary', { name: 'Tes amis sur Riot Games' });
    await card.scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    for (const id of ['Karim#EUW', 'Mehdi#7777']) if (!(await card.getByText(id).count())) throw new Error(id + ' missing');
    await shot('15o-valorant-friends');
    await go('#/game/rockstar%3Ardr2'); await p.waitForTimeout(1200);
    if (await p.getByRole('complementary', { name: /^Tes amis sur/ }).count()) throw new Error('card shown without friends on Rockstar');
  });

  // BOUTIQUE COMPARATEUR DE PRIX (Vitrine Nuit bleue)
  await p.setViewportSize({ width: 1440, height: 900 });
  await step('boutique: soldes, bande amis et filtres', async () => {
    await go('#/library'); await p.waitForTimeout(600);
    await p.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name: 'Boutique' }).click();
    await p.waitForTimeout(1000);
    if (!(await p.getByRole('heading', { level: 1, name: 'Boutique' }).count())) throw new Error('Boutique heading missing');
    if (!(await p.getByText('En solde, et tes amis l’ont').count())) throw new Error('friend deals strip missing');
    if (await p.getByText('Red Dead Redemption 2').count()) throw new Error('owned game leaked into Soldes');
    await shot('38-store-deals'); await audit('store-deals');
    await p.getByRole('button', { name: 'GOG' }).click(); await p.waitForTimeout(400);
    if (!(await p.getByText('Cyberpunk 2077').count())) throw new Error('Cyberpunk 2077 missing under GOG');
    await p.getByRole('button', { name: 'Retirer les filtres' }).click(); await p.waitForTimeout(300);
  });
  await step('boutique: fiche jeu, tableau boutiques et suivi prix', async () => {
    await p.getByText('Cyberpunk 2077').first().click(); await p.waitForTimeout(1000);
    if (!p.url().includes('#/store/game/')) throw new Error('url=' + p.url());
    if (!(await p.getByRole('heading', { level: 1, name: 'Cyberpunk 2077' }).count())) throw new Error('title missing');
    if (!(await p.getByText('Prix dans 3 boutiques').count())) throw new Error('offers table missing');
    if (await p.getByText('Humble Store').count()) throw new Error('reseller shown in offers table');
    await shot('39-store-game'); await audit('store-game');
    await p.getByRole('button', { name: /Ajouter à ma liste de souhaits/ }).click(); await p.waitForTimeout(400);
    if (!(await p.getByRole('button', { name: /Ne plus suivre/ }).count())) throw new Error('wishlist toggle did not update');
    await p.getByRole('button', { name: /Ne plus suivre/ }).click(); await p.waitForTimeout(300);
  });
  await step('boutique: gratuits, rappel et déjà possédé', async () => {
    await go('#/store?tab=free'); await p.waitForTimeout(900);
    if (!(await p.getByText('Jeux gratuits').count())) throw new Error('Jeux gratuits missing');
    if (!(await p.getByText('Déjà dans ta bibliothèque').count())) throw new Error('owned freebie badge missing');
    const remind = p.getByRole('button', { name: /Me le rappeler/ }).first();
    await remind.click(); await p.waitForTimeout(400);
    if (!(await p.getByRole('button', { name: /Rappel activé/ }).count())) throw new Error('reminder did not activate');
    await shot('40-store-free'); await audit('store-free');
  });
  await step('boutique: bundles et alerte liste de souhaits', async () => {
    await go('#/store?tab=bundles'); await p.waitForTimeout(900);
    if (!(await p.getByText('Humble Choice du mois').count())) throw new Error('Humble bundle missing');
    if (!(await p.getByText(/est dans ta liste de souhaits/).count())) throw new Error('wishlist match alert missing');
    await shot('41-store-bundles'); await audit('store-bundles');
  });
  await step('boutique: liste de souhaits multi-boutiques', async () => {
    await go('#/store?tab=wishlist'); await p.waitForTimeout(900);
    if (!(await p.getByText('Dans un bundle').count())) throw new Error('bundle badge missing in wishlist');
    await shot('42-store-wishlist'); await audit('store-wishlist');
  });
  await step('boutique: prix dans la recherche rapide (Ctrl+K)', async () => {
    await go('#/library'); await p.waitForTimeout(500);
    await p.keyboard.press('Control+k');
    await p.keyboard.type('cyberpunk');
    await p.waitForTimeout(700);
    if (!(await p.getByRole('option', { name: /Cyberpunk 2077 — En boutique/ }).count())) throw new Error('store price missing in palette');
    await shot('43-search-store');
    await p.keyboard.press('Escape');
  });
  await step('boutique: choix des couleurs et carte IsThereAnyDeal dans les Réglages', async () => {
    await go('#/settings'); await p.waitForTimeout(800);
    const paletteGroup = p.getByRole('radiogroup', { name: 'Couleurs de la Boutique' });
    await paletteGroup.scrollIntoViewIfNeeded(); await p.waitForTimeout(250);
    await paletteGroup.getByRole('radio', { name: 'Émeraude' }).click(); await p.waitForTimeout(250);
    if ((await p.getByTestId('store-palette-preview').getAttribute('data-store-palette')) !== 'emeraude') throw new Error('palette preview did not switch');
    await shot('44b-settings-store-palette');
    await paletteGroup.getByRole('radio', { name: 'Bleu nuit' }).click(); await p.waitForTimeout(200);
    const itad = p.locator('#itad');
    await itad.scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    if (!(await itad.getByText('Boutique et comparateur de prix').count())) throw new Error('ITAD card missing');
    await shot('44-settings-itad');
  });
  await step('boutique: thème clair (Clair)', async () => {
    await p.keyboard.press('Control+k');
    await p.keyboard.type('clair');
    await p.waitForTimeout(250);
    await p.getByRole('option', { name: 'Thème : Clair' }).click();
    await p.waitForTimeout(400);
    await go('#/store'); await p.evaluate(() => document.querySelector('main')?.scrollTo(0, 0)); await p.waitForTimeout(900); await shot('45-store-deals-light'); await audit('store-deals-light');
    await go('#/store?tab=free'); await p.evaluate(() => document.querySelector('main')?.scrollTo(0, 0)); await p.waitForTimeout(800); await shot('46-store-free-light'); await audit('store-free-light');
    await go('#/store/game/demo-itad-cp2077'); await p.evaluate(() => document.querySelector('main')?.scrollTo(0, 0)); await p.waitForTimeout(800); await shot('47-store-game-light'); await audit('store-game-light');
    // Retour au thème Nuit
    await p.keyboard.press('Control+k');
    await p.keyboard.type('nuit');
    await p.waitForTimeout(250);
    await p.getByRole('option', { name: 'Thème : Nuit' }).click();
    await p.waitForTimeout(300);
  });

  await p.reload();

  // SMALL WINDOW (1100 × 700)
  await p.setViewportSize({ width: 1100, height: 700 });
  for (const [n, h] of [['24-s-home', '#/'], ['25-s-library', '#/library'], ['26-s-game', '#/game/steam%3A1030300'], ['27-s-stats', '#/stats'], ['28-s-settings', '#/settings'], ['28b-s-friends', '#/friends'], ['28c-s-person', '#/ami/ami%3Ade0000000004'], ['28d-s-store', '#/store'], ['28e-s-store-free', '#/store?tab=free'], ['28f-s-store-game', '#/store/game/demo-itad-cp2077']]) {
    await step('small ' + n, async () => { await go(h); await p.waitForTimeout(1000); await shot(n); await audit(n); });
  }
  // VERY SMALL WINDOW (880 × 560) — barre sur 1 ligne sans débordement + Boutique lisible
  await p.setViewportSize({ width: 880, height: 560 });
  await step('very small 880x560 top bar + boutique', async () => {
    await go('#/store'); await p.waitForTimeout(900);
    const check = await p.evaluate(() => {
      const header = document.querySelector('header');
      const hr = header.getBoundingClientRect();
      const spills = [];
      for (const b of header.querySelectorAll('button, a')) {
        const r = b.getBoundingClientRect(); if (!r.width) continue;
        if (r.right > hr.right + 1) spills.push('OVER_RIGHT:' + (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 20));
        for (const c of b.querySelectorAll('*')) {
          const cr = c.getBoundingClientRect();
          if (cr.width && (cr.right > r.right + 1 || cr.left < r.left - 1)) spills.push(`${(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 20)} > ${c.tagName}`);
        }
      }
      return { height: hr.height, spills };
    });
    await shot('48-xs-store-deals'); await audit('xs-store-deals');
    if (check.height > 84) throw new Error('880px header height ' + check.height);
    if (check.spills.length) throw new Error('880px spills: ' + JSON.stringify(check.spills));
    await go('#/store?tab=free'); await p.waitForTimeout(800); await shot('49-xs-store-free'); await audit('xs-store-free');
    await go('#/store/game/demo-itad-cp2077'); await p.waitForTimeout(800); await shot('50-xs-store-game'); await audit('xs-store-game');
  });
  // LARGE WINDOW
  await p.setViewportSize({ width: 1920, height: 1080 });
  for (const [n, h] of [['29-l-home', '#/'], ['30-l-library', '#/library'], ['31-l-game', '#/game/steam%3A1030300'], ['31b-l-friends', '#/friends']]) {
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
