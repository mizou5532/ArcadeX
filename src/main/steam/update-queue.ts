import type { DownloadMonitorState, DownloadSpeedSample, SteamUpdateOutcomeStatus, UpdatePhase, UpdateRequestResult, UpdateState } from '@shared/types';
import type { CefDownloadItem, CefDownloadOverview, CefDownloadsSnapshot, SteamCefBridgeLike } from './cef-bridge';
import { parseContentLogLine } from './content-log';
import { locale, t } from '@shared/i18n';

/**
 * Suivi et contrôle des mises à jour et installations Steam (double moteur).
 *
 * 1. Mode direct Steam (CEF `SharedJSContext` sur `127.0.0.1:8080`, activé par le fichier
 *    `.cef-enable-remote-debugging`) :
 *    - télémétrie exacte en direct (octets réseau, staging disque, débit, pic, ETA, erreurs, LAN) ;
 *    - contrôle vérifié de la file Steam : aucun démarrage n'est déclaré tant que l'état relu chez
 *      Steam n'a pas quitté l'état « Planifié » (`active`, ou `deferred_time` effacé et
 *      `queue_index >= 0`). En cas de refus, escalade : séquence CEF → priorisation
 *      (`SetQueueIndex(id, 0)`) → diagnostic avec cause nommée.
 * 2. Mode standard (sans configuration, repli automatique si CEF est indisponible ou déconnecté).
 *
 * `steam://validate/<appId>` (vérification COMPLÈTE des fichiers, 10 à 30 min de disque) n'est JAMAIS
 * envoyé automatiquement : jamais pendant un jeu, ni si les téléchargements sont en pause dans Steam,
 * ni pour un jeu réglé « seulement au lancement » ; sinon le jeu affiche une demande claire et la
 * vérification part seulement sur le clic « Vérifier les fichiers du jeu (long) » (`verify`).
 * (`steam://install` est ignoré par Steam pour une mise à jour planifiée.)
 *    Le suivi en mode standard :
 *    - ne confond jamais `Update Queued` / `Update delayed` avec un démarrage réel ;
 *    - laisse un délai de stabilisation (1,5 s) entre deux jeux consécutifs ;
 *    - si Steam reste silencieux, affiche une erreur claire avec bouton « Réessayer » au lieu de
 *      rester bloqué à 0 % (aucun réessai automatique : seule une action de l'utilisateur envoie une
 *      commande `steam://`, qui fait toujours apparaître une fenêtre Steam) ;
 *    - recoupe `content_log.txt`, compteurs I/O réseau+disque et manifestes ACF pour afficher
 *      débits, pic, activité disque, ETA et historique graphique.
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
   * Demande la mise à jour à Steam (discrètement). En mode standard, `validate` est envoyé
   * directement pour les mises à jour de jeux installés afin que Steam démarre immédiatement.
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
  /** Pont CEF optionnel pour le contrôle direct de Steam. */
  cef?: SteamCefBridgeLike;
  /** Vérifie la présence du marqueur `.cef-enable-remote-debugging` dans le dossier Steam. */
  cefMarkerPresent?: () => Promise<boolean>;
  /** Indique si un jeu est actuellement en cours (Steam suspend alors les téléchargements). */
  isGameRunning?: () => Promise<boolean>;
  /** Politique `AutoUpdateBehavior` du manifeste ACF (1 = « seulement au lancement »). */
  appAutoUpdateBehavior?: (appId: string) => Promise<number | null>;
  /** Attente injectable (tests rapides sans temporisation réelle). */
  sleep?: (ms: number) => Promise<void>;
  /** Paramètres de la fenêtre de vérification CEF (par défaut : ≤ 14 s, sondage 1 s). */
  verifyPollMs?: number;
  verifyTier1Polls?: number;
  verifyTier2Polls?: number;
  /** Ancien 3e échelon (`steam://validate` automatique), supprimé : ignoré. */
  verifyTier3Polls?: number;
  now?: () => number;
}

interface Tracked {
  appId: string;
  lastActivity: number;
  startedAt: string;
  phase: UpdatePhase;
  /** Données à télécharger / fichiers à installer annoncés par Steam. */
  downloadTotal?: number;
  stageTotal?: number;
  /** Estimations en cours. */
  downloaded: number;
  staged: number;
  /** Débit lissé (octets/s) de l'étape en cours, pic et activité disque. */
  rate?: number;
  peakRate?: number;
  diskRate?: number;
  /** Dernière mesure appliquée à ce jeu. */
  lastT?: number;
  acf?: AcfProgress;
  acfAt?: number;
  /** Commande envoyée par ArcadeX ; `seen` : Steam a réellement commencé le travail. */
  how?: 'none' | 'install' | 'validate';
  seen: boolean;
  /** Délai sans nouvelles avant réessai (plus long après un redémarrage Steam / `installInApp`). */
  grace: number;
  /** Steam a suspendu cette mise à jour (ou l'utilisateur l'a mise en pause). */
  suspended?: boolean;
  /** Erreur signalée par Steam. */
  error?: string;
  /** Vérification des fichiers : lecture de Steam au début, taille du jeu, octets relus. */
  verify?: { base: number; total: number; done: number };
  lastUpToDateCheck?: number;
}

/** Sans nouvelle du jeu pendant ce délai, on vérifie le manifeste (rien à faire / déjà fini). */
const QUIET_CHECK_MS = 20_000;
/** Délai sans réaction de Steam après une commande avant de signaler l'échec (jamais de réessai automatique). */
const RETRY_MS = 12_000;
/** Délai sans nouvelles après une vérification demandée (clic) avant de signaler l'échec. */
const VERIFY_GRACE_MS = 30_000;
/** Lectures CEF ratées d'affilée avant de considérer le contrôle direct perdu (une seule ne suffit pas). */
const CEF_LOST_AFTER_MISSES = 2;
/** Pause de stabilisation après la fin d'un jeu avant de lancer le suivant dans Steam. */
const NEXT_SETTLE_MS = 1_500;
/** Lecture des manifestes au plus une fois par ce délai et par jeu. */
const UP_TO_DATE_EVERY_MS = 10_000;
/** Au-delà, on abandonne ce jeu (Steam l'a peut-être mis en pause) et on passe au suivant. */
const STALL_MS = 15 * 60_000;
/** Mesure des entrées-sorties de Steam au plus une fois par ce délai (PowerShell). */
const IO_SAMPLE_MS = 3_000;
/** Lecture du manifeste du jeu suivi au plus une fois par ce délai. */
const ACF_SAMPLE_MS = 5_000;
/** Vérification de la présence du marqueur CEF au plus toutes les 10 s. */
const MARKER_CHECK_MS = 10_000;
/** Taille maximale de l'historique glissant de débits pour le graphique. */
const MAX_HISTORY = 60;
/** Une estimation ne dépasse pas cette part du total. */
const MAX_ESTIMATE = 0.99;
/** Sondage CEF lors de la vérification d'un démarrage (total 5 + 4 = 9 s). */
const CEF_VERIFY_POLL_MS = 1_000;
const CEF_VERIFY_TIER1_POLLS = 5;
const CEF_VERIFY_TIER2_POLLS = 4;

const ACTIVE: ReadonlySet<UpdatePhase> = new Set<UpdatePhase>(['verifying', 'preallocating', 'downloading', 'installing']);

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Vérifie dans un instantané CEF relu si Steam a réellement sorti `appId` de l'état « Planifié ».
 *
 * Règle non négociable : un élément avec `deferred_time > 0` et `queue_index < 0` (ou en pause
 * globale / individuelle) retourne TOUJOURS `null`.
 */
export function verifyCefProgress(
  appId: string,
  snap: CefDownloadsSnapshot,
  baselineBytes?: number,
  completedBefore = true,
): 'started' | 'queued-verified' | null {
  const idNum = Number(appId);
  if (!Number.isSafeInteger(idNum) || idNum <= 0) return null;
  const ov = snap.overview;
  const item = snap.items.find((it) => it && Number(it.appid) === idNum);
  const globalPaused = Boolean(ov?.paused);
  const itemPaused = Boolean(item?.paused);
  if (globalPaused || itemPaused) return null;

  // Une entrée « terminée » d'une mise à jour précédente ne prouve rien (#9) : seule une fin observée
  // après la demande (`completedBefore` faux) compte, sinon seul un téléchargement actif est « lancé ».
  if (item?.completed) return completedBefore ? null : 'started';

  const isActiveByOverview = Boolean(ov?.update_appid && Number(ov.update_appid) === idNum);
  const isActive = Boolean(item?.active) || isActiveByOverview;
  const hasDeferred = Boolean(item?.deferred_time && item.deferred_time > 0);
  const queueIndex = typeof item?.queue_index === 'number' ? item.queue_index : -1;

  if (isActive) {
    const bytesMoved =
      baselineBytes !== undefined &&
      ((item?.downloaded_bytes ?? 0) > baselineBytes ||
        (isActiveByOverview && (ov?.update_bytes_downloaded ?? 0) > baselineBytes));
    const netMoving = (ov?.update_network_bytes_per_second ?? 0) > 0;
    // Un élément planifié (deferred_time > 0, queue_index < 0) n'est « lancé » que sur preuve réelle
    // de progression (octets téléchargés ou réseau actif) — jamais sur sa seule mention « actif »,
    // qui est la condition même de cette branche.
    if (!hasDeferred || queueIndex >= 0 || bytesMoved || netMoving) {
      return 'started';
    }
  }
  if (!hasDeferred && queueIndex >= 0) return 'queued-verified';
  return null;
}

function formatScheduledDate(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  const loc = locale();
  const day = d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  return `${day} ${time}`;
}

function formatSteamError(raw: string): string {
  const s = raw.trim();
  if (/disk\s*full|not enough disk/i.test(s)) return t('Espace disque insuffisant');
  if (/no connection|network|connection/i.test(s)) return t('Connexion à Steam interrompue');
  if (/disk\s*write|write\s*error|missing file privileges/i.test(s)) return t('Erreur d’écriture sur le disque');
  if (/corrupt/i.test(s)) return t('Fichiers corrompus détectés');
  if (/content servers unreachable/i.test(s)) return t('Serveurs de contenu Steam injoignables');
  return s || 'Erreur Steam';
}

function mapCefStateToPhase(state?: string): UpdatePhase {
  if (!state) return 'downloading';
  if (/commit|stopping|finish/i.test(state)) return 'finishing';
  if (/download/i.test(state)) return 'downloading';
  if (/stag|patch|install|unpack/i.test(state)) return 'installing';
  if (/verif|validat/i.test(state)) return 'verifying';
  if (/prealloc|alloc|config/i.test(state)) return 'preallocating';
  return 'downloading';
}

function validEta(seconds?: number): number | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return undefined;
  if (seconds <= 0 || seconds > 86_400 * 30) return undefined;
  return Math.round(seconds);
}

export class SteamUpdateQueue {
  private readonly waiting: string[] = [];
  /** Jeux mis en file dont Steam s'occupe déjà (installation préparée par ArcadeX) : pas de commande. */
  private readonly noTrigger = new Map<string, number>();
  /** Jeux mis en pause individuellement dans la file de repli. */
  private readonly pausedApps = new Set<string>();
  /** Jeux en échec explicite (Steam n'a pas démarré après les réessais). */
  private readonly failed = new Map<string, { error: string; at: number; verify?: boolean }>();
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
  private nextStartAt = 0;

  // État CEF (moteur direct)
  private cefConnected = false;
  private cefMarker = false;
  private cefMarkerCheckedAt = Number.NEGATIVE_INFINITY;
  private cefOwnedApps = new Set<string>();
  private cefActiveOrQueued = new Set<string>();
  private cefPausedByUser = new Set<string>();
  /** Jeux en cours de vérification CEF (fenêtre ≤ 15 s) : ne jamais écraser par un `tick` concurrent. */
  private cefVerifying = new Set<string>();
  private cefThrottlingSuspended = false;
  private cefAllPaused = false;
  /** Jeu pour lequel ArcadeX a mis Steam en pause globale (seul jeu actif) : sa reprise la défait. */
  private globalPauseFor: string | null = null;
  private lastCefSnap: CefDownloadsSnapshot | null = null;
  /** Lectures CEF ratées d'affilée (sondage régulier). */
  private cefMisses = 0;

  // Télémétrie globale (session + sparkline)
  private readonly history: DownloadSpeedSample[] = [];
  private readonly lastBytesByApp = new Map<string, number>();
  private sessionDownloadedBytes = 0;
  private peakNetworkBytesPerSecond = 0;
  private currentNetworkBytesPerSecond = 0;
  private currentDiskBytesPerSecond = 0;
  private activeAppId: string | undefined;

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
      if (!e || e.kind === 'rate' || e.kind === 'client_restart') continue;
      if (e.kind === 'started') this.rememberTotals(e.appId, e.download, e.stage);
      else if (e.kind === 'finished') this.knownTotals.delete(e.appId);
    }
  }

  private rememberTotals(appId: string, download: number, stage: number): void {
    if (download > 0 || stage > 0) this.knownTotals.set(appId, { ...(download > 0 ? { download } : {}), ...(stage > 0 ? { stage } : {}) });
  }

  get isPaused(): boolean {
    return this.cefConnected ? this.cefAllPaused : this.paused;
  }

  get isCefConnected(): boolean {
    return this.cefConnected;
  }

  /** Jeux lancés par ArcadeX, en cours ou en attente (dans l'ordre). */
  get pending(): string[] {
    if (this.cefConnected) return [...this.cefActiveOrQueued];
    return [...(this.current ? [this.current.appId] : []), ...this.waiting];
  }

  /** Jeux suivis en ce moment (file d'ArcadeX et ce que Steam fait de lui-même). */
  get tracked(): string[] {
    if (this.cefConnected) return [...this.cefActiveOrQueued];
    return [...this.pending, ...this.external.keys()];
  }

  has(appId: string): boolean {
    if (this.cefConnected && this.cefActiveOrQueued.has(appId)) return true;
    return this.current?.appId === appId || this.waiting.includes(appId);
  }

  /** État global temps réel exposé au panneau des mises à jour (graphique, KPI, mode direct). */
  getMonitorState(): DownloadMonitorState {
    return {
      mode: this.cefConnected ? 'cef' : 'fallback',
      cefMarkerPresent: this.cefMarker,
      allPaused: this.isPaused,
      throttlingSuspended: this.cefConnected ? this.cefThrottlingSuspended : false,
      ...(this.activeAppId ? { activeGameId: `steam:${this.activeAppId}` } : {}),
      networkBytesPerSecond: Math.round(this.currentNetworkBytesPerSecond),
      peakNetworkBytesPerSecond: Math.round(this.peakNetworkBytesPerSecond),
      diskBytesPerSecond: Math.round(this.currentDiskBytesPerSecond),
      sessionDownloadedBytes: Math.round(this.sessionDownloadedBytes),
      history: this.history.map((s) => ({ ...s })),
    };
  }

  /** Force la vérification du marqueur `.cef-enable-remote-debugging` (ex. après bascule dans Réglages). */
  async refreshCefStatus(): Promise<{ cefMarkerPresent: boolean; connected: boolean }> {
    if (this.deps.cefMarkerPresent) {
      this.cefMarker = await this.deps.cefMarkerPresent().catch(() => false);
      this.cefMarkerCheckedAt = this.now();
    }
    if (this.deps.cef) {
      const snap = await this.deps.cef.poll().catch(() => null);
      if (snap) {
        this.applyCefSnapshot(snap, this.now());
      } else {
        this.cefConnected = false;
      }
    }
    return { cefMarkerPresent: this.cefMarker, connected: this.cefConnected };
  }

  /** N° 89 : suspend le démarrage des mises à jour en attente pendant qu'un jeu tourne. */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.emitWaitingPositions();
  }

  /** N° 89 : reprend la file des mises à jour en attente en fin de partie. */
  async resume(): Promise<void> {
    if (!this.paused) return;
    this.paused = false;
    this.emitWaitingPositions();
    // Fin de partie (automatique) : aucune commande n'est envoyée à Steam sans un clic.
    if (!this.current && this.now() >= this.nextStartAt) await this.startNext();
  }

  /** Met en pause toutes les mises à jour (CEF : pause Steam réelle ; repli : pause la file). */
  async pauseAll(): Promise<void> {
    this.globalPauseFor = null;
    this.pause();
    if (this.cefConnected && this.deps.cef) {
      const ok = await this.deps.cef.setAllPaused(true).catch(() => false);
      if (ok) {
        this.cefAllPaused = true;
        await this.syncCefNow();
      }
    }
  }

  /** Reprend toutes les mises à jour en pause. */
  async resumeAll(): Promise<void> {
    this.globalPauseFor = null;
    this.pausedApps.clear();
    this.cefPausedByUser.clear();
    this.failed.clear();
    if (this.cefConnected && this.deps.cef) {
      this.paused = false;
      const ok = await this.deps.cef.setAllPaused(false).catch(() => false);
      if (ok) {
        this.cefAllPaused = false;
        await this.syncCefNow();
      }
      return;
    }
    this.paused = false;
    this.emitWaitingPositions();
    if (this.current?.suspended) {
      await this.resumeGame(this.current.appId);
    } else if (!this.current) {
      await this.startNext();
    }
  }

  /** Met en pause un seul jeu. */
  async pauseGame(appId: string): Promise<void> {
    if (!/^\d+$/.test(appId)) return;
    if (this.cefConnected && this.deps.cef) {
      const items = this.lastCefSnap?.items ?? [];
      const activeId = this.lastCefSnap?.overview?.update_appid ? String(this.lastCefSnap.overview.update_appid) : undefined;
      const queuedOthers = items.filter(
        (it) => !it.completed && String(it.appid) !== appId && !it.paused && ((it.queue_index ?? -1) >= 0 || it.active),
      );
      const onlyActive = activeId === appId && queuedOthers.length === 0;
      const ok = await this.deps.cef.pauseApp(appId, onlyActive).catch(() => false);
      if (ok) {
        if (onlyActive) this.globalPauseFor = appId;
        else this.cefPausedByUser.add(appId);
        await this.syncCefNow();
        return;
      }
    }
    // Mode standard (repli)
    if (this.waiting.includes(appId)) {
      this.pausedApps.add(appId);
      this.deps.onState(appId, { status: 'paused', source: 'log' });
      this.emitWaitingPositions();
      return;
    }
    if (this.current?.appId === appId) {
      this.current.suspended = true;
      this.current.rate = undefined;
      this.current.diskRate = undefined;
      this.emitTracked(this.current);
      return;
    }
    const ext = this.external.get(appId);
    if (ext) {
      ext.suspended = true;
      ext.rate = undefined;
      ext.diskRate = undefined;
      this.emitTracked(ext);
    }
  }

  /** Reprend (ou relance après erreur) un jeu précis. */
  async resumeGame(appId: string): Promise<void> {
    if (!/^\d+$/.test(appId)) return;
    this.failed.delete(appId);
    this.pausedApps.delete(appId);
    this.cefPausedByUser.delete(appId);
    this.gaveUp.delete(appId);

    if (this.cefConnected && this.deps.cef) {
      const snapItem = this.lastCefSnap?.items.find((it) => String(it.appid) === appId);
      const isInCefQueue =
        this.cefActiveOrQueued.has(appId) ||
        Boolean(snapItem?.active) ||
        Boolean(snapItem?.paused) ||
        (typeof snapItem?.queue_index === 'number' && snapItem.queue_index >= 0);
      if (isInCefQueue) {
        // Ne relance que ce jeu : la pause globale n'est défaite que si ArcadeX l'a faite pour lui.
        const reenableAll = this.globalPauseFor === appId;
        const ok = await this.deps.cef.resumeApp(appId, reenableAll).catch(() => false);
        if (ok) {
          if (reenableAll) this.globalPauseFor = null;
          await this.syncCefNow();
          return;
        }
      } else {
        await this.enqueue([appId]);
        return;
      }
    }

    if (this.current?.appId === appId) {
      // Relancer ne passe jamais par une vérification des fichiers silencieuse : on la propose.
      this.current = null;
      await this.askVerify(appId, this.cefConnected ? this.lastCefSnap : null, { source: 'log' }, t("Steam n'a pas démarré la mise à jour"));
      if (!this.paused) await this.startNext();
      return;
    }

    if (this.waiting.includes(appId)) {
      this.emitWaitingPositions();
      if (!this.current && !this.paused) await this.startNext();
      return;
    }

    await this.enqueue([appId]);
  }

  /** Passe un jeu en tête de file et le démarre immédiatement (met en attente celui en cours). */
  async prioritize(appId: string): Promise<void> {
    if (!/^\d+$/.test(appId)) return;
    this.failed.delete(appId);
    this.pausedApps.delete(appId);
    this.cefPausedByUser.delete(appId);
    this.gaveUp.delete(appId);

    if (this.cefConnected && this.deps.cef) {
      if (this.globalPauseFor === appId) {
        if (await this.deps.cef.resumeApp(appId, true).catch(() => false)) this.globalPauseFor = null;
      }
      const ok = await this.deps.cef.prioritizeApp(appId).catch(() => false);
      if (ok) {
        this.paused = false;
        await this.syncCefNow();
        return;
      }
    }

    // Mode standard : la seule commande possible serait la vérification complète des fichiers, envoyée
    // uniquement sur clic explicite. On ne déloge donc pas le jeu suivi : `appId` passe en tête de file.
    if (this.current?.appId === appId) {
      if (this.current.suspended) await this.resumeGame(appId);
      return;
    }
    const existingIdx = this.waiting.indexOf(appId);
    if (existingIdx < 0) {
      if (!this.external.has(appId)) await this.enqueue([appId]);
      return;
    }
    this.waiting.splice(existingIdx, 1);
    this.waiting.unshift(appId);
    this.emitWaitingPositions();
    if (!this.current && !this.paused) await this.startNext();
  }

  /** Déplace un jeu d'un cran vers le haut ou vers le bas dans la file d'attente. */
  async move(appId: string, direction: 'up' | 'down'): Promise<void> {
    if (!/^\d+$/.test(appId)) return;
    if (this.cefConnected && this.deps.cef) {
      const ok = await (direction === 'up' ? this.deps.cef.moveUp(appId) : this.deps.cef.moveDown(appId)).catch(() => false);
      if (ok) {
        await this.syncCefNow();
        return;
      }
    }
    const idx = this.waiting.indexOf(appId);
    if (idx < 0) return;
    if (direction === 'up') {
      if (idx === 0) {
        if (this.current) await this.prioritize(appId);
        return;
      }
      [this.waiting[idx - 1], this.waiting[idx]] = [this.waiting[idx], this.waiting[idx - 1]];
    } else {
      if (idx >= this.waiting.length - 1) return;
      [this.waiting[idx + 1], this.waiting[idx]] = [this.waiting[idx], this.waiting[idx + 1]];
    }
    this.emitWaitingPositions();
  }

  /** Suspend ou rétablit la limite de bande passante Steam (mode CEF). */
  async setThrottling(suspended: boolean): Promise<void> {
    if (!this.cefConnected || !this.deps.cef) return;
    const ok = await this.deps.cef.setThrottlingSuspended(suspended).catch(() => false);
    if (ok) {
      this.cefThrottlingSuspended = suspended;
      await this.syncCefNow();
    }
  }

  /** Bascule le lancement automatique du jeu à la fin de sa mise à jour (mode CEF). */
  async setLaunchOnComplete(appId: string): Promise<void> {
    if (!/^\d+$/.test(appId) || !this.cefConnected || !this.deps.cef) return;
    const ok = await this.deps.cef.setLaunchOnComplete(appId).catch(() => false);
    if (ok) await this.syncCefNow();
  }

  /**
   * Met des jeux en file. `noTrigger` : Steam va s'en occuper de lui-même (installation préparée par
   * ArcadeX) ; on attend `graceMs` avant le repli `validate` s'il ne se passe rien.
   *
   * Retourne un résultat vérifié par jeu : en mode CEF, aucun jeu n'est déclaré démarré ou en file
   * tant que l'état relu chez Steam ne l'a pas confirmé (escalade en 3 échelons).
   */
  async enqueue(appIds: string[], opts: { noTrigger?: boolean; graceMs?: number } = {}): Promise<UpdateRequestResult[]> {
    await this.ready;
    const cleanIds = appIds.filter((id) => /^\d+$/.test(id));
    if (!cleanIds.length) return [];

    // Mode CEF : vérification obligatoire par relecture de l'état Steam + escalade en 3 échelons.
    if (this.cefConnected && this.deps.cef && !opts.noTrigger) {
      const results: UpdateRequestResult[] = [];
      let anyConfirmedActive = false;
      for (let i = 0; i < cleanIds.length; i++) {
        const id = cleanIds[i];
        if (!this.cefConnected) {
          // Pont CEF perdu sur un jeu précédent : les restants basculent en mode standard (sans commande automatique).
          await this.enqueueFallback(cleanIds.slice(i), opts);
          for (const restId of cleanIds.slice(i)) {
            results.push({ gameId: `steam:${restId}`, status: 'cef-lost', tier: 3 });
          }
          break;
        }
        const res = await this.enqueueOneCef(id, !this.activeAppId && !anyConfirmedActive && !this.cefAllPaused);
        if (res.status === 'started') anyConfirmedActive = true;
        results.push(res);
      }
      return results;
    }

    // Mode standard (repli) : installation préparée par ArcadeX, suivie sans commande.
    if (opts.noTrigger) {
      await this.enqueueFallback(cleanIds, opts);
      return cleanIds.map((id) => ({ gameId: `steam:${id}`, status: 'fallback-started' as const, tier: 3 as const }));
    }
    // Mode standard : la seule commande possible est la vérification complète des fichiers ; elle
    // attend un clic explicite (« Vérifier les fichiers du jeu (long) »).
    const results: UpdateRequestResult[] = [];
    for (const id of cleanIds) {
      if (this.has(id) || this.external.has(id)) {
        results.push({ gameId: `steam:${id}`, status: 'fallback-started', tier: 3 });
        continue;
      }
      this.pausedApps.delete(id);
      this.gaveUp.delete(id);
      results.push(await this.askVerify(id, null, { source: 'log' }, t('En mode standard, ArcadeX ne peut lancer cette mise à jour qu’en faisant vérifier les fichiers du jeu par Steam')));
    }
    return results;
  }

  /**
   * Ce qui interdit d'envoyer `steam://validate` maintenant : un jeu en cours, les téléchargements en
   * pause dans Steam, ou le réglage « Mettre à jour seulement au lancement ». `null` : rien ne bloque.
   */
  private async validateBlocker(appId: string, snap: CefDownloadsSnapshot | null): Promise<{ status: SteamUpdateOutcomeStatus; error: string } | null> {
    const gameRunning = this.paused || (await this.deps.isGameRunning?.().catch(() => false));
    if (gameRunning) return { status: 'refused-game-running', error: t('En attente : un jeu est en cours') };
    if (snap?.overview?.paused) return { status: 'refused-paused', error: t('Téléchargements en pause dans Steam') };
    const behavior = await this.deps.appAutoUpdateBehavior?.(appId).catch(() => null);
    if (behavior === 1) {
      return { status: 'refused-only-on-launch', error: t('Ce jeu est réglé « Mettre à jour seulement au lancement » dans Steam') };
    }
    return null;
  }

  /**
   * Steam n'a pas lancé la mise à jour : nomme ce qui bloque, sinon propose la vérification des fichiers
   * (sur clic seulement). Le jeu redevient « Disponible » avec le message ; rien n'est envoyé à Steam.
   */
  private async askVerify(appId: string, snap: CefDownloadsSnapshot | null, extra: Partial<UpdateState>, message: string): Promise<UpdateRequestResult> {
    const gameId = `steam:${appId}`;
    const scheduled = extra.scheduledAt ? { scheduledAt: extra.scheduledAt } : {};
    const blocker = await this.validateBlocker(appId, snap);
    if (blocker) {
      this.failed.set(appId, { error: blocker.error, at: this.now() });
      this.deps.onState(appId, { status: 'available', ...extra, error: blocker.error });
      return { gameId, status: blocker.status, error: blocker.error, ...scheduled, tier: 3 };
    }
    this.failed.set(appId, { error: message, at: this.now(), verify: true });
    this.deps.onState(appId, { status: 'available', ...extra, error: message, verifyNeeded: true });
    return { gameId, status: 'needs-verify', error: message, ...scheduled, tier: 3 };
  }

  /**
   * Clic « Vérifier les fichiers du jeu (long) » : seul chemin qui envoie `steam://validate`. Refusé
   * (avec la raison) pendant un jeu, si les téléchargements sont en pause dans Steam ou si le jeu est
   * réglé « seulement au lancement ».
   */
  async verify(appId: string): Promise<UpdateRequestResult> {
    await this.ready;
    const gameId = `steam:${appId}`;
    if (!/^\d+$/.test(appId)) return { gameId, status: 'refused', error: t("Steam n'a pas démarré la mise à jour") };
    const existing = this.find(appId);
    if (existing && existing.how === 'validate') return { gameId, status: 'verify-sent', tier: 3 };
    const blocker = await this.validateBlocker(appId, this.cefConnected ? this.lastCefSnap : null);
    if (blocker) {
      this.failed.set(appId, { error: blocker.error, at: this.now() });
      this.deps.onState(appId, { status: 'available', source: this.cefConnected ? 'cef' : 'log', error: blocker.error });
      return { gameId, status: blocker.status, error: blocker.error, tier: 3 };
    }
    this.failed.delete(appId);
    this.pausedApps.delete(appId);
    this.gaveUp.delete(appId);
    this.noTrigger.delete(appId);
    const w = this.waiting.indexOf(appId);
    if (w >= 0) this.waiting.splice(w, 1);
    if (existing) {
      if (this.current === existing) this.current = null;
      this.external.delete(appId);
    }
    const tracked: Tracked = { ...this.fresh(appId, 'starting', false), how: 'validate', grace: VERIFY_GRACE_MS };
    if (!this.cefConnected && !this.current) this.current = tracked;
    else this.external.set(appId, tracked);
    this.emitTracked(tracked);
    this.emitWaitingPositions();
    try {
      await this.deps.trigger(appId, 'validate');
    } catch {
      if (this.current === tracked) this.current = null;
      this.external.delete(appId);
      const error = t("Steam n'a pas démarré la mise à jour");
      this.failed.set(appId, { error, at: this.now(), verify: true });
      this.deps.onState(appId, { status: 'available', error, verifyNeeded: true });
      return { gameId, status: 'refused', error, tier: 3 };
    }
    return { gameId, status: 'verify-sent', tier: 3 };
  }

  private async enqueueFallback(cleanIds: string[], opts: { noTrigger?: boolean; graceMs?: number } = {}): Promise<void> {
    for (const id of cleanIds) {
      this.failed.delete(id);
      this.pausedApps.delete(id);
      this.gaveUp.delete(id);
      if (this.has(id)) continue;
      if (opts.noTrigger) this.noTrigger.set(id, opts.graceMs ?? QUIET_CHECK_MS);
      this.waiting.push(id);
    }
    this.emitWaitingPositions();
    if (!this.current && !this.paused) {
      this.nextStartAt = 0;
      await this.startNext();
    }
  }

  private async enqueueOneCef(id: string, isFirst: boolean): Promise<UpdateRequestResult> {
    const cef = this.deps.cef!;
    const sleep = this.deps.sleep ?? defaultSleep;
    const pollMs = this.deps.verifyPollMs ?? CEF_VERIFY_POLL_MS;
    const tier1Polls = this.deps.verifyTier1Polls ?? CEF_VERIFY_TIER1_POLLS;
    const tier2Polls = this.deps.verifyTier2Polls ?? CEF_VERIFY_TIER2_POLLS;

    this.failed.delete(id);
    this.cefPausedByUser.delete(id);
    this.gaveUp.delete(id);

    const prevItem = this.lastCefSnap?.items.find((it) => String(it.appid) === id);
    const baselineBytes = prevItem?.downloaded_bytes ?? 0;
    // Sans état connu avant la demande, une entrée « terminée » est supposée ancienne.
    const completedBefore = !this.lastCefSnap || Boolean(prevItem?.completed);
    const initialScheduledAt = prevItem?.deferred_time && prevItem.deferred_time > 0
      ? new Date(prevItem.deferred_time * 1000).toISOString()
      : undefined;
    const initialTotal = prevItem?.total_bytes && prevItem.total_bytes > 0 ? prevItem.total_bytes : undefined;

    this.cefVerifying.add(id);
    // État transitoire honnête : JAMAIS `status: 'downloading'` ni ajout à `cefActiveOrQueued` avant preuve.
    this.deps.onState(id, {
      status: 'queued',
      phase: 'starting',
      source: 'cef',
      ...(initialScheduledAt ? { scheduledAt: initialScheduledAt } : {}),
      ...(initialTotal ? { bytesTotal: initialTotal, bytesDone: baselineBytes } : {}),
    });

    let lastSnap: CefDownloadsSnapshot | null = this.lastCefSnap;

    const pollAndVerify = async (
      polls: number,
    ): Promise<
      | { kind: 'started' | 'queued-verified'; snap: CefDownloadsSnapshot }
      | { kind: 'cef-lost' }
      | { kind: 'unconfirmed' }
    > => {
      for (let attempt = 0; attempt < polls; attempt++) {
        if (pollMs > 0) await sleep(pollMs);
        else await sleep(0);
        let snap = await cef.poll().catch(() => null);
        if (!snap) {
          // Une lecture ratée n'est pas une perte du contrôle direct : on relit une fois avant de conclure.
          await sleep(pollMs > 0 ? pollMs : 0);
          snap = await cef.poll().catch(() => null);
          if (!snap) return { kind: 'cef-lost' };
        }
        lastSnap = snap;
        const verified = verifyCefProgress(id, snap, baselineBytes, completedBefore);
        if (verified) return { kind: verified, snap };
      }
      return { kind: 'unconfirmed' };
    };

    const handoffCefLost = async (): Promise<UpdateRequestResult> => {
      this.cefConnected = false;
      this.lastCefSnap = null;
      this.cefVerifying.delete(id);
      for (const oldId of this.cefOwnedApps) {
        if (oldId !== id && !this.has(oldId) && !this.external.has(oldId)) this.deps.onState(oldId, null);
      }
      this.cefOwnedApps.clear();
      this.cefActiveOrQueued.clear();
      await this.enqueueFallback([id]);
      return { gameId: `steam:${id}`, status: 'cef-lost', tier: 3 };
    };

    try {
      // Échelon 1 : séquence CEF courante (`dispatchStartUpdate` ou `dispatchQueueUpdate`).
      const dispatched1 = await (isFirst ? cef.dispatchStartUpdate(id) : cef.dispatchQueueUpdate(id)).catch(() => false);
      if (dispatched1) {
        const r1 = await pollAndVerify(tier1Polls);
        if (r1.kind === 'started' || r1.kind === 'queued-verified') {
          this.cefVerifying.delete(id);
          this.applyCefSnapshot(r1.snap, this.now());
          return { gameId: `steam:${id}`, status: r1.kind, tier: 1 };
        }
        if (r1.kind === 'cef-lost') return await handoffCefLost();
      }

      // Échelon 2 : priorisation complète (`SetQueueIndex(id, 0)` + reprise).
      const dispatched2 = await cef.prioritizeApp(id).catch(() => false);
      if (dispatched2) {
        const r2 = await pollAndVerify(tier2Polls);
        if (r2.kind === 'started' || r2.kind === 'queued-verified') {
          this.cefVerifying.delete(id);
          this.applyCefSnapshot(r2.snap, this.now());
          return { gameId: `steam:${id}`, status: r2.kind, tier: 2 };
        }
        if (r2.kind === 'cef-lost') return await handoffCefLost();
      }

      // Échelon 3 : diagnostic honnête. JAMAIS de `steam://validate` automatique (vérification complète
      // des fichiers, 10 à 30 min de disque) : la cause est nommée, ou la vérification est proposée au clic.
      this.cefVerifying.delete(id);
      const diagnosis = await this.diagnoseCefRefusal(id, lastSnap);
      const item = lastSnap?.items.find((it) => String(it.appid) === id);
      const scheduledAt = item?.deferred_time && item.deferred_time > 0
        ? new Date(item.deferred_time * 1000).toISOString()
        : diagnosis.scheduledAt ?? initialScheduledAt;
      const totalBytes = item?.total_bytes && item.total_bytes > 0 ? item.total_bytes : initialTotal;
      const doneBytes = item?.downloaded_bytes ?? baselineBytes;
      const extra: Partial<UpdateState> = {
        source: 'cef',
        ...(scheduledAt ? { scheduledAt } : {}),
        ...(totalBytes ? { bytesTotal: totalBytes, bytesDone: doneBytes } : {}),
      };
      const offerVerify = diagnosis.status === 'refused-scheduled' || diagnosis.status === 'refused';
      this.failed.set(id, { error: diagnosis.error, at: this.now(), ...(offerVerify ? { verify: true } : {}) });
      this.deps.onState(id, { status: 'available', ...extra, error: diagnosis.error, ...(offerVerify ? { verifyNeeded: true } : {}) });
      if (lastSnap) this.applyCefSnapshot(lastSnap, this.now());
      return {
        gameId: `steam:${id}`,
        status: offerVerify ? 'needs-verify' : diagnosis.status,
        error: diagnosis.error,
        ...(scheduledAt ? { scheduledAt } : {}),
        tier: 3,
      };
    } finally {
      this.cefVerifying.delete(id);
    }
  }

  private async diagnoseCefRefusal(
    appId: string,
    snap: CefDownloadsSnapshot | null,
  ): Promise<{ status: SteamUpdateOutcomeStatus; error: string; scheduledAt?: string }> {
    const item = snap?.items.find((it) => String(it.appid) === appId);
    const scheduledAt = item?.deferred_time && item.deferred_time > 0
      ? new Date(item.deferred_time * 1000).toISOString()
      : undefined;

    const blocker = await this.validateBlocker(appId, snap);
    if (blocker) return { ...blocker, ...(scheduledAt ? { scheduledAt } : {}) };

    if (!snap || (!snap.overview && snap.items.length === 0 && snap.methods.length === 0)) {
      return {
        status: 'refused-steam-not-ready',
        error: t('Steam encore en démarrage, réessaie dans un instant'),
      };
    }

    if (scheduledAt) {
      const formatted = formatScheduledDate(scheduledAt);
      return {
        status: 'refused-scheduled',
        error: formatted
          ? t('Steam a gardé cette mise à jour en planification (prévue le {date})', { date: formatted })
          : t('Steam a gardé cette mise à jour en planification'),
        scheduledAt,
      };
    }

    return {
      status: 'refused',
      error: t("Steam n'a pas démarré la mise à jour"),
    };
  }

  /**
   * Le manifeste dit que Steam met ce jeu à jour (commencé avant le lancement d'ArcadeX, ou sans
   * ligne de journal lue) : on le suit comme les autres.
   */
  adopt(appId: string, phase?: UpdatePhase): void {
    if (this.cefConnected) return;
    if (!/^\d+$/.test(appId) || this.has(appId) || this.external.has(appId) || this.gaveUp.has(appId) || this.failed.has(appId)) return;
    const t = this.track(appId, phase ?? 'downloading');
    this.emitTracked(t);
  }

  /**
   * Retire un jeu de la file d'attente (ou annule son suivi).
   * Effectue le nettoyage local de manière synchrone avant tout appel CEF asynchrone.
   */
  remove(appId: string): Promise<void> {
    this.failed.delete(appId);
    this.pausedApps.delete(appId);
    this.cefPausedByUser.delete(appId);
    this.noTrigger.delete(appId);

    const i = this.waiting.indexOf(appId);
    if (i >= 0) {
      this.waiting.splice(i, 1);
      this.deps.onState(appId, null);
      this.emitWaitingPositions();
    } else if (this.current?.appId === appId && !this.cefConnected) {
      this.current = null;
      this.deps.onState(appId, null);
      this.nextStartAt = this.now() + NEXT_SETTLE_MS;
    } else if (this.external.has(appId) && !this.cefConnected) {
      this.external.delete(appId);
      this.gaveUp.add(appId);
      this.deps.onState(appId, null);
    }

    if (this.cefConnected && this.deps.cef) {
      return this.deps.cef
        .removeFromQueue(appId)
        .then(async (ok) => {
          if (ok) {
            this.cefActiveOrQueued.delete(appId);
            this.deps.onState(appId, null);
            await this.syncCefNow();
          }
        })
        .catch(() => undefined);
    }
    return Promise.resolve();
  }

  private emitWaitingPositions(): void {
    const basePos = this.current ? 1 : 0;
    let activePos = basePos;
    for (const id of this.waiting) {
      const isPaused = this.paused || this.pausedApps.has(id);
      this.deps.onState(id, isPaused ? { status: 'paused', source: 'log' } : { status: 'queued', queuePosition: activePos++, source: 'log' });
    }
  }

  private fresh(appId: string, phase: UpdatePhase, seen: boolean): Tracked {
    const known = this.knownTotals.get(appId);
    const t = this.now();
    return {
      appId,
      lastActivity: t,
      startedAt: new Date(t).toISOString(),
      phase,
      seen,
      grace: RETRY_MS,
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

  /**
   * Passe au jeu suivant de la file. AUCUNE commande n'est envoyée à Steam ici (fin du jeu précédent,
   * fin de partie, bascule après perte du contrôle direct…) : chaque commande `steam://` fait apparaître
   * une fenêtre Steam et `validate` relit tout le jeu. Un jeu qui aurait besoin d'une commande redevient
   * « Disponible » avec la cause (jeu en cours, pause Steam…) ou la proposition de vérification au clic.
   */
  private async startNext(): Promise<void> {
    for (;;) {
      if (this.paused) return;
      // Cherche le premier jeu en attente qui n'est pas mis en pause individuellement.
      const idx = this.waiting.findIndex((id) => !this.pausedApps.has(id));
      if (idx < 0) {
        this.current = null;
        return;
      }
      const [appId] = this.waiting.splice(idx, 1);
      const grace = this.noTrigger.get(appId);
      this.noTrigger.delete(appId);
      // Déjà suivi parce que Steam s'en occupait de lui-même : on garde ce qu'on sait.
      const prev = this.external.get(appId);
      this.external.delete(appId);

      if (prev) {
        this.current = { ...prev, lastActivity: this.now() };
        this.emitTracked(this.current);
        this.emitWaitingPositions();
        return;
      }

      if (grace !== undefined) {
        // Installation préparée par ArcadeX (`installInApp`) : Steam la détecte tout seul au redémarrage.
        this.current = { ...this.fresh(appId, 'preallocating', false), how: 'none', grace };
        this.emitTracked(this.current);
        this.emitWaitingPositions();
        return;
      }

      this.emitWaitingPositions();
      await this.askVerify(appId, this.cefConnected ? this.lastCefSnap : null, { source: 'log' }, t("Steam n'a pas démarré la mise à jour"));
    }
  }

  private computeEta(done: number, total: number, rate?: number): number | undefined {
    if (!rate || rate <= 0 || total <= 0 || done >= total) return undefined;
    return validEta((total - done) / rate);
  }

  private emitTracked(c: Tracked): void {
    const u: UpdateState = {
      status: c.suspended ? 'paused' : 'downloading',
      phase: c.phase,
      source: 'log',
      startedAt: c.startedAt,
      ...(c === this.current ? { queuePosition: 0 } : {}),
    };
    if (c.error) u.error = c.error;

    let total: number | undefined;
    let done: number | undefined;
    if (c.phase === 'starting' && !c.seen) {
      // Tant que Steam n'a pas confirmé le démarrage, on évite d'afficher un faux « 0 % ».
      total = undefined;
      done = undefined;
    } else if (c.phase === 'verifying') {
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
      u.bytesDone = Math.round(done);
    }

    if (c.stageTotal && c.stageTotal > 0 && c.seen) {
      u.stageTotal = c.stageTotal;
      u.stagedBytes = Math.max(0, Math.min(Math.round(c.stageTotal * MAX_ESTIMATE), Math.round(c.staged)));
    }

    const rate = c.rate ?? (c.phase === 'downloading' ? this.logRate : undefined);
    if (!c.suspended && rate && rate > 0 && c.phase !== 'starting' && c.phase !== 'preallocating' && c.phase !== 'finishing') {
      u.bytesPerSecond = Math.round(rate);
      if (total && done !== undefined) {
        const eta = this.computeEta(done, total, rate);
        if (eta !== undefined) u.etaSeconds = eta;
      }
    }
    if (c.peakRate && c.peakRate > 0) u.peakBytesPerSecond = Math.round(c.peakRate);
    if (!c.suspended && c.diskRate && c.diskRate > 0) u.diskBytesPerSecond = Math.round(c.diskRate);

    this.deps.onState(c.appId, u);
  }

  /** Fin d'un jeu suivi. `done` : Steam l'a terminé (sinon : abandon ou échec). */
  private async end(c: Tracked, done: boolean, error?: string): Promise<void> {
    if (done) {
      this.knownTotals.delete(c.appId);
      this.failed.delete(c.appId);
      this.deps.onFinished?.(c.appId);
      this.deps.onState(c.appId, null);
    } else if (error) {
      this.failed.set(c.appId, { error, at: this.now() });
      this.deps.onState(c.appId, { status: 'paused', phase: 'starting', error, source: 'log' });
    } else {
      this.gaveUp.add(c.appId);
      this.deps.onState(c.appId, null);
    }

    if (this.current === c) {
      this.current = null;
      if (this.waiting.some((id) => !this.pausedApps.has(id)) && !this.paused) {
        // Laisse Steam achever le nettoyage du planificateur avant de lancer le jeu suivant.
        this.nextStartAt = this.now() + NEXT_SETTLE_MS;
      }
    } else {
      this.external.delete(c.appId);
    }
    this.emitWaitingPositions();
  }

  private recordTelemetry(t: number, activeAppId: string | undefined, netRate: number, diskRate: number, appBytes?: [string, number]): void {
    this.activeAppId = activeAppId;
    this.currentNetworkBytesPerSecond = Math.max(0, netRate);
    this.currentDiskBytesPerSecond = Math.max(0, diskRate);
    if (this.currentNetworkBytesPerSecond > this.peakNetworkBytesPerSecond) {
      this.peakNetworkBytesPerSecond = this.currentNetworkBytesPerSecond;
    }
    if (appBytes) {
      const [id, bytes] = appBytes;
      const prev = this.lastBytesByApp.get(id);
      if (prev !== undefined && bytes > prev) {
        this.sessionDownloadedBytes += bytes - prev;
      }
      this.lastBytesByApp.set(id, bytes);
    }
    if (activeAppId || netRate > 0 || diskRate > 0) {
      const last = this.history[this.history.length - 1];
      if (!last || t - last.t >= 900) {
        this.history.push({ t, net: Math.round(Math.max(0, netRate)), disk: Math.round(Math.max(0, diskRate)) });
        if (this.history.length > MAX_HISTORY) this.history.shift();
      }
    }
  }

  private async syncCefNow(): Promise<void> {
    if (!this.deps.cef) return;
    const snap = await this.deps.cef.poll().catch(() => null);
    if (snap) this.applyCefSnapshot(snap, this.now());
  }

  private applyCefSnapshot(snap: CefDownloadsSnapshot, t: number): void {
    this.cefConnected = true;
    this.lastCefSnap = snap;
    const ov: CefDownloadOverview | null = snap.overview;
    const items: CefDownloadItem[] = snap.items;
    const globalPaused = Boolean(ov?.paused);
    this.cefAllPaused = globalPaused;
    this.cefThrottlingSuspended = Boolean(ov?.throttling_suspended);

    const activeAppId = ov?.update_appid && ov.update_appid > 0 ? String(ov.update_appid) : undefined;
    const prevActiveOrQueued = new Set(this.cefActiveOrQueued);
    const nextOwned = new Set<string>();
    const nextActiveOrQueued = new Set<string>();

    // Trie les éléments en file par `queue_index` pour des positions 1, 2, 3… propres.
    const queuedItems = items
      .filter((it) => !it.completed && String(it.appid) !== activeAppId && !it.active && typeof it.queue_index === 'number' && it.queue_index >= 0)
      .sort((a, b) => (a.queue_index ?? 0) - (b.queue_index ?? 0));
    const queuePosMap = new Map<string, number>();
    queuedItems.forEach((it, idx) => queuePosMap.set(String(it.appid), idx + (activeAppId ? 1 : 0)));

    let activeBytesPair: [string, number] | undefined;

    for (const it of items) {
      if (!it || typeof it.appid !== 'number' || it.appid <= 0) continue;
      const appId = String(it.appid);

      if (it.completed) {
        if (prevActiveOrQueued.has(appId)) {
          this.cefPausedByUser.delete(appId);
          this.failed.delete(appId);
          this.deps.onFinished?.(appId);
          this.deps.onState(appId, null);
        }
        continue;
      }

      const isActive = Boolean(it.active) || appId === activeAppId;
      const isQueued = queuePosMap.has(appId);
      const isUserPaused = Boolean(it.paused) || this.cefPausedByUser.has(appId);

      if (isActive) {
        nextOwned.add(appId);
        nextActiveOrQueued.add(appId);
        this.cefPausedByUser.delete(appId);
        this.failed.delete(appId);

        const phase = mapCefStateToPhase(ov?.update_state);
        const itemPaused = globalPaused || Boolean(it.paused);
        const dlDone = ov?.update_bytes_downloaded ?? it.downloaded_bytes ?? 0;
        const dlTotal = ov?.update_bytes_to_download ?? it.total_bytes ?? 0;
        const stageDone = ov?.update_bytes_staged ?? 0;
        const stageTotal = ov?.update_bytes_to_stage ?? 0;
        const procDone = ov?.update_bytes_processed ?? 0;
        const procTotal = ov?.update_bytes_to_process ?? 0;

        let bytesDone = dlDone;
        let bytesTotal = dlTotal;
        if (dlTotal <= 0 && phase === 'verifying' && procTotal > 0) {
          bytesDone = procDone;
          bytesTotal = procTotal;
        } else if (dlTotal <= 0 && stageTotal > 0) {
          bytesDone = stageDone;
          bytesTotal = stageTotal;
        }

        const netRate = itemPaused ? 0 : Math.max(0, ov?.update_network_bytes_per_second ?? 0);
        const diskRate = itemPaused ? 0 : Math.max(0, ov?.update_disc_bytes_per_second ?? 0);
        const peakRate = Math.max(0, ov?.update_peak_network_bytes_per_second ?? 0);
        const eta = itemPaused ? undefined : validEta(ov?.update_seconds_remaining);

        const state: UpdateState = {
          status: itemPaused ? 'paused' : 'downloading',
          phase,
          source: 'cef',
          queuePosition: 0,
          ...(bytesTotal > 0 ? { bytesTotal, bytesDone: Math.min(bytesTotal, Math.max(0, bytesDone)) } : bytesDone > 0 ? { bytesDone } : {}),
          ...(stageTotal > 0 ? { stageTotal, stagedBytes: Math.min(stageTotal, Math.max(0, stageDone)) } : {}),
          ...(netRate > 0 ? { bytesPerSecond: Math.round(netRate) } : {}),
          ...(peakRate > 0 ? { peakBytesPerSecond: Math.round(peakRate) } : {}),
          ...(diskRate > 0 ? { diskBytesPerSecond: Math.round(diskRate) } : {}),
          ...(eta !== undefined ? { etaSeconds: eta } : {}),
          ...(ov?.update_start_time && ov.update_start_time > 0 ? { startedAt: new Date(ov.update_start_time * 1000).toISOString() } : {}),
          ...(it.launch_on_completion ? { launchOnComplete: true } : {}),
          ...(it.update_error ? { error: formatSteamError(it.update_error) } : {}),
          ...(ov?.update_is_shader ? { isShader: true } : {}),
          ...(ov?.update_is_workshop ? { isWorkshop: true } : {}),
          ...(ov?.lan_peer_hostname ? { lanPeer: ov.lan_peer_hostname } : {}),
        };
        this.external.delete(appId);
        this.deps.onState(appId, state);
        activeBytesPair = [appId, dlDone];
      } else if (isQueued) {
        nextOwned.add(appId);
        nextActiveOrQueued.add(appId);
        this.external.delete(appId);
        if (!globalPaused && !it.paused) this.failed.delete(appId);
        const state: UpdateState = {
          status: globalPaused || it.paused ? 'paused' : 'queued',
          source: 'cef',
          queuePosition: queuePosMap.get(appId),
          ...(it.total_bytes && it.total_bytes > 0 ? { bytesTotal: it.total_bytes, bytesDone: it.downloaded_bytes ?? 0 } : {}),
          ...(it.launch_on_completion ? { launchOnComplete: true } : {}),
          ...(it.update_error ? { error: formatSteamError(it.update_error) } : {}),
        };
        this.deps.onState(appId, state);
      } else if (isUserPaused || ((it.downloaded_bytes ?? 0) > 0 && !it.deferred_time)) {
        nextOwned.add(appId);
        nextActiveOrQueued.add(appId);
        const state: UpdateState = {
          status: 'paused',
          source: 'cef',
          ...(it.total_bytes && it.total_bytes > 0 ? { bytesTotal: it.total_bytes, bytesDone: it.downloaded_bytes ?? 0 } : {}),
          ...(it.deferred_time && it.deferred_time > 0 ? { scheduledAt: new Date(it.deferred_time * 1000).toISOString() } : {}),
          ...(it.launch_on_completion ? { launchOnComplete: true } : {}),
          ...(it.update_error ? { error: formatSteamError(it.update_error) } : {}),
        };
        this.deps.onState(appId, state);
      } else if (it.deferred_time && it.deferred_time > 0) {
        if (this.cefVerifying.has(appId) || this.current?.appId === appId || this.external.has(appId)) {
          continue;
        }
        // Mise à jour planifiée dans Steam : on enrichit `available` avec la taille, l'heure et un éventuel refus mémorisé.
        nextOwned.add(appId);
        const sticky = this.failed.get(appId);
        const err = it.update_error ? formatSteamError(it.update_error) : sticky?.error;
        const state: UpdateState = {
          status: 'available',
          source: 'cef',
          scheduledAt: new Date(it.deferred_time * 1000).toISOString(),
          ...(it.total_bytes && it.total_bytes > 0 ? { bytesTotal: it.total_bytes, bytesDone: it.downloaded_bytes ?? 0 } : {}),
          ...(err ? { error: err } : {}),
          ...(sticky?.verify ? { verifyNeeded: true } : {}),
        };
        this.deps.onState(appId, state);
      }
    }

    // Si `overview.update_appid` est actif mais absent de `items` (cas transitoire au tout début) :
    if (activeAppId && !nextOwned.has(activeAppId)) {
      nextOwned.add(activeAppId);
      nextActiveOrQueued.add(activeAppId);
      const phase = mapCefStateToPhase(ov?.update_state);
      const netRate = globalPaused ? 0 : Math.max(0, ov?.update_network_bytes_per_second ?? 0);
      const diskRate = globalPaused ? 0 : Math.max(0, ov?.update_disc_bytes_per_second ?? 0);
      const dlDone = ov?.update_bytes_downloaded ?? 0;
      const dlTotal = ov?.update_bytes_to_download ?? 0;
      this.deps.onState(activeAppId, {
        status: globalPaused ? 'paused' : 'downloading',
        phase,
        source: 'cef',
        queuePosition: 0,
        ...(dlTotal > 0 ? { bytesTotal: dlTotal, bytesDone: Math.min(dlTotal, Math.max(0, dlDone)) } : {}),
        ...(netRate > 0 ? { bytesPerSecond: Math.round(netRate) } : {}),
        ...(diskRate > 0 ? { diskBytesPerSecond: Math.round(diskRate) } : {}),
      });
      activeBytesPair = [activeAppId, dlDone];
    }

    // Nettoie les jeux qui ne sont plus dans le snapshot CEF.
    for (const oldId of this.cefOwnedApps) {
      if (!nextOwned.has(oldId) && !this.cefVerifying.has(oldId) && this.current?.appId !== oldId && !this.external.has(oldId)) {
        this.deps.onState(oldId, null);
      }
    }

    // Détecte une fin de mise à jour si un jeu actif/en file a disparu complètement de `items`.
    for (const oldId of prevActiveOrQueued) {
      if (!nextActiveOrQueued.has(oldId) && !items.some((it) => String(it.appid) === oldId)) {
        void this.deps
          .isUpToDate(oldId)
          .then((ok) => {
            if (ok) this.deps.onFinished?.(oldId);
          })
          .catch(() => undefined);
      }
    }

    this.cefOwnedApps = nextOwned;
    this.cefActiveOrQueued = nextActiveOrQueued;

    const netRate = globalPaused ? 0 : Math.max(0, ov?.update_network_bytes_per_second ?? 0);
    const diskRate = globalPaused ? 0 : Math.max(0, ov?.update_disc_bytes_per_second ?? 0);
    const ovPeak = Math.max(0, ov?.update_peak_network_bytes_per_second ?? 0);
    if (ovPeak > this.peakNetworkBytesPerSecond) this.peakNetworkBytesPerSecond = ovPeak;
    this.recordTelemetry(t, activeAppId && !globalPaused ? activeAppId : undefined, netRate, diskRate, activeBytesPair);
  }

  /** À appeler régulièrement (≈ 1,5 s) : avance la file et rafraîchit la progression affichée. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.ready;
      const t = this.now();

      if (this.deps.cefMarkerPresent && t - this.cefMarkerCheckedAt >= MARKER_CHECK_MS) {
        this.cefMarkerCheckedAt = t;
        this.cefMarker = await this.deps.cefMarkerPresent().catch(() => false);
      }

      // 1) Essaye d'abord le moteur direct Steam (CEF) s'il est disponible.
      if (this.deps.cef) {
        const snap = await this.deps.cef.poll().catch(() => null);
        if (snap) {
          this.cefMisses = 0;
          this.applyCefSnapshot(snap, t);
          if (this.current || this.external.size > 0) {
            // Un jeu est suivi en repli (échelon 3) pendant que CEF reste connecté : on avance son suivi journal.
            await this.step(t);
          } else {
            // On continue de drainer `content_log.txt` silencieusement pour garder l'offset à jour en cas de bascule.
            const lines = await this.deps.readLog().catch(() => [] as string[]);
            this.replay(lines);
          }
          return;
        }
        if (this.cefConnected) {
          // Une seule lecture ratée (Steam occupé) ne fait pas basculer : il en faut plusieurs d'affilée.
          this.cefMisses += 1;
          if (this.cefMisses < CEF_LOST_AFTER_MISSES) return;
          // CEF vient de se déconnecter (ex. Steam fermé ou redémarré) : on rend la main au repli.
          this.cefMisses = 0;
          this.cefConnected = false;
          this.lastCefSnap = null;
          for (const oldId of this.cefOwnedApps) {
            if (!this.has(oldId) && !this.external.has(oldId)) this.deps.onState(oldId, null);
          }
          this.cefOwnedApps.clear();
          this.cefActiveOrQueued.clear();
        }
      }

      // 2) Moteur standard (journal + I/O + manifestes ACF).
      await this.step(t);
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

  private async step(t: number): Promise<void> {
    // Si un jeu vient de finir et que le délai de stabilisation est écoulé, on lance le suivant.
    if (!this.current && !this.paused && this.waiting.some((id) => !this.pausedApps.has(id)) && t >= this.nextStartAt) {
      await this.startNext();
    }

    const lines = await this.deps.readLog().catch(() => [] as string[]);
    const ended = new Set<Tracked>();
    for (const line of lines) {
      const e = parseContentLogLine(line);
      if (!e) continue;
      if (e.kind === 'rate') {
        this.logRate = e.bytesPerSecond;
        continue;
      }
      if (e.kind === 'client_restart') {
        this.io = null;
        continue;
      }
      if (e.kind === 'delayed') {
        // NE JAMAIS marquer `seen = true` ni réinitialiser `lastActivity` : Steam a reporté le jeu !
        continue;
      }
      if (e.kind === 'started') this.rememberTotals(e.appId, e.download, e.stage);
      let c = this.find(e.appId);
      // Steam travaille sur un jeu de lui-même : on le suit aussi (seulement quand le travail commence).
      if (!c && (e.kind === 'started' || e.kind === 'phase')) {
        this.gaveUp.delete(e.appId);
        this.failed.delete(e.appId);
        c = this.track(e.appId, e.kind === 'phase' ? e.phase : 'downloading');
      }
      if (!c || ended.has(c)) continue;
      c.lastActivity = t;
      c.seen = true;
      if (e.kind === 'started') {
        if (e.download > 0) c.downloadTotal = e.download;
        if (e.stage > 0) c.stageTotal = e.stage;
        c.downloaded = e.downloadDone ?? 0;
        c.staged = e.stageDone ?? 0;
        c.acf = undefined;
        c.suspended = false;
        c.error = undefined;
        if (c.phase !== 'verifying') this.setPhase(c, 'downloading');
        this.deps.onStarted?.(c.appId);
      } else if (e.kind === 'phase') {
        this.setPhase(c, e.phase);
        c.suspended = false;
        c.error = undefined;
      } else if (e.kind === 'activity') {
        c.suspended = false;
        c.error = undefined;
        if (c.phase === 'starting') this.setPhase(c, 'preallocating');
      } else if (e.kind === 'suspended') {
        c.suspended = true;
        c.rate = undefined;
        c.diskRate = undefined;
      } else if (e.kind === 'error') {
        c.suspended = true;
        c.rate = undefined;
        c.diskRate = undefined;
        c.error = formatSteamError(e.reason);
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
      if (c !== active && (c.seen || c.phase !== 'starting')) await this.readAcf(c, t);
      if (await this.checkEnd(c, t)) continue;
      if (c === this.current || this.external.has(c.appId)) this.emitTracked(c);
    }

    // Met à jour la télémétrie globale du panneau.
    if (active && !ended.has(active)) {
      const netRate = active.phase === 'downloading' ? (active.rate ?? this.logRate ?? 0) : 0;
      const diskRate = active.diskRate ?? (active.phase === 'installing' || active.phase === 'verifying' ? (active.rate ?? 0) : 0);
      this.recordTelemetry(t, active.appId, netRate, diskRate, [active.appId, active.downloaded]);
    } else {
      this.recordTelemetry(t, undefined, 0, 0);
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
    const delta =
      io && prev && prev.t < t
        ? {
            read: Math.max(0, io.read - prev.read),
            write: Math.max(0, io.write - prev.write),
            net: io.net !== undefined && prev.net !== undefined ? Math.max(0, io.net - prev.net) : undefined,
          }
        : null;

    if (delta && prev && t > prev.t) {
      const span = t - prev.t;
      const diskInstant = ((delta.read + delta.write) * 1000) / span;
      c.diskRate = c.diskRate === undefined ? diskInstant : c.diskRate * 0.6 + diskInstant * 0.4;
    }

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
      if (delta && delta.write > 0) c.staged += delta.write;
    } else if (c.phase === 'installing') {
      if (delta && delta.write > 0) c.staged += delta.write;
    }
    await this.readAcf(c, t);

    if (c.phase !== phaseBefore) return;
    const nowVal = value();
    if (nowVal > was) {
      c.lastActivity = t;
      const span = delta && prev ? t - prev.t : dt;
      if (span > 0) {
        const instant = ((nowVal - was) * 1000) / span;
        c.rate = c.rate === undefined ? instant : c.rate * 0.6 + instant * 0.4;
        if (c.phase === 'downloading' && c.rate > (c.peakRate ?? 0)) c.peakRate = c.rate;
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

  /** Fin éventuelle (manifeste à jour, réessai `validate`, erreur ou abandon). true si le jeu n'est plus suivi ici. */
  private async checkEnd(c: Tracked, now: number): Promise<boolean> {
    const quiet = now - c.lastActivity;
    if (quiet >= QUIET_CHECK_MS && (c.lastUpToDateCheck === undefined || now - c.lastUpToDateCheck >= UP_TO_DATE_EVERY_MS)) {
      c.lastUpToDateCheck = now;
      if (await this.deps.isUpToDate(c.appId).catch(() => false)) {
        await this.end(c, true);
        return true;
      }
    }

    // Steam n'a toujours pas réagi au démarrage : vérifie d'abord s'il est déjà à jour, sinon signale
    // l'échec. Aucun réessai automatique : chaque commande Steam ferait apparaître sa fenêtre.
    if ((c === this.current || c.how === 'validate') && !c.seen && !c.suspended && quiet >= c.grace) {
      if (await this.deps.isUpToDate(c.appId).catch(() => false)) {
        await this.end(c, true);
        return true;
      }
      await this.end(c, false, t("Steam n'a pas démarré la mise à jour"));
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
