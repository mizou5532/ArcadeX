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
});
