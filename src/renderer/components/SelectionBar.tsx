import { useState } from 'react';
import { FolderMinus, FolderPlus, X } from 'lucide-react';
import type { CollectionInfo, Game } from '@shared/types';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { CollectionDot } from './CollectionsManager';
import { plural, t } from '@shared/i18n';

/** N° 14 : actions sur les jeux sélectionnés dans la grille. */
export function SelectionBar({
  selected,
  games,
  collections,
  onSelectAll,
  onDone,
}: {
  selected: string[];
  games: Game[];
  collections: CollectionInfo[];
  onSelectAll: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [menu, setMenu] = useState<'add' | 'remove' | null>(null);
  const [name, setName] = useState('');
  const n = selected.length;
  const inSelection = new Set(games.filter((g) => selected.includes(g.id)).flatMap((g) => g.collections));
  const apply = (col: string, add: boolean) => {
    void api
      .editCollection(selected, col, add)
      .then(onDone)
      .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
  };
  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-sm text-text hover:bg-fg/[.08]';
  const btn = 'ghost inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border border-fg/12 px-4 text-sm font-semibold text-text disabled:opacity-40';

  return (
    <div className="fixed bottom-6 left-1/2 z-40 w-max max-w-[calc(100vw-32px)] -translate-x-1/2">
      {menu && (
        <div role="menu" aria-label={menu === 'add' ? t('Ajouter à une collection') : t("Retirer d'une collection")} className="absolute bottom-[calc(100%+10px)] left-1/2 w-[280px] -translate-x-1/2 rounded-[16px] border border-fg/10 bg-popover/97 p-1.5 shadow-[0_20px_60px_rgba(0,0,0,.6)]">
          {(menu === 'add' ? collections : collections.filter((c) => inSelection.has(c.name))).map((c) => (
            <button key={c.name} type="button" role="menuitem" onClick={() => apply(c.name, menu === 'add')} className={item}>
              <CollectionDot color={c.color} />
              <span className="flex-1 truncate">{c.name}</span>
            </button>
          ))}
          {menu === 'add' && (
            <form
              className="flex items-center gap-1.5 px-2 py-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) apply(name.trim(), true);
              }}
            >
              <input
                autoFocus
                aria-label={t('Nouvelle collection')}
                placeholder={t('Nouvelle collection…')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-fg/15 bg-bg px-2.5 py-1.5 text-sm text-text outline-none focus:border-accent"
              />
            </form>
          )}
        </div>
      )}
      <div className="flex items-center gap-2 rounded-full border border-fg/10 bg-popover/96 py-2 pl-5 pr-2 shadow-[0_20px_60px_rgba(0,0,0,.6)] backdrop-blur-xl">
        <span className="mr-2 shrink-0 whitespace-nowrap text-sm font-semibold text-text">
          {plural(n, '{n} jeu sélectionné', '{n} jeux sélectionnés')}
        </span>
        <button type="button" onClick={onSelectAll} className={btn}>
          {t('Tout sélectionner')}
        </button>
        <button type="button" disabled={n === 0} onClick={() => setMenu(menu === 'add' ? null : 'add')} className={btn}>
          <FolderPlus size={15} aria-hidden /> {' '}{t('Ajouter à une collection')}
        </button>
        <button type="button" disabled={n === 0 || inSelection.size === 0} onClick={() => setMenu(menu === 'remove' ? null : 'remove')} className={btn}>
          <FolderMinus size={15} aria-hidden /> {' '}{t("Retirer d'une collection")}
        </button>
        <button type="button" aria-label={t('Terminer la sélection')} onClick={onDone} className="ghost flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-text">
          <X size={17} />
        </button>
      </div>
    </div>
  );
}
