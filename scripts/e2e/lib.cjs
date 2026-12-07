'use strict';
/**
 * Essais de bout en bout sur la VRAIE appli Electron (pas l'aperçu web) : on clique comme une personne,
 * on lit le presse-papiers, les fichiers écrits sur le disque, les liens ouverts dans le navigateur.
 *
 * Prérequis : `npm run build` (et, pour packaged.cjs, `npx electron-builder --linux dir --publish never`),
 * plus le paquet `playwright` (pas une dépendance du projet : installé globalement ou à côté).
 * Lancer, sous Linux sans écran : `xvfb-run -a -s "-screen 0 1920x1200x24" node scripts/e2e/demo.cjs`
 * (idem real.cjs, topbar.cjs, perf.cjs, packaged.cjs). Code de sortie non nul au moindre échec.
 * Captures et résultats : `$E2E_OUT/run-<nom>/` (par défaut dans le dossier temporaire du système).
 * Chaque essai part d'un profil neuf (dossier temporaire) : tes vraies données ne sont jamais touchées.
 * Les liens externes et l'ouverture de dossiers sont notés, jamais ouverts.
 */
const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRATCH = process.env.E2E_OUT || path.join(os.tmpdir(), 'arcadex-e2e');

function makeRun(name) {
  const OUT = path.join(SCRATCH, 'run-' + name);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const results = [];
  const consoleErrors = [];
  const pageErrors = [];
  const cur = { app: null, win: null, logs: [] };
  let shots = 0;

  const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const assert = (c, m) => {
    if (!c) throw new Error(m);
  };

  async function launch(userData, { demo = true, env = {}, exe, args, lang = process.env.E2E_LANG === 'en' ? 'en' : 'fr' } = {}) {
    const executablePath = exe || process.env.APP_EXE || path.join(ROOT, 'node_modules/electron/dist/electron');
    const baseArgs = args || (process.env.APP_EXE ? [] : [ROOT]);
    // Les essais lisent les textes français ; l'appli démarre en anglais sur un profil neuf
    // (E2E_LANG=en pour les essais en anglais ; lang: null pour ne rien écrire). Un profil qui a déjà choisi sa langue la garde.
    const prefsFile = path.join(userData, 'system-prefs.json');
    let prefs = {};
    try {
      prefs = JSON.parse(fs.readFileSync(prefsFile, 'utf8'));
    } catch {
      /* profil neuf (ou fichier abîmé exprès : on le laisse tel quel) */
      if (fs.existsSync(prefsFile)) prefs = null;
    }
    if (lang && prefs && typeof prefs === 'object' && !prefs.language) {
      fs.mkdirSync(userData, { recursive: true });
      fs.writeFileSync(prefsFile, JSON.stringify({ ...prefs, language: lang }));
    }
    const app = await electron.launch({
      executablePath,
      args: [...baseArgs, '--no-sandbox', `--user-data-dir=${userData}`],
      env: { ...process.env, ...(demo ? { STEAMMM_DEMO: '1' } : { STEAMMM_DEMO: '' }), ...env },
      timeout: 60000,
    });
    const logs = [];
    app.process().stdout.on('data', (d) => logs.push(String(d)));
    app.process().stderr.on('data', (d) => logs.push(String(d)));
    const win = await app.firstWindow();
    win.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push({ at: safeUrl(win), text: m.text().slice(0, 300) });
    });
    win.on('pageerror', (e) => pageErrors.push({ at: safeUrl(win), text: String(e).slice(0, 300) }));
    await win.waitForLoadState('domcontentloaded');
    // Liens externes et ouverture de dossiers : notés, jamais ouverts.
    await app.evaluate(({ shell }) => {
      globalThis.__opened = [];
      shell.openExternal = async (u) => {
        globalThis.__opened.push(u);
      };
      shell.openPath = async (p) => {
        globalThis.__opened.push('path:' + p);
        return '';
      };
      shell.showItemInFolder = (p) => {
        globalThis.__opened.push('folder:' + p);
      };
    });
    cur.app = app;
    cur.win = win;
    cur.logs = logs;
    return { app, win, logs };
  }

  function safeUrl(win) {
    try {
      return decodeURIComponent(win.url().replace(/^.*#/, '#'));
    } catch {
      return '?';
    }
  }

  async function close() {
    if (!cur.app) return;
    const app = cur.app;
    cur.app = null;
    await Promise.race([app.close(), sleep(15000)]);
  }

  async function shot(name) {
    if (!cur.win) return;
    shots += 1;
    const file = path.join(OUT, `${String(shots).padStart(3, '0')}-${slug(name)}.png`);
    await cur.win.screenshot({ path: file, timeout: 10000 }).catch(() => undefined);
    return file;
  }

  async function step(name, fn) {
    const t0 = Date.now();
    try {
      await fn();
      results.push({ name, ok: true, ms: Date.now() - t0 });
      console.log('PASS', name, `(${Date.now() - t0} ms)`);
    } catch (e) {
      const err = String((e && e.message) || e).split('\n')[0].slice(0, 400);
      results.push({ name, ok: false, ms: Date.now() - t0, err });
      console.log('FAIL', name, '—', err);
      await shot('FAIL-' + name);
    }
  }

  async function go(hash) {
    await cur.win.evaluate((h) => {
      window.location.hash = h;
    }, hash);
    await sleep(400);
  }

  async function visible(loc, timeout = 6000) {
    await loc.first().waitFor({ state: 'visible', timeout });
    return loc;
  }

  async function gone(loc, timeout = 6000) {
    await loc.first().waitFor({ state: 'detached', timeout });
  }

  async function clipboard() {
    return cur.app.evaluate(({ clipboard: c }) => c.readText());
  }

  async function setClipboard(text) {
    await cur.app.evaluate(({ clipboard: c }, t) => c.writeText(t), text);
  }

  async function opened() {
    return cur.app.evaluate(() => globalThis.__opened.slice());
  }

  async function resize(width, height) {
    await cur.app.evaluate(({ BrowserWindow }, [w, h]) => {
      const b = BrowserWindow.getAllWindows()[0];
      if (b.isMaximized()) b.unmaximize();
      if (b.isFullScreen()) b.setFullScreen(false);
      b.setSize(w, h);
    }, [width, height]);
    await sleep(500);
    return cur.win.evaluate(() => [window.innerWidth, window.innerHeight]);
  }

  /** Mise en page : défilement horizontal, images cassées (hors CDN bloqué), texte qui déborde. */
  async function audit() {
    return cur.win.evaluate(() => {
      const main = document.querySelector('main') || document.documentElement;
      const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1 || main.scrollWidth > main.clientWidth + 1;
      const outside = [...document.querySelectorAll('main *')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return false;
          // Ignore ce qui est dans une rangée qui défile ou se coupe volontairement.
          for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (/(auto|scroll|hidden|clip)/.test(cs.overflowX)) return false;
          }
          return r.right > window.innerWidth + 2;
        })
        .map((el) => `${el.tagName.toLowerCase()}:${(el.textContent || '').trim().slice(0, 30)}`)
        .slice(0, 5);
      const textOverflow = [...document.querySelectorAll('h1,h2,h3,button,a,span,p')]
        .filter((el) => {
          const cs = getComputedStyle(el);
          return el.scrollWidth > el.clientWidth + 2 && cs.overflow === 'visible' && cs.whiteSpace === 'nowrap' && el.clientWidth > 0;
        })
        .map((el) => el.textContent.trim().slice(0, 40))
        .slice(0, 5);
      return { overflowX, outside, textOverflow };
    });
  }

  function report() {
    const failed = results.filter((r) => !r.ok);
    const relevantConsole = consoleErrors.filter((c) => !/Failed to load resource|ERR_TUNNEL|ERR_PROXY|ERR_NAME|ERR_CONNECTION|ERR_INTERNET|ERR_ABORTED|net::/.test(c.text));
    const summary = {
      total: results.length,
      passed: results.length - failed.length,
      failed,
      pageErrors,
      consoleErrors: relevantConsole,
      networkConsoleErrors: consoleErrors.length - relevantConsole.length,
      shots: OUT,
    };
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results, consoleErrors, pageErrors }, null, 2));
    console.log('\n==== SUMMARY', name, '====');
    console.log(JSON.stringify(summary, null, 1));
    return summary;
  }

  function tmpProfile(label) {
    return fs.mkdtempSync(path.join(os.tmpdir(), `arcadex-${label}-`));
  }

  return { OUT, cur, results, consoleErrors, pageErrors, launch, close, shot, step, go, visible, gone, clipboard, setClipboard, opened, resize, audit, report, tmpProfile, sleep, assert, slug };
}

module.exports = { makeRun, ROOT, SCRATCH };
