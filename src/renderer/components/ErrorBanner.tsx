import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLibrary } from '../hooks';

export function ErrorBanner() {
  const { data } = useLibrary();
  if (!data?.errors.length) return null;
  return (
    <div className="flex flex-col gap-2 px-6 pt-3" role="alert">
      {data.errors.map((e) => (
        <div
          key={`${e.source}-${e.code}`}
          className="flex items-center gap-3 rounded-[14px] border border-accent/30 bg-accent/10 px-4 py-2.5 text-sm"
        >
          <AlertTriangle size={16} className="shrink-0 text-accent" aria-hidden />
          <span className="flex-1">{e.message}</span>
          <Link to="/settings" className="font-semibold text-accent underline-offset-2 hover:underline">
            Ouvrir les réglages
          </Link>
        </div>
      ))}
    </div>
  );
}
