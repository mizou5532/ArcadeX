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

## 2. Boutique comparateur de prix : FAITE, version 0.3.73

**Demande du propriétaire (20 déc. 2026)** : ajouter une Boutique comparateur de prix en option A (prix demandés à la demande à IsThereAnyDeal v2, gardés 12 h pour les prix et 7 jours pour les fiches, aucune copie de catalogue), mise en page « Vitrine » (maquette 2 dans `docs/design/boutique/maquettes.html`), et corriger d’abord le badge « Plus bas historique » qui ne marchait pas dans l’appli installée faute de clé ITAD.

**Ce qui a été fait**
- **Clé IsThereAnyDeal et correctif « Plus bas historique »** : `secrets.itad.apiKey` (`storage.ts`, `settings-service.ts`), carte « Boutique et comparateur de prix » dans `Settings.tsx` (`#itad`) avec guide en 4 étapes et option « Afficher la Boutique » (`SystemPrefs.showStore`), transmise à `ItadLowService` et `StoreService` via l’en-tête `ITAD-API-Key` (jamais dans l’URL).
- **Backend & cache** : `src/main/store-service.ts` (soldes filtrables par boutique et rabais, « En solde, et tes amis l’ont », recherche multi-boutiques avec repli Steam sans clé, fiche complète, gratuits Epic + GOG/Steam/autres, bundles Humble/Fanatical, liens filtrés aux boutiques officielles dans `navigation.ts`), `src/main/store-reminders.ts` (rappels de jeux gratuits avec notification système 15 min, délais La veille 19:00 / 24 h / 6 h, suivi des jeux gratuits récupérés), `src/main/wishlist-service.ts` (prix multi-boutiques + détection de bundles actifs, déclenché seulement à l’ouverture de la Boutique ou de la liste de souhaits — jamais au démarrage).
- **Écrans Vitrine (chargement paresseux)** : onglet « Boutique » dans `TopBar.tsx` et `BrumeSidebar.tsx`, `src/renderer/pages/Store.tsx` (Soldes + bande Amis, Gratuits + rappels + « Déjà dans ta bibliothèque », Bundles + alerte liste de souhaits + « À toi », Liste de souhaits intégrée), `src/renderer/pages/StoreGame.tsx` (fiche complète, tableau des boutiques, plus bas historique, amis qui l’ont + heures de jeu, suivi de prix, captures plein écran), `src/renderer/components/SearchPalette.tsx` (prix en boutique avant de cliquer, recherche déclenchée après 300 ms d’arrêt).
- **Démo & tests** : `src/shared/demo-store.ts`, `test/shared/store.test.ts`, `test/main/store-service.test.ts`, `test/main/store-reminders.test.ts`, `test/renderer/store.test.tsx`, plus parcours Playwright dans `scripts/qa-explore.mjs` (captures 38 à 50, clair/sombre, 1440×900, 1100×700 et 880×560).
- **Relecture sécurité & code (2e IA)** : en-tête `ITAD-API-Key` uniquement, validation stricte de la clé ITAD, retrait de `loaded.com` des boutiques officielles, rejet des URLs non officielles et paliers de bundle sans prix, verrouillage du démarrage sans appel ITAD avant ouverture de la Boutique, nettoyage des entrées persistées/IPC de la liste de souhaits.

**Vérifié** : 1 481 tests / 188 fichiers au vert (passés deux fois de suite), `npm run typecheck` 0 erreur, `npm run build` et `npm run build:web` réussis, `npm run qa` réussi (0 erreur console, 0 débordement à 1440×900, 1100×700 et 880×560, clair et sombre vérifiés visuellement).

**Reste à essayer sur le PC Windows et le MacBook**
- Voir la nouvelle fenêtre de mise à jour (`0.3.72`) apparaître lors du passage `0.3.72 → 0.3.73`.
- Coller une vraie clé gratuite IsThereAnyDeal dans Réglages (`#itad`) : vérifier les soldes multi-boutiques, le badge « Plus bas historique », les prix dans la recherche rapide, les bundles Humble/Fanatical, les jeux gratuits réels et la notification système d’un rappel.
- Tester en petite fenêtre sur Windows/Mac (`1100 × 700` et `880 × 560`).

## 3. Fenêtre « Nouvelle version » illustrée : FAITE, version 0.3.74

**Demande du propriétaire (20 déc. 2026)** : rendre le panneau de mise à jour plus vivant et moins neutre (avec des icônes/visuels propres à chaque amélioration). 4 maquettes présentées (`docs/design/mise-a-jour/maquettes-v2.html`), **direction A « Cartes illustrées » choisie**.
- `src/shared/release-notes.ts` : détection automatique du sujet (`detectReleaseTopic`) et comptage (`countReleaseKinds`).
- `src/renderer/components/UpdateFeatureVisuals.tsx` & `AppUpdatePill.tsx` : mini-scènes illustrées, pastilles de résumé en haut, cartes avec icône colorée par sujet dans « Aussi dans cette version », 100 % sur les jetons CSS des thèmes (Néon, Nuit, Clair…).
- **Vérifié** : 1 498 tests / 188 fichiers au vert (passés deux fois de suite), typecheck 0 erreur, builds Electron + web, QA Playwright 0 erreur (Nuit, Néon, Clair, `1100 × 700`, `880 × 560`).

## 4. Boutique 100 % sans clé API (CheapShark, GamerPower, bundles publics et taux Banque du Canada) : FAITE, version 0.3.75

**Contexte (20 déc. 2026)** : IsThereAnyDeal a mis en pause la création de nouvelles clés API jusqu’au T1 2027. Le propriétaire a choisi l’option **A** (tout faire marcher gratuitement sans aucune clé par défaut, tout en gardant la clé ITAD facultative si on en a déjà une) et le choix **1** (convertir les prix USD en dollars canadiens estimés `~` via la Banque du Canada, en gardant les prix Steam CAD exacts).

**Ce qui a été fait**
- **Sources publiques sans clé** (`src/main/store-public.ts`, `test/main/store-public.test.ts`) :
  - `ExchangeRateService` : taux quotidien USD → CAD via l’API Valet de la Banque du Canada (`FXUSDCAD`, cache disque 24 h `cache/fx-usdcad.json`, pause 5 min en cas de panne, repli propre en `USD` explicite sans jamais inventer de taux).
  - **CheapShark API v1** : boutiques officielles actives (`CHEAPSHARK_OFFICIAL_STORE_IDS`, aucun revendeur gris), soldes (`sortBy=Deal Rating&lowerPrice=0.01`), recherche, fiches complètes (`cs:<gameID>` et `steam:<appId>`), lookup par lots Steam (`storeID=1&steamAppID=...`, 0 troncature), `User-Agent: ArcadeX/1.0`, validation stricte de `dealID` sans double-encodage.
  - **GamerPower API** : jeux gratuits PC fusionnés avec Epic (filtrage des tirages / clés tierces, déduplication, valeur régulière estimée en CAD, lien d’attribution cliquable vers `https://www.gamerpower.com/`).
  - **Fil RSS public CA/CAD d’IsThereAnyDeal** : bundles actifs (Humble, Fanatical…) en CAD exacts sans clé, paliers sans prix fixe gérés en `null` → « Prix au choix » (jamais `0 $`).
- **Intégration backend & sécurité** : `StoreService`, `ItadLowService`, `WishlistService` (`clearCache()` sur changement de clé ou vidage de cache), `navigation.ts` (`www.cheapshark.com`, `www.gamerpower.com`), `image-cache.ts` (6 CDN exacts de boutiques), protections multi-devises (`compareOffers`, `bestWishlistOffer`, `isWishlistAlert`, `StoreGame.tsx`, `WishlistContent.tsx`).
- **Interface & traductions** : préfixe `~` dans `formatPrice` / `formatStoreCents`, mentions Banque du Canada + crédits CheapShark / GamerPower dans `Store.tsx` et `StoreGame.tsx`, carte Réglages `#itad` (« Actif sans clé » + explication pause ITAD 2027), mode démo harmonisé dans `bridge.ts` et `ipc.ts`, traductions EN complètes dans `src/shared/i18n/en.ts`.
- **Correctif bonus (hors demande)** : `UpdateDialog` (`AppUpdatePill.tsx`) ne vole plus le focus d’un autre dialogue (ex. `Ctrl+K`) si celui-ci s’ouvre pendant son animation de fermeture (`test/renderer/app-update.test.tsx`).

**Vérifié** : essai en direct sur les 6 vrais services publics (Banque du Canada, CheapShark, GamerPower, Epic, RSS ITAD, Steam), relecture complète code & sécurité par une 2e IA (4 points importants + finitions tous corrigés), **1 513 / 1 513** tests (189 fichiers) au vert deux fois de suite, `npm run typecheck` 0 erreur, `npm run build` et `npm run build:web` réussis, `npm run qa` Playwright 0 erreur (sombre/clair, 1440×900, 1100×700, 880×560, captures vérifiées visuellement).

**Reste à essayer sur Windows et Mac**
- Ouvrir la `0.3.75` installée sans saisir aucune clé dans Réglages : vérifier la Boutique (Soldes, Gratuits, Bundles, Fiche jeu avec Steam exact vs autres boutiques `~`, Recherche rapide `Ctrl+K`, Liste de souhaits et badge « Plus bas historique »).



