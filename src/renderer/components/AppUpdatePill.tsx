import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import type { AppUpdateState } from '@shared/types';
import { api } from '../bridge';
import { appUpdatePending, useAppUpdate } from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';
import { useReducedMotionPref } from '../appearance';
import { t } from '@shared/i18n';

const PRIMARY_BTN =
  'h-10 cursor-pointer rounded-full bg-accent px-5 text-sm font-bold text-on-accent transition-transform hover:scale-[1.02]';

const run = (p: Promise<void>) => void p.catch((e: unknown) => emitToast(actionErrorMessage(e)));

function UpdatePopover({ state, onClose }: { state: AppUpdateState; onClose: () => void }) {
  const reduced = useReducedMotionPref();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const percent = Math.round(state.percent ?? 0);

  return (
    <motion.div
      role="dialog"
      aria-label={t('Nouvelle version d’ArcadeX')}
      initial={reduced ? false : { opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="no-drag absolute right-0 top-[calc(100%+12px)] z-40 flex w-[360px] max-w-[90vw] flex-col gap-4 rounded-[20px] border border-fg/10 bg-popover/96 p-5 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl"
    >
      <div className="flex flex-col gap-1">
        <div className="font-display text-lg font-extrabold text-text">{t('ArcadeX {version} est disponible', { version: state.version ?? "" })}</div>
        <div className="text-xs text-subtle">{t('Version actuelle : {currentVersion}', { currentVersion: state.currentVersion })}</div>
      </div>

      {state.notes && <p className="m-0 line-clamp-5 text-sm leading-relaxed text-soft">{state.notes}</p>}

      {state.status === 'checking' && <div className="text-sm text-subtle">{t('Recherche de mises à jour…')}</div>}

      {state.status === 'available' && (
        <>
          <button type="button" className={PRIMARY_BTN} onClick={() => run(api.downloadAppUpdate())}>
            {state.manual ? t('Ouvrir la page de téléchargement') : t('Télécharger et installer')}
          </button>
          {state.manual && (
            <p className="m-0 text-xs leading-relaxed text-subtle">
              {t('Sur Mac, télécharge le fichier .dmg (Apple Silicon : « arm64 », Intel : « x64 ») puis glisse ArcadeX dans Applications pour remplacer l’ancienne version.')}
            </p>
          )}
        </>
      )}

      {state.status === 'downloading' && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-sm font-semibold">
            <span className="text-text">{t('Téléchargement…')}</span>
            <span className="font-medium text-subtle">{percent} %</span>
          </div>
          <div
            role="progressbar"
            aria-label={t('Téléchargement de la mise à jour')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1.5 overflow-hidden rounded-full bg-fg/10"
          >
            <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}

      {state.status === 'downloaded' && (
        <button type="button" className={PRIMARY_BTN} onClick={() => run(api.installAppUpdate())}>
          {t('Redémarrer pour installer')}
        </button>
      )}

      {state.status === 'error' && (
        <div className="flex flex-col gap-3">
          <span role="alert" className="text-sm font-medium text-red-400">
            {state.error}
          </span>
          <button
            type="button"
            className="ghost h-10 cursor-pointer rounded-full border border-fg/12 px-5 text-sm font-semibold text-text"
            onClick={() => run(state.failedAction === 'check' ? api.checkAppUpdate().then(() => undefined) : api.downloadAppUpdate())}
          >
            {t('Réessayer')}
          </button>
        </div>
      )}
    </motion.div>
  );
}

/** Pastille de la barre du haut : visible seulement quand une nouvelle version de Steammm est connue. */
export function AppUpdatePill() {
  const { data: state } = useAppUpdate();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pending = appUpdatePending(state);

  // La pastille disparaît (ex. plus de mise à jour) : le popover ne doit pas se rouvrir tout seul ensuite.
  useEffect(() => {
    if (!pending) setOpen(false);
  }, [pending]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!pending || !state) return null;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className="no-drag flex h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-accent px-4 text-sm font-bold text-on-accent transition-transform hover:scale-[1.03]"
      >
        <Sparkles size={16} aria-hidden />
        {t('Nouvelle version')}
      </button>
      <AnimatePresence>{open && <UpdatePopover state={state} onClose={() => setOpen(false)} />}</AnimatePresence>
    </div>
  );
}
