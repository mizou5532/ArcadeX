import { useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { formatBytes } from '@shared/format';
import { hasUpdate } from '@shared/library';
import type { Game } from '@shared/types';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { actionErrorMessage } from '../toast';
import { ArtImage, CoverFallback, coverSrcs } from './ArtImage';

function progressPercent(g: Game): number {
  const u = g.update;
  if (!u || !u.bytesTotal || u.bytesTotal <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((u.bytesDone ?? 0) / u.bytesTotal) * 100)));
}

export function UpdatesPanel({ games, onClose }: { games: Game[]; onClose: () => void }) {
  const reduced = useReducedMotion();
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

  const run = (p: Promise<void>) => p.catch((e: unknown) => toast(actionErrorMessage(e)));

  return (
    <motion.div
      role="dialog"
      aria-label="Mises à jour"
      initial={reduced ? false : { opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="no-drag absolute right-0 top-[calc(100%+12px)] z-40 flex w-[400px] max-w-[90vw] flex-col gap-4 rounded-[20px] border border-white/10 bg-[rgba(22,24,32,.96)] p-5 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl"
    >
      <div className="font-display text-lg font-extrabold text-text">Mises à jour</div>

      {updatable.length === 0 ? (
        <div className="rounded-[14px] border border-white/[.06] bg-white/[.03] px-4 py-6 text-center text-sm font-medium text-[#d4d7e0]">
          Tous tes jeux sont à jour ✓
        </div>
      ) : (
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
          {inProgress.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="text-xs font-bold tracking-[0.1em] text-[#a3a8b8]">EN COURS</div>
              {inProgress.map((g) => {
                const status = g.update!.status;
                const pct = progressPercent(g);
                const hasBytes = (g.update?.bytesTotal ?? 0) > 0;
                const statusText =
                  status === 'downloading'
                    ? `${pct} %`
                    : status === 'paused'
                      ? hasBytes
                        ? `En pause · ${pct} %`
                        : 'En pause'
                      : "En file d'attente";
                const platformLabel = g.platform === 'steam' ? 'Steam' : 'Epic';
                return (
                  <div key={g.id} className="flex items-center gap-3">
                    <div className="h-[66px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface">
                      <ArtImage
                        srcs={coverSrcs(g)}
                        alt={g.title}
                        fallback={<CoverFallback title={g.title} className="p-1 text-[9px]" />}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                        <span className="truncate text-text">{g.title}</span>
                        <span className="shrink-0 font-medium text-[#a3a8b8]">{statusText}</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`Progression de ${g.title}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                        className="h-1.5 overflow-hidden rounded-full bg-white/10"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            status === 'paused' ? 'bg-[#a3a8b8]' : 'bg-accent'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-xs text-[#a3a8b8]">
                        {hasBytes
                          ? `${formatBytes(g.update?.bytesDone ?? 0)} / ${formatBytes(g.update!.bytesTotal!)} · ${platformLabel}`
                          : platformLabel}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {available.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="text-xs font-bold tracking-[0.1em] text-[#a3a8b8]">DISPONIBLES</div>
              {available.map((g) => {
                const platformLabel = g.platform === 'steam' ? 'Steam' : 'Epic';
                const btnLabel = g.platform === 'epic' ? 'Mettre à jour et jouer' : 'Mettre à jour';
                return (
                  <div key={g.id} className="flex items-center gap-3">
                    <div className="h-[66px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-surface">
                      <ArtImage
                        srcs={coverSrcs(g)}
                        alt={g.title}
                        fallback={<CoverFallback title={g.title} className="p-1 text-[9px]" />}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-semibold text-text">{g.title}</span>
                      <span className="text-xs text-[#a3a8b8]">
                        {platformLabel}
                        {g.sizeOnDisk ? ` · ${formatBytes(g.sizeOnDisk)}` : ''}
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
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          void run(api.openSteamDownloads());
          onClose();
        }}
        className="ghost h-10 cursor-pointer rounded-xl border border-white/10 bg-transparent text-[13px] font-semibold text-[#d4d7e0]"
      >
        Ouvrir les téléchargements Steam
      </button>
    </motion.div>
  );
}
