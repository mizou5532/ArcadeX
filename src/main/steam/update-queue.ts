import type { UpdatePhase, UpdateState } from '@shared/types';
import { parseContentLogLine } from './content-log';

/**
 * Suivi des mises à jour et installations Steam.
 *
 * 1. File des mises à jour lancées depuis ArcadeX. Steam ne gère bien qu'une mise à jour demandée à
 *    la fois : chaque `steam://validate` envoyé suspend la précédente (constaté dans content_log.txt).
 *    ArcadeX envoie donc la suivante seulement quand Steam a fini la précédente.
 * 2. Suivi passif de tout ce que Steam fait de lui-même (mise à jour automatique, installation ou
 *    clic dans Steam) : dès que le journal en parle, la progression s'affiche aussi.
 *
 * Mesures (Steam n'expose aucune progression en direct ; on recoupe plusieurs sources) :
 *  - étape, tailles et fin : journal de Steam (`content_log.txt`) — « download » = données à
 *    télécharger (ce que Steam affiche en « Downloading data »), « stage » = fichiers à installer ;
 *  - téléchargement : octets reçus par le réseau depuis le début (Windows), sinon débit noté dans le
 *    journal × temps écoulé ;
 *  - installation : octets écrits par Steam depuis le début de l'étape (Windows) ;
 *  - vérification : octets lus par Steam rapportés à la taille du jeu ;
 *  - recalage : dès que Steam réécrit son manifeste (`BytesDownloaded`, `BytesStaged`), ses chiffres
 *    remplacent l'estimation.
 * La taille du dossier de téléchargement n'est PAS utilisée : Steam réserve d'avance la place de tous
 * les fichiers d'une installation, le dossier fait donc presque sa taille finale dès le début.
 * Une estimation ne dépasse jamais 99 % : seule la fin annoncée par Steam vaut 100 %.
 */
export interface SteamIo {
  /** Octets lus depuis le disque par Steam depuis son lancement. */
  read: number;
  /** Octets écrits sur le disque par Steam depuis son lancement. */
  write: number;
  /** Octets reçus par le réseau (toutes cartes) depuis le démarrage de l'ordinateur. */
  net?: number;
}

/** Progression notée par Steam dans le manifeste du jeu (pas réécrit en continu). */
export interface AcfProgress {
  bytesDownloaded: number;
  bytesToDownload: number;
  bytesStaged: number;
  bytesToStage: number;
}

export interface SteamQueueDeps {
  /**
   * Demande la mise à jour à Steam (discrètement). `install` d'abord (pas de vérification de tous les
   * fichiers) ; `validate` en repli si Steam ne réagit pas (vérifie tout le jeu puis met à jour).
   */
  trigger(appId: string, how: 'install' | 'validate'): Promise<void>;
  /**
   * Lignes du journal de Steam ajoutées depuis le dernier appel. Le premier appel peut rendre la fin
   * de l'historique : elle sert seulement à connaître la taille des mises à jour déjà commencées.
   */
  readLog(): Promise<string[]>;
  /** true si le manifeste du jeu ne signale plus de mise à jour. */
  isUpToDate(appId: string): Promise<boolean>;
  /** État affiché (null : rendre la main au manifeste ACF). */
  onState(appId: string, state: UpdateState | null): void;
  /** Une mise à jour suivie vient de se terminer (appelé juste avant `onState(appId, null)`). */
  onFinished?(appId: string): void;
  /** Steam commence vraiment le travail sur ce jeu (ligne « update started »). */
  onStarted?(appId: string): void;
  /** Compteurs d'entrées-sorties de Steam (null : inconnus, ex. Mac). */
  steamIo?(): Promise<SteamIo | null>;
  /** Progression notée dans le manifeste du jeu (null : pas de manifeste). */
  appProgress?(appId: string): Promise<AcfProgress | null>;
  /** Taille du jeu sur le disque (référence de la vérification des fichiers). */
  installedSize?(appId: string): Promise<number>;
  now?: () => number;
}

interface Tracked {
  appId: string;
  lastActivity: number;
  phase: UpdatePhase;
  /** Données à télécharger / fichiers à installer annoncés par Steam. */
  downloadTotal?: number;
  stageTotal?: number;
  /** Estimations en cours. */
  downloaded: number;
  staged: number;
  /** Débit lissé (octets/s) de l'étape en cours. */
  rate?: number;
  /** Dernière mesure appliquée à ce jeu. */
  lastT?: number;
  acf?: AcfProgress;
  acfAt?: number;
  /** Lancée par ArcadeX : commande envoyée ; `seen` : Steam a parlé du jeu dans son journal depuis. */
  how?: 'install' | 'validate';
  seen: boolean;
  /** Délai sans nouvelles avant le repli `validate` (plus long après un redémarrage de Steam). */
  grace: number;
  /** Steam a suspendu cette mise à jour (il la reprendra plus tard). */
  suspended?: boolean;
  /** Vérification des fichiers : lecture de Steam au début, taille du jeu, octets relus. */
  verify?: { base: number; total: number; done: number };
  lastUpToDateCheck?: number;
}

/** Sans nouvelle du jeu pendant ce délai, on vérifie le manifeste (rien à faire / déjà fini). */
const QUIET_CHECK_MS = 20_000;
/** Lecture des manifestes au plus une fois par ce délai et par jeu. */
const UP_TO_DATE_EVERY_MS = 10_000;
/** Au-delà, on abandonne ce jeu (Steam l'a peut-être mis en pause) et on passe au suivant. */
const STALL_MS = 15 * 60_000;
/** Mesure des entrées-sorties de Steam au plus une fois par ce délai (PowerShell). */
const IO_SAMPLE_MS = 3_000;
/** Lecture du manifeste du jeu suivi au plus une fois par ce délai. */
const ACF_SAMPLE_MS = 5_000;
/** Une estimation ne dépasse pas cette part du total. */
const MAX_ESTIMATE = 0.99;

const ACTIVE: ReadonlySet<UpdatePhase> = new Set<UpdatePhase>(['verifying', 'preallocating', 'downloading', 'installing']);

export class SteamUpdateQueue {
  private readonly waiting: string[] = [];
  /** Jeux mis en file dont Steam s'occupe déjà (installation préparée par ArcadeX) : pas de commande. */
  private readonly noTrigger = new Map<string, number>();
  private current: Tracked | null = null;
  /** Ce que Steam fait de lui-même (pas lancé par ArcadeX). */
  private readonly external = new Map<string, Tracked>();
  /** Tailles annoncées par la dernière ligne « update started » de chaque jeu. */
  private readonly knownTotals = new Map<string, { download?: number; stage?: number }>();
  /** Jeux abandonnés (sans nouvelles) : plus repris d'après le manifeste tant que Steam n'en reparle pas. */
  private readonly gaveUp = new Set<string>();
  private logRate: number | undefined;
  private io: (SteamIo & { t: number }) | null = null;
  private ioTriedAt = Number.NEGATIVE_INFINITY;
  private ioOk = false;
  private busy = false;
  private paused = false;
  private readonly ready: Promise<void>;

  constructor(private readonly deps: SteamQueueDeps) {
    // Fin de l'historique du journal : tailles des mises à jour déjà commencées (rien n'est affiché).
    this.ready = deps
      .readLog()
      .then((lines) => this.replay(lines))
      .catch(() => undefined);
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private replay(lines: string[]): void {
    for (const line of lines) {
      const e = parseContentLogLine(line);
      if (!e || e.kind === 'rate') continue;
      if (e.kind === 'started') this.rememberTotals(e.appId, e.download, e.stage);
      else if (e.kind === 'finished') this.knownTotals.delete(e.appId);
    }
  }

  private rememberTotals(appId: string, download: number, stage: number): void {
    if (download > 0 || stage > 0) this.knownTotals.set(appId, { ...(download > 0 ? { download } : {}), ...(stage > 0 ? { stage } : {}) });
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Jeux lancés par ArcadeX, en cours ou en attente (dans l'ordre). */
  get pending(): string[] {
    return [...(this.current ? [this.current.appId] : []), ...this.waiting];
  }

  /** Jeux suivis en ce moment (file d'ArcadeX et ce que Steam fait de lui-même). */
  get tracked(): string[] {
    return [...this.pending, ...this.external.keys()];
  }

  has(appId: string): boolean {
    return this.current?.appId === appId || this.waiting.includes(appId);
  }

  /** N° 89 : suspend le démarrage des mises à jour en attente pendant qu'un jeu tourne. */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    for (const id of this.waiting) this.deps.onState(id, { status: 'paused' });
  }

  /** N° 89 : reprend la file des mises à jour en attente en fin de partie. */
  async resume(): Promise<void> {
    if (!this.paused) return;
    this.paused = false;
    for (const id of this.waiting) this.deps.onState(id, { status: 'queued' });
    if (!this.current) await this.startNext();
  }

  /**
   * Met des jeux en file. `noTrigger` : Steam va s'en occuper de lui-même (installation préparée par
   * ArcadeX) ; on attend `graceMs` avant le repli `validate` s'il ne se passe rien.
   */
  async enqueue(appIds: string[], opts: { noTrigger?: boolean; graceMs?: number } = {}): Promise<void> {
    await this.ready;
    for (const id of appIds) {
      if (!/^\d+$/.test(id) || this.has(id)) continue;
      if (opts.noTrigger) this.noTrigger.set(id, opts.graceMs ?? QUIET_CHECK_MS);
      this.waiting.push(id);
      this.deps.onState(id, { status: this.paused ? 'paused' : 'queued' });
    }
    if (!this.current && !this.paused) await this.startNext();
  }

  /**
   * Le manifeste dit que Steam met ce jeu à jour (commencé avant le lancement d'ArcadeX, ou sans
   * ligne de journal lue) : on le suit comme les autres.
   */
  adopt(appId: string, phase?: UpdatePhase): void {
    if (!/^\d+$/.test(appId) || this.has(appId) || this.external.has(appId) || this.gaveUp.has(appId)) return;
    const t = this.track(appId, phase ?? 'downloading');
    this.emitTracked(t);
  }

  /** Retire un jeu en attente (celui en cours se gère dans Steam). */
  remove(appId: string): void {
    const i = this.waiting.indexOf(appId);
    if (i < 0) return;
    this.waiting.splice(i, 1);
    this.noTrigger.delete(appId);
    this.deps.onState(appId, null);
  }

  private fresh(appId: string, phase: UpdatePhase, seen: boolean): Tracked {
    const known = this.knownTotals.get(appId);
    return {
      appId,
      lastActivity: this.now(),
      phase,
      seen,
      grace: QUIET_CHECK_MS,
      downloaded: 0,
      staged: 0,
      ...(known?.download ? { downloadTotal: known.download } : {}),
      ...(known?.stage ? { stageTotal: known.stage } : {}),
    };
  }

  private track(appId: string, phase: UpdatePhase): Tracked {
    const t = this.fresh(appId, phase, true);
    this.external.set(appId, t);
    return t;
  }

  private async startNext(): Promise<void> {
    if (this.paused) return;
    const appId = this.waiting.shift();
    if (!appId) {
      this.current = null;
      return;
    }
    const grace = this.noTrigger.get(appId);
    this.noTrigger.delete(appId);
    // Déjà suivi parce que Steam s'en occupait de lui-même : on garde ce qu'on sait.
    const prev = this.external.get(appId);
    this.external.delete(appId);
    this.current = prev ? { ...prev, how: 'install', lastActivity: this.now() } : { ...this.fresh(appId, 'preallocating', false), how: 'install' };
    if (grace !== undefined) this.current.grace = grace;
    this.emitTracked(this.current);
    if (grace !== undefined || prev) return; // Steam s'en occupe déjà
    try {
      await this.deps.trigger(appId, 'install');
    } catch {
      this.deps.onState(appId, null);
      this.current = null;
      await this.startNext();
    }
  }

  private emitTracked(c: Tracked): void {
    const u: UpdateState = { status: c.suspended ? 'paused' : 'downloading', phase: c.phase };
    let total: number | undefined;
    let done: number | undefined;
    if (c.phase === 'verifying') {
      if (c.verify && c.verify.total > 0) {
        total = c.verify.total;
        done = c.verify.done;
      }
    } else if (c.phase === 'installing' || c.phase === 'finishing') {
      total = c.stageTotal ?? c.downloadTotal;
      done = c.phase === 'finishing' ? total : c.staged;
    } else {
      total = c.downloadTotal ?? c.stageTotal;
      done = c.downloaded;
    }
    if (total && total > 0 && done !== undefined) {
      u.bytesTotal = total;
      u.bytesDone = c.phase === 'finishing' ? total : Math.max(0, Math.min(Math.round(total * MAX_ESTIMATE), Math.round(done)));
    } else if (done && done > 0) {
      u.bytesDone = Math.round(done); // taille totale inconnue : octets seulement
    }
    const rate = c.rate ?? (c.phase === 'downloading' ? this.logRate : undefined);
    if (!c.suspended && rate && rate > 0 && c.phase !== 'preallocating' && c.phase !== 'finishing') u.bytesPerSecond = Math.round(rate);
    this.deps.onState(c.appId, u);
  }

  /** Fin d'un jeu suivi. `done` : Steam l'a terminé (sinon : abandon, sans nouvelles). */
  private async end(c: Tracked, done: boolean): Promise<void> {
    if (done) {
      this.knownTotals.delete(c.appId);
      this.deps.onFinished?.(c.appId);
    } else {
      this.gaveUp.add(c.appId);
    }
    this.deps.onState(c.appId, null);
    if (this.current === c) {
      this.current = null;
      await this.startNext();
    } else {
      this.external.delete(c.appId);
    }
  }

  /** À appeler régulièrement (≈ 1,5 s) : avance la file et rafraîchit la progression affichée. */
  async tick(): Promise<void> {
    if (this.busy || this.paused) return;
    this.busy = true;
    try {
      await this.ready;
      await this.step();
    } finally {
      this.busy = false;
    }
  }

  private find(appId: string): Tracked | undefined {
    return this.current?.appId === appId ? this.current : this.external.get(appId);
  }

  private setPhase(c: Tracked, phase: UpdatePhase): void {
    if (c.phase === phase) return;
    if (c.phase === 'verifying') c.verify = undefined;
    c.rate = undefined;
    c.phase = phase;
  }

  private async step(): Promise<void> {
    const lines = await this.deps.readLog().catch(() => [] as string[]);
    const t = this.now();
    const ended = new Set<Tracked>();
    for (const line of lines) {
      const e = parseContentLogLine(line);
      if (!e) continue;
      if (e.kind === 'rate') {
        this.logRate = e.bytesPerSecond;
        continue;
      }
      if (e.kind === 'started') this.rememberTotals(e.appId, e.download, e.stage);
      let c = this.find(e.appId);
      // Steam travaille sur un jeu de lui-même : on le suit aussi (seulement quand le travail commence).
      if (!c && (e.kind === 'started' || e.kind === 'phase')) {
        this.gaveUp.delete(e.appId);
        c = this.track(e.appId, e.kind === 'phase' ? e.phase : 'downloading');
      }
      if (!c || ended.has(c)) continue;
      c.lastActivity = t;
      c.seen = true;
      if (e.kind === 'started') {
        if (e.download > 0) c.downloadTotal = e.download;
        if (e.stage > 0) c.stageTotal = e.stage;
        c.downloaded = 0;
        c.staged = 0;
        c.acf = undefined;
        c.suspended = false;
        if (c.phase !== 'verifying') this.setPhase(c, 'downloading');
        this.deps.onStarted?.(c.appId);
      } else if (e.kind === 'phase') {
        this.setPhase(c, e.phase);
        c.suspended = false;
      } else if (e.kind === 'activity') {
        c.suspended = false;
      } else if (e.kind === 'suspended') {
        // Steam reprendra le jeu plus tard ; on attend (délai STALL_MS).
        c.suspended = true;
        c.rate = undefined;
      } else if (e.kind === 'finished') {
        ended.add(c);
        await this.end(c, true);
      }
    }

    const all = [...(this.current ? [this.current] : []), ...this.external.values()];
    // Steam ne travaille que sur un jeu à la fois : les compteurs de Steam reviennent au premier actif.
    const active = all.find((c) => !ended.has(c) && !c.suspended && ACTIVE.has(c.phase));
    if (active) await this.measure(active, t);
    for (const c of all) {
      if (ended.has(c)) continue;
      if (c !== active) await this.readAcf(c, t);
      if (await this.checkEnd(c, t)) continue;
      if (c === this.current || this.external.has(c.appId)) this.emitTracked(c);
    }
  }

  /** Applique au jeu actif ce que Steam a fait depuis la mesure précédente. */
  private async measure(c: Tracked, t: number): Promise<void> {
    const value = (): number => (c.phase === 'verifying' ? (c.verify?.done ?? 0) : c.phase === 'installing' ? c.staged : c.downloaded);
    const was = value();
    const phaseBefore = c.phase;
    const dt = c.lastT !== undefined ? Math.max(0, t - c.lastT) : 0;
    c.lastT = t;

    // Compteurs de Steam : au plus une mesure toutes les IO_SAMPLE_MS (même en cas d'échec).
    let io: SteamIo | null = null;
    const prev = this.io;
    if (this.deps.steamIo && t - this.ioTriedAt >= IO_SAMPLE_MS) {
      this.ioTriedAt = t;
      io = await this.deps.steamIo().catch(() => null);
      this.ioOk = !!io;
      if (io) this.io = { ...io, t };
    }
    const delta = io && prev && prev.t < t ? { read: io.read - prev.read, write: io.write - prev.write, net: io.net !== undefined && prev.net !== undefined ? io.net - prev.net : undefined } : null;

    if (c.phase === 'verifying') {
      if (io) {
        if (!c.verify) {
          const total = (await this.deps.installedSize?.(c.appId).catch(() => 0)) ?? 0;
          c.verify = { base: io.read, total, done: 0 };
        } else if (io.read >= c.verify.base) {
          c.verify.done = io.read - c.verify.base;
        } else {
          c.verify.base = io.read; // Steam redémarré
        }
      }
    } else if (c.phase === 'downloading') {
      const netKnown = this.ioOk && this.io?.net !== undefined;
      if (netKnown) {
        if (delta?.net !== undefined && delta.net > 0) c.downloaded += delta.net;
      } else if (this.logRate && dt > 0) {
        // Pas de compteur réseau (Mac, ou mesure impossible) : débit noté par Steam × temps.
        c.downloaded += (this.logRate * dt) / 1000;
      }
    } else if (c.phase === 'installing') {
      if (delta && delta.write > 0) c.staged += delta.write;
    }
    await this.readAcf(c, t);

    if (c.phase !== phaseBefore) return;
    const now = value();
    if (now > was) {
      c.lastActivity = t;
      const span = delta && prev ? t - prev.t : dt;
      if (span > 0) {
        const instant = ((now - was) * 1000) / span;
        c.rate = c.rate === undefined ? instant : c.rate * 0.6 + instant * 0.4;
      }
    }
  }

  /** Recale l'estimation sur le manifeste du jeu quand Steam le réécrit. */
  private async readAcf(c: Tracked, t: number): Promise<void> {
    if (!this.deps.appProgress || (c.acfAt !== undefined && t - c.acfAt < ACF_SAMPLE_MS)) return;
    c.acfAt = t;
    const p = await this.deps.appProgress(c.appId).catch(() => null);
    if (!p) return;
    const prev = c.acf;
    c.acf = p;
    if (p.bytesToDownload > 0 && (!c.downloadTotal || !prev || p.bytesToDownload !== prev.bytesToDownload)) c.downloadTotal = p.bytesToDownload;
    if (p.bytesToStage > 0 && (!c.stageTotal || !prev || p.bytesToStage !== prev.bytesToStage)) c.stageTotal = p.bytesToStage;
    // Valeur nouvellement écrite par Steam : elle fait foi. Sinon elle sert de plancher (reprise).
    if (prev && p.bytesDownloaded !== prev.bytesDownloaded) c.downloaded = p.bytesDownloaded;
    else if (p.bytesDownloaded > c.downloaded && (!c.downloadTotal || p.bytesDownloaded <= c.downloadTotal)) c.downloaded = p.bytesDownloaded;
    if (prev && p.bytesStaged !== prev.bytesStaged) c.staged = p.bytesStaged;
    else if (p.bytesStaged > c.staged && (!c.stageTotal || p.bytesStaged <= c.stageTotal)) c.staged = p.bytesStaged;
    if (prev && (p.bytesDownloaded !== prev.bytesDownloaded || p.bytesStaged !== prev.bytesStaged)) c.lastActivity = t;
  }

  /** Fin éventuelle (manifeste à jour, repli `validate`, abandon). true si le jeu n'est plus suivi ici. */
  private async checkEnd(c: Tracked, t: number): Promise<boolean> {
    const quiet = t - c.lastActivity;
    if (quiet >= QUIET_CHECK_MS && (c.lastUpToDateCheck === undefined || t - c.lastUpToDateCheck >= UP_TO_DATE_EVERY_MS)) {
      c.lastUpToDateCheck = t;
      if (await this.deps.isUpToDate(c.appId).catch(() => false)) {
        await this.end(c, true);
        return true;
      }
    }
    // Steam n'a rien fait : repli sur `validate` (vérifie le jeu, puis télécharge ce qui manque).
    if (c === this.current && quiet >= c.grace && c.how === 'install' && !c.seen) {
      c.how = 'validate';
      c.lastActivity = t;
      this.setPhase(c, 'verifying');
      this.emitTracked(c);
      await this.deps.trigger(c.appId, 'validate').catch(() => undefined);
      return true;
    }
    // La vérification d'un gros jeu peut durer longtemps sans écrire dans le journal.
    if (quiet >= (c.phase === 'verifying' ? 4 * STALL_MS : STALL_MS)) {
      await this.end(c, false);
      return true;
    }
    return false;
  }
}
