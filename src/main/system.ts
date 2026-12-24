import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hasUpdate } from '@shared/library';
import { isStorePlatform, PLATFORMS } from '@shared/platforms';
import type { Game, StorePlatform, SystemPrefs } from '@shared/types';
import { t } from '@shared/i18n';

/**
 * N° 38 : intégration au système (Windows) : liste de raccourcis de la barre des tâches (jeux
 * récents), icône dans la zone de notification, lancement au démarrage, notifications « mise à jour
 * terminée ». Ce module ne touche pas à Electron : `index.ts` branche Tray, Notification, etc.
 */

export const DEFAULT_SYSTEM_PREFS: Omit<SystemPrefs, 'supported'> = { launchAtStartup: false, closeToTray: false, notifications: true, steamUpdateMode: 'direct', epicUpdateMode: 'steammm', showFriends: true, showStore: true, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, language: 'en' };

/** Argument de ligne de commande qui lance un jeu (raccourcis de la barre des tâches). */
export const PLAY_ARG = '--play=';
/** Lancé avec Windows : démarre caché dans la zone de notification. */
export const HIDDEN_ARG = '--hidden';
const GAME_ID_RE = new RegExp(`^(${PLATFORMS.join('|')}):[A-Za-z0-9._:-]{1,120}$`);

/** Connecteurs : ne garde que les plateformes connues dont la valeur est un vrai booléen. */
function cleanStores(raw: unknown): Partial<Record<StorePlatform, boolean>> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const out: Partial<Record<StorePlatform, boolean>> = {};
  for (const [k, v] of Object.entries(raw)) if (isStorePlatform(k) && typeof v === 'boolean') out[k] = v;
  return Object.keys(out).length ? out : undefined;
}

/** Connecteur activé dans les Réglages (oui par défaut). */
export function storeEnabled(prefs: Pick<SystemPrefs, 'stores'>, p: StorePlatform): boolean {
  return prefs.stores?.[p] !== false;
}

export function playArgFrom(argv: readonly string[]): string | null {
  for (const a of argv) {
    if (!a.startsWith(PLAY_ARG)) continue;
    const id = a.slice(PLAY_ARG.length);
    if (GAME_ID_RE.test(id)) return id;
  }
  return null;
}

/** Jeux installés joués le plus récemment (raccourcis et menu de l'icône). */
export function recentPlayable(games: readonly Game[], n = 5): Game[] {
  const at = (g: Game) => (g.lastPlayed ? Date.parse(g.lastPlayed) || 0 : 0);
  return games
    .filter((g) => g.installed && !g.hidden && at(g) > 0)
    .sort((a, b) => at(b) - at(a))
    .slice(0, n);
}

export interface JumpTask { program: string; arguments: string; title: string; description: string; iconPath: string; iconIndex: number }

export function jumpListTasks(games: readonly Game[], execPath: string, extraArgs: readonly string[] = []): JumpTask[] {
  const prefix = extraArgs.map((a) => `"${a.replace(/"/g, '')}" `).join('');
  return recentPlayable(games).map((g) => ({
    program: execPath,
    arguments: `${prefix}${PLAY_ARG}${g.id}`,
    title: g.title.slice(0, 80),
    description: t('Jouer à {title}', { title: g.title }).slice(0, 120),
    iconPath: execPath,
    iconIndex: 0,
  }));
}

/** Jeux dont la mise à jour vient de se terminer (pour une notification). */
export function finishedUpdates(prev: readonly Game[], next: readonly Game[]): Game[] {
  const before = new Map(prev.map((g) => [g.id, g]));
  return next.filter((g) => {
    const p = before.get(g.id);
    return !!p && hasUpdate(p) && !hasUpdate(g) && g.installed;
  });
}

export interface LoginItem { get(): boolean; set(on: boolean): void }

export class SystemPrefsStore {
  private readonly file: string;
  private prefs: Omit<SystemPrefs, 'supported'> = { ...DEFAULT_SYSTEM_PREFS };
  /** Dernière réponse de Windows : voir `fresh()`. */
  private launchAtStartup = false;

  constructor(dir: string, private readonly loginItem: LoginItem | null) {
    this.file = path.join(dir, 'system-prefs.json');
  }

  async load(): Promise<SystemPrefs> {
    try {
      const v = JSON.parse(await readFile(this.file, 'utf8')) as Record<string, unknown>;
      if (typeof v.closeToTray === 'boolean') this.prefs.closeToTray = v.closeToTray;
      if (typeof v.notifications === 'boolean') this.prefs.notifications = v.notifications;
      if (v.steamUpdateMode === 'direct' || v.steamUpdateMode === 'downloads') this.prefs.steamUpdateMode = v.steamUpdateMode;
      if (v.epicUpdateMode === 'launcher' || v.epicUpdateMode === 'steammm') this.prefs.epicUpdateMode = v.epicUpdateMode;
      if (typeof v.showFriends === 'boolean') this.prefs.showFriends = v.showFriends;
      if (typeof v.showStore === 'boolean') this.prefs.showStore = v.showStore;
      if (typeof v.discordRpc === 'boolean') this.prefs.discordRpc = v.discordRpc;
      if (typeof v.autoPauseUpdates === 'boolean') this.prefs.autoPauseUpdates = v.autoPauseUpdates;
      if (typeof v.autoSalonOnMoonlight === 'boolean') this.prefs.autoSalonOnMoonlight = v.autoSalonOnMoonlight;
      if (typeof v.syncFolder === 'string' && v.syncFolder) this.prefs.syncFolder = v.syncFolder;
      if (typeof v.backupFolder === 'string' && v.backupFolder) this.prefs.backupFolder = v.backupFolder;
      const stores = cleanStores(v.stores);
      if (stores) this.prefs.stores = stores;
      if (v.language === 'en' || v.language === 'fr') this.prefs.language = v.language;
    } catch {
      /* valeurs par défaut */
    }
    return this.fresh();
  }

  /**
   * Réglages en mémoire, sans rien demander à Windows : lus sans arrêt (toutes les 3 s avec Sunshine).
   * Ne jamais y remettre `loginItem.get()`, voir `fresh()`.
   */
  get(): SystemPrefs {
    return { ...this.prefs, launchAtStartup: this.launchAtStartup, supported: this.loginItem !== null };
  }

  /**
   * Comme `get()`, mais redemande à Windows si l'appli se lance au démarrage (l'utilisateur peut le couper
   * ailleurs). À réserver au chargement et à l'affichage des Réglages : sous Windows, Electron ouvre la clé
   * `…\Explorer\StartupApproved\Run` à chaque `getLoginItemSettings()` et ne la referme jamais
   * (`shell/browser/browser_win.cc`, encore vrai dans la 45.8.2) : un handle perdu par lecture.
   */
  fresh(): SystemPrefs {
    try {
      this.launchAtStartup = this.loginItem?.get() ?? false;
    } catch {
      this.launchAtStartup = false; // non pris en charge
    }
    return this.get();
  }

  async update(patch: Partial<Omit<SystemPrefs, 'supported'>>): Promise<SystemPrefs> {
    if (typeof patch.closeToTray === 'boolean') this.prefs.closeToTray = patch.closeToTray;
    if (typeof patch.notifications === 'boolean') this.prefs.notifications = patch.notifications;
    if (patch.steamUpdateMode === 'direct' || patch.steamUpdateMode === 'downloads') this.prefs.steamUpdateMode = patch.steamUpdateMode;
    if (patch.epicUpdateMode === 'launcher' || patch.epicUpdateMode === 'steammm') this.prefs.epicUpdateMode = patch.epicUpdateMode;
    if (typeof patch.showFriends === 'boolean') this.prefs.showFriends = patch.showFriends;
    if (typeof patch.showStore === 'boolean') this.prefs.showStore = patch.showStore;
    if (typeof patch.discordRpc === 'boolean') this.prefs.discordRpc = patch.discordRpc;
    if (typeof patch.autoPauseUpdates === 'boolean') this.prefs.autoPauseUpdates = patch.autoPauseUpdates;
    if (typeof patch.autoSalonOnMoonlight === 'boolean') this.prefs.autoSalonOnMoonlight = patch.autoSalonOnMoonlight;
    if (patch.syncFolder === null || (typeof patch.syncFolder === 'string' && patch.syncFolder)) this.prefs.syncFolder = patch.syncFolder;
    if (patch.backupFolder === null || (typeof patch.backupFolder === 'string' && patch.backupFolder)) this.prefs.backupFolder = patch.backupFolder;
    const stores = cleanStores(patch.stores);
    if (stores) this.prefs.stores = { ...this.prefs.stores, ...stores };
    if (patch.language === 'en' || patch.language === 'fr') this.prefs.language = patch.language;
    if (typeof patch.launchAtStartup === 'boolean' && this.loginItem) {
      this.loginItem.set(patch.launchAtStartup);
      this.fresh();
    }
    await mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify({ closeToTray: this.prefs.closeToTray, notifications: this.prefs.notifications, steamUpdateMode: this.prefs.steamUpdateMode, epicUpdateMode: this.prefs.epicUpdateMode, showFriends: this.prefs.showFriends, showStore: this.prefs.showStore !== false, discordRpc: this.prefs.discordRpc === true, autoPauseUpdates: this.prefs.autoPauseUpdates !== false, autoSalonOnMoonlight: this.prefs.autoSalonOnMoonlight !== false, syncFolder: this.prefs.syncFolder ?? null, backupFolder: this.prefs.backupFolder ?? null, ...(this.prefs.stores ? { stores: this.prefs.stores } : {}), language: this.prefs.language }));
    await rename(tmp, this.file);
    return this.get();
  }
}
