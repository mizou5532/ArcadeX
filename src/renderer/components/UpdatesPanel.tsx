import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { formatBytes } from '@shared/format';
import { hasUpdate } from '@shared/library';
import type { Game, UpdatePhase, UpdateState } from '@shared/types';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { actionErrorMessage } from '../toast';
import { PlatformBadge } from './PlatformBadge';
import { CoverArt } from './ArtImage';
import { useReducedMotionPref } from '../appearance';

const PHASE_LABEL: Record<UpdatePhase, string> = {
  verifying: 'Vérification',
  preallocating: 'Préparation',
  downloading: 'Téléchargement',
  installing: 'Installation',
  finishing: 'Finalisation',
};

/** N° 68 : « 12,3 Mo/s · 4 min » (vitesse et temps restant). */
export function speedAndEta(u: UpdateState | null | undefined): string | null {
  if (!u?.bytesPerSecond || u.bytesPerSecond <= 0) return null;
  const speed = `${formatBytes(u.bytesPerSecond)}/s`;
  if (!u.bytesTotal || u.bytesDone === undefined) return speed;
  const sec = Math.max(0, (u.bytesTotal - u.bytesDone) / u.bytesPerSecond);
  const eta = sec < 60 ? '< 1 min' : sec < 3600 ? `${Math.round(sec / 60)} min` : `${Math.floor(sec / 3600)} h ${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`;
  return `${speed} · ${eta}`;
}

/** Une mise à jour terminée reste affichée « Terminée » pendant ce délai. */
const FINISHED_VISIBLE_MS = 15 * 60_000;

/** « à l'instant » / « il y a 3 min ». */
function finishedAgo(iso: string, now: number): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  return min < 1 ? "à l'instant" : `il y a ${min} min`;
}

function progressPercent(g: Game): number {
  const u = g.update;
  if (!u || !u.bytesTotal || u.bytesTotal <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((u.bytesDone ?? 0) / u.bytesTotal) * 100)));
}

export function UpdatesPanel({ games, onClose }: { games: Game[]; onClose: () => void }) {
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
  const inProgress = updatable.filter(
    (g) => g.update?.status === 'downloading' || g.update?.status === 'paused' || g.update?.status === 'queued',
  );
  const available = updatable.filter((g) => g.update?.status === 'available');
  const now = Date.now();
  const finished = games
    .filter((g) => {
      const at = g.update?.status === 'up-to-date' ? g.update.finishedAt : undefined;
      return !!at && now - Date.parse(at) <= FINISHED_VISIBLE_MS;
    })
    .sort((a, b) => Date.parse(b.update!.finishedAt!) - Date.parse(a.update!.finishedAt!));

  const run = (p: Promise<void>) => p.catch((e: unknown) => toast(actionErrorMessage(e)));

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
  const updateAll = async () => {
    setUpdatingAll(true);
    try {
      // Steammm met les jeux Steam en file (un à la fois) et suit leur progression ici même.
      for (const g of steamAvailable) await api.update(g.id);
      toast(`${steamAvailable.length} mises à jour lancées : la progression s'affiche ici`);
    } catch (e) {
      toast(actionErrorMessage(e));
    } finally {
      setUpdatingAll(false);
    }
  };

  return (
    <motion.div
      role="dialog"
      aria-label="Mises à jour"
      initial={reduced ? false : { opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="no-drag absolute right-0 top-[calc(100%+12px)] z-40 flex w-[400px] max-w-[90vw] flex-col gap-4 rounded-[20px] border border-fg/10 bg-popover/96 p-5 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl"
    >
      <div className="font-display text-lg font-extrabold text-text">Mises à jour</div>

      {updatable.length === 0 && (
        <div className="rounded-[14px] border border-fg/[.06] bg-fg/[.03] px-4 py-6 text-center text-sm font-medium text-soft">
          Tous tes jeux sont à jour ✓
        </div>
      )}
      {(updatable.length > 0 || finished.length > 0) && (
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
          {inProgress.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="text-xs font-bold tracking-[0.1em] text-subtle">EN COURS</div>
              {inProgress.map((g) => {
                const status = g.update!.status;
                const pct = progressPercent(g);
                const hasBytes = (g.update?.bytesTotal ?? 0) > 0;
                const phase = g.update?.phase;
                // Steam travaille mais la taille n'est pas encore connue : barre animée.
                const indeterminate = status === 'downloading' && !hasBytes;
                const bytesText = hasBytes
                  ? `${phase === 'verifying' ? '≈ ' : ''}${formatBytes(g.update?.bytesDone ?? 0)} / ${formatBytes(g.update!.bytesTotal!)}`
                  : (g.update?.bytesDone ?? 0) > 0
                    ? `${formatBytes(g.update!.bytesDone!)} téléchargés`
                    : '';
                const statusText =
                  status === 'downloading'
                    ? `${phase ? `${PHASE_LABEL[phase]} · ` : ''}${hasBytes ? `${pct} %` : ''}`.replace(/ · $/, '') || 'En cours'
                    : status === 'paused'
                      ? hasBytes
                        ? `En pause · ${pct} %`
                        : 'En pause'
                      : "En file d'attente";
                return (
                  <div key={g.id} className="flex items-center gap-3">
                    <div className="h-[66px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface">
                      <CoverArt game={g} compact />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                        <span className="truncate text-text">{g.title}</span>
                        <span className="shrink-0 font-medium text-subtle">{statusText}</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`Progression de ${g.title}`}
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
                      <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-subtle">
                        <PlatformBadge platform={g.platform} size={11} />
                        {bytesText && (
                          <span title={phase === 'verifying' && hasBytes ? 'Estimation : Steam relit tous les fichiers du jeu' : undefined}>{bytesText}</span>
                        )}
                        {speedAndEta(g.update) && <span className="ml-auto tabular-nums text-soft" title="Vitesse · temps restant">{speedAndEta(g.update)}</span>}
                        {g.platform === 'epic' && epicBySteammm && (
                          <button type="button" onClick={() => void run(api.cancelUpdate(g.id))} className={`${speedAndEta(g.update) ? '' : 'ml-auto'} cursor-pointer font-semibold text-subtle hover:text-text`}>
                            Annuler
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {available.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs font-bold tracking-[0.1em] text-subtle">DISPONIBLES</div>
                {steamAvailable.length > 1 && (
                  <button
                    type="button"
                    disabled={updatingAll}
                    onClick={() => void updateAll()}
                    className="h-8 cursor-pointer rounded-full border border-accent/50 px-3 text-xs font-bold text-accent transition-colors hover:bg-accent/10 disabled:opacity-60"
                  >
                    {updatingAll ? 'Lancement…' : `Tout mettre à jour (${steamAvailable.length})`}
                  </button>
                )}
              </div>
              {available.map((g) => {
                const btnLabel = g.platform === 'epic' && !epicBySteammm ? 'Mettre à jour et jouer' : 'Mettre à jour';
                return (
                  <div key={g.id} className="flex items-center gap-3">
                    <div className="h-[66px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface">
                      <CoverArt game={g} compact />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-semibold text-text">{g.title}</span>
                      <span className="flex items-center gap-1.5 text-xs text-subtle">
                        <PlatformBadge platform={g.platform} size={11} />
                        {g.sizeOnDisk ? formatBytes(g.sizeOnDisk) : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void run(api.update(g.id))}
                      className="h-9 shrink-0 cursor-pointer rounded-full bg-accent px-3.5 text-[13px] font-bold text-on-accent transition-transform hover:scale-[1.03]"
                    >
                      {btnLabel}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {finished.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="text-xs font-bold tracking-[0.1em] text-subtle">TERMINÉES</div>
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
                    <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-subtle">
                      <PlatformBadge platform={g.platform} size={11} />
                      Terminée · {finishedAgo(g.update!.finishedAt!, now)}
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
        Ouvrir les téléchargements Steam
      </button>
    </motion.div>
  );
}
