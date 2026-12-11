import { parseNicknames } from '@shared/steam-nicknames';
import { access, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Pont vers Steam via le port de débogage CEF local (`127.0.0.1:8080`).
 *
 * Quand le fichier vide `.cef-enable-remote-debugging` est présent dans le dossier Steam (ou que
 * Steam est lancé avec `-cef-enable-debugging`), `steamwebhelper.exe` expose les contextes JS locaux
 * sur `http://127.0.0.1:8080/json/list`. Le contexte `SharedJSContext` donne accès à
 * `window.SteamClient.Downloads`, qui fournit :
 *  - la télémétrie exacte en direct (`RegisterForDownloadOverview`, `RegisterForDownloadItems`) :
 *    octets téléchargés, octets installés (staging), débit réseau, pic, débit disque, ETA, état,
 *    erreurs, pair LAN, shaders / Workshop ;
 *  - l'expédition de commandes vers la file Steam (`QueueAppUpdate`, `ResumeAppUpdate`,
 *    `SetQueueIndex`, `MoveAppUpdateUp` / `Down`, `RemoveFromDownloadList`, `EnableAllDownloads`,
 *    `SuspendDownloadThrottling`, `SetLaunchOnUpdateComplete`).
 *
 * Contrat important : les méthodes `SteamClient.Downloads.*` retournent `void` (appels
 * fire-and-forget vers le client natif). Le booléen renvoyé par `dispatch*` signifie uniquement
 * que l'appel JS a été livré sans exception, JAMAIS que Steam a réellement démarré ou mis en file
 * la mise à jour. Toute confirmation doit relire l'état réel via `poll()`, `readDownloadItem()`
 * ou `readOverview()`.
 *
 * Sécurité : se connecte strictement sur `127.0.0.1` / `localhost`, n'injecte jamais de chaînes
 * libres dans le JS évalué (tous les `appId` sont validés en entiers strictement positifs).
 */

export const CEF_MARKER_NAME = '.cef-enable-remote-debugging';
export const DEFAULT_CEF_PORT = 8080;

export function cefMarkerPath(steamPath: string): string {
  return join(steamPath, CEF_MARKER_NAME);
}

export async function hasCefMarker(steamPath: string): Promise<boolean> {
  try {
    await access(cefMarkerPath(steamPath));
    return true;
  } catch {
    return false;
  }
}

export async function setCefMarker(steamPath: string, enabled: boolean): Promise<void> {
  const path = cefMarkerPath(steamPath);
  if (enabled) {
    await writeFile(path, '', 'utf8');
  } else {
    await rm(path, { force: true });
  }
}

export interface CefDownloadOverview {
  update_appid?: number;
  update_bytes_downloaded?: number;
  update_bytes_to_download?: number;
  update_bytes_staged?: number;
  update_bytes_to_stage?: number;
  update_bytes_processed?: number;
  update_bytes_to_process?: number;
  update_network_bytes_per_second?: number;
  update_peak_network_bytes_per_second?: number;
  update_disc_bytes_per_second?: number;
  update_seconds_remaining?: number;
  update_start_time?: number;
  update_state?: string;
  paused?: boolean;
  throttling_suspended?: boolean;
  lan_peer_hostname?: string;
  update_is_install?: boolean;
  update_is_shader?: boolean;
  update_is_workshop?: boolean;
}

export interface CefDownloadItem {
  appid: number;
  active?: boolean;
  completed?: boolean;
  completed_time?: number;
  deferred_time?: number;
  downloaded_bytes?: number;
  total_bytes?: number;
  paused?: boolean;
  queue_index?: number;
  launch_on_completion?: boolean;
  update_error?: string;
  update_result?: number;
}

export interface CefDownloadsSnapshot {
  overview: CefDownloadOverview | null;
  items: CefDownloadItem[];
  methods: string[];
}

export interface SteamCefBridgeLike {
  readonly isConnected: boolean;
  poll(): Promise<CefDownloadsSnapshot | null>;
  /** Lecture ciblée d'un jeu dans l'état Steam courant (null si absent ou CEF déconnecté). */
  readDownloadItem?(appId: string): Promise<CefDownloadItem | null>;
  /** Lecture ciblée de l'aperçu global des téléchargements Steam. */
  readOverview?(): Promise<CefDownloadOverview | null>;
  /** Expédie une demande de démarrage vers Steam. `true` = appel livré, JAMAIS preuve de démarrage. */
  dispatchStartUpdate(appId: string): Promise<boolean>;
  /** Expédie une mise en file vers Steam. `true` = appel livré, JAMAIS preuve de mise en file. */
  dispatchQueueUpdate(appId: string): Promise<boolean>;
  pauseApp(appId: string, onlyActive?: boolean): Promise<boolean>;
  /** `reenableAll` : défait aussi une pause globale qu'ArcadeX a faite pour ce seul jeu. */
  resumeApp(appId: string, reenableAll?: boolean): Promise<boolean>;
  /** Expédie une priorisation (`SetQueueIndex(id, 0)`). `true` = appel livré, JAMAIS preuve de démarrage. */
  prioritizeApp(appId: string): Promise<boolean>;
  moveUp(appId: string): Promise<boolean>;
  moveDown(appId: string): Promise<boolean>;
  removeFromQueue(appId: string): Promise<boolean>;
  setAllPaused(paused: boolean): Promise<boolean>;
  setThrottlingSuspended(suspended: boolean): Promise<boolean>;
  setLaunchOnComplete(appId: string): Promise<boolean>;
  /** Surnoms donnés aux amis dans Steam (SteamID64 → surnom) ; null si illisibles ou pont non connecté. Lecture seule, n'ouvre aucune connexion. */
  readNicknames?(): Promise<Map<string, string> | null>;
  dispose(): void;
}

export interface CefSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (ev: { data?: unknown }) => void): void;
  removeEventListener(type: string, listener: (ev: { data?: unknown }) => void): void;
}

interface CdpTarget {
  title?: string;
  type?: string;
  webSocketDebuggerUrl?: string;
}

export interface CefBridgeDeps {
  port?: number;
  fetchJson?: (url: string, timeoutMs: number) => Promise<unknown>;
  createWebSocket?: (url: string) => CefSocket;
  now?: () => number;
  retryBackoffMs?: number;
  callTimeoutMs?: number;
}

const WS_OPEN = 1;
const DEFAULT_RETRY_BACKOFF_MS = 5_000;
const DEFAULT_CALL_TIMEOUT_MS = 3_000;
const DEFAULT_DISCOVER_TIMEOUT_MS = 1_200;

function parseAppId(appId: string): number {
  if (!/^\d+$/.test(appId)) throw new Error('invalid-app-id');
  const n = Number(appId);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('invalid-app-id');
  return n;
}

function isLocalWsUrl(url: string): boolean {
  return /^ws:\/\/(127\.0\.0\.1|localhost):\d+\//i.test(url);
}

async function defaultFetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`http-${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function defaultCreateWebSocket(url: string): CefSocket {
  const WS = globalThis.WebSocket as unknown as new (u: string) => CefSocket;
  if (typeof WS !== 'function') throw new Error('websocket-unavailable');
  return new WS(url);
}

/** Installe le hook idempotent sur `window.SteamClient.Downloads` et lit son état courant. */
const POLL_EXPRESSION = `(async () => {
  const dl = window.SteamClient && window.SteamClient.Downloads;
  if (!dl) return { ready: false };
  let fresh = false;
  if (!window.__arcadexDl) {
    fresh = true;
    const st = { overview: null, items: [] };
    window.__arcadexDl = st;
    if (typeof dl.RegisterForDownloadOverview === 'function') {
      try {
        dl.RegisterForDownloadOverview((o) => {
          st.overview = o ? Object.assign({}, o) : null;
        });
      } catch {}
    }
    if (typeof dl.RegisterForDownloadItems === 'function') {
      try {
        dl.RegisterForDownloadItems((a, b) => {
          const list = Array.isArray(b) ? b : Array.isArray(a) ? a : null;
          if (list) st.items = list.map((it) => Object.assign({}, it));
        });
      } catch {}
    }
  }
  if (fresh) {
    await new Promise((r) => setTimeout(r, 60));
  }
  const st = window.__arcadexDl;
  const methods = Object.keys(dl).filter((k) => typeof dl[k] === 'function');
  return { ready: true, overview: st.overview, items: st.items, methods };
})()`;

/**
 * Surnoms des amis dans la liste d'amis du client Steam (spec 2026-12-06 §8.1). La forme exacte des
 * objets du client n'est pas documentée : plusieurs noms de champs connus sont essayés, et rien n'est
 * écrit. `null` si la liste d'amis est introuvable ; paires `[SteamID64, surnom]` sinon.
 *
 * Lecture strictement passive : `g_FriendsUIApp` et son magasin d'amis sont lus par leurs descripteurs
 * (jamais un accesseur `get` qui pourrait initialiser l'interface des amis et ouvrir une fenêtre) ;
 * aucune fonction du client n'est appelée hormis le parcours (`forEach`) des listes déjà en mémoire et
 * la conversion d'identifiant `ConvertTo64BitString`.
 */
const NICKNAMES_EXPRESSION = `(() => {
  const dataOf = (o, k) => {
    for (let p = o; p && (typeof p === 'object' || typeof p === 'function'); p = Object.getPrototypeOf(p)) {
      const d = Object.getOwnPropertyDescriptor(p, k);
      if (d) return 'value' in d ? d.value : undefined;
    }
    return undefined;
  };
  const app = dataOf(globalThis, 'g_FriendsUIApp');
  const store = app && (dataOf(app, 'm_FriendStore') || dataOf(app, 'FriendStore'));
  if (!store) return null;
  const out = [];
  const seen = new Set();
  const idOf = (p) => {
    const s = p && ((p.persona && p.persona.m_steamid) || p.m_steamid || p.steamid);
    const conv = s && dataOf(s, 'ConvertTo64BitString');
    if (typeof conv === 'function') return String(conv.call(s));
    if (typeof s === 'string') return s;
    const acc = p && (p.m_unAccountID ?? p.accountid ?? (p.persona && p.persona.m_unAccountID));
    if (typeof acc === 'number' && acc > 0) return (76561197960265728n + BigInt(acc)).toString();
    return null;
  };
  const nickOf = (p) => p && (p.m_strNickname ?? p.nickname ?? (p.persona && p.persona.m_strNickname));
  const visit = (p) => {
    try {
      const id = idOf(p);
      const n = nickOf(p);
      if (id && typeof n === 'string' && n && !seen.has(id)) { seen.add(id); out.push([id, n]); }
    } catch (e) {}
  };
  for (const key of ['m_mapPlayerCache', 'm_mapPlayers', 'm_mapFriends', 'm_rgFriends']) {
    const src = dataOf(store, key);
    const each = src && dataOf(src, 'forEach');
    if (typeof each === 'function') each.call(src, (v) => visit(v));
  }
  return out;
})()`;

export class SteamCefBridge implements SteamCefBridgeLike {
  private readonly port: number;
  private readonly fetchJson: (url: string, timeoutMs: number) => Promise<unknown>;
  private readonly createWebSocket: (url: string) => CefSocket;
  private readonly now: () => number;
  private readonly retryBackoffMs: number;
  private readonly callTimeoutMs: number;

  private ws: CefSocket | null = null;
  private connecting: Promise<boolean> | null = null;
  private lastFailAt = Number.NEGATIVE_INFINITY;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private disposed = false;

  constructor(deps: CefBridgeDeps = {}) {
    this.port = deps.port ?? DEFAULT_CEF_PORT;
    this.fetchJson = deps.fetchJson ?? defaultFetchJson;
    this.createWebSocket = deps.createWebSocket ?? defaultCreateWebSocket;
    this.now = deps.now ?? (() => Date.now());
    this.retryBackoffMs = deps.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;
    this.callTimeoutMs = deps.callTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS;
  }

  get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WS_OPEN;
  }

  /** Force une tentative de connexion immédiate au prochain `poll()` (après un redémarrage Steam). */
  resetBackoff(): void {
    this.lastFailAt = Number.NEGATIVE_INFINITY;
  }

  private cleanupSocket(): void {
    const ws = this.ws;
    this.ws = null;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('cef-disconnected'));
    }
    this.pending.clear();
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  }

  private async ensureConnected(force = false): Promise<boolean> {
    if (this.disposed) return false;
    if (this.isConnected) return true;
    if (this.connecting) return this.connecting;
    if (!force && this.now() - this.lastFailAt < this.retryBackoffMs) return false;

    this.connecting = this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async connect(): Promise<boolean> {
    try {
      const list = await this.fetchJson(`http://127.0.0.1:${this.port}/json/list`, DEFAULT_DISCOVER_TIMEOUT_MS);
      if (!Array.isArray(list)) {
        this.lastFailAt = this.now();
        return false;
      }
      const target = (list as CdpTarget[]).find(
        (t) =>
          typeof t?.webSocketDebuggerUrl === 'string' &&
          isLocalWsUrl(t.webSocketDebuggerUrl) &&
          typeof t.title === 'string' &&
          /shared\s*js\s*context/i.test(t.title),
      );
      if (!target?.webSocketDebuggerUrl) {
        this.lastFailAt = this.now();
        return false;
      }
      const ws = this.createWebSocket(target.webSocketDebuggerUrl);
      const opened = await new Promise<boolean>((resolve) => {
        let settled = false;
        const done = (ok: boolean): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          ws.removeEventListener('open', onOpen);
          ws.removeEventListener('error', onErr);
          ws.removeEventListener('close', onErr);
          resolve(ok);
        };
        const onOpen = (): void => done(true);
        const onErr = (): void => done(false);
        const timer = setTimeout(() => done(false), this.callTimeoutMs);
        if (ws.readyState === WS_OPEN) {
          done(true);
          return;
        }
        ws.addEventListener('open', onOpen);
        ws.addEventListener('error', onErr);
        ws.addEventListener('close', onErr);
      });
      if (!opened || this.disposed) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        this.lastFailAt = this.now();
        return false;
      }
      this.ws = ws;
      ws.addEventListener('message', (ev) => this.handleMessage(ev.data));
      ws.addEventListener('close', () => {
        if (this.ws === ws) this.cleanupSocket();
      });
      ws.addEventListener('error', () => {
        if (this.ws === ws) this.cleanupSocket();
      });
      return true;
    } catch {
      this.lastFailAt = this.now();
      return false;
    }
  }

  private handleMessage(raw: unknown): void {
    let text: string;
    if (typeof raw === 'string') text = raw;
    else if (Buffer.isBuffer(raw)) text = raw.toString('utf8');
    else if (raw instanceof ArrayBuffer) text = Buffer.from(raw).toString('utf8');
    else return;
    let msg: { id?: number; result?: { result?: { value?: unknown }; exceptionDetails?: unknown }; error?: { message?: string } };
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof msg.id !== 'number') return;
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    this.pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.error) {
      entry.reject(new Error(msg.error.message ?? 'cdp-error'));
      return;
    }
    if (msg.result?.exceptionDetails) {
      entry.reject(new Error('cdp-exception'));
      return;
    }
    entry.resolve(msg.result?.result?.value);
  }

  private async evaluate<T>(expression: string, awaitPromise = false, forceConnect = false, allowConnect = true): Promise<T> {
    const ok = allowConnect ? await this.ensureConnected(forceConnect) : this.isConnected;
    if (!ok || !this.ws || this.ws.readyState !== WS_OPEN) throw new Error('cef-not-connected');
    const id = this.nextId++;
    const ws = this.ws;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('cef-timeout'));
      }, this.callTimeoutMs);
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject, timer });
      try {
        ws.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: {
              expression,
              returnByValue: true,
              awaitPromise,
            },
          }),
        );
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        this.cleanupSocket();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async poll(): Promise<CefDownloadsSnapshot | null> {
    try {
      const res = await this.evaluate<{ ready?: boolean; overview?: CefDownloadOverview | null; items?: CefDownloadItem[]; methods?: string[] }>(
        POLL_EXPRESSION,
        true,
      );
      if (!res?.ready) return null;
      return {
        overview: res.overview ?? null,
        items: Array.isArray(res.items) ? res.items : [],
        methods: Array.isArray(res.methods) ? res.methods : [],
      };
    } catch {
      return null;
    }
  }

  /** Relit l'état courant d'un jeu précis depuis Steam (`null` si absent ou CEF déconnecté). */
  async readDownloadItem(appId: string): Promise<CefDownloadItem | null> {
    const id = parseAppId(appId);
    const snap = await this.poll();
    if (!snap) return null;
    return snap.items.find((it) => it && Number(it.appid) === id) ?? null;
  }

  /** Relit l'aperçu global des téléchargements Steam (`null` si CEF déconnecté). */
  async readOverview(): Promise<CefDownloadOverview | null> {
    const snap = await this.poll();
    return snap?.overview ?? null;
  }

  /**
   * Surnoms des amis. N'ouvre JAMAIS de connexion vers Steam : la lecture n'a lieu que si le pont est
   * déjà connecté (suivi des téléchargements) ; sinon `null`, sans aucun contact avec Steam.
   */
  async readNicknames(): Promise<Map<string, string> | null> {
    if (this.disposed || !this.isConnected) return null;
    try {
      return parseNicknames(await this.evaluate<unknown>(NICKNAMES_EXPRESSION, false, false, false));
    } catch {
      return null;
    }
  }

  private async runAction(expression: string): Promise<boolean> {
    try {
      const ok = await this.evaluate<boolean>(expression, true, true);
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  /**
   * Expédie une demande de démarrage vers Steam (`QueueAppUpdate` + `ResumeAppUpdate`), pour ce seul jeu :
   * jamais de réactivation globale, qui relancerait aussi tout ce que l'utilisateur a mis en pause.
   * Retourne `true` uniquement si l'appel JS a été livré sans exception — JAMAIS comme preuve que Steam a démarré.
   */
  async dispatchStartUpdate(appId: string): Promise<boolean> {
    const id = parseAppId(appId);
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl) return false;
      let acted = false;
      if (typeof dl.QueueAppUpdate === 'function') { await dl.QueueAppUpdate(${id}); acted = true; }
      if (typeof dl.ResumeAppUpdate === 'function') { try { await dl.ResumeAppUpdate(${id}); acted = true; } catch {} }
      return acted;
    })()`);
  }

  /**
   * Expédie une mise en file vers Steam (`QueueAppUpdate`, repli `ResumeAppUpdate`).
   * Retourne `true` uniquement si l'appel JS a été livré sans exception — JAMAIS comme preuve de mise en file.
   */
  async dispatchQueueUpdate(appId: string): Promise<boolean> {
    const id = parseAppId(appId);
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl) return false;
      let acted = false;
      if (typeof dl.QueueAppUpdate === 'function') { await dl.QueueAppUpdate(${id}); acted = true; }
      else if (typeof dl.ResumeAppUpdate === 'function') { await dl.ResumeAppUpdate(${id}); acted = true; }
      return acted;
    })()`);
  }

  /**
   * Met en pause un jeu.
   * `onlyActive`: s'il est le seul jeu actif en cours, `EnableAllDownloads(false)` le met en pause
   * sur place ; sinon `RemoveFromDownloadList` le retire de la file active pour laisser les autres
   * continuer (note : `PauseAppUpdate` est connu pour être défaillant côté client Steam).
   */
  async pauseApp(appId: string, onlyActive = false): Promise<boolean> {
    const id = parseAppId(appId);
    const flag = onlyActive ? 'true' : 'false';
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl) return false;
      if (${flag} && typeof dl.EnableAllDownloads === 'function') {
        await dl.EnableAllDownloads(false);
        return true;
      }
      if (typeof dl.RemoveFromDownloadList === 'function') {
        await dl.RemoveFromDownloadList(${id});
        return true;
      }
      if (typeof dl.EnableAllDownloads === 'function') {
        await dl.EnableAllDownloads(false);
        return true;
      }
      return false;
    })()`);
  }

  /**
   * Reprend ce seul jeu. `reenableAll` (seulement quand ArcadeX a mis Steam en pause globale pour ce
   * jeu-là) réactive aussi les téléchargements ; sinon les autres pauses de l'utilisateur sont gardées.
   */
  async resumeApp(appId: string, reenableAll = false): Promise<boolean> {
    const id = parseAppId(appId);
    const reenable = reenableAll
      ? "if (typeof dl.EnableAllDownloads === 'function') { try { await dl.EnableAllDownloads(true); } catch {} }"
      : '';
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl) return false;
      ${reenable}
      let acted = false;
      if (typeof dl.QueueAppUpdate === 'function') { try { await dl.QueueAppUpdate(${id}); acted = true; } catch {} }
      if (typeof dl.ResumeAppUpdate === 'function') { try { await dl.ResumeAppUpdate(${id}); acted = true; } catch {} }
      return acted;
    })()`);
  }

  /** Passe ce jeu en tête de file (index 0) et le démarre immédiatement. */
  async prioritizeApp(appId: string): Promise<boolean> {
    const id = parseAppId(appId);
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl) return false;
      let acted = false;
      if (typeof dl.QueueAppUpdate === 'function') { try { await dl.QueueAppUpdate(${id}); acted = true; } catch {} }
      if (typeof dl.SetQueueIndex === 'function') { await dl.SetQueueIndex(${id}, 0); acted = true; }
      if (typeof dl.ResumeAppUpdate === 'function') { try { await dl.ResumeAppUpdate(${id}); acted = true; } catch {} }
      return acted;
    })()`);
  }

  async moveUp(appId: string): Promise<boolean> {
    const id = parseAppId(appId);
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl) return false;
      if (typeof dl.MoveAppUpdateUp === 'function') { await dl.MoveAppUpdateUp(${id}); return true; }
      if (typeof dl.SetQueueIndex === 'function' && window.__arcadexDl) {
        const it = (window.__arcadexDl.items || []).find((x) => Number(x.appid) === ${id});
        const idx = typeof it?.queue_index === 'number' ? it.queue_index : 1;
        await dl.SetQueueIndex(${id}, Math.max(0, idx - 1));
        return true;
      }
      return false;
    })()`);
  }

  async moveDown(appId: string): Promise<boolean> {
    const id = parseAppId(appId);
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl) return false;
      if (typeof dl.MoveAppUpdateDown === 'function') { await dl.MoveAppUpdateDown(${id}); return true; }
      if (typeof dl.SetQueueIndex === 'function' && window.__arcadexDl) {
        const it = (window.__arcadexDl.items || []).find((x) => Number(x.appid) === ${id});
        const idx = typeof it?.queue_index === 'number' ? it.queue_index : 0;
        await dl.SetQueueIndex(${id}, idx + 1);
        return true;
      }
      return false;
    })()`);
  }

  async removeFromQueue(appId: string): Promise<boolean> {
    const id = parseAppId(appId);
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl || typeof dl.RemoveFromDownloadList !== 'function') return false;
      await dl.RemoveFromDownloadList(${id});
      return true;
    })()`);
  }

  async setAllPaused(paused: boolean): Promise<boolean> {
    const enable = paused ? 'false' : 'true';
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl || typeof dl.EnableAllDownloads !== 'function') return false;
      await dl.EnableAllDownloads(${enable});
      return true;
    })()`);
  }

  async setThrottlingSuspended(suspended: boolean): Promise<boolean> {
    const flag = suspended ? 'true' : 'false';
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl || typeof dl.SuspendDownloadThrottling !== 'function') return false;
      await dl.SuspendDownloadThrottling(${flag});
      return true;
    })()`);
  }

  async setLaunchOnComplete(appId: string): Promise<boolean> {
    const id = parseAppId(appId);
    return this.runAction(`(async () => {
      const dl = window.SteamClient && window.SteamClient.Downloads;
      if (!dl || typeof dl.SetLaunchOnUpdateComplete !== 'function') return false;
      await dl.SetLaunchOnUpdateComplete(${id});
      return true;
    })()`);
  }

  dispose(): void {
    this.disposed = true;
    this.cleanupSocket();
  }
}
