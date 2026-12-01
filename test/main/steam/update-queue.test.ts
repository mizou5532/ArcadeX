import { mkdtemp, writeFile, appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { UpdateState } from '@shared/types';
import { ContentLogTail, parseContentLogLine } from '../../../src/main/steam/content-log';
import { SteamUpdateQueue, type AcfProgress, type SteamIo } from '../../../src/main/steam/update-queue';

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

  it("rend la fin de l'historique au premier appel si on le demande (première ligne coupée ignorée)", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-log-'));
    const file = path.join(dir, 'content_log.txt');
    await writeFile(file, 'aaaaaaaaaa\nbbbb\ncccc\n');
    const tail = new ContentLogTail(file, 12);
    expect(await tail.read()).toEqual(['bbbb', 'cccc']);
    await appendFile(file, 'dddd\n');
    expect(await tail.read()).toEqual(['dddd']);
  });

  it('rend une liste vide si le journal est absent', async () => {
    expect(await new ContentLogTail(path.join(os.tmpdir(), 'absent-steammm.txt')).read()).toEqual([]);
  });
});

function setup(opts: { upToDate?: boolean; io?: boolean } = {}) {
  let t = 0;
  const log: string[] = [];
  const io: Required<SteamIo> = { read: 1_000, write: 1_000, net: 1_000 };
  const acf = new Map<string, AcfProgress>();
  const triggered: string[] = [];
  const finished: string[] = [];
  const states: Array<[string, UpdateState | null]> = [];
  const q = new SteamUpdateQueue({
    trigger: async (id, how) => void triggered.push(how === 'install' ? id : `${how}:${id}`),
    readLog: async () => log.splice(0),
    isUpToDate: async () => opts.upToDate ?? false,
    onState: (id, st) => void states.push([id, st]),
    onFinished: (id) => void finished.push(id),
    ...(opts.io === false ? {} : { steamIo: async () => ({ ...io }) }),
    appProgress: async (id) => acf.get(id) ?? null,
    installedSize: async () => 1_000_000,
    now: () => t,
  });
  const last = (id: string) => [...states].reverse().find(([i]) => i === id)?.[1];
  return { q, log, io, acf, triggered, finished, states, last, advance: (ms: number) => (t += ms) };
}

describe('SteamUpdateQueue', () => {
  it('lance un seul jeu à la fois, les autres attendent', async () => {
    const s = setup();
    await s.q.enqueue(['440', '730', '440']);
    expect(s.triggered).toEqual(['440']);
    expect(s.last('730')).toEqual({ status: 'queued' });
    expect(s.q.pending).toEqual(['440', '730']);
  });

  it('compte le téléchargement avec le réseau, sur le total « download » (pas la place réservée), puis passe au suivant', async () => {
    const s = setup();
    await s.q.enqueue(['440', '730']);
    s.log.push('[x] AppID 440 update started : download 0/15000, store 0/0, reuse 0/0, delta 0/0, stage 0/23000');
    s.log.push('[x] AppID 440 App update changed : Running Update,Downloading,Staging,');
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ status: 'downloading', phase: 'downloading', bytesDone: 0, bytesTotal: 15000 });
    s.io.net += 1800;
    s.advance(3000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ phase: 'downloading', bytesDone: 1800, bytesTotal: 15000, bytesPerSecond: 600 });
    // Une estimation ne dépasse jamais 99 %.
    s.io.net += 50_000;
    s.advance(3000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ bytesDone: 14850 });
    // Installation : octets écrits par Steam, sur le total « stage ».
    s.log.push('[x] AppID 440 App update changed : Running Update,Staging,');
    await s.q.tick();
    s.io.write += 2300;
    s.advance(3000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ phase: 'installing', bytesDone: 2300, bytesTotal: 23000 });
    s.log.push('[x] AppID 440 finished update, 1 mounted depots');
    await s.q.tick();
    expect(s.last('440')).toBeNull();
    expect(s.finished).toEqual(['440']);
    expect(s.triggered).toEqual(['440', '730']);
  });

  it('recale sur le manifeste quand Steam le réécrit', async () => {
    const s = setup();
    s.log.push('[x] AppID 440 update started : download 0/1000, store 0/0, reuse 0/0, delta 0/0, stage 0/2000');
    await s.q.tick();
    s.acf.set('440', { bytesDownloaded: 100, bytesToDownload: 1000, bytesStaged: 0, bytesToStage: 2000 });
    s.advance(6000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ bytesDone: 100, bytesTotal: 1000 });
    s.acf.set('440', { bytesDownloaded: 600, bytesToDownload: 1000, bytesStaged: 0, bytesToStage: 2000 });
    s.advance(6000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ bytesDone: 600 });
  });

  it('sans compteur réseau (Mac), estime avec le débit noté dans le journal', async () => {
    const s = setup({ io: false });
    s.log.push('[x] AppID 440 update started : download 0/100000000, store 0/0, reuse 0/0, delta 0/0, stage 0/0');
    s.log.push('[x] AppID 440 App update changed : Running Update,Downloading,');
    s.log.push('[x] Current download rate: 8.000 Mbps');
    await s.q.tick();
    s.advance(2000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ bytesDone: 2_000_000, bytesTotal: 100_000_000, bytesPerSecond: 1_000_000 });
  });

  it("essaie install, puis validate si Steam ne réagit pas en 20 s (A4)", async () => {
    const s = setup();
    await s.q.enqueue(['440', '730']);
    s.advance(21_000);
    await s.q.tick();
    expect(s.triggered).toEqual(['440', 'validate:440']);
    // 730 : Steam réagit à install, pas de repli.
    s.log.push('[x] AppID 440 finished update, 1 mounted depots');
    await s.q.tick();
    s.log.push('[x] AppID 730 state changed : Update Required,Fully Installed,Update Queued,Update Running,');
    s.advance(29_000);
    await s.q.tick();
    expect(s.triggered).toEqual(['440', 'validate:440', '730']);
  });

  it("installation préparée par ArcadeX : aucune commande, repli validate seulement après le délai de grâce", async () => {
    const s = setup();
    await s.q.enqueue(['201270'], { noTrigger: true, graceMs: 90_000 });
    expect(s.triggered).toEqual([]);
    expect(s.last('201270')).toMatchObject({ status: 'downloading', phase: 'preallocating' });
    s.advance(60_000);
    await s.q.tick();
    expect(s.triggered).toEqual([]);
    s.advance(31_000);
    await s.q.tick();
    expect(s.triggered).toEqual(['validate:201270']);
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

  it('suit ce que Steam fait de lui-même (pause comprise), puis le signale terminé', async () => {
    const s = setup();
    // Une ligne de file d'attente seule ne suffit pas (Steam retarde souvent les mises à jour).
    s.log.push('[x] AppID 730 state changed : Update Required,Update Queued,');
    await s.q.tick();
    expect(s.q.tracked).toEqual([]);
    s.log.push('[x] AppID 730 update started : download 0/100, store 0/0, reuse 0/0, delta 0/0, stage 0/0');
    s.log.push('[x] AppID 730 App update changed : Running Update,Downloading,');
    await s.q.tick();
    s.io.net += 25;
    s.advance(3000);
    await s.q.tick();
    expect(s.q.tracked).toEqual(['730']);
    expect(s.q.pending).toEqual([]);
    expect(s.last('730')).toMatchObject({ status: 'downloading', phase: 'downloading', bytesDone: 25, bytesTotal: 100 });
    s.log.push('[x] AppID 730 scheduler finished : staying in schedule (result Suspended, state 0xe)');
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ status: 'paused', bytesDone: 25, bytesTotal: 100 });
    s.log.push('[x] AppID 730 App update changed : Running Update,Downloading,');
    s.log.push('[x] AppID 730 finished update, 1 mounted depots');
    await s.q.tick();
    expect(s.finished).toEqual(['730']);
    expect(s.last('730')).toBeNull();
    expect(s.q.tracked).toEqual([]);
  });

  it("garde la taille annoncée dans l'historique pour une mise à jour déjà commencée (adopt)", async () => {
    const s = setup();
    s.log.push(
      '[x] AppID 440 update started : download 0/5000, store 0/0, reuse 0/0, delta 0/0, stage 0/0',
      '[x] AppID 570 update started : download 0/999, store 0/0, reuse 0/0, delta 0/0, stage 0/0',
      '[x] AppID 570 finished update, 1 mounted depots',
    );
    const q = new SteamUpdateQueue({
      trigger: async () => undefined,
      readLog: async () => s.log.splice(0),
      isUpToDate: async () => false,
      onState: (id, st) => void s.states.push([id, st]),
    });
    await q.tick(); // l'historique ne crée aucune entrée
    expect(q.tracked).toEqual([]);
    q.adopt('440', 'downloading');
    await q.tick();
    expect(s.last('440')).toMatchObject({ bytesDone: 0, bytesTotal: 5000 });
  });

  it('estime la vérification des fichiers avec les octets lus par Steam', async () => {
    const s = setup();
    s.log.push('[x] AppID 730 App update changed : Running Update,Validating,');
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ phase: 'verifying', bytesDone: 0, bytesTotal: 1_000_000 });
    s.advance(1_000);
    s.io.read += 490_000; // trop tôt : pas de nouvelle mesure
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ bytesDone: 0 });
    s.advance(3_000);
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ phase: 'verifying', bytesDone: 490_000, bytesPerSecond: expect.any(Number) });
    s.advance(3_000);
    s.io.read += 5_000_000; // jamais 100 % avant la fin
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ bytesDone: 990_000 });
  });
});
