import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  computeReminderTime,
  type StoreClaimInput,
  type StoreClaimedFreeGame,
  type StoreFreeState,
  type StoreReminder,
  type StoreReminderInput,
  type StoreReminderLead,
} from '@shared/store';
import { isAllowedExternalLink } from './navigation';
import { writeFileAtomic } from './storage';

const VALID_LEADS = new Set<StoreReminderLead>(['eve-19', '24h', '6h']);
const MAX_CLAIMED = 500;
const MAX_REMINDERS = 100;
const EXPIRED_GRACE_MS = 48 * 60 * 60_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isAllowedUrl = (v: unknown): v is string => typeof v === 'string' && v.length <= 2048 && isAllowedExternalLink(v);
const validIso = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

function cleanState(raw: unknown): StoreFreeState {
  const o = isObject(raw) ? raw : {};
  const lead: StoreReminderLead = typeof o.lead === 'string' && VALID_LEADS.has(o.lead as StoreReminderLead) ? (o.lead as StoreReminderLead) : 'eve-19';
  const reminders: StoreReminder[] = [];
  if (Array.isArray(o.reminders)) {
    for (const r of o.reminders) {
      if (!isObject(r)) continue;
      if (typeof r.id !== 'string' || !r.id || typeof r.title !== 'string' || !r.title || typeof r.shop !== 'string' || !isAllowedUrl(r.url)) continue;
      const notifyAt = validIso(r.notifyAt);
      if (!notifyAt) continue;
      const entry: StoreReminder = {
        id: r.id.slice(0, 120),
        title: r.title.slice(0, 200),
        shop: r.shop.slice(0, 80),
        url: r.url,
        endsAt: validIso(r.endsAt),
        notifyAt,
      };
      if (r.upcoming === true) entry.upcoming = true;
      const notifiedAt = validIso(r.notifiedAt);
      if (notifiedAt) entry.notifiedAt = notifiedAt;
      reminders.push(entry);
    }
  }
  const claimed: StoreClaimedFreeGame[] = [];
  if (Array.isArray(o.claimed)) {
    for (const c of o.claimed) {
      if (!isObject(c)) continue;
      if (typeof c.id !== 'string' || !c.id || typeof c.title !== 'string' || !c.title || typeof c.shop !== 'string') continue;
      const claimedAt = validIso(c.claimedAt);
      if (!claimedAt) continue;
      const entry: StoreClaimedFreeGame = {
        id: c.id.slice(0, 120),
        title: c.title.slice(0, 200),
        shop: c.shop.slice(0, 80),
        claimedAt,
      };
      if (typeof c.regular === 'number' && Number.isFinite(c.regular) && c.regular >= 0) entry.regular = Math.round(c.regular);
      if (typeof c.currency === 'string' && c.currency.length <= 8) entry.currency = c.currency;
      claimed.push(entry);
    }
  }
  return { lead, reminders: reminders.slice(0, MAX_REMINDERS), claimed: claimed.slice(0, MAX_CLAIMED) };
}

/**
 * Rappels avant la fin d'un jeu gratuit et suivi des jeux gratuits récupérés (`store-reminders.json`).
 * Fichier dans userData (jamais effacé par « Vider le cache »).
 */
export class StoreRemindersStore {
  private readonly file: string;
  private state: StoreFreeState | null = null;
  private loadPromise: Promise<StoreFreeState> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;

  constructor(dir: string, now: () => number = () => Date.now()) {
    this.file = path.join(dir, 'store-reminders.json');
    this.now = now;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async load(): Promise<StoreFreeState> {
    if (this.state) return this.state;
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        try {
          const raw = JSON.parse(await readFile(this.file, 'utf8')) as unknown;
          this.state = cleanState(raw);
        } catch {
          this.state = { lead: 'eve-19', reminders: [], claimed: [] };
        }
        return this.state;
      })();
    }
    return this.loadPromise;
  }

  private async save(): Promise<void> {
    if (!this.state) return;
    await writeFileAtomic(this.file, JSON.stringify(this.state, null, 2));
  }

  private pruneExpired(s: StoreFreeState): boolean {
    const cutoff = this.now() - EXPIRED_GRACE_MS;
    const before = s.reminders.length;
    s.reminders = s.reminders.filter((r) => !r.endsAt || Date.parse(r.endsAt) > cutoff);
    return s.reminders.length !== before;
  }

  private snapshot(s: StoreFreeState): StoreFreeState {
    return { lead: s.lead, reminders: [...s.reminders], claimed: [...s.claimed] };
  }

  async get(): Promise<StoreFreeState> {
    return this.enqueue(async () => {
      const s = await this.load();
      if (this.pruneExpired(s)) await this.save().catch(() => undefined);
      return this.snapshot(s);
    });
  }

  async setLead(lead: StoreReminderLead): Promise<StoreFreeState> {
    return this.enqueue(async () => {
      const s = await this.load();
      if (!VALID_LEADS.has(lead)) return this.snapshot(s);
      s.lead = lead;
      const nowMs = this.now();
      s.reminders = s.reminders.map((r) => {
        if (r.notifiedAt || r.upcoming) return r;
        const nextAt = computeReminderTime({ endsAt: r.endsAt }, lead, nowMs);
        return nextAt ? { ...r, notifyAt: nextAt } : r;
      });
      await this.save();
      return this.snapshot(s);
    });
  }

  /** Active le rappel s'il n'existe pas, ou le retire s'il est déjà programmé. */
  async toggleReminder(input: StoreReminderInput): Promise<StoreFreeState> {
    return this.enqueue(async () => {
      const s = await this.load();
      const id = input.id.trim();
      if (!id) return this.snapshot(s);
      const exists = s.reminders.some((r) => r.id === id);
      if (exists) {
        s.reminders = s.reminders.filter((r) => r.id !== id);
      } else {
        const title = input.title.trim();
        const shop = input.shop.trim();
        if (!title || !shop || !isAllowedUrl(input.url)) return this.snapshot(s);
        const endsAt = validIso(input.endsAt);
        const startsAt = validIso(input.startsAt);
        const notifyAt = computeReminderTime(
          { endsAt, startsAt, upcoming: input.upcoming },
          s.lead,
          this.now(),
        );
        if (!notifyAt) return this.snapshot(s);
        const entry: StoreReminder = {
          id: id.slice(0, 120),
          title: title.slice(0, 200),
          shop: shop.slice(0, 80),
          url: input.url,
          endsAt,
          notifyAt,
          ...(input.upcoming ? { upcoming: true } : {}),
        };
        s.reminders = [...s.reminders, entry].slice(-MAX_REMINDERS);
      }
      await this.save();
      return this.snapshot(s);
    });
  }

  async markClaimed(input: StoreClaimInput): Promise<StoreFreeState> {
    return this.enqueue(async () => {
      const s = await this.load();
      const id = input.id.trim();
      const title = input.title.trim();
      const shop = input.shop.trim();
      if (!id || !title || !shop) return this.snapshot(s);
      // Si un rappel existait pour ce jeu, il n'est plus nécessaire une fois récupéré.
      s.reminders = s.reminders.filter((r) => r.id !== id);
      if (!s.claimed.some((c) => c.id === id)) {
        const entry: StoreClaimedFreeGame = {
          id: id.slice(0, 120),
          title: title.slice(0, 200),
          shop: shop.slice(0, 80),
          claimedAt: new Date(this.now()).toISOString(),
          ...(typeof input.regular === 'number' && Number.isFinite(input.regular) && input.regular >= 0 ? { regular: Math.round(input.regular) } : {}),
          ...(input.currency ? { currency: input.currency.slice(0, 8) } : {}),
        };
        s.claimed = [entry, ...s.claimed].slice(0, MAX_CLAIMED);
      }
      await this.save();
      return this.snapshot(s);
    });
  }

  async unmarkClaimed(id: string): Promise<StoreFreeState> {
    return this.enqueue(async () => {
      const s = await this.load();
      const clean = id.trim();
      const next = s.claimed.filter((c) => c.id !== clean);
      if (next.length !== s.claimed.length) {
        s.claimed = next;
        await this.save();
      }
      return this.snapshot(s);
    });
  }

  /** Rappels arrivés à échéance (et dont l'offre court toujours) : marqués notifiés une seule fois, au plus `maxCount` par salve. */
  async dueReminders(nowMs = this.now(), maxCount = 10): Promise<StoreReminder[]> {
    return this.enqueue(async () => {
      const s = await this.load();
      const due: StoreReminder[] = [];
      let changed = this.pruneExpired(s);
      const iso = new Date(nowMs).toISOString();
      for (const r of s.reminders) {
        if (due.length >= maxCount) break;
        if (r.notifiedAt) continue;
        const notifyMs = Date.parse(r.notifyAt);
        const endMs = r.endsAt ? Date.parse(r.endsAt) : Infinity;
        if (notifyMs <= nowMs && endMs > nowMs) {
          r.notifiedAt = iso;
          due.push({ ...r });
          changed = true;
        }
      }
      if (changed) await this.save().catch(() => undefined);
      return due;
    });
  }
}
