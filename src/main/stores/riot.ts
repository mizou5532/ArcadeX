import type { GameLaunch } from '@shared/types';
import { joinFor, type StoreEnv } from './env';
import { storeGame, type StoreDetector } from './game';

/**
 * Connecteur Riot Games (VALORANT, League of Legends, Legends of Runeterra, 2XKO).
 * Chaque jeu installé a un fichier `Metadata/<produit>.<version>/<produit>.<version>.product_settings.yaml`
 * (dossier d'installation) ; `RiotClientInstalls.json` donne le Riot Client qui le lance.
 */

export const RIOT_PRODUCTS: Readonly<Record<string, { title: string; processNames: string[] }>> = {
  valorant: { title: 'VALORANT', processNames: ['VALORANT-Win64-Shipping'] },
  league_of_legends: { title: 'League of Legends', processNames: ['League of Legends'] },
  bacon: { title: 'Legends of Runeterra', processNames: ['LoR'] },
  lion: { title: '2XKO', processNames: [] },
};

/** Le Riot Client lui-même a aussi un fichier de réglages : ce n'est pas un jeu. */
const IGNORED = new Set(['riot_client']);

function knownProduct(code: string) {
  return Object.prototype.hasOwnProperty.call(RIOT_PRODUCTS, code) ? RIOT_PRODUCTS[code] : undefined;
}

/** Valeur d'un scalaire YAML (entre guillemets doubles, simples, ou nu avec commentaire). */
function yamlScalar(raw: string): string {
  const v = raw.trim();
  if (v.startsWith('"')) {
    let out = '';
    for (let i = 1; i < v.length; i++) {
      const ch = v[i];
      if (ch === '"') break;
      if (ch === '\\' && i + 1 < v.length) {
        const next = v[++i];
        if (next === 'n') out += '\n';
        else if (next === 't') out += '\t';
        else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(v.slice(i + 1, i + 5))) {
          out += String.fromCharCode(parseInt(v.slice(i + 1, i + 5), 16));
          i += 4;
        } else out += next;
      } else out += ch;
    }
    return out;
  }
  if (v.startsWith("'")) {
    let out = '';
    for (let i = 1; i < v.length; i++) {
      if (v[i] === "'") {
        if (v[i + 1] === "'") {
          out += "'";
          i++;
        } else break;
      } else out += v[i];
    }
    return out;
  }
  return v.replace(/\s+#.*$/, '').trim();
}

/** Clés du premier niveau d'un fichier `product_settings.yaml` (les blocs imbriqués sont ignorés). */
export function parseProductSettings(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line || /^\s/.test(line) || line.startsWith('#') || line.startsWith('-')) continue;
    const m = /^([A-Za-z0-9_.-]+)\s*:(?:\s+(.*))?$/.exec(line);
    if (!m) continue;
    out[m[1]] = yamlScalar(m[2] ?? '');
  }
  return out;
}

/** « valorant.live.product_settings.yaml » → produit « valorant », version « live ». */
export function riotProductFromFile(name: string): { product: string; patchline: string } | null {
  const m = /^([a-z0-9_]+)(?:\.([a-z0-9_]+))?\.product_settings\.yaml$/i.exec(name);
  return m ? { product: m[1].toLowerCase(), patchline: (m[2] ?? 'live').toLowerCase() } : null;
}

export interface RiotClientInstalls {
  /** Dossier du jeu (avec « / » final) → Riot Client qui le gère. */
  associated: Record<string, string>;
  rcDefault?: string;
  rcLive?: string;
}

export function parseRiotClientInstalls(text: string): RiotClientInstalls | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const o = data as Record<string, unknown>;
  const associated: Record<string, string> = {};
  if (typeof o.associated_client === 'object' && o.associated_client !== null && !Array.isArray(o.associated_client)) {
    for (const [k, v] of Object.entries(o.associated_client as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) associated[k] = v.trim();
    }
  }
  return {
    associated,
    ...(typeof o.rc_default === 'string' && o.rc_default.trim() ? { rcDefault: o.rc_default.trim() } : {}),
    ...(typeof o.rc_live === 'string' && o.rc_live.trim() ? { rcLive: o.rc_live.trim() } : {}),
  };
}

/** Riot Client du jeu : celui associé à son dossier, sinon le client par défaut. */
function clientFor(installs: RiotClientInstalls | null, installDir: string, platform: NodeJS.Platform): string | undefined {
  if (!installs) return undefined;
  const norm = (p: string) => {
    const s = p.replace(/\\/g, '/').replace(/\/*$/, '/');
    return platform === 'win32' ? s.toLowerCase() : s;
  };
  const target = norm(installDir);
  const entries = Object.entries(installs.associated);
  const exact = entries.find(([k]) => norm(k) === target);
  // Mac : la clé peut pointer à l'intérieur de l'appli (…/League of Legends.app/Contents/LoL/).
  const inside = exact ?? entries.find(([k]) => norm(k).startsWith(target));
  return inside?.[1] ?? installs.rcDefault ?? installs.rcLive;
}

const prettify = (code: string) => code.split('_').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** Titre d'un produit inconnu : son dernier dossier parlant (« D:/Jeux/Mon Jeu/live » → « Mon Jeu »). */
function titleFromFolder(full: string): string | undefined {
  const segments = full.replace(/\\/g, '/').split('/').filter(Boolean).reverse();
  const name = segments.find((seg) => !/^(live|pbe)$/i.test(seg) && !/^[A-Za-z]:$/.test(seg));
  return name?.replace(/\.app$/i, '') || undefined;
}

function nativePath(env: StoreEnv, p: string): string {
  return env.platform === 'win32' ? p.replace(/\//g, '\\').replace(/\\+$/, '') : p.replace(/\/+$/, '') || '/';
}

export const detectRiot: StoreDetector = async (env) => {
  if (env.platform !== 'win32' && env.platform !== 'darwin') return { games: [], detected: false };
  const root = env.platform === 'win32' ? joinFor(env, env.programData, 'Riot Games') : '/Users/Shared/Riot Games';
  const metaDir = joinFor(env, root, 'Metadata');
  const entries = await env.list(metaDir);
  const installsText = await env.readText(joinFor(env, root, 'RiotClientInstalls.json'));
  if (!entries && installsText === null) return { games: [], detected: false };
  const installs = installsText !== null ? parseRiotClientInstalls(installsText) : null;

  // Fichiers de réglages : dans un sous-dossier par produit, ou directement dans Metadata.
  const settingsFiles: { dir: string; file: string }[] = [];
  for (const entry of entries ?? []) {
    if (riotProductFromFile(entry)) {
      settingsFiles.push({ dir: metaDir, file: entry });
      continue;
    }
    for (const file of (await env.list(joinFor(env, metaDir, entry))) ?? []) {
      if (riotProductFromFile(file)) settingsFiles.push({ dir: joinFor(env, metaDir, entry), file });
    }
  }

  const games = [];
  const seen = new Set<string>();
  for (const { dir, file } of settingsFiles) {
    const id = riotProductFromFile(file)!;
    if (IGNORED.has(id.product)) continue;
    const text = await env.readText(joinFor(env, dir, file));
    const settings = text !== null ? parseProductSettings(text) : {};
    const full = settings.product_install_full_path;
    if (!full) continue;
    const platformId = id.patchline === 'live' ? id.product : `${id.product}.${id.patchline}`;
    if (seen.has(platformId)) continue;
    seen.add(platformId);

    const known = knownProduct(id.product);
    const base = known?.title ?? titleFromFolder(full) ?? prettify(id.product);
    const title = id.patchline === 'live' ? base : `${base} (${id.patchline.toUpperCase()})`;
    const installPath = nativePath(env, full);
    const client = clientFor(installs, full, env.platform);
    const launch: GameLaunch = {};
    if (client) {
      const exe = nativePath(env, client);
      launch.play = { exe, args: [`--launch-product=${id.product}`, `--launch-patchline=${id.patchline}`] };
      launch.install = launch.play;
      launch.uninstall = { exe, args: [`--uninstall-product=${id.product}`, `--uninstall-patchline=${id.patchline}`] };
    }
    if (known?.processNames.length) launch.processNames = known.processNames;
    games.push(storeGame('riot', platformId, title, { installed: await env.exists(installPath), installPath, launch }));
  }
  return { games, detected: true };
};
