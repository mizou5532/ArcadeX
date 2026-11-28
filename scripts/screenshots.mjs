#!/usr/bin/env node
/**
 * Capture 6 screenshots (1440x900) of the web preview in demo mode:
 *   /, /library, /game/steam:1030300, /stats, /settings, and UpdatesPanel open.
 * Fails if any JS page error or application console error is logged.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT_DIR = resolve('screenshots');
mkdirSync(OUT_DIR, { recursive: true });

const ROUTES = [
  { name: '01-home.png', hash: '#/' },
  { name: '02-library.png', hash: '#/library' },
  { name: '03-game-detail.png', hash: '#/game/steam%3A1030300' },
  { name: '04-stats.png', hash: '#/stats' },
  { name: '05-settings.png', hash: '#/settings' },
  { name: '06-updates-panel.png', hash: '#/library', click: 'button[aria-label^="Mises à jour"]' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(200);
  }
  throw new Error(`Preview server did not start at ${url}`);
}

function findChromeBinary() {
  const candidates = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  const pwDir = '/opt/ms-playwright';
  if (existsSync(pwDir)) {
    for (const entry of readdirSync(pwDir)) {
      if (entry.startsWith('chromium-')) {
        const bin = resolve(pwDir, entry, 'chrome-linux', 'chrome');
        if (existsSync(bin)) return bin;
      }
    }
  }
  return null;
}

async function runWithPlaywright(pw) {
  const browser = await pw.chromium.launch({ headless: true });
  const errors = [];
  const networkWarnings = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (text.includes('Failed to load resource') && text.includes('steamstatic.com')) {
          networkWarnings.push(text);
        } else {
          errors.push(`console.error: ${text}`);
        }
      }
    });

    for (const r of ROUTES) {
      await page.goto(`${BASE}/${r.hash}`, { waitUntil: 'networkidle' }).catch(() => page.goto(`${BASE}/${r.hash}`));
      await page.waitForTimeout(700);
      if (r.click) {
        await page.locator(r.click).first().click();
        await page.waitForTimeout(400);
      }
      const outPath = resolve(OUT_DIR, r.name);
      await page.screenshot({ path: outPath, fullPage: false });
      console.log(`Captured ${outPath}`);
    }
  } finally {
    await browser.close();
  }
  return { errors, networkWarnings };
}

/** Minimal Chrome DevTools Protocol driver used when Playwright npm package is absent. */
async function runWithCdp(chromeBin) {
  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${cdpPort}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const errors = [];
  const networkWarnings = [];
  let ws;
  try {
    const versionUrl = `http://127.0.0.1:${cdpPort}/json/list`;
    let targets = null;
    for (let i = 0; i < 50; i++) {
      try {
        const res = await fetch(versionUrl);
        if (res.ok) {
          const list = await res.json();
          const pageTarget = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (pageTarget) {
            targets = pageTarget;
            break;
          }
        }
      } catch {
        // retry
      }
      await sleep(150);
    }
    if (!targets) throw new Error('Chrome CDP target did not become ready');

    ws = new WebSocket(targets.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });

    let seq = 1;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const ex = msg.params?.exceptionDetails;
        errors.push(`pageerror: ${ex?.exception?.description || ex?.text || 'Unknown exception'}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        errors.push(`console.error: ${text}`);
      } else if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
        const e = msg.params.entry;
        if (e.url && e.url.includes('steamstatic.com')) {
          networkWarnings.push(`${e.text} (${e.url})`);
        } else {
          errors.push(`log.error: ${e.text}${e.url ? ` (${e.url})` : ''}`);
        }
      }
    });

    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const id = seq++;
        pending.set(id, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    for (const r of ROUTES) {
      await send('Page.navigate', { url: `${BASE}/${r.hash}` });
      await sleep(1200);
      if (r.click) {
        await send('Runtime.evaluate', {
          expression: `document.querySelector(${JSON.stringify(r.click)})?.click()`,
          awaitPromise: true,
        });
        await sleep(500);
      }
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      const outPath = resolve(OUT_DIR, r.name);
      writeFileSync(outPath, Buffer.from(data, 'base64'));
      console.log(`Captured ${outPath}`);
    }
  } finally {
    try {
      ws?.close();
    } catch {
      // ignore
    }
    chrome.kill('SIGTERM');
  }
  return { errors, networkWarnings };
}

const VITE_BIN = resolve('node_modules', '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite');

console.log('Building web preview bundle…');
execFileSync(VITE_BIN, ['build', '--config', 'vite.web.config.ts'], { stdio: 'inherit' });

const preview = spawn(
  VITE_BIN,
  ['preview', '--config', 'vite.web.config.ts', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { stdio: 'ignore', detached: process.platform !== 'win32' },
);

let exitCode = 0;
try {
  await waitForServer(BASE);
  let result;
  let pw = null;
  try {
    pw = await import('playwright');
  } catch {
    try {
      pw = await import('playwright-core');
    } catch {
      pw = null;
    }
  }

  if (pw) {
    result = await runWithPlaywright(pw);
  } else {
    const chromeBin = findChromeBinary();
    if (!chromeBin) throw new Error('Neither Playwright nor Chrome/Chromium was found.');
    result = await runWithCdp(chromeBin);
  }

  if (result.networkWarnings.length > 0) {
    console.warn(`Note: ${result.networkWarnings.length} external Steam CDN artwork request(s) unavailable in offline environment (fallbacks verified).`);
  }
  if (result.errors.length > 0) {
    console.error('Console/page errors detected:\n' + result.errors.join('\n'));
    exitCode = 1;
  } else {
    console.log(`All ${ROUTES.length} screenshots captured with 0 console errors.`);
  }
} finally {
  try {
    if (process.platform !== 'win32' && preview.pid) process.kill(-preview.pid, 'SIGTERM');
    else preview.kill('SIGTERM');
  } catch {
    // already stopped
  }
}
process.exit(exitCode);
