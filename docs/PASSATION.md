# Passation entre IA (fils de travail en cours)

Fichier partagé par les fils de travail : chaque fil a sa section. Lis d'abord `ETAT.md`, puis la section qui te concerne.

## 1. Fenêtre « Nouvelle version » (mise à jour de l'appli) : FAITE, version 0.3.72

**Demande du propriétaire (20 déc. 2026)** : l'encadré qui s'ouvre quand on clique sur « Nouvelle version » était trop petit et difficile à lire. Il voulait plus grand, avec des points plus simples. C'était sa **priorité nº 1**, avant tout le reste.

**Ce qui a été fait**
- 4 maquettes (A grande carte, B diaporama, C panneau à droite, D style NordVPN) : `docs/design/mise-a-jour/maquettes.html` (boutons en haut : maquette, étape, clair/sombre, taille). **Le propriétaire a choisi A.**
- `src/shared/release-notes.ts` : lit les notes (Markdown de `latest.yml` ou HTML de GitHub) en sections et en points ; `splitHighlights` met jusqu'à 3 nouveautés en tuiles, le reste en lignes. Tests : `test/shared/release-notes.test.ts`.
- `src/main/updater.ts` : l'état de mise à jour porte `notesDetail` (sections) en plus de `notes` (texte simple), gardé pendant la recherche, le téléchargement et après une erreur.
- `src/renderer/components/AppUpdatePill.tsx` : la pastille ouvre une grande fenêtre au centre (`UpdateDialog`, 780 px max, voile derrière, Échap, clic à côté, « Plus tard », croix, focus gardé dedans, focus sur le bouton principal). Pied selon l'étape : disponible, téléchargement (barre), prête (Redémarrer maintenant), erreur (Réessayer). La pastille affiche « Téléchargement… N % » puis « Prête à installer ».
- Démo web : `localStorage['steammm.demoAppUpdate']='1'` montre des notes complètes (`bridge.ts`, `DEMO_NOTES_FR/EN`). `npm run qa` vérifie la fenêtre (captures 33 à 37).

**Règle à suivre pour les prochaines notes de version** (`build/release-notes.md`) : utiliser les titres `### New` / `### Improved` / `### Fixed` (FR : `### Nouveautés` / `### Améliorations` / `### Corrections`) et des points `- **Titre court** : une phrase simple.` Sinon la fenêtre marche quand même, mais sans les étiquettes « Nouveau / Amélioré / Corrigé ».

**Vérifié** : 1 437 tests au vert, typecheck 0 erreur, `npm run build` réussi, `npm run qa` réussi (0 erreur console).

**Reste à faire / à essayer sur le PC Windows**
- Voir la fenêtre en vrai à la prochaine mise à jour (0.3.71 → 0.3.72 montrera encore l'ancienne bulle, car c'est l'appli installée qui dessine la fenêtre ; la nouvelle fenêtre apparaîtra pour 0.3.72 → 0.3.73).
- Vérifier la publication de la 0.3.72 : `.exe`, `.exe.blockmap` et `latest.yml` présents sur la release GitHub (si le workflow « Release » a échoué, le relancer à la main, voir `PASSATION.md` §4 bis).
- Idée non faite (pas demandée) : montrer les nouveautés une fois après le redémarrage (« Quoi de neuf »).

---

## 2. 🛒 Boutique comparateur de prix : À FAIRE APRÈS la fenêtre des mises à jour (fil « Ajouter une boutique comparateur de prix », 2026-12-20)

### Où on en est
- **Choix faits par le propriétaire** (notés dans `DECISIONS.md`) :
  - **Option A** : les prix viennent d'IsThereAnyDeal, demandés **seulement quand on ouvre la boutique** ; rien de copié sur le PC ; pas de relais en ligne.
  - **Mise en page « Vitrine »** (direction 2 sur 4) : grandes images, comme la page Amis.
- **Maquettes** : `docs/design/boutique/maquettes.html` (aussi dans les fichiers du projet : `maquettes-boutique/index.html`). Dans la barre du haut, choisir **2 · Vitrine**, puis chaque écran (Recherche, Fiche, Soldes, Gratuits, Bundles, Liste de souhaits) et chaque état (Normal, Chargement, Vide, Erreur), en clair et en sombre. **C'est la référence visuelle à suivre.**
- **Code déjà écrit** (branche `claude/project-thread-5s13dv`, **pas fusionné, pas publié**, typecheck au vert, **aucun test encore**) :
  - `src/shared/store.ts` : types (`StoreOffer`, `StoreGameSummary`, `StoreGameDetail`, `StoreFreeGame`, `StoreBundle`, `StoreFriendDeal`, `StoreShop`…) et calculs (`normalizeStoreTitle`, `bestOffer`, `isAtHistoryLow`, `hideOwned`, `timeLeft`, `steamFallbackAppId`). Prix en **centimes**, comme `Price`.
  - `src/main/store-service.ts` : `StoreService` complet mais **pas encore branché** (ni IPC, ni preload, ni écran). Méthodes : `search`, `details`, `shops`, `deals`, `friendDeals`, `freeGames`, `bundles`, `idsForSteamApps`, `bestOffers`. Cache mémoire + disque `cache/store.json` (prix 2 h, soldes 3 h, gratuits 1 h, bundles 6 h, fiches et boutiques 7 j, correspondances AppID → jeu pour toujours), limiteur 120 ms, une seule requête à la fois par clé. Fonctions d'analyse exportées et testables : `parseDeal`, `parsePrices`, `parseDealsList`, `parseBundles`, `parseSteamSearch`, `pickAsset`.

### Ce que le propriétaire veut (liste complète)
1. **Prix dans la recherche, avant de cliquer** : la palette de recherche (`SearchPalette.tsx`) garde « Dans ta bibliothèque » et ajoute « En boutique » avec le meilleur prix, la boutique, le rabais et « 3 amis l'ont ». Une seule demande groupée (`games/search/v1` puis `games/prices/v3` pour tous les résultats). Attendre ~300 ms après la frappe, 2 lettres minimum.
2. **Fiche d'un jeu de la boutique** (jeu pas possédé) : grande bannière, prix dans **toutes** les boutiques (meilleur prix en premier, rabais, ancien prix, bouton « Ouvrir ↗ »), **plus bas prix jamais vu**, **amis qui l'ont** (avec leurs heures, via `friendsForGame(appId)` déjà existant), « Suivre le prix » (ajout à la liste de souhaits avec un prix cible), « En bref » (avis, durée, sortie, studio, description), images. Bundles en cours qui contiennent le jeu.
3. **Soldes** triées par rabais, **filtrables par boutique** (toutes les boutiques officielles ; liste des boutiques lue par `shops()`), seuil −25 / −50 / −75 %, **jeux déjà possédés cachés**.
4. **« En solde, et tes amis l'ont »** en haut des Soldes (`friendDeals()` : jeux que des amis Steam ont et pas toi, triés par nombre d'amis).
5. **Jeux gratuits de la semaine** (ce qui l'intéresse **le plus**) : Epic, GOG, Steam et autres, temps restant, bouton « Récupérer », **« Me le rappeler »** (notification avant la fin, par défaut la veille à 19:00), « Déjà dans ta bibliothèque », prochain gratuit Epic (jeu mystère), petit bilan « tu as récupéré N jeux gratuits ».
6. **Bundles** (Humble, Fanatical…) : prix, valeur, jeux du bundle, ceux que tu as déjà, et **un signal quand un jeu de ta liste de souhaits est dedans**.
7. **Liste de souhaits suivie sur toutes les boutiques** (plus seulement Steam et Epic) : meilleur prix parmi toutes, alerte dès qu'une boutique passe sous la cible, pastille « 📦 Dans un bundle ».
8. Rester **léger et rapide** : rien ne charge avant d'ouvrir la boutique, listes par paquets au défilement, images chargées seulement à l'écran, prix gardés en cache, réglage pour cacher la boutique.

### Étapes suivantes, dans l'ordre
1. **Clé IsThereAnyDeal dans les réglages** : ajouter `itad?: { apiKey: string }` à `Secrets` (`src/main/storage.ts`), `saveItadKey` dans `settings-service.ts` (copier `saveSteamGridDb`), `itad: { configured }` dans `SettingsView`, IPC + preload + `bridge.ts` (démo), une carte dans `Settings.tsx` (copier la carte SteamGridDB, lien vers isthereanydeal.com pour créer un compte et une appli et copier la clé). **Bogue caché à corriger au passage** : `ItadLowService` (`src/main/itad.ts`, badge « plus bas historique ») est créé dans `src/main/index.ts` **sans clé** (seulement la variable `ARCADEX_ITAD_KEY`) : en vrai, le badge ne s'affiche probablement jamais. Lui passer `apiKey` lu dans les secrets.
2. **Brancher `StoreService`** dans `src/main/index.ts` : `cacheFile = userData/cache/store.json`, `apiKey` depuis les secrets, `ownedTitles`/`ownedAppIds` depuis la bibliothèque (`service.snapshot()`), `friends` depuis `friends.overview()` (AppID → amis, noms via `topGameName` insuffisant : utiliser les noms des jeux du cache des amis), `epicFree: getEpicFreeGames`, `steamSpecials: getSteamSpecials`, `steamPrices: getPrices`, `steamDetails: getAppDetails`. Ajouter les méthodes à `SteammmApi` (`src/shared/types.ts`), `ipc.ts`, `preload/index.ts`.
3. **Image** : ajouter `isthereanydeal.com` aux hôtes permis de `src/main/image-cache.ts` (bannières IsThereAnyDeal).
4. **Données démo** dans `src/renderer/bridge.ts` pour `npm run dev:web` (reprendre les jeux et prix des maquettes).
5. **Écrans** (style Vitrine, mêmes composants que la page Amis `FriendsShowcase.tsx`) : route `/store` (onglets Soldes · Gratuits · Bundles · Liste de souhaits), route `/store/game/:id`, onglet « Boutique » dans `TopBar.tsx`, groupe « En boutique » dans `SearchPalette.tsx`, liste de souhaits sur toutes les boutiques (`Wishlist.tsx`, `src/shared/wishlist.ts` : ajouter le meilleur prix IsThereAnyDeal à côté de Steam et Epic, et la pastille bundle). Rappels des gratuits : notification système avant `endsAt`.
6. **Textes** : l'appli est en anglais par défaut ; chaque `t('texte français')` a besoin de sa traduction dans `src/shared/i18n/en.ts`.
7. **Tests** (`test/main/store-service.test.ts`, `test/shared/store.test.ts`) : analyse des réponses, repli sans clé, cache, jeux possédés cachés, minimum de rabais. Puis captures clair et sombre (320, 375 × 812, 390 × 844, 1280), parcours cliqué (`npm run qa`), relecture, version et publication (`PASSATION.md` §4 bis à la racine).

### À savoir
- **API IsThereAnyDeal v2** (docs : https://docs.isthereanydeal.com/, bloquées par le réseau du cloud ; le dépôt public `IsThereAnyDeal/API` contient les schémas). Clé dans l'en-tête `ITAD-API-Key`. Limite : 1000 requêtes / 5 min, mettre en cache. Points utilisés : `games/search/v1?title=`, `games/prices/v3?country=CA` (POST, liste d'ID), `games/info/v2?id=`, `games/bundles/v2?id=`, `deals/v2?country=CA&sort=-cut&shops=`, `bundles/v1?country=CA`, `service/shops/v1?country=CA`, `lookup/id/shop/61/v1` (POST `app/<appid>`). Argent : `{ amount, amountInt, currency }`. Images : `assets.banner400/300/600/145/boxart`. Bundle : `id`, `title`, `page.name`, `url`, `expiry`, `tiers[].price`, `tiers[].games[]`.
- **Non vérifié en vrai** (réseau du cloud bloqué) : noms exacts des champs `assets`, `url` des bundles, gratuits non-Epic repérés comme offres à 0 $ triées par prix (`deals/v2?sort=price`). À essayer sur le PC Windows avec une vraie clé.
- Sans clé, la boutique marche quand même en partie : recherche et prix Steam (`storesearch`), soldes Steam (`featuredcategories`), gratuits Epic.
- Le dépôt est **public** : la clé de l'utilisateur ne va jamais dans le code.
