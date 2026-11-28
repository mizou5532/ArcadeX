import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { searchGames } from '@shared/library';
import { gamePath, useLibrary } from '../hooks';
import { PlatformBadge } from './PlatformBadge';

const MAX_RESULTS = 8;

export function SearchPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { data } = useLibrary();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(
    () => (query.trim() ? searchGames(data?.games ?? [], query).slice(0, MAX_RESULTS) : []),
    [data, query],
  );

  useEffect(() => input.current?.focus(), []);

  const open = (index: number) => {
    const game = results[index];
    if (!game) return;
    navigate(gamePath(game.id));
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      open(active);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[14vh] backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label="Recherche"
        aria-modal="true"
        onKeyDown={onKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-[22px] border border-white/10 bg-[rgba(22,24,32,.96)] shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-5 py-4 text-muted">
          <Search size={18} aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="palette-results"
            aria-label="Rechercher un jeu"
            placeholder="Rechercher un jeu…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            className="flex-1 bg-transparent text-base text-text outline-none placeholder:text-muted"
          />
          <kbd className="rounded-md bg-white/[.08] px-2 py-[3px] font-sans text-xs">Échap</kbd>
        </div>
        <ul id="palette-results" role="listbox" aria-label="Résultats" className="max-h-[420px] overflow-y-auto p-2">
          {results.map((g, i) => (
            <li
              key={g.id}
              role="option"
              aria-selected={i === active}
              aria-label={g.title}
              onMouseMove={() => setActive(i)}
              onClick={() => open(i)}
              className={`flex cursor-pointer items-center gap-3 rounded-[14px] p-2 ${i === active ? 'bg-white/[.08]' : ''}`}
            >
              {g.art.cover ? (
                <img src={g.art.cover} alt="" className="h-14 w-[37px] shrink-0 rounded-md object-cover" />
              ) : (
                <div className="h-14 w-[37px] shrink-0 rounded-md bg-surface-2" />
              )}
              <span className="flex-1 truncate text-sm font-semibold">{g.title}</span>
              <PlatformBadge platform={g.platform} />
            </li>
          ))}
          {query.trim() && results.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted">Aucun jeu trouvé</li>
          )}
        </ul>
      </div>
    </div>
  );
}
