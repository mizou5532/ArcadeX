# Amis Steam : présence et amis sur la fiche de jeu — conception

Date : 2026-11-29 · Version de départ : 0.3.45 (ArcadeX)

## 1. Intention

L'utilisateur veut une appli « plus sociable », **par simple curiosité** : savoir d'un coup d'œil
qui de ses amis est en ligne et qui joue à quoi, et, sur la fiche d'un jeu, voir quels amis
l'ont déjà joué et où ils en sont. Il ne veut **pas** agir sur ces infos (rejoindre, écrire,
être prévenu) : c'est de l'information, pas de la messagerie.

Réussi = en ouvrant l'appli, il voit « 👥 3 en jeu » dans la barre du haut, un clic lui montre
qui joue à quoi ; sur la fiche d'un jeu Steam, il voit ses amis qui l'ont, leurs heures et leurs
succès à côté des siens.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
1. Présence des amis Steam : en jeu (et à quoi), en ligne, absent / occupé, hors ligne.
2. Section « Tes amis » sur la fiche d'un jeu Steam : qui l'a, heures, dernière session, succès.

**Non-objectifs** (ni maintenant ni « au passage »)
- Amis **Epic** (statuts Epic = messagerie XMPP non officielle, fragile). Peut-être plus tard.
- Rejoindre une partie, chat, lien vers le profil Steam, notifications « X s'est connecté ».
- Page « Ami », classements, recommandations « populaire chez tes amis », filtre bibliothèque.

**Anti-objectifs** (échec même si ça « marche »)
- Ralentir ou faire clignoter l'appli : un changement de statut d'ami ne doit **pas** réafficher
  la bibliothèque ni émettre `libraryChanged`.
- Faire fuiter la clé Steam vers le rendu ou les journaux.
- Afficher 0 h / 0 succès pour un ami au profil privé (règle du projet : inconnu = « — » ou un texte).
- Bandeau d'erreur rouge parce que Steam ne répond pas pour les amis.

## 3. Contraintes

- Clé API Steam et SteamID déjà dans les secrets (`SettingsService.saveSteam`). Aucune clé nouvelle.
- La clé reste dans le processus principal ; le rendu reçoit des données prêtes (comme aujourd'hui).
- Confidentialité Steam :
  - `GetFriendList` exige que **la liste d'amis de l'utilisateur** soit publique (sinon 401).
  - Jeu en cours, `GetOwnedGames`, `GetPlayerAchievements` d'un ami exigent que **ses détails de jeu**
    soient publics. Sinon : pseudo + avatar + statut seulement.
  - L'API ne pousse rien : il faut interroger. Plafond ~100 000 appels / jour.
- `library-service.ts` fait déjà 1 429 lignes : ne pas l'alourdir.
- Deux thèmes à respecter : sombre par défaut et « Brume du Matin » (`TopBar` `minimal`).
- Mode démo (`STEAMMM_DEMO`, `npm run dev:web`, `npm run qa`) : il faut des amis factices.
- Interface en français ; règle « inconnu = — ».

## 4. Approches envisagées

1. **Service « Amis » séparé dans le processus principal** — *choisie par l'utilisateur.*
   Nouveau module dédié, son propre canal IPC, ses propres minuteurs et son cache disque.
   Ne touche presque pas l'existant ; un statut qui change ne réaffiche que le bouton Amis.
2. Tout dans `LibraryService` / l'instantané de bibliothèque. Moins de câblage, mais fichier
   encore plus gros et réaffichage de toute la bibliothèque toutes les 2 min. Écartée.
3. Variante de 1 sans cache quotidien : interroger les jeux de chaque ami à l'ouverture de la
   fiche. Plus simple mais ~50 appels et plusieurs secondes d'attente par fiche. Écartée.
4. (Écartée d'office) Appels Steam depuis le rendu : exposerait la clé.

## 5. Ce qui est décidé

### 5.1 Où et quoi (décidé avec l'utilisateur)

- **Bouton dans la barre du haut** (forme « A »), à côté de la pastille de mise à jour,
  présent dans les deux thèmes. Un clic ouvre une liste déroulante (popover) des amis.
- **Section « Tes amis »** sur la fiche de jeu.
- **Steam seulement.**

### 5.2 Données Steam (processus principal, `src/main/steam/friends.ts` — nom au choix du constructeur)

- `GetFriendList/v1` (`relationship=friend`) → SteamID + `friend_since`. 401 ⇒ « liste privée ».
- `GetPlayerSummaries/v2` par lots de **100** SteamID → `personaname`, `avatarmedium`,
  `personastate`, `lastlogoff`, `gameid`, `gameextrainfo`, `communityvisibilitystate`.
- `GetOwnedGames/v1` par ami (déjà existant : `getOwnedGames`, renvoie `'private'`).
- `GetPlayerAchievements/v1` par ami et par jeu (réutiliser la logique de `getAchievements`;
  le schéma et les % mondiaux sont les mêmes que pour l'utilisateur).

Correspondance des statuts (affichage) :

| Condition | Groupe affiché |
|---|---|
| `gameextrainfo` ou `gameid` présent | **En jeu** — nom du jeu |
| `personastate` 1, 5, 6 | **En ligne** |
| `personastate` 2 | **Occupé** |
| `personastate` 3, 4 | **Absent** |
| `personastate` 0 | **Hors ligne** — « vu il y a 3 h » si `lastlogoff` connu, sinon rien |

### 5.3 Rythme des appels et cache

- **Statuts** : toutes les **2 min**, seulement si la fenêtre est visible (pas réduite, pas dans la
  zone de notification) ; immédiatement à l'ouverture du popover si les données ont plus de 30 s ;
  au retour de la fenêtre au premier plan.
- **Liste d'amis** : au démarrage puis toutes les **30 min**, et dès que les réglages Steam changent.
- **Jeux des amis** : une fois par **24 h**, en arrière-plan, **un ami à la fois** (espacement ~2 s),
  gardés sur le disque (fichier dédié dans le dossier de cache, p. ex. `friends.json`) avec leur date.
  Au démarrage, on lit ce cache : la fiche fonctionne tout de suite, même hors ligne.
- **Succès des amis** : à l'ouverture d'une fiche, pour les seuls amis qui ont le jeu **et** y ont
  joué (> 0 min), gardés en mémoire **30 min** par (ami, jeu). Pas d'écriture disque.
- Échec réseau : on garde le dernier état connu, sans bandeau d'erreur ; le popover affiche
  « Mis à jour il y a X min » en discret.

### 5.4 Bouton et popover (barre du haut)

- Libellé : « 👥 N en jeu » si N > 0 ; sinon « 👥 N en ligne » si N > 0 ; sinon « 👥 » seul.
  (Icône dans le style des autres icônes de l'appli, pas forcément l'émoji.)
- Masqué si Steam n'est pas configuré.
- Popover, groupes dans cet ordre : **En jeu**, **En ligne**, **Absent / Occupé**, **Hors ligne**
  (ce dernier replié par défaut, avec le nombre). Dans chaque groupe, tri par pseudo ; « En jeu » trié
  par nom du jeu puis pseudo.
- Ligne : avatar rond, pseudo, sous-ligne d'état (« Elden Ring », « En ligne », « Absent »,
  « Vu il y a 3 h »). Si le jeu en cours est dans la bibliothèque de l'utilisateur, son nom est
  cliquable et ouvre **la fiche de l'utilisateur** pour ce jeu (*mon choix* : utile, sans être une
  action sociale).
- « En jeu depuis 25 min » : seulement si l'appli a **vu** le début de la partie (premier relevé où
  l'ami est passé dans ce jeu) ; sinon rien (*mon choix* : Steam ne donne pas l'heure de début).
- Cas particuliers :
  - liste d'amis privée → texte d'explication : « Ta liste d'amis Steam est privée. Rends-la publique
    dans Steam › Profil › Modifier › Confidentialité pour voir tes amis ici. » ;
  - aucun ami → « Aucun ami Steam pour l'instant. » ;
  - clé invalide / Steam injoignable au premier chargement → « Impossible de charger tes amis pour
    l'instant. » + bouton « Réessayer ».

### 5.5 Section « Tes amis » sur la fiche

- Nouvelle entrée `friends` dans `DETAIL_SECTIONS` (`src/renderer/detail-layout.ts`), libellé
  « Tes amis », colonne **side**, juste après « Succès » ; visible et dépliée par défaut ;
  configurable comme les autres sections. Les dispositions déjà enregistrées doivent la recevoir
  (la migration doit l'insérer, pas la perdre).
- Affichée seulement pour les jeux **Steam** (badge Steam). Pour un jeu Epic : pas de section.
- Contenu :
  - en tête, une ligne **« Toi »** (temps, dernière session, succès x/y) pour comparer ;
  - puis les amis qui ont le jeu, triés par temps de jeu décroissant : avatar, pseudo, heures,
    dernière session, succès x/y avec une petite barre, pastille « En jeu » s'il y joue maintenant ;
  - ami qui a le jeu mais 0 min : listé en bas, « Jamais lancé » ;
  - succès : « … » pendant le chargement, « — » si inconnu ou privé ;
  - au-delà de **8** amis : « Voir les N autres » déplie la liste (*mon choix*) ;
  - ligne discrète « N amis au profil privé : impossible de savoir s'ils l'ont. » si N > 0 ;
  - aucun ami ne l'a → « Aucun de tes amis (au profil public) n'a ce jeu. » ;
  - jeux des amis pas encore chargés (premier lancement) → « Chargement des jeux de tes amis… ».

### 5.6 Réglages (mon choix)

- Dans Réglages › Steam : interrupteur **« Afficher mes amis Steam »**, activé par défaut. Désactivé :
  aucun appel « amis », bouton et section masqués. Rangé dans les préférences du processus principal
  (`SystemPrefs`, `src/main/system.ts`), puisque c'est lui qui doit arrêter les appels.

### 5.8 Précisions tranchées après relecture (mes choix)

- Si le SteamID des Réglages change, le cache des amis (`friends.json`) est vidé.
- Migration de la disposition de la fiche : `normalizeDetailLayout` ajoute aujourd'hui les nouvelles
  sections à la fin ; « Tes amis » est insérée **juste après « Succès »**, à l'endroit où l'utilisateur
  a placé « Succès ».
- Heures et « dernière session » des amis : déjà fournies par `getOwnedGames` (`playtimeMinutes`,
  `lastPlayed`) ; succès : `getAchievements` réutilisée telle quelle avec le SteamID de l'ami.
- Avatars (serveur d'avatars Steam) : passer par `image-cache` ou les autoriser dans la CSP, à
  vérifier pendant le développement.

### 5.7 Pont et mode démo

- API exposée au rendu (noms au choix du constructeur), par exemple :
  `getFriends()` → instantané de présence ; `onFriendsChanged(cb)` (canal `steammm:friendsChanged`) ;
  `getFriendsForGame(appId)` → amis qui ont le jeu + succès (charge les succès si besoin) ;
  `refreshFriends()` pour « Réessayer ».
- Le rendu ne reçoit jamais la clé ni d'URL contenant la clé.
- Mode démo et `bridge.ts` (aperçu web) : **6 à 8 amis factices** couvrant tous les cas — au moins
  2 en jeu (dont 1 sur Silksong `steam:1030300`, présent dans les données démo), 1 en ligne, 1 absent,
  2 hors ligne (dont 1 sans `lastlogoff`), 1 profil privé. Silksong doit avoir au moins 3 amis avec
  heures et succès pour que la fiche démo montre la section remplie.
- `npm run qa` : ajouter un passage qui ouvre le popover et la fiche de Silksong (0 erreur console).

## 6. Laissé au constructeur

- Noms de fichiers, de types et de fonctions ; découpage interne du service.
- Choix exact des minuteurs (un minuteur ou plusieurs) et de la détection « fenêtre visible ».
- Format exact du cache disque, tant qu'il est daté et toléré s'il est illisible (on repart de zéro).
- Style visuel précis du bouton et du popover, en suivant la maquette et les deux thèmes.
- Tests : fonctions API avec `fetch` simulé (dont 401 liste privée, profil privé, lots de 100),
  service avec horloge factice (rythmes, pas d'appel quand masqué ou désactivé), composants en jsdom,
  migration de la disposition de la fiche. Vérification visuelle dans `dev:web` des deux thèmes.
- Fin de chantier : version incrémentée, `PASSATION.md` à jour, commit + push (règles du projet).
