import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createXboxApi, parseMinutes, parsePeople, parseTitles } from '../../src/main/xbox/api';

const fx = (n: string): unknown => JSON.parse(readFileSync(join(__dirname, '../fixtures/xbox', n), 'utf8'));

describe('Xbox Live : lecteurs', () => {
  it('titres : jeux seulement, succès, gamerscore, dernière partie', () => {
    const t = parseTitles(fx('titlehub.json'));
    expect(t.map((x) => x.titleId)).toEqual(['2030093255', '1144039928', '1700000001']);
    expect(t[0]).toEqual({
      titleId: '2030093255', name: 'Forza Horizon 5', pfn: 'Microsoft.624F8B84B80_8wekyb3d8bbwe', productId: '9NKX70BBCDRN',
      devices: ['PC', 'XboxSeries'], image: 'https://store-images.s-microsoft.com/image/fh5.png', lastPlayed: '2026-12-01T20:15:00.000Z',
      achievements: { unlocked: 42, total: 160 }, gamerscore: { current: 610, total: 2000 },
    });
    expect(t[2]).toMatchObject({ pfn: null, productId: null, achievements: null, gamerscore: null });
    expect(parseTitles(null)).toEqual([]);
    // Xbox donne souvent ses images en http : on demande la même en https (seul accepté par l'appli).
    const http = parseTitles({ titles: [{ type: 'Game', titleId: '1', name: 'A', displayImage: 'http://store-images.s-microsoft.com/image/a.png' }] });
    expect(http[0].image).toBe('https://store-images.s-microsoft.com/image/a.png');
    expect(parsePeople({ people: [{ xuid: '1', gamertag: 'A', displayPicRaw: 'http://images-eds.xboxlive.com/image?url=a' }] })[0].avatarUrl).toBe('https://images-eds-ssl.xboxlive.com/image?url=a');
    expect(parseTitles({ titles: [{ type: 'Game' }] })).toEqual([]);
  });
  it('minutes jouées', () => {
    const m = parseMinutes(fx('userstats.json'));
    expect(m.get('2030093255')).toBe(1250);
    expect(m.get('1144039928')).toBe(300);
    expect(m.has('1700000001')).toBe(false);
    expect(parseMinutes({}).size).toBe(0);
  });
  it('amis et présence', () => {
    const p = parsePeople(fx('peoplehub.json'));
    expect(p.map((f) => f.status)).toEqual(['ingame', 'online', 'offline']);
    expect(p[0]).toMatchObject({ xuid: '2533274811111111', gamertag: 'SarahPlays', gameName: 'Forza Horizon 5', presenceText: 'Racing in Mexico', avatarUrl: 'https://images-eds-ssl.xboxlive.com/image?url=sarah' });
    expect(p[1]).toMatchObject({ uniqueGamertag: 'Noa#123' });
    expect(p[1].gameName).toBeUndefined();
    expect(p[2].presenceText).toBe('Last seen 2d ago: Xbox App');
  });
});

describe('Xbox Live : requêtes', () => {
  function fake(status: (url: string) => number, body: (url: string) => unknown) {
    const calls: { url: string; init: RequestInit }[] = [];
    const impl = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(body(String(url))), { status: status(String(url)) });
    }) as unknown as typeof fetch;
    return { impl, calls };
  }
  const header = async () => 'XBL3.0 x=U;T';

  it('jeux privés : 403', async () => {
    const f = fake(() => 403, () => ({}));
    const api = createXboxApi(header, { fetchImpl: f.impl });
    expect(await api.titles('2533274811111111')).toBe('private');
    expect(await api.minutes('2533274811111111', ['1'])).toBe('private');
  });
  it('titres : adresse, contrat, autorisation', async () => {
    const f = fake(() => 200, () => fx('titlehub.json'));
    const api = createXboxApi(header, { fetchImpl: f.impl, language: () => 'fr' });
    const t = await api.titles('2533274800000000');
    expect(Array.isArray(t) && t.length).toBe(3);
    expect(f.calls[0].url).toBe('https://titlehub.xboxlive.com/users/xuid(2533274800000000)/titles/titlehistory/decoration/achievement,image,detail');
    const h = f.calls[0].init.headers as Record<string, string>;
    expect(h.Authorization).toBe('XBL3.0 x=U;T');
    expect(h['x-xbl-contract-version']).toBe('2');
    expect(h['Accept-Language']).toBe('fr-FR');
  });
  it('minutes par lots de 50', async () => {
    const f = fake(() => 200, () => fx('userstats.json'));
    const api = createXboxApi(header, { fetchImpl: f.impl });
    const ids = Array.from({ length: 120 }, (_, i) => String(i + 1));
    const m = await api.minutes('2533274800000000', ids);
    expect(f.calls.length).toBe(3);
    expect(f.calls[0].url).toBe('https://userstats.xboxlive.com/batch');
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body).toMatchObject({ arrangebyfield: 'xuid', xuids: ['2533274800000000'], groups: [] });
    expect(body.stats.length).toBe(50);
    expect(body.stats[0]).toEqual({ name: 'MinutesPlayed', titleid: '1' });
    expect(m instanceof Map && m.get('2030093255')).toBe(1250);
    expect((await api.minutes('2533274800000000', [])) instanceof Map).toBe(true);
  });
  it('amis : peoplehub contrat 5', async () => {
    const f = fake(() => 200, () => fx('peoplehub.json'));
    const api = createXboxApi(header, { fetchImpl: f.impl });
    expect((await api.friends()).length).toBe(3);
    expect(f.calls[0].url).toBe('https://peoplehub.xboxlive.com/users/me/people/social/decoration/detail,presenceDetail');
    expect((f.calls[0].init.headers as Record<string, string>)['x-xbl-contract-version']).toBe('5');
  });
  it('refuse un xuid douteux sans requête', async () => {
    const f = fake(() => 200, () => ({}));
    const api = createXboxApi(header, { fetchImpl: f.impl });
    await expect(api.titles('../x')).rejects.toThrow();
    await expect(api.minutes('1)/evil', ['1'])).rejects.toThrow();
    expect(f.calls.length).toBe(0);
  });
});
