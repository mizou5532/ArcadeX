import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { Game, JournalEntry } from '@shared/types';
import { MAX_JOURNAL, newItemId } from '@shared/journal';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { RichText } from './RichText';
import { dateFormat, t } from '@shared/i18n';

const dateFmt = () => dateFormat({ day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const FIELD = 'w-full rounded-[12px] border border-fg/12 bg-bg px-3.5 py-2.5 text-sm text-text outline-none placeholder:text-muted focus:border-accent';

/** N° 55 : journal de partie : plusieurs notes datées, mise en forme simple, la plus récente en haut. */
export function GameJournal({ game }: { game: Game }) {
  const toast = useToast();
  const entries = [...(game.journal ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');

  const save = (list: JournalEntry[]) => void api.setGameJournal(game.id, list).catch(() => toast(t("L'action a échoué. Réessaie.")));
  const start = (e: JournalEntry | null) => {
    setEditing(e ?? { id: '', date: '', text: '' });
    setTitle(e?.title ?? '');
    setText(e?.text ?? '');
  };
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!text.trim() && !title.trim()) return;
    const entry: JournalEntry = {
      id: editing?.id || newItemId(),
      date: editing?.date || new Date().toISOString(),
      ...(title.trim() ? { title: title.trim() } : {}),
      text,
    };
    const rest = entries.filter((x) => x.id !== entry.id);
    save([entry, ...rest]);
    setEditing(null);
  };

  return (
    <div className="flex flex-col gap-4">
      {editing ? (
        <form onSubmit={submit} className="flex flex-col gap-2.5 rounded-[18px] border border-fg/[.08] bg-surface p-4">
          <input aria-label={t('Titre de l’entrée')} placeholder={t('Titre (facultatif)')} value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} />
          <textarea
            aria-label={t('Texte de l’entrée')}
            placeholder={t('Où tu en es, ce que tu as découvert, ce qu’il reste à faire… (**gras**, *italique*, « - » pour une liste)')}
            value={text}
            autoFocus
            rows={5}
            onChange={(e) => setText(e.target.value)}
            className={`${FIELD} resize-y`}
          />
          <div className="flex gap-2">
            <button type="submit" disabled={!text.trim() && !title.trim()} className="h-9 cursor-pointer rounded-full bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-50">
              {t('Enregistrer')}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="ghost h-9 cursor-pointer rounded-full px-3 text-sm font-semibold text-subtle">
              {t('Annuler')}
            </button>
          </div>
        </form>
      ) : (
        entries.length < MAX_JOURNAL && (
          <button type="button" onClick={() => start(null)} className="inline-flex h-10 cursor-pointer items-center gap-2 self-start rounded-full border border-fg/15 px-4 text-sm font-semibold text-text hover:bg-fg/[.05]">
            <Plus size={15} aria-hidden />
            {t('Nouvelle entrée')}
          </button>
        )
      )}
      {entries.length === 0 && !editing && <p className="m-0 text-sm text-subtle">{t('Ton journal est vide. Note tes découvertes, tes builds, tes boss à retenter…')}</p>}
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-col gap-2 rounded-[18px] border border-fg/[.06] bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col">
                {e.title && <h3 className="m-0 truncate font-display text-base font-extrabold text-text">{e.title}</h3>}
                <time dateTime={e.date} className="text-xs text-subtle">{dateFmt().format(new Date(e.date))}</time>
              </div>
              <div className="flex shrink-0 gap-1">
                <button type="button" aria-label={t('Modifier l’entrée du {date}', { date: dateFmt().format(new Date(e.date)) })} onClick={() => start(e)} className="ghost flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text">
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  aria-label={t('Supprimer l’entrée du {date}', { date: dateFmt().format(new Date(e.date)) })}
                  onClick={() => {
                    if (window.confirm(t('Supprimer cette entrée du journal ?'))) save(entries.filter((x) => x.id !== e.id));
                  }}
                  className="ghost flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            <RichText text={e.text} />
          </li>
        ))}
      </ol>
    </div>
  );
}
