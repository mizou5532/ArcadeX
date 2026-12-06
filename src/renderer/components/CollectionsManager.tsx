import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  describeSmartRules,
  hasAnySmartRule,
  SMART_COLLECTION_PRESETS,
} from '@shared/smart-collections';
import { PLATFORMS, platformName } from '@shared/platforms';
import type {
  CollectionInfo,
  CollectionStyles,
  GameStatus,
  Platform,
  SmartCollection,
  SmartCollectionRules,
} from '@shared/types';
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

/** N° 14 et n° 88 : renommer, supprimer, colorer, ordonner les collections et créer des collections intelligentes. */
export function CollectionsManager({
  collections,
  smartCollections = [],
  genres = [],
  onClose,
}: {
  collections: CollectionInfo[];
  smartCollections?: SmartCollection[];
  genres?: string[];
  onClose: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [palette, setPalette] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [smartFormOpen, setSmartFormOpen] = useState(false);
  const [smartId, setSmartId] = useState<string | null>(null);
  const [smartName, setSmartName] = useState('');
  const [rules, setRules] = useState<SmartCollectionRules>({});

  const smartById = new Map(smartCollections.map((sc) => [sc.id, sc]));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !editing && !smartFormOpen && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, editing, smartFormOpen]);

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

  const openNewSmart = () => {
    setSmartId(null);
    setSmartName('');
    setRules({});
    setSmartFormOpen(true);
  };

  const openEditSmart = (sc: SmartCollection) => {
    setSmartId(sc.id);
    setSmartName(sc.name);
    setRules({ ...sc.rules });
    setSmartFormOpen(true);
  };

  const saveSmart = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = smartName.trim();
    if (!trimmed) {
      toast('Indique un nom pour la collection intelligente.');
      return;
    }
    if (!hasAnySmartRule(rules)) {
      toast('Choisis au moins une règle.');
      return;
    }
    const id = smartId ?? `smart:${Date.now()}`;
    run(api.saveSmartCollection({ id, name: trimmed, rules }));
    setSmartFormOpen(false);
    setSmartId(null);
    setSmartName('');
    setRules({});
  };

  const iconBtn = 'ghost flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-subtle hover:text-text disabled:opacity-30';
  const toggleBtn = (on: boolean) =>
    `cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
      on ? 'border-accent bg-accent text-on-accent' : 'border-fg/15 bg-bg text-subtle hover:text-text'
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Gérer les collections" className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-[22px] border border-fg/10 bg-popover/96 shadow-[0_30px_80px_rgba(0,0,0,.6)]">
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <h2 className="m-0 font-display text-xl font-extrabold">Gérer les collections</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openNewSmart}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-bold text-on-accent"
            >
              <Plus size={14} aria-hidden />
              Collection intelligente
            </button>
            <button type="button" aria-label="Fermer" onClick={onClose} className="ghost flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border text-text">
              <X size={18} />
            </button>
          </div>
        </div>

        {smartFormOpen && (
          <form onSubmit={saveSmart} className="flex flex-col gap-3 border-b border-border bg-surface/60 px-6 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-text">
                <Sparkles size={14} className="text-accent" aria-hidden />
                {smartId ? 'Modifier la collection intelligente' : 'Nouvelle collection intelligente'}
              </span>
              <button type="button" onClick={() => setSmartFormOpen(false)} className="cursor-pointer text-xs text-subtle hover:text-text">
                Annuler
              </button>
            </div>

            {!smartId && (
              <div className="flex flex-wrap gap-1.5">
                {SMART_COLLECTION_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setSmartName(p.name);
                      setRules({ ...p.rules });
                    }}
                    className="cursor-pointer rounded-full border border-fg/15 bg-bg px-2.5 py-1 text-[11px] font-semibold text-soft hover:border-accent/50 hover:text-text"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
              Nom
              <input
                value={smartName}
                onChange={(e) => setSmartName(e.target.value)}
                placeholder="Ex. Courts à découvrir"
                className="h-9 rounded-xl border border-fg/15 bg-bg px-3 text-sm font-normal text-text outline-none focus:border-accent"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
                Plateforme
                <select
                  aria-label="Plateforme"
                  value={rules.platform ?? ''}
                  onChange={(e) => setRules((r) => ({ ...r, platform: (e.target.value || undefined) as Platform | undefined }))}
                  className="h-9 rounded-xl border border-fg/15 bg-bg px-2.5 text-xs text-text outline-none focus:border-accent"
                >
                  <option value="">Toutes</option>
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {platformName(p)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
                Genre
                <select
                  aria-label="Genre"
                  value={rules.genre ?? ''}
                  onChange={(e) => setRules((r) => ({ ...r, genre: e.target.value || undefined }))}
                  className="h-9 rounded-xl border border-fg/15 bg-bg px-2.5 text-xs text-text outline-none focus:border-accent"
                >
                  <option value="">Tous</option>
                  {genres.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
                Statut
                <select
                  aria-label="Statut"
                  value={rules.status ?? ''}
                  onChange={(e) => setRules((r) => ({ ...r, status: (e.target.value || undefined) as GameStatus | undefined }))}
                  className="h-9 rounded-xl border border-fg/15 bg-bg px-2.5 text-xs text-text outline-none focus:border-accent"
                >
                  <option value="">Tous</option>
                  <option value="backlog">À jouer</option>
                  <option value="playing">En cours</option>
                  <option value="completed">Terminé</option>
                  <option value="100%">100 %</option>
                  <option value="abandoned">Abandonné</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
                Durée max (h)
                <input
                  type="number"
                  min={1}
                  max={500}
                  aria-label="Durée max (heures)"
                  value={rules.maxHoursToBeat ?? ''}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setRules((r) => ({ ...r, maxHoursToBeat: e.target.value && Number.isFinite(n) && n > 0 ? n : undefined }));
                  }}
                  placeholder="Ex. 10"
                  className="h-9 rounded-xl border border-fg/15 bg-bg px-2.5 text-xs text-text outline-none focus:border-accent"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
                Note minimale
                <select
                  aria-label="Note minimale"
                  value={rules.minRating ?? ''}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setRules((r) => ({ ...r, minRating: n >= 1 ? n : undefined }));
                  }}
                  className="h-9 rounded-xl border border-fg/15 bg-bg px-2.5 text-xs text-text outline-none focus:border-accent"
                >
                  <option value="">Peu importe</option>
                  <option value="3">3★ et +</option>
                  <option value="4">4★ et +</option>
                  <option value="5">5★ uniquement</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={!!rules.neverPlayed} onClick={() => setRules((r) => ({ ...r, neverPlayed: !r.neverPlayed || undefined }))} className={toggleBtn(!!rules.neverPlayed)}>
                Jamais lancé
              </button>
              <button type="button" aria-pressed={!!rules.installed} onClick={() => setRules((r) => ({ ...r, installed: !r.installed || undefined }))} className={toggleBtn(!!rules.installed)}>
                Installé
              </button>
              <button type="button" aria-pressed={!!rules.localCoop} onClick={() => setRules((r) => ({ ...r, localCoop: !r.localCoop || undefined }))} className={toggleBtn(!!rules.localCoop)}>
                Soirée entre amis
              </button>
              <button type="button" aria-pressed={!!rules.completedAchievements} onClick={() => setRules((r) => ({ ...r, completedAchievements: !r.completedAchievements || undefined }))} className={toggleBtn(!!rules.completedAchievements)}>
                Succès 100 %
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="truncate text-xs text-subtle">{describeSmartRules(rules)}</span>
              <button type="submit" className="h-9 shrink-0 cursor-pointer rounded-full bg-accent px-4 text-xs font-bold text-on-accent">
                Enregistrer
              </button>
            </div>
          </form>
        )}

        <ul className="m-0 flex list-none flex-col gap-1 overflow-y-auto p-3">
          {collections.length === 0 && <li className="px-3 py-6 text-center text-sm text-subtle">Aucune collection. Crée-en une depuis le menu « … » d'une jaquette, en sélectionnant des jeux, ou avec « Collection intelligente ».</li>}
          {collections.map((c, i) => {
            const smartDef = c.smartId ? smartById.get(c.smartId) : undefined;
            return (
              <li key={c.smartId ?? c.name} className="flex flex-col gap-2 rounded-[12px] px-2 py-1.5 hover:bg-fg/[.04]">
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
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-1.5 truncate text-sm font-semibold text-text">
                        <span className="truncate">{c.name}</span>
                        {c.smart && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold text-accent">
                            <Sparkles size={10} aria-hidden />
                            Auto
                          </span>
                        )}
                      </span>
                      {smartDef && (
                        <span className="truncate text-[11px] text-subtle">{describeSmartRules(smartDef.rules)}</span>
                      )}
                    </div>
                  )}
                  <span className="shrink-0 text-xs text-subtle">{c.count} {c.count > 1 ? 'jeux' : 'jeu'}</span>
                  <button type="button" aria-label={`Monter ${c.name}`} disabled={i === 0} onClick={() => move(c.name, -1)} className={iconBtn}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" aria-label={`Descendre ${c.name}`} disabled={i === collections.length - 1} onClick={() => move(c.name, 1)} className={iconBtn}>
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label={smartDef ? `Modifier ${c.name}` : `Renommer ${c.name}`}
                    onClick={() => {
                      if (smartDef) openEditSmart(smartDef);
                      else {
                        setEditing(c.name);
                        setDraft(c.name);
                      }
                    }}
                    className={iconBtn}
                  >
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
                    <span className="flex-1">
                      {smartDef ? `Supprimer la collection intelligente « ${c.name} » ?` : `Retirer « ${c.name} » de tous ses jeux ?`}
                    </span>
                    <button
                      type="button"
                      aria-label="Confirmer la suppression"
                      onClick={() => {
                        run(smartDef ? api.deleteSmartCollection(smartDef.id) : api.deleteCollection(c.name));
                        setConfirm(null);
                      }}
                      className="h-8 cursor-pointer rounded-full bg-red-500/90 px-3 font-bold text-on-danger"
                    >
                      Supprimer
                    </button>
                    <button type="button" onClick={() => setConfirm(null)} className="ghost h-8 cursor-pointer rounded-full border border-fg/12 px-3 font-semibold text-text">
                      Annuler
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
