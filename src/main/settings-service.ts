import type { SettingsView } from '@shared/types';
import { exchangeAuthCode, extractAuthCode } from './epic/auth';
import { HttpError } from './http';
import type { LibraryService } from './library-service';
import { resolveSteamId } from './steam/api';
import { detectLocalSteamId } from './steam/local';
import type { Storage } from './storage';

export interface SettingsDeps {
  storage: Storage;
  /** Owns the library state and serialises every secrets write with its own. */
  library: LibraryService;
  steamPath: () => Promise<string | null>;
  // Overridable for tests; default to the real Steam / Epic helpers.
  detectSteamId?: (steamPath: string) => Promise<string | null>;
  resolveSteamId?: typeof resolveSteamId;
  exchangeAuthCode?: typeof exchangeAuthCode;
  /** #6 : ferme aussi la session de Legendary (outil des mises à jour Epic) à la déconnexion. */
  legendaryLogout?: () => Promise<void>;
  /** Boutique : vide les caches IsThereAnyDeal quand la clé est ajoutée ou retirée. */
  onItadKeyChange?: () => void | Promise<void>;
}

/**
 * Settings screen operations: Steam account, Epic login, IGDB credentials and demo mode.
 * Every change is stored through the library (secrets / user data), which then refreshes.
 */
export class SettingsService {
  private readonly profileChecked = new Set<string>();
  private profileSyncInflight: Promise<void> | null = null;

  constructor(private readonly deps: SettingsDeps) {}

  /** Récupère l'avatar Steam (et rafraîchit le pseudo) pour les comptes connectés avant la v0.3.19 ou modifiés depuis. */
  private syncSteamProfile(steam: { apiKey: string; steamId: string; personaName: string; avatarUrl?: string }): Promise<void> {
    if (this.profileSyncInflight) return this.profileSyncInflight;
    const key = `${steam.steamId}:${steam.apiKey}`;
    this.profileChecked.add(key);
    const task = (async () => {
      try {
        const profile = await (this.deps.resolveSteamId ?? resolveSteamId)(steam.apiKey, steam.steamId);
        const nextAvatar = profile.avatarUrl?.replace(/^http:\/\//i, 'https://');
        const nextName = profile.personaName || steam.personaName;
        if ((nextAvatar && nextAvatar !== steam.avatarUrl) || nextName !== steam.personaName) {
          await this.deps.library.updateSecrets((cur) => {
            if (!cur.steam || cur.steam.steamId !== steam.steamId) return cur;
            return {
              ...cur,
              steam: {
                ...cur.steam,
                personaName: nextName,
                ...(nextAvatar ? { avatarUrl: nextAvatar } : {}),
              },
            };
          });
        }
      } catch {
        // Hors ligne ou clé refusée : on garde les infos déjà enregistrées sans bloquer l'affichage.
      }
    })().finally(() => {
      if (this.profileSyncInflight === task) this.profileSyncInflight = null;
    });
    this.profileSyncInflight = task;
    return task;
  }

  async getSettings(): Promise<SettingsView> {
    const { storage, library } = this.deps;
    let [s, { demo }] = await Promise.all([storage.readSecrets(), library.snapshot()]);
    if (s.steam && !demo) {
      const checkKey = `${s.steam.steamId}:${s.steam.apiKey}`;
      if (!this.profileChecked.has(checkKey)) {
        if (!s.steam.avatarUrl) {
          // Avatar manquant (compte configuré avant la v0.3.19) : on le récupère tout de suite.
          await this.syncSteamProfile(s.steam);
          s = await storage.readSecrets();
        } else {
          // Déjà un avatar : rafraîchissement discret en arrière-plan une fois par session.
          void this.syncSteamProfile(s.steam);
        }
      }
    }
    const avatarUrl = s.steam?.avatarUrl?.replace(/^http:\/\//i, 'https://');
    const steam: SettingsView['steam'] = s.steam
      ? {
          configured: true,
          steamId: s.steam.steamId,
          personaName: s.steam.personaName,
          ...(avatarUrl ? { avatarUrl } : {}),
        }
      : { configured: false };
    if (!s.steam) {
      const p = await this.deps.steamPath().catch(() => null);
      const detected = p ? await (this.deps.detectSteamId ?? detectLocalSteamId)(p).catch(() => null) : null;
      if (detected) steam.detectedSteamId = detected;
    }
    const epic: SettingsView['epic'] = { loggedIn: !!s.epic };
    if (s.epic?.displayName) epic.displayName = s.epic.displayName;
    return { steam, epic, igdb: { configured: !!s.igdb }, steamgriddb: { configured: !!s.steamgriddb?.apiKey }, itad: { configured: !!s.itad?.apiKey }, demo };
  }

  /** Rejects with Error('bad-key' | 'profile-not-found' | 'network'). */
  async saveSteam(input: { apiKey: string; profile: string }): Promise<SettingsView> {
    const apiKey = input.apiKey.trim();
    let profile: { steamId: string; personaName: string; avatarUrl?: string };
    try {
      profile = await (this.deps.resolveSteamId ?? resolveSteamId)(apiKey, input.profile.trim());
    } catch (e) {
      if (e instanceof HttpError) throw new Error(e.status === 401 || e.status === 403 ? 'bad-key' : 'network');
      throw new Error('profile-not-found');
    }
    this.profileChecked.add(`${profile.steamId}:${apiKey}`);
    await this.deps.library.updateSecrets((s) => ({ ...s, steam: { apiKey, ...profile } }));
    this.deps.library.refreshSoon();
    return this.getSettings();
  }

  /** Accepts the raw code or the pasted redirect JSON; rejects with Error('invalid-code' | 'network'). */
  async epicLoginWithCode(input: string): Promise<SettingsView> {
    const code = extractAuthCode(input);
    if (!code) throw new Error('invalid-code');
    let session;
    try {
      session = await (this.deps.exchangeAuthCode ?? exchangeAuthCode)(code);
    } catch (e) {
      if (e instanceof HttpError) throw new Error(e.status >= 400 && e.status < 500 ? 'invalid-code' : 'network');
      throw e;
    }
    await this.deps.library.updateSecrets(({ epicExpired: _x, ...s }) => ({ ...s, epic: session }));
    this.deps.library.refreshSoon();
    return this.getSettings();
  }

  async epicLogout(): Promise<SettingsView> {
    await this.deps.library.updateSecrets(({ epic: _e, epicExpired: _x, ...s }) => s);
    // Legendary a sa propre session sur le disque : sans ça, la déconnexion n'en serait pas une.
    await this.deps.legendaryLogout?.().catch(() => undefined);
    this.deps.library.refreshSoon();
    return this.getSettings();
  }

  async saveIgdb(input: { clientId: string; clientSecret: string }): Promise<SettingsView> {
    const igdb = { clientId: input.clientId.trim(), clientSecret: input.clientSecret.trim() };
    await this.deps.library.updateSecrets((s) => ({ ...s, igdb }));
    this.deps.library.retryEnrichment(); // games left without metadata get a second chance with IGDB
    return this.getSettings();
  }

  /** N° 35 : clé SteamGridDB (images personnalisées) ; vide = supprimer. */
  async saveSteamGridDb(apiKey: string): Promise<SettingsView> {
    const key = apiKey.trim();
    await this.deps.library.updateSecrets(({ steamgriddb: _old, ...s }) => (key ? { ...s, steamgriddb: { apiKey: key } } : s));
    return this.getSettings();
  }

  /** Boutique : clé IsThereAnyDeal (prix multi-boutiques, plus bas historique) ; vide = supprimer. */
  async saveItadKey(apiKey: string): Promise<SettingsView> {
    const key = apiKey.trim();
    if (key && !/^[\x21-\x7E]{1,256}$/.test(key)) {
      throw new Error('invalid-itad-key');
    }
    await this.deps.library.updateSecrets(({ itad: _old, ...s }) => (key ? { ...s, itad: { apiKey: key } } : s));
    await this.deps.onItadKeyChange?.();
    return this.getSettings();
  }

  async setDemo(on: boolean): Promise<SettingsView> {
    await this.deps.library.setDemoMode(on);
    return this.getSettings();
  }
}
