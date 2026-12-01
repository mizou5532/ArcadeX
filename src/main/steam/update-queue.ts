import type { UpdatePhase, UpdateState } from '@shared/types';
import { parseContentLogLine } from './content-log';

/**
 * Suivi des mises à jour Steam.
 *
 * 1. File des mises à jour lancées depuis Steammm. Steam ne gère bien qu'une mise à jour demandée à
 *    la fois : chaque `steam://validate` envoyé suspend la précédente (constaté dans content_log.txt).
 *    Steammm envoie donc la suivante seulement quand Steam a fini la précédente.
 * 2. Suivi passif de toutes les autres mises à jour que Steam fait de lui-même (mise à jour
 *    automatique, clic dans Steam) : dès que le journal en parle, la progression s'affiche aussi.
 *
 * Mesures :
 *  - étape et fin : journal de Steam (`content_log.txt`) ;
 *  - octets téléchargés : taille du dossier `steamapps/downloading/<appid>` (seule mesure qui avance
 *    en direct), rapportée à la taille à installer annoncée par le journal (`stage`, sinon `download`) ;
 *  - vérification des fichiers : octets lus par Steam depuis le début de la vérification, rapportés à
 *    la taille du jeu sur le disque (estimation : Steam relit tout le jeu).
 */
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
  /** Octets déjà présents dans le dossier de téléchargement du jeu. */
  downloadedBytes(appId: string): Promise<number>;
  /** true si le manifeste du jeu ne signale plus de mise à jour. */
  isUpToDate(appId: string): Promise<boolean>;
  /** État affiché (null : rendre la main au manifeste ACF). */
  onState(appId: string, state: UpdateState | null): void;
  /** Une mise à jour suivie vient de se terminer (appelé juste avant `onState(appId, null)`). */
  onFinished?(appId: string): void;
  /** Octets lus depuis le disque par Steam depuis son lancement (null : inconnu). */
  steamReadBytes?(): Promise<number | null>;
  /** Taille du jeu sur le disque (référence de la vérification des fichiers). */
  installedSize?(appId: string): Promise<number>;
  now?: () => number;
}

interface Tracked {
  appId: string;
  lastActivity: number;
  phase: UpdatePhase;
  total?: number;
  done?: number;
  rate?: number;
  sample?: { t: number; bytes: number };
  /** Lancée par Steammm : commande envoyée ; `seen` : Steam a parlé du jeu dans son journal depuis. */
  how?: 'install' | 'validate';
  seen: boolean;
  /** Steam a suspendu cette mise à jour (il la reprendra plus tard). */
  suspended?: boolean;
  /** Vérification des fichiers : lecture de Steam au début, taille du jeu, dernière mesure. */
  verify?: { base: number; total: number; done: number; sample: { t: number; bytes: number }; rate?: number };
  lastUpToDateCheck?: number;
}

/** Sans nouvelle du jeu pendant ce délai, on vérifie le manifeste (rien à faire / déjà fini). */
const QUIET_CHECK_MS = 20_000;
/** Lecture des manifestes au plus une fois par ce délai et par jeu. */
const UP_TO_DATE_EVERY_MS = 10_000;
/** Au-delà, on abandonne ce jeu (Steam l'a peut-être mis en pause) et on passe au suivant. */
const STALL_MS = 15 * 60_000;
/** Mesure des octets lus par Steam (vérification) au plus une fois par ce délai. */
const VERIFY_SAMPLE_MS = 3_000;

export class SteamUpdateQueue {
  private readonly waiting: string[] = [];
  private current: Tracked | null = null;
  /** Mises à jour faites par Steam de lui-même (pas lancées par Steammm). */
  private readonly external = new Map<string, Tracked>();
  /** Taille annoncée par la dernière ligne « update started » de chaque jeu. */
  private readonly knownTotals = new Map<string, number>();
  /** Jeux abandonnés (sans nouvelles) : plus repris d'après le manifeste tant que Steam n'en reparle pas. */
  private readonly gaveUp = new Set<string>();
  private logRate: number | undefined;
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
      if (e.kind === 'started') {
        const total = e.stage > 0 ? e.stage : e.download;
        if (total > 0) this.knownTotals.set(e.appId, total);
      } else if (e.kind === 'finished') {
        this.knownTotals.delete(e.appId);
      }
    }
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Jeux lancés par Steammm, en cours ou en attente (dans l'ordre). */
  get pending(): string[] {
    return [...(this.current ? [this.current.appId] : []), ...this.waiting];
  }

  /** Jeux suivis en ce moment (file de Steammm et mises à jour faites par Steam de lui-même). */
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

  async enqueue(appIds: string[]): Promise<void> {
    await this.ready;
    for (const id of appIds) {
      if (!/^\d+$/.test(id) || this.has(id)) continue;
      this.waiting.push(id);
      this.deps.onState(id, { status: this.paused ? 'paused' : 'queued' });
    }
    if (!this.current && !this.paused) await this.startNext();
  }

  /**
   * Le manifeste dit que Steam met ce jeu à jour (commencé avant le lancement de Steammm, ou sans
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
    this.deps.onState(appId, null);
  }

  private track(appId: string, phase: UpdatePhase): Tracked {
    const known = this.knownTotals.get(appId);
    const t: Tracked = { appId, lastActivity: this.now(), phase, seen: true };
    if (known) {
      t.total = known;
      t.done = 0;
    }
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
    // Déjà suivi parce que Steam s'en occupait de lui-même : on garde ce qu'on sait.
    const prev = this.external.get(appId);
    this.external.delete(appId);
    this.current = prev
      ? { ...prev, how: 'install', lastActivity: this.now() }
      : { appId, lastActivity: this.now(), phase: 'preallocating', how: 'install', seen: false };
    this.emitTracked(this.current);
    try {
      await this.deps.trigger(appId, 'install');
    } catch {
      this.deps.onState(appId, null);
      this.current = null;
      await this.startNext();
    }
  }

  private emitTracked(c: Tracked): void {
    if (c.suspended) {
      const u: UpdateState = { status: 'paused', phase: c.phase };
      if (c.total && c.done !== undefined) {
        u.bytesTotal = c.total;
        u.bytesDone = Math.min(c.total, c.done);
      }
      this.deps.onState(c.appId, u);
      return;
    }
    const u: UpdateState = { status: 'downloading', phase: c.phase };
    if (c.phase === 'verifying') {
      if (c.verify && c.verify.total > 0) {
        u.bytesTotal = c.verify.total;
        // Estimation : jamais 100 % avant que Steam ait fini.
        u.bytesDone = Math.min(Math.round(c.verify.total * 0.99), c.verify.done);
        if (c.verify.rate && c.verify.rate > 0) u.bytesPerSecond = Math.round(c.verify.rate);
      }
      this.deps.onState(c.appId, u);
      return;
    }
    if (c.total && c.total > 0 && c.done !== undefined) {
      u.bytesTotal = c.total;
      u.bytesDone = Math.min(c.total, c.done);
    } else if (c.done && c.done > 0) {
      u.bytesDone = c.done; // taille totale inconnue : octets seulement
    }
    const rate = c.rate ?? this.logRate;
    if (rate && rate > 0 && (c.phase === 'downloading' || c.phase === 'installing')) u.bytesPerSecond = Math.round(rate);
    this.deps.onState(c.appId, u);
  }

  /** Fin d'une mise à jour suivie. `done` : Steam l'a terminée (sinon : abandon, sans nouvelles). */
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
      if (e.kind === 'started') {
        const total = e.stage > 0 ? e.stage : e.download;
        if (total > 0) this.knownTotals.set(e.appId, total);
      }
      let c = this.find(e.appId);
      // Steam met à jour un jeu de lui-même : on le suit aussi (seulement quand le travail commence).
      if (!c && (e.kind === 'started' || e.kind === 'phase')) {
        this.gaveUp.delete(e.appId);
        c = this.track(e.appId, e.kind === 'phase' ? e.phase : 'downloading');
      }
      if (!c || ended.has(c)) continue;
      c.lastActivity = t;
      c.seen = true;
      if (e.kind === 'started') {
        const total = e.stage > 0 ? e.stage : e.download;
        if (total > 0) c.total = total;
        c.done = 0;
        c.sample = undefined;
        c.rate = undefined;
        c.suspended = false;
        if (c.phase !== 'verifying') c.phase = 'downloading';
      } else if (e.kind === 'phase') {
        if (c.phase === 'verifying' && e.phase !== 'verifying') c.verify = undefined;
        c.phase = e.phase;
        c.suspended = false;
      } else if (e.kind === 'activity') {
        c.suspended = false;
      } else if (e.kind === 'suspended') {
        // Steam reprendra le jeu plus tard ; on attend (délai STALL_MS).
        c.suspended = true;
      } else if (e.kind === 'finished') {
        if (c.total) c.done = c.total;
        ended.add(c);
        await this.end(c, true);
      }
    }

    const all = [...(this.current ? [this.current] : []), ...this.external.values()];
    let verifySampled = false;
    for (const c of all) {
      if (ended.has(c)) continue;
      if (c.phase === 'verifying' && !c.suspended && !verifySampled) {
        // Un seul jeu se vérifie à la fois : la lecture de Steam lui revient.
        verifySampled = true;
        await this.sampleVerify(c, t);
      }
      if (await this.checkEnd(c, t)) continue;
      if (c === this.current || this.external.has(c.appId)) this.emitTracked(c);
    }
  }

  private async sampleVerify(c: Tracked, t: number): Promise<void> {
    const { steamReadBytes, installedSize } = this.deps;
    if (!steamReadBytes || !installedSize) return;
    if (c.verify && t - c.verify.sample.t < VERIFY_SAMPLE_MS) return;
    const bytes = await steamReadBytes().catch(() => null);
    if (bytes === null || !Number.isFinite(bytes)) return;
    const v = c.verify;
    if (!v || bytes < v.sample.bytes) {
      const total = await installedSize(c.appId).catch(() => 0);
      c.verify = { base: bytes, total, done: 0, sample: { t, bytes } };
      return;
    }
    if (t > v.sample.t) {
      const instant = ((bytes - v.sample.bytes) * 1000) / (t - v.sample.t);
      v.rate = v.rate === undefined ? instant : v.rate * 0.6 + instant * 0.4;
    }
    if (bytes > v.sample.bytes) c.lastActivity = t;
    v.done = bytes - v.base;
    v.sample = { t, bytes };
  }

  /** Octets, puis fin éventuelle (manifeste à jour, repli `validate`, abandon). true si le jeu est fini. */
  private async checkEnd(c: Tracked, t: number): Promise<boolean> {
    if (c.phase === 'downloading' || c.phase === 'installing') {
      const bytes = await this.deps.downloadedBytes(c.appId).catch(() => 0);
      if (bytes > 0) {
        if (c.sample && t > c.sample.t && bytes >= c.sample.bytes) {
          const instant = ((bytes - c.sample.bytes) * 1000) / (t - c.sample.t);
          c.rate = c.rate === undefined ? instant : c.rate * 0.7 + instant * 0.3;
        }
        if (bytes !== c.sample?.bytes) c.lastActivity = t;
        c.sample = { t, bytes };
        c.done = Math.max(c.done ?? 0, bytes);
      }
    }
    if (c.phase === 'finishing' && c.total) c.done = c.total;

    const quiet = t - c.lastActivity;
    if (quiet >= QUIET_CHECK_MS && (c.lastUpToDateCheck === undefined || t - c.lastUpToDateCheck >= UP_TO_DATE_EVERY_MS)) {
      c.lastUpToDateCheck = t;
      if (await this.deps.isUpToDate(c.appId).catch(() => false)) {
        await this.end(c, true);
        return true;
      }
    }
    // `install` n'a rien déclenché : repli sur `validate` (vérifie le jeu, puis télécharge la mise à jour).
    if (c === this.current && quiet >= QUIET_CHECK_MS && c.how === 'install' && !c.seen) {
      c.how = 'validate';
      c.lastActivity = t;
      c.phase = 'verifying';
      c.verify = undefined;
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
