import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Trash2, X } from 'lucide-react';
import type { CollectionInfo, CollectionStyles } from '@shared/types';
import { ACCENTS } from '../appearance';
import { api } from '../bridge';
import { useToast } from '../hooks';

/** Couleurs proposées pour une collection : les couleurs d'accent (pastilles via [data-accent]). */
const COLORS = ACCENTS.filter((a) => a.id !== 'theme' && a.id !== 'auto');

/** Pastille de couleur d'une collection (grise si aucune). */
export function CollectionDot({ color, className = 'h-3 w-3' }: { color?: string; className?: string }) {
  return color ? (
    <span data-accent={color} className={`shrink-0 rounded-full bg-accent ${className}`} aria-hidden />
  ) : (
    <span className={`shrink-0 rounded-full bg-fg/20 ${className}`} aria-hidden />
  );
}

/** N° 14 : renommer, supprimer, colorer et ordonner les collections. */
export function CollectionsManager({ collections, onClose }: { collections: CollectionInfo[]; onClose: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [palette, setPalette] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !editing && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, editing]);

  const run = (p: Promise<void>) => void p.catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
  const order = collections.map((c) => c.name);
  const styles: CollectionStyles = Object.fromEntries(collections.filter((c) => c.color).map((c) => [c.name, { color: c.color }]));

  const move = (name: string, dir: -1 | 1) => {
    const i = order.indexOf(name);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    run(api.setCollectionLayout(next, styles));
  };
  const setColor = (name: string, color: string | null) => {
    const { [name]: _old, ...rest } = styles;
    run(api.setCollectionLayout(order, color ? { ...rest, [name]: { color } } : rest));
    setPalette(null);
  };

  const iconBtn = 'ghost flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-subtle hover:text-text disabled:opacity-30';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Gérer les collections" className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-[22px] border border-fg/10 bg-popover/96 shadow-[0_30px_80px_rgba(0,0,0,.6)]">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="m-0 font-display text-xl font-extrabold">Gérer les collections</h2>
          <button type="button" aria-label="Fermer" onClick={onClose} className="ghost flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border text-text">
            <X size={18} />
          </button>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1 overflow-y-auto p-3">
          {collections.length === 0 && <li className="px-3 py-6 text-center text-sm text-subtle">Aucune collection. Crée-en une depuis le menu « … » d'une jaquette ou en sélectionnant des jeux.</li>}
          {collections.map((c, i) => (
            <li key={c.name} className="flex flex-col gap-2 rounded-[12px] px-2 py-1.5 hover:bg-fg/[.04]">
              <div className="flex items-center gap-2">
                <button type="button" aria-label={`Couleur de ${c.name}`} onClick={() => setPalette(palette === c.name ? null : c.name)} className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-fg/[.08]">
                  <CollectionDot color={c.color} className="h-4 w-4" />
                </button>
                {editing === c.name ? (
                  <form
                    className="flex-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(api.renameCollection(c.name, draft));
                      setEditing(null);
                    }}
                  >
                    <input
                      autoFocus
                      aria-label={`Nouveau nom de ${c.name}`}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                      className="w-full rounded-lg border border-fg/15 bg-bg px-2.5 py-1.5 text-sm text-text outline-none focus:border-accent"
                    />
                  </form>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{c.name}</span>
                )}
                <span className="shrink-0 text-xs text-subtle">{c.count} {c.count > 1 ? 'jeux' : 'jeu'}</span>
                <button type="button" aria-label={`Monter ${c.name}`} disabled={i === 0} onClick={() => move(c.name, -1)} className={iconBtn}>
                  <ArrowUp size={14} />
                </button>
                <button type="button" aria-label={`Descendre ${c.name}`} disabled={i === collections.length - 1} onClick={() => move(c.name, 1)} className={iconBtn}>
                  <ArrowDown size={14} />
                </button>
                <button type="button" aria-label={`Renommer ${c.name}`} onClick={() => { setEditing(c.name); setDraft(c.name); }} className={iconBtn}>
                  <Pencil size={14} />
                </button>
                <button type="button" aria-label={`Supprimer ${c.name}`} onClick={() => setConfirm(c.name)} className={iconBtn}>
                  <Trash2 size={14} />
                </button>
              </div>
              {palette === c.name && (
                <div role="radiogroup" aria-label={`Couleur de ${c.name}`} className="flex flex-wrap gap-1.5 pl-10">
                  <button type="button" role="radio" aria-checked={!c.color} aria-label="Aucune" onClick={() => setColor(c.name, null)} className="cursor-pointer rounded-full p-0.5 ring-fg/40 hover:ring-2">
                    <CollectionDot className="h-5 w-5" />
                  </button>
                  {COLORS.map((col) => (
                    <button key={col.id} type="button" role="radio" aria-checked={c.color === col.id} aria-label={col.label} onClick={() => setColor(c.name, col.id)} className="cursor-pointer rounded-full p-0.5 ring-fg/40 hover:ring-2">
                      <CollectionDot color={col.id} className="h-5 w-5" />
                    </button>
                  ))}
                </div>
              )}
              {confirm === c.name && (
                <div className="flex items-center gap-2 pl-10 text-xs text-soft">
                  <span className="flex-1">Retirer « {c.name} » de tous ses jeux ?</span>
                  <button type="button" aria-label="Confirmer la suppression" onClick={() => { run(api.deleteCollection(c.name)); setConfirm(null); }} className="h-8 cursor-pointer rounded-full bg-red-500/90 px-3 font-bold text-on-danger">
                    Supprimer
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className="ghost h-8 cursor-pointer rounded-full border border-fg/12 px-3 font-semibold text-text">
                    Annuler
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
