import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Clock, Download, RotateCcw, Sparkles, Star, TrendingUp, Wrench, X } from 'lucide-react';
import type { AppUpdateState } from '@shared/types';
import { splitHighlights, type ReleaseNoteKind, type ReleaseNotePoint } from '@shared/release-notes';
import { api } from '../bridge';
import { appUpdatePending, useAppUpdate } from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';
import { useReducedMotionPref } from '../appearance';
import { t } from '@shared/i18n';

const BTN =
  'inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-sm font-bold outline-none focus-visible:ring-4 focus-visible:ring-accent/40';
const PRIMARY_BTN = `${BTN} bg-accent text-on-accent transition-transform hover:scale-[1.02]`;
const LATER_BTN = `${BTN} text-subtle hover:bg-fg/8 hover:text-text`;

const run = (p: Promise<void>) => void p.catch((e: unknown) => emitToast(actionErrorMessage(e)));

const KIND_ICON = { new: Sparkles, improved: TrendingUp, fixed: Wrench, other: Star } as const;
const KIND_COLOR: Record<ReleaseNoteKind, string> = { new: 'text-accent-ink', improved: 'text-recent', fixed: 'text-subtle', other: 'text-accent-ink' };

function kindLabel(kind: ReleaseNoteKind, section: string): string {
  if (kind === 'new') return t('Nouveau');
  if (kind === 'improved') return t('Amélioré');
  if (kind === 'fixed') return t('Corrigé');
  return section;
}

/** Étiquette d'un point : une icône et un mot (jamais la couleur seule). */
function KindTag({ point }: { point: ReleaseNotePoint }) {
  const label = kindLabel(point.kind, point.section);
  if (!label) return null;
  const Icon = KIND_ICON[point.kind];
  return (
    <span className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-full bg-fg/8 px-2.5 text-xs font-bold text-soft">
      <Icon size={12} aria-hidden className={KIND_COLOR[point.kind]} />
      <span className="truncate">{label}</span>
    </span>
  );
}

function Highlight({ point }: { point: ReleaseNotePoint }) {
  const Icon = KIND_ICON[point.kind];
  return (
    <li className="flex flex-col gap-2.5 rounded-2xl border border-fg/6 bg-surface-2 p-4">
      <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-fg/6 ${KIND_COLOR[point.kind]}`}>
        <Icon size={22} aria-hidden />
      </span>
      <div>
        <KindTag point={point} />
      </div>
      {point.title && <h4 className="m-0 font-display text-base font-extrabold leading-snug text-balance text-text">{point.title}</h4>}
      <p className="m-0 text-sm leading-relaxed text-soft">{point.text.charAt(0).toUpperCase() + point.text.slice(1)}</p>
    </li>
  );
}

function Footer({ state, onClose }: { state: AppUpdateState; onClose: () => void }) {
  const percent = Math.round(state.percent ?? 0);
  const later = (
    <button type="button" className={LATER_BTN} onClick={onClose}>
      {t('Plus tard')}
    </button>
  );

  if (state.status === 'checking') return <p className="m-0 text-sm text-subtle">{t('Recherche de mises à jour…')}</p>;

  if (state.status === 'downloading') {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3 text-sm font-semibold">
          <span className="text-text">{t('Téléchargement… {percent} %', { percent })}</span>
        </div>
        <div
          role="progressbar"
          aria-label={t('Téléchargement de la mise à jour')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-2 overflow-hidden rounded-full bg-fg/10"
        >
          <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${percent}%` }} />
        </div>
        <p className="m-0 text-[13px] text-subtle">{t('Tu peux fermer cette fenêtre : la pastille du haut montre où en est le téléchargement.')}</p>
      </div>
    );
  }

  if (state.status === 'downloaded') {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="m-0 flex min-w-[200px] flex-1 items-start gap-2 text-[13px] text-subtle">
          <CheckCircle2 size={16} aria-hidden className="mt-px shrink-0 text-recent" />
          {t('Prête. ArcadeX se ferme et se rouvre tout seul.')}
        </p>
        {later}
        <button type="button" data-primary className={PRIMARY_BTN} onClick={() => run(api.installAppUpdate())}>
          <RotateCcw size={17} aria-hidden />
          {t('Redémarrer maintenant')}
        </button>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="flex flex-col gap-3">
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-3 text-sm text-soft">
          <AlertTriangle size={18} aria-hidden className="mt-px shrink-0 text-red-400" />
          <div>
            <b className="block text-text">{t('La mise à jour n’a pas abouti')}</b>
            {state.error} {t('Ta version actuelle marche toujours.')}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {later}
          <button
            type="button"
            data-primary
            className={PRIMARY_BTN}
            onClick={() => run(state.failedAction === 'check' ? api.checkAppUpdate().then(() => undefined) : api.downloadAppUpdate())}
          >
            <RotateCcw size={17} aria-hidden />
            {t('Réessayer')}
          </button>
        </div>
      </div>
    );
  }

  // 'available'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="m-0 flex min-w-[200px] flex-1 items-start gap-2 text-[13px] text-subtle">
          <Clock size={15} aria-hidden className="mt-0.5 shrink-0" />
          {state.manual ? t('Sur Mac, l’installation se fait à la main.') : t('Tu peux continuer à jouer pendant le téléchargement.')}
        </p>
        {later}
        <button type="button" data-primary className={PRIMARY_BTN} onClick={() => run(api.downloadAppUpdate())}>
          <Download size={17} aria-hidden />
          {state.manual ? t('Ouvrir la page de téléchargement') : t('Installer la mise à jour')}
        </button>
      </div>
      {state.manual && (
        <p className="m-0 text-xs leading-relaxed text-subtle">
          {t('Sur Mac, télécharge le fichier .dmg (Apple Silicon : « arm64 », Intel : « x64 ») puis glisse ArcadeX dans Applications pour remplacer l’ancienne version.')}
        </p>
      )}
    </div>
  );
}

/** Fenêtre « Nouvelle version » (maquette A, 2026-12-20) : grande carte au centre, nouveautés en tuiles. */
export function UpdateDialog({ state, onClose }: { state: AppUpdateState; onClose: () => void }) {
  const reduced = useReducedMotionPref();
  const dialogRef = useRef<HTMLDivElement>(null);
  const { highlights, rest } = useMemo(() => splitHighlights(state.notesDetail ?? []), [state.notesDetail]);
  const fallback = highlights.length === 0 && rest.length === 0 ? state.notes : undefined;

  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (dialogRef.current?.querySelector<HTMLButtonElement>('[data-primary]') ?? dialogRef.current?.querySelector<HTMLButtonElement>('button'))?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
        return;
      }
      // Garde le focus dans la fenêtre (Tab / Maj+Tab).
      if (e.key === 'Tab' && dialogRef.current) {
        const items = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')];
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  const cols = highlights.length >= 3 ? 'sm:grid-cols-3' : highlights.length === 2 ? 'sm:grid-cols-2' : '';

  return createPortal(
    <motion.div
      className="no-drag fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px] sm:p-6"
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduced ? undefined : { opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.18 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-dialog-title"
        initial={reduced ? false : { opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduced ? undefined : { opacity: 0, y: 10, scale: 0.98 }}
        transition={{ duration: reduced ? 0 : 0.2, ease: 'easeOut' }}
        className="flex max-h-full w-full max-w-[780px] flex-col overflow-hidden rounded-[24px] border border-fg/10 bg-popover shadow-[0_40px_120px_rgba(0,0,0,.55)]"
      >
        <div
          className="relative px-6 pb-4 pt-6 sm:px-8 sm:pt-7"
          style={{ background: 'radial-gradient(120% 140% at 0% 0%, color-mix(in srgb, var(--accent) 20%, transparent), transparent 60%)' }}
        >
          <button
            type="button"
            aria-label={t('Fermer')}
            onClick={onClose}
            className="absolute right-4 top-4 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-fg/8 text-soft outline-none hover:bg-fg/12 focus-visible:ring-4 focus-visible:ring-accent/40"
          >
            <X size={18} aria-hidden />
          </button>
          <div className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-accent-ink">
            <Sparkles size={15} aria-hidden />
            {t('Nouvelle version · {version}', { version: state.version ?? '—' })}
          </div>
          <h2 id="update-dialog-title" className="m-0 pr-12 font-display text-[26px] font-extrabold leading-tight text-balance text-text sm:text-[30px]">
            {t('Ce qui change pour toi')}
          </h2>
          <p className="m-0 mt-2 max-w-[560px] text-[15px] text-soft">{t('Tu utilises la version {currentVersion}.', { currentVersion: state.currentVersion })}</p>
        </div>

        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-6 pb-6 pt-1 sm:px-8">
          {highlights.length > 0 && (
            <section>
              <h3 className="m-0 font-display text-base font-extrabold text-text">✨ {t('À ne pas manquer')}</h3>
              <ul className={`m-0 mt-3 grid list-none grid-cols-1 gap-3 p-0 ${cols}`}>
                {highlights.map((p, i) => (
                  <Highlight key={i} point={p} />
                ))}
              </ul>
            </section>
          )}
          {rest.length > 0 && (
            <section>
              <h3 className="m-0 font-display text-base font-extrabold text-text">
                🔧 {highlights.length > 0 ? t('Aussi dans cette version') : t('Dans cette version')}
              </h3>
              <ul className="m-0 mt-2 list-none p-0">
                {rest.map((p, i) => (
                  <li key={i} className="flex flex-col gap-1.5 border-t border-fg/7 py-3 sm:grid sm:grid-cols-[120px_1fr] sm:gap-3">
                    <div className="pt-px">
                      <KindTag point={p} />
                    </div>
                    <p className="m-0 text-[15px] leading-relaxed text-soft">
                      {p.title && <b className="font-semibold text-text">{p.title} : </b>}
                      {p.text}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {fallback && <p className="m-0 whitespace-pre-line text-[15px] leading-relaxed text-soft">{fallback}</p>}
          {!fallback && highlights.length === 0 && rest.length === 0 && (
            <p className="m-0 text-[15px] text-subtle">{t('Des corrections et des améliorations pour que tout marche mieux.')}</p>
          )}
        </div>

        <div className="border-t border-fg/8 px-6 pb-5 pt-4 sm:px-8">
          <Footer state={state} onClose={onClose} />
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/** Pastille de la barre du haut : visible seulement quand une nouvelle version d'ArcadeX est connue. */
export function AppUpdatePill() {
  const { data: state } = useAppUpdate();
  const [open, setOpen] = useState(false);
  const pending = appUpdatePending(state);

  // La pastille disparaît (ex. plus de mise à jour) : la fenêtre ne doit pas se rouvrir toute seule ensuite.
  useEffect(() => {
    if (!pending) setOpen(false);
  }, [pending]);

  if (!pending || !state) return null;

  const percent = Math.round(state.percent ?? 0);
  const label =
    state.status === 'downloading'
      ? t('Téléchargement… {percent} %', { percent })
      : state.status === 'downloaded'
        ? t('Prête à installer')
        : t('Nouvelle version');
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="no-drag flex h-11 @max-[74rem]:h-10 @max-[62rem]:h-9 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-accent px-4 @max-[74rem]:px-3 @max-[58rem]:w-9 @max-[58rem]:justify-center @max-[58rem]:px-0 text-sm @max-[74rem]:text-[13px] font-bold text-on-accent transition-transform hover:scale-[1.03]"
      >
        <Sparkles size={16} aria-hidden className="shrink-0" />
        <span className="@max-[58rem]:hidden">{label}</span>
      </button>
      <AnimatePresence>{open && <UpdateDialog state={state} onClose={() => setOpen(false)} />}</AnimatePresence>
    </>
  );
}
