# Profil d'un ami Steam — conception

Date : 2026-11-29 · Version de départ : 0.3.46 · Suite de `2026-11-29-friends-design.md`

## 1. Intention

Toujours par curiosité : un clic sur un ami ouvre **une vraie page de profil**, « bien remplie ».
On y trouve son identité, s'il est connecté, sa dernière connexion, ses jeux et un **maximum de statistiques**.
Ces statistiques sont de deux sortes, mélangées (« combo ») : **sur lui seul** et **par rapport à moi**.
La page montre aussi les **amis en commun**.

L'utilisateur a validé l'approche 1 et demandé de tout faire d'un trait, jusqu'à la publication.

## 2. Objectifs / non-objectifs / anti-objectifs

**Objectifs**
- Page `/friend/:steamId`, ouverte depuis :
  - une ligne de la liste Amis (barre du haut) ;
  - une ligne d'ami de la section « Tes amis » de la fiche.
- Identité, présence, statistiques solo et comparées, jeux, succès, genres, amis en commun.

**Non-objectifs**
- Amis Epic.
- Messagerie, rejoindre une partie.
- Profil d'un joueur qui n'est pas ami.
- Historique de présence dans le temps.

**Anti-objectifs**
- Une page vide ou bloquée pendant le chargement : l'identité s'affiche tout de suite et les blocs lents se remplissent ensuite.
- Des dizaines d'appels Steam par profil.
- Un faux « 0 » pour un profil privé.

## 3. Contraintes (en plus de la conception « Amis »)

- Endpoints :
  - `IPlayerService/GetSteamLevel/v1` ;
  - `IPlayerService/GetBadges/v1` (badges, XP) ;
  - `IPlayerService/GetRecentlyPlayedGames/v1` ;
  - `ISteamUser/GetFriendList/v1` de l'ami (amis en commun ; 401 = liste privée) ;
  - `GetPlayerSummaries` (`timecreated`, `loccountrycode`).
- **Genres :** viennent de la boutique (`appdetails?filters=genres`), limitée à 1 appel / 1,6 s. On partage le limiteur de `steam/api.ts`.
- **Succès :** un appel par jeu.
- **Volume par profil :**
  - ~6 appels rapides ;
  - au plus **15** appels boutique (genres de ses jeux les plus joués que l'utilisateur n'a pas) ;
  - au plus **8** jeux de succès (ses 8 jeux les plus joués).
  - Les genres sont mis en cache sur disque (`cache/store-genres.json`), les succès réutilisent le cache de 30 min.
- Le pseudo réel (`realname`) n'est **pas** affiché (pas utile, données perso).

## 4. Approches

1. **Chargé à l'ouverture, avec limites (choisie)** : deux temps.
   - Profil rapide : identité, niveau, badges, récents, jeux, amis en commun.
   - Extras lents : genres et succès, en arrière-plan.
2. Version économe : genres et succès seulement sur les jeux en commun. Écartée, car le portrait serait faussé.
3. Tout scanner : succès et genres de tous ses jeux. Écartée : des centaines d'appels.

## 5. Ce qui est décidé

### 5.1 Données (processus principal, `FriendsService`)

- `profile(steamId)` → `FriendProfile` (rapide) :
  - présence + `timecreated`, `country`, `friendSince` ;
  - `level`, `badges`, `xp` ;
  - `recent` (jeux des 2 semaines : appId, name, minutes 2 sem., total) ;
  - `games` (tous ses jeux avec **nom**, heures, dernière session) ou `'private'` ;
    - le cache des jeux des amis garde désormais le nom ;
    - si l'entrée en cache date de plus d'1 h ou n'a pas les noms, elle est rechargée ;
  - `commonFriends` (présences des amis en commun) ou `'private'`.
- `profileExtras(steamId, myAppIds)` → `{ genres: Record<appId, string[]>, achievements: Record<appId, {unlocked,total}|null> }`, à partir de :
  - ses 15 jeux les plus joués absents de `myAppIds` (genres, boutique, cache disque) ;
  - ses 8 jeux les plus joués (succès).
  - Les genres des jeux qu'il partage avec l'utilisateur sont pris dans la bibliothèque, côté rendu.
- Steam ne permet pas qu'un ami de la liste soit « non ami ». Un `steamId` hors de la liste de l'utilisateur → `null`, et la page affiche « Profil introuvable ».
- Mode démo : profils factices pour les 7 amis démo (Tom = profil privé).

### 5.2 Statistiques (logique pure, `src/shared/friend-profile.ts`, calcul côté rendu avec la bibliothèque)

**Lui seul**
- Heures totales.
- Nombre de jeux, jeux lancés, part de jeux jamais lancés.
- Moyenne d'heures par jeu lancé.
- Jeu le plus joué.
- Heures des 2 dernières semaines.
- Jeu le plus récent (dernière session).
- Top 10 de ses jeux par heures (barres).
- Genres préférés pondérés par les heures, sur les jeux dont le genre est connu.
- Répartition de ses heures : < 1 h, 1–10 h, 10–50 h, 50–100 h, 100 h+ (nombre de jeux par tranche).
- Profil :
  - niveau, badges, XP ;
  - ancienneté du compte (« Membre depuis 2014 · 12 ans ») ;
  - pays ;
  - amis depuis.
- Succès sur ses jeux les plus joués : débloqués / total, taux moyen, jeux à 100 %.
- Style de joueur (*mon choix*), étiquette amusante tirée de règles simples :
  - « Fidèle » si son top 1 fait > 40 % des heures ;
  - « Collectionneur » si > 40 % de jeux jamais lancés ;
  - « Explorateur » si ≥ 25 jeux lancés ;
  - « Chasseur de succès » si taux moyen ≥ 60 % ;
  - sinon « Joueur polyvalent ».

**Par rapport à toi**
- Jeux en commun : nombre, part de sa bibliothèque, part de la tienne.
- Heures totales toi / lui (barre double) et rapport (« il joue 2,3× plus que toi »).
- Affinité de bibliothèque en % (indice de Jaccard sur les jeux possédés), avec une phrase (« Goûts très proches » ≥ 30 %, « Quelques points communs » ≥ 10 %, sinon « Goûts différents »).
- Jeux en commun : tableau toi vs lui (heures côte à côte, qui mène), trié par heures cumulées ; compteur « il mène sur N jeux, toi sur M ».
- Jeux communs où il a joué et pas toi : ses conseils.
- **Il a, pas toi** : ses jeux joués que tu n'as pas, par heures (top 12).
- **Toi, pas lui** : tes jeux Steam les plus joués qu'il n'a pas (top 12), à lui faire découvrir.
- Genres en commun : les genres présents dans vos deux tops 5.
- Succès comparés sur les jeux communs dont les deux taux sont connus.

### 5.3 Page (`src/renderer/pages/FriendProfile.tsx`)

- **En-tête :**
  - grand avatar (avatarfull), pseudo, pastille d'état (En jeu · jeu / En ligne / Absent / Hors ligne · vu il y a…) ;
  - puces : niveau, pays, membre depuis, amis depuis ;
  - étiquette « Style de joueur » ;
  - bouton Retour (comme la fiche).
- **Tuiles de chiffres** (6) : heures totales, jeux, jeux en commun, affinité %, heures 2 semaines, succès moyens.
- **Sections** (cartes, dans cet ordre) :
  1. Vous deux : comparaison des heures, affinité, genres communs, qui mène.
  2. Ses jeux les plus joués (top 10 en barres, jaquettes).
  3. Joué récemment.
  4. Ses genres (barres, pondérés).
  5. Répartition de ses heures (tranches).
  6. Succès (ses jeux les plus joués).
  7. Jeux en commun (tableau toi vs lui, « Voir tout » au-delà de 10).
  8. Il a, pas toi.
  9. Toi, pas lui.
  10. Amis en commun (avatars + état ; clic = leur profil).
- Les blocs qui attendent les extras affichent « Chargement… ».
- Profil privé : en-tête + « Profil privé : Steam ne partage pas ses jeux. » + amis en commun si dispo.
- Jeux possédés par l'utilisateur : jaquette cliquable vers sa fiche.
- Mêmes composants visuels que la fiche et Stats ; les deux thèmes.

## 6. Laissé au constructeur

- Noms internes, format des caches.
- Graphiques en barres simples (CSS) ou Recharts, selon ce qui est le plus sobre.
- Tests unitaires de chaque statistique, de l'API, du service, et rendu de la page en démo.
- Version 0.3.47, `PASSATION.md`, release.
