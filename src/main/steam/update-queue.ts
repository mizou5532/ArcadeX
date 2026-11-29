import type { UpdatePhase, UpdateState } from '@shared/types';
import { parseContentLogLine } from './content-log';

/**
 * File des mises à jour Steam lancées depuis Steammm.
 *
 * Steam ne gère bien qu'une mise à jour demandée à la fois : chaque `steam://validate` envoyé
 * suspend la précédente (constaté dans content_log.txt). Steammm envoie donc la suivante seulement
 * quand Steam a fini la précédente, et suit la progression :
 *  - étape et fin : journal de Steam (`content_log.txt`) ;
 *  - octets : taille du dossier `steamapps/downloading/<appid>` (seule mesure qui avance en direct),
 *    rapportée à la taille à installer annoncée par le journal (`stage`, sinon `download`).
 */
export interface SteamQueueDeps {
  /**
   * Demande la mise à jour à Steam (discrètement). `install` d'abord (pas de vérification de tous les
   * fichiers) ; `validate` en repli si Steam ne réagit pas (vérifie tout le jeu puis met à jour).
   */
  trigger(appId: string, how: 'install' | 'validate'): Promise<void>;
  /** Nouvelles lignes du journal de Steam depuis le dernier appel. */
  readLog(): Promise<string[]>;
  /** Octets déjà présents dans le dossier de téléchargement du jeu. */
  downloadedBytes(appId: string): Promise<number>;
  /** true si le manifeste du jeu ne signale plus de mise à jour. */
  isUpToDate(appId: string): Promise<boolean>;
  /** État affiché (null : rendre la main au manifeste ACF). */
  onState(appId: string, state: UpdateState | null): void;
  now?: () => number;
}

interface Current {
  appId: string;
  since: number;
  lastActivity: number;
  phase: UpdatePhase;
  total?: number;
  done?: number;
  rate?: number;
  sample?: { t: number; bytes: number };
  logRate?: number;
  /** Commande envoyée ; `seen` : Steam a parlé de ce jeu dans son journal depuis. */
  how: 'install' | 'validate';
  seen: boolean;
}

/** Sans nouvelle du jeu pendant ce délai, on vérifie le manifeste (rien à faire / déjà fini). */
const QUIET_CHECK_MS = 20_000;
/** Au-delà, on abandonne ce jeu (Steam l'a peut-être mis en pause) et on passe au suivant. */
const STALL_MS = 15 * 60_000;

export class SteamUpdateQueue {
  private readonly waiting: string[] = [];
  private current: Current | null = null;
  private busy = false;
  private paused = false;

  constructor(private readonly deps: SteamQueueDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Jeux en cours ou en attente (dans l'ordre). */
  get pending(): string[] {
    return [...(this.current ? [this.current.appId] : []), ...this.waiting];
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
    for (const id of appIds) {
      if (!/^\d+$/.test(id) || this.has(id)) continue;
      this.waiting.push(id);
      this.deps.onState(id, { status: this.paused ? 'paused' : 'queued' });
    }
    if (!this.current && !this.paused) await this.startNext();
  }

  /** Retire un jeu en attente (celui en cours se gère dans Steam). */
  remove(appId: string): void {
    const i = this.waiting.indexOf(appId);
    if (i < 0) return;
    this.waiting.splice(i, 1);
    this.deps.onState(appId, null);
  }

  private async startNext(): Promise<void> {
    if (this.paused) return;
    const appId = this.waiting.shift();
    if (!appId) {
      this.current = null;
      return;
    }
    const t = this.now();
    this.current = { appId, since: t, lastActivity: t, phase: 'preallocating', how: 'install', seen: false };
    this.emit();
    try {
      await this.deps.trigger(appId, 'install');
    } catch {
      this.deps.onState(appId, null);
      this.current = null;
      await this.startNext();
    }
  }

  private emit(): void {
    const c = this.current;
    if (!c) return;
    const u: UpdateState = { status: 'downloading', phase: c.phase };
    if (c.total && c.total > 0 && c.done !== undefined) {
      u.bytesTotal = c.total;
      u.bytesDone = Math.min(c.total, c.done);
    }
    const rate = c.rate ?? c.logRate;
    if (rate && rate > 0 && (c.phase === 'downloading' || c.phase === 'installing')) u.bytesPerSecond = Math.round(rate);
    this.deps.onState(c.appId, u);
  }

  private async finish(): Promise<void> {
    const c = this.current;
    if (!c) return;
    this.current = null;
    this.deps.onState(c.appId, null);
    await this.startNext();
  }

  /** À appeler régulièrement (≈ 1,5 s) tant que la file n'est pas vide. */
  async tick(): Promise<void> {
    if (this.busy || this.paused) return;
    this.busy = true;
    try {
      await this.step();
    } finally {
      this.busy = false;
    }
  }

  private async step(): Promise<void> {
    const lines = await this.deps.readLog().catch(() => [] as string[]);
    const c = this.current;
    if (!c) return;
    const t = this.now();
    for (const line of lines) {
      const e = parseContentLogLine(line);
      if (!e) continue;
      if (e.kind === 'rate') {
        c.logRate = e.bytesPerSecond;
        continue;
      }
      if (e.appId !== c.appId) continue;
      c.lastActivity = t;
      c.seen = true;
      if (e.kind === 'started') {
        c.total = e.stage > 0 ? e.stage : e.download;
        c.done = 0;
        c.phase = 'downloading';
      } else if (e.kind === 'phase') {
        c.phase = e.phase;
      } else if (e.kind === 'finished') {
        await this.finish();
        return;
      }
      // 'suspended' : Steam reprendra le jeu plus tard ; on attend (délai STALL_MS).
    }

    if (c.total && (c.phase === 'downloading' || c.phase === 'installing')) {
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
    if (quiet >= QUIET_CHECK_MS && (await this.deps.isUpToDate(c.appId).catch(() => false))) {
      await this.finish();
      return;
    }
    // `install` n'a rien déclenché : repli sur `validate` (vérifie le jeu, puis télécharge la mise à jour).
    if (quiet >= QUIET_CHECK_MS && c.how === 'install' && !c.seen) {
      c.how = 'validate';
      c.lastActivity = t;
      c.phase = 'verifying';
      this.emit();
      await this.deps.trigger(c.appId, 'validate').catch(() => undefined);
      return;
    }
    // La vérification d'un gros jeu peut durer longtemps sans écrire dans le journal.
    if (quiet >= (c.phase === 'verifying' ? 4 * STALL_MS : STALL_MS)) {
      await this.finish();
      return;
    }
    this.emit();
  }
}
