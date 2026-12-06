import type { ReactNode } from 'react';

/** Cartes des pages de profil d'ami (Steam et multi-plateformes). */
export const CARD = 'flex flex-col gap-4 rounded-[22px] border border-fg/[.06] bg-surface p-[26px]';
export const H2 = 'm-0 font-display text-xl font-extrabold';
export const MUTED = 'm-0 text-sm text-subtle';

export function ProfileCard({ title, children, className = '', aside }: { title: string; children: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <section aria-label={title} className={`${CARD} ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={H2}>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
