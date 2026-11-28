# Steammm — bibliothèque Steam + Epic : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une appli de bureau Windows (Electron) qui réunit les jeux Steam et Epic de l'utilisateur dans une interface sombre, moderne et fluide, avec fiches détaillées, stats, catégories, et actions Jouer / Installer / Mettre à jour déléguées aux launchers.

**Architecture:** Le processus principal Node contient des fournisseurs isolés (Steam local + Web API, Epic local + API non officielle, IGDB), un `LibraryService` qui fusionne, met en cache et enrichit, et un module `launcher` pour les URL de protocole. Le rendu React parle au principal uniquement via une API IPC typée exposée par le preload (`window.steammm`). Toute la logique pure (types, tri, filtres, formatage, données démo) vit dans `src/shared/` pour être testable et réutilisable par un « pont démo » qui fait tourner l'interface dans un simple navigateur.

**Tech Stack:** Electron 45, electron-vite 6, Vite 8, React 19, TypeScript 5, Tailwind CSS 4 (`@tailwindcss/vite`), Framer Motion, Recharts 3, TanStack Query 5, TanStack Virtual 3, React Router 7, lucide-react, Vitest 5 + jsdom + Testing Library, Playwright (pré-installé, pour les captures), electron-builder 26 (NSIS).

**Spec:** `docs/superpowers/specs/2026-11-28-game-library-design.md`

## Global Constraints

- Cible : **Windows uniquement** ; développement et tests sur Linux → tout accès Windows (registre, `C:\ProgramData`, processus) passe par une fonction injectable et surchargeable par variable d'env (`STEAMMM_STEAM_PATH`, `STEAMMM_EPIC_MANIFESTS`).
- **Mode démo** : fonctionne sans aucune clé (`STEAMMM_DEMO=1` ou réglage « mode démo »).
- Interface **en français**. Nom de l'appli : **Steammm**.
- Aucun appel réseau depuis le rendu ; `contextIsolation: true`, `nodeIntegration: false`.
- Secrets utilisateur chiffrés via `safeStorage` ; jamais dans le dépôt ni dans les logs.
- Exception assumée : identifiant client public du launcher Epic intégré dans **un seul fichier** `src/main/epic/constants.ts` (usage personnel accepté par l'utilisateur).
- Donnée inconnue = `null` → affichée « — », jamais 0.
- Limites : Steam `appdetails` ≤ 1 requête / 1,6 s ; IGDB ≤ 4 req/s. Métadonnées fraîches 7 jours.
- Même jeu sur Steam et Epic = deux entrées (pas de fusion).
- Pas de téléchargement par l'appli : Installer / Mettre à jour ouvrent le launcher.
- Collections et favoris dans `user-data.json`, **séparé** du cache ; « Vider le cache » ne les touche pas.
- Respect de `prefers-reduced-motion`.

## Review Focus

1. **Profil Steam privé** (GetOwnedGames renvoie `response: {}`) → message explicite « Ton profil Steam est privé… » et pas une bibliothèque vide silencieuse. → test Task 4.
2. **Hors ligne au démarrage / rafraîchissement en échec** → l'appli affiche le cache, garde les anciennes données, montre l'erreur. → test Task 7.
3. **Jeton Epic expiré et rafraîchissement refusé** → repli sur les jeux Epic installés (manifests) + erreur « Reconnecte-toi à Epic », sans effacer les autres jeux. → test Task 7.
4. **Images manquantes** (404 sur hero/logo/jaquette, fréquent sur les vieux ou très récents jeux) → chaîne de repli, logo absent = titre en texte, jaquette absente = dégradé + titre. → test Task 9.
5. **Grosse bibliothèque** (2 000 jeux) → tri + filtre + recherche < 50 ms, grille virtualisée. → tests Task 2 et Task 11.

---

## Structure des fichiers

```
package.json · electron.vite.config.ts · vite.web.config.ts · tsconfig*.json
electron-builder.yml · .github/workflows/build-windows.yml · README.md
src/shared/
  types.ts        modèle Game, UpdateState, SteammmApi, etc.
  format.ts       formatage FR (heures, dates relatives, tailles)
  library.ts      filtres, tri, recherche, catégories auto, stats agrégées
  demo.ts         jeu de données démo (Game[] + détails)
src/main/
  index.ts        fenêtre sans cadre, enregistrement IPC
  ipc.ts          handlers ↔ SteammmApi
  http.ts         fetchJson (timeout, erreurs typées) + RateLimiter
  storage.ts      chemins appData, cache JSON, user-data, secrets (safeStorage)
  launcher.ts     URL de protocole + shell.openExternal + steam.exe en cours ?
  library-service.ts  cache-first, refresh, enrichissement, événements
  steam/vdf.ts · steam/local.ts · steam/api.ts · steam/provider.ts
  epic/constants.ts · epic/manifests.ts · epic/auth.ts · epic/api.ts · epic/provider.ts
  igdb/client.ts · enrich.ts
src/preload/index.ts
src/renderer/
  index.html · main.tsx · App.tsx · styles.css
  bridge.ts       window.steammm ou pont démo
  hooks.ts        hooks TanStack Query + abonnement onLibraryChanged
  components/     TopBar, WindowControls, SearchPalette, ArtImage, GameCover,
                  PlatformBadge, Chip, Hero, StatTiles, AchievementRing,
                  Carousel, UpdatesPanel, GameMenu
  pages/          Home, Library, GameDetail, Stats, Settings
test/             miroir de src/ + test/fixtures/
scripts/screenshots.mjs
```

---

### Task 1: Squelette du projet

**Files:**
- Create: `package.json`, `electron.vite.config.ts`, `vite.web.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`, `vitest.config.ts`, `.gitignore`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/main.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.css`, `src/shared/types.ts`
- Test: `test/smoke.test.ts`

**Interfaces:**
- Produces: scripts npm `dev`, `dev:web`, `build`, `build:win`, `test`, `typecheck`; tous les types de `src/shared/types.ts` ci-dessous.

```ts
// src/shared/types.ts
export type Platform = 'steam' | 'epic';
export interface Achievement { id: string; name: string; description?: string; icon?: string; unlocked: boolean; unlockedAt?: string }
export interface AchievementSummary { unlocked: number; total: number; recent: Achievement[] }
export interface UpdateState { status: 'up-to-date' | 'available' | 'queued' | 'downloading' | 'paused'; bytesDone?: number; bytesTotal?: number }
export interface GameMeta {
  description?: string; genres: string[]; tags: string[]; developer?: string; publisher?: string;
  releaseYear?: number; criticScore?: number; criticSource?: 'metacritic' | 'igdb'; screenshots: string[];
  fetchedAt: string;
}
export interface EpicIds { namespace: string; catalogItemId: string; appName: string }
export interface Game {
  id: string; platform: Platform; platformId: string; title: string;
  installed: boolean; installPath?: string; sizeOnDisk?: number;
  playtimeMinutes: number | null; lastPlayed: string | null;
  achievements: AchievementSummary | null;
  art: { hero?: string; logo?: string; cover?: string; header?: string };
  meta: GameMeta | null; collections: string[]; favorite: boolean;
  update: UpdateState | null; epic?: EpicIds;
}
export interface NewsItem { id: string; title: string; url: string; date: string; excerpt: string; kind: 'news' | 'patch'; image?: string }
export interface GameDetails { game: Game; achievements: Achievement[] | null; news: NewsItem[] | null }
export interface SourceError { source: Platform | 'igdb'; code: 'private-profile' | 'auth' | 'network' | 'bad-key' | 'unknown'; message: string }
export interface LibrarySnapshot { games: Game[]; refreshedAt: string | null; refreshing: boolean; errors: SourceError[]; steamRunning: boolean; demo: boolean }
export interface SettingsView { steam: { configured: boolean; steamId?: string; personaName?: string }; epic: { loggedIn: boolean; displayName?: string }; igdb: { configured: boolean }; demo: boolean }
export interface SteammmApi {
  getLibrary(): Promise<LibrarySnapshot>; refresh(): Promise<LibrarySnapshot>;
  getGameDetails(id: string): Promise<GameDetails>;
  play(id: string): Promise<void>; install(id: string): Promise<void>; update(id: string): Promise<void>;
  openSteamDownloads(): Promise<void>; openStorePage(id: string): Promise<void>; openFolder(id: string): Promise<void>;
  setFavorite(id: string, favorite: boolean): Promise<void>; setCollections(id: string, collections: string[]): Promise<void>;
  getSettings(): Promise<SettingsView>;
  saveSteam(input: { apiKey: string; profile: string }): Promise<SettingsView>;
  epicLogin(): Promise<SettingsView>; epicLoginWithCode(code: string): Promise<SettingsView>; epicLogout(): Promise<SettingsView>;
  saveIgdb(input: { clientId: string; clientSecret: string }): Promise<SettingsView>;
  setDemo(on: boolean): Promise<SettingsView>; clearCache(): Promise<void>;
  onLibraryChanged(cb: (s: LibrarySnapshot) => void): () => void;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
}
```

- [ ] **Step 1: Initialiser le projet** — `npm init`, installer les dépendances de la Tech Stack (dernières versions ; Vite 8 car `@vitejs/plugin-react@6` l'exige). `electron.vite.config.ts` : main/preload/renderer, alias `@shared` → `src/shared`. `vite.web.config.ts` : rend seulement `src/renderer` (pour `dev:web` et les captures), même alias. Tailwind via `@tailwindcss/vite`. Fenêtre : `frame: false`, 1440×900, min 1100×700, fond `#07080c`, `show: false` jusqu'à `ready-to-show`.
- [ ] **Step 2: Écrire `test/smoke.test.ts`** — importe `src/shared/types.ts` et vérifie qu'un objet `Game` littéral se construit (`expect(game.id).toBe('steam:1')`).
- [ ] **Step 3: Vérifier** — `npm test` → PASS ; `npm run typecheck` → 0 erreur ; `npm run build` → sorties `out/main`, `out/preload`, `out/renderer`.
- [ ] **Step 4: Commit** — `chore: scaffold Electron + React app`

---

### Task 2: Logique pure — formatage, filtres, tri, recherche, catégories, stats

**Files:**
- Create: `src/shared/format.ts`, `src/shared/library.ts`
- Test: `test/shared/format.test.ts`, `test/shared/library.test.ts`

**Interfaces:**
- Consumes: `Game` (Task 1)
- Produces:
```ts
// format.ts — `now` injectable pour les tests
formatPlaytime(min: number | null): string           // null→"—", 35→"35 min", 2406→"40,1 h", 0→"0 h"
formatLastPlayed(iso: string | null, playtimeMin: number | null, now?: Date): string
formatBytes(n: number): string                       // "12,4 Go"
isRecentlyPlayed(iso: string | null, now?: Date): boolean   // ≤ 14 jours
// library.ts
type SortKey = 'recent' | 'playtime' | 'name' | 'critic' | 'release' | 'achievements';
type Filter = { kind: 'all' | 'installed' | 'steam' | 'epic' | 'favorites' | 'updates' } | { kind: 'category' | 'collection'; value: string };
sortGames(games: Game[], key: SortKey): Game[]        // null toujours en dernier ; égalité → nom
filterGames(games: Game[], f: Filter): Game[]
searchGames(games: Game[], q: string): Game[]          // insensible casse/accents/™®, préfixes de mots prioritaires
autoCategories(games: Game[], max = 8): string[]       // genres+tags ≥ 2 jeux, par fréquence décroissante
hasUpdate(g: Game): boolean                            // status ∈ available|queued|downloading|paused
libraryStats(games: Game[]): LibraryStats
interface LibraryStats {
  totalGames: number; totalMinutes: number; installedCount: number;
  achievements: { unlocked: number; total: number };
  byPlatform: { platform: Platform; minutes: number; games: number }[];
  byGenre: { genre: string; minutes: number }[];      // top 8 + "Autres"
  topGames: { id: string; title: string; minutes: number }[]; // top 10
  byLastPlayedYear: { year: number; games: number }[];
  criticVsPlaytime: { id: string; title: string; critic: number; hours: number }[];
}
```

- [ ] **Step 1: Tests format** — avec `now = new Date('2026-11-28T12:00:00')` :
  `formatLastPlayed('2026-11-28T09:00:00', 10)` → `"Joué aujourd'hui"` ; `'2026-11-27…'` → `"Joué hier"` ; `'2026-11-24…'` → `"Joué il y a 4 jours"` ; `'2026-07-03…'` → `"Joué en juillet"` ; `'2024-04-10…'` → `"Joué en avril 2024"` ; `(null, 0)` → `"Jamais joué"` ; `(null, null)` → `"—"`. `formatPlaytime` : valeurs de l'Interface ci-dessus (virgule décimale, espace insécable avant `h` accepté via `toContain('40,1')`).
- [ ] **Step 2: Tests library** — `sortGames(…,'critic')` met les `criticScore` nuls en fin ; `filterGames({kind:'updates'})` ne garde que `hasUpdate` ; `searchGames(games,'silk')` trouve « Hollow Knight: Silksong » ; `searchGames(games,'pokemon')` trouve « Pokémon™ » ; `autoCategories` ignore une catégorie présente sur 1 seul jeu ; `libraryStats` additionne correctement et ignore `playtimeMinutes: null` ; **perf** : 2 000 jeux générés, `searchGames` + `filterGames` + `sortGames` en < 50 ms.
- [ ] **Step 3: Lancer** `npx vitest run test/shared` → FAIL (fonctions absentes).
- [ ] **Step 4: Implémenter** `format.ts` (`Intl.NumberFormat('fr-FR')`, noms de mois via `Intl.DateTimeFormat('fr-FR',{month:'long'})`) et `library.ts` (normalisation : `normalize('NFD')`, retrait diacritiques et `™®©`, minuscules).
- [ ] **Step 5: Lancer** → PASS. **Commit** `feat: library sorting, filtering, search and stats`

---

### Task 3: Steam local — VDF, bibliothèques, état d'installation et de mise à jour

**Files:**
- Create: `src/main/steam/vdf.ts`, `src/main/steam/local.ts`
- Test: `test/main/steam/vdf.test.ts`, `test/main/steam/local.test.ts`, `test/fixtures/steam/` (arborescence factice : `steamapps/libraryfolders.vdf`, deux bibliothèques, 4 `appmanifest_*.acf` : installé à jour, `StateFlags 6`, téléchargement en cours avec `BytesDownloaded/BytesToDownload`, en pause)

**Interfaces:**
- Produces:
```ts
parseVdf(text: string): Record<string, any>            // clés insensibles à la casse → stockées en minuscules
decodeStateFlags(flags: number, bytesDone?: number, bytesTotal?: number): UpdateState
findSteamPath(): Promise<string | null>                // env STEAMMM_STEAM_PATH, sinon win32: `reg query HKCU\Software\Valve\Steam /v SteamPath`, sinon null
readLibraryFolders(steamPath: string): Promise<string[]>
interface InstalledSteamApp { appId: string; name: string; installPath: string; sizeOnDisk: number; update: UpdateState }
readInstalledSteamApps(steamPath: string): Promise<InstalledSteamApp[]>
detectLocalSteamId(steamPath: string): Promise<string | null>   // config/loginusers.vdf, MostRecent=1
watchSteamApps(steamPath: string, onChange: () => void): () => void  // fs.watch des dossiers steamapps, débounce 500 ms
```
- Règle `decodeStateFlags` (ordre de priorité) : `512` → `paused` ; `256` ou `1048576` → `downloading` ; `1024` → `queued` ; `2` → `available` ; `4` → `up-to-date` ; sinon `up-to-date`. `bytesDone/bytesTotal` renseignés si `bytesTotal > 0`.

- [ ] **Step 1: Tests** — `parseVdf` gère guillemets échappés, blocs imbriqués, commentaires `//` ; `decodeStateFlags(4)` → `up-to-date` ; `(6)` → `available` ; `(1026, 10, 100)` → `queued` ; `(1048582, 40, 100)` → `{status:'downloading',bytesDone:40,bytesTotal:100}` ; `(518)` → `paused`. `readInstalledSteamApps(fixture)` renvoie les 4 jeux des 2 bibliothèques avec le bon état ; Steam absent (`readLibraryFolders('/nexiste/pas')`) → `[]` sans exception.
- [ ] **Step 2:** `npx vitest run test/main/steam` → FAIL.
- [ ] **Step 3: Implémenter** les fonctions ci-dessus (`installPath` = `<lib>/steamapps/common/<installdir>`).
- [ ] **Step 4:** → PASS. **Commit** `feat: read local Steam libraries and update state`

---

### Task 4: Steam Web API + fournisseur Steam

**Files:**
- Create: `src/main/http.ts`, `src/main/steam/api.ts`, `src/main/steam/provider.ts`
- Test: `test/main/http.test.ts`, `test/main/steam/api.test.ts`, `test/main/steam/provider.test.ts`, `test/fixtures/steam/api/*.json` (GetOwnedGames, GetOwnedGames privé `{"response":{}}`, GetPlayerAchievements, GetSchemaForGame, GetNewsForApp, appdetails avec et sans `metacritic`, ResolveVanityURL)

**Interfaces:**
- Consumes: `InstalledSteamApp`, `readInstalledSteamApps` (Task 3)
- Produces:
```ts
// http.ts
class HttpError extends Error { status: number }
fetchJson<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T>   // défaut 15 s ; réseau → HttpError status 0
class RateLimiter { constructor(minIntervalMs: number); schedule<T>(fn: () => Promise<T>): Promise<T> }
// steam/api.ts — base https://api.steampowered.com ; store https://store.steampowered.com/api/appdetails?appids=X&l=french&cc=FR
resolveSteamId(apiKey: string, profile: string): Promise<{ steamId: string; personaName: string }>  // accepte SteamID64, vanity, URL /id/x ou /profiles/765…
getOwnedGames(apiKey: string, steamId: string): Promise<OwnedGame[] | 'private'>
getAchievements(apiKey: string, steamId: string, appId: string): Promise<Achievement[] | null>  // fusion player + schema (noms FR, icônes) ; jeu sans succès → null
getNews(appId: string, count = 10): Promise<NewsItem[]>   // kind 'patch' si feedlabel/tags contiennent patchnotes
getAppDetails(appId: string): Promise<GameMeta | null>    // genres + categories→tags, metacritic.score→criticScore, screenshots path_full, release_date année
steamArt(appId: string): Game['art']   // https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_hero.jpg | logo.png | library_600x900_2x.jpg | header.jpg
// steam/provider.ts
loadSteamGames(cfg: { apiKey: string; steamId: string } | null, steamPath: string | null): Promise<{ games: Game[]; errors: SourceError[] }>
```
- `loadSteamGames` : jeux possédés (API) ∪ installés (local) par `appId` ; `lastPlayed` = `rtime_last_played` (0 → `null`) ; `playtimeMinutes` = `playtime_forever` ; non configuré → seulement les installés avec `playtimeMinutes: null` ; `'private'` → erreur `{source:'steam',code:'private-profile',message:"Ton profil Steam est privé : passe « Détails du jeu » en public pour voir tes jeux."}` + jeux installés quand même ; 401/403 → code `bad-key`.

- [ ] **Step 1: Tests** (`fetch` mocké via `vi.stubGlobal`) — `RateLimiter(100)` espace 3 appels d'au moins 200 ms au total ; `resolveSteamId(k,'https://steamcommunity.com/id/benj/')` appelle ResolveVanityURL avec `vanityurl=benj` ; `getAppDetails` sur fixture → `criticScore: 87`, `criticSource:'metacritic'`, `tags` contient `"Coopération"` ou la valeur de la fixture ; `loadSteamGames` avec fixture privée → erreur `private-profile` et jeux installés présents ; `rtime_last_played: 0` → `lastPlayed: null`.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: Steam Web API provider`

---

### Task 5: Epic — manifests, connexion, API, versions

**Files:**
- Create: `src/main/epic/constants.ts`, `src/main/epic/manifests.ts`, `src/main/epic/auth.ts`, `src/main/epic/api.ts`, `src/main/epic/provider.ts`
- Test: `test/main/epic/*.test.ts`, `test/fixtures/epic/` (2 `.item`, réponses token, library items paginées sur 2 pages avec un élément namespace `ue` et un DLC, catalog bulk, playtime, assets)

**Interfaces:**
- Consumes: `fetchJson`, `HttpError` (Task 4)
- Produces:
```ts
// constants.ts — valeurs publiques utilisées par Legendary/Heroic
EPIC_CLIENT_ID = '34a02cf8f4414e29b15921876da36f9a'; EPIC_CLIENT_SECRET = 'daafbccc737745039dffe53d94fc76cf'
EPIC_LOGIN_URL = 'https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fwww.epicgames.com%2Fid%2Fapi%2Fredirect%3FclientId%3D34a02cf8f4414e29b15921876da36f9a%26responseType%3Dcode'
// manifests.ts
interface EpicInstalled { appName: string; displayName: string; namespace: string; catalogItemId: string; installPath: string; version: string; sizeOnDisk: number }
epicManifestsDir(): string   // env STEAMMM_EPIC_MANIFESTS sinon C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests
readEpicInstalled(dir?: string): Promise<EpicInstalled[]>   // dossier absent → []
// auth.ts — POST https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token, Basic(client_id:secret), token_type=eg1
interface EpicSession { accessToken: string; refreshToken: string; expiresAt: string; refreshExpiresAt: string; accountId: string; displayName: string }
exchangeAuthCode(code: string): Promise<EpicSession>
refreshSession(s: EpicSession): Promise<EpicSession>
ensureFresh(s: EpicSession, now?: Date): Promise<EpicSession>    // rafraîchit si expire dans < 5 min ; échec → HttpError
extractAuthCode(input: string): string | null   // accepte le code brut ou le JSON {"authorizationCode":"…"} collé
// api.ts
listLibraryItems(s): Promise<{ namespace: string; catalogItemId: string; appName: string }[]>  // https://library-service.live.use1a.on.epicgames.com/library/api/public/items?includeMetadata=true, pagination responseMetadata.nextCursor → &cursor=
getCatalogItems(s, namespace: string, ids: string[]): Promise<Record<string, CatalogItem>>   // https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/{ns}/bulk/items?id=…&includeMainGameDetails=true&country=FR&locale=fr
getPlaytime(s): Promise<Record<string, number>>   // appName → minutes ; .../library/api/public/playtime/account/{accountId}/all (totalTime en s) ; échec → {}
getLatestVersions(s): Promise<Record<string, string>>  // https://launcher-public-service-prod06.ol.epicgames.com/launcher/api/public/assets/Windows?label=Live → appName → buildVersion
epicArt(item: CatalogItem): Game['art']   // keyImages: DieselGameBoxTall→cover, DieselGameBox→hero+header, DieselGameBoxLogo→logo
// provider.ts
loadEpicGames(session: EpicSession | null): Promise<{ games: Game[]; errors: SourceError[]; session: EpicSession | null }>
```
- Filtrage : exclure namespace `ue`, les items dont le catalogue a `mainGameItem` (DLC) ou dont `categories` ne contient pas `games` ; `update` des jeux installés : `available` si `version !== latest[appName]` et `latest` connu, `up-to-date` si égal, `null` si inconnu. `lastPlayed: null`, `achievements: null`. Session absente ou refresh refusé → jeux installés uniquement + erreur `{source:'epic',code:'auth',message:'Reconnecte-toi à Epic pour voir toute ta bibliothèque.'}` et `session: null`.

- [ ] **Step 1: Tests** — `readEpicInstalled(fixture)` → 2 jeux ; dossier absent → `[]` ; `extractAuthCode('{"redirectUrl":"…","authorizationCode":"abc"}')` → `'abc'` ; `listLibraryItems` suit 2 pages et renvoie l'union ; `loadEpicGames` exclut `ue` et le DLC, marque `available` le jeu dont la version diffère ; refresh 400 → erreur `auth` + jeux installés présents ; `ensureFresh` ne rappelle pas le réseau si `expiresAt` > now + 5 min.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: Epic library provider with login and update detection`

---

### Task 6: IGDB + file d'enrichissement

**Files:**
- Create: `src/main/igdb/client.ts`, `src/main/enrich.ts`
- Test: `test/main/igdb.test.ts`, `test/main/enrich.test.ts`, `test/fixtures/igdb/*.json`

**Interfaces:**
- Consumes: `fetchJson`, `RateLimiter`, `getAppDetails` (Task 4)
- Produces:
```ts
// igdb/client.ts — token POST https://id.twitch.tv/oauth2/token?client_id&client_secret&grant_type=client_credentials ; POST https://api.igdb.com/v4/games
class IgdbClient {
  constructor(creds: { clientId: string; clientSecret: string }, limiter?: RateLimiter /* 250 ms */);
  findGame(title: string): Promise<GameMeta & { art: Partial<Game['art']> } | null>
}
// requête : search "<titre nettoyé>"; fields name,aggregated_rating,summary,first_release_date,genres.name,themes.name,game_modes.name,cover.image_id,screenshots.image_id,artworks.image_id,involved_companies.company.name,involved_companies.developer; limit 5;
// choix : titre normalisé égal, sinon premier résultat ; images https://images.igdb.com/igdb/image/upload/t_1080p/{id}.jpg (cover : t_cover_big_2x)
cleanTitle(t: string): string     // retire ™®©, « - Édition … », « Game of the Year Edition », « Definitive Edition »
// enrich.ts
enrichGame(g: Game, deps: { steamDetails: (appId: string) => Promise<GameMeta | null>; igdb: IgdbClient | null }, now?: Date): Promise<Game>
needsEnrichment(g: Game, now?: Date): boolean   // meta null ou fetchedAt > 7 jours
```
- Règles `enrichGame` : Steam → `steamDetails` d'abord ; si pas de `criticScore` ou jeu Epic → IGDB ; `criticScore` Metacritic prioritaire ; genres/tags = union dédupliquée ; art IGDB ne remplit **que** les champs vides ; erreur réseau → jeu renvoyé inchangé.

- [ ] **Step 1: Tests** — `cleanTitle('DARK SOULS™ III - Deluxe Edition')` → `'DARK SOULS III'` ; Steam avec metacritic 89 + IGDB 75 → `criticScore 89, criticSource 'metacritic'` ; Epic sans IGDB → `criticScore` absent ; jeu avec `meta.fetchedAt` il y a 3 jours → `needsEnrichment` false, 8 jours → true ; IGDB HttpError → jeu inchangé.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: IGDB enrichment and critic scores`

---

### Task 7: Stockage, LibraryService, launcher, IPC, preload, démo

**Files:**
- Create: `src/main/storage.ts`, `src/main/library-service.ts`, `src/main/launcher.ts`, `src/main/ipc.ts`, `src/shared/demo.ts`
- Modify: `src/main/index.ts`, `src/preload/index.ts`
- Test: `test/main/library-service.test.ts`, `test/main/launcher.test.ts`, `test/shared/demo.test.ts`

**Interfaces:**
- Consumes: tout ce qui précède.
- Produces:
```ts
// storage.ts — dossier injecté (app.getPath('userData') en prod, tmp en test)
class Storage {
  constructor(dir: string, crypto: { encrypt(s: string): Buffer; decrypt(b: Buffer): string });
  readCache(): Promise<{ games: Game[]; refreshedAt: string | null } | null>; writeCache(c): Promise<void>; clearCache(): Promise<void>;   // cache/library.json
  readUserData(): Promise<UserData>; writeUserData(u: UserData): Promise<void>;                              // user-data.json
  readSecrets(): Promise<Secrets>; writeSecrets(s: Secrets): Promise<void>;                                    // secrets.bin chiffré
}
interface UserData { favorites: string[]; collections: Record<string, string[]>; demo: boolean }   // gameId → collections
interface Secrets { steam?: { apiKey: string; steamId: string; personaName: string }; epic?: EpicSession; igdb?: { clientId: string; clientSecret: string } }
// launcher.ts
launchUrl(g: Game, action: 'play' | 'install' | 'update'): string
// steam: play steam://rungameid/{id} · install steam://install/{id} · update steam://open/downloads
// epic : com.epicgames.launcher://apps/{ns}%3A{catalogItemId}%3A{appName}?action=launch&silent=true · install → action=install · update → action=launch (libellé « Mettre à jour et jouer »)
isSteamRunning(): Promise<boolean>   // win32: `tasklist /FI "IMAGENAME eq steam.exe"` ; ailleurs false
// library-service.ts
class LibraryService extends EventEmitter {   // émet 'changed' (LibrarySnapshot)
  constructor(deps: { storage: Storage; loadSteam: typeof loadSteamGames; loadEpic: typeof loadEpicGames; enrich: typeof enrichGame; igdbFactory: (c) => IgdbClient; steamPath: () => Promise<string | null>; isSteamRunning: () => Promise<boolean>; now?: () => Date });
  snapshot(): Promise<LibrarySnapshot>   // cache immédiat (ou démo)
  refresh(): Promise<LibrarySnapshot>    // charge Steam+Epic en parallèle ; un échec de source garde les jeux en cache de CETTE source ; fusionne favoris/collections ; écrit le cache ; lance l'enrichissement en arrière-plan (émet 'changed' tous les 10 jeux enrichis)
  details(id: string): Promise<GameDetails>   // Steam : achievements + news à la demande ; met à jour achievements du Game
  refreshUpdateStates(): Promise<void>        // relit seulement les ACF (appelé par watchSteamApps)
}
// demo.ts
DEMO_GAMES: Game[]; demoDetails(id: string): GameDetails   // ~30 jeux, appids Steam réels ; 6 marqués Epic (images Steam CDN, ids epic factices) ; 3 updates (available, downloading 40 %, paused) ; dates relatives à 2026-11-28
```
- `ipc.ts` relie chaque méthode de `SteammmApi` à un canal `steammm:<nom>` ; `epicLogin()` ouvre une `BrowserWindow` sur `EPIC_LOGIN_URL`, intercepte la navigation vers `/id/api/redirect`, lit le JSON de la page et en extrait `authorizationCode` ; la fenêtre fermée sans code → rejette avec « Connexion annulée ». Le preload expose `window.steammm` (contextBridge).
- `index.ts` : au démarrage `snapshot()` puis `refresh()` ; `watchSteamApps` → `refreshUpdateStates` ; rafraîchit `steamRunning` toutes les 10 s.

- [ ] **Step 1: Tests LibraryService** (dépendances factices, Storage sur dossier tmp, crypto identité) — (a) cache présent → `snapshot()` le renvoie sans appeler les fournisseurs ; (b) **hors ligne** : `loadSteam` rejette `HttpError(0)` → `refresh()` garde les jeux Steam du cache et ajoute `{source:'steam',code:'network'}` ; (c) **Epic expiré** : `loadEpic` renvoie installés + erreur `auth` + `session:null` → jeux Steam intacts, secrets Epic effacés ; (d) favoris/collections de `user-data.json` appliqués après refresh ; (e) `clearCache()` laisse `user-data.json` intact ; (f) mode démo → `snapshot().games === DEMO_GAMES` et `demo: true`.
- [ ] **Step 2: Tests launcher** — `launchUrl(epicGame,'install')` = `com.epicgames.launcher://apps/ns%3Acat%3Aapp?action=install` ; `launchUrl(steamGame,'play')` = `steam://rungameid/367520`.
- [ ] **Step 3: Test démo** — `DEMO_GAMES` a des ids uniques, au moins 1 jeu de chaque statut de mise à jour, au moins 1 non installé, au moins 1 Epic.
- [ ] **Step 4:** FAIL → **Step 5:** implémenter → **Step 6:** PASS + `npm run typecheck`.
- [ ] **Step 7: Commit** `feat: library service, storage, launcher and IPC`

---

### Task 8: Pont du rendu, thème et coquille de l'appli

**Files:**
- Create: `src/renderer/bridge.ts`, `src/renderer/hooks.ts`, `src/renderer/components/{TopBar,WindowControls,SearchPalette,PlatformBadge,Chip}.tsx`
- Modify: `src/renderer/App.tsx`, `src/renderer/styles.css`, `src/renderer/main.tsx`
- Test: `test/renderer/search-palette.test.tsx`

**Interfaces:**
- Consumes: `SteammmApi`, `DEMO_GAMES`, `demoDetails`, `searchGames`
- Produces:
```ts
api: SteammmApi        // bridge.ts : window.steammm sinon implémentation démo en mémoire (actions = console.info + toast)
useLibrary(): { data?: LibrarySnapshot; isLoading: boolean }   // + abonnement onLibraryChanged → setQueryData
useGameDetails(id: string); useSettings(); useAction(): { play(id), install(id), update(id) }
useToast(): (msg: string) => void
```
- Routes : `/` Accueil, `/library` Bibliothèque, `/game/:id` Fiche, `/stats` Stats, `/settings` Réglages. Transitions de page Framer Motion (`AnimatePresence`, fondu + 8 px, 200 ms).
- Thème (variables CSS dans `styles.css`) : `--bg #07080c`, `--surface #12141b`, `--surface-2 #1a1d26`, `--border rgba(255,255,255,.08)`, `--text #f4f5f7`, `--muted #8b90a0`, `--accent #f5c542` (texte sur accent `#14110a`), `--recent #3ddc84`, `--steam #66c0f4`, `--epic #e8e8e8`. Rayons 14–22 px ; police titres `Manrope` 800, texte `Inter` (embarquées via `@fontsource`, pas de CDN).
- TopBar : zone de glisser (`-webkit-app-region: drag`), retour, onglets pilules « Bibliothèque » / « Stats », champ « Rechercher parmi tes N jeux » avec `Ctrl K`, icône téléchargements (compteur, Task 13), Actualiser (tourne pendant `refreshing`), Réglages, `WindowControls`.
- SearchPalette : `Ctrl+K` ouvre, résultats instantanés (jaquette + titre + badge), ↑/↓/Entrée ouvre la fiche, Échap ferme.
- Bandeau d'erreurs : chaque `SourceError` affichée sous la TopBar avec lien vers Réglages.

- [ ] **Step 1: Test** (jsdom + Testing Library, pont démo) — `Ctrl+K` ouvre la palette ; taper « hollow » affiche « Hollow Knight » ; `Entrée` navigue vers `/game/steam:367520`.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS.
- [ ] **Step 5: Vérifier** `npm run dev:web` démarre sans erreur console. **Commit** `feat: app shell, theme and search palette`

---

### Task 9: Images avec repli + jaquettes

**Files:**
- Create: `src/renderer/components/ArtImage.tsx`, `src/renderer/components/GameCover.tsx`
- Test: `test/renderer/art-image.test.tsx`

**Interfaces:**
- Produces:
```tsx
<ArtImage srcs={(string|undefined)[]} alt fallback={ReactNode} className />   // essaie chaque src au onError ; fondu à l'apparition ; loading="lazy"
<GameCover game={Game} onOpen onAction />   // ratio 2:3 ; titre + « ● Joué hier · 40,1 h » (point vert si isRecentlyPlayed) ; badge plateforme ; badge « Mise à jour » ; non installé = image désaturée 30 % + icône téléchargement au survol ; survol = scale 1.03 + bouton rond Jouer/Installer/Mettre à jour
```
- Chaînes : jaquette `[cover, header]` puis repli dégradé (couleur dérivée du hash du titre) + titre ; logo `[logo]` puis repli = titre en `Manrope` 800 ; hero `[hero, header, screenshots[0]]`.

- [ ] **Step 1: Test** — `fireEvent.error` sur le 1er `<img>` → le `src` devient le 2ᵉ ; erreur sur tous → le `fallback` est rendu ; `GameCover` d'un jeu `update.status='available'` affiche « Mise à jour ».
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: resilient artwork and game covers`

---

### Task 10: Accueil

**Files:**
- Create: `src/renderer/pages/Home.tsx`, `src/renderer/components/Hero.tsx`
- Test: `test/renderer/home.test.tsx`

**Interfaces:**
- Produces: `<Hero game variant="home" | "detail" />` (réutilisé Task 12).
- Hero accueil : jeu au `lastPlayed` le plus récent ; image plein cadre avec dégradé bas+gauche vers `--bg`, léger parallaxe au défilement ; étiquette « ● REPRENDRE · JOUÉ AUJOURD'HUI » (texte = `formatLastPlayed` en majuscules) ; logo ; « 40,1 h au total · Installé · [badge] » ; boutons « ▶ Jouer » (accent) ou « Installer », « Fiche du jeu », menu options.
- Rangées défilantes horizontales (cartes paysage `header`, apparition en cascade 40 ms) : « Reprendre » (8 plus récents hors hero) avec lien « Tous les N jeux → » ; « Mises à jour disponibles » (si > 0) ; « Mieux notés, jamais lancés » (`criticScore` ≥ 80 et `playtimeMinutes` = 0) ; « Installés ».
- Bibliothèque vide + pas configuré → carte d'accueil « Connecte Steam ou essaie le mode démo » → Réglages.

- [ ] **Step 1: Test** (pont démo) — le hero montre le jeu démo le plus récent ; la rangée « Reprendre » ne le répète pas ; clic « Fiche du jeu » → `/game/<id>`.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: home page`

---

### Task 11: Bibliothèque

**Files:**
- Create: `src/renderer/pages/Library.tsx`, `src/renderer/components/GameMenu.tsx`
- Test: `test/renderer/library.test.tsx`

**Interfaces:**
- Consumes: `filterGames`, `sortGames`, `autoCategories`, `hasUpdate`, `GameCover`, `api.setFavorite`, `api.setCollections`
- En-tête « Ta bibliothèque » + « N jeux · triés par <libellé> ». Libellés de tri : Récemment joué, Temps de jeu, Nom, Note de la critique, Année de sortie, Progression des succès.
- Puces : Tous · Installés · Steam · Epic · Favoris · Mises à jour (N, seulement si N>0) │ catégories auto │ collections perso. Filtre et tri persistés dans `localStorage` (try/catch).
- Grille responsive (colonnes = largeur / 200 px), **virtualisée par rangées** avec `@tanstack/react-virtual` ; animation d'apparition seulement pour les 30 premières cartes.
- `GameMenu` (clic droit ou « ⋯ ») : Ouvrir la fiche, Favori ★, Ajouter à une collection (liste + « Nouvelle collection… »), Ouvrir le dossier (si installé), Voir sur la boutique.

- [ ] **Step 1: Test** — clic « Epic » → seuls les jeux Epic ; tri « Note de la critique » → premier = meilleure note ; ajouter un jeu à « À finir » via le menu crée la puce « À finir » ; avec 2 000 jeux générés, moins de 200 `GameCover` dans le DOM.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: library grid with filters, sorting and collections`

---

### Task 12: Fiche de jeu

**Files:**
- Create: `src/renderer/pages/GameDetail.tsx`, `src/renderer/components/{StatTiles,AchievementRing,Carousel}.tsx`
- Test: `test/renderer/game-detail.test.tsx`

**Interfaces:**
- Consumes: `useGameDetails`, `Hero variant="detail"`, `useAction`
- Bandeau « Steam n'est pas lancé — Jouer le démarre » + bouton « Lancer Steam » quand `!steamRunning` et jeu Steam.
- Sous le logo : « genre · studio · année ». Bouton principal selon l'état : Jouer / Installer / Mettre à jour (Steam) / Mettre à jour et jouer (Epic) ; bouton options = `GameMenu`.
- `StatTiles` : DERNIÈRE SESSION · TEMPS DE JEU · SUCCÈS `16/52` + barre · NOTE CRITIQUE `87` + source au survol (`—` si inconnu).
- Liens (Steam) : Boutique ↗, DLC ↗, Communauté ↗, Discussions ↗, Guides ↗ (`https://steamcommunity.com/app/{id}/…`) ; Epic : Boutique ↗.
- Section « À propos » (description, tags en puces) + `Carousel` des captures (flèches, glisser, clic = plein écran avec ←/→/Échap).
- Colonne « Actus » (Steam) : filtres Toutes / Actus / Mises à jour, cartes avec date relative. Colonne « Succès » : `AchievementRing` (anneau SVG animé, « 16 sur 52 », « 30 % · 36 à débloquer »), derniers débloqués, bouton « Tous les 52 » → liste débloqués / verrouillés. Epic : sections Actus et Succès remplacées par une note discrète « Non disponible pour les jeux Epic ».

- [ ] **Step 1: Test** — jeu démo Steam : tuile Succès « 16/52 » ; jeu démo Epic : tuile Succès « — » et pas de section Actus ; jeu non installé → bouton « Installer » qui appelle `api.install(id)`.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: game detail page`

---

### Task 13: Gestion des mises à jour

**Files:**
- Create: `src/renderer/components/UpdatesPanel.tsx`
- Modify: `src/renderer/components/TopBar.tsx`
- Test: `test/renderer/updates-panel.test.tsx`

**Interfaces:**
- Consumes: `hasUpdate`, `formatBytes`, `api.update`, `api.openSteamDownloads`
- Icône téléchargement de la TopBar : pastille avec le nombre de jeux `hasUpdate` ; clic → panneau (popover animé) en deux groupes : « En cours » (downloading/paused/queued, barre de progression `bytesDone/bytesTotal` + « 4,2 Go / 10,5 Go » pour Steam, libellé « En pause » / « En file d'attente ») et « Disponibles » (bouton « Mettre à jour » par jeu). Pied : « Ouvrir les téléchargements Steam ». Vide → « Tous tes jeux sont à jour ✓ ».
- Les états se rafraîchissent en direct via `onLibraryChanged` (alimenté par `watchSteamApps`).

- [ ] **Step 1: Test** (pont démo) — pastille = 3 ; le jeu « downloading » affiche une barre à 40 % ; clic « Mettre à jour » sur le jeu « available » appelle `api.update(id)`.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: game updates panel`

---

### Task 14: Stats

**Files:**
- Create: `src/renderer/pages/Stats.tsx`
- Test: `test/renderer/stats.test.tsx`

**Interfaces:**
- Consumes: `libraryStats`
- Cartes chiffres : Jeux · Heures jouées · Installés (%) · Succès débloqués (x / y, sur les jeux chargés).
- Graphiques Recharts (thème sombre, couleurs `--steam`/`--epic` pour les plateformes, palette dérivée de `--accent` pour le reste, infobulles FR, animations d'entrée) : anneau heures par plateforme ; barres horizontales heures par genre ; top 10 jeux (barres avec mini-jaquette) ; colonnes jeux par année de dernière session ; nuage de points note critique vs heures (clic → fiche).

- [ ] **Step 1: Test** — la carte « Jeux » affiche `DEMO_GAMES.length` ; le top 10 commence par le jeu démo le plus joué.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: stats page`

---

### Task 15: Réglages et premier lancement

**Files:**
- Create: `src/renderer/pages/Settings.tsx`
- Modify: `src/renderer/App.tsx` (redirection vers `/settings?welcome=1` si rien n'est configuré et pas de démo)
- Test: `test/renderer/settings.test.tsx`

**Interfaces:**
- Consumes: `useSettings`, `api.saveSteam`, `api.epicLogin`, `api.epicLoginWithCode`, `api.saveIgdb`, `api.setDemo`, `api.clearCache`, `api.epicLogout`
- Trois cartes numérotées (mode bienvenue = assistant pas à pas, sinon page normale) :
  1. **Steam** — champs « Profil Steam (lien ou SteamID) » (pré-rempli par `detectLocalSteamId` si dispo) et « Clé API » ; aide : lien `https://steamcommunity.com/dev/apikey` + « Mets “Détails du jeu” en public dans tes paramètres de confidentialité Steam » ; affiche le pseudo une fois validé.
  2. **Epic** (facultatif) — bouton « Se connecter à Epic » (fenêtre de connexion) ; repli « Coller le code » (champ qui accepte le code ou le JSON) ; connecté → « Connecté en tant que X » + Se déconnecter.
  3. **Notes de la critique** (facultatif) — Client ID + Client Secret Twitch, lien `https://dev.twitch.tv/console/apps`.
  - Bas de page : interrupteur « Mode démo », « Vider le cache » (confirmation ; précise que favoris et collections sont conservés).
- Erreurs affichées sous le champ concerné (clé refusée, profil introuvable).

- [ ] **Step 1: Test** — soumettre Steam appelle `api.saveSteam({apiKey, profile})` ; une rejection « bad-key » affiche « Clé API refusée par Steam » ; coller `{"authorizationCode":"abc"}` appelle `api.epicLoginWithCode` avec ce texte.
- [ ] **Step 2:** FAIL → **Step 3:** implémenter → **Step 4:** PASS. **Commit** `feat: settings and onboarding`

---

### Task 16: Vérification visuelle, build Windows, README

**Files:**
- Create: `scripts/screenshots.mjs`, `electron-builder.yml`, `.github/workflows/build-windows.yml`, `README.md`

**Interfaces:**
- `scripts/screenshots.mjs` : lance `vite preview` de `vite.web.config.ts`, ouvre Chromium (Playwright pré-installé, `require('playwright')`), viewport 1440×900, capture `/`, `/library`, `/game/steam:1030300`, `/stats`, `/settings`, panneau MAJ ouvert → `screenshots/*.png` (non commités) ; échoue si une erreur console apparaît.
- `electron-builder.yml` : appId `com.steammm.app`, productName `Steammm`, cible `nsis` (x64), icône générée simple.
- Workflow : `on: push` (branches `claude/**`, `main`) + `workflow_dispatch` ; `windows-latest`, Node 22, `npm ci`, `npm test`, `npm run build:win`, `actions/upload-artifact` du `.exe`.
- README (FR) : installation, `npm run dev`, création de la clé Steam, connexion Epic, IGDB, et **checklist de test sous Windows** : jeux Steam installés détectés · Jouer lance un jeu Steam · Installer ouvre Steam sur le bon jeu · connexion Epic réussie · jeux Epic non installés visibles · Installer/Jouer Epic · badge MAJ Steam apparaît pendant une MAJ et la barre avance · MAJ Epic détectée.

- [ ] **Step 1:** `npm test && npm run typecheck && npm run build` → tout vert.
- [ ] **Step 2:** `node scripts/screenshots.mjs` → 6 captures, 0 erreur console ; relire chaque capture (hero, grille, fiche, stats, réglages, panneau) par rapport aux captures de référence de l'utilisateur et corriger les écarts visibles (alignements, contrastes, débordements).
- [ ] **Step 3: Commit** `chore: screenshots script, Windows build and README` puis push et vérifier que le workflow Windows produit l'artefact `.exe`.
