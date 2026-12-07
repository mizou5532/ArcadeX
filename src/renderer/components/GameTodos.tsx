import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, X } from 'lucide-react';
import type { Game, TodoItem } from '@shared/types';
import { MAX_TODOS, newItemId } from '@shared/journal';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { t } from '@shared/i18n';

/** N° 56 : liste « À faire » d'un jeu (quêtes, objectifs) : cocher, réordonner, masquer les faites. */
export function GameTodos({ game }: { game: Game }) {
  const toast = useToast();
  // Copie locale : plusieurs changements rapides s'enchaînent sans attendre l'instantané suivant.
  const [todos, setTodos] = useState<TodoItem[]>(game.todos ?? []);
  const latest = useRef(todos);
  useEffect(() => {
    latest.current = game.todos ?? [];
    setTodos(latest.current);
  }, [game.id, game.todos]);
  const [draft, setDraft] = useState('');
  const [hideDone, setHideDone] = useState(false);
  const done = todos.filter((x) => x.done).length;
  const save = (list: TodoItem[]) => {
    latest.current = list;
    setTodos(list);
    void api.setGameTodos(game.id, list).catch(() => toast(t("L'action a échoué. Réessaie.")));
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= todos.length) return;
    const next = todos.slice();
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const shown = todos.map((todo, i) => ({ todo, i })).filter(({ todo }) => !(hideDone && todo.done));

  return (
    <aside aria-label={t('À faire')} className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
      <div className="flex items-baseline justify-between gap-3 pr-2">
        <h2 className="m-0 font-display text-2xl font-extrabold">{t('À faire')}</h2>
        {todos.length > 0 && <span className="text-sm font-semibold tabular-nums text-subtle">{done}/{todos.length}</span>}
      </div>
      {todos.length > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-fg/10" aria-hidden>
          <div className="h-full rounded-full bg-recent transition-all" style={{ width: `${Math.round((done / todos.length) * 100)}%` }} />
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {shown.map(({ todo, i }) => (
          <li key={todo.id} className="group flex items-center gap-2.5 rounded-[10px] px-1.5 py-1 hover:bg-fg/[.04]">
            <button
              type="button"
              role="checkbox"
              aria-checked={todo.done}
              aria-label={todo.text}
              onClick={() => save(todos.map((x) => (x.id === todo.id ? { ...x, done: !x.done } : x)))}
              className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border ${todo.done ? 'border-recent bg-recent text-on-score-high' : 'border-fg/25'}`}
            >
              {todo.done && <Check size={13} strokeWidth={3} />}
            </button>
            <span className={`min-w-0 flex-1 text-sm ${todo.done ? 'text-muted line-through' : 'text-text'}`}>{todo.text}</span>
            <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <button type="button" aria-label={t('Monter : {text}', { text: todo.text })} onClick={() => move(i, -1)} className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text"><ArrowUp size={12} /></button>
              <button type="button" aria-label={t('Descendre : {text}', { text: todo.text })} onClick={() => move(i, 1)} className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text"><ArrowDown size={12} /></button>
              <button type="button" aria-label={t('Supprimer : {text}', { text: todo.text })} onClick={() => save(todos.filter((x) => x.id !== todo.id))} className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text"><X size={13} /></button>
            </span>
          </li>
        ))}
      </ul>
      {todos.length < MAX_TODOS && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const text = draft.trim();
            if (!text) return;
            save([...latest.current, { id: newItemId(), text, done: false }]);
            setDraft('');
          }}
          className="flex items-center gap-2"
        >
          <input
            aria-label={t('Nouvel objectif')}
            placeholder={t('Ajouter un objectif…')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-[10px] border border-fg/12 bg-bg px-3 text-sm text-text outline-none placeholder:text-muted focus:border-accent"
          />
          <button type="submit" aria-label={t('Ajouter l’objectif')} disabled={!draft.trim()} className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent text-on-accent disabled:opacity-50">
            <Plus size={16} />
          </button>
        </form>
      )}
      {done > 0 && (
        <button type="button" onClick={() => setHideDone((h) => !h)} className="cursor-pointer self-start text-xs font-semibold text-subtle hover:text-text">
          {hideDone ? t('Afficher les objectifs faits ({done})', { done }) : t('Masquer les objectifs faits')}
        </button>
      )}
    </aside>
  );
}
