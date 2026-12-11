import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Search, Sparkles } from 'lucide-react';
import { groupDuplicateGames } from '@shared/game-groups';
import { normalize, paletteSearch, sortGames } from '@shared/library';
import type { Game } from '@shared/types';
import { THEMES, getAppearance, setAppearance } from '../appearance';
import { useGameGrouping } from '../game-grouping';
import { api } from '../bridge';
import { gamePath, useAction, useLibrary } from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';
import { CoverArt } from './ArtImage';
import { formatCoverMeta, primaryGameAction } from './GameCover';
import { PlatformBadge } from './PlatformBadge';
import { t } from '@shared/i18n';

const MAX_GAMES = 8;
const MAX_RECENT = 6;
const MAX_COMMANDS = 6;

interface Command {
  id: string;
  label: string;
  keywords: string;
  run: () => void;
}

type Item = { kind: 'game'; game: Game; reason?: string } | { kind: 'command'; command: Command };

/**
 * N° 12 : palette Ctrl+K. Champ vide : jeux joués récemment. Saisie : jeux (titre, puis studio,
 * genre, catégorie, collection) et commandes (pages, actualiser, thèmes, aide). Entrée ouvre ou
 * exécute, Ctrl+Entrée lance le jeu.
 */
export function SearchPalette({ onClose, onOpenHelp }: { onClose: () => void; onOpenHelp?: () => void }) {
  const navigate = useNavigate();
  const { data } = useLibrary();
  const actions = useAction();
  const grouping = useGameGrouping();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const games = useMemo(
    () => groupDuplicateGames((data?.games ?? []).filter((g) => !g.hidden), grouping).games,
    [data?.games, grouping],
  );

  const commands = useMemo<Command[]>(
    () => [
      { id: 'home', label: t("Aller à l'accueil"), keywords: t('accueil maison reprendre'), run: () => navigate('/') },
      { id: 'library', label: t('Aller à la bibliothèque'), keywords: t('bibliotheque jeux grille'), run: () => navigate('/library') },
      { id: 'random', label: t('Me proposer un jeu (au hasard)'), keywords: t('hasard aleatoire random de quoi jouer tirage'), run: () => navigate('/library', { state: { random: true } }) },
      { id: 'stats', label: t('Aller aux Stats'), keywords: t('statistiques graphiques heures'), run: () => navigate('/stats') },
      { id: 'settings', label: t('Ouvrir les réglages'), keywords: t('reglages parametres options apparence comptes'), run: () => navigate('/settings') },
      {
        id: 'refresh',
        label: t('Actualiser la bibliothèque'),
        keywords: t('actualiser rafraichir recharger f5'),
        run: () => void api.refresh().catch((e: unknown) => emitToast(actionErrorMessage(e))),
      },
      ...(onOpenHelp ? [{ id: 'help', label: t('Afficher les raccourcis clavier'), keywords: t('aide raccourcis clavier touches'), run: onOpenHelp }] : []),
      ...THEMES.map((th) => ({
        id: `theme-${th.id}`,
        label: t('Thème : {label}', { label: th.label }),
        keywords: t('theme apparence couleur {description}', { description: th.description }),
        run: () => setAppearance({ ...getAppearance(), theme: th.id }),
      })),
    ],
    [navigate, onOpenHelp],
  );

  const q = query.trim();
  const items = useMemo<Item[]>(() => {
    if (!q) {
      return sortGames(games, 'recent')
        .filter((g) => g.lastPlayed !== null)
        .slice(0, MAX_RECENT)
        .map((game) => ({ kind: 'game' as const, game }));
    }
    const nq = normalize(q);
    return [
      ...paletteSearch(games, q, MAX_GAMES).map((m) => ({ kind: 'game' as const, ...m })),
      ...commands
        .filter((c) => normalize(`${c.label} ${c.keywords}`).includes(nq))
        .slice(0, MAX_COMMANDS)
        .map((command) => ({ kind: 'command' as const, command })),
    ];
  }, [games, q, commands]);

  useEffect(() => input.current?.focus(), []);

  const run = (index: number, play = false) => {
    const item = items[index];
    if (!item) return;
    onClose();
    if (item.kind === 'command') item.command.run();
    else if (play) void actions[primaryGameAction(item.game).action](item.game.id);
    else navigate(gamePath(item.game.id));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(active, e.ctrlKey || e.metaKey);
    }
  };

  const firstCommand = items.findIndex((i) => i.kind === 'command');
  const groupLabel = (label: string) => (
    <li role="presentation" className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-muted">
      {label}
    </li>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[14vh] backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label={t('Recherche')}
        aria-modal="true"
        onKeyDown={onKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-[22px] border border-fg/10 bg-popover/96 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-5 py-4 text-muted">
          <Search size={18} aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="palette-results"
            aria-label={t('Rechercher un jeu')}
            placeholder={t('Un jeu, un studio, un genre, une commande…')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            className="flex-1 bg-transparent text-base text-text outline-none placeholder:text-muted"
          />
          <kbd className="rounded-md bg-fg/[.08] px-2 py-[3px] font-sans text-xs">{t('Échap')}</kbd>
        </div>
        <ul id="palette-results" role="listbox" aria-label={t('Résultats')} className="m-0 max-h-[440px] list-none overflow-y-auto p-2">
          {!q && items.length > 0 && groupLabel(t('Joués récemment'))}
          {items.map((item, i) => (
            <PaletteRow
              key={item.kind === 'game' ? item.game.id : item.command.id}
              item={item}
              active={i === active}
              header={i === firstCommand ? groupLabel(t('Commandes')) : null}
              onHover={() => setActive(i)}
              onPick={() => run(i)}
            />
          ))}
          {q && items.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">{t('Aucun résultat')}</li>}
        </ul>
        <div className="flex items-center gap-4 border-t border-border px-5 py-2.5 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft size={12} aria-hidden /> {t('ouvrir')}
          </span>
          <span>{t('Ctrl + Entrée : jouer')}</span>
          <span>{t('↑ ↓ : choisir')}</span>
        </div>
      </div>
    </div>
  );
}

function PaletteRow({
  item,
  active,
  header,
  onHover,
  onPick,
}: {
  item: Item;
  active: boolean;
  header: React.ReactNode;
  onHover: () => void;
  onPick: () => void;
}) {
  const cls = `flex cursor-pointer items-center gap-3 rounded-[14px] p-2 ${active ? 'bg-fg/[.08]' : ''}`;
  if (item.kind === 'command') {
    return (
      <>
        {header}
        <li role="option" aria-selected={active} aria-label={item.command.label} onMouseMove={onHover} onClick={onPick} className={cls}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-fg/[.08] text-accent-ink">
            <Sparkles size={16} aria-hidden />
          </span>
          <span className="flex-1 truncate text-sm font-semibold">{item.command.label}</span>
        </li>
      </>
    );
  }
  const { game, reason } = item;
  return (
    <li role="option" aria-selected={active} aria-label={game.title} onMouseMove={onHover} onClick={onPick} className={cls}>
      <div className="h-14 w-[37px] shrink-0 overflow-hidden rounded-md bg-surface-2">
        <CoverArt game={game} compact />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-semibold">{game.title}</span>
        <span className="truncate text-xs text-subtle">
          {formatCoverMeta(game)}
          {game.installed ? t(' · Installé') : ''}
        </span>
        {reason && <span className="truncate text-xs font-medium text-accent-ink">{reason}</span>}
      </div>
      <PlatformBadge platform={game.platform} />
    </li>
  );
}
