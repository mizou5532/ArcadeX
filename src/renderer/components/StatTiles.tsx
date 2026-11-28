import { formatLastPlayed, formatPlaytime } from '@shared/format';
import type { Game } from '@shared/types';

function shortLastPlayed(iso: string | null, playtime: number | null): string {
  const full = formatLastPlayed(iso, playtime);
  if (full.startsWith('Joué ')) {
    const rest = full.slice(5);
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return full;
}

function criticBadgeStyle(score: number): { background: string; color: string } {
  if (score >= 75) return { background: 'var(--score-high)', color: 'var(--on-score-high)' };
  if (score >= 50) return { background: 'var(--score-mid)', color: 'var(--on-score-mid)' };
  return { background: 'var(--score-low)', color: 'var(--on-score-low)' };
}

export function StatTiles({ game }: { game: Game }) {
  const last = shortLastPlayed(game.lastPlayed, game.playtimeMinutes);
  const playtime = formatPlaytime(game.playtimeMinutes);
  const ach = game.achievements && game.achievements.total > 0 ? game.achievements : null;
  const achPct = ach ? Math.round((ach.unlocked / ach.total) * 100) : 0;
  const critic = game.meta?.criticScore;
  const criticSource =
    game.meta?.criticSource === 'metacritic'
      ? 'Metacritic'
      : game.meta?.criticSource === 'igdb'
        ? 'IGDB'
        : undefined;

  return (
    <div className="flex flex-wrap overflow-hidden rounded-[18px] border border-fg/[.08] bg-surface/72 backdrop-blur-md">
      <div className="flex flex-col gap-1 border-r border-fg/[.07] px-[22px] py-3">
        <span className="text-[11px] font-bold tracking-[0.1em] text-subtle">DERNIÈRE SESSION</span>
        <span className="text-lg font-bold text-text">{last}</span>
      </div>

      <div className="flex flex-col gap-1 border-r border-fg/[.07] px-[22px] py-3">
        <span className="text-[11px] font-bold tracking-[0.1em] text-subtle">TEMPS DE JEU</span>
        <span className="text-lg font-bold text-text">{playtime}</span>
      </div>

      <div
        data-testid="stat-achievements"
        className="flex flex-col gap-1 border-r border-fg/[.07] px-[22px] py-3"
      >
        <span className="text-[11px] font-bold tracking-[0.1em] text-subtle">SUCCÈS</span>
        {ach ? (
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold text-text">
              {ach.unlocked}/{ach.total}
            </span>
            <span className="h-1.5 w-[110px] overflow-hidden rounded-full bg-fg/12">
              <span
                className="block h-full rounded-full bg-accent transition-all duration-300"
                style={{ width: `${achPct}%` }}
              />
            </span>
          </div>
        ) : (
          <span className="text-lg font-bold text-text">—</span>
        )}
      </div>

      <div
        className="flex flex-col gap-1 px-[22px] py-3"
        title={criticSource ? `Source : ${criticSource}` : undefined}
      >
        <span className="text-[11px] font-bold tracking-[0.1em] text-subtle">NOTE CRITIQUE</span>
        {critic != null ? (
          <span className="flex items-center gap-2 text-lg font-bold">
            <span
              className="rounded-lg px-2 py-[1px] font-display font-extrabold"
              style={criticBadgeStyle(critic)}
            >
              {Math.round(critic)}
            </span>
            {criticSource && <span className="text-[13px] font-medium text-subtle">{criticSource}</span>}
          </span>
        ) : (
          <span className="text-lg font-bold text-text">—</span>
        )}
      </div>
    </div>
  );
}
