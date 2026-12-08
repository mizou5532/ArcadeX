import { useEffect } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, X } from 'lucide-react';
import { DEFAULT_STATS_LAYOUT, STATS_BLOCKS, moveStatsBlock, setStatsLayout, useStatsLayout } from '../stats-layout';
import { t } from '@shared/i18n';

/** N° 57 : choisir les blocs de la page Stats et leur ordre. */
export function StatsLayoutEditor({ onClose }: { onClose: () => void }) {
  const layout = useStatsLayout();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t('Personnaliser les stats')} className="flex max-h-[88vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-[22px] border border-fg/10 bg-popover/96 p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="m-0 font-display text-xl font-extrabold">{t('Personnaliser les stats')}</h2>
            <p className="m-0 text-xs text-subtle">{t('Coche les blocs à afficher et range-les dans l’ordre que tu veux.')}</p>
          </div>
          <button type="button" aria-label={t('Fermer')} onClick={onClose} className="ghost flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border text-text">
            <X size={18} />
          </button>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {layout.map((p, i) => {
            const label = STATS_BLOCKS.find((b) => b.id === p.id)!.label;
            return (
              <li key={p.id} className={`flex items-center gap-3 rounded-[12px] border border-fg/[.06] bg-surface px-3 py-2 ${p.visible ? '' : 'opacity-60'}`}>
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-sm font-semibold text-text">
                  <input type="checkbox" checked={p.visible} onChange={(e) => setStatsLayout(layout.map((x) => (x.id === p.id ? { ...x, visible: e.target.checked } : x)))} className="h-4 w-4 accent-accent" />
                  <span className="truncate">{label}</span>
                </label>
                <div className="flex shrink-0 gap-1">
                  <button type="button" aria-label={t('Monter : {label}', { label })} disabled={i === 0} onClick={() => setStatsLayout(moveStatsBlock(layout, p.id, -1))} className="ghost flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text disabled:cursor-default disabled:opacity-30">
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" aria-label={t('Descendre : {label}', { label })} disabled={i === layout.length - 1} onClick={() => setStatsLayout(moveStatsBlock(layout, p.id, 1))} className="ghost flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text disabled:cursor-default disabled:opacity-30">
                    <ArrowDown size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => setStatsLayout(DEFAULT_STATS_LAYOUT)} className="ghost inline-flex h-10 cursor-pointer items-center justify-center gap-2 self-start rounded-full border border-fg/15 px-4 text-sm font-semibold text-text">
          <RotateCcw size={15} aria-hidden />
          {t('Réinitialiser')}
        </button>
      </div>
    </div>
  );
}
