import { parseNicknames } from '@shared/steam-nicknames';

/**
 * Relecture automatique des surnoms : au plus une fois par heure (avant : toutes les 10 min). La lecture
 * passe par le contrôle direct déjà connecté et n'envoie aucune commande à Steam.
 */
export const NICKNAMES_REFRESH_MS = 60 * 60_000;

/** Dernier relevé des surnoms Steam, gardé dans `cache/steam-nicknames.json`. */
export interface NicknameCache { v: 1; at: string; list: [string, string][] }

/**
 * Surnoms Steam (spec 2026-12-06 §8.1) : lus par le Contrôle direct quand il est actif, sinon le
 * dernier relevé gardé sur disque. Une lecture impossible ne fait rien oublier.
 */
export class SteamNicknameStore {
  private current = new Map<string, string>();
  private known = false;

  constructor(
    private readonly deps: {
      read(): Promise<Map<string, string> | null>;
      readCache(): Promise<unknown>;
      writeCache(v: NicknameCache): Promise<void>;
      now?: () => number;
    },
  ) {}

  map(): ReadonlyMap<string, string> {
    return this.current;
  }

  /** Nombre de surnoms trouvés ; null tant qu'aucun relevé n'a été lu. */
  found(): number | null {
    return this.known ? this.current.size : null;
  }

  async load(): Promise<void> {
    const raw = await this.deps.readCache().catch(() => null);
    if (typeof raw !== 'object' || raw === null || (raw as { v?: unknown }).v !== 1) return;
    const m = parseNicknames((raw as { list?: unknown }).list);
    if (!m) return;
    this.current = m;
    this.known = true;
  }

  /** Relit les surnoms dans Steam ; vrai s'ils ont changé (enregistrés sur disque). */
  async refresh(): Promise<boolean> {
    const m = await this.deps.read().catch(() => null);
    if (!m) return false;
    const same = this.known && m.size === this.current.size && [...m].every(([k, v]) => this.current.get(k) === v);
    this.known = true;
    if (same) return false;
    this.current = m;
    const at = new Date(this.deps.now?.() ?? Date.now()).toISOString();
    await this.deps.writeCache({ v: 1, at, list: [...m] }).catch(() => undefined);
    return true;
  }
}
