import { describe, expect, it, vi } from 'vitest';
import type { Secrets } from '../../src/main/storage';
import type { XboxApi, XboxPerson, XboxTitle } from '../../src/main/xbox/api';
import { XboxAuthError } from '../../src/main/xbox/auth';
import { XboxService, presenceDue, type XboxServiceDeps } from '../../src/main/xbox/service';

const T0 = Date.parse('2026-12-07T12:00:00.000Z');
const title = (id: string, o: Partial<XboxTitle> = {}): XboxTitle => ({ titleId: id, name: `Jeu ${id}`, pfn: `P${id}_abc`, productId: null, devices: ['PC'], lastPlayed: null, achievements: null, gamerscore: null, ...o });
const people: XboxPerson[] = [
  { xuid: '111', gamertag: 'SarahPlays', status: 'ingame', gameName: 'Forza Horizon 5' },
  { xuid: '222', gamertag: 'Prive', status: 'offline' },
];

function setup(over: Partial<XboxServiceDeps> = {}, signedIn = true) {
  let clock = T0;
  let secrets: Secrets = signedIn ? { xbox: { refreshToken: 'r0', xuid: '999', gamertag: 'Moi' } } : {};
  const files = new Map<string, unknown>();
  const api: XboxApi = {
    titles: vi.fn(async (xuid: string) => (xuid === '222' ? ('private' as const) : [title('10', { gamerscore: { current: 100, total: 1000 } }), title('20')])),
    minutes: vi.fn(async () => new Map([['10', 120], ['20', 30]])),
    friends: vi.fn(async () => people),
    avatar: vi.fn(async () => 'https://img/me.png'),
  };
  const auth = {
    exchangeCode: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'r1', expiresAt: clock + 3600_000 })),
    refreshMs: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'r2', expiresAt: clock + 3600_000 })),
    xboxLiveSession: vi.fn(async () => ({ header: 'XBL3.0 x=u;t', xuid: '999', gamertag: 'Moi', expiresAt: clock + 3600_000 })),
  };
  const deps: XboxServiceDeps = {
    clientId: 'cid',
    readSecrets: async () => secrets,
    writeSecrets: async (s) => {
      secrets = s;
    },
    readCache: async (n) => files.get(n) ?? null,
    writeCache: async (n, v) => {
      files.set(n, JSON.parse(JSON.stringify(v)));
    },
    removeCache: async (prefix) => {
      for (const k of [...files.keys()]) if (k.startsWith(prefix)) files.delete(k);
    },
    isDemo: () => false,
    visible: () => true,
    now: () => new Date(clock),
    auth,
    // Comme la vraie API : chaque requête demande d'abord l'en-tête Xbox Live.
    api: (header) => ({
      titles: async (x) => (await header(), api.titles(x)),
      minutes: async (x, ids) => (await header(), api.minutes(x, ids)),
      friends: async () => (await header(), api.friends()),
      avatar: async (x) => (await header(), api.avatar(x)),
    }),
    onChange: vi.fn(),
    ...over,
  };
  const service = new XboxService(deps);
  return { service, api, auth, deps, files, secrets: () => secrets, advance: (ms: number) => (clock += ms) };
}

describe('XboxService', () => {
  it('sans identifiant d’appli : connexion pas encore activée', async () => {
    const { service } = setup({ clientId: '' }, false);
    await service.ready();
    expect(service.status()).toMatchObject({ state: 'unavailable' });
    expect(service.loginUrl()).toBeNull();
  });

  it('connexion : garde le compte, prévient la bibliothèque', async () => {
    const { service, secrets, deps } = setup({}, false);
    await service.ready();
    expect(service.status().state).toBe('signed-out');
    const l = service.loginUrl()!;
    expect(l.url).toContain('client_id=cid');
    expect(l.url).toContain(`state=${l.state}`);
    const st = await service.finishLogin('code', l.verifier);
    expect(st).toMatchObject({ state: 'ok', gamertag: 'Moi', avatarUrl: 'https://img/me.png' });
    expect(secrets().xbox).toEqual({ refreshToken: 'r1', xuid: '999', gamertag: 'Moi', avatarUrl: 'https://img/me.png' });
    expect(deps.onChange).toHaveBeenCalledTimes(1);
  });

  it('bibliothèque : au plus une lecture toutes les 15 min', async () => {
    const { service, api, advance, secrets } = setup();
    const a = await service.libraryData();
    expect(a?.titles.map((x) => x.titleId)).toEqual(['10', '20']);
    expect(a?.minutes.get('10')).toBe(120);
    expect(secrets().xbox?.refreshToken).toBe('r2');
    await service.libraryData();
    expect(api.titles).toHaveBeenCalledTimes(1);
    advance(16 * 60_000);
    await service.libraryData();
    expect(api.titles).toHaveBeenCalledTimes(2);
    await service.libraryData(true);
    expect(api.titles).toHaveBeenCalledTimes(3);
  });

  it('bibliothèque : un historique devenu privé garde les derniers titres et le cache, et le signale', async () => {
    const { service, api, files } = setup();
    const a = await service.libraryData();
    expect(a?.titles.map((x) => x.titleId)).toEqual(['10', '20']);
    const cached = files.get('xbox-999.json');
    expect(cached).toBeTruthy();
    vi.mocked(api.titles).mockImplementation(async () => 'private' as const);
    const b = await service.libraryData(true);
    expect(b?.titles.map((x) => x.titleId)).toEqual(['10', '20']);
    expect(files.get('xbox-999.json')).toEqual(cached);
    expect(service.status()).toMatchObject({ state: 'ok', error: expect.stringContaining('privé') });
  });

  it('relit le cache au démarrage', async () => {
    const first = setup();
    await first.service.libraryData();
    const again = new XboxService({ ...first.deps, api: () => ({ ...first.api, titles: vi.fn(async () => Promise.reject(new Error('réseau'))) }) });
    const d = await again.libraryData(true);
    expect(d?.titles.length).toBe(2);
    expect(again.status()).toMatchObject({ state: 'ok', error: expect.any(String) });
  });

  it('renouvellement refusé : à reconnecter', async () => {
    const { service, auth } = setup();
    auth.refreshMs.mockRejectedValueOnce(new XboxAuthError('expired', 'refusé'));
    expect(await service.libraryData()).toBeNull();
    expect(service.status()).toMatchObject({ state: 'expired', error: 'Reconnecte-toi à Xbox.' });
  });

  it('déconnexion : efface le compte et les caches', async () => {
    const { service, secrets, files, deps } = setup();
    await service.libraryData();
    expect(files.size).toBeGreaterThan(0);
    const st = await service.logout();
    expect(st.state).toBe('signed-out');
    expect(secrets().xbox).toBeUndefined();
    expect(files.size).toBe(0);
    expect(await service.libraryData()).toBeNull();
    expect(deps.onChange).toHaveBeenCalled();
  });

  it('cadence de présence', () => {
    expect(presenceDue(null, 0, true)).toBe(true);
    expect(presenceDue(0, 119_000, true)).toBe(false);
    expect(presenceDue(0, 120_000, true)).toBe(true);
    expect(presenceDue(0, 300_000, false)).toBe(false);
    expect(presenceDue(0, 600_000, false)).toBe(true);
  });

  it('amis : présence, totaux, jeux privés', async () => {
    const { service, api, advance } = setup();
    await service.tick();
    const snap = service.friends();
    expect(snap.state).toBe('ok');
    const sarah = snap.friends.find((f) => f.xuid === '111')!;
    expect(sarah).toMatchObject({ status: 'ingame', gameName: 'Forza Horizon 5', totals: { minutes: 150, owned: 2 } });
    expect(snap.friends.find((f) => f.xuid === '222')!.totals).toBe('private');
    advance(60_000);
    await service.tick();
    expect(api.friends).toHaveBeenCalledTimes(1);
    advance(60_000);
    await service.tick();
    expect(api.friends).toHaveBeenCalledTimes(2);
    expect(api.titles).toHaveBeenCalledTimes(2); // jeux des amis : au plus une fois toutes les 6 h
  });

  it('profil d’un ami', async () => {
    const { service } = setup();
    await service.tick();
    const p = await service.friendProfile('111');
    expect(p?.friend.gamertag).toBe('SarahPlays');
    expect(p?.games).toEqual([
      expect.objectContaining({ titleId: '10', minutes: 120, gamerscore: { current: 100, total: 1000 } }),
      expect.objectContaining({ titleId: '20', minutes: 30 }),
    ]);
    expect(p?.gamerscore).toBe(100);
    expect((await service.friendProfile('222'))?.games).toBe('private');
    expect(await service.friendProfile('333')).toBeNull();
  });

  it('erreur réseau sur les amis : garde la liste', async () => {
    const { service, api, advance } = setup();
    await service.tick();
    (api.friends as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('réseau'));
    advance(3 * 60_000);
    await service.tick();
    expect(service.friends().friends.length).toBe(2);
  });

  it('diagnostic sans identifiant ni jeton', async () => {
    const { service } = setup();
    await service.tick();
    const text = service.diagnostics().join('\n');
    expect(text).toContain('Xbox');
    expect(text).not.toMatch(/Moi|999|r0|XBL3/);
  });
});

describe('XboxService : mode démo', () => {
  it('shows the demo account and friends without touching the real account', async () => {
    const { service, api, secrets } = setup({ isDemo: () => true, clientId: '' }, true);
    await service.ready();
    expect(service.status()).toMatchObject({ state: 'ok', gamertag: 'NovaArcade', demo: true });
    expect(service.friends()).toMatchObject({ state: 'ok', demo: true });
    expect(service.friends().friends).toHaveLength(4);
    expect((await service.friendProfile('demo-x-noa'))?.friend.gamertag).toBe('Noa');
    expect(await service.friendProfile('demo-x-inconnu')).toBeNull();
    await service.tick();
    expect(api.friends).not.toHaveBeenCalled();
    expect(service.loginUrl()).toBeNull();
    expect((await service.logout()).state).toBe('signed-out');
    expect(service.friends().state).toBe('signed-out');
    expect(secrets().xbox).toBeDefined();
    service.loginUrl();
    expect(service.status().state).toBe('ok');
  });

  it('goes back to the real account when demo mode is turned off', async () => {
    let demo = true;
    const { service } = setup({ isDemo: () => demo }, true);
    await service.ready();
    expect(service.status().demo).toBe(true);
    demo = false;
    await service.ready();
    expect(service.status()).toMatchObject({ state: 'ok', gamertag: 'Moi' });
    expect(service.status().demo).toBeUndefined();
  });
});
