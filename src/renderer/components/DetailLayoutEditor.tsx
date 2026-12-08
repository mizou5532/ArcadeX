import { useEffect } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_DETAIL_LAYOUT, DETAIL_SECTIONS, moveSection, setDetailLayout, useDetailLayout, type DetailSectionInfo,
} from '../detail-layout';
import { t } from '@shared/i18n';

const COLUMNS: { id: DetailSectionInfo['column']; label: string }[] = [
  { id: 'main', get label() { return t('Colonne principale'); } },
  { id: 'side', get label() { return t('Colonne de droite'); } },
  { id: 'bottom', get label() { return t('En bas'); } },
];

/** N° 50 : choisir les sections de la fiche de jeu, leur ordre et celles repliées par défaut. */
export function DetailLayoutEditor({ onClose }: { onClose: () => void }) {
  const layout = useDetailLayout();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const update = (id: string, patch: { visible?: boolean; collapsed?: boolean }) =>
    setDetailLayout(layout.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Personnaliser la fiche')}
        className="flex max-h-[88vh] w-full max-w-xl flex-col gap-5 overflow-y-auto rounded-[22px] border border-fg/10 bg-popover/96 p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="m-0 font-display text-xl font-extrabold">{t('Personnaliser la fiche')}</h2>
            <p className="m-0 text-xs text-subtle">{t('Pour toutes les fiches de jeu. Une section repliée n’affiche que son titre.')}</p>
          </div>
          <button type="button" aria-label={t('Fermer')} onClick={onClose} className="ghost flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border text-text">
            <X size={18} />
          </button>
        </div>

        {COLUMNS.map((col) => {
          const rows = layout.filter((p) => DETAIL_SECTIONS.find((s) => s.id === p.id)?.column === col.id);
          return (
            <div key={col.id} className="flex flex-col gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{col.label}</span>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {rows.map((p, i) => {
                  const label = DETAIL_SECTIONS.find((s) => s.id === p.id)!.label;
                  return (
                    <li key={p.id} className={`flex items-center gap-3 rounded-[12px] border border-fg/[.06] bg-surface px-3 py-2 ${p.visible ? '' : 'opacity-60'}`}>
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-sm font-semibold text-text">
                        <input type="checkbox" checked={p.visible} onChange={(e) => update(p.id, { visible: e.target.checked })} className="h-4 w-4 accent-accent" />
                        <span className="truncate">{label}</span>
                      </label>
                      <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-subtle">
                        <input
                          type="checkbox"
                          checked={p.collapsed}
                          disabled={!p.visible}
                          onChange={(e) => update(p.id, { collapsed: e.target.checked })}
                          aria-label={t('Replier par défaut : {label}', { label })}
                          className="h-3.5 w-3.5 accent-accent"
                        />
                        {t('Replié')}
                      </label>
                      <div className="flex shrink-0 gap-1">
                        <button type="button" aria-label={t('Monter : {label}', { label })} disabled={i === 0} onClick={() => setDetailLayout(moveSection(layout, p.id, -1))} className="ghost flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text disabled:cursor-default disabled:opacity-30">
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" aria-label={t('Descendre : {label}', { label })} disabled={i === rows.length - 1} onClick={() => setDetailLayout(moveSection(layout, p.id, 1))} className="ghost flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text disabled:cursor-default disabled:opacity-30">
                          <ArrowDown size={14} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => setDetailLayout(DEFAULT_DETAIL_LAYOUT)}
          className="ghost inline-flex h-10 cursor-pointer items-center justify-center gap-2 self-start rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
        >
          <RotateCcw size={15} aria-hidden />
          {t('Réinitialiser')}
        </button>
      </div>
    </div>
  );
}
