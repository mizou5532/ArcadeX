import { mkdtemp, writeFile, appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { UpdateState } from '@shared/types';
import { ContentLogTail, parseContentLogLine } from '../../../src/main/steam/content-log';
import { SteamUpdateQueue } from '../../../src/main/steam/update-queue';

describe('parseContentLogLine', () => {
  it('lit les lignes réelles du journal de Steam', () => {
    expect(
      parseContentLogLine('[2026-11-28 20:04:03] AppID 2767030 update started : download 0/7808203632, store 0/0, reuse 0/873616935, delta 0/282906317, stage 0/9218422494 '),
    ).toEqual({ kind: 'started', appId: '2767030', download: 7808203632, stage: 9218422494 });
    expect(parseContentLogLine('[x] AppID 440 App update changed : Running Update,Downloading,Staging,')).toEqual({ kind: 'phase', appId: '440', phase: 'downloading' });
    expect(parseContentLogLine('[x] AppID 440 App update changed : Running Update,Staging,')).toEqual({ kind: 'phase', appId: '440', phase: 'installing' });
    expect(parseContentLogLine('[x] AppID 440 App update changed : Running Update,Committing,')).toEqual({ kind: 'phase', appId: '440', phase: 'finishing' });
    expect(parseContentLogLine('[x] AppID 440 App update changed : Running Update,Verifying Installed,')).toEqual({ kind: 'phase', appId: '440', phase: 'verifying' });
    expect(parseContentLogLine('[x] AppID 440 App update changed : None')).toBeNull();
    expect(parseContentLogLine('[x] Start validating appID 440 on BuildID 1')).toEqual({ kind: 'phase', appId: '440', phase: 'verifying' });
    expect(parseContentLogLine('[x] Current download rate: 8.000 Mbps')).toEqual({ kind: 'rate', bytesPerSecond: 1_000_000 });
    expect(parseContentLogLine('[x] AppID 440 finished update, 4 mounted depots (BuildID 26937511) : 441 (1),')).toEqual({ kind: 'finished', appId: '440' });
    expect(parseContentLogLine('[x] AppID 440 scheduler finished : removed from schedule (result No Error, state 0xc) ')).toEqual({ kind: 'finished', appId: '440' });
    expect(parseContentLogLine('[x] AppID 440 scheduler finished : staying in schedule (result Suspended, state 0xe) ')).toEqual({ kind: 'suspended', appId: '440' });
    expect(parseContentLogLine('[x] Created download interface of type SteamCache')).toBeNull();
  });
});

describe('ContentLogTail', () => {
  it("ignore l'historique puis ne rend que les nouvelles lignes complètes", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-log-'));
    const file = path.join(dir, 'content_log.txt');
    await writeFile(file, 'ancienne ligne\r\n');
    const tail = new ContentLogTail(file);
    expect(await tail.read()).toEqual([]);
    await appendFile(file, 'ligne 1\r\nligne 2\r\nmoit');
    expect(await tail.read()).toEqual(['ligne 1', 'ligne 2']);
    await appendFile(file, 'ié\r\n');
    expect(await tail.read()).toEqual(['moitié']);
    await writeFile(file, 'neuf\n'); // journal recréé
    expect(await tail.read()).toEqual(['neuf']);
  });

  it('rend une liste vide si le journal est absent', async () => {
    expect(await new ContentLogTail(path.join(os.tmpdir(), 'absent-steammm.txt')).read()).toEqual([]);
  });
});

function setup(opts: { upToDate?: boolean } = {}) {
  let t = 0;
  const log: string[] = [];
  const bytes = new Map<string, number>();
  const triggered: string[] = [];
  const states: Array<[string, UpdateState | null]> = [];
  const q = new SteamUpdateQueue({
    trigger: async (id) => void triggered.push(id),
    readLog: async () => log.splice(0),
    downloadedBytes: async (id) => bytes.get(id) ?? 0,
    isUpToDate: async () => opts.upToDate ?? false,
    onState: (id, s) => void states.push([id, s]),
    now: () => t,
  });
  const last = (id: string) => [...states].reverse().find(([i]) => i === id)?.[1];
  return { q, log, bytes, triggered, states, last, advance: (ms: number) => (t += ms) };
}

describe('SteamUpdateQueue', () => {
  it('lance un seul jeu à la fois, les autres attendent', async () => {
    const s = setup();
    await s.q.enqueue(['440', '730', '440']);
    expect(s.triggered).toEqual(['440']);
    expect(s.last('730')).toEqual({ status: 'queued' });
    expect(s.q.pending).toEqual(['440', '730']);
  });

  it('suit étape, octets et débit, puis passe au jeu suivant à la fin', async () => {
    const s = setup();
    await s.q.enqueue(['440', '730']);
    s.log.push('[x] AppID 440 update started : download 0/1000, store 0/0, reuse 0/0, delta 0/0, stage 0/2000');
    s.log.push('[x] AppID 440 App update changed : Running Update,Downloading,Staging,');
    s.bytes.set('440', 500);
    s.advance(1000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ status: 'downloading', phase: 'downloading', bytesDone: 500, bytesTotal: 2000 });
    s.bytes.set('440', 1500);
    s.advance(1000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ bytesDone: 1500, bytesPerSecond: 1000 });
    s.log.push('[x] AppID 440 finished update, 1 mounted depots');
    await s.q.tick();
    expect(s.last('440')).toBeNull();
    expect(s.triggered).toEqual(['440', '730']);
  });

  it("essaie install, puis validate si Steam ne réagit pas en 20 s (A4)", async () => {
    const calls: string[] = [];
    let t = 0;
    const log: string[] = [];
    const q = new SteamUpdateQueue({
      trigger: async (id, how) => void calls.push(`${how}:${id}`),
      readLog: async () => log.splice(0),
      downloadedBytes: async () => 0,
      isUpToDate: async () => false,
      onState: () => undefined,
      now: () => t,
    });
    await q.enqueue(['440', '730']);
    t = 21_000;
    await q.tick();
    expect(calls).toEqual(['install:440', 'validate:440']);
    // 730 : Steam réagit à install, pas de repli.
    log.push('[x] AppID 440 finished update, 1 mounted depots');
    await q.tick();
    log.push('[x] AppID 730 state changed : Update Required,Fully Installed,Update Queued,Update Running,');
    t = 50_000;
    await q.tick();
    expect(calls).toEqual(['install:440', 'validate:440', 'install:730']);
  });

  it("n'est pas trompé par les lignes d'un autre jeu", async () => {
    const s = setup();
    await s.q.enqueue(['440']);
    s.log.push('[x] AppID 228980 scheduler finished : removed from schedule (result No Error, state 0xc)');
    await s.q.tick();
    expect(s.q.pending).toEqual(['440']);
  });

  it('termine un jeu silencieux dont le manifeste est déjà à jour', async () => {
    const s = setup({ upToDate: true });
    await s.q.enqueue(['440']);
    s.advance(5_000);
    await s.q.tick();
    expect(s.q.pending).toEqual(['440']);
    s.advance(20_000);
    await s.q.tick();
    expect(s.q.pending).toEqual([]);
    expect(s.last('440')).toBeNull();
  });

  it('passe au suivant si le lancement échoue, et retire un jeu en attente', async () => {
    const s = setup();
    const q = new SteamUpdateQueue({
      trigger: async (id) => {
        if (id === '1') throw new Error('x');
        s.triggered.push(id);
      },
      readLog: async () => [],
      downloadedBytes: async () => 0,
      isUpToDate: async () => false,
      onState: (id, st) => void s.states.push([id, st]),
    });
    await q.enqueue(['1', '2', '3']);
    expect(s.triggered).toEqual(['2']);
    q.remove('3');
    expect(q.pending).toEqual(['2']);
    expect(s.last('3')).toBeNull();
  });

  it('met en pause les jeux en attente pendant le jeu puis reprend à la fin (n° 89)', async () => {
    const s = setup();
    s.q.pause();
    expect(s.q.isPaused).toBe(true);
    await s.q.enqueue(['10', '20']);
    expect(s.triggered).toEqual([]);
    expect(s.last('10')?.status).toBe('paused');
    expect(s.last('20')?.status).toBe('paused');

    await s.q.resume();
    expect(s.q.isPaused).toBe(false);
    expect(s.triggered).toEqual(['10']);
    expect(s.last('20')?.status).toBe('queued');
  });
});
