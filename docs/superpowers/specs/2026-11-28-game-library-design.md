# Bibliothèque de jeux unifiée (Steam + Epic) — Design

Date : 2026-11-28
Statut : en attente d'approbation

**Usage : personnel uniquement** (l'appli n'est pas destinée à être partagée).

## 1. Intention

L'utilisateur a des jeux sur **Steam** et sur **Epic Games Store** et veut **une seule
application** pour voir toute sa collection d'un coup, au lieu de jongler entre deux
launchers. L'inspiration est une vidéo (Benjamin Code) montrant un client de bibliothèque
redessiné : sombre, moderne, très visuel, fluide, où chaque fiche de jeu est « très
remplie » (grandes images, stats, succès, actus).

Ce qui compte pour lui, dans ses mots :
- « vraiment très moderne », « très fluide », « je vois vraiment tous les jeux, ça donne envie »
- les images des jeux récupérées depuis Internet
- la **note de la critique** de chaque jeu
- **quand** il a joué pour la dernière fois et **où il en est** dans la progression
- « plein de détails avec de beaux graphiques »
- un **classement / tri** et des **catégories**
- pouvoir **installer** un jeu possédé mais pas installé (et le lancer)
- pouvoir **gérer les mises à jour des jeux** (voir lesquels en ont une, la lancer)

Plateforme : **Windows uniquement**. Launchers : **Steam et Epic uniquement**.

## 2. Objectifs

1. Bibliothèque unifiée Steam + Epic (jeux installés **et** non installés).
2. Accueil avec grande bannière « Reprendre » (dernier jeu joué) + rangée de jeux récents.
3. Grille de jaquettes avec dernière session et heures jouées, filtres par catégorie,
   tri, recherche instantanée (raccourci Ctrl+K).
4. Fiche de jeu riche : bannière plein écran + logo, barre de stats (dernière session,
   temps de jeu, succès x/y avec barre, note critique), captures d'écran en carrousel,
   description, genres, actus (Steam), anneau de progression des succès + derniers débloqués.
5. Boutons **Jouer** / **Installer** / **Mettre à jour** qui délèguent au launcher concerné.
5b. Gestion des mises à jour de jeux (voir §7.6).
6. Page **Stats** avec graphiques : heures par plateforme, par genre, top jeux, activité
   par année (date de dernière session), répartition installé / non installé, taux de
   complétion des succès.
7. Animations fluides (transitions de page, survol des jaquettes, apparition progressive),
   défilement à 60 fps même avec plusieurs centaines de jeux.

## 3. Non-objectifs (v1)

- Télécharger / installer / mettre à jour nous-mêmes les fichiers d'un jeu : on **ouvre** le
  launcher officiel sur la bonne action, c'est lui qui télécharge.
- ~~Mise à jour automatique de l'appli elle-même~~ : ajoutée le 2026-11-28 à la demande de
  l'utilisateur, voir §7.8.
- Import des collections Steam existantes.
- Liste d'amis, chat, social, boutique intégrée (les liens « Boutique » ouvrent le site).
- Sauvegardes cloud (affichées dans la vidéo, mais pas accessibles par API : on ne les
  affiche pas).
- Succès Epic et actus Epic (pas d'API exploitable de façon fiable → on affiche « — »).
- Autres plateformes (GOG, Xbox, Ubisoft, EA), macOS, Linux.
- Synchronisation multi-appareils, comptes utilisateurs, serveur en ligne.

## 4. Anti-objectifs (échec même si « ça marche »)

- Une interface qui saccade, des images qui clignotent ou se rechargent à chaque visite.
- Devoir attendre le réseau pour voir sa bibliothèque : l'appli s'ouvre **instantanément**
  sur les données en cache, puis se met à jour en arrière-plan.
- Des clés API ou jetons stockés en clair ou envoyés ailleurs qu'au service concerné.
- Des données fausses affichées sans le dire (ex. un « 0 h » Epic qui veut en fait dire
  « inconnu ») : une donnée manquante s'affiche comme manquante.
- Un rendu qui copie l'identité visuelle de Steam ou Epic (logos, nom) : c'est l'appli de
  l'utilisateur, avec son propre style ; les logos de plateforme ne servent que de petits
  badges d'origine.

## 5. Contraintes

- **Développement dans le cloud (Linux)**, utilisation sous **Windows** : tout ce qui touche
  au système Windows (registre, chemins, protocoles `steam://`) doit être isolé derrière
  une interface et testable avec des données simulées.
- **Mode démo** obligatoire : l'appli fonctionne sans aucune clé, avec un jeu de données
  d'exemple, pour pouvoir développer et vérifier l'interface ici.
- Les identifiants sont ceux **de l'utilisateur** (sa clé Steam, son compte Epic, ses
  identifiants Twitch/IGDB), saisis dans l'écran Réglages, chiffrés avec `safeStorage`
  d'Electron. Aucun secret de l'utilisateur dans le dépôt.
- **Exception assumée** : l'identifiant client public du launcher Epic (celui que
  Legendary et Heroic intègrent dans leur code source) est intégré dans le code, dans un
  seul fichier de config. L'utilisateur a accepté ce choix en connaissance de cause
  (contraire aux conditions d'Epic, risque faible, usage personnel uniquement).
- Les appels réseau se font depuis le processus principal (Node), jamais depuis le rendu
  (pas de CORS, pas de clé exposée au front).
- Respect des limites de débit : Steam store `appdetails` ≈ 200 requêtes / 5 min, IGDB
  4 req/s. Enrichissement progressif en file d'attente + cache.

## 6. Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| **A. Electron + React** (retenue) | Rendu exact visé, écosystème énorme, accès Node au disque et au registre, testable ici dans Chromium, facile à faire évoluer | Appli lourde (~150 Mo), plus de RAM |
| B. Tauri (Rust + React) | ~10 Mo, démarrage rapide | Backend Rust plus dur à modifier, build Windows plus pénible, même rendu final |
| C. Serveur local + navigateur | Le plus simple | Pas une vraie appli, Chrome demande confirmation à chaque `steam://`, casse la fluidité |

**Choix de l'utilisateur : A (Electron).**

## 7. Architecture

```
┌─────────────── Processus principal (Node) ───────────────┐
│  providers/steam   providers/epic   enrich/igdb          │
│        │                 │               │               │
│        └──────► library service (fusion, cache) ◄────────┘
│                         │   settings (safeStorage)       │
│                         │   launcher (steam://, epic://) │
└─────────────── IPC typé (preload, contextBridge) ────────┘
                          │
┌─────────────── Rendu (React) ────────────────────────────┐
│  Accueil · Bibliothèque · Fiche jeu · Stats · Réglages    │
└───────────────────────────────────────────────────────────┘
```

Pile (choix du constructeur, proposés) : Electron + electron-vite, React + TypeScript,
Tailwind CSS, Framer Motion (animations), Recharts (graphiques), TanStack Query
(cache côté rendu), virtualisation de grille si > 200 jeux, electron-builder (installeur
NSIS Windows).

### 7.1 Modèle de données unifié

```ts
type Platform = 'steam' | 'epic';

interface Game {
  id: string;                 // "steam:1030300" | "epic:<appName>"
  platform: Platform;
  platformId: string;         // appid Steam ou appName Epic
  title: string;
  installed: boolean;
  installPath?: string;
  sizeOnDisk?: number;
  playtimeMinutes: number | null;   // null = inconnu
  lastPlayed: string | null;        // ISO, null = jamais / inconnu
  achievements?: { unlocked: number; total: number; recent: Achievement[] } | null;
  art: { hero?: string; logo?: string; cover?: string; header?: string };
  meta?: {
    description?: string; genres: string[]; tags: string[];
    developer?: string; publisher?: string; releaseYear?: number;
    criticScore?: number;           // 0-100
    criticSource?: 'metacritic' | 'igdb';
    screenshots: string[];
  };
  collections: string[];            // catégories perso de l'utilisateur
  favorite: boolean;
  update: UpdateState | null;       // null = inconnu / non installé
}

interface UpdateState {
  status: 'up-to-date' | 'available' | 'queued' | 'downloading' | 'paused';
  bytesDone?: number; bytesTotal?: number;   // Steam uniquement
}
```

Si un même jeu existe sur les deux plateformes, il apparaît **deux fois** avec son badge
(v1 : pas de fusion ; à reconsidérer plus tard).

### 7.2 Source Steam

- Identité : l'utilisateur saisit son SteamID64 **ou** son URL de profil
  (`ISteamUser/ResolveVanityURL`). Proposer aussi la détection du compte local
  (`config/loginusers.vdf`).
- Jeux possédés + temps de jeu + dernière session : `IPlayerService/GetOwnedGames`
  (`include_appinfo=1`, `include_played_free_games=1`, champ `rtime_last_played`).
  Nécessite profil avec « Détails du jeu » public.
- Installés : chemin Steam via registre (`HKCU\Software\Valve\Steam\SteamPath`), puis
  `steamapps/libraryfolders.vdf` → `appmanifest_<appid>.acf` dans chaque bibliothèque.
- Succès : `ISteamUserStats/GetPlayerAchievements` + `GetSchemaForGame` (noms, icônes),
  chargés **à l'ouverture de la fiche** et en arrière-plan pour les jeux récents ; le
  pourcentage global de la bibliothèque est calculé sur ce qui est chargé.
- Détails / genres / captures / note Metacritic : `store.steampowered.com/api/appdetails`.
- Actus : `ISteamNews/GetNewsForApp`.
- Images : CDN Steam (`library_hero`, `logo`, `library_600x900`, `header`) avec repli
  sur `header_image` de `appdetails` puis sur IGDB si une image manque (404).
- Jouer : `steam://rungameid/<appid>` · Installer : `steam://install/<appid>`.
- Indicateur « Steam n'est pas lancé » (processus `steam.exe`) comme dans la vidéo.

### 7.3 Source Epic

- **Installés (sans connexion)** : manifests JSON
  `C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item`
  (DisplayName, AppName, CatalogNamespace, CatalogItemId, InstallLocation).
- **Bibliothèque complète (avec connexion)** : connexion Epic par code d'autorisation,
  méthode utilisée par le projet open source *Legendary* : l'appli ouvre la page de
  connexion Epic, l'utilisateur colle le code obtenu, on l'échange contre un jeton
  (rafraîchi automatiquement). Puis :
  - liste des jeux possédés : service bibliothèque Epic (`library/api/public/items`) ;
  - métadonnées + images (`DieselGameBoxTall`, `DieselGameBox`, `DieselGameBoxLogo`) :
    service catalogue Epic ;
  - temps de jeu : endpoint playtime du service bibliothèque, **si disponible** ; sinon
    `null` (affiché « — »).
  - Filtrer les entrées qui ne sont pas des jeux (DLC, Unreal Engine, actifs du
    marketplace).
- **Choix de l'utilisateur : bibliothèque Epic complète** via cette méthode (usage perso).
- Ces API sont **non officielles** : le fournisseur Epic doit échouer proprement
  (message dans Réglages, repli sur les jeux installés) si Epic change quelque chose.
- Dernière session Epic : pas de source fiable connue → `null` ; à défaut, le
  constructeur peut utiliser une date locale si une source fiable est trouvée.
- Jouer : `com.epicgames.launcher://apps/<namespace>%3A<catalogItemId>%3A<appName>?action=launch&silent=true`
  · Installer : même URL avec `action=install`.

### 7.4 Enrichissement IGDB

- Identifiants Twitch (client id + secret) saisis par l'utilisateur, jeton
  `client_credentials`.
- Pour chaque jeu : correspondance via `external_games` (uid Steam) pour Steam, et par
  titre (nettoyé) pour Epic. Récupère `aggregated_rating` (note critique), genres,
  thèmes, modes de jeu (coop…), résumé, captures, illustrations.
- Priorité de la note critique : Metacritic (Steam) si présent, sinon IGDB
  `aggregated_rating`. La source est affichée au survol.
- Facultatif : sans identifiants IGDB, les jeux Epic n'ont simplement pas de note.

### 7.5 Cache et rafraîchissement

- Cache JSON dans `%APPDATA%/<app>/cache/` (bibliothèque, métadonnées par jeu avec date).
- Au démarrage : affichage immédiat du cache → rafraîchissement bibliothèque + état
  installé → enrichissement des métadonnées manquantes en file d'attente limitée.
- Métadonnées considérées fraîches 7 jours ; temps de jeu / dernière session rafraîchis
  à chaque démarrage et via un bouton « Actualiser ».
- Images : cache HTTP de Chromium (suffisant en v1).

### 7.6 Mises à jour des jeux

- **Steam (sans connexion, local)** : lire chaque `appmanifest_<appid>.acf`.
  `StateFlags` indique l'état (bit `2` = mise à jour requise, `4` = installé,
  `256`/`1024` = mise à jour en cours/démarrée, `512` = en pause, `1048576` =
  téléchargement) ; `BytesToDownload` / `BytesDownloaded` donnent la progression.
  Surveiller les dossiers `steamapps` (fs watch, avec un intervalle de secours ~5 s pendant
  une mise à jour) pour rafraîchir en direct.
- **Epic (avec connexion)** : comparer `AppVersionString` du manifest local à la dernière
  version publiée renvoyée par le service « assets » du launcher Epic (même méthode que
  Legendary). Pas de progression : seulement « disponible » / « à jour ».
- **Action « Mettre à jour »** : déléguer au launcher. Steam : ouvrir la page
  Téléchargements de Steam (protocole `steam://`) ; Epic : lancer le jeu via l'URL du
  launcher (Epic applique la mise à jour avant de lancer) ou ouvrir la bibliothèque Epic.
  Le constructeur choisit et vérifie l'URL exacte sous Windows ; si un lancement est
  nécessaire pour déclencher la MAJ, le libellé le dit (« Mettre à jour et jouer »).
- **Interface** :
  - badge « Mise à jour » sur la jaquette, et le bouton principal de la fiche devient
    « Mettre à jour » ;
  - puce de filtre « Mises à jour (N) » dans la bibliothèque ;
  - icône téléchargement dans la barre du haut avec un compteur ; au clic, un panneau liste
    les jeux à mettre à jour et ceux en cours (barre de progression pour Steam), chacun
    avec son bouton, + « Ouvrir les téléchargements Steam ».
- Si l'état est inconnu (Epic non connecté, manifest illisible), on n'affiche rien plutôt
  qu'un faux « à jour ».

### 7.7 Catégories personnelles

- Créées **dans l'appli** uniquement (pas d'import des collections Steam).
- Stockées dans `%APPDATA%/<app>/user-data.json` (collections, favoris), **séparé du
  cache** : « Vider le cache » ne les efface pas.

### 7.8 Mise à jour de l'appli

Ajoutée le 2026-11-28 à la demande de l'utilisateur (« une petite pastille qui s'affiche, je
l'ouvre, je clique et ça se met à jour »).
- Source : **GitHub Releases** du dépôt public `mizou5532/steammm`, via `electron-updater`
  (aucun jeton). Une release est publiée par le workflow `release.yml` quand on pousse un tag
  `vX.Y.Z` égal à la version de `package.json` (`.exe`, `.exe.blockmap`, `latest.yml`) :
  créée en brouillon, elle n'est rendue publique qu'une fois ces fichiers envoyés.
- Appli installée seulement : vérification 10 s après le démarrage puis toutes les 6 h ;
  rien n'est téléchargé sans clic (`autoDownload = false`) ; une mise à jour téléchargée
  s'installe aussi à la fermeture (`autoInstallOnAppQuit`).
- Si une version plus récente existe : pastille accent « Nouvelle version » dans la barre du
  haut → popover « Steammm X.Y.Z est disponible » + notes (texte brut tronqué) →
  « Télécharger et installer » → barre de progression → « Redémarrer pour installer ».
  Erreur → message court en français + « Réessayer ».
- Réglages → carte « Application » : version actuelle, état, « Rechercher des mises à jour ».
- En développement ou dans l'aperçu web : état `unsupported`, pas de pastille, la carte
  indique « Mises à jour automatiques disponibles dans l'appli installée ».
- Logique dans `src/main/updater.ts` (`AppUpdateService`, testée avec un faux updater) ;
  `electron-updater` n'est importé que dans `src/main/index.ts`.

## 8. Écrans

### 8.1 Barre du haut (toutes les pages)
Fenêtre sans cadre avec barre personnalisée : retour, onglets **Bibliothèque** / **Stats**,
recherche « Rechercher parmi tes N jeux » (Ctrl+K, résultats instantanés au fil de la
frappe avec jaquette), bouton Actualiser, Réglages, contrôles de fenêtre Windows.

### 8.2 Accueil
- Bannière plein écran du dernier jeu joué : image hero, logo, « ● REPRENDRE · JOUÉ
  AUJOURD'HUI », temps total, installé / non, badge plateforme, boutons Jouer
  (ou Installer) et Fiche.
- Rangée « Reprendre » (jeux récents, défilement horizontal) + « Tous les N jeux → ».
- Rangées supplémentaires (choix du constructeur, ex. « Pas lancé depuis longtemps »,
  « Mieux notés jamais joués », « Installés »).

### 8.3 Bibliothèque
- Titre « Ta bibliothèque », sous-titre « N jeux · triés par … ».
- Puces de filtre : Tous, Installés, Steam, Epic, Favoris, puis catégories
  (genres/tags les plus fréquents automatiquement + collections perso).
- (puce supplémentaire) « Mises à jour (N) » si au moins un jeu en a une.
- Tri : récemment joué, temps de jeu, nom, note critique, année de sortie,
  progression des succès.
- Grille de jaquettes verticales : titre, « ● Joué hier · 40,1 h » (point vert = joué
  récemment), badge plateforme, état non installé grisé avec icône de téléchargement
  au survol ; survol = légère mise à l'échelle + bouton Jouer/Installer.
- Clic droit / menu : ajouter à une collection, favori, ouvrir la fiche.

### 8.4 Fiche de jeu
- Bannière hero + logo + genre · studio · année.
- Jouer/Installer + bouton options (ouvrir le dossier, voir sur la boutique, propriétés
  du launcher, gérer les collections).
- Barre de stats : Dernière session · Temps de jeu · Succès x/y + barre · Note critique.
- Liens externes (boutique, DLC, communauté, guides — pour Steam).
- À propos (description, tags) + carrousel de captures (agrandissement plein écran).
- Actus (Steam) avec filtres Toutes / Actus / Mises à jour.
- Carte Succès : anneau de progression, % et restants, derniers débloqués, liste complète
  (débloqués / verrouillés).

### 8.5 Stats
Cartes de chiffres clés (nombre de jeux, heures totales, % installés, succès débloqués)
et graphiques : heures par plateforme, heures par genre, top 10 jeux par temps de jeu,
jeux par année de dernière session, note critique vs temps de jeu (nuage de points).

### 8.6 Réglages / premier lancement
Assistant au premier lancement : 1) Steam (profil + clé API, avec lien et explication
pas à pas), 2) Epic (connexion, facultative), 3) IGDB (facultatif), avec un bouton
« Essayer en mode démo ». Ensuite page Réglages pour modifier / se déconnecter / vider
le cache.

## 9. Direction visuelle

- Thème sombre profond (fond presque noir légèrement bleuté), cartes à coins très arrondis,
  surfaces translucides avec flou sur les bannières, accent **jaune doré** pour l'action
  principale (Jouer), vert pour « joué récemment ».
- Typo géométrique en gras pour les titres, sans-serif lisible pour le texte (choix du
  constructeur).
- Bannières avec dégradé vers le fond pour fondre l'image dans la page.
- Mouvement : transitions de page douces, apparition en cascade des jaquettes, effet de
  parallaxe léger sur la bannière, respect de « réduire les animations ».
- Langue de l'interface : **français**.

## 10. Distribution

- Dépôt GitHub `steammm`. Workflow GitHub Actions sur `windows-latest` qui construit
  l'installeur `.exe` (electron-builder, NSIS) et le publie en artefact.
- Pas de signature de code en v1 (Windows SmartScreen affichera un avertissement).
- Versions publiées sur GitHub Releases (tag `vX.Y.Z`) : l'appli installée se met à jour
  elle-même (§7.8).
- En local : `npm install` puis `npm run dev`.

## 11. Tests et vérification

- Tests unitaires : fusion / tri / filtres, parseurs VDF/ACF et manifests Epic (avec
  fichiers d'exemple), décodage des `StateFlags` et calcul de progression, comparaison
  des versions Epic, mapping des réponses API vers `Game`.
- Fournisseurs testés contre des réponses API enregistrées (fixtures), pas contre le réseau.
- Vérification visuelle en mode démo avec Playwright (captures d'écran des écrans
  principaux) dans le cloud.
- Vérification réelle (vraies clés, launchers, `steam://`) : par l'utilisateur sous
  Windows, avec une liste de points à contrôler.

## 12. Laissé au constructeur

- Choix précis des bibliothèques (routeur, état, virtualisation), structure des dossiers.
- Typographies exactes, palette fine, icônes.
- Rangées supplémentaires de l'accueil, graphiques exacts de la page Stats.
- Nom de l'application (nom de travail : **Steammm**, d'après le dépôt).
- URL exactes de protocole pour « Mettre à jour » (à vérifier sous Windows).
- Contenu du jeu de données démo (avec quelques jeux « mise à jour disponible » et un
  « en cours » pour tester l'interface) — titres connus avec leurs vraies images Steam CDN.
