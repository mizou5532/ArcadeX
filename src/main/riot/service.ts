import { DEMO_RIOT_FRIENDS, DEMO_RIOT_STATUS, demoValorant } from '@shared/demo-platforms';
import { t } from '@shared/i18n';
import type { RiotFriend, RiotFriendsSnapshot, RiotStatus, ValorantMatch, ValorantSummary } from '@shared/types';
import { RateLimiter } from '../http';
import { parseLockfile, type Lockfile } from './lockfile';
import { createRiotLocal, type RiotLocal } from './local';
import { createValorantApi, mergeMatches, parseMmr, readShooterLogVersion, shardOf, summarizeMatch, type PdAuth, type ValorantApi } from './valorant';

/**
 * Riot (spec 2026-12-07-connexion-xbox-riot §6) : amis et présence lus au Riot Client toutes les 2 min,
 * Valorant (parties, rang) au démarrage et à la fin d'une session, jamais plus d'une fois toutes les 10 min.
 * Lecture seule ; Riot Client fermé : la liste reste, hors ligne.
 */

const LOCAL_EVERY = 2 * 60_000;
const VALORANT_GAP = 10 * 60_000;

export interface RiotServiceDeps {
  enabled(): boolean;
  isDemo(): boolean | Promise<boolean>;
  now?: () => Date;
  readLockfile(): Promise<string | null>;
  local?: (lock: Lockfile) => RiotLocal;
  valorantApi?: (shard: string, auth: PdAuth) => ValorantApi;
  readShooterLog(): Promise<string | null>;
  readCache(name: string): Promise<unknown>;
  writeCache(name: string, v: unknown): Promise<void>;
  onChange?: () => void;
  /** Écart entre deux détails de partie (1 s par défaut). */
  detailDelayMs?: number;
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function cachedSummary(v: unknown): ValorantSummary | null {
  if (!isRec(v) || typeof v.riotId !== 'string' || !Array.isArray(v.matches)) return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const matches = (v.matches as unknown[]).filter((m): m is ValorantMatch => isRec(m) && typeof m.id === 'string' && typeof m.startedAt === 'string' && typeof m.minutes === 'number');
  return { riotId: v.riotId, tier: n(v.tier), rr: n(v.rr), bestTier: n(v.bestTier), matches, updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : null };
}

export class RiotService {
  private state: RiotStatus['state'] = 'closed';
  private riotId: string | undefined;
  private puuid: string | null = null;
  private error: string | undefined;
  private valorantError: string | undefined;
  private list: RiotFriend[] = [];
  private listAt: number | null = null;
  private lastLocal: number | null = null;
  private summary: ValorantSummary | null = null;
  private summaryPuuid: string | null = null;
  private wantValorant = false;
  private valorantAt: number | null = null;
  private running: Promise<void> | null = null;
  private limiter: RateLimiter;

  /** Mode démo, relu par `ready()` (avant chaque lecture de l'IPC) et à chaque tour. */
  private demo = false;

  constructor(private readonly deps: RiotServiceDeps) {
    this.limiter = new RateLimiter(deps.detailDelayMs ?? 1000);
  }

  private now(): number {
    return (this.deps.now ?? (() => new Date()))().getTime();
  }

  private setState(next: RiotStatus['state']): void {
    if (next === this.state) return;
    this.state = next;
    this.deps.onChange?.();
  }

  async ready(): Promise<void> {
    this.demo = await this.deps.isDemo();
  }

  status(): RiotStatus {
    if (!this.deps.enabled()) return { state: 'off', updatedAt: null };
    if (this.demo) return DEMO_RIOT_STATUS;
    return {
      state: this.state,
      ...(this.riotId ? { riotId: this.riotId } : {}),
      updatedAt: this.listAt ? new Date(this.listAt).toISOString() : null,
      ...(this.error ? { error: this.error } : {}),
      ...(this.valorantError ? { valorantError: this.valorantError } : {}),
    };
  }

  friends(): RiotFriendsSnapshot {
    if (!this.deps.enabled()) return { state: 'off', friends: [], updatedAt: null };
    if (this.demo) return { state: 'ok', friends: DEMO_RIOT_FRIENDS, updatedAt: DEMO_RIOT_STATUS.updatedAt, demo: true };
    const closed = this.state !== 'ok';
    const friends = closed ? this.list.map((f) => ({ puuid: f.puuid, riotId: f.riotId, status: 'offline' as const })) : this.list;
    return { state: this.state, friends, updatedAt: this.listAt ? new Date(this.listAt).toISOString() : null };
  }

  valorant(): ValorantSummary | null {
    if (this.demo) return this.deps.enabled() ? demoValorant(new Date(this.now())) : null;
    return this.summary;
  }

  /** Temps en partie connu (somme des durées), null sans partie. */
  valorantMinutes(): number | null {
    if (!this.summary?.matches.length) return null;
    return this.summary.matches.reduce((s, m) => s + m.minutes, 0);
  }

  /** Au démarrage et à la fin d'une session Valorant : relire les serveurs dès que l'écart de 10 min le permet. */
  requestValorant(): void {
    this.wantValorant = true;
  }

  tick(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    if (!this.deps.enabled()) {
      this.state = 'closed';
      return;
    }
    await this.ready();
    if (this.demo) return;
    const now = this.now();
    const localDue = this.lastLocal === null || now - this.lastLocal >= LOCAL_EVERY;
    const valorantDue = this.wantValorant && (this.valorantAt === null || now - this.valorantAt >= VALORANT_GAP);
    if (!localDue && !valorantDue) return;
    this.lastLocal = now;

    const text = await this.deps.readLockfile().catch(() => null);
    const lock = text ? parseLockfile(text) : null;
    if (!lock) {
      this.setState('closed');
      return;
    }
    const local = (this.deps.local ?? ((l: Lockfile) => createRiotLocal(l)))(lock);
    try {
      const [session, friends] = await Promise.all([local.session(), local.friends()]);
      this.list = friends;
      this.listAt = now;
      this.error = undefined;
      if (session) {
        this.riotId = session.riotId;
        this.puuid = session.puuid;
      }
      this.setState('ok');
    } catch {
      // Lockfile resté après la fermeture, ou client en train de démarrer.
      this.setState('closed');
      return;
    }
    if (this.puuid && this.summaryPuuid !== this.puuid) {
      this.summary = cachedSummary(await this.deps.readCache(`valorant-${this.puuid}.json`).catch(() => null));
      this.summaryPuuid = this.puuid;
    }
    if (valorantDue && this.puuid) await this.runValorant(local, this.puuid, now);
  }

  private async runValorant(local: RiotLocal, puuid: string, now: number): Promise<void> {
    this.wantValorant = false;
    this.valorantAt = now;
    try {
      const token = await local.token();
      const region = await local.region().catch(() => null);
      const shard = shardOf(region);
      if (!shard) throw new Error('unknown region');
      const version = (await local.valorantVersion().catch(() => null)) ?? readShooterLogVersion((await this.deps.readShooterLog().catch(() => null)) ?? '');
      const api = (this.deps.valorantApi ?? ((s: string, a: PdAuth) => createValorantApi(s, a)))(shard, { accessToken: token.accessToken, entitlement: token.entitlement, version });
      const known = this.summary?.matches ?? [];
      const knownIds = new Set(known.map((m) => m.id));
      const history = await api.history(puuid);
      const added: ValorantMatch[] = [];
      for (const h of history) {
        if (knownIds.has(h.id)) continue;
        const details = await this.limiter.schedule(() => api.details(h.id));
        const m = summarizeMatch(details, puuid);
        if (m) added.push(m);
      }
      const mmr = parseMmr(await api.mmr(puuid).catch(() => null));
      const prev = this.summary;
      this.summary = {
        riotId: this.riotId ?? prev?.riotId ?? '',
        tier: mmr.tier ?? prev?.tier ?? null,
        rr: mmr.tier ? mmr.rr : (prev?.rr ?? null),
        bestTier: Math.max(mmr.bestTier ?? 0, prev?.bestTier ?? 0) || null,
        matches: mergeMatches(known, added),
        updatedAt: new Date(now).toISOString(),
      };
      this.summaryPuuid = puuid;
      this.valorantError = undefined;
      await this.deps.writeCache(`valorant-${puuid}.json`, this.summary).catch(() => undefined);
      this.deps.onChange?.();
    } catch (e) {
      console.warn('[valorant]', e instanceof Error ? e.message.slice(0, 80) : 'error');
      this.valorantError = t('Infos Valorant indisponibles pour le moment (ouvre Valorant une fois, puis réessaie).');
    }
  }

  /** Rapport de diagnostic : état seulement (ni Riot ID, ni identifiant, ni mot de passe). */
  diagnostics(): string[] {
    if (!this.deps.enabled()) return ['- **Riot** : lecture coupée'];
    const label = { off: 'lecture coupée', closed: 'Riot Client fermé', ok: 'Riot Client ouvert', error: 'erreur' }[this.state];
    return [
      `- **Riot** : ${label}, ${this.list.length} amis`,
      `- **Valorant** : ${this.summary ? `${this.summary.matches.length} parties connues${this.summary.updatedAt ? `, lues le ${this.summary.updatedAt}` : ''}` : 'aucune donnée'}${this.valorantError ? ' — erreur à la dernière lecture' : ''}`,
    ];
  }
}
