import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ExternalLink, Eye, EyeOff, FolderOpen, FolderPlus, ImageIcon, Plus, Star, BookOpen, Trash2 } from 'lucide-react';
import { storeUrl } from '@shared/platforms';
import type { Game } from '@shared/types';
import { api } from '../bridge';
import { openArtEditor } from '../art-editor';
import { gamePath, useToast } from '../hooks';
import { actionErrorMessage } from '../toast';
import { t } from '@shared/i18n';

export interface GameMenuProps {
  game: Game;
  allCollections: string[];
  position: { x: number; y: number };
  onClose: () => void;
  hideOpenDetail?: boolean;
}

export function GameMenu({ game, allCollections, position, onClose, hideOpenDetail }: GameMenuProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [onClose]);

  useEffect(() => {
    if (creating) inputRef.current?.focus();
  }, [creating]);

  const left = Math.max(12, Math.min(position.x, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 260));
  const top = Math.max(12, Math.min(position.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 340));

  const run = (p: Promise<void>) =>
    p.catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
  // Codes d'erreur des connecteurs (« no-store », « demo »…) traduits en phrases.
  const runAction = (p: Promise<void>) => p.catch((e: unknown) => toast(actionErrorMessage(e)));

  const toggleFavorite = () => {
    void run(api.setFavorite(game.id, !game.favorite));
    onClose();
  };

  const toggleHidden = () => {
    void run(api.setHidden(game.id, !game.hidden));
    onClose();
  };

  const toggleCollection = (name: string) => {
    const has = game.collections.includes(name);
    const next = has ? game.collections.filter((c) => c !== name) : [...game.collections, name];
    void run(api.setCollections(game.id, next));
  };

  const addCollection = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const next = game.collections.includes(trimmed) ? game.collections : [...game.collections, trimmed];
    void run(api.setCollections(game.id, next));
    setNewName('');
    setCreating(false);
    onClose();
  };

  const btnCls =
    'flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-sm text-text transition-colors hover:bg-fg/[.08]';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t('Options pour {title}', { title: game.title })}
      style={{ left, top }}
      className="fixed z-50 w-[248px] rounded-[16px] border border-fg/10 bg-popover/97 p-1.5 shadow-[0_24px_64px_rgba(0,0,0,.65)] backdrop-blur-xl"
    >
      {!hideOpenDetail && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            navigate(gamePath(game.id));
            onClose();
          }}
          className={btnCls}
        >
          <BookOpen size={15} className="text-subtle" aria-hidden />
          {t('Ouvrir la fiche')}
        </button>
      )}

      <button type="button" role="menuitem" onClick={toggleFavorite} className={btnCls}>
        <Star
          size={15}
          className={game.favorite ? 'fill-accent text-accent-ink' : 'text-subtle'}
          aria-hidden
        />
        {game.favorite ? t('Retirer des favoris') : t('Favori')}
      </button>

      <button type="button" role="menuitem" onClick={toggleHidden} className={btnCls}>
        {game.hidden ? (
          <Eye size={15} className="text-subtle" aria-hidden />
        ) : (
          <EyeOff size={15} className="text-subtle" aria-hidden />
        )}
        {game.hidden ? t('Afficher à nouveau') : t('Masquer ce jeu')}
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          openArtEditor(game.id);
        }}
        className={btnCls}
      >
        <ImageIcon size={15} className="text-subtle" aria-hidden />
        {t('Personnaliser les images…')}
      </button>

      <div className="my-1.5 h-px bg-fg/[.08]" />

      <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-muted">
        {t('Collections')}
      </div>

      {allCollections.map((name) => {
        const checked = game.collections.includes(name);
        return (
          <button
            key={name}
            type="button"
            role="menuitemcheckbox"
            aria-checked={checked}
            onClick={() => toggleCollection(name)}
            className={btnCls}
          >
            <span className="flex h-4 w-4 items-center justify-center rounded border border-fg/20">
              {checked && <Check size={12} className="text-accent-ink" aria-hidden />}
            </span>
            <span className="flex-1 truncate">{name}</span>
          </button>
        );
      })}

      {creating ? (
        <form onSubmit={addCollection} className="flex items-center gap-1.5 px-2 py-1.5">
          <input
            ref={inputRef}
            type="text"
            aria-label={t('Nom de la collection')}
            placeholder={t('Nom…')}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-fg/15 bg-bg px-2.5 py-1.5 text-sm text-text outline-none focus:border-accent"
          />
          <button
            type="submit"
            aria-label={t('Créer la collection')}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-accent text-on-accent"
          >
            <Plus size={16} aria-hidden />
          </button>
        </form>
      ) : (
        <button type="button" role="menuitem" onClick={() => setCreating(true)} className={btnCls}>
          <FolderPlus size={15} className="text-subtle" aria-hidden />
          {t('Nouvelle collection…')}
        </button>
      )}

      <div className="my-1.5 h-px bg-fg/[.08]" />

      {game.installed && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            void run(api.openFolder(game.id));
            onClose();
          }}
          className={btnCls}
        >
          <FolderOpen size={15} className="text-subtle" aria-hidden />
          {t('Ouvrir le dossier')}
        </button>
      )}

      {storeUrl(game) && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            void runAction(api.openStorePage(game.id));
            onClose();
          }}
          className={btnCls}
        >
          <ExternalLink size={15} className="text-subtle" aria-hidden />
          {t('Voir sur la boutique')}
        </button>
      )}

      {/* Jeu ajouté à la main : le retirer de la liste (en deux temps, rien n'est supprimé du disque). */}
      {game.platform === 'manual' && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            if (!confirmRemove) {
              setConfirmRemove(true);
              return;
            }
            void runAction(api.removeManualGame(game.id));
            onClose();
          }}
          className={btnCls}
        >
          <Trash2 size={15} className={confirmRemove ? 'text-red-400' : 'text-subtle'} aria-hidden />
          {confirmRemove ? t('Confirmer le retrait') : t('Retirer de la bibliothèque')}
        </button>
      )}
    </div>
  );
}
