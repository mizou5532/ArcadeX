import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLibrary } from '../hooks';
import { t } from '@shared/i18n';

/**
 * `overlay` : la barre du haut flotte en `absolute` (accueil, fiche) ; le bandeau se place alors
 * juste en dessous (82 px = hauteur de la barre sur une ligne) au lieu d'être recouvert par elle.
 */
export function ErrorBanner({ overlay = false }: { overlay?: boolean }) {
  const { data } = useLibrary();
  if (!data?.errors.length) return null;
  const position = overlay ? 'absolute inset-x-0 top-[82px] z-10' : '';
  return (
    <div className={`flex flex-col gap-2 px-6 pt-3 ${position}`} role="alert">
      {data.errors.map((e) => (
        <div
          key={`${e.source}-${e.code}`}
          className="flex items-center gap-3 rounded-[14px] border border-accent/30 bg-accent/10 px-4 py-2.5 text-sm"
        >
          <AlertTriangle size={16} className="shrink-0 text-accent-ink" aria-hidden />
          <span className="flex-1">{e.message}</span>
          <Link to="/settings" className="font-semibold text-accent-ink underline-offset-2 hover:underline">
            {t('Ouvrir les réglages')}
          </Link>
        </div>
      ))}
    </div>
  );
}
