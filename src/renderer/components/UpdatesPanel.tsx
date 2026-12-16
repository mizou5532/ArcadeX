import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Gauge,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { formatBytes } from '@shared/format';
import { hasUpdate } from '@shared/library';
import type { DownloadMonitorState, DownloadSpeedSample, Game, UpdatePhase, UpdateState } from '@shared/types';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { actionErrorMessage } from '../toast';
import { beginUpdateRequest, endUpdateRequest } from '../update-requests';
import { PlatformBadge } from './PlatformBadge';
import { CoverArt } from './ArtImage';
import { useReducedMotionPref } from '../appearance';
import { locale, t } from '@shared/i18n';

const PHASE_LABEL: Record<UpdatePhase, string> = {
  get starting() { return t('Démarrage'); },
  get verifying() { return t('Vérification'); },
  get preallocating() { return t('Préparation'); },
  get downloading() { return t('Téléchargement'); },
  get installing() { return t('Installation'); },
  get finishing() { return t('Finalisation'); },
};

function formatEta(seconds: number): string {
  const sec = Math.max(0, seconds);
  if (sec < 60) return '< 1 min';
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${Math.floor(sec / 3600)} h ${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`;
}

export function formatRate(bytesPerSecond: number): string {
  if (!bytesPerSecond || bytesPerSecond <= 0) return `${formatBytes(0)}/s`;
  return `${formatBytes(bytesPerSecond)}/s`;
}

/** N° 68 : « 12,3 Mo/s · 4 min » (vitesse et temps restant). */
export function speedAndEta(u: UpdateState | null | undefined): string | null {
  if (!u?.bytesPerSecond || u.bytesPerSecond <= 0) return null;
  const speed = `${formatBytes(u.bytesPerSecond)}/s`;
  if (u.etaSeconds !== undefined && u.etaSeconds > 0) return `${speed} · ${formatEta(u.etaSeconds)}`;
  if (!u.bytesTotal || u.bytesDone === undefined) return speed;
  const sec = Math.max(0, (u.bytesTotal - u.bytesDone) / u.bytesPerSecond);
  return `${speed} · ${formatEta(sec)}`;
}

/** Une mise à jour terminée reste affichée « Terminée » pendant ce délai. */
const FINISHED_VISIBLE_MS = 15 * 60_000;

/** « à l'instant » / « il y a 3 min ». */
function finishedAgo(iso: string, now: number): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  return min < 1 ? t("à l'instant") : t('il y a {min} min', { min });
}

/** Formate la date de planification Steam (« Planifiée : 12 déc. 03:26 »). */
function formatScheduled(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return t("aujourd'hui {time}", { time });
  if (tomorrow) return t('demain {time}', { time });
  const day = d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  return `${day} ${time}`;
}

function progressPercent(g: Game): number {
  const u = g.update;
  if (!u || !u.bytesTotal || u.bytesTotal <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((u.bytesDone ?? 0) / u.bytesTotal) * 100)));
}

/** Graphique temps réel réseau + disque (SVG léger, 0 dépendance). */
function SpeedSparkline({ history }: { history: DownloadSpeedSample[] }) {
  const pts = history.length >= 2 ? history : [{ t: 0, net: 0, disk: 0 }, { t: 1, net: 0, disk: 0 }];
  const maxVal = Math.max(1_000_000, ...pts.map((p) => Math.max(p.net, p.disk)));
  const w = 380;
  const h = 44;
  const padY = 4;
  const xAt = (i: number) => (pts.length === 1 ? w : (i / (pts.length - 1)) * w);
  const yAt = (v: number) => h - padY - (Math.max(0, v) / maxVal) * (h - padY * 2);

  const netLine = pts.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.net).toFixed(1)}`).join(' ');
  const netArea = `0,${h} ${netLine} ${w},${h}`;
  const diskLine = pts.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.disk).toFixed(1)}`).join(' ');

  return (
    <svg
      role="img"
      aria-label={t('Graphique des débits réseau et disque')}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="h-11 w-full overflow-visible"
    >
      <defs>
        <linearGradient id="arcadex-dl-net" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <polygon points={netArea} fill="url(#arcadex-dl-net)" />
      <polyline points={diskLine} fill="none" stroke="var(--recent)" strokeWidth="1.5" strokeDasharray="3 2" opacity="0.85" />
      <polyline points={netLine} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const ACTION_BTN =
  'flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-fg/10 bg-fg/[.04] text-soft transition-colors hover:border-fg/20 hover:bg-fg/10 hover:text-text disabled:opacity-40';

export function UpdatesPanel({
  games,
  downloads,
  onClose,
}: {
  games: Game[];
  downloads?: DownloadMonitorState;
  onClose: () => void;
}) {
  const reduced = useReducedMotionPref();
  const toast = useToast();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const updatable = games.filter(hasUpdate);
  const rank = (g: Game) => {
    const st = g.update?.status;
    if (st === 'downloading') return 0;
    if (st === 'queued') return 1;
    if (st === 'paused') return 2;
    return 3;
  };
  const inProgress = updatable
    .filter((g) => g.update?.status === 'downloading' || g.update?.status === 'paused' || g.update?.status === 'queued')
    .sort((a, b) => rank(a) - rank(b) || (a.update?.queuePosition ?? 999) - (b.update?.queuePosition ?? 999));
  const available = updatable.filter((g) => g.update?.status === 'available');
  const now = Date.now();
  const finished = games
    .filter((g) => {
      const at = g.update?.status === 'up-to-date' ? g.update.finishedAt : undefined;
      return !!at && now - Date.parse(at) <= FINISHED_VISIBLE_MS;
    })
    .sort((a, b) => Date.parse(b.update!.finishedAt!) - Date.parse(a.update!.finishedAt!));

  const run = (p: Promise<unknown>) => p.catch((e: unknown) => toast(actionErrorMessage(e)));

  // N° 67 : lance les mises à jour Steam une par une (Steam les met en file d'attente). Les jeux Epic
  // gardent leur bouton : leur mise à jour passe encore par le lanceur Epic, qui lance aussi le jeu.
  // N° 69 : avec l'option « Par Steammm », les jeux Epic se mettent à jour sans lancer le jeu.
  const [epicBySteammm, setEpicBySteammm] = useState(false);
  useEffect(() => {
    let alive = true;
    void api
      .getSystemPrefs()
      .then((p) => alive && setEpicBySteammm(p.epicUpdateMode === 'steammm' && !!p.epicUpdaterAvailable))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const steamAvailable = available.filter((g) => g.platform === 'steam' || epicBySteammm);
  const [updatingAll, setUpdatingAll] = useState(false);
  const updatingAllRef = useRef(false);
  const [updatingIds, setUpdatingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [enablingCef, setEnablingCef] = useState(false);

  const updateOne = async (id: string) => {
    // Double clic : une seule demande à la fois par jeu (le bouton reste grisé jusqu'à la réponse).
    if (updatingAllRef.current || !beginUpdateRequest(id)) return;
    setUpdatingIds((prev) => new Set(prev).add(id));
    try {
      const res = await api.update(id);
      if (!res) return;
      if (res.status.startsWith('refused') || res.status === 'needs-verify') {
        toast(res.error ?? t("Steam n'a pas démarré la mise à jour"));
      } else if (res.status === 'cef-lost') {
        toast(t('Contrôle direct perdu : bascule vers le suivi standard'));
      }
    } catch (e) {
      toast(actionErrorMessage(e));
    } finally {
      endUpdateRequest(id);
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  // Seul chemin qui fait vérifier les fichiers par Steam (steam://validate) : jamais automatique, toujours ce clic.
  const verifyOne = async (id: string) => {
    if (updatingAllRef.current || !beginUpdateRequest(id)) return;
    setUpdatingIds((prev) => new Set(prev).add(id));
    try {
      const res = await api.verifySteamFiles(id);
      if (!res) return;
      if (res.status === 'verify-sent') toast(t('Vérification des fichiers demandée à Steam : suivi dans le panneau'));
      else toast(res.error ?? t("Steam n'a pas démarré la mise à jour"));
    } catch (e) {
      toast(actionErrorMessage(e));
    } finally {
      endUpdateRequest(id);
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const updateAll = async () => {
    // Double clic sur « Tout mettre à jour » : la 2e demande est ignorée.
    if (updatingAllRef.current) return;
    updatingAllRef.current = true;
    setUpdatingAll(true);
    try {
      let started = 0;
      let queued = 0;
      let refused = 0;
      let pending = 0;
      let firstRefusalError: string | undefined;
      for (const g of steamAvailable) {
        // Déjà demandé (clic sur sa ligne) : pas renvoyé.
        if (!beginUpdateRequest(g.id)) continue;
        let res: Awaited<ReturnType<typeof api.update>>;
        try {
          res = await api.update(g.id);
        } finally {
          endUpdateRequest(g.id);
        }
        if (!res) {
          pending++;
        } else if (res.status === 'started') {
          started++;
        } else if (res.status === 'queued-verified') {
          // #9 : en file chez Steam, pas encore lancée.
          queued++;
        } else if (res.status === 'fallback-started' || res.status === 'cef-lost') {
          pending++;
        } else {
          refused++;
          if (!firstRefusalError && res.error) firstRefusalError = res.error;
        }
      }
      const confirmed = started;
      if (queued > 0) {
        if (started === 0 && refused === 0 && pending === 0) {
          toast(queued === 1 ? t('1 mise à jour en file d’attente') : t('{queued} mises à jour en file d’attente', { queued }));
        } else {
          const parts = [
            started === 1 ? t('{n} lancée', { n: started }) : started > 1 ? t('{n} lancées', { n: started }) : '',
            t('{n} en file d’attente', { n: queued }),
            pending > 0 ? t('{n} en attente de confirmation Steam', { n: pending }) : '',
            refused === 1 ? t('{n} gardée en planification par Steam', { n: refused }) : refused > 1 ? t('{n} gardées en planification par Steam', { n: refused }) : '',
          ];
          toast(parts.filter(Boolean).join(', '));
        }
      } else if (confirmed > 0 && refused === 0 && pending === 0) {
        toast(
          confirmed === 1
            ? t("1 mise à jour lancée : la progression s'affiche ici")
            : t("{length} mises à jour lancées : la progression s'affiche ici", { length: confirmed }),
        );
      } else if (confirmed > 0 && refused > 0) {
        const msg =
          confirmed === 1 && refused === 1
            ? t('{ok} mise à jour lancée, {refused} gardée en planification par Steam', { ok: confirmed, refused })
            : confirmed === 1
              ? t('{ok} mise à jour lancée, {refused} gardées en planification par Steam', { ok: confirmed, refused })
              : refused === 1
                ? t('{ok} mises à jour lancées, {refused} gardée en planification par Steam', { ok: confirmed, refused })
                : t('{ok} mises à jour lancées, {refused} gardées en planification par Steam', { ok: confirmed, refused });
        toast(msg);
      } else if (confirmed === 0 && refused > 0 && pending === 0) {
        toast(refused === 1 && firstRefusalError ? firstRefusalError : t('Aucune mise à jour démarrée : Steam les a gardées en planification'));
      } else if (confirmed > 0 && pending > 0) {
        toast(
          confirmed === 1
            ? t('{ok} mise à jour lancée, {pending} en attente de confirmation Steam', { ok: confirmed, pending })
            : t('{ok} mises à jour lancées, {pending} en attente de confirmation Steam', { ok: confirmed, pending }),
        );
      } else if (pending > 0 && refused > 0) {
        toast(firstRefusalError ?? t('Aucune mise à jour démarrée : Steam les a gardées en planification'));
      } else if (pending > 0) {
        toast(t('Demande envoyée à Steam : suivi en cours dans le panneau'));
      }
    } catch (e) {
      toast(actionErrorMessage(e));
    } finally {
      updatingAllRef.current = false;
      setUpdatingAll(false);
    }
  };

  const enableDirectControl = async () => {
    setEnablingCef(true);
    try {
      const res = await api.setSteamDirectControl(true, true);
      if (res.connected) toast(t('Contrôle direct de Steam activé'));
      else toast(t('Contrôle direct activé : Steam redémarre discrètement…'));
    } catch (e) {
      toast(actionErrorMessage(e));
    } finally {
      setEnablingCef(false);
    }
  };

  const isCef = downloads?.mode === 'cef';
  const hasActiveDownload = inProgress.some((g) => g.update?.status === 'downloading');
  const hasPaused = inProgress.some((g) => g.update?.status === 'paused');
  const queuedGames = inProgress.filter((g) => g.update?.status === 'queued');
  const showTelemetry =
    !!downloads &&
    (hasActiveDownload ||
      downloads.networkBytesPerSecond > 0 ||
      downloads.diskBytesPerSecond > 0 ||
      (downloads.history.length >= 2 && inProgress.length > 0));
  const showCefBanner =
    !!downloads && !isCef && (updatable.some((g) => g.platform === 'steam') || downloads.cefMarkerPresent);

  return (
    <motion.div
      role="dialog"
      aria-label={t('Mises à jour')}
      initial={reduced ? false : { opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="no-drag absolute right-0 top-[calc(100%+12px)] z-40 flex w-[460px] max-w-[92vw] flex-col gap-3.5 rounded-[20px] border border-fg/10 bg-popover/96 p-5 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl"
    >
      {/* En-tête + mode + commandes globales */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="whitespace-nowrap font-display text-lg font-extrabold text-text">{t('Mises à jour')}</div>
          {downloads && (
            <span
              title={
                isCef
                  ? t('Contrôle direct Steam connecté : démarrage instantané, pause/priorité et débits exacts')
                  : t('Mode standard : suivi par le journal Steam')
              }
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                isCef
                  ? 'border border-recent/35 bg-recent/15 text-recent'
                  : 'border border-fg/10 bg-fg/[.05] text-subtle'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isCef ? 'bg-recent' : 'bg-subtle'}`} aria-hidden />
              {isCef ? t('Contrôle direct') : t('Standard')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isCef && inProgress.length > 0 && (
            <button
              type="button"
              aria-pressed={downloads.throttlingSuspended}
              title={
                downloads.throttlingSuspended
                  ? t('Limite de bande passante Steam suspendue (cliquer pour rétablir)')
                  : t('Lever temporairement la limite de bande passante Steam')
              }
              onClick={() => void run(api.setDownloadThrottling(!downloads.throttlingSuspended))}
              className={`flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition-colors ${
                downloads.throttlingSuspended
                  ? 'border-accent/50 bg-accent/15 text-accent-ink'
                  : 'border-fg/10 bg-fg/[.04] text-soft hover:bg-fg/10 hover:text-text'
              }`}
            >
              <Gauge size={12} aria-hidden />
              {t('Débrider')}
            </button>
          )}
          {inProgress.length > 0 && (hasActiveDownload || (!hasPaused && !downloads?.allPaused)) && (
            <button
              type="button"
              onClick={() => void run(api.pauseAllUpdates())}
              className="flex h-7 cursor-pointer items-center gap-1 rounded-full border border-fg/10 bg-fg/[.04] px-2.5 text-[11px] font-bold text-soft transition-colors hover:bg-fg/10 hover:text-text"
            >
              <Pause size={11} aria-hidden />
              {t('Pause tout')}
            </button>
          )}
          {inProgress.length > 0 && (hasPaused || downloads?.allPaused) && (
            <button
              type="button"
              onClick={() => void run(api.resumeAllUpdates())}
              className="flex h-7 cursor-pointer items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-2.5 text-[11px] font-bold text-accent-ink transition-colors hover:bg-accent/25"
            >
              <Play size={11} aria-hidden />
              {t('Reprendre tout')}
            </button>
          )}
        </div>
      </div>

      {/* Carte télémétrie en direct + graphique réseau & disque */}
      {showTelemetry && downloads && (
        <div className="flex flex-col gap-2 rounded-[14px] border border-fg/[.08] bg-fg/[.03] px-3.5 py-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="flex flex-col">
              <span className="text-[10px] font-bold tracking-[0.08em] text-subtle">{t('RÉSEAU')}</span>
              <span className="tabular-nums text-xs font-extrabold text-accent-ink">{formatRate(downloads.networkBytesPerSecond)}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold tracking-[0.08em] text-subtle">{t('PIC')}</span>
              <span className="tabular-nums text-xs font-bold text-text">{formatRate(downloads.peakNetworkBytesPerSecond)}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold tracking-[0.08em] text-subtle">{t('DISQUE')}</span>
              <span className="tabular-nums text-xs font-bold text-recent">{formatRate(downloads.diskBytesPerSecond)}</span>
            </div>
          </div>
          <SpeedSparkline history={downloads.history} />
          {downloads.sessionDownloadedBytes > 0 && (
            <div className="flex items-center justify-between text-[11px] text-subtle">
              <span>{t('Session : {sessionDownloadedBytes}', { sessionDownloadedBytes: formatBytes(downloads.sessionDownloadedBytes) })}</span>
              <span className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden /> {' '}{t('Réseau')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-recent" aria-hidden /> {' '}{t('Disque')}
                </span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Invitation 1-clic pour le contrôle direct Steam */}
      {showCefBanner && downloads && (
        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-accent/25 bg-accent/[.07] px-3.5 py-2.5">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-1.5 text-xs font-bold text-text">
              <Zap size={12} className="shrink-0 text-accent-ink" aria-hidden />
              {downloads.cefMarkerPresent ? t('Contrôle direct prêt') : t('Contrôle direct Steam')}
            </span>
            <span className="text-[11px] leading-snug text-soft">
              {downloads.cefMarkerPresent
                ? t('Redémarre Steam discrètement pour activer le pilotage direct.')
                : t('Démarrage instantané, pause/priorité par jeu et débits exacts.')}
            </span>
          </div>
          <button
            type="button"
            disabled={enablingCef}
            onClick={() => void enableDirectControl()}
            className="h-8 shrink-0 cursor-pointer rounded-full bg-accent px-3 text-xs font-bold text-on-accent transition-transform hover:scale-[1.03] disabled:opacity-60"
          >
            {enablingCef ? t('Redémarrage…') : downloads.cefMarkerPresent ? t('Connecter') : t('Activer')}
          </button>
        </div>
      )}

      {updatable.length === 0 && (
        <div className="rounded-[14px] border border-fg/[.06] bg-fg/[.03] px-4 py-6 text-center text-sm font-medium text-soft">
          {t('Tous tes jeux sont à jour ✓')}
        </div>
      )}

      {(updatable.length > 0 || finished.length > 0) && (
        <div className="flex max-h-[58vh] flex-col gap-4 overflow-y-auto pr-1">
          {inProgress.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="text-xs font-bold tracking-[0.1em] text-subtle">{t('EN COURS')}</div>
              {inProgress.map((g) => {
                const u = g.update!;
                const status = u.status;
                const pct = progressPercent(g);
                const hasBytes = (u.bytesTotal ?? 0) > 0;
                const phase = u.phase;
                const indeterminate =
                  (status === 'downloading' && (!hasBytes || phase === 'starting')) ||
                  (status === 'queued' && phase === 'starting');
                const bytesText = hasBytes
                  ? `${phase === 'verifying' ? '≈ ' : ''}${formatBytes(u.bytesDone ?? 0)} / ${formatBytes(u.bytesTotal!)}`
                  : (u.bytesDone ?? 0) > 0
                    ? t('{bytesDone} téléchargés', { bytesDone: formatBytes(u.bytesDone!) })
                    : '';
                const queueIdx = queuedGames.findIndex((x) => x.id === g.id);
                // C6 : tant que Steam n'a rien confirmé, on attend Steam (pas de « Vérification » qui n'a pas lieu).
                const statusText =
                  phase === 'starting' && status !== 'paused'
                    ? t('En attente de Steam')
                    : status === 'downloading'
                    ? `${phase ? `${PHASE_LABEL[phase]} · ` : ''}${hasBytes && phase !== 'starting' ? `${pct} %` : ''}`.replace(/ · $/, '') || t('En cours')
                    : status === 'paused'
                      ? hasBytes
                        ? t('En pause · {pct} %', { pct })
                        : t('En pause')
                      : u.queuePosition !== undefined && u.queuePosition > 0
                          ? t('En file · #{queuePosition}', { queuePosition: u.queuePosition })
                          : t("En file d'attente");
                const stagePct =
                  u.stageTotal && u.stageTotal > 0 && u.stagedBytes !== undefined
                    ? Math.max(0, Math.min(100, Math.round((u.stagedBytes / u.stageTotal) * 100)))
                    : null;
                const speedLabel = speedAndEta(u);

                return (
                  <div
                    key={g.id}
                    className="flex flex-col gap-2 rounded-[14px] border border-fg/[.07] bg-fg/[.025] p-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="h-[66px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface">
                        <CoverArt game={g} compact />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                          <span className="truncate text-text">{g.title}</span>
                          <span className="shrink-0 text-xs font-medium text-subtle">{statusText}</span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={t('Progression de {title}', { title: g.title })}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={indeterminate ? undefined : pct}
                          className="h-1.5 overflow-hidden rounded-full bg-fg/10"
                        >
                          {indeterminate ? (
                            <div
                              className="h-full w-[30%] rounded-full bg-accent/70"
                              style={reduced ? undefined : { animation: 'progress-indeterminate 1.4s ease-in-out infinite' }}
                            />
                          ) : (
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                status === 'paused' ? 'bg-subtle' : 'bg-accent'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          )}
                        </div>
                        {/* Barre secondaire d'écriture disque (staging) pendant le téléchargement */}
                        {stagePct !== null && phase === 'downloading' && (
                          <div className="flex items-center gap-2 text-[11px] text-subtle">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-fg/[.08]">
                              <div className="h-full rounded-full bg-recent/80 transition-all duration-300" style={{ width: `${stagePct}%` }} />
                            </div>
                            <span className="shrink-0 tabular-nums">{t('Disque {stagePct} %', { stagePct })}</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
                          <PlatformBadge platform={g.platform} size={11} />
                          {bytesText && (
                            <span
                              className="tabular-nums"
                              title={phase === 'verifying' && hasBytes ? t('Estimation : Steam relit tous les fichiers du jeu') : undefined}
                            >
                              {bytesText}
                            </span>
                          )}
                          {speedLabel && (
                            <span className="ml-auto tabular-nums font-medium text-soft" title={t('Vitesse · temps restant')}>
                              {speedLabel}
                            </span>
                          )}
                        </div>
                        {/* Statistiques détaillées (disque, pic, LAN, shaders, Workshop) */}
                        {(u.diskBytesPerSecond || u.peakBytesPerSecond || u.lanPeer || u.isShader || u.isWorkshop) && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-subtle">
                            {u.diskBytesPerSecond && u.diskBytesPerSecond > 0 ? (
                              <span className="tabular-nums">{t('Disque : {diskBytesPerSecond}', { diskBytesPerSecond: formatRate(u.diskBytesPerSecond) })}</span>
                            ) : null}
                            {u.peakBytesPerSecond && u.peakBytesPerSecond > 0 ? (
                              <span className="tabular-nums">{t('· Pic : {peakBytesPerSecond}', { peakBytesPerSecond: formatRate(u.peakBytesPerSecond) })}</span>
                            ) : null}
                            {u.lanPeer && (
                              <span className="rounded bg-recent/15 px-1.5 py-0.5 text-[10px] font-bold text-recent">
                                LAN · {u.lanPeer}
                              </span>
                            )}
                            {u.isShader && (
                              <span className="rounded bg-fg/[.08] px-1.5 py-0.5 text-[10px] font-semibold text-soft">{t('Shaders')}</span>
                            )}
                            {u.isWorkshop && (
                              <span className="rounded bg-fg/[.08] px-1.5 py-0.5 text-[10px] font-semibold text-soft">{t('Workshop')}</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Alerte d'erreur explicite + bouton Réessayer */}
                    {u.error && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300">
                        <span className="flex min-w-0 items-center gap-1.5 truncate">
                          <AlertTriangle size={13} className="shrink-0" aria-hidden />
                          <span className="truncate">{u.error}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void run(api.resumeUpdate(g.id))}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-0.5 font-bold text-rose-200 hover:bg-rose-500/30"
                        >
                          <RefreshCw size={11} aria-hidden />
                          {t('Réessayer')}
                        </button>
                      </div>
                    )}

                    {/* Barre de contrôles par jeu */}
                    <div className="flex items-center justify-end gap-1.5 pt-0.5">
                      {status === 'downloading' && (
                        <>
                          <button
                            type="button"
                            aria-label={t('Mettre en pause {title}', { title: g.title })}
                            title={t('Mettre en pause')}
                            onClick={() => void run(api.pauseUpdate(g.id))}
                            className={ACTION_BTN}
                          >
                            <Pause size={13} />
                          </button>
                          {isCef && g.platform === 'steam' && (
                            <button
                              type="button"
                              aria-label={t('Lancer {title} à la fin', { title: g.title })}
                              aria-pressed={Boolean(u.launchOnComplete)}
                              title={u.launchOnComplete ? t('Lancement automatique activé à la fin') : t('Lancer automatiquement à la fin')}
                              onClick={() => void run(api.setLaunchOnUpdateComplete(g.id))}
                              className={`${ACTION_BTN} ${u.launchOnComplete ? '!border-accent/50 !bg-accent/15 !text-accent-ink' : ''}`}
                            >
                              <Rocket size={13} />
                            </button>
                          )}
                          {g.platform === 'epic' && epicBySteammm ? (
                            <button
                              type="button"
                              onClick={() => void run(api.cancelUpdate(g.id))}
                              className="cursor-pointer rounded-lg border border-fg/10 bg-fg/[.04] px-2.5 py-1 text-[11px] font-semibold text-subtle hover:bg-fg/10 hover:text-text"
                            >
                              {t('Annuler')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={t('Retirer {title} de la file', { title: g.title })}
                              title={t('Retirer de la file')}
                              onClick={() => void run(api.removeUpdateFromQueue(g.id))}
                              className={ACTION_BTN}
                            >
                              <X size={13} />
                            </button>
                          )}
                        </>
                      )}

                      {status === 'paused' && (
                        <>
                          <button
                            type="button"
                            aria-label={t('Reprendre {title}', { title: g.title })}
                            title={t('Reprendre')}
                            onClick={() => void run(api.resumeUpdate(g.id))}
                            className="flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-accent px-2.5 text-[11px] font-bold text-on-accent transition-transform hover:scale-[1.03]"
                          >
                            <Play size={11} aria-hidden />
                            {t('Reprendre')}
                          </button>
                          {hasActiveDownload && g.platform === 'steam' && (
                            <button
                              type="button"
                              aria-label={t('Prioriser {title}', { title: g.title })}
                              title={t('Passer en tête et lancer maintenant')}
                              onClick={() => void run(api.prioritizeUpdate(g.id))}
                              className={ACTION_BTN}
                            >
                              <Zap size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={t('Retirer {title} de la file', { title: g.title })}
                            title={t('Retirer de la file')}
                            onClick={() => void run(api.removeUpdateFromQueue(g.id))}
                            className={ACTION_BTN}
                          >
                            <X size={13} />
                          </button>
                        </>
                      )}

                      {status === 'queued' && (
                        <>
                          <button
                            type="button"
                            aria-label={t('Prioriser {title}', { title: g.title })}
                            title={t('Passer en tête et lancer maintenant')}
                            onClick={() => void run(api.prioritizeUpdate(g.id))}
                            className="flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-accent/40 bg-accent/15 px-2.5 text-[11px] font-bold text-accent-ink transition-colors hover:bg-accent/25"
                          >
                            <Zap size={11} aria-hidden />
                            {t('Lancer maintenant')}
                          </button>
                          {g.platform === 'steam' && (
                            <>
                              <button
                                type="button"
                                aria-label={t('Monter {title} dans la file', { title: g.title })}
                                title={t('Monter dans la file')}
                                onClick={() => void run(api.moveUpdateInQueue(g.id, 'up'))}
                                className={ACTION_BTN}
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                aria-label={t('Descendre {title} dans la file', { title: g.title })}
                                title={t('Descendre dans la file')}
                                disabled={queueIdx >= queuedGames.length - 1}
                                onClick={() => void run(api.moveUpdateInQueue(g.id, 'down'))}
                                className={ACTION_BTN}
                              >
                                <ArrowDown size={13} />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            aria-label={t('Mettre en pause {title}', { title: g.title })}
                            title={t('Mettre en pause')}
                            onClick={() => void run(api.pauseUpdate(g.id))}
                            className={ACTION_BTN}
                          >
                            <Pause size={13} />
                          </button>
                          <button
                            type="button"
                            aria-label={t('Retirer {title} de la file', { title: g.title })}
                            title={t('Retirer de la file')}
                            onClick={() => void run(api.removeUpdateFromQueue(g.id))}
                            className={ACTION_BTN}
                          >
                            <X size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {available.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs font-bold tracking-[0.1em] text-subtle">{t('DISPONIBLES')}</div>
                {steamAvailable.length > 1 && (
                  <button
                    type="button"
                    disabled={updatingAll}
                    onClick={() => void updateAll()}
                    className="h-8 cursor-pointer rounded-full border border-accent/50 px-3 text-xs font-bold text-accent-ink transition-colors hover:bg-accent/10 disabled:opacity-60"
                  >
                    {updatingAll ? t('Lancement…') : t('Tout mettre à jour ({length})', { length: steamAvailable.length })}
                  </button>
                )}
              </div>
              {available.map((g) => {
                const btnLabel = g.platform === 'epic' && !epicBySteammm ? t('Mettre à jour et jouer') : t('Mettre à jour');
                const sched = g.update?.scheduledAt ? formatScheduled(g.update.scheduledAt) : null;
                const dlSize = g.update?.bytesTotal && g.update.bytesTotal > 0 ? g.update.bytesTotal : undefined;
                const busyOne = updatingAll || updatingIds.has(g.id);
                const err = g.update?.error;
                return (
                  <div key={g.id} className="flex flex-col gap-2">
                    <div className="flex items-center gap-3">
                      <div className="h-[66px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface">
                        <CoverArt game={g} compact />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-semibold text-text">{g.title}</span>
                        <span className="flex flex-wrap items-center gap-1.5 text-xs text-subtle">
                          <PlatformBadge platform={g.platform} size={11} />
                          {dlSize ? t('{dlSize} à télécharger', { dlSize: formatBytes(dlSize) }) : g.sizeOnDisk ? formatBytes(g.sizeOnDisk) : ''}
                        </span>
                        {sched && <span className="text-[11px] text-subtle">{t('Planifiée : {sched}', { sched })}</span>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {hasActiveDownload && g.platform === 'steam' && (
                          <button
                            type="button"
                            aria-label={t('Prioriser {title}', { title: g.title })}
                            title={t('Passer en tête et lancer immédiatement')}
                            onClick={() => void run(api.prioritizeUpdate(g.id))}
                            className={ACTION_BTN}
                          >
                            <Zap size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyOne}
                          onClick={() => void updateOne(g.id)}
                          className="h-9 shrink-0 cursor-pointer rounded-full bg-accent px-3.5 text-[13px] font-bold text-on-accent transition-transform hover:scale-[1.03] disabled:opacity-60"
                        >
                          {updatingIds.has(g.id) ? t('En attente de Steam') : btnLabel}
                        </button>
                      </div>
                    </div>
                    {err && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <AlertTriangle size={13} className="shrink-0" aria-hidden />
                          <span className="break-words">{err}</span>
                        </span>
                        <button
                          type="button"
                          disabled={busyOne}
                          onClick={() => void updateOne(g.id)}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-0.5 font-bold text-rose-200 hover:bg-rose-500/30 disabled:opacity-60"
                        >
                          <RefreshCw size={11} aria-hidden />
                          {t('Réessayer')}
                        </button>
                      </div>
                    )}
                    {g.update?.verifyNeeded && g.platform === 'steam' && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200">
                        <span className="min-w-0 break-words">{t('Steam relit tous les fichiers du jeu : 10 à 30 min d’activité disque.')}</span>
                        <button
                          type="button"
                          disabled={busyOne}
                          onClick={() => void verifyOne(g.id)}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 font-bold text-amber-100 hover:bg-amber-500/30 disabled:opacity-60"
                        >
                          {t('Vérifier les fichiers du jeu (long)')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {finished.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold tracking-[0.1em] text-subtle">{t('TERMINÉES')}</div>
                <button
                  type="button"
                  onClick={() => void run(api.clearFinishedUpdates())}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-subtle hover:text-text"
                >
                  <Trash2 size={11} aria-hidden />
                  {t('Effacer')}
                </button>
              </div>
              {finished.map((g) => (
                <div key={g.id} className="flex items-center gap-3">
                  <div className="h-[66px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface">
                    <CoverArt game={g} compact />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                      <span className="truncate text-text">{g.title}</span>
                      <span className="shrink-0 font-medium text-recent">✓</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-fg/10">
                      <div className="h-full w-full rounded-full bg-recent" />
                    </div>
                    <div className="flex items-center justify-between gap-2 whitespace-nowrap text-xs text-subtle">
                      <span className="flex items-center gap-1.5">
                        <PlatformBadge platform={g.platform} size={11} />
                        {t('Terminée · {finishedAgo}', { finishedAgo: finishedAgo(g.update!.finishedAt!, now) })}
                      </span>
                      <button
                        type="button"
                        aria-label={t('Jouer à {title}', { title: g.title })}
                        onClick={() => {
                          void run(api.play(g.id));
                          onClose();
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-recent/15 px-2.5 py-0.5 text-[11px] font-bold text-recent hover:bg-recent/25"
                      >
                        <Play size={10} aria-hidden />
                        {t('Jouer')}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          void run(api.openSteamDownloads());
          onClose();
        }}
        className="ghost h-10 cursor-pointer rounded-xl border border-fg/10 bg-transparent text-[13px] font-semibold text-soft"
      >
        {t('Ouvrir les téléchargements Steam')}
      </button>
    </motion.div>
  );
}
