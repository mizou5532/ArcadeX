import { useEffect } from 'react';
import { X } from 'lucide-react';
import { SHORTCUTS } from '../shortcuts';
import { t } from '@shared/i18n';

/** N° 11 : aide des raccourcis, ouverte avec « ? ». */
export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Raccourcis clavier')}
        className="w-full max-w-lg rounded-[22px] border border-fg/10 bg-popover/96 p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)]"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="m-0 font-display text-xl font-extrabold">{t('Raccourcis clavier')}</h2>
          <button type="button" aria-label={t('Fermer')} onClick={onClose} className="ghost flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border text-text">
            <X size={18} />
          </button>
        </div>
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {SHORTCUTS.map((s) => (
            <li key={s.keys} className="flex items-center justify-between gap-4 text-sm">
              <span className="text-soft">{s.label}</span>
              <kbd className="shrink-0 rounded-md bg-fg/[.08] px-2 py-[3px] font-sans text-xs text-text">{s.keys}</kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
