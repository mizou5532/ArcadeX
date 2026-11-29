import type { JournalEntry, TodoItem } from './types';

/** N° 55 et 56 : limites et nettoyage du journal de partie et de la liste « À faire ». */
export const MAX_JOURNAL = 200;
export const MAX_JOURNAL_TEXT = 10_000;
export const MAX_TODOS = 200;
export const MAX_TODO_TEXT = 300;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const validId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,40}$/.test(v);

export function cleanJournal(raw: unknown): JournalEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: JournalEntry[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!isObj(r) || !validId(r.id) || seen.has(r.id)) continue;
    if (typeof r.text !== 'string' || typeof r.date !== 'string' || Number.isNaN(Date.parse(r.date))) continue;
    const text = r.text.slice(0, MAX_JOURNAL_TEXT);
    const title = typeof r.title === 'string' ? r.title.trim().slice(0, 120) : '';
    if (!text.trim() && !title) continue;
    seen.add(r.id);
    out.push({ id: r.id, date: new Date(r.date).toISOString(), ...(title ? { title } : {}), text });
    if (out.length >= MAX_JOURNAL) break;
  }
  return out;
}

export function cleanTodos(raw: unknown): TodoItem[] {
  if (!Array.isArray(raw)) return [];
  const out: TodoItem[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!isObj(r) || !validId(r.id) || seen.has(r.id) || typeof r.text !== 'string') continue;
    const text = r.text.trim().slice(0, MAX_TODO_TEXT);
    if (!text) continue;
    seen.add(r.id);
    out.push({ id: r.id, text, done: r.done === true });
    if (out.length >= MAX_TODOS) break;
  }
  return out;
}

/** Identifiant court pour une nouvelle entrée. */
export function newItemId(now: number = Date.now(), rnd: () => number = Math.random): string {
  return `${now.toString(36)}-${Math.floor(rnd() * 1e8).toString(36)}`;
}
