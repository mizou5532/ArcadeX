import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * N° 9 : cache des images sur le disque. Le rendu demande `steammm-img://img/?u=<adresse https>` ;
 * l'image est téléchargée une seule fois puis servie depuis `<données>/cache/images` (instantané,
 * hors connexion). « Vider le cache » efface aussi ce dossier.
 */

/** Hôtes d'images autorisés (suffixes exacts) : le protocole ne doit pas servir de proxy ouvert. */
const ALLOWED_HOST_SUFFIXES = ['steamstatic.com', 'steampowered.com', 'steamusercontent.com', 'epicgames.com', 'unrealengine.com', 'igdb.com', 'steamgriddb.com', 'gog-statics.com', 'isthereanydeal.com'];
/** CDN Akamai officiels de Valve utilisés notamment pour les icônes de succès et avatars Steam. */
const ALLOWED_EXACT_HOSTS = new Set([
  'steamcdn-a.akamaihd.net',
  'steamcommunity-a.akamaihd.net',
  'steamuserimages-a.akamaihd.net',
  // Compte Xbox : jaquettes (titlehub) et avatars (profil, amis), CDN officiels de Microsoft.
  'store-images.s-microsoft.com',
  'images-eds-ssl.xboxlive.com',
  // Boutique sans clé : vignettes officielles renvoyées par CheapShark et GamerPower.
  'www.gamerpower.com',
  'www.cheapshark.com',
  'cdn.fanatical.com',
  'images.greenmangaming.com',
  'sttc.gamersgate.com',
  'hb.imgix.net',
  // Boutique Ubisoft (jaquettes de ses jeux, renvoyées par CheapShark et sa page de recherche).
  'store.ubisoft.com',
]);

export function isAllowedImageUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port !== '') return false;
  const host = u.hostname.toLowerCase();
  if (ALLOWED_EXACT_HOSTS.has(host)) return true;
  return ALLOWED_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

export interface CachedImage {
  /** 200 trouvée · 403 adresse refusée · 404 absente · 415 pas une image · 502 réseau. */
  status: number;
  body?: Uint8Array;
  contentType?: string;
}

export interface ImageCacheDeps {
  dir: string;
  fetch: (url: string, init?: { signal?: AbortSignal; redirect?: 'follow' | 'error' | 'manual' }) => Promise<Response>;
  /** Téléchargements simultanés au plus (défaut 8). */
  concurrency?: number;
  /** Délai maximal d'un téléchargement (défaut 20 s). */
  timeoutMs?: number;
  /** Attente avant le nouvel essai après un échec réseau ou 5xx (défaut 1 s). */
  retryDelayMs?: number;
  /** Taille maximale du dossier ; `prune()` supprime les fichiers les plus anciens au-delà. */
  maxBytes?: number;
  /** Nombre maximal d'URLs 404 mémorisées en mémoire (défaut 2 000, m-2). */
  maxMissingEntries?: number;
}

/** Requête `net.request` d'Electron, réduite à ce dont l'adaptateur a besoin (tests : faux objet). */
export interface NetRequestLike {
  on(event: 'redirect', listener: (statusCode: number, method: string, redirectUrl: string, headers: Record<string, string[]>) => void): unknown;
  on(event: 'response', listener: (res: NetResponseLike) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
  abort(): void;
  end(): void;
}
export interface NetResponseLike {
  statusCode: number;
  headers: Record<string, string | string[]>;
  on(event: 'data', listener: (chunk: Buffer) => void): unknown;
  on(event: 'end', listener: () => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
}

/**
 * #14 : `net.fetch` d'Electron ne sait pas rendre une redirection en mode `manual` (la requête est
 * annulée, l'image passait pour une erreur réseau) et son `Response.url` est toujours vide. Cet
 * adaptateur passe par `net.request` : en mode `manual`, il rend le 3xx avec son `Location` (le cache
 * le revérifie avant de le suivre) ; sinon une réponse normale.
 */
export function manualRedirectFetch(
  request: (opts: { url: string; redirect?: 'follow' | 'error' | 'manual' }) => NetRequestLike,
): ImageCacheDeps['fetch'] {
  return (url, init) =>
    new Promise<Response>((resolve, reject) => {
      const redirect = init?.redirect ?? 'follow';
      const req = request({ url, redirect });
      let settled = false;
      const done = (fn: () => void) => {
        if (settled) return;
        settled = true;
        init?.signal?.removeEventListener('abort', onAbort);
        fn();
      };
      const onAbort = () => {
        req.abort();
        done(() => reject(new Error('aborted')));
      };
      if (init?.signal?.aborted) return onAbort();
      init?.signal?.addEventListener('abort', onAbort);
      req.on('redirect', (statusCode, _method, redirectUrl) => {
        if (redirect !== 'manual') return;
        req.abort(); // on ne suit pas : le cache décide
        done(() => resolve(new Response(null, { status: statusCode, headers: { location: redirectUrl } })));
      });
      req.on('response', (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('error', (e) => done(() => reject(e)));
        res.on('end', () => {
          const headers = new Headers();
          for (const [k, v] of Object.entries(res.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
          const empty = [101, 204, 205, 304].includes(res.statusCode);
          done(() => resolve(new Response(empty ? null : new Uint8Array(Buffer.concat(chunks)), { status: res.statusCode, headers })));
        });
      });
      req.on('error', (e) => done(() => reject(e)));
      req.end();
    });
}

const DEFAULT_MAX_BYTES = 1024 ** 3; // 1 Go
const DEFAULT_MAX_MISSING = 2_000;
const MAX_REDIRECTS = 5;
let tmpCounter = 0;

export class ImageCache {
  private readonly missing = new Set<string>();
  private readonly inflight = new Map<string, Promise<CachedImage>>();
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly deps: ImageCacheDeps) {}

  private rememberMissing(url: string): void {
    const limit = Math.max(1, this.deps.maxMissingEntries ?? DEFAULT_MAX_MISSING);
    if (this.missing.has(url)) this.missing.delete(url);
    while (this.missing.size >= limit) {
      const oldest = this.missing.values().next().value;
      if (oldest === undefined) break;
      this.missing.delete(oldest);
    }
    this.missing.add(url);
  }

  /** File d'attente : une grande bibliothèque ne lance pas des centaines de téléchargements d'un coup. */
  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    const max = this.deps.concurrency ?? 8;
    if (this.active >= max) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  /**
   * Un essai : null = échec réseau / délai dépassé. Revérifie chaque redirection contre la liste blanche (m-1).
   * #14 : un fetch « façon navigateur » peut rendre une redirection opaque en mode `manual` (type
   * `opaqueredirect`, statut 0, aucun en-tête) ou un 3xx sans `Location` lisible. On refait alors la
   * demande en suivant les redirections et on n'accepte la réponse que si son adresse finale est lisible
   * et autorisée (jamais un hôte hors liste, local ou privé).
   */
  private async fetchOnce(url: string): Promise<Response | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.deps.timeoutMs ?? 20_000);
    const finish = async (res: Response) => {
      // Le corps est lu ici pour que le délai couvre aussi le téléchargement.
      const body = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
      return new Response(body, { status: res.status, headers: res.headers });
    };
    try {
      let current = url;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const res = await this.deps.fetch(current, { signal: controller.signal, redirect: 'manual' });
        const opaque = res.type === 'opaqueredirect' || res.status === 0;
        const loc = opaque ? null : res.status >= 300 && res.status < 400 ? res.headers.get('location') : undefined;
        if (opaque || loc === null) {
          if (hop === MAX_REDIRECTS) return new Response(null, { status: 502 });
          const followed = await this.deps.fetch(current, { signal: controller.signal, redirect: 'follow' });
          // Adresse finale inconnue (ex. net.fetch d'Electron, dont `url` est toujours vide) : invérifiable, refusée.
          if (!followed.url || !isAllowedImageUrl(followed.url)) return new Response(null, { status: 403 });
          return await finish(followed);
        }
        if (loc !== undefined) {
          if (hop === MAX_REDIRECTS) return new Response(null, { status: 502 });
          let next: string;
          try {
            next = new URL(loc, current).toString();
          } catch {
            return new Response(null, { status: 403 });
          }
          if (!isAllowedImageUrl(next)) return new Response(null, { status: 403 });
          current = next;
          continue;
        }
        // Si un adaptateur a suivi une redirection malgré `manual`, revérifier l'URL finale.
        if (res.url && !isAllowedImageUrl(res.url)) return new Response(null, { status: 403 });
        return await finish(res);
      }
      return new Response(null, { status: 502 });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private file(url: string): string {
    return path.join(this.deps.dir, createHash('sha256').update(url).digest('hex'));
  }

  get(url: string): Promise<CachedImage> {
    if (!isAllowedImageUrl(url)) return Promise.resolve({ status: 403 });
    if (this.missing.has(url)) return Promise.resolve({ status: 404 });
    let p = this.inflight.get(url);
    if (!p) {
      p = this.load(url).finally(() => this.inflight.delete(url));
      this.inflight.set(url, p);
    }
    return p;
  }

  private async load(url: string): Promise<CachedImage> {
    const file = this.file(url);
    try {
      const [body, contentType] = await Promise.all([readFile(file), readFile(`${file}.type`, 'utf8')]);
      return { status: 200, body, contentType };
    } catch {
      // pas encore en cache
    }
    // Un échec passager (réseau, délai, 5xx, 429) a droit à un second essai.
    const res = await this.slot(async () => {
      const first = await this.fetchOnce(url);
      if (first && first.status < 500 && first.status !== 429) return first;
      await new Promise((r) => setTimeout(r, this.deps.retryDelayMs ?? 1000));
      return (await this.fetchOnce(url)) ?? first;
    });
    if (!res) return { status: 502 };
    if (res.status === 403) return { status: 403 };
    if (res.status === 404 || res.status === 410) {
      this.rememberMissing(url);
      return { status: 404 };
    }
    if (!res.ok) return { status: 502 };
    const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!contentType.startsWith('image/')) return { status: 415 };
    const body = new Uint8Array(await res.arrayBuffer());
    await this.store(file, body, contentType).catch(() => undefined); // disque plein : on sert quand même
    return { status: 200, body, contentType };
  }

  /** Écriture dans un fichier temporaire puis renommage : jamais d'image à moitié écrite. */
  private async store(file: string, body: Uint8Array, contentType: string): Promise<void> {
    await mkdir(this.deps.dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${++tmpCounter}.tmp`;
    await writeFile(`${file}.type`, contentType);
    await writeFile(tmp, body);
    await rename(tmp, file);
  }

  /** Garde le dossier sous `maxBytes` en supprimant les images les plus anciennes (au démarrage). */
  async prune(): Promise<void> {
    const max = this.deps.maxBytes ?? DEFAULT_MAX_BYTES;
    let names: string[];
    try {
      names = await readdir(this.deps.dir);
    } catch {
      return;
    }
    const entries = [];
    for (const name of names) {
      if (name.endsWith('.type') || name.endsWith('.tmp')) continue;
      const s = await stat(path.join(this.deps.dir, name)).catch(() => null);
      if (s?.isFile()) entries.push({ name, size: s.size, time: s.mtimeMs });
    }
    let total = entries.reduce((sum, e) => sum + e.size, 0);
    for (const e of entries.sort((a, b) => a.time - b.time)) {
      if (total <= max) break;
      const file = path.join(this.deps.dir, e.name);
      await rm(file, { force: true });
      await rm(`${file}.type`, { force: true });
      total -= e.size;
    }
  }
}
