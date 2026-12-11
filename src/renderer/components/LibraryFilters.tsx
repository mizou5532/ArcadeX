import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bookmark, Check, ChevronDown, Pin, Search, Trash2, X } from 'lucide-react';
import { EMPTY_QUERY, GAME_STATUSES, GAME_STATUS_LABELS, isEmptyQuery, type GameState, type LibraryQuery, type SortKey } from '@shared/library';
import { PLATFORM_INFO, PLATFORMS } from '@shared/platforms';
import { api } from '../bridge';
import type { CollectionInfo, Platform } from '@shared/types';
import { CollectionDot } from './CollectionsManager';
import { loadPinnedCategories, loadViews, savePinnedCategories, saveViews, type SavedView } from '../library-query';
import { Chip } from './Chip';
import { t } from '@shared/i18n';

const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Menu déroulant léger (fermé par Échap ou un clic à l'extérieur). */
function Dropdown({ label, count, children }: { label: string; count: number; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`ghost no-drag inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium ${
          count > 0 ? 'border-accent/60 bg-accent/10 text-text' : 'border-border bg-surface text-text'
        }`}
      >
        {label}
        {count > 0 && <span className="rounded-full bg-accent px-1.5 text-[11px] font-bold text-on-accent">{count}</span>}
        <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={label}
          className="absolute left-0 top-[calc(100%+8px)] z-40 max-h-[360px] w-[260px] overflow-y-auto rounded-[16px] border border-fg/10 bg-popover/97 p-1.5 shadow-[0_20px_60px_rgba(0,0,0,.6)] backdrop-blur-xl"
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const ITEM = 'flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-sm text-text transition-colors hover:bg-fg/[.08]';

function CheckItem({ label, checked, onToggle, dot }: { label: string; checked: boolean; onToggle: () => void; dot?: ReactNode }) {
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={checked} onClick={onToggle} className={ITEM}>
      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-fg/20">
        {checked && <Check size={12} className="text-accent-ink" aria-hidden />}
      </span>
      {dot}
      <span className="flex-1 truncate">{label}</span>
    </button>
  );
}

/**
 * N° 13 : barre de filtres de la bibliothèque. Puces rapides cumulables (état, plateforme), champ
 * « Filtrer… », menus Genres et Collections, filtres actifs en puces avec ✕, vues enregistrées.
 */
export function LibraryFilters({
  query,
  onChange,
  sort,
  onApplyView,
  categories,
  collections,
  updatesCount,
  hiddenCount = 0,
  showHidden = false,
  onToggleHidden,
  onManageCollections,
  friendsAvailable = false,
  platforms = ['steam', 'epic'],
}: {
  query: LibraryQuery;
  onChange: (q: LibraryQuery) => void;
  sort: SortKey;
  onApplyView: (v: SavedView) => void;
  categories: string[];
  collections: CollectionInfo[];
  updatesCount: number;
  hiddenCount?: number;
  showHidden?: boolean;
  onToggleHidden?: () => void;
  onManageCollections: () => void;
  /** Amis Steam chargés : filtre « Joué par tes amis ». */
  friendsAvailable?: boolean;
  /** Plateformes ayant au moins un jeu (une puce chacune ; Steam et Epic par défaut). */
  platforms?: readonly Platform[];
}) {
  const [views, setViews] = useState<SavedView[]>(loadViews);
  const [pinned, setPinned] = useState<string[]>(loadPinnedCategories);
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState('');
  const set = (patch: Partial<LibraryQuery>) => onChange({ ...query, ...patch });
  const state = (s: GameState) => ({ active: query.states.includes(s), onClick: () => set({ states: toggle(query.states, s) }) });
  const platform = (p: Platform) => ({ active: query.platforms.includes(p), onClick: () => set({ platforms: toggle(query.platforms, p) }) });
  const storeViews = (next: SavedView[]) => {
    setViews(next);
    saveViews(next);
  };
  const togglePin = (cat: string) => {
    const next = toggle(pinned, cat);
    setPinned(next);
    savePinnedCategories(next);
  };
  const visiblePinned = pinned.filter((c) => categories.includes(c));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5" role="toolbar" aria-label={t('Filtres')}>
        <Chip
          active={!showHidden && isEmptyQuery(query)}
          onClick={() => {
            if (showHidden && onToggleHidden) onToggleHidden();
            onChange({ ...EMPTY_QUERY });
          }}
        >
          {t('Tous')}
        </Chip>
        <Chip {...state('installed')}>{t('Installés')}</Chip>
        {(api.platform() === 'darwin' || query.states.includes('macCompatible')) && <Chip {...state('macCompatible')}>{t('Jouable sur ce Mac')}</Chip>}
        {PLATFORMS.filter((p) => platforms.includes(p) || query.platforms.includes(p)).map((p) => (
          <Chip key={p} {...platform(p)}>
            {PLATFORM_INFO[p].short}
          </Chip>
        ))}
        <Chip {...state('favorites')}>{t('Favoris')}</Chip>
        <Chip {...state('neverPlayed')}>{t('Jamais lancés')}</Chip>
        <Chip {...state('localCoop')}>{t('Soirée entre amis')}</Chip>
        {(friendsAvailable || query.states.includes('friendsPlayed')) && <Chip {...state('friendsPlayed')}>{t('Joué par tes amis')}</Chip>}
        {updatesCount > 0 && <Chip {...state('updates')}>{t('Mises à jour ({updatesCount})', { updatesCount })}</Chip>}
        {hiddenCount > 0 && onToggleHidden && (
          <Chip active={showHidden} onClick={onToggleHidden}>
            {t('Masqués ({hiddenCount})', { hiddenCount })}
          </Chip>
        )}
        {visiblePinned.map((c) => (
          <Chip
            key={c}
            active={query.categories.includes(c)}
            onClick={() => set({ categories: toggle(query.categories, c) })}
          >
            {c}
          </Chip>
        ))}
        <span aria-hidden className="mx-1 h-6 w-px bg-fg/12" />
        <Dropdown
          label={t('Suivi')}
          count={query.states.filter((s) => (GAME_STATUSES as readonly string[]).includes(s)).length}
        >
          {() =>
            GAME_STATUSES.map((st) => (
              <CheckItem
                key={st}
                label={GAME_STATUS_LABELS[st]}
                checked={query.states.includes(st)}
                onToggle={() => set({ states: toggle(query.states, st) })}
              />
            ))
          }
        </Dropdown>
        <Dropdown label={t('Genres')} count={query.categories.length}>
          {() =>
            categories.length ? (
              categories.map((c) => {
                const isPinned = pinned.includes(c);
                return (
                  <div key={c} className="flex items-center gap-1">
                    <div className="min-w-0 flex-1">
                      <CheckItem label={c} checked={query.categories.includes(c)} onToggle={() => set({ categories: toggle(query.categories, c) })} />
                    </div>
                    <button
                      type="button"
                      aria-label={isPinned ? t('Désépingler {c}', { c }) : t('Épingler {c}', { c })}
                      title={isPinned ? t('Retirer de la barre') : t('Épingler dans la barre')}
                      onClick={() => togglePin(c)}
                      className={`ghost flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors ${
                        isPinned ? 'text-accent-ink' : 'text-subtle hover:text-text'
                      }`}
                    >
                      <Pin size={13} className={isPinned ? 'fill-accent' : ''} aria-hidden />
                    </button>
                  </div>
                );
              })
            ) : (
              <p className="m-0 px-3 py-2 text-sm text-subtle">{t("Aucun genre connu pour l'instant.")}</p>
            )
          }
        </Dropdown>
        <Dropdown label={t('Collections')} count={query.collections.length}>
          {(close) => (
            <>
              {collections.length ? (
                collections.map((c) => (
                  <CheckItem
                    key={c.name}
                    label={c.name}
                    dot={<CollectionDot color={c.color} />}
                    checked={query.collections.includes(c.name)}
                    onToggle={() => set({ collections: toggle(query.collections, c.name) })}
                  />
                ))
              ) : (
                <p className="m-0 px-3 py-2 text-sm text-subtle">{t("Crée une collection depuis le menu « … » d'une jaquette ou avec « Sélectionner ».")}</p>
              )}
              <div className="my-1.5 h-px bg-fg/[.08]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  onManageCollections();
                }}
                className={ITEM}
              >
                {t('Gérer les collections…')}
              </button>
            </>
          )}
        </Dropdown>
        <Dropdown label={t('Vues')} count={0}>
          {(close) => (
            <>
              {views.map((v) => (
                <div key={v.name} className="flex items-center gap-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onApplyView(v);
                      close();
                    }}
                    className={`${ITEM} flex-1`}
                  >
                    <Bookmark size={14} className="text-subtle" aria-hidden />
                    <span className="flex-1 truncate">{v.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t('Supprimer la vue {name}', { name: v.name })}
                    onClick={() => storeViews(views.filter((x) => x.name !== v.name))}
                    className="ghost flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-subtle"
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
              ))}
              {views.length > 0 && <div className="my-1.5 h-px bg-fg/[.08]" />}
              {naming ? (
                <form
                  className="flex items-center gap-1.5 px-2 py-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = viewName.trim();
                    if (!name) return;
                    storeViews([...views.filter((x) => x.name !== name), { name, query, sort }]);
                    setViewName('');
                    setNaming(false);
                    close();
                  }}
                >
                  <input
                    autoFocus
                    aria-label={t('Nom de la vue')}
                    placeholder={t('Nom de la vue…')}
                    value={viewName}
                    onChange={(e) => setViewName(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-fg/15 bg-bg px-2.5 py-1.5 text-sm text-text outline-none focus:border-accent"
                  />
                </form>
              ) : (
                <button type="button" role="menuitem" onClick={() => setNaming(true)} className={ITEM}>
                  <Bookmark size={14} className="text-accent-ink" aria-hidden />
                  {t('Enregistrer cette vue…')}
                </button>
              )}
            </>
          )}
        </Dropdown>
        <label className="ml-auto flex h-10 min-w-[200px] items-center gap-2 rounded-full border border-border bg-surface px-3.5 text-subtle focus-within:border-accent">
          <Search size={15} aria-hidden />
          <input
            type="search"
            aria-label={t('Filtrer la bibliothèque')}
            placeholder={t('Filtrer…')}
            value={query.text}
            onChange={(e) => set({ text: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted"
          />
        </label>
      </div>
      {(query.categories.length > 0 || query.collections.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {[...query.categories.map((c) => ({ c, kind: 'categories' as const })), ...query.collections.map((c) => ({ c, kind: 'collections' as const }))].map(({ c, kind }) => (
            <span key={`${kind}:${c}`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent/15 pl-3 pr-1 text-[13px] font-semibold text-text">
              {c}
              <button
                type="button"
                aria-label={t('Retirer le filtre {c}', { c })}
                onClick={() => set({ [kind]: query[kind].filter((x) => x !== c) })}
                className="ghost flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
              >
                <X size={13} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
