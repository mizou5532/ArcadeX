import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { t } from '@shared/i18n';

/**
 * N° 50 : section de la fiche, repliable. Repliée, elle n'affiche que son titre (un clic l'ouvre) ;
 * l'état revient au réglage « replié par défaut » à chaque nouvelle fiche (`resetKey`).
 * - colonne principale : le titre cliquable est fourni ici, `actions` s'affiche à sa droite ;
 * - `card` : carte de la colonne latérale qui a déjà son propre titre (bouton « Replier » en coin).
 */
export function DetailSection({
  title,
  collapsedByDefault,
  resetKey,
  card = false,
  actions,
  children,
}: {
  title: string;
  collapsedByDefault: boolean;
  resetKey: string;
  card?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(!collapsedByDefault);
  useEffect(() => setOpen(!collapsedByDefault), [collapsedByDefault, resetKey]);

  if (card) {
    if (!open) {
      return (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setOpen(true)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[24px] border border-fg/[.06] bg-surface px-[26px] py-5 text-left transition-colors hover:border-fg/15"
        >
          <span className="font-display text-2xl font-extrabold">{title}</span>
          <ChevronDown size={18} className="text-subtle" aria-hidden />
        </button>
      );
    }
    return (
      <div className="relative">
        {children}
        <button
          type="button"
          aria-expanded
          aria-label={t('Replier : {title}', { title })}
          title={t('Replier')}
          onClick={() => setOpen(false)}
          className="absolute -top-3 right-7 z-10 flex h-6 cursor-pointer items-center gap-1 rounded-full border border-fg/10 bg-surface-2 px-2.5 text-[11px] font-semibold text-subtle transition-colors hover:text-text"
        >
          {t('Replier')}
          <ChevronUp size={12} aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <section aria-label={title} className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="group flex cursor-pointer items-center gap-2.5 text-left"
        >
          <h2 className="m-0 font-display text-[26px] font-extrabold">{title}</h2>
          {open ? (
            <ChevronUp size={20} className="text-subtle transition-colors group-hover:text-text" aria-hidden />
          ) : (
            <ChevronDown size={20} className="text-subtle transition-colors group-hover:text-text" aria-hidden />
          )}
        </button>
        {open && actions}
      </div>
      {open && children}
    </section>
  );
}
