/**
 * Serveur maison ArcadeX (MacBook) : prépare la Boutique et la dépose sur le relais Cloudflare.
 * Lancé toutes les 3 h par systemd (Ubuntu, `server/linux/install.sh`) ou launchd (macOS, `server/mac/install.sh`).
 *
 *   node arcadex-serveur.mjs            un passage complet (soldes, gratuits, bundles, prix Epic)
 *   node arcadex-serveur.mjs --essai    prépare tout sans rien déposer (pour vérifier)
 *
 * Réglages : `config.json` à côté du programme : { "feedUrl": "https://arcadex-boutique.pages.dev", "token": "<64 hex>" }.
 * Le jeton reste sur le MacBook (fichier lisible par toi seulement) ; il n'est jamais affiché.
 */
import { appendFile, readFile, stat, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeStoreTitle, type StoreGameSummary } from '@shared/store';
import {
  FEED_DEALS_PAGES,
  FEED_FORMAT,
  applyEpicPrices,
  epicSearchKeywords,
  isEpicShop,
  matchEpicPrice,
  epicCurrencies,
  parseEpicSearch,
  type FeedDealsPage,
  type FeedEpicPrice,
  type FeedEpicPrices,
  type FeedMeta,
} from '@shared/store-feed';
import { StoreService } from '../main/store-service';
import { ExchangeRateService } from '../main/store-public';
import { getEpicFreeGames } from '../main/epic/free-games';
import { getSteamSpecials } from '../main/steam/specials';
import { getAppDetails, getPrices } from '../main/steam/api';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const LOG = path.join(DIR, 'serveur.log');
/** Titres Epic lus au plus par passage (un vrai navigateur, ~3 s chacun). */
const EPIC_MAX = 80;

/** Le peu de Playwright dont le serveur a besoin (installé sur le MacBook, pas dans ce dépôt). */
interface ResponseLike {
  url(): string;
  status(): number;
  headers(): Record<string, string>;
  json(): Promise<unknown>;
}
interface PageLike {
  on(event: 'response', cb: (r: ResponseLike) => void): void;
  off(event: 'response', cb: (r: ResponseLike) => void): void;
  goto(url: string, opts: { waitUntil: 'domcontentloaded'; timeout: number }): Promise<unknown>;
  waitForResponse(pred: (r: ResponseLike) => boolean, opts: { timeout: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(expression: string): Promise<T>;
  title(): Promise<string>;
  url(): string;
}
interface PlaywrightLike {
  chromium: {
    launch(opts: { headless: boolean }): Promise<{
      newContext(opts: { locale: string; timezoneId: string; viewport: { width: number; height: number } }): Promise<{ newPage(): Promise<PageLike> }>;
      close(): Promise<void>;
    }>;
  };
}

async function log(line: string): Promise<void> {
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'America/Toronto' }).slice(0, 16);
  const text = `[${stamp}] ${line}\n`;
  process.stdout.write(text);
  try {
    // Journal court : au-delà de 1 Mo, l'ancien est mis de côté.
    const s = await stat(LOG).catch(() => null);
    if (s && s.size > 1_000_000) await rename(LOG, `${LOG}.1`);
    await appendFile(LOG, text);
  } catch {
    /* le journal n'est jamais bloquant */
  }
}

interface Config {
  feedUrl: string;
  token: string;
}

async function readConfig(): Promise<Config> {
  const raw = JSON.parse(await readFile(path.join(DIR, 'config.json'), 'utf8')) as Partial<Config>;
  if (!raw.feedUrl || !/^https:\/\/[a-z0-9.-]+\.(pages|workers)\.dev$/i.test(raw.feedUrl.replace(/\/$/, ''))) throw new Error('config.json : adresse du relais invalide');
  if (!raw.token || !/^[a-f0-9]{64}$/.test(raw.token)) throw new Error('config.json : jeton invalide');
  return { feedUrl: raw.feedUrl.replace(/\/$/, ''), token: raw.token };
}

/** Données que la page Epic embarque elle-même (rendu côté serveur), en texte JSON. */
const EMBEDDED_DATA = `(() => {
  const out = [];
  for (const k of ['__REACT_QUERY_INITIAL_QUERIES__', '__NEXT_DATA__', '__INITIAL_STATE__']) {
    try { if (window[k]) out.push(JSON.stringify(window[k])); } catch (e) {}
  }
  for (const s of document.querySelectorAll('script[type="application/json"]')) out.push(s.textContent || '');
  return out;
})()`;

/** Page « Just a moment… » / « Attention Required » (vérification anti-robots) au lieu de la boutique. */
export function isBotCheckPage(title: string, statuses: ReadonlySet<number>): boolean {
  return /just a moment|attention required|un instant/i.test(title) || (statuses.has(403) && !statuses.has(200) && !title);
}

/** Lit les vrais prix Epic au Canada avec un vrai navigateur : la page de recherche fait sa propre requête. */
async function readEpicPrices(titles: string[]): Promise<Map<string, FeedEpicPrice>> {
  const out = new Map<string, FeedEpicPrice>();
  if (titles.length === 0) return out;
  // playwright-core est installé à côté du programme par install.sh (avec son Chromium).
  const moduleName = 'playwright-core';
  const pw = (await import(/* @vite-ignore */ moduleName)) as PlaywrightLike;
  const browser = await pw.chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ locale: 'en-CA', timezoneId: 'America/Toronto', viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const byKeyword = new Map<string, string[]>();
    for (const t of titles) {
      const k = epicSearchKeywords(t);
      byKeyword.set(k, [...(byKeyword.get(k) ?? []), t]);
    }
    let n = 0;
    let explained = 0;
    for (const [keywords, wanted] of byKeyword) {
      if (n++ >= EPIC_MAX) break;
      const found: FeedEpicPrice[] = [];
      const seen = { json: 0, paths: new Set<string>(), statuses: new Set<number>(), currencies: new Set<string>() };
      const onResponse = async (res: ResponseLike) => {
        try {
          const u = new URL(res.url());
          if (!/(^|\.)epicgames\.com$/.test(u.hostname)) return;
          seen.statuses.add(res.status());
          if (!/json/i.test(res.headers()['content-type'] ?? '')) return;
          seen.json++;
          seen.paths.add(u.hostname.replace(/\.?epicgames\.com$/, '') + u.pathname.slice(0, 40));
          const body = await res.json();
          found.push(...parseEpicSearch(body));
          for (const c of epicCurrencies(body)) seen.currencies.add(c);
        } catch {
          /* autre requête de la page */
        }
      };
      page.on('response', onResponse);
      try {
        // On attend la réponse de la page en même temps que son chargement (sinon on raterait une réponse rapide).
        const searched = page.waitForResponse((r: ResponseLike) => r.url().includes('/graphql'), { timeout: 15_000 }).catch(() => undefined);
        await page.goto(`https://store.epicgames.com/en-CA/browse?q=${encodeURIComponent(keywords)}&sortBy=relevancy&sortDir=DESC&count=40`, {
          waitUntil: 'domcontentloaded',
          timeout: 30_000,
        });
        await searched;
        await page.waitForTimeout(1500);
        // Pas de réponse à part : les jeux sont peut-être dans les données que la page embarque elle-même.
        if (found.length === 0) {
          for (const text of await page.evaluate<string[]>(EMBEDDED_DATA).catch(() => [] as string[])) {
            try {
              const body = JSON.parse(text) as unknown;
              found.push(...parseEpicSearch(body));
              for (const c of epicCurrencies(body)) seen.currencies.add(c);
            } catch {
              /* pas du JSON */
            }
          }
        }
        // Page de vérification anti-robots d'Epic : inutile d'insister pour les autres jeux de ce passage.
        const title = (await page.title().catch(() => '')).slice(0, 60);
        if (found.length === 0 && isBotCheckPage(title, seen.statuses)) {
          await log(`Epic : la boutique Epic refuse les navigateurs automatiques (page « ${title} ») ; les prix Epic restent « Voir le prix »`);
          break;
        }
        // Toujours rien : on note ce que la page a montré (les 3 premières fois), pour savoir quoi corriger.
        if (found.length === 0 && explained++ < 3) {
          await log(
            `Epic : rien pour « ${keywords} » · page « ${title} » · ${page.url().slice(0, 80)} · codes ${[...seen.statuses].join('/') || '—'} · ` +
              `${seen.json} réponses JSON (${[...seen.paths].slice(0, 6).join(', ') || '—'}) · monnaies ${[...seen.currencies].join('/') || '—'}`,
          );
        }
      } catch (e) {
        await log(`Epic : « ${keywords} » n'a pas répondu (${(e as Error).message.split('\n')[0]})`);
      } finally {
        page.off('response', onResponse);
      }
      for (const t of wanted) {
        const hit = matchEpicPrice(found, t);
        if (hit) out.set(normalizeStoreTitle(t), hit);
      }
      // Toutes les éditions vues servent aussi (fiche d'un jeu : autres éditions).
      for (const p of found) if (!out.has(normalizeStoreTitle(p.title))) out.set(normalizeStoreTitle(p.title), p);
      await page.waitForTimeout(1200);
    }
  } finally {
    await browser.close();
  }
  return out;
}

async function put(cfg: Config, name: string, body: unknown): Promise<void> {
  const res = await fetch(`${cfg.feedUrl}/v1/${name}.json`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status !== 204) throw new Error(`dépôt ${name} refusé (${res.status})`);
}

export async function runOnce(opts: { dryRun?: boolean } = {}): Promise<void> {
  const started = Date.now();
  const cfg = opts.dryRun ? null : await readConfig();
  const fx = new ExchangeRateService({ cacheFile: path.join(DIR, 'cache', 'fx-usdcad.json') });
  const svc = new StoreService({
    cacheFile: path.join(DIR, 'cache', 'store.json'),
    apiKey: async () => undefined,
    usdToCad: () => fx.getUsdToCad(),
    // Boutique pour tout le monde : chaque appli cache elle-même les jeux que son joueur possède.
    ownedTitles: async () => [],
    ownedAppIds: async () => [],
    friends: async () => null,
    epicFree: () => getEpicFreeGames(),
    steamSpecials: () => getSteamSpecials(),
    steamPrices: (ids) => getPrices(ids),
    steamDetails: (appId) => getAppDetails(appId),
  });

  // 1. Soldes (3 pages de 180), gratuits, bundles, boutiques.
  const pages: StoreGameSummary[][] = [];
  const nexts: (number | null)[] = [];
  for (let p = 0; p < FEED_DEALS_PAGES; p++) {
    const page = await svc.deals({ offset: p * 180 });
    if (page.status !== 'ok') throw new Error(`soldes page ${p + 1} : ${page.status}`);
    pages.push(page.games);
    nexts.push(page.nextOffset);
    if (page.nextOffset == null) break;
  }
  const [free, bundles, shops] = await Promise.all([svc.freeGames(), svc.bundles(), svc.shops()]);

  // 2. Vrais prix Epic pour chaque solde Epic encore estimée.
  const epicTitles = [...new Set(pages.flat().filter((g) => g.best && isEpicShop(g.best.shop) && g.best.estimated).map((g) => g.title))];
  let epic = new Map<string, FeedEpicPrice>();
  try {
    epic = await readEpicPrices(epicTitles);
  } catch (e) {
    await log(`Epic : navigateur indisponible (${(e as Error).message.split('\n')[0]}) ; les prix Epic restent « Voir le prix »`);
  }
  const updatedAt = new Date().toISOString();
  const epicFile: FeedEpicPrices = { format: FEED_FORMAT, updatedAt, prices: Object.fromEntries(epic) };
  const fixed = pages.map((games) =>
    games
      .map((g) => (g.best ? { ...g, best: applyEpicPrices([g.best], g.title, epicFile)[0] } : g))
      // Le vrai prix Epic n'est plus en solde : la carte sort des Soldes.
      .filter((g) => (g.best?.cut ?? 0) > 0),
  );

  const meta: FeedMeta = { format: FEED_FORMAT, updatedAt, epicPrices: epic.size, deals: fixed.reduce((n, g) => n + g.length, 0) };
  // Pages en trop d'un passage précédent : vidées, pour qu'une vieille page ne survive pas.
  const dealPages = Array.from({ length: FEED_DEALS_PAGES }, (_, i): [string, FeedDealsPage] => [
    `deals-${i}`,
    { format: FEED_FORMAT, updatedAt, games: fixed[i] ?? [], nextOffset: i < fixed.length ? nexts[i] : null },
  ]);
  const files: [string, unknown][] = [
    ...dealPages,
    ['free', { format: FEED_FORMAT, updatedAt, ...free }],
    ['bundles', { format: FEED_FORMAT, updatedAt, ...bundles }],
    ['shops', { format: FEED_FORMAT, updatedAt, shops }],
    ['epic-prices', epicFile],
    // meta en dernier : l'appli ne lit les autres fichiers que si meta est à jour.
    ['meta', meta],
  ];
  if (cfg) for (const [name, body] of files) await put(cfg, name, body);
  await svc.flush();
  await log(
    `${opts.dryRun ? 'Essai' : 'Passage'} fini en ${Math.round((Date.now() - started) / 1000)} s : ${meta.deals} soldes, ${epic.size} prix Epic (${epicTitles.length} cherchés)${opts.dryRun ? ', rien déposé' : ', déposé sur le relais'}`,
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runOnce({ dryRun: process.argv.includes('--essai') }).catch(async (e) => {
    await log(`Échec : ${(e as Error).message}`);
    process.exitCode = 1;
  });
}
