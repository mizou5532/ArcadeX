import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { RiotFriend } from '@shared/types';
import type { RiotLocal } from '../../src/main/riot/local';
import { RiotService, type RiotServiceDeps } from '../../src/main/riot/service';

const ME = 'aaaaaaaa-0000-0000-0000-000000000099';
const T0 = Date.parse('2026-12-07T12:00:00.000Z');
const fx = (n: string): Record<string, unknown> => JSON.parse(readFileSync(join(__dirname, '../fixtures/riot', n), 'utf8'));
const uuid = (i: number) => `11111111-2222-3333-4444-${String(i).padStart(12, '0')}`;
const friends: RiotFriend[] = [
  { puuid: 'p1', riotId: 'Karim#EUW', status: 'ingame', product: 'valorant', valorant: { state: 'ingame', tier: 17 } },
  { puuid: 'p2', riotId: 'Lina#0001', status: 'online' },
];

function setup(over: Partial<RiotServiceDeps> = {}) {
  let clock = T0;
  let lockText: string | null = 'Riot Client:1:51234:pw:https';
  let down = false;
  let historyIds = Array.from({ length: 20 }, (_, i) => uuid(i + 1));
  const files = new Map<string, unknown>();
  const local: RiotLocal = {
    session: vi.fn(async () => {
      if (down) throw new Error('ECONNREFUSED');
      return { puuid: ME, riotId: 'Moi#EUW' };
    }),
    friends: vi.fn(async () => {
      if (down) throw new Error('ECONNREFUSED');
      return friends;
    }),
    token: vi.fn(async () => ({ accessToken: 'a', entitlement: 'e', puuid: ME })),
    region: vi.fn(async () => 'EUW'),
    valorantVersion: vi.fn(async () => null),
  };
  const details = vi.fn(async (id: string) => {
    const d = fx('match-details.json');
    const i = historyIds.indexOf(id);
    return { ...d, matchInfo: { ...(d.matchInfo as object), matchId: id, gameStartMillis: T0 - (i + 1) * 3600_000 } };
  });
  const api = { history: vi.fn(async () => historyIds.map((id, i) => ({ id, startedAt: new Date(T0 - (i + 1) * 3600_000).toISOString() }))), details, mmr: vi.fn(async () => fx('mmr.json')) };
  const valorantApi = vi.fn((_shard: string, _auth: unknown) => api);
  const deps: RiotServiceDeps = {
    enabled: () => true,
    isDemo: () => false,
    now: () => new Date(clock),
    readLockfile: vi.fn(async () => lockText),
    local: () => local,
    valorantApi,
    readShooterLog: async () => 'CI server version: release-09.10-shipping-15-2958034',
    readCache: async (n) => files.get(n) ?? null,
    writeCache: async (n, v) => {
      files.set(n, JSON.parse(JSON.stringify(v)));
    },
    onChange: vi.fn(),
    detailDelayMs: 0,
    ...over,
  };
  const service = new RiotService(deps);
  return {
    service, deps, local, api, valorantApi, files,
    advance: (ms: number) => (clock += ms),
    setLock: (t: string | null) => (lockText = t),
    setDown: (d: boolean) => (down = d),
    setHistory: (ids: string[]) => (historyIds = ids),
  };
}

describe('RiotService : Riot Client', () => {
  it('lecture coupée : aucune lecture', async () => {
    const { service, deps } = setup({ enabled: () => false });
    await service.tick();
    expect(service.status().state).toBe('off');
    expect(service.friends().state).toBe('off');
    expect(deps.readLockfile).not.toHaveBeenCalled();
  });

  it('client fermé, ouvert, puis arrêté : la liste reste, hors ligne', async () => {
    const t = setup();
    t.setLock(null);
    await t.service.tick();
    expect(t.service.status().state).toBe('closed');
    t.setLock('Riot Client:1:51234:pw:https');
    t.advance(120_000);
    await t.service.tick();
    expect(t.service.status()).toMatchObject({ state: 'ok', riotId: 'Moi#EUW' });
    expect(t.service.friends().friends.map((f) => f.riotId)).toEqual(['Karim#EUW', 'Lina#0001']);
    t.setDown(true);
    t.advance(120_000);
    await t.service.tick();
    t.advance(120_000);
    await t.service.tick();
    expect(t.service.status().state).toBe('closed');
    const snap = t.service.friends();
    expect(snap.state).toBe('closed');
    expect(snap.friends.map((f) => f.status)).toEqual(['offline', 'offline']);
    expect(snap.friends[0].valorant).toBeUndefined();
    expect(t.deps.onChange).toHaveBeenCalledTimes(2); // (fermé au départ) → ouvert → fermé : un appel par changement
  });

  it('amis relus toutes les 2 min', async () => {
    const t = setup();
    await t.service.tick();
    t.advance(60_000);
    await t.service.tick();
    t.advance(60_000);
    await t.service.tick();
    expect(t.local.friends).toHaveBeenCalledTimes(2);
  });
});

describe('RiotService : Valorant', () => {
  it('au démarrage, puis pas plus d’une fois toutes les 10 min', async () => {
    const t = setup();
    t.service.requestValorant();
    await t.service.tick();
    expect(t.api.history).toHaveBeenCalledTimes(1);
    expect(t.valorantApi.mock.calls[0][0]).toBe('eu');
    expect(t.valorantApi.mock.calls[0][1]).toMatchObject({ version: 'release-09.10-shipping-15-2958034' });
    const v = t.service.valorant()!;
    expect(v).toMatchObject({ riotId: 'Moi#EUW', tier: 17, rr: 54, bestTier: 19 });
    expect(v.matches.length).toBe(20);
    expect(t.service.valorantMinutes()).toBe(20 * 38);
    expect(t.files.has(`valorant-${ME}.json`)).toBe(true);

    t.advance(5 * 60_000);
    t.service.requestValorant();
    await t.service.tick();
    expect(t.api.history).toHaveBeenCalledTimes(1);
    t.advance(5 * 60_000);
    await t.service.tick();
    expect(t.api.history).toHaveBeenCalledTimes(2);
    expect(t.api.details).toHaveBeenCalledTimes(20); // rien de nouveau
  });

  it('détails seulement pour les nouvelles parties', async () => {
    const t = setup();
    t.service.requestValorant();
    await t.service.tick();
    t.setHistory([uuid(100), uuid(101), ...Array.from({ length: 18 }, (_, i) => uuid(i + 1))]);
    t.advance(11 * 60_000);
    t.service.requestValorant();
    await t.service.tick();
    expect(t.api.details).toHaveBeenCalledTimes(22);
    expect(t.service.valorant()!.matches.length).toBe(22);
  });

  it('relit le cache du compte', async () => {
    const t = setup();
    t.service.requestValorant();
    await t.service.tick();
    const again = new RiotService({ ...t.deps });
    await again.tick();
    expect(again.valorant()?.matches.length).toBe(20);
  });

  it('cache borné à 2000 parties', async () => {
    const t = setup();
    const many = Array.from({ length: 2000 }, (_, i) => ({ id: uuid(5000 + i), startedAt: new Date(T0 - 1e10 - i * 1000).toISOString(), minutes: 1, queue: 'unrated', map: 'Bind', agent: 'Sage', result: 'win', score: [13, 1], kills: 1, deaths: 1, assists: 0 }));
    t.files.set(`valorant-${ME}.json`, { riotId: 'Moi#EUW', tier: null, rr: null, bestTier: null, matches: many, updatedAt: null });
    t.service.requestValorant();
    await t.service.tick();
    const v = t.service.valorant()!;
    expect(v.matches.length).toBe(2000);
    expect(v.matches[0].id).toBe(uuid(1));
  });

  it('erreur Valorant : le reste continue', async () => {
    const t = setup();
    t.api.history.mockRejectedValueOnce(new Error('403'));
    t.service.requestValorant();
    await t.service.tick();
    expect(t.service.status()).toMatchObject({ state: 'ok', valorantError: expect.any(String) });
    expect(t.service.friends().friends.length).toBe(2);
  });

  it('diagnostic sans Riot ID ni mot de passe', async () => {
    const t = setup();
    t.service.requestValorant();
    await t.service.tick();
    const text = t.service.diagnostics().join('\n');
    expect(text).toContain('Riot');
    expect(text).not.toMatch(/Moi|pw|aaaaaaaa/);
  });
});

describe('RiotService : mode démo', () => {
  it('shows the demo Riot account, friends and Valorant matches without reading the client', async () => {
    const { service, deps } = setup({ isDemo: () => true });
    await service.ready();
    expect(service.status()).toMatchObject({ state: 'ok', riotId: 'Nova#ARC', demo: true });
    expect(service.friends()).toMatchObject({ state: 'ok', demo: true });
    expect(service.friends().friends.map((f) => f.riotId)).toContain('Karim#EUW');
    expect(service.valorant()?.matches).toHaveLength(30);
    await service.tick();
    expect(deps.readLockfile).not.toHaveBeenCalled();
  });

  it('respects Riot reading turned off, even in demo mode', async () => {
    const { service } = setup({ isDemo: () => true, enabled: () => false });
    await service.ready();
    expect(service.status().state).toBe('off');
    expect(service.friends().state).toBe('off');
    expect(service.valorant()).toBeNull();
  });
});
