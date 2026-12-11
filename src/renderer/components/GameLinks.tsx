import { useState } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import type { Game } from '@shared/types';
import { MAX_LINKS, cleanLinks, usefulLinks } from '@shared/links';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { t } from '@shared/i18n';

/** N° 52 : liens utiles (guides, wikis, prix…) et liens perso du jeu. */
export function GameLinks({ game }: { game: Game }) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const mine = game.links ?? [];

  const save = (links: { title: string; url: string }[]) =>
    void api.setGameLinks(game.id, links).catch(() => toast(t("L'action a échoué. Réessaie.")));

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = url.trim();
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const [link] = cleanLinks([{ title, url: withScheme }]);
    if (!link) {
      toast(t('Adresse invalide : utilise un lien https.'));
      return;
    }
    save([...mine, link]);
    setTitle('');
    setUrl('');
    setAdding(false);
  };

  const chip =
    'inline-flex items-center gap-1.5 rounded-full border border-fg/10 px-3 py-1.5 text-[13px] font-semibold text-text transition-colors hover:border-fg/25 hover:bg-fg/[.05]';

  return (
    <aside aria-label={t('Liens')} className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Liens')}</h2>
      <div className="flex flex-wrap gap-2">
        {usefulLinks(game).map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className={chip}>
            {l.title}
            <ExternalLink size={12} className="text-subtle" aria-hidden />
          </a>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Mes liens')}</span>
        {mine.length === 0 && !adding && <p className="m-0 text-sm text-subtle">{t('Ajoute tes guides, cartes ou vidéos préférés.')}</p>}
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {mine.map((l) => (
            <li key={l.url} className="flex items-center gap-2">
              <a href={l.url} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm text-text hover:bg-fg/[.05]">
                <ExternalLink size={13} className="shrink-0 text-subtle" aria-hidden />
                <span className="truncate font-semibold">{l.title}</span>
                <span className="truncate text-xs text-subtle">{new URL(l.url).hostname.replace(/^www\./, '')}</span>
              </a>
              <button
                type="button"
                aria-label={t('Supprimer le lien {title}', { title: l.title })}
                onClick={() => save(mine.filter((x) => x.url !== l.url))}
                className="ghost flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text"
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
        {adding ? (
          <form onSubmit={add} className="flex flex-col gap-2">
            <input
              aria-label={t('Titre du lien')}
              placeholder={t('Titre (facultatif)')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-9 rounded-[10px] border border-fg/12 bg-bg px-3 text-sm text-text outline-none placeholder:text-muted focus:border-accent"
            />
            <input
              aria-label={t('Adresse du lien')}
              placeholder="https://…"
              value={url}
              autoFocus
              onChange={(e) => setUrl(e.target.value)}
              className="h-9 rounded-[10px] border border-fg/12 bg-bg px-3 text-sm text-text outline-none placeholder:text-muted focus:border-accent"
            />
            <div className="flex gap-2">
              <button type="submit" disabled={!url.trim()} className="h-9 cursor-pointer rounded-full bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-50">
                {t('Ajouter')}
              </button>
              <button type="button" onClick={() => setAdding(false)} className="ghost h-9 cursor-pointer rounded-full px-3 text-sm font-semibold text-subtle">
                {t('Annuler')}
              </button>
            </div>
          </form>
        ) : (
          mine.length < MAX_LINKS && (
            <button type="button" onClick={() => setAdding(true)} className="inline-flex cursor-pointer items-center gap-1.5 self-start text-sm font-semibold text-accent-ink hover:underline">
              <Plus size={14} aria-hidden />
              {t('Ajouter un lien')}
            </button>
          )
        )}
      </div>
    </aside>
  );
}
