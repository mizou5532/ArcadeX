import { DEMO_XBOX_FRIENDS, DEMO_XBOX_STATUS, demoXboxProfile } from '@shared/demo-platforms';
import { randomBytes } from 'node:crypto';
import { t } from '@shared/i18n';
import type { XboxFriend, XboxFriendGame, XboxFriendProfile, XboxFriendsSnapshot, XboxStatus } from '@shared/types';
import type { Secrets } from '../storage';
import { createXboxApi, type XboxApi, type XboxPerson, type XboxTitle } from './api';
import { authorizeUrl, exchangeCode, pkcePair, refreshMs, xboxLiveSession, XboxAuthError, type XblSession } from './auth';
import { CONSOLE_DEVICES } from './library';

/**
 * Compte Xbox (spec 2026-12-07-connexion-xbox-riot §5) : connexion, jeux du compte (au plus une lecture
 * toutes les 15 min, cache par compte), amis et présence (2 min visible, 10 min sinon), jeux des amis
 * (chacun au plus toutes les 6 h). Chaque échec garde les dernières données.
 */

const LIBRARY_EVERY = 15 * 60_000;
const FRIEND_GAMES_EVERY = 6 * 3600_000;
const FRIEND_GAMES_PER_TICK = 5;

export function presenceDue(last: number | null, now: number, visible: boolean): boolean {
  return last === null || now - last >= (visible ? 2 : 10) * 60_000;
}

export interface XboxServiceDeps {
  clientId: string;
  readSecrets(): Promise<Secrets>;
  writeSecrets(s: Secrets): Promise<void>;
  readCache(name: string): Promise<unknown>;
  writeCache(name: string, v: unknown): Promise<void>;
  removeCache(prefix: string): Promise<void>;
  isDemo(): boolean | Promise<boolean>;
  visible(): boolean;
  now?: () => Date;
  language?: () => string;
  auth?: { exchangeCode: typeof exchangeCode; refreshMs: typeof refreshMs; xboxLiveSession: typeof xboxLiveSession };
  api?: (header: () => Promise<string>) => XboxApi;
  onChange?: () => void;
}

type Account = NonNullable<Secrets['xbox']>;
interface LibraryCache { titles: XboxTitle[]; minutes: [string, number][]; at: number }
type FriendGames = { at: number; games: XboxFriendGame[] | 'private' };

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const canKeep = (t: XboxTitle) => !!t.pfn || t.devices.some((d) => CONSOLE_DEVICES.includes(d));

function friendGames(titles: XboxTitle[], minutes: Map<string, number>): XboxFriendGame[] {
  return titles.filter(canKeep).map((x) => ({
    titleId: x.titleId,
    name: x.name,
    minutes: minutes.get(x.titleId) ?? null,
    lastPlayed: x.lastPlayed,
    achievements: x.achievements,
    gamerscore: x.gamerscore,
    ...(x.image ? { image: x.image } : {}),
  }));
}

export class XboxService {
  private account: Account | null = null;
  private loaded: Promise<void> | null = null;
  private state: XboxStatus['state'] = 'signed-out';
  private error: string | undefined;
  private ms: { accessToken: string; expiresAt: number } | null = null;
  private session: XblSession | null = null;
  private library: LibraryCache | null = null;
  private libraryTry = 0;
  private people: XboxPerson[] = [];
  private peopleAt: number | null = null;
  private friendsState: XboxFriendsSnapshot['state'] = 'signed-out';
  private games: Record<string, FriendGames> = {};
  private pending: { state: string; verifier: string } | null = null;
  /** Mode démo (relu à chaque `ready()`) ; « Se déconnecter » de la démo ne touche pas au vrai compte. */
  private demo = false;
  private demoSignedOut = false;
  private api: XboxApi;

  constructor(private readonly deps: XboxServiceDeps) {
    const header = () => this.header();
    this.api = deps.api ? deps.api(header) : createXboxApi(header, { language: deps.language });
  }

  private now(): number {
    return (this.deps.now ?? (() => new Date()))().getTime();
  }
  private get auth() {
    return this.deps.auth ?? { exchangeCode, refreshMs, xboxLiveSession };
  }

  async ready(): Promise<void> {
    this.loaded ??= this.load();
    await this.loaded;
    this.demo = await this.deps.isDemo();
  }

  private async load(): Promise<void> {
    if (!this.deps.clientId) {
      this.state = 'unavailable';
      return;
    }
    const s = await this.deps.readSecrets().catch(() => ({}) as Secrets);
    this.account = s.xbox ?? null;
    if (!this.account) return;
    this.state = 'ok';
    this.friendsState = 'loading';
    const lib = await this.deps.readCache(`xbox-${this.account.xuid}.json`).catch(() => null);
    if (isRec(lib) && Array.isArray(lib.titles) && Array.isArray(lib.minutes) && typeof lib.at === 'number') this.library = lib as unknown as LibraryCache;
    const fr = await this.deps.readCache(`xbox-friends-${this.account.xuid}.json`).catch(() => null);
    if (isRec(fr) && isRec(fr.games)) this.games = fr.games as Record<string, FriendGames>;
  }

  status(): XboxStatus {
    if (this.demo) return this.demoSignedOut ? { state: 'signed-out', updatedAt: null, demo: true } : DEMO_XBOX_STATUS;
    if (this.state === 'unavailable') return { state: 'unavailable', updatedAt: null };
    if (!this.account) return { state: 'signed-out', updatedAt: null };
    return {
      state: this.state,
      gamertag: this.account.gamertag,
      ...(this.account.avatarUrl ? { avatarUrl: this.account.avatarUrl } : {}),
      updatedAt: this.library ? new Date(this.library.at).toISOString() : null,
      ...(this.error ? { error: this.error } : {}),
    };
  }

  /** Null : pas de fenêtre de connexion (identifiant d'appli absent, ou démo : reconnecte le compte d'exemple). */
  loginUrl(): { url: string; state: string; verifier: string } | null {
    if (this.demo) {
      this.demoSignedOut = false;
      return null;
    }
    if (!this.deps.clientId) return null;
    const { verifier, challenge } = pkcePair();
    const state = randomBytes(16).toString('base64url');
    this.pending = { state, verifier };
    return { url: authorizeUrl(this.deps.clientId, challenge, state), state, verifier };
  }

  async finishLogin(code: string, verifier: string): Promise<XboxStatus> {
    await this.ready();
    if (!this.deps.clientId) return this.status();
    try {
      const tokens = await this.auth.exchangeCode(this.deps.clientId, code, verifier);
      const session = await this.auth.xboxLiveSession(tokens.accessToken);
      this.ms = { accessToken: tokens.accessToken, expiresAt: tokens.expiresAt };
      this.session = session;
      this.account = { refreshToken: tokens.refreshToken, xuid: session.xuid, gamertag: session.gamertag };
      const avatarUrl = await this.api.avatar(session.xuid).catch(() => undefined);
      if (avatarUrl) this.account.avatarUrl = avatarUrl;
      const s = await this.deps.readSecrets();
      await this.deps.writeSecrets({ ...s, xbox: this.account });
    } catch (e) {
      throw new Error(this.message(e));
    } finally {
      this.pending = null;
    }
    this.state = 'ok';
    this.error = undefined;
    this.library = null;
    this.libraryTry = 0;
    this.people = [];
    this.peopleAt = null;
    this.games = {};
    this.friendsState = 'loading';
    this.deps.onChange?.();
    return this.status();
  }

  async logout(): Promise<XboxStatus> {
    await this.ready();
    if (this.demo) {
      this.demoSignedOut = true;
      return this.status();
    }
    const s = await this.deps.readSecrets();
    const { xbox: _gone, ...rest } = s;
    await this.deps.writeSecrets(rest);
    await this.deps.removeCache('xbox-').catch(() => undefined);
    this.account = null;
    this.ms = null;
    this.session = null;
    this.library = null;
    this.people = [];
    this.peopleAt = null;
    this.games = {};
    this.error = undefined;
    this.friendsState = 'signed-out';
    if (this.state !== 'unavailable') this.state = 'signed-out';
    this.deps.onChange?.();
    return this.status();
  }

  private message(e: unknown): string {
    if (e instanceof XboxAuthError) {
      if (e.kind === 'no-account') return t('Ce compte Microsoft n’a pas de profil Xbox.');
      if (e.kind === 'child') return t('Compte enfant : un adulte doit autoriser l’accès à Xbox Live.');
      if (e.kind === 'expired') return t('Reconnecte-toi à Xbox.');
    }
    return t('Xbox ne répond pas pour le moment. Réessaie plus tard.');
  }

  /** En-tête « XBL3.0 » valide (jetons renouvelés au besoin, jeton de renouvellement réenregistré). */
  private async header(): Promise<string> {
    const now = this.now();
    if (this.session && this.session.expiresAt - 60_000 > now) return this.session.header;
    const acc = this.account;
    if (!acc) throw new XboxAuthError('expired', 'not signed in');
    if (!this.ms || this.ms.expiresAt - 60_000 <= now) {
      const tokens = await this.auth.refreshMs(this.deps.clientId, acc.refreshToken);
      this.ms = { accessToken: tokens.accessToken, expiresAt: tokens.expiresAt };
      if (tokens.refreshToken !== acc.refreshToken) {
        acc.refreshToken = tokens.refreshToken;
        const s = await this.deps.readSecrets();
        if (s.xbox?.xuid === acc.xuid) await this.deps.writeSecrets({ ...s, xbox: { ...s.xbox, refreshToken: tokens.refreshToken } });
      }
    }
    this.session = await this.auth.xboxLiveSession(this.ms.accessToken);
    return this.session.header;
  }

  private fail(e: unknown): void {
    if (e instanceof XboxAuthError && e.kind === 'expired') {
      this.state = 'expired';
      this.session = null;
      this.ms = null;
    }
    this.error = this.message(e);
    console.warn('[xbox]', e instanceof Error ? e.name : 'error');
  }

  /** Jeux du compte pour la bibliothèque ; null : pas connecté (ni données gardées). */
  async libraryData(force = false): Promise<{ titles: XboxTitle[]; minutes: Map<string, number> } | null> {
    await this.ready();
    const acc = this.account;
    if (!acc || (await this.deps.isDemo())) return null;
    const now = this.now();
    const due = force || (this.state !== 'expired' && now - Math.max(this.library?.at ?? 0, this.libraryTry) >= LIBRARY_EVERY);
    if (due) {
      this.libraryTry = now;
      try {
        const titles = await this.api.titles(acc.xuid);
        if (titles === 'private') {
          // Historique devenu privé (ou 403) : comme pour un échec, on garde les dernières données
          // (mémoire et cache) et on le signale — jamais une bibliothèque vide affichée « ok ».
          this.error = t('Ton historique de jeux Xbox est devenu privé : la bibliothèque affichée est la dernière connue.');
        } else {
          const minutes = await this.api.minutes(acc.xuid, titles.map((x) => x.titleId));
          this.library = { titles, minutes: minutes === 'private' ? [] : [...minutes], at: now };
          this.state = 'ok';
          this.error = undefined;
          await this.deps.writeCache(`xbox-${acc.xuid}.json`, this.library).catch(() => undefined);
        }
      } catch (e) {
        this.fail(e);
      }
    }
    return this.library ? { titles: this.library.titles, minutes: new Map(this.library.minutes) } : null;
  }

  private withTotals(p: XboxPerson): XboxFriend {
    const g = this.games[p.xuid];
    const totals = !g ? null : g.games === 'private' ? ('private' as const) : { minutes: g.games.reduce((s, x) => s + (x.minutes ?? 0), 0), owned: g.games.length };
    return { ...p, totals };
  }

  friends(): XboxFriendsSnapshot {
    if (this.demo) return this.demoSignedOut ? { state: 'signed-out', friends: [], updatedAt: null, demo: true } : { state: 'ok', friends: DEMO_XBOX_FRIENDS, updatedAt: DEMO_XBOX_STATUS.updatedAt, demo: true };
    if (!this.account) return { state: 'signed-out', friends: [], updatedAt: null };
    return { state: this.friendsState, friends: this.people.map((p) => this.withTotals(p)), updatedAt: this.peopleAt ? new Date(this.peopleAt).toISOString() : null };
  }

  private async loadFriendGames(xuid: string): Promise<FriendGames> {
    const titles = await this.api.titles(xuid);
    let entry: FriendGames;
    if (titles === 'private') entry = { at: this.now(), games: 'private' };
    else {
      const kept = titles.filter(canKeep);
      const minutes = await this.api.minutes(xuid, kept.map((x) => x.titleId)).catch(() => 'private' as const);
      entry = { at: this.now(), games: friendGames(kept, minutes === 'private' ? new Map() : minutes) };
    }
    this.games[xuid] = entry;
    return entry;
  }

  /** Appelé toutes les 30 s : présence quand elle est due, puis quelques amis dont les jeux sont à relire. */
  async tick(): Promise<void> {
    await this.ready();
    const acc = this.account;
    if (!acc || this.state === 'expired' || (await this.deps.isDemo())) return;
    const now = this.now();
    if (!presenceDue(this.peopleAt, now, this.deps.visible())) return;
    try {
      this.people = await this.api.friends();
      this.peopleAt = now;
      this.friendsState = 'ok';
    } catch (e) {
      this.fail(e);
      if (this.friendsState === 'loading' && this.people.length === 0) this.friendsState = 'error';
      this.peopleAt = now;
      return;
    }
    const due = this.people.filter((p) => !this.games[p.xuid] || now - this.games[p.xuid].at >= FRIEND_GAMES_EVERY).slice(0, FRIEND_GAMES_PER_TICK);
    let changed = false;
    for (const p of due) {
      try {
        await this.loadFriendGames(p.xuid);
        changed = true;
      } catch (e) {
        this.fail(e);
        break;
      }
    }
    // Ne garde que les amis encore dans la liste.
    const ids = new Set(this.people.map((p) => p.xuid));
    for (const k of Object.keys(this.games)) if (!ids.has(k)) delete this.games[k];
    if (changed) await this.deps.writeCache(`xbox-friends-${acc.xuid}.json`, { games: this.games }).catch(() => undefined);
  }

  async friendProfile(xuid: string): Promise<XboxFriendProfile | null> {
    await this.ready();
    if (this.demo) return this.demoSignedOut ? null : demoXboxProfile(xuid);
    const person = this.people.find((p) => p.xuid === xuid);
    if (!person || !this.account) return null;
    let g = this.games[xuid];
    if (!g) g = await this.loadFriendGames(xuid).catch(() => ({ at: 0, games: [] as XboxFriendGame[] }));
    const games = g.at === 0 ? null : g.games;
    const gamerscore = Array.isArray(games) ? games.reduce((s, x) => s + (x.gamerscore?.current ?? 0), 0) : null;
    const sorted = Array.isArray(games) ? [...games].sort((a, b) => (b.minutes ?? -1) - (a.minutes ?? -1) || a.name.localeCompare(b.name)) : games;
    return { friend: this.withTotals(person), games: sorted, gamerscore };
  }

  /** Rapport de diagnostic : état seulement (ni gamertag, ni identifiant, ni jeton). */
  diagnostics(): string[] {
    const label = { unavailable: 'indisponible (identifiant d’appli absent)', 'signed-out': 'non connecté', ok: 'connecté', expired: 'à reconnecter', error: 'erreur' }[this.state];
    return [
      `- **Xbox** : ${label}${this.error ? ` — ${this.error}` : ''}`,
      `- **Xbox, jeux du compte** : ${this.library ? `${this.library.titles.length} titres, lus le ${new Date(this.library.at).toISOString()}` : 'aucun'}`,
      `- **Xbox, amis** : ${this.people.length}${this.peopleAt ? `, présence lue le ${new Date(this.peopleAt).toISOString()}` : ''}`,
    ];
  }
}
