import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lockfilePath, parseLockfile } from '../../src/main/riot/lockfile';
import { createRiotLocal, localUrl } from '../../src/main/riot/local';
import { decodeValorantPrivate, parseFriends } from '../../src/main/riot/presence';

const fx = (n: string): unknown => JSON.parse(readFileSync(join(__dirname, '../fixtures/riot', n), 'utf8'));
const lock = { port: 51234, password: 'pw' };
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64');

describe('Riot Client : lockfile', () => {
  it('lit port et mot de passe', () => {
    expect(parseLockfile('Riot Client:1234:51234:pw:https')).toEqual({ port: 51234, password: 'pw' });
    expect(parseLockfile('Riot Client:1234:51234:pw:https\r\n')).toEqual({ port: 51234, password: 'pw' });
    expect(parseLockfile('bad')).toBeNull();
    expect(parseLockfile('Riot Client:1:0:pw:https')).toBeNull();
    expect(parseLockfile('Riot Client:1:70000:pw:https')).toBeNull();
    expect(parseLockfile('Riot Client:1:51234::https')).toBeNull();
  });
  it('emplacement selon le système', () => {
    expect(lockfilePath('win32', { LOCALAPPDATA: 'C:\\U\\AppData\\Local' })).toBe('C:\\U\\AppData\\Local\\Riot Games\\Riot Client\\Config\\lockfile');
    expect(lockfilePath('darwin', { HOME: '/Users/moi' })).toBe('/Users/moi/Library/Application Support/Riot Games/Riot Client/Config/lockfile');
    expect(lockfilePath('linux', { HOME: '/home/moi' })).toBeNull();
    expect(lockfilePath('win32', {})).toBeNull();
  });
});

describe('Riot Client : adresse locale épinglée', () => {
  it('reste sur 127.0.0.1 et le port du lockfile', () => {
    expect(localUrl(lock, '/chat/v4/friends')).toBe('https://127.0.0.1:51234/chat/v4/friends');
    for (const bad of ['//evil.example/x', 'https://evil.example/', '@evil.example/', 'chat/v4', '/\\evil.example', 'http://127.0.0.1:51234/x']) {
      expect(() => localUrl(lock, bad), bad).toThrow();
    }
  });
});

describe('Riot Client : présence', () => {
  it('décode les deux formes du champ privé Valorant', () => {
    const want = { state: 'ingame', queue: 'competitive', map: 'Ascent', score: [7, 5], tier: 17 };
    expect(decodeValorantPrivate(b64({ sessionLoopState: 'INGAME', queueId: 'competitive', matchMap: '/Game/Maps/Ascent/Ascent', partyOwnerMatchScoreAllyTeam: 7, partyOwnerMatchScoreEnemyTeam: 5, competitiveTier: 17 }))).toEqual(want);
    expect(decodeValorantPrivate(b64({ matchPresenceData: { sessionLoopState: 'INGAME', queueId: 'competitive', matchMap: '/Game/Maps/Ascent/Ascent' }, partyPresenceData: { partyOwnerMatchScoreAllyTeam: 7, partyOwnerMatchScoreEnemyTeam: 5 }, playerPresenceData: { competitiveTier: 17 } }))).toEqual(want);
    expect(decodeValorantPrivate(b64({ sessionLoopState: 'MENUS', competitiveTier: 0 }))).toEqual({ state: 'menus' });
    expect(decodeValorantPrivate('pas du base64 !')).toBeNull();
    expect(decodeValorantPrivate(b64([1, 2]))).toBeNull();
  });
  it('amis et présences', () => {
    const f = parseFriends(fx('friends.json'), fx('presences.json'));
    expect(f.map((x) => [x.riotId, x.status])).toEqual([
      ['Karim#EUW', 'ingame'],
      ['Mehdi#7777', 'online'],
      ['Lina#0001', 'away'],
      ['Hors ligne#FR1', 'offline'],
    ]);
    expect(f[0]).toMatchObject({ product: 'valorant', valorant: { state: 'ingame', tier: 17, map: 'Ascent' } });
    expect(f[1].valorant).toEqual({ state: 'menus', tier: 9 });
    expect(f[2]).toMatchObject({ product: 'league_of_legends' });
    expect(f[2].valorant).toBeUndefined();
    expect(parseFriends(null, null)).toEqual([]);
  });
});

describe('Riot Client : requêtes', () => {
  it('chemins et réponses', async () => {
    const paths: string[] = [];
    const get = async (_l: typeof lock, p: string): Promise<unknown> => {
      paths.push(p);
      if (p === '/chat/v1/session') return { game_name: 'Moi', game_tag: 'EUW', puuid: 'aaaaaaaa-0000-0000-0000-000000000099', loaded: true };
      if (p === '/chat/v4/friends') return fx('friends.json');
      if (p === '/chat/v4/presences') return fx('presences.json');
      if (p === '/entitlements/v1/token') return { accessToken: 'acc', token: 'ent', subject: 'aaaaaaaa-0000-0000-0000-000000000099' };
      if (p === '/riotclient/region-locale') return { region: 'EUW', locale: 'fr_FR' };
      if (p === '/product-session/v1/external-sessions') return { 'host_app': { productId: 'riot_client', version: '1' }, abc: { productId: 'valorant', version: 'release-09.10-shipping-15-2958034' } };
      throw new Error(p);
    };
    const r = createRiotLocal(lock, get);
    expect(await r.session()).toEqual({ puuid: 'aaaaaaaa-0000-0000-0000-000000000099', riotId: 'Moi#EUW' });
    expect((await r.friends()).length).toBe(4);
    expect(await r.token()).toEqual({ accessToken: 'acc', entitlement: 'ent', puuid: 'aaaaaaaa-0000-0000-0000-000000000099' });
    expect(await r.region()).toBe('EUW');
    expect(await r.valorantVersion()).toBe('release-09.10-shipping-15-2958034');
    expect(paths).toContain('/chat/v4/presences');
  });
  it('session pas encore prête : null', async () => {
    const r = createRiotLocal(lock, async () => ({ loaded: false }));
    expect(await r.session()).toBeNull();
    expect(await r.valorantVersion()).toBeNull();
  });
});
