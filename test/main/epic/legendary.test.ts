import { describe, expect, it, vi } from 'vitest';
import { LegendaryUpdater, parseLegendaryLine, type SpawnFn } from '../../../src/main/epic/legendary';

describe('Legendary (n° 69)', () => {
  it('lit la progression dans la sortie de Legendary', () => {
    expect(parseLegendaryLine('[DLManager] INFO: = Progress: 12.34% (123/1000), Running for 00:00:10, ETA: 00:01:20')).toEqual({ phase: 'downloading', percent: 12.34, etaSec: 80 });
    expect(parseLegendaryLine('[DLManager] INFO:  - Downloaded: 120.50 MiB, Written: 150.00 MiB')).toEqual({ bytesDone: Math.round(120.5 * 1024 * 1024) });
    expect(parseLegendaryLine('[DLManager] INFO:  + Download\t- 12.00 MiB/s (raw) / 20.00 MiB/s (decompressed)')).toEqual({ bytesPerSecond: 12 * 1024 * 1024 });
    expect(parseLegendaryLine('[cli] INFO: Finished installation process in 12.3 seconds.')).toEqual({ phase: 'finishing' });
    expect(parseLegendaryLine('bonjour')).toBeNull();
  });

  function fakeSpawn(lines: Record<string, string[]>, codes: Record<string, number> = {}) {
    const calls: { args: string[]; env: Record<string, string> }[] = [];
    const spawn: SpawnFn = (_exe, args, env, onLine) => {
      calls.push({ args, env });
      const key = args.filter((a) => a !== '-y')[0];
      for (const l of lines[key] ?? []) onLine(l);
      return { done: Promise.resolve(codes[key] ?? 0), kill: vi.fn() };
    };
    return { spawn, calls };
  }

  it('se connecte avec un code d’échange, synchronise avec Epic, met à jour puis resynchronise', async () => {
    const { spawn, calls } = fakeSpawn({ update: ['= Progress: 50.00% (5/10), Running for 00:00:05, ETA: 00:00:05', ' + Download\t- 10.00 MiB/s (raw) / 12.00 MiB/s (decompressed)'] });
    const exchange = vi.fn(async () => 'EXCHANGE');
    const progress: unknown[] = [];
    const u = new LegendaryUpdater({ exePath: 'C:\\app\\legendary.exe', configDir: 'C:\\data\\legendary', getAccessToken: async () => 'ACC', spawn, exchange, exists: async () => false });
    await u.update('Fortnite', (p) => progress.push(p));
    expect(exchange).toHaveBeenCalledWith('ACC');
    expect(calls.map((c) => c.args)).toEqual([
      ['auth', '--token', 'EXCHANGE'],
      ['list-games', '--json'],
      ['-y', 'egl-sync', '--one-shot'],
      ['-y', 'update', 'Fortnite', '--skip-sdl'],
      ['-y', 'egl-sync', '--one-shot'],
    ]);
    expect(calls[0].env).toEqual({ LEGENDARY_CONFIG_PATH: 'C:\\data\\legendary' });
    expect(progress).toContainEqual({ phase: 'downloading', percent: 50, etaSec: 5, bytesPerSecond: 10 * 1024 * 1024 });
    expect(progress.at(-1)).toMatchObject({ phase: 'finishing', percent: 100 });
  });

  it('refuse un nom de jeu suspect et signale un échec', async () => {
    const { spawn } = fakeSpawn({}, { update: 1 });
    const u = new LegendaryUpdater({ exePath: 'x', configDir: 'd', getAccessToken: async () => 'A', spawn, exists: async () => true });
    await expect(u.update('a b; rm', () => undefined)).rejects.toThrow('Argument invalide');
    await expect(u.update('Game', () => undefined)).rejects.toThrow('legendary-update');
    expect(new LegendaryUpdater({ exePath: null, configDir: 'd', getAccessToken: async () => null }).available).toBe(false);
  });
});
