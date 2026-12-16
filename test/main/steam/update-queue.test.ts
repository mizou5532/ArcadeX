import { mkdtemp, writeFile, appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { UpdateState } from '@shared/types';
import type { CefDownloadsSnapshot, SteamCefBridgeLike } from '../../../src/main/steam/cef-bridge';
import { ContentLogTail, parseContentLogLine } from '../../../src/main/steam/content-log';
import { SteamUpdateQueue, verifyCefProgress, type AcfProgress, type SteamIo } from '../../../src/main/steam/update-queue';

describe('parseContentLogLine', () => {
  it('lit les lignes réelles du journal de Steam', () => {
    expect(
      parseContentLogLine('[2026-11-28 20:04:03] AppID 2767030 update started : download 0/7808203632, store 0/0, reuse 0/873616935, delta 0/282906317, stage 0/9218422494 '),
    ).toEqual({ kind: 'started', appId: '2767030', download: 7808203632, stage: 9218422494 });
    expect(
      parseContentLogLine('[2026-11-28 20:04:03] AppID 2767030 update started : download 120/7808203632, store 0/0, stage 50/9218422494 '),
    ).toEqual({ kind: 'started', appId: '2767030', download: 7808203632, stage: 9218422494, downloadDone: 120, stageDone: 50 });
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

  it('distingue strictement Update Running de Update delayed / Update Queued et détecte les erreurs / redémarrages', () => {
    expect(parseContentLogLine('[x] AppID 960090 scheduler update : Update delayed for 24500 seconds')).toEqual({ kind: 'delayed', appId: '960090' });
    expect(parseContentLogLine('[x] AppID 960090 state changed : Update Required,Fully Installed,Update Queued,')).toEqual({ kind: 'delayed', appId: '960090' });
    expect(parseContentLogLine('[x] AppID 960090 state changed : Update Required,Fully Installed,Update Queued,Update Running,')).toEqual({ kind: 'activity', appId: '960090' });
    expect(parseContentLogLine('[x] AppID 960090 update canceled : Disabled (Suspended)')).toEqual({ kind: 'suspended', appId: '960090', reason: 'disabled' });
    expect(parseContentLogLine('[x] AppID 960090 update canceled : Priority (Suspended)')).toEqual({ kind: 'suspended', appId: '960090', reason: 'priority' });
    expect(parseContentLogLine('[x] AppID 960090 update canceled : Disk Full')).toEqual({ kind: 'error', appId: '960090', reason: 'Disk Full' });
    expect(parseContentLogLine('[x] AppID 960090 scheduler finished : removed from schedule (result No Connection, state 0xc)')).toEqual({ kind: 'error', appId: '960090', reason: 'No Connection' });
    expect(parseContentLogLine('[x] Client version: 1732900000')).toEqual({ kind: 'client_restart' });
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

function setup(
  opts: {
    upToDate?: boolean;
    io?: boolean;
    cef?: SteamCefBridgeLike;
    cefMarker?: boolean;
    isGameRunning?: () => Promise<boolean>;
    appAutoUpdateBehavior?: (appId: string) => Promise<number | null>;
  } = {},
) {
  let t = 1_700_000_000_000;
  const log: string[] = [];
  const io: Required<SteamIo> = { read: 1_000, write: 1_000, net: 1_000 };
  const acf = new Map<string, AcfProgress>();
  const triggered: string[] = [];
  const finished: string[] = [];
  const states: Array<[string, UpdateState | null]> = [];
  const q = new SteamUpdateQueue({
    trigger: async (id, how) => void triggered.push(`${how}:${id}`),
    readLog: async () => log.splice(0),
    isUpToDate: async () => opts.upToDate ?? false,
    onState: (id, st) => void states.push([id, st]),
    onFinished: (id) => void finished.push(id),
    ...(opts.io === false ? {} : { steamIo: async () => ({ ...io }) }),
    ...(opts.cef ? { cef: opts.cef } : {}),
    ...(opts.cefMarker !== undefined ? { cefMarkerPresent: async () => opts.cefMarker! } : {}),
    ...(opts.isGameRunning ? { isGameRunning: opts.isGameRunning } : {}),
    ...(opts.appAutoUpdateBehavior ? { appAutoUpdateBehavior: opts.appAutoUpdateBehavior } : {}),
    sleep: async () => undefined,
    verifyPollMs: 0,
    appProgress: async (id) => acf.get(id) ?? null,
    installedSize: async () => 1_000_000,
    now: () => t,
  });
  const last = (id: string) => [...states].reverse().find(([i]) => i === id)?.[1];
  return { q, log, io, acf, triggered, finished, states, last, advance: (ms: number) => (t += ms) };
}

describe('SteamUpdateQueue — mode standard (repli fiable)', () => {
  it("n'envoie JAMAIS validate tout seul : propose la vérification des fichiers, envoyée seulement sur clic", async () => {
    const s = setup();
    const res = await s.q.enqueue(['440', '730']);
    expect(s.triggered).toEqual([]);
    expect(res.map((r) => r.status)).toEqual(['needs-verify', 'needs-verify']);
    expect(s.last('440')).toMatchObject({ status: 'available', verifyNeeded: true, error: 'En mode standard, ArcadeX ne peut lancer cette mise à jour qu’en faisant vérifier les fichiers du jeu par Steam' });
    expect(s.q.pending).toEqual([]);

    // Clic « Vérifier les fichiers du jeu (long) » : un seul ordre, pour ce jeu-là.
    expect(await s.q.verify('440')).toMatchObject({ status: 'verify-sent' });
    expect(s.triggered).toEqual(['validate:440']);
    expect(s.last('440')).toMatchObject({ status: 'downloading', phase: 'starting' });
    expect(s.last('440')?.bytesTotal).toBeUndefined();
    expect(s.q.pending).toEqual(['440']);
    // Double clic : rien n'est renvoyé.
    expect(await s.q.verify('440')).toMatchObject({ status: 'verify-sent' });
    expect(s.triggered).toEqual(['validate:440']);
  });
  it('compte le téléchargement + disque + pic + ETA + sparkline, sans jamais lancer le suivant tout seul', async () => {
    const s = setup();
    await s.q.enqueue(['440', '730']);
    await s.q.verify('440');
    s.log.push('[x] AppID 440 update started : download 0/15000, store 0/0, reuse 0/0, delta 0/0, stage 0/23000');
    s.log.push('[x] AppID 440 App update changed : Running Update,Downloading,Staging,');
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ status: 'downloading', phase: 'downloading', bytesDone: 0, bytesTotal: 15000 });

    s.io.net += 1800;
    s.io.write += 900;
    s.advance(3000);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({
      phase: 'downloading',
      bytesDone: 1800,
      bytesTotal: 15000,
      bytesPerSecond: 600,
      peakBytesPerSecond: 600,
      diskBytesPerSecond: 300,
      etaSeconds: 22,
      stagedBytes: 900,
      stageTotal: 23000,
    });
    const mon = s.q.getMonitorState();
    expect(mon.mode).toBe('fallback');
    expect(mon.networkBytesPerSecond).toBe(600);
    expect(mon.peakNetworkBytesPerSecond).toBe(600);
    expect(mon.diskBytesPerSecond).toBe(300);
    expect(mon.sessionDownloadedBytes).toBe(1800);
    expect(mon.history.length).toBeGreaterThanOrEqual(1);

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
    expect(s.last('440')).toMatchObject({ phase: 'installing', bytesDone: 3200, bytesTotal: 23000 });

    // Fin de 440 : 730 n'est PAS déclenché dans le même tick (délai de stabilisation 1,5 s).
    s.log.push('[x] AppID 440 finished update, 1 mounted depots');
    await s.q.tick();
    expect(s.last('440')).toBeNull();
    expect(s.finished).toEqual(['440']);
    expect(s.triggered).toEqual(['validate:440']);

    // Après 1,5 s, 730 n'est PAS lancé tout seul : une commande Steam ferait apparaître sa fenêtre sans clic.
    s.advance(1_600);
    await s.q.tick();
    expect(s.triggered).toEqual(['validate:440']);
    expect(s.last('730')).toMatchObject({ status: 'available', verifyNeeded: true });
    expect(s.q.pending).toEqual([]);
  });

  it('ne se laisse JAMAIS tromper par Update delayed / Update Queued, ne réessaie jamais tout seul et signale une erreur claire', async () => {
    const s = setup();
    await s.q.enqueue(['960090', '2767030']);
    await s.q.verify('960090');
    expect(s.triggered).toEqual(['validate:960090']);

    // Steam reporte le jeu (exactement le bug observé sur Bloons TD 6 !) : ce n'est pas un démarrage.
    s.log.push('[x] AppID 960090 scheduler update : Update delayed for 25200 seconds');
    s.log.push('[x] AppID 960090 state changed : Update Required,Fully Installed,Update Queued,');
    s.advance(5_000);
    await s.q.tick();
    expect(s.last('960090')?.phase).toBe('starting');

    // +30 s : toujours muet -> erreur explicite, sans aucun réessai automatique (pas de fenêtre Steam).
    s.advance(26_000);
    await s.q.tick();
    expect(s.triggered).toEqual(['validate:960090']);
    expect(s.last('960090')).toMatchObject({ status: 'paused', error: "Steam n'a pas démarré la mise à jour" });

    // L'autre jeu attend toujours un clic : aucune commande envoyée.
    s.advance(1_600);
    await s.q.tick();
    expect(s.triggered).toEqual(['validate:960090']);
    expect(s.last('2767030')).toMatchObject({ status: 'available', verifyNeeded: true });
  });
  it("les tâches périodiques n'envoient JAMAIS de commande Steam (fenêtre Steam qui apparaît puis disparaît)", async () => {
    const s = setup();
    // Un seul clic sur « Vérifier les fichiers » : un seul ordre envoyé.
    await s.q.enqueue(['10', '20', '30']);
    await s.q.enqueue(['50'], { noTrigger: true, graceMs: 90_000 });
    await s.q.verify('10');
    expect(s.triggered).toEqual(['validate:10']);
    // Des heures de sondage régulier : réessais, abandon, jeu suivant, pause/reprise autour d'une partie.
    for (let i = 0; i < 2_400; i++) {
      s.advance(1_500);
      await s.q.tick();
      if (i === 100) s.q.pause();
      if (i === 200) await s.q.resume();
    }
    s.log.push('[x] AppID 40 update started : download 0/100, store 0/0, reuse 0/0, delta 0/0, stage 0/0');
    s.log.push('[x] AppID 40 finished update, 1 mounted depots');
    for (let i = 0; i < 100; i++) {
      s.advance(10 * 60_000);
      await s.q.tick();
    }
    expect(s.triggered).toEqual(['validate:10']);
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

  it("installation préparée par ArcadeX : aucune commande, même après le délai de grâce (erreur claire à la place)", async () => {
    const s = setup();
    await s.q.enqueue(['201270'], { noTrigger: true, graceMs: 90_000 });
    expect(s.triggered).toEqual([]);
    expect(s.last('201270')).toMatchObject({ status: 'downloading', phase: 'preallocating' });
    s.advance(60_000);
    await s.q.tick();
    expect(s.triggered).toEqual([]);
    s.advance(31_000);
    await s.q.tick();
    expect(s.triggered).toEqual([]);
    expect(s.last('201270')).toMatchObject({ status: 'paused', error: "Steam n'a pas démarré la mise à jour" });
  });

  it("n'est pas trompé par les lignes d'un autre jeu", async () => {
    const s = setup();
    await s.q.verify('440');
    s.log.push('[x] AppID 228980 scheduler finished : removed from schedule (result No Error, state 0xc)');
    await s.q.tick();
    expect(s.q.pending).toEqual(['440']);
  });

  it('termine un jeu silencieux dont le manifeste est déjà à jour', async () => {
    const s = setup({ upToDate: true });
    await s.q.verify('440');
    s.advance(5_000);
    await s.q.tick();
    expect(s.q.pending).toEqual(['440']);
    s.advance(16_000);
    await s.q.tick();
    expect(s.q.pending).toEqual([]);
    expect(s.last('440')).toBeNull();
  });

  it("signale l'échec de l'envoi de la vérification sans rien relancer, et retire un jeu en attente", async () => {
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
    expect(await q.verify('1')).toMatchObject({ status: 'refused' });
    expect(s.last('1')).toMatchObject({ status: 'available', verifyNeeded: true });
    expect(s.triggered).toEqual([]);
    await q.enqueue(['2', '3'], { noTrigger: true });
    expect(q.pending).toEqual(['2', '3']);
    await q.remove('3');
    expect(q.pending).toEqual(['2']);
    expect(s.last('3')).toBeNull();
    expect(s.triggered).toEqual([]);
  });
  it('pendant un jeu : refuse la vérification avec « En attente : un jeu est en cours », et ne relance rien à la fin (n° 89)', async () => {
    const s = setup();
    s.q.pause();
    expect(s.q.isPaused).toBe(true);
    const res = await s.q.enqueue(['10', '20']);
    expect(res.map((r) => r.status)).toEqual(['refused-game-running', 'refused-game-running']);
    expect(s.last('10')).toMatchObject({ status: 'available', error: 'En attente : un jeu est en cours' });
    expect(s.last('10')?.verifyNeeded).toBeUndefined();
    // Même sur clic : pas de vérification des fichiers pendant une partie.
    expect(await s.q.verify('10')).toMatchObject({ status: 'refused-game-running', error: 'En attente : un jeu est en cours' });
    expect(s.triggered).toEqual([]);

    // Fin de partie : rien n'est envoyé à Steam tout seul (sa fenêtre apparaîtrait sans clic).
    await s.q.resume();
    expect(s.q.isPaused).toBe(false);
    expect(s.triggered).toEqual([]);
  });

  it('refuse la vérification si un jeu tourne, si Steam est en pause ou si le jeu se met à jour seulement au lancement', async () => {
    let running = true;
    let behavior: number | null = 0;
    const s = setup({ isGameRunning: async () => running, appAutoUpdateBehavior: async () => behavior });
    expect(await s.q.verify('10')).toMatchObject({ status: 'refused-game-running', error: 'En attente : un jeu est en cours' });
    running = false;
    behavior = 1;
    expect(await s.q.verify('10')).toMatchObject({ status: 'refused-only-on-launch' });
    expect(s.last('10')).toMatchObject({ status: 'available' });
    expect(s.triggered).toEqual([]);
    behavior = 0;
    expect(await s.q.verify('10')).toMatchObject({ status: 'verify-sent' });
    expect(s.triggered).toEqual(['validate:10']);
  });
  it('permet pause individuelle, priorisation, réorganisation et reprise en mode standard, sans aucune commande Steam', async () => {
    const s = setup();
    await s.q.enqueue(['10', '20', '30'], { noTrigger: true, graceMs: 90_000 });
    expect(s.q.pending).toEqual(['10', '20', '30']);

    // Met 20 en pause individuellement : 30 reste en file.
    await s.q.pauseGame('20');
    expect(s.last('20')?.status).toBe('paused');

    // Déplace 30 vers le haut (avant 20).
    await s.q.move('30', 'up');
    expect(s.q.pending).toEqual(['10', '30', '20']);

    // Priorise 30 : il passe en tête de la file sans déloger le jeu suivi ni rien envoyer à Steam.
    await s.q.prioritize('30');
    expect(s.q.pending).toEqual(['10', '30', '20']);
    await s.q.prioritize('20');
    expect(s.q.pending).toEqual(['10', '20', '30']);
    expect(s.last('10')?.status).toBe('downloading');

    // Un jeu hors file : la priorisation propose la vérification (sur clic) au lieu de l'envoyer.
    await s.q.prioritize('40');
    expect(s.last('40')).toMatchObject({ status: 'available', verifyNeeded: true });

    // Reprend 20 : il repasse en file.
    await s.q.resumeGame('20');
    expect(s.last('20')?.status).toBe('queued');
    expect(s.triggered).toEqual([]);
  });
  it('suit ce que Steam fait de lui-même (pause et erreur comprises), puis le signale terminé', async () => {
    const s = setup();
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
    s.log.push('[x] AppID 730 update canceled : Disk Full');
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ status: 'paused', error: 'Espace disque insuffisant' });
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
    await q.tick();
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
    s.io.read += 490_000;
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ bytesDone: 0 });
    s.advance(3_000);
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ phase: 'verifying', bytesDone: 490_000, bytesPerSecond: expect.any(Number) });
    s.advance(3_000);
    s.io.read += 5_000_000;
    await s.q.tick();
    expect(s.last('730')).toMatchObject({ bytesDone: 990_000 });
  });
});

describe('SteamUpdateQueue — mode contrôle direct Steam (CEF)', () => {
  function mockCef(initial: CefDownloadsSnapshot | null) {
    let snap = initial;
    const cef: SteamCefBridgeLike & { setSnap: (s: CefDownloadsSnapshot | null) => void } = {
      get isConnected() {
        return snap !== null;
      },
      setSnap(s) {
        snap = s;
      },
      poll: vi.fn(async () => snap),
      dispatchStartUpdate: vi.fn(async () => true),
      dispatchQueueUpdate: vi.fn(async () => true),
      pauseApp: vi.fn(async () => true),
      resumeApp: vi.fn(async () => true),
      prioritizeApp: vi.fn(async () => true),
      moveUp: vi.fn(async () => true),
      moveDown: vi.fn(async () => true),
      removeFromQueue: vi.fn(async () => true),
      setAllPaused: vi.fn(async () => true),
      setThrottlingSuspended: vi.fn(async () => true),
      setLaunchOnComplete: vi.fn(async () => true),
      dispose: vi.fn(),
    };
    return cef;
  }

  it('prend la main automatiquement en mode CEF, diffuse toutes les stats exactes et pilote la file', async () => {
    const cef = mockCef({
      overview: {
        update_appid: 960090,
        update_bytes_downloaded: 400_000_000,
        update_bytes_to_download: 1_300_000_000,
        update_bytes_staged: 250_000_000,
        update_bytes_to_stage: 1_500_000_000,
        update_network_bytes_per_second: 50_000_000,
        update_peak_network_bytes_per_second: 72_000_000,
        update_disc_bytes_per_second: 95_000_000,
        update_seconds_remaining: 18,
        update_state: 'Downloading',
        paused: false,
        throttling_suspended: false,
        lan_peer_hostname: 'GAMING-PC',
      },
      items: [
        { appid: 960090, active: true, downloaded_bytes: 400_000_000, total_bytes: 1_300_000_000, queue_index: 0, launch_on_completion: true },
        { appid: 2767030, active: false, downloaded_bytes: 0, total_bytes: 2_800_000_000, queue_index: 1 },
        { appid: 440, active: false, deferred_time: 1_796_000_000, total_bytes: 500_000_000, queue_index: -1 },
      ],
      methods: ['QueueAppUpdate', 'SetQueueIndex'],
    });
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();

    expect(s.q.isCefConnected).toBe(true);
    expect(s.last('960090')).toMatchObject({
      status: 'downloading',
      phase: 'downloading',
      source: 'cef',
      bytesDone: 400_000_000,
      bytesTotal: 1_300_000_000,
      stagedBytes: 250_000_000,
      stageTotal: 1_500_000_000,
      bytesPerSecond: 50_000_000,
      peakBytesPerSecond: 72_000_000,
      diskBytesPerSecond: 95_000_000,
      etaSeconds: 18,
      launchOnComplete: true,
      lanPeer: 'GAMING-PC',
      queuePosition: 0,
    });
    expect(s.last('2767030')).toMatchObject({ status: 'queued', source: 'cef', queuePosition: 1, bytesTotal: 2_800_000_000 });
    expect(s.last('440')).toMatchObject({ status: 'available', source: 'cef', bytesTotal: 500_000_000, scheduledAt: expect.any(String) });

    const mon = s.q.getMonitorState();
    expect(mon).toMatchObject({
      mode: 'cef',
      cefMarkerPresent: true,
      activeGameId: 'steam:960090',
      networkBytesPerSecond: 50_000_000,
      peakNetworkBytesPerSecond: 72_000_000,
      diskBytesPerSecond: 95_000_000,
    });

    // Actions pilotées directement dans Steam :
    await s.q.pauseGame('960090'); // 2767030 est en file -> onlyActive = false -> RemoveFromDownloadList
    expect(cef.pauseApp).toHaveBeenCalledWith('960090', false);
    await s.q.prioritize('2767030');
    expect(cef.prioritizeApp).toHaveBeenCalledWith('2767030');
    await s.q.move('2767030', 'up');
    expect(cef.moveUp).toHaveBeenCalledWith('2767030');
    await s.q.move('2767030', 'down');
    expect(cef.moveDown).toHaveBeenCalledWith('2767030');
    await s.q.setThrottling(true);
    expect(cef.setThrottlingSuspended).toHaveBeenCalledWith(true);
    await s.q.setLaunchOnComplete('960090');
    expect(cef.setLaunchOnComplete).toHaveBeenCalledWith('960090');
    await s.q.pauseAll();
    expect(cef.setAllPaused).toHaveBeenCalledWith(true);
    await s.q.resumeAll();
    expect(cef.setAllPaused).toHaveBeenCalledWith(false);

    // Enqueue de 440 : Steam le sort de la planification (deferred_time: 0, queue_index: 2) → confirmé !
    (cef.dispatchQueueUpdate as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
      cef.setSnap({
        overview: { update_appid: 960090, update_state: 'Downloading', update_network_bytes_per_second: 50_000_000 },
        items: [
          { appid: 960090, active: true, downloaded_bytes: 400_000_000, total_bytes: 1_300_000_000, queue_index: 0 },
          { appid: 2767030, active: false, downloaded_bytes: 0, total_bytes: 2_800_000_000, queue_index: 1 },
          { appid: 440, active: false, deferred_time: 0, total_bytes: 500_000_000, queue_index: 2 },
        ],
        methods: ['QueueAppUpdate', 'SetQueueIndex'],
      });
      return true;
    });
    const res = await s.q.enqueue(['440']);
    expect(cef.dispatchQueueUpdate).toHaveBeenCalledWith('440');
    expect(res).toEqual([{ gameId: 'steam:440', status: 'queued-verified', tier: 1 }]);
    expect(s.last('440')).toMatchObject({ status: 'queued', source: 'cef', queuePosition: 2 });

    // Fin de 960090 dans CEF -> déclenche onFinished !
    cef.setSnap({
      overview: { update_appid: 2767030, update_state: 'Downloading', update_network_bytes_per_second: 30_000_000 },
      items: [
        { appid: 960090, completed: true },
        { appid: 2767030, active: true, downloaded_bytes: 100, total_bytes: 2_800_000_000, queue_index: 0 },
      ],
      methods: [],
    });
    s.advance(1_500);
    await s.q.tick();
    expect(s.finished).toEqual(['960090']);
    expect(s.last('960090')).toBeNull();

    // Une seule lecture ratée (Steam occupé) ne fait pas basculer (C5)…
    cef.setSnap(null);
    s.advance(1_500);
    await s.q.tick();
    expect(s.q.isCefConnected).toBe(true);
    // … deux d'affilée : bascule sans erreur vers le mode standard.
    s.advance(1_500);
    await s.q.tick();
    expect(s.q.isCefConnected).toBe(false);
    expect(s.q.getMonitorState().mode).toBe('fallback');
  });

  it('§4.4.1 — refus persistant : ne déclare jamais downloading, tente les 2 échelons CEF, n’envoie JAMAIS validate tout seul et propose la vérification au clic', async () => {
    const deferredSnap: CefDownloadsSnapshot = {
      overview: { paused: false, update_network_bytes_per_second: 0 },
      items: [{ appid: 440, active: false, deferred_time: 1_796_000_000, total_bytes: 500_000_000, queue_index: -1 }],
      methods: ['QueueAppUpdate', 'ResumeAppUpdate', 'SetQueueIndex', 'EnableAllDownloads'],
    };
    const cef = mockCef(deferredSnap);
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();
    s.states.length = 0;

    // Même si dispatchStartUpdate et prioritizeApp retournent `true`, Steam garde 440 planifié.
    const results = await s.q.enqueue(['440']);

    expect(cef.dispatchStartUpdate).toHaveBeenCalledWith('440');
    expect(cef.prioritizeApp).toHaveBeenCalledWith('440');
    expect(s.triggered).toEqual([]);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      gameId: 'steam:440',
      status: 'needs-verify',
      tier: 3,
      error: expect.stringMatching(/gardé cette mise à jour en planification/),
    });

    // Jamais d'état `downloading` émis pour 440 pendant ni après le refus !
    const states440 = s.states.filter(([id]) => id === '440').map(([, st]) => st);
    expect(states440.some((st) => st?.status === 'downloading')).toBe(false);
    expect(s.q.has('440')).toBe(false);
    expect(s.last('440')).toMatchObject({
      status: 'available',
      source: 'cef',
      scheduledAt: expect.any(String),
      verifyNeeded: true,
      error: expect.stringMatching(/gardé cette mise à jour en planification/),
    });

    // S9 (tenue dans le temps) : un tick ultérieur ne fait ni réessai silencieux ni effacement de l'erreur.
    for (let k = 0; k < 40; k++) {
      s.advance(10_000);
      await s.q.tick();
    }
    expect(s.triggered).toEqual([]);
    expect(s.last('440')).toMatchObject({
      status: 'available',
      verifyNeeded: true,
      error: expect.stringMatching(/gardé cette mise à jour en planification/),
    });

    // Seul le clic « Vérifier les fichiers du jeu (long) » envoie validate.
    expect(await s.q.verify('440')).toMatchObject({ status: 'verify-sent' });
    expect(s.triggered).toEqual(['validate:440']);
  });

  it('§4.4.2 — démarrage différé : confirme uniquement à partir du 2e sondage quand l’item quitte l’état planifié', async () => {
    const deferredSnap: CefDownloadsSnapshot = {
      overview: { paused: false },
      items: [{ appid: 440, active: false, deferred_time: 1_796_000_000, total_bytes: 500_000_000, queue_index: -1 }],
      methods: ['QueueAppUpdate'],
    };
    const queuedSnap: CefDownloadsSnapshot = {
      overview: { paused: false },
      items: [{ appid: 440, active: false, deferred_time: 0, total_bytes: 500_000_000, queue_index: 0 }],
      methods: ['QueueAppUpdate'],
    };
    const cef = mockCef(deferredSnap);
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();

    let pollCount = 0;
    (cef.poll as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      pollCount += 1;
      return pollCount >= 2 ? queuedSnap : deferredSnap;
    });

    const results = await s.q.enqueue(['440']);
    expect(pollCount).toBe(2);
    expect(results).toEqual([{ gameId: 'steam:440', status: 'queued-verified', tier: 1 }]);
    expect(cef.prioritizeApp).not.toHaveBeenCalled();
    expect(s.triggered).toEqual([]);
    expect(s.last('440')).toMatchObject({ status: 'queued', source: 'cef', queuePosition: 0 });
  });

  it('§4.4.3 — échelon 2 : l’item ne bouge qu’après prioritizeApp (ordre des appels + confirmation)', async () => {
    const deferredSnap: CefDownloadsSnapshot = {
      overview: { paused: false },
      items: [{ appid: 440, active: false, deferred_time: 1_796_000_000, total_bytes: 500_000_000, queue_index: -1 }],
      methods: ['QueueAppUpdate', 'SetQueueIndex', 'ResumeAppUpdate'],
    };
    const startedSnap: CefDownloadsSnapshot = {
      overview: { update_appid: 440, update_state: 'Downloading', update_network_bytes_per_second: 12_000_000, paused: false },
      items: [{ appid: 440, active: true, deferred_time: 0, downloaded_bytes: 2_000_000, total_bytes: 500_000_000, queue_index: 0 }],
      methods: ['QueueAppUpdate', 'SetQueueIndex', 'ResumeAppUpdate'],
    };
    const cef = mockCef(deferredSnap);
    const order: string[] = [];
    (cef.dispatchStartUpdate as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      order.push('tier1:dispatchStartUpdate');
      return true;
    });
    (cef.prioritizeApp as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      order.push('tier2:prioritizeApp');
      cef.setSnap(startedSnap);
      return true;
    });
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();

    const results = await s.q.enqueue(['440']);
    expect(order).toEqual(['tier1:dispatchStartUpdate', 'tier2:prioritizeApp']);
    expect(s.triggered).toEqual([]);
    expect(results).toEqual([{ gameId: 'steam:440', status: 'started', tier: 2 }]);
    expect(s.last('440')).toMatchObject({ status: 'downloading', source: 'cef', bytesPerSecond: 12_000_000 });
  });

  it('vérification sur clic (mode CEF) : suit content_log `update started` et ignore `Update delayed`', async () => {
    const deferredSnap: CefDownloadsSnapshot = {
      overview: { paused: false },
      items: [{ appid: 440, active: false, deferred_time: 1_796_000_000, total_bytes: 500_000_000, queue_index: -1 }],
      methods: ['QueueAppUpdate'],
    };
    const cef = mockCef(deferredSnap);
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();

    const refused = await s.q.enqueue(['440']);
    expect(refused[0].status).toBe('needs-verify');
    expect(s.triggered).toEqual([]);

    expect(await s.q.verify('440')).toMatchObject({ status: 'verify-sent' });
    expect(s.triggered).toEqual(['validate:440']);

    // Un `Update delayed` dans le journal ne doit JAMAIS compter comme un démarrage.
    s.log.push('[x] AppID 440 scheduler update : Update delayed for 24500 seconds');
    s.advance(1_500);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ status: 'downloading', phase: 'starting' });

    s.log.push('[x] AppID 440 update started : download 0/500000000, stage 0/500000000');
    s.advance(1_500);
    await s.q.tick();
    expect(s.last('440')).toMatchObject({ status: 'downloading', source: 'log', bytesTotal: 500_000_000 });
    expect(s.triggered).toEqual(['validate:440']);
  });

  it('C5 — une lecture CEF ratée pendant la vérification ne bascule pas : il en faut deux d’affilée', async () => {
    const startedSnap: CefDownloadsSnapshot = {
      overview: { update_appid: 440, update_state: 'Downloading', update_network_bytes_per_second: 12_000_000, paused: false },
      items: [{ appid: 440, active: true, deferred_time: 0, downloaded_bytes: 2_000_000, total_bytes: 500_000_000, queue_index: 0 }],
      methods: ['QueueAppUpdate'],
    };
    const cef = mockCef({ overview: { paused: false }, items: [], methods: ['QueueAppUpdate'] });
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();
    let calls = 0;
    (cef.poll as ReturnType<typeof vi.fn>).mockImplementation(async () => (++calls === 1 ? null : startedSnap));
    const res = await s.q.enqueue(['440']);
    expect(res).toEqual([{ gameId: 'steam:440', status: 'started', tier: 1 }]);
    expect(s.q.isCefConnected).toBe(true);
    expect(s.triggered).toEqual([]);
  });
  it('nomme les causes de refus (pause globale, jeu en cours, seulement au lancement) et dégrade si CEF se déconnecte', async () => {
    // 1) Pause globale dans Steam (S3)
    const pausedCef = mockCef({
      overview: { paused: true, update_appid: 440 },
      items: [{ appid: 440, active: true, paused: true, deferred_time: 0, queue_index: 0 }],
      methods: ['EnableAllDownloads'],
    });
    const sPaused = setup({ cef: pausedCef, cefMarker: true });
    await sPaused.q.tick();
    const rPaused = await sPaused.q.enqueue(['440']);
    expect(rPaused[0]).toMatchObject({ status: 'refused-paused', error: 'Téléchargements en pause dans Steam' });

    // 2) Jeu en cours d'exécution (RC-5.4)
    const deferredSnap: CefDownloadsSnapshot = {
      overview: { paused: false },
      items: [{ appid: 440, active: false, deferred_time: 1_796_000_000, queue_index: -1 }],
      methods: ['QueueAppUpdate'],
    };
    const sRun = setup({ cef: mockCef(deferredSnap), cefMarker: true, isGameRunning: async () => true });
    await sRun.q.tick();
    const rRun = await sRun.q.enqueue(['440']);
    expect(rRun[0]).toMatchObject({ status: 'refused-game-running', error: 'En attente : un jeu est en cours' });

    // 3) Réglage par jeu « Mettre à jour seulement au lancement » (S7)
    const sLaunchOnly = setup({ cef: mockCef(deferredSnap), cefMarker: true, appAutoUpdateBehavior: async () => 1 });
    await sLaunchOnly.q.tick();
    const rLaunchOnly = await sLaunchOnly.q.enqueue(['440']);
    expect(rLaunchOnly[0]).toMatchObject({
      status: 'refused-only-on-launch',
      error: 'Ce jeu est réglé « Mettre à jour seulement au lancement » dans Steam',
    });

    // 4) Perte CEF pendant la vérification → bascule vers le moteur standard (RC-5.5)
    const flakyCef = mockCef(deferredSnap);
    const sFlaky = setup({ cef: flakyCef, cefMarker: true });
    await sFlaky.q.tick();
    flakyCef.setSnap(null);
    const rLost = await sFlaky.q.enqueue(['440']);
    expect(rLost[0]).toMatchObject({ gameId: 'steam:440', status: 'cef-lost', tier: 3 });
    expect(sFlaky.q.isCefConnected).toBe(false);
    // Bascule automatique : aucune commande Steam envoyée toute seule (pas de fenêtre Steam sans clic).
    expect(sFlaky.triggered).toEqual([]);
    expect(sFlaky.last('440')).toMatchObject({ status: 'available', verifyNeeded: true, error: "Steam n'a pas démarré la mise à jour" });
  });

  it('#7 — reprendre ou prioriser un jeu ne relance que lui ; la pause globale faite par ArcadeX pour ce jeu seul est défaite à sa reprise', async () => {
    const cef = mockCef({
      overview: { update_appid: 440, update_state: 'Downloading', paused: false },
      items: [{ appid: 440, active: true, deferred_time: 0, queue_index: 0, total_bytes: 100 }],
      methods: ['EnableAllDownloads'],
    });
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();

    // 440 est le seul actif : ArcadeX le met en pause via une pause globale de Steam…
    await s.q.pauseGame('440');
    expect(cef.pauseApp).toHaveBeenCalledWith('440', true);
    cef.setSnap({
      overview: { update_appid: 440, paused: true },
      items: [{ appid: 440, active: true, paused: true, deferred_time: 0, queue_index: 0, total_bytes: 100 }],
      methods: ['EnableAllDownloads'],
    });
    await s.q.tick();
    // … donc sa reprise défait cette pause-là.
    await s.q.resumeGame('440');
    expect(cef.resumeApp).toHaveBeenLastCalledWith('440', true);

    // Un autre jeu repris ou priorisé : jamais de réactivation globale.
    cef.setSnap({
      overview: { update_appid: 440, paused: false },
      items: [
        { appid: 440, active: true, deferred_time: 0, queue_index: 0, total_bytes: 100 },
        { appid: 730, active: false, paused: true, deferred_time: 0, queue_index: 1, total_bytes: 100 },
      ],
      methods: ['EnableAllDownloads'],
    });
    await s.q.tick();
    await s.q.resumeGame('730');
    expect(cef.resumeApp).toHaveBeenLastCalledWith('730', false);
    await s.q.resumeGame('440');
    expect(cef.resumeApp).toHaveBeenLastCalledWith('440', false);
    expect(cef.setAllPaused).not.toHaveBeenCalled();
  });

  it('#9 — une ancienne entrée « terminée » ou une entrée en file ne compte jamais comme lancée', async () => {
    // Entrée terminée d'une mise à jour précédente : pas une preuve de démarrage.
    expect(
      verifyCefProgress('440', {
        overview: { paused: false },
        items: [{ appid: 440, completed: true, active: false, queue_index: -1 }],
        methods: [],
      }),
    ).toBeNull();
    // En file derrière un autre jeu : « en file d'attente », pas « lancée ».
    expect(
      verifyCefProgress('440', {
        overview: { paused: false, update_appid: 730, update_network_bytes_per_second: 5_000 },
        items: [
          { appid: 730, active: true, queue_index: 0 },
          { appid: 440, active: false, deferred_time: 0, queue_index: 1 },
        ],
        methods: [],
      }),
    ).toBe('queued-verified');

    const cef = mockCef({ overview: { paused: false }, items: [{ appid: 440, completed: true, queue_index: -1 }], methods: ['QueueAppUpdate'] });
    const s = setup({ cef, cefMarker: true });
    await s.q.tick();
    const [res] = await s.q.enqueue(['440']);
    expect(res.status).not.toBe('started');
    expect(s.states.filter(([id]) => id === '440').some(([, st]) => st?.status === 'downloading')).toBe(false);
  });

  it('verifyCefProgress interdit toute confirmation tant que deferred_time > 0 et queue_index = -1 (ou pause)', () => {
    expect(
      verifyCefProgress('440', {
        overview: { paused: false },
        items: [{ appid: 440, active: false, deferred_time: 1_796_000_000, queue_index: -1 }],
        methods: [],
      }),
    ).toBeNull();
    expect(
      verifyCefProgress('440', {
        overview: { paused: true, update_appid: 440 },
        items: [{ appid: 440, active: true, queue_index: 0 }],
        methods: [],
      }),
    ).toBeNull();
    expect(
      verifyCefProgress('440', {
        overview: { paused: false },
        items: [{ appid: 440, active: false, deferred_time: 0, queue_index: 1 }],
        methods: [],
      }),
    ).toBe('queued-verified');
    expect(
      verifyCefProgress('440', {
        overview: { paused: false, update_appid: 440, update_network_bytes_per_second: 1000 },
        items: [{ appid: 440, active: true, deferred_time: 0, queue_index: 0 }],
        methods: [],
      }),
    ).toBe('started');
  });

  it('verifyCefProgress : un élément actif mais planifié (deferred, queue_index = -1) sans progression reste null', () => {
    // Actif selon l'item ET selon l'overview, mais planifié et sans aucun octet ni réseau : null.
    expect(
      verifyCefProgress('440', {
        overview: { paused: false, update_appid: 440, update_network_bytes_per_second: 0, update_bytes_downloaded: 500 },
        items: [{ appid: 440, active: true, deferred_time: 1_796_000_000, queue_index: -1, downloaded_bytes: 500 }],
        methods: [],
      }, 500),
    ).toBeNull();
    // Même élément, mais les octets ont réellement avancé depuis la référence : « lancé ».
    expect(
      verifyCefProgress('440', {
        overview: { paused: false, update_appid: 440, update_network_bytes_per_second: 0, update_bytes_downloaded: 500 },
        items: [{ appid: 440, active: true, deferred_time: 1_796_000_000, queue_index: -1, downloaded_bytes: 900 }],
        methods: [],
      }, 500),
    ).toBe('started');
  });
});
