import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cefMarkerPath,
  hasCefMarker,
  setCefMarker,
  SteamCefBridge,
  type CefSocket,
} from '../../../src/main/steam/cef-bridge';

const tmps: string[] = [];
afterEach(async () => {
  while (tmps.length) await rm(tmps.pop()!, { recursive: true, force: true });
});

class FakeSocket implements CefSocket {
  readyState = 0;
  readonly sent: string[] = [];
  closed = false;
  private readonly listeners = new Map<string, Set<(ev: { data?: unknown }) => void>>();

  constructor(private readonly onEval?: (expression: string) => unknown) {}

  addEventListener(type: string, listener: (ev: { data?: unknown }) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (ev: { data?: unknown }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, ev: { data?: unknown } = {}): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(ev);
  }

  open(): void {
    this.readyState = 1;
    this.emit('open');
  }

  send(data: string): void {
    this.sent.push(data);
    const parsed = JSON.parse(data) as { id: number; params?: { expression?: string } };
    if (this.onEval && parsed.params?.expression) {
      const val = this.onEval(parsed.params.expression);
      queueMicrotask(() => {
        this.emit('message', {
          data: JSON.stringify({ id: parsed.id, result: { result: { value: val } } }),
        });
      });
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    this.emit('close');
  }
}

describe('marqueur CEF (.cef-enable-remote-debugging)', () => {
  it('crée, détecte et supprime le marqueur dans le dossier Steam', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-cef-'));
    tmps.push(dir);
    expect(cefMarkerPath(dir)).toBe(path.join(dir, '.cef-enable-remote-debugging'));
    expect(await hasCefMarker(dir)).toBe(false);
    await setCefMarker(dir, true);
    expect(await hasCefMarker(dir)).toBe(true);
    await setCefMarker(dir, false);
    expect(await hasCefMarker(dir)).toBe(false);
  });
});

describe('SteamCefBridge', () => {
  it('découvre SharedJSContext, lit overview + items et exécute toutes les commandes', async () => {
    const expressions: string[] = [];
    let sock!: FakeSocket;
    const bridge = new SteamCefBridge({
      fetchJson: async (url) => {
        expect(url).toBe('http://127.0.0.1:8080/json/list');
        return [
          { title: 'Steam', webSocketDebuggerUrl: 'ws://127.0.0.1:8080/devtools/page/1' },
          { title: 'SP Shared JS Context', webSocketDebuggerUrl: 'ws://127.0.0.1:8080/devtools/page/shared' },
        ];
      },
      createWebSocket: (url) => {
        expect(url).toBe('ws://127.0.0.1:8080/devtools/page/shared');
        sock = new FakeSocket((expr) => {
          expressions.push(expr);
          if (expr.includes('__arcadexDl') && expr.includes('RegisterForDownloadOverview')) {
            return {
              ready: true,
              overview: {
                update_appid: 960090,
                update_bytes_downloaded: 500_000_000,
                update_bytes_to_download: 1_300_000_000,
                update_network_bytes_per_second: 52_000_000,
                update_peak_network_bytes_per_second: 65_000_000,
                update_disc_bytes_per_second: 80_000_000,
                update_seconds_remaining: 15,
                update_state: 'Downloading',
                paused: false,
                throttling_suspended: false,
              },
              items: [
                { appid: 960090, active: true, downloaded_bytes: 500_000_000, total_bytes: 1_300_000_000, queue_index: 0 },
                { appid: 2767030, active: false, downloaded_bytes: 0, total_bytes: 2_800_000_000, queue_index: 1 },
              ],
              methods: ['QueueAppUpdate', 'SetQueueIndex', 'EnableAllDownloads'],
            };
          }
          return true;
        });
        queueMicrotask(() => sock.open());
        return sock;
      },
    });

    const snap = await bridge.poll();
    expect(bridge.isConnected).toBe(true);
    expect(snap?.overview?.update_appid).toBe(960090);
    expect(snap?.items).toHaveLength(2);
    expect(snap?.methods).toContain('SetQueueIndex');

    expect(await bridge.readOverview()).toMatchObject({ update_appid: 960090, paused: false });
    expect(await bridge.readDownloadItem('960090')).toMatchObject({ appid: 960090, active: true });
    expect(await bridge.readDownloadItem('999999')).toBeNull();

    expect(await bridge.dispatchStartUpdate('960090')).toBe(true);
    expect(await bridge.dispatchQueueUpdate('2767030')).toBe(true);
    expect(await bridge.pauseApp('960090', true)).toBe(true);
    expect(await bridge.pauseApp('960090', false)).toBe(true);
    expect(await bridge.resumeApp('960090')).toBe(true);
    expect(await bridge.prioritizeApp('2767030')).toBe(true);
    expect(await bridge.moveUp('2767030')).toBe(true);
    expect(await bridge.moveDown('2767030')).toBe(true);
    expect(await bridge.removeFromQueue('2767030')).toBe(true);
    expect(await bridge.setAllPaused(true)).toBe(true);
    expect(await bridge.setAllPaused(false)).toBe(true);
    expect(await bridge.setThrottlingSuspended(true)).toBe(true);
    expect(await bridge.setLaunchOnComplete('960090')).toBe(true);

    expect(expressions.some((e) => e.includes('QueueAppUpdate(960090)'))).toBe(true);
    expect(expressions.some((e) => e.includes('SetQueueIndex(2767030, 0)'))).toBe(true);
    expect(expressions.some((e) => e.includes('MoveAppUpdateUp(2767030)'))).toBe(true);
    expect(expressions.some((e) => e.includes('MoveAppUpdateDown(2767030)'))).toBe(true);
    expect(expressions.some((e) => e.includes('RemoveFromDownloadList(2767030)'))).toBe(true);
    expect(expressions.some((e) => e.includes('EnableAllDownloads(false)'))).toBe(true);
    expect(expressions.some((e) => e.includes('SuspendDownloadThrottling(true)'))).toBe(true);
    expect(expressions.some((e) => e.includes('SetLaunchOnUpdateComplete(960090)'))).toBe(true);

    bridge.dispose();
    expect(bridge.isConnected).toBe(false);
    expect(sock.closed).toBe(true);
  });

  it('refuse toute URL WebSocket non locale et tout appId invalide (sécurité)', async () => {
    const createWs = vi.fn();
    const bridge = new SteamCefBridge({
      fetchJson: async () => [
        { title: 'SharedJSContext', webSocketDebuggerUrl: 'ws://evil.example:8080/devtools/page/1' },
      ],
      createWebSocket: createWs,
    });
    expect(await bridge.poll()).toBeNull();
    expect(createWs).not.toHaveBeenCalled();

    await expect(bridge.dispatchStartUpdate('123; alert(1)')).rejects.toThrow('invalid-app-id');
    await expect(bridge.readDownloadItem('123; alert(1)')).rejects.toThrow('invalid-app-id');
    await expect(bridge.prioritizeApp('')).rejects.toThrow('invalid-app-id');
    await expect(bridge.pauseApp('0')).rejects.toThrow('invalid-app-id');
  });

  it('applique un délai entre les échecs de connexion et se reconnecte après resetBackoff ou fermeture', async () => {
    let clock = 0;
    let available = false;
    const fetchJson = vi.fn(async () => {
      if (!available) throw new Error('ECONNREFUSED');
      return [{ title: 'SharedJSContext', webSocketDebuggerUrl: 'ws://127.0.0.1:8080/devtools/page/1' }];
    });
    let activeSock: FakeSocket | null = null;
    const bridge = new SteamCefBridge({
      fetchJson,
      now: () => clock,
      retryBackoffMs: 5_000,
      createWebSocket: () => {
        const s = new FakeSocket(() => ({ ready: true, overview: null, items: [], methods: [] }));
        activeSock = s;
        queueMicrotask(() => s.open());
        return s;
      },
    });

    expect(await bridge.poll()).toBeNull();
    expect(fetchJson).toHaveBeenCalledTimes(1);

    // Encore dans le backoff : pas d'appel réseau supplémentaire.
    clock += 2_000;
    expect(await bridge.poll()).toBeNull();
    expect(fetchJson).toHaveBeenCalledTimes(1);

    // resetBackoff force un nouvel essai immédiat.
    available = true;
    bridge.resetBackoff();
    expect(await bridge.poll()).toEqual({ overview: null, items: [], methods: [] });
    expect(bridge.isConnected).toBe(true);

    // Si Steam redémarre et ferme le socket, isConnected retombe proprement à false.
    activeSock!.close();
    expect(bridge.isConnected).toBe(false);
  });
});

describe('SteamCefBridge — surnoms des amis', () => {
  const POLL_READY = { ready: true, overview: null, items: [], methods: [] };
  /** Pont déjà connecté par le suivi des téléchargements (`poll`), comme dans l'appli. */
  const bridgeWith = async (onEval: (expr: string) => unknown) => {
    let sock!: FakeSocket;
    const bridge = new SteamCefBridge({
      fetchJson: async () => [{ title: 'SharedJSContext', webSocketDebuggerUrl: 'ws://127.0.0.1:8080/devtools/page/shared' }],
      createWebSocket: () => {
        sock = new FakeSocket((expr) => (expr.includes('__arcadexDl') ? POLL_READY : onEval(expr)));
        queueMicrotask(() => sock.open());
        return sock;
      },
    });
    await bridge.poll();
    return bridge;
  };

  it('ne réactive jamais TOUS les téléchargements Steam pour lancer, reprendre ou prioriser un seul jeu (#7)', async () => {
    const expressions: string[] = [];
    const bridge = await bridgeWith((expr) => {
      expressions.push(expr);
      return true;
    });
    expect(await bridge.dispatchStartUpdate('960090')).toBe(true);
    expect(await bridge.resumeApp('960090')).toBe(true);
    expect(await bridge.prioritizeApp('2767030')).toBe(true);
    expect(expressions.length).toBe(3);
    expect(expressions.some((e) => e.includes('EnableAllDownloads(true)'))).toBe(false);
    expect(expressions.some((e) => e.includes('ResumeAppUpdate(960090)'))).toBe(true);

    // Seuls « Reprendre tout » et la reprise d'une pause globale faite par ArcadeX pour ce jeu les réactivent.
    expressions.length = 0;
    expect(await bridge.resumeApp('960090', true)).toBe(true);
    expect(await bridge.setAllPaused(false)).toBe(true);
    expect(expressions.filter((e) => e.includes('EnableAllDownloads(true)'))).toHaveLength(2);
    bridge.dispose();
  });

  it("n'ouvre jamais de connexion vers Steam pour lire les surnoms (rien si le pont n'est pas déjà connecté)", async () => {
    const fetchJson = vi.fn(async () => [{ title: 'SharedJSContext', webSocketDebuggerUrl: 'ws://127.0.0.1:8080/devtools/page/shared' }]);
    const createWebSocket = vi.fn(() => new FakeSocket(() => []));
    const bridge = new SteamCefBridge({ fetchJson, createWebSocket });
    expect(await bridge.readNicknames()).toBeNull();
    expect(await bridge.readNicknames()).toBeNull();
    expect(fetchJson).not.toHaveBeenCalled();
    expect(createWebSocket).not.toHaveBeenCalled();
    bridge.dispose();
  });

  it("n'appelle aucun accesseur de l'appli des amis (aucune initialisation de fenêtre possible)", async () => {
    let expression = '';
    const bridge = await bridgeWith((expr) => {
      expression = expr;
      return [];
    });
    await bridge.readNicknames();
    bridge.dispose();
    const touched: string[] = [];
    const players = new Map<number, unknown>([[1, { m_unAccountID: 1, m_strNickname: 'Kiki' }]]);
    // Un client Steam où l'appli des amis et son magasin seraient créés à la demande par des accesseurs.
    const app = {
      get FriendStore() {
        touched.push('FriendStore');
        return { m_mapPlayerCache: players };
      },
      m_FriendStore: { m_mapPlayerCache: players },
    };
    const g = {} as Record<string, unknown>;
    Object.defineProperty(g, 'g_FriendsUIApp', {
      get() {
        touched.push('g_FriendsUIApp');
        return app;
      },
    });
    const { runInNewContext } = await import('node:vm');
    expect(runInNewContext(expression, { globalThis: g })).toBeNull();
    expect(touched).toEqual([]);
    expect(runInNewContext(expression, { globalThis: { g_FriendsUIApp: app } })).toEqual([[String(76561197960265728n + 1n), 'Kiki']]);
    expect(touched).toEqual([]);
  });

  it('lit les surnoms et ignore ce qui est invalide', async () => {
    const bridge = await bridgeWith(() => [['76561198000000001', 'Kiki'], ['42', 'X']]);
    expect(await bridge.readNicknames()).toEqual(new Map([['76561198000000001', 'Kiki']]));
    bridge.dispose();
  });

  it('rend null si Steam ne répond pas comme prévu', async () => {
    const bridge = await bridgeWith(() => ({ unexpected: true }));
    expect(await bridge.readNicknames()).toBeNull();
    bridge.dispose();
  });

  it('trouve les surnoms dans la liste d’amis du client, sans rien modifier', async () => {
    let expression = '';
    const bridge = await bridgeWith((expr) => {
      expression = expr;
      return [];
    });
    await bridge.readNicknames();
    bridge.dispose();
    const sid = (s: string) => ({ ConvertTo64BitString: () => s });
    const players = new Map<number, unknown>([
      [1, { persona: { m_steamid: sid('76561198000000001') }, m_strNickname: 'Kiki' }],
      [2, { persona: { m_steamid: sid('76561198000000002') }, m_strNickname: '' }],
      [3, { m_unAccountID: 39_734_275, nickname: 'Momo' }],
    ]);
    const g_FriendsUIApp = { FriendStore: { m_mapPlayerCache: players } };
    const { runInNewContext } = await import('node:vm');
    const out = runInNewContext(expression, { g_FriendsUIApp, globalThis: { g_FriendsUIApp } });
    expect(out).toEqual([['76561198000000001', 'Kiki'], [String(76561197960265728n + 39_734_275n), 'Momo']]);
    expect(runInNewContext(expression, { globalThis: {} })).toBeNull();
    expect(expression).not.toMatch(/\bSet[A-Z]\w*\(|\.m_strNickname\s*=/);
  });
});
