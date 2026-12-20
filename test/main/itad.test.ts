import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ItadLowService, isCurrentAtHistoricalLow, parseItadOverview } from '../../src/main/itad';

describe('isCurrentAtHistoricalLow (n° 86)', () => {
  it('reconnait un prix égal ou dans la tolérance de 2 % + 5 cts', () => {
    expect(isCurrentAtHistoricalLow(1999, 1999)).toBe(true);
    expect(isCurrentAtHistoricalLow(2039, 1999)).toBe(true);
    expect(isCurrentAtHistoricalLow(2500, 1999)).toBe(false);
    expect(isCurrentAtHistoricalLow(0, 1999)).toBe(false);
    expect(isCurrentAtHistoricalLow(1999, 0)).toBe(false);
  });
});

describe('parseItadOverview (n° 86)', () => {
  it('associe les UUID ITAD aux AppID Steam et calcule isCurrentLow', () => {
    const idToAppId = new Map([
      ['uuid-1', '1174180'],
      ['uuid-2', '367520'],
    ]);
    const parsed = parseItadOverview(idToAppId, {
      prices: [
        {
          id: 'uuid-1',
          current: { price: { amountInt: 2639, currency: 'CAD' }, cut: 67 },
          lowest: { price: { amountInt: 2639, currency: 'CAD' }, cut: 67, timestamp: '2026-03-14T00:00:00Z' },
        },
        {
          id: 'uuid-2',
          current: { price: { amountInt: 1499, currency: 'CAD' }, cut: 25 },
          lowest: { price: { amountInt: 974, currency: 'CAD' }, cut: 50 },
        },
      ],
    });

    expect(parsed['1174180']).toEqual({
      amount: 2639,
      currency: 'CAD',
      cut: 67,
      at: '2026-03-14T00:00:00Z',
      isCurrentLow: true,
    });
    expect(parsed['367520']).toEqual({
      amount: 974,
      currency: 'CAD',
      cut: 50,
      isCurrentLow: false,
    });
  });
});

describe('ItadLowService (n° 86)', () => {
  let tmpDir: string | null = null;

  afterEach(async () => {
    if (tmpDir) {
      await rm(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  it('groupe les appels (lookup + overview) et réutilise le cache disque', async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-itad-'));
    const cacheFile = path.join(tmpDir, 'itad-lows.json');
    const post = vi
      .fn()
      .mockResolvedValueOnce({ 'app/1174180': 'uuid-rdr2', 'app/999': null })
      .mockResolvedValueOnce({
        prices: [
          {
            id: 'uuid-rdr2',
            current: { price: { amountInt: 2639, currency: 'CAD' }, cut: 67 },
            lowest: { price: { amountInt: 2639, currency: 'CAD' }, cut: 67 },
          },
        ],
      });

    const svc = new ItadLowService({ cacheFile, post, now: () => new Date('2026-06-01T12:00:00Z') });
    const first = await svc.getLows(['1174180', '999', 'invalid']);
    expect(first['1174180']?.isCurrentLow).toBe(true);
    expect(first['999']).toBeUndefined();
    expect(post).toHaveBeenCalledTimes(2);

    // Deuxième instance sur le même cache → 0 appel réseau
    const svc2 = new ItadLowService({ cacheFile, post, now: () => new Date('2026-06-01T15:00:00Z') });
    const second = await svc2.getLows(['1174180', '999']);
    expect(second['1174180']?.amount).toBe(2639);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('se replie silencieusement si ITAD est indisponible', async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-itad-'));
    const cacheFile = path.join(tmpDir, 'itad-lows.json');
    const post = vi.fn().mockRejectedValue(new Error('HTTP 503'));
    const svc = new ItadLowService({ cacheFile, post });
    await expect(svc.getLows(['1174180'])).resolves.toEqual({});
  });

  it('lit la clé IsThereAnyDeal depuis les secrets (asynchrone) et la transmet aux requêtes', async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-itad-'));
    const cacheFile = path.join(tmpDir, 'itad-lows.json');
    const post = vi
      .fn()
      .mockResolvedValueOnce({ 'app/1174180': 'uuid-rdr2' })
      .mockResolvedValueOnce({
        prices: [
          {
            id: 'uuid-rdr2',
            current: { price: { amountInt: 2639, currency: 'CAD' }, cut: 67 },
            lowest: { price: { amountInt: 2639, currency: 'CAD' }, cut: 67 },
          },
        ],
      });

    const svc = new ItadLowService({
      cacheFile,
      apiKey: async () => '  secret-itad-key  ',
      post,
      now: () => new Date('2026-06-01T12:00:00Z'),
    });
    const res = await svc.getLows(['1174180']);
    expect(res['1174180']?.isCurrentLow).toBe(true);
    expect(post).toHaveBeenNthCalledWith(
      1,
      'https://api.isthereanydeal.com/lookup/id/shop/61/v1',
      ['app/1174180'],
      { 'ITAD-API-Key': 'secret-itad-key' },
    );
    expect(post).toHaveBeenNthCalledWith(
      2,
      'https://api.isthereanydeal.com/games/overview/v2?country=CA',
      ['uuid-rdr2'],
      { 'ITAD-API-Key': 'secret-itad-key' },
    );
  });

  it('clearCache efface les entrées nulles mémorisées avant l’ajout de la clé', async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-itad-'));
    const cacheFile = path.join(tmpDir, 'itad-lows.json');
    let key: string | undefined;
    const post = vi
      .fn()
      .mockResolvedValueOnce({ 'app/1174180': 'uuid-rdr2' })
      .mockResolvedValueOnce({ prices: [] })
      .mockResolvedValueOnce({ 'app/1174180': 'uuid-rdr2' })
      .mockResolvedValueOnce({
        prices: [
          {
            id: 'uuid-rdr2',
            current: { price: { amountInt: 1999, currency: 'CAD' }, cut: 75 },
            lowest: { price: { amountInt: 1999, currency: 'CAD' }, cut: 75 },
          },
        ],
      });

    const svc = new ItadLowService({ cacheFile, apiKey: async () => key, post });
    expect(await svc.getLows(['1174180'])).toEqual({});
    key = 'added-later';
    await svc.clearCache();
    const after = await svc.getLows(['1174180']);
    expect(after['1174180']?.isCurrentLow).toBe(true);
    expect(post).toHaveBeenCalledTimes(4);
  });
});
