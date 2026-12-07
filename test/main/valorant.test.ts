import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ValorantMatch } from '@shared/types';
import { createValorantApi, mergeMatches, parseHistory, parseMmr, pdHeaders, readShooterLogVersion, shardOf, summarizeMatch } from '../../src/main/riot/valorant';

const fx = (n: string): Record<string, unknown> => JSON.parse(readFileSync(join(__dirname, '../fixtures/riot', n), 'utf8'));
const ME = 'aaaaaaaa-0000-0000-0000-000000000099';

describe('Valorant : région et version', () => {
  it('shard', () => {
    expect(shardOf('EUW')).toBe('eu');
    expect(shardOf('eune')).toBe('eu');
    expect(shardOf('br')).toBe('na');
    expect(shardOf('LATAM')).toBe('na');
    expect(shardOf('JP')).toBe('ap');
    expect(shardOf('KR')).toBe('kr');
    expect(shardOf('xx')).toBeNull();
    expect(shardOf(null)).toBeNull();
  });
  it('version du jeu dans ShooterGame.log', () => {
    expect(readShooterLogVersion('[x] LogInit: CI server version: release-09.10-shipping-15-2958034\n[y] other')).toBe('release-09.10-shipping-15-2958034');
    expect(readShooterLogVersion('rien')).toBeNull();
  });
  it('en-têtes', () => {
    const h = pdHeaders({ accessToken: 'a', entitlement: 'e', version: null });
    expect(h.Authorization).toBe('Bearer a');
    expect(h['X-Riot-Entitlements-JWT']).toBe('e');
    expect(h['X-Riot-ClientVersion']).toBeUndefined();
    expect(JSON.parse(Buffer.from(h['X-Riot-ClientPlatform'], 'base64').toString())).toEqual({ platformType: 'PC', platformOS: 'Windows', platformOSVersion: '10.0.19042.1.256.64bit', platformChipset: 'Unknown' });
    expect(pdHeaders({ accessToken: 'a', entitlement: 'e', version: 'release-1' })['X-Riot-ClientVersion']).toBe('release-1');
  });
});

describe('Valorant : lecteurs', () => {
  it('historique', () => {
    expect(parseHistory(fx('match-history.json'))).toEqual([
      { id: '11111111-2222-3333-4444-555555555555', startedAt: new Date(1764964800000).toISOString() },
      { id: '11111111-2222-3333-4444-555555555556', startedAt: new Date(1764878400000).toISOString() },
    ]);
    expect(parseHistory({})).toEqual([]);
  });
  it('résumé d’une partie', () => {
    expect(summarizeMatch(fx('match-details.json'), ME)).toEqual({
      id: '11111111-2222-3333-4444-555555555555', startedAt: new Date(1764964800000).toISOString(), minutes: 38, queue: 'competitive',
      map: 'Ascent', agent: 'Jett', result: 'win', score: [13, 9], kills: 21, deaths: 14, assists: 6,
    });
  });
  it('partie illisible ou absente : ignorée', () => {
    const d = fx('match-details.json');
    expect(summarizeMatch(d, 'cccccccc-0000-0000-0000-000000000000')).toBeNull();
    expect(summarizeMatch({ ...d, matchInfo: { ...(d.matchInfo as object), isCompleted: false } }, ME)).toBeNull();
    expect(summarizeMatch({ ...d, matchInfo: { ...(d.matchInfo as object), gameLengthMillis: 0 } }, ME)).toBeNull();
    expect(summarizeMatch(null, ME)).toBeNull();
  });
  it('égalité, défaite, file personnalisée', () => {
    const d = fx('match-details.json');
    const draw = { ...d, matchInfo: { ...(d.matchInfo as object), queueID: '', isRanked: false }, teams: [{ teamId: 'Blue', won: false, roundsWon: 12 }, { teamId: 'Red', won: false, roundsWon: 12 }] };
    expect(summarizeMatch(draw, ME)).toMatchObject({ result: 'draw', score: [12, 12], queue: 'custom' });
    const loss = { ...d, teams: [{ teamId: 'Blue', won: false, roundsWon: 5 }, { teamId: 'Red', won: true, roundsWon: 13 }] };
    expect(summarizeMatch(loss, ME)).toMatchObject({ result: 'loss', score: [5, 13] });
  });
  it('combat à mort : score aux éliminations', () => {
    const d = fx('match-details.json');
    const dm = { ...d, matchInfo: { ...(d.matchInfo as object), queueID: 'deathmatch' }, teams: [] };
    expect(summarizeMatch(dm, ME)).toMatchObject({ result: 'win', score: [21, 15], queue: 'deathmatch' });
  });
  it('rang actuel et meilleur rang', () => {
    expect(parseMmr(fx('mmr.json'))).toEqual({ tier: 17, rr: 54, bestTier: 19 });
    expect(parseMmr({})).toEqual({ tier: null, rr: null, bestTier: null });
  });
});

describe('Valorant : cache', () => {
  const m = (id: string, day: number): ValorantMatch => ({ id, startedAt: new Date(Date.UTC(2026, 10, day)).toISOString(), minutes: 30, queue: 'unrated', map: 'Bind', agent: 'Sage', result: 'win', score: [13, 2], kills: 1, deaths: 1, assists: 1 });
  it('plus récentes d’abord, sans doublon, borné', () => {
    expect(mergeMatches([m('a', 1), m('b', 3)], [m('c', 2), m('b', 3)]).map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(mergeMatches([m('a', 1), m('b', 3)], [m('c', 2), m('d', 4)], 3).map((x) => x.id)).toEqual(['d', 'b', 'c']);
    expect(mergeMatches(Array.from({ length: 2005 }, (_, i) => m(`x${i}`, 1)), []).length).toBe(2000);
  });
});

describe('Valorant : requêtes', () => {
  it('adresses pd et identifiants vérifiés', async () => {
    const urls: string[] = [];
    const impl = (async (url: string) => {
      urls.push(String(url));
      return new Response(JSON.stringify(fx('match-history.json')), { status: 200 });
    }) as unknown as typeof fetch;
    const api = createValorantApi('eu', { accessToken: 'a', entitlement: 'e', version: null }, impl);
    expect((await api.history(ME)).length).toBe(2);
    await api.details('11111111-2222-3333-4444-555555555555');
    await api.mmr(ME);
    expect(urls).toEqual([
      `https://pd.eu.a.pvp.net/match-history/v1/history/${ME}?startIndex=0&endIndex=20`,
      'https://pd.eu.a.pvp.net/match-details/v1/matches/11111111-2222-3333-4444-555555555555',
      `https://pd.eu.a.pvp.net/mmr/v1/players/${ME}`,
    ]);
    await expect(api.history('not-a-uuid')).rejects.toThrow();
    await expect(api.details('../x')).rejects.toThrow();
    expect(() => createValorantApi('evil.example', { accessToken: 'a', entitlement: 'e', version: null }, impl)).toThrow();
    expect(urls.length).toBe(3);
  });
});
