# Profil d'un ami Steam — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Exécution native décidée par l'utilisateur (« ne t'arrête pas avant d'avoir fini »).

**Goal :** page `/friend/:steamId` avec identité, présence, stats solo + comparées, jeux, genres, succès, amis en commun.

**Architecture :** `FriendsService.profile()` (rapide) et `profileExtras()` (genres boutique + succès, lents, en cache) dans le processus principal ; calcul des statistiques en logique pure (`src/shared/friend-profile.ts`) côté rendu, avec la bibliothèque de l'utilisateur.

**Spec :** `docs/superpowers/specs/2026-11-29-friend-profile-design.md`

## Global Constraints

- ≤ 15 appels boutique et ≤ 8 jeux de succès par profil ; genres en cache disque, succès 30 min.
- Pas de `realname`. Inconnu = « — ». Profil privé : jamais de 0.
- Clé Steam jamais côté rendu. Interface en français, deux thèmes.

## Review Focus

1. Profil privé (jeux `'private'`) : page sans stats chiffrées fausses, en-tête + amis en commun.
2. Sa liste d'amis privée : section amis en commun « Liste d'amis privée ».
3. `steamId` inconnu ou mal formé : « Profil introuvable », aucun appel.
4. Aucun jeu en commun : affinité 0 %, blocs « Aucun jeu en commun ».
5. Extras en échec réseau : blocs « — », le reste de la page reste affiché.

## Interfaces (`src/shared/types.ts`)

```ts
interface FriendOwnedGame { appId: string; name: string; playtimeMinutes: number; lastPlayed: string | null }
interface FriendProfile {
  presence: FriendPresence; avatarFull?: string; createdAt?: string; country?: string; friendSince?: string;
  level: number | null; badges: number | null; xp: number | null;
  recent: { appId: string; name: string; minutes2Weeks: number; playtimeMinutes: number }[] | 'private';
  games: FriendOwnedGame[] | 'private';
  commonFriends: FriendPresence[] | 'private';
}
interface FriendProfileExtras { genres: Record<string, string[]>; achievements: Record<string, { unlocked: number; total: number } | null> }
SteammmApi.getFriendProfile(steamId: string): Promise<FriendProfile | null>
SteammmApi.getFriendProfileExtras(steamId: string, myAppIds: string[]): Promise<FriendProfileExtras>
```

## Tasks

1. **API Steam** (`src/main/steam/friends-api.ts`) : `getSteamLevel`, `getBadges` (→ `{ count, xp }`), `getRecentlyPlayed` (`'private'` si pas de `games`), `getStoreGenres(appId)` (limiteur partagé `storeLimiter` exporté de `api.ts`, `filters=genres`, `l=french`) ; `RawSummary` + `timecreated`, `loccountrycode`, `avatarfull` ; `getFriendList` garde `since`. Tests avec `fetch` simulé.
2. **Service** : cache des jeux avec nom ; `friendSince` gardé ; `profile()` (rechargement des jeux si > 1 h ou sans noms, amis en commun = intersection des listes) ; `profileExtras()` (top 15 hors `myAppIds` pour les genres, cache disque `store-genres.json` via deps `readGenres`/`writeGenres` ; top 8 pour les succès via `achievementsOf`). Démo : `demoFriendProfile(id)`, `demoFriendProfileExtras(id)`. IPC/preload/pont web (validation `/^\d{17}$|^demo-/`). Tests (horloge factice, appels comptés, privé, inconnu).
3. **Stats pures** (`src/shared/friend-profile.ts`) : `buildProfileStats(profile, extras, myGames: Game[]) → ProfileStats` (toutes les stats §5.2, valeurs exactes de la spec : tranches, seuils d'affinité 30 / 10 %, règles du style de joueur, tops 10 / 12). Tests par stat.
4. **Page** (`src/renderer/pages/FriendProfile.tsx`, route `/friend/:steamId`, `friendPath(id)` dans `hooks.ts`) + liens : ligne de la liste Amis (bouton sur la ligne, le jeu garde son propre clic), lignes d'amis de `FriendsSection`. Tests jsdom (démo Karim : tuiles, sections, privé Tom, introuvable).
5. **Vérif** : `npm test`, typecheck, build, QA (pas « profil d'ami »), captures dans les deux thèmes, relecture d'un agent neuf, version 0.3.47, PASSATION, tag + release vérifiée.
