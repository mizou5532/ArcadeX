import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Search, ShoppingBag, Sparkles, TrendingDown } from 'lucide-react';
import { groupDuplicateGames } from '@shared/game-groups';
import { normalize, paletteSearch, sortGames } from '@shared/library';
import { isAtHistoryLow, type StoreGameSummary } from '@shared/store';
import type { Game } from '@shared/types';
import { THEMES, getAppearance, setAppearance } from '../appearance';
import { useGameGrouping } from '../game-grouping';
import { api } from '../bridge';
import { gamePath, storeGamePath, useAction, useFriendsOverview, useLibrary, useStoreNavOn } from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';
import { CoverArt } from './ArtImage';
import { formatCoverMeta, primaryGameAction } from './GameCover';
import { PlatformBadge } from './PlatformBadge';
import { StoreArt, formatStoreCents } from './StoreShared';
import { plural, t } from '@shared/i18n';

const MAX_GAMES = 8;
const MAX_STORE = 5;
const MAX_RECENT = 6;
const MAX_COMMANDS = 6;
const STORE_DEBOUNCE_MS = 300;

interface Command {
  id: string;
  label: string;
  keywords: string;
  run: () => void;
}

type Item =
  | { kind: 'game'; game: Game; reason?: string }
  | { kind: 'store'; game: StoreGameSummary }
  | { kind: 'command'; command: Command };

/**
 * N° 12 : palette Ctrl+K. Champ vide : jeux joués récemment. Saisie : jeux de la bibliothèque,
 * résultats de la Boutique avec leur prix (après une courte pause de frappe) et commandes.
 * Entrée ouvre ou exécute, Ctrl+Entrée lance le jeu.
 */
export function SearchPalette({ onClose, onOpenHelp }: { onClose: () => void; onOpenHelp?: () => void }) {
  const navigate = useNavigate();
  const { data } = useLibrary();
  const { data: friendsOverview } = useFriendsOverview();
  const storeOn = useStoreNavOn();
  const actions = useAction();
  const grouping = useGameGrouping();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [storeGames, setStoreGames] = useState<StoreGameSummary[]>([]);
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeFailed, setStoreFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const games = useMemo(
    () => groupDuplicateGames((data?.games ?? []).filter((g) => !g.hidden), grouping).games,
    [data?.games, grouping],
  );

  const friendNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of friendsOverview?.friends ?? []) map.set(f.presence.steamId, f.presence.name);
    return map;
  }, [friendsOverview?.friends]);

  const commands = useMemo<Command[]>(
    () => [
      { id: 'home', label: t("Aller à l'accueil"), keywords: t('accueil maison reprendre'), run: () => navigate('/') },
      { id: 'library', label: t('Aller à la bibliothèque'), keywords: t('bibliotheque jeux grille'), run: () => navigate('/library') },
      ...(storeOn
        ? [{ id: 'store', label: t('Aller à la Boutique'), keywords: t('boutique magasin soldes gratuits bundles prix'), run: () => navigate('/store') }]
        : []),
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
    [navigate, onOpenHelp, storeOn],
  );

  const q = query.trim();

  // Recherche boutique différée : n'appelle rien tant que la personne tape ou sous 2 caractères.
  useEffect(() => {
    if (!storeOn || q.length < 2) {
      setStoreGames([]);
      setStoreLoading(false);
      setStoreFailed(false);
      return;
    }
    let cancelled = false;
    setStoreLoading(true);
    setStoreFailed(false);
    const timer = window.setTimeout(() => {
      void api
        .storeSearch(q)
        .then((res) => {
          if (cancelled) return;
          setStoreGames(res.games.slice(0, MAX_STORE));
          setStoreFailed(res.status === 'error' && res.games.length === 0);
        })
        .catch(() => {
          if (cancelled) return;
          setStoreGames([]);
          setStoreFailed(true);
        })
        .finally(() => {
          if (!cancelled) setStoreLoading(false);
        });
    }, STORE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, storeOn]);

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
      ...storeGames.map((game) => ({ kind: 'store' as const, game })),
      ...commands
        .filter((c) => normalize(`${c.label} ${c.keywords}`).includes(nq))
        .slice(0, MAX_COMMANDS)
        .map((command) => ({ kind: 'command' as const, command })),
    ];
  }, [games, q, storeGames, commands]);

  useEffect(() => {
    setActive((a) => (items.length === 0 ? 0 : Math.min(a, items.length - 1)));
  }, [items.length]);

  useEffect(() => input.current?.focus(), []);

  const run = (index: number, play = false) => {
    const item = items[index];
    if (!item) return;
    onClose();
    if (item.kind === 'command') item.command.run();
    else if (item.kind === 'store') navigate(storeGamePath(item.game.id));
    else if (play) void actions[primaryGameAction(item.game).action](item.game.id);
    else navigate(gamePath(item.game.id));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(0, items.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(active, e.ctrlKey || e.metaKey);
    }
  };

  const firstGame = q ? items.findIndex((i) => i.kind === 'game') : -1;
  const firstStore = items.findIndex((i) => i.kind === 'store');
  const firstCommand = items.findIndex((i) => i.kind === 'command');
  const showStoreHeaderOutside = storeOn && q.length >= 2 && firstStore === -1 && (storeLoading || storeFailed);

  const groupLabel = (label: string) => (
    <li role="presentation" className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-muted">
      {label}
    </li>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-sm"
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
            aria-activedescendant={items.length > 0 ? `palette-opt-${active}` : undefined}
            aria-label={t('Rechercher un jeu')}
            placeholder={t('Un jeu, un prix en boutique, un studio, une commande…')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            className="flex-1 bg-transparent text-base text-text outline-none placeholder:text-muted"
          />
          <kbd className="rounded-md bg-fg/[.08] px-2 py-[3px] font-sans text-xs">{t('Échap')}</kbd>
        </div>
        <ul id="palette-results" role="listbox" aria-label={t('Résultats')} className="m-0 max-h-[460px] list-none overflow-y-auto p-2">
          {!q && items.length > 0 && groupLabel(t('Joués récemment'))}
          {items.map((item, i) => (
            <PaletteRow
              key={
                item.kind === 'game'
                  ? `lib:${item.game.id}`
                  : item.kind === 'store'
                    ? `store:${item.game.id}`
                    : `cmd:${item.command.id}`
              }
              optionId={`palette-opt-${i}`}
              item={item}
              active={i === active}
              friendNames={friendNames}
              header={
                i === firstGame && (firstStore !== -1 || storeLoading)
                  ? groupLabel(t('Dans ta bibliothèque'))
                  : i === firstStore
                    ? groupLabel(t('En boutique'))
                    : i === firstCommand
                      ? groupLabel(t('Commandes'))
                      : null
              }
              onHover={() => setActive(i)}
              onPick={() => run(i)}
            />
          ))}
          {showStoreHeaderOutside && (
            <>
              {groupLabel(t('En boutique'))}
              {storeLoading && (
                <li role="presentation" className="flex items-center gap-3 rounded-[14px] p-2">
                  <span className="h-10 w-[72px] shrink-0 animate-pulse rounded-md bg-fg/10" />
                  <span className="flex flex-1 flex-col gap-1.5">
                    <span className="h-3.5 w-40 animate-pulse rounded bg-fg/10" />
                    <span className="h-3 w-24 animate-pulse rounded bg-fg/10" />
                  </span>
                </li>
              )}
              {!storeLoading && storeFailed && (
                <li role="presentation" className="px-3 py-2 text-xs text-subtle">
                  {t('Prix des boutiques indisponibles pour l’instant. Tes jeux restent cherchables.')}
                </li>
              )}
            </>
          )}
          {q && items.length === 0 && !storeLoading && (
            <li className="px-3 py-6 text-center text-sm text-muted">{t('Aucun résultat')}</li>
          )}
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
  optionId,
  item,
  active,
  friendNames,
  header,
  onHover,
  onPick,
}: {
  optionId: string;
  item: Item;
  active: boolean;
  friendNames: Map<string, string>;
  header: React.ReactNode;
  onHover: () => void;
  onPick: () => void;
}) {
  const cls = `flex cursor-pointer items-center gap-3 rounded-[14px] p-2 ${active ? 'bg-fg/[.08]' : ''}`;
  if (item.kind === 'command') {
    return (
      <>
        {header}
        <li id={optionId} role="option" aria-selected={active} aria-label={item.command.label} onMouseMove={onHover} onClick={onPick} className={cls}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-fg/[.08] text-accent-ink">
            {item.command.id === 'store' ? <ShoppingBag size={16} aria-hidden /> : <Sparkles size={16} aria-hidden />}
          </span>
          <span className="flex-1 truncate text-sm font-semibold">{item.command.label}</span>
        </li>
      </>
    );
  }
  if (item.kind === 'store') {
    const g = item.game;
    const offer = g.best ?? null;
    const offerCount = g.offerCount ?? (offer ? 1 : 0);
    const atLow = offer != null && isAtHistoryLow(offer.price, g.historyLow ?? null);
    const friends = (g.friendIds ?? []).map((id) => friendNames.get(id)).filter(Boolean) as string[];
    const subParts: string[] = [];
    if (offer) {
      subParts.push(
        offerCount > 1
          ? plural(offerCount, '{shop} · {n} boutique', '{shop} · {n} boutiques', { shop: offer.shop })
          : offer.shop,
      );
    }
    if (friends.length === 1) subParts.push(t('{name} l’a', { name: friends[0] }));
    else if (friends.length > 1) subParts.push(t('{n} amis l’ont', { n: friends.length }));
    const priceLabel = offer
      ? offer.price === 0
        ? t('Gratuit')
        : offerCount > 1 && !offer.estimated
          ? t('dès {price}', { price: formatStoreCents(offer.price, offer.currency, offer.estimated) })
          : formatStoreCents(offer.price, offer.currency, offer.estimated)
      : '—';

    return (
      <>
        {header}
        <li
          id={optionId}
          role="option"
          aria-selected={active}
          aria-label={t('{title} — En boutique ({price})', { title: g.title, price: priceLabel })}
          onMouseMove={onHover}
          onClick={onPick}
          className={cls}
        >
          <StoreArt src={g.image} title={g.title} className="h-11 w-[78px] shrink-0 rounded-md" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-sm font-semibold text-text">{g.title}</span>
            <span className="truncate text-xs text-subtle">
              {subParts.join(' · ') || t('Voir les prix en boutique')}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
            {atLow && (
              <span
                title={t('Plus bas prix historique')}
                className="inline-flex h-6 items-center gap-0.5 rounded-full bg-recent/15 px-2 text-[11px] font-bold text-recent"
              >
                <TrendingDown size={11} aria-hidden />
              </span>
            )}
            {offer && offer.cut > 0 && (
              <span className="rounded-md bg-recent/18 px-1.5 py-0.5 text-xs font-extrabold text-recent">
                −{offer.cut} %
              </span>
            )}
            <span className="text-sm font-extrabold text-text">{priceLabel}</span>
          </div>
        </li>
      </>
    );
  }
  const { game, reason } = item;
  return (
    <>
      {header}
      <li id={optionId} role="option" aria-selected={active} aria-label={game.title} onMouseMove={onHover} onClick={onPick} className={cls}>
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
    </>
  );
}
