# PASSATION — Steammm

> **À lire en premier par toute IA (ou personne) qui reprend ce projet.**
> Ce fichier dit ce qui a été fait, ce qui est en cours et ce qui reste à faire.
> **Mets-le à jour à la fin de chaque étape** (section « État » + « Journal »), puis commit + push.

Dernière mise à jour : 2026-11-28 — **lot 1 des améliorations livré (n° 1 à 7, `c468222`)** ; 16 étapes + relecture finale + build Windows `.exe` validés + correctifs de relecture des étapes 7 et 8 appliqués + mise à jour de l'appli via GitHub Releases (version 0.2.0, tag `v0.2.0` présent sur le dépôt). L'utilisateur utilise l'appli avec **Steam + Epic connectés**. Exploration complète et **49 propositions d'amélioration** rédigées (`docs/propositions/2026-11-28-ameliorations.md`), l'utilisateur veut **toutes** les faire, une par une : feuille de route en section 8 bis et tickets GitHub #1 (suivi) à #50.

---

## 1. Le projet en bref

**Steammm** est une appli de bureau **Windows** (Electron + React) qui réunit dans une seule interface
tous les jeux de l'utilisateur sur **Steam** et **Epic Games**. Elle a un style sombre, moderne et fluide,
avec des fiches de jeu très remplies :
- images ;
- temps de jeu et dernière session ;
- succès ;
- note de la critique ;
- actus.

Elle propose aussi des stats avec graphiques, des catégories, un tri, et les actions
**Jouer / Installer / Mettre à jour**, que l'appli délègue au launcher officiel.

- Utilisateur : francophone, joue **uniquement sur Windows**, **uniquement Steam + Epic**.
- Usage **strictement personnel** : l'appli n'est pas destinée à être partagée.
- Interface **en français**. Nom de travail : **Steammm**.
- Inspiration : une vidéo de Benjamin Code (client de bibliothèque redessiné). On ne copie **pas** l'identité de Steam ou Epic.

## 2. Documents de référence (dans le dépôt)

| Document | Rôle |
|---|---|
| `docs/superpowers/specs/2026-11-28-game-library-design.md` | **Conception** (autorité) : objectifs, non-objectifs, sources de données, écrans |
| `docs/superpowers/plans/2026-11-28-game-library.md` | **Plan d'implémentation** en 16 étapes, avec signatures, tests et valeurs exactes |
| `docs/design/mockup/*.dc.html` | **Maquette validée** par l'utilisateur (« c'est exactement ce style que je veux »). Référence visuelle des étapes 8 à 15 |
| Maquette en ligne (privée, compte de l'utilisateur) | https://claude.ai/artifact/V5eSGGiicgqbqpKscqQWXp |
| `docs/propositions/2026-11-28-ameliorations.md` | **Propositions d'amélioration** (49 idées numérotées, mesures, défauts repérés avec emplacements dans le code, ordre conseillé). L'utilisateur choisit les numéros à faire |

## 3. Décisions prises avec l'utilisateur (ne pas remettre en question)

1. **Electron + React** (pas Tauri, pas une page web), parce qu'il faut lancer et installer des jeux depuis une vraie appli Windows.
2. **Epic : bibliothèque complète via la connexion non officielle** (méthode Legendary/Heroic).
   - L'identifiant client public du launcher Epic est intégré dans **un seul fichier** : `src/main/epic/constants.ts`.
   - L'utilisateur a accepté ce choix pour un usage perso, en sachant que c'est contraire aux conditions d'Epic.
3. **Mises à jour des jeux** : l'appli les détecte, le launcher les fait.
   - L'appli détecte les mises à jour : en local pour Steam via les `StateFlags` des ACF, et pour Epic en comparant les versions.
   - Le bouton ouvre le launcher, qui fait le téléchargement.
   - **Mise à jour de l'appli elle-même** (décision du 2026-11-28, remplace l'ancien non-objectif) : Steammm se met à jour depuis les **GitHub Releases** du dépôt `mizou5532/steammm`, que l'utilisateur rend **public** (aucun jeton). Pastille « Nouvelle version » dans la barre du haut → « Télécharger et installer » → « Redémarrer pour installer ». Voir la section « Publier une nouvelle version » et la spec §7.8.
4. **Catégories** : automatiques (genres et tags), plus des collections perso créées dans l'appli. Pas d'import des collections Steam.
5. **Notes de la critique** : Metacritic (via Steam) en priorité, sinon IGDB (identifiants Twitch de l'utilisateur, facultatif).
6. **Style** : celui de la maquette.
   - Fond `#07080c`, surfaces `#12141b`, texte `#f4f5f7`, gris `#a3a8b8`.
   - Accent jaune `#f5c542` (texte foncé `#14110a`), vert « joué récemment » `#3ddc84`, Steam `#66c0f4`, Epic `#e8e8e8`.
   - Titres en Manrope 800, texte en Inter, coins 14–22 px.
7. Un jeu présent sur les deux plateformes apparaît **deux fois**, chacun avec son badge.
8. Une donnée inconnue s'affiche « — », jamais 0.
9. **Distribution** : un `.exe` (NSIS) construit par GitHub Actions sur `windows-latest`. Pas de signature de code.

## 4. Comment on travaille

- **Branche de travail : `claude/peaceful-mayer-nfodoc`.** Ne pas pousser ailleurs sans l'accord de l'utilisateur. Le dépôt n'a pas encore de branche principale.
  - Session du 2026-11-28 (exploration + propositions) : branche **`claude/nifty-allen-pp24ke`**, imposée par la configuration de la session, partie de `305bf1f` (même point que `claude/peaceful-mayer-nfodoc`).
- **Méthode** : on suit le plan étape par étape. Pour chaque étape :
  - écrire les tests d'abord (TDD) ;
  - coder ;
  - lancer `npm test` + `npm run typecheck` (+ `npm run build` si le processus principal ou le preload change) ;
  - commit ;
  - faire relire (conformité au plan + qualité) ;
  - corriger si la relecture trouve des défauts importants.
- **Commandes** :
  - `npm install` (sous Linux : `ELECTRON_SKIP_BINARY_DOWNLOAD=1` si le binaire Electron ne se télécharge pas)
  - `npm test` (Vitest)
  - `npm run typecheck`
  - `npm run build`
  - `npm run dev` (appli Electron)
  - `npm run dev:web` (interface seule dans le navigateur, avec les données démo)
  - `npm run qa` (parcours QA exploratoire du rendu web via Playwright : OK/FAIL + audits, captures dans `screenshots/qa/`, sortie non nulle si un pas échoue ou si une erreur console/page survient)
- **Développement dans le cloud (Linux)** : impossible d'y tester Steam, Epic ou les protocoles `steam://`. Tout ce qui touche à Windows est isolé et surchargeable par variable d'environnement :
  - `STEAMMM_STEAM_PATH`
  - `STEAMMM_EPIC_MANIFESTS`
  - `STEAMMM_DEMO=1`
- Les tests de rendu React utilisent `// @vitest-environment jsdom` en tête de fichier.
- Messages de commit : `feat: …` / `fix: …` / `docs: …` / `chore: …`.

## 4 bis. Publier une nouvelle version

1. Augmenter `version` dans `package.json` (ex. `0.2.0` → `0.3.0`) et réécrire `build/release-notes.md` (notes en français, courtes : electron-builder les met dans la release, l'appli les montre dans la pastille) ; commit + push.
2. `git tag vX.Y.Z` (exactement la version de `package.json`), puis `git push origin vX.Y.Z`.
   **Si l'environnement refuse de pousser des tags** (cas des sessions IA dans le cloud) : lancer le workflow à la main,
   soit via l'API/outil GitHub (`workflow_dispatch` de `release.yml` sur la branche), soit dans GitHub › Actions › « Release (GitHub Releases) » › **Run workflow**.
   Le workflow crée alors lui-même le tag `v<version>` et refuse si ce tag existe déjà.
3. Le workflow `.github/workflows/release.yml` (tags `v*` ou lancement manuel, `windows-latest`) vérifie la version, lance typecheck + tests, **crée lui-même un seul brouillon** de release avec les notes de `build/release-notes.md` (il refuse si une release `vX.Y.Z` existe déjà), puis `electron-builder --win --publish always` y envoie `.exe`, `.exe.blockmap` et `latest.yml`. La dernière étape vérifie que ces trois fichiers sont bien sur la release, puis la rend publique (`--draft=false --latest`). Sans brouillon créé d'avance, electron-builder créait une release par fichier (défaut des 0.2.0 et 0.2.1). Si le workflow échoue en route, un brouillon peut rester sur GitHub : le supprimer avant de relancer.
4. Les applis installées voient la version au démarrage (après ~10 s) ou dans les 6 h : la pastille « Nouvelle version » apparaît.

- Les pushes de branche (`build-windows.yml`) restent en `--publish never` : ils ne publient jamais.
- La **première** installation se fait à la main depuis la page Releases (voir `README.md`).
- Le dépôt doit être **public** pour que l'appli lise les releases sans jeton.
- Test QA de la pastille dans l'aperçu web : `localStorage['steammm.demoAppUpdate'] = '1'` puis recharger (simule une 0.9.9 disponible ; `npm run qa` le fait).

## 5. État d'avancement (16 étapes)

| # | Étape | État | Commits |
|---|---|---|---|
| 1 | Squelette du projet (Electron, Vite 8, React 19, Tailwind 4, Vitest 5) | ✅ fait, relu | `ea86f21` |
| 2 | Logique pure : formatage FR, tri, filtres, recherche, catégories, stats (`src/shared/format.ts`, `library.ts`) | ✅ fait, relu | `6e23928` |
| 3 | Steam local : VDF, bibliothèques, jeux installés, état des mises à jour, surveillance (`src/main/steam/vdf.ts`, `local.ts`) | ✅ fait, relu, corrigé | `05baef0`, `88b847e` |
| 4 | API Steam + fournisseur Steam + HTTP/limiteur (`src/main/http.ts`, `steam/api.ts`, `steam/provider.ts`) | ✅ fait, relu | `f22a7cd` |
| 5 | Epic : manifests, connexion, API, versions, fournisseur (`src/main/epic/*`) | ✅ fait, relu, corrigé | `694fb3c`, `a611034` |
| 6 | IGDB + enrichissement (`src/main/igdb/client.ts`, `enrich.ts`) | ✅ fait, relu, corrigé | `f995c06`, `86972a5` |
| 7 | Stockage, LibraryService, launcher, IPC, preload, données démo | ✅ fait | `adcbbe1` |
| 8 | Pont rendu (`bridge.ts`), thème, barre du haut, recherche Ctrl+K | ✅ fait | `e3ec691` |
| 9 | `ArtImage` (images de secours) + `GameCover` | ✅ fait, relu | `d537978` |
| 10 | Accueil (bannière « Reprendre » + rangées) | ✅ fait, relu | `a1ff76f` |
| 11 | Bibliothèque (grille virtualisée, filtres, tri, collections) | ✅ fait, relu | `da7512d` |
| 12 | Fiche de jeu (stats, captures, actus, anneau de succès) | ✅ fait, relu | `762f7e3` |
| 13 | Panneau des mises à jour | ✅ fait, relu | `ac37ab4` |
| 14 | Page Stats (Recharts) | ✅ fait, relu | `28f8dc1` |
| 15 | Réglages + premier lancement (Steam, Epic, IGDB, mode démo) | ✅ fait, relu | `3e28dc9` |
| 16 | Script de captures, workflow GitHub Actions Windows (`.exe`), README + checklist Windows | ✅ fait, relu | `2a2d0bb` |

État des tests au dernier point stable (commit « fix: polish banner offset, achievements loop and details freshness », qui suit `110a6a6`) : **182 tests OK**, typecheck et build propres, 6 captures vérifiées sans erreur console + contrôle à 1100×800 (barre du haut sur une ligne, bandeau visible).

## 6. Règles et précisions ajoutées en cours de route

Elles complètent le plan. Les respecter.

- `SteammmApi` contient aussi **`startSteam()`** (ouvre `steam://open/main`) et `SettingsView.steam.detectedSteamId` (SteamID détecté localement).
- **Données démo** (`src/shared/demo.ts`, étape 7) :
  - steam:367520 Hollow Knight ;
  - steam:1030300 Silksong : joué le plus récemment, 2406 min, succès 16/52 ;
  - **exactement 3** jeux avec une mise à jour : 1 `available`, 1 `downloading` à 40 %, 1 `paused` ;
  - au moins 1 jeu non installé et au moins 6 jeux Epic.

  Les tests des étapes 8, 12, 13 et 16 en dépendent.
- **Mises à jour** : n'afficher une barre de progression que pour `downloading`, `paused` et `queued`. Steam garde parfois des octets périmés sur des jeux à jour.
- **Epic** :
  - seule une connexion refusée efface la session ; une erreur réseau ou 4xx/5xx sur les données la conserve ;
  - un jeu possédé sans fiche catalogue reste affiché (titre = appName) ;
  - un namespace en échec donne **une** erreur « Certains jeux Epic n'ont pas pu être chargés. ».
- **IGDB** : `cleanTitle` gère « Édition » (regex Unicode) ; seul un 401 de l'appel `games` déclenche un nouveau jeton.
- **Étape 7** :
  - `formatLastPlayed` doit renvoyer « — » si la date est illisible, et le tri doit traiter une date invalide comme nulle ;
  - LibraryService doit se réabonner à `watchSteamApps` si la liste des bibliothèques Steam change ;
  - les imports `electron` sont confinés à `src/main/index.ts`, `ipc.ts` (et éventuellement `electron-deps.ts`).
- **Réglages** : les opérations des réglages (`getSettings`, `saveSteam`, `epicLoginWithCode`, `epicLogout`, `saveIgdb`, `setDemo`) sont dans `src/main/settings-service.ts` (`SettingsService`). Il écrit via `LibraryService` (`updateSecrets`, `setDemoMode`) puis appelle `refreshSoon()` / `retryEnrichment()`.
- **Abonnement aux changements** : un seul `onLibraryChanged`, monté dans `Shell` via `useLibrarySync()` (`hooks.ts`). Il remplace `['library']` et remplace seulement le `.game` des fiches `['game', id]` en cache par le jeu de l'instantané (succès et actus gardés, **aucun rechargement ni appel réseau**). `useLibrary()` ne s'abonne plus. Une page testée seule doit appeler `useLibrarySync()` si le test attend des mises à jour en direct.
- **Mode démo dans Electron** : `play` / `install` / `update` rejettent avec `Error('demo')`. Le rendu traduit toute erreur d'action avec `actionErrorMessage` (`toast.ts`) : « Mode démo : action simulée » ou « L'action a échoué. Réessaie. ».
- **Mise à jour de l'appli** : `src/main/updater.ts` (`AppUpdateService`) reçoit un objet « updater » injecté (`autoUpdater` d'`electron-updater` seulement si `app.isPackaged`, sinon `null` → état `unsupported`). `electron-updater` n'est importé que dans `src/main/index.ts`. API : `getAppUpdate`, `checkAppUpdate`, `downloadAppUpdate`, `installAppUpdate`, `onAppUpdate` (canal `steammm:appUpdate`). Rendu : `useAppUpdate()` (`hooks.ts`), `AppUpdatePill` (barre du haut), carte « Application » des Réglages. L'installation lance `quitAndInstall(true, true)` (installation silencieuse puis relance).
- **Défilement des pages** (lot 1) : `Shell` (`App.tsx`) remet `main.scrollTop` à 0 à chaque nouvelle page (PUSH/REPLACE) et restaure la position mémorisée au retour (POP), via `scroll-memory.ts` (clé = `location.key`, réessai pendant ~30 images le temps que la grille grandisse). Les pages ne doivent pas gérer leur défilement elles-mêmes. Pas d'`AnimatePresence mode="wait"` : seule la page entrante a un fondu de 150 ms.
- **Images** (lot 1) : `ArtImage` garde en mémoire de session les URL chargées (affichées sans fondu) et en échec (non retentées) ; `resetArtCache()` pour les tests. Toute jaquette passe par `CoverArt` (jaquette verticale, sinon bannière entière sur fond flou, sinon dégradé titré) : ne plus mettre `art.header` dans une boîte 2:3.
- **Graphiques** : infobulles et survol via `chart-theme.ts` (`TOOLTIP_PROPS`, `BAR_CURSOR`, `AXIS`, `tint()`).
- **Images sur le disque (n° 9)** : toute image affichée passe par `imageSrc()` (`src/renderer/image-src.ts`) : dans Electron elle devient `steammm-img://img/?u=<adresse>` et le processus principal la sert via `ImageCache` (`src/main/image-cache.ts`, dossier `<userData>/cache/images`, 1 Go max, effacé par « Vider le cache »). Hôtes autorisés : CDN Steam, Epic, IGDB (sinon 403). Hors Electron, adresse du CDN inchangée. Toute nouvelle balise `<img>` doit utiliser `imageSrc()`.
- **Thèmes (n° 30)** : `appearance.ts` (`THEMES`, `loadAppearance` / `saveAppearance` / `applyAppearance`, clé localStorage `steammm.appearance`) pose `data-theme` sur `<html>` avant le premier rendu (`main.tsx`). Chaque thème est un bloc `[data-theme="…"]` de `styles.css` qui ne redéfinit que des jetons (« Nuit » = `:root`). Les aperçus de la section Apparence posent `data-theme` sur un élément. Les bannières (`Hero`) ont la classe `.on-scrim` : jetons sombres sur le thème Clair (logos lisibles) puis fondu vers `--page-bg`. Texte sur illustration de secours : `text-on-art`. Accent (n° 29) : `Appearance.accent` (`'theme'` = accent du thème) pose `data-accent` sur `<html>` ; blocs `[data-accent="…"]` placés **après** les thèmes dans `styles.css`. Zoom et densité (n° 34) : `Appearance.zoom` (0,9 / 1 / 1,1 / 1,25) passe par `SteammmApi.setZoom` (preload : `webFrame.setZoomFactor`) dans l'appli, par `style.zoom` ailleurs ; `Appearance.density` → `gridColumns()` dans `Library`. Animations, effet 3D, flou (n° 33) : `Appearance.motion` / `tilt` / `blur` → `data-motion` / `data-blur` sur `<html>`. **Toujours lire l'apparence avec `useAppearance()` et la changer avec `setAppearance()`** (magasin réactif). **Ne plus importer `useReducedMotion` de framer-motion** : utiliser `useReducedMotionPref()` (Windows + réglage Steammm).
- **Ambiance (n° 31)** : `ambient.ts` : `useAmbientColor(srcs, enabled)` lit l'illustration via `imageSrc` dans un canvas 32×32 (CORS : le protocole `steammm-img` renvoie `access-control-allow-origin: *`), `pickAmbientColor` / `toAccent` / `ambientStyle` sont purs et testés. `Hero` et `GameDetail` posent `--ambient` (et `--accent` / `--on-accent` si l'accent vaut `'auto'` « Couleur du jeu ») en style local. Couleurs écrites `color(srgb …)` (pas de `rgb(` : le test des couleurs l'interdit).
- **Fond ambiant (n° 32)** : `AmbientBackdrop` dans `Library` et `Stats` (parent `relative isolate`, fond en `-z-10`), seulement si `ambient` et `blur` sont actifs.
- **Transition jaquette → fiche (n° 8)** : `GameCover` enregistre sa position au clic (`recordCoverTransition`), `CoverZoom` (dans `GameDetail`) la lit avec `peekCoverTransition` puis la consomme dans un effet. Pour l'ajouter à d'autres cartes (accueil), appeler `recordCoverTransition(id, rect, image)` avant de naviguer.
- **Actualisation (n° 10)** : `LibraryService.refreshIfStale(ms)` appelé au focus de la fenêtre (`index.ts`, 5 min) ; `LibrarySnapshot.enrichment` = avancement de l'enrichissement (`{ done, total }` ou null), affiché par l'anneau et l'infobulle du bouton Actualiser (`formatRefreshedAt`).
- **Raccourcis (n° 11)** : `shortcuts.ts` (`useGlobalShortcuts`, monté dans `Shell` ; liste `SHORTCUTS` affichée par l'aide « ? » `ShortcutsHelp`). Tout nouveau raccourci va dans ce fichier ET dans `SHORTCUTS`. Grille : `GameCover` porte `data-index`, `Library.onGridKeyDown` gère les flèches. L'appli installée n'a plus de menu Electron (`Menu.setApplicationMenu(null)` si `app.isPackaged`).
- **Palette Ctrl+K (n° 12)** : `SearchPalette` mélange jeux (`paletteSearch` : titre puis studio, éditeur, genre, catégorie, collection, avec la raison) et commandes (liste `commands` du composant : y ajouter les futures commandes).
- **Filtres (n° 13)** : `LibraryQuery` + `queryGames` (`shared/library.ts` : plateformes en OU, le reste en ET), barre `LibraryFilters`, persistance et vues enregistrées dans `library-query.ts` (clés `steammm.library.query` et `steammm.library.views` ; l'ancien `steammm.library.filter` est relu une fois). `filterGames` / `autoCategories` ne servent plus à l'écran.
- **Couleurs (n° 28)** : **aucune couleur en dur** dans `src/renderer` (test `color-tokens.test.ts`). Tout passe par les jetons de `styles.css` : classes `bg-surface`, `text-subtle`, `text-soft`, `bg-popover/96`, `border-fg/10`… ou `var(--…)` / `color-mix(…)` dans les styles en ligne. `--fg` = couleur de contraste (blanc sur thème sombre) pour voiles, filets et survols ; seul le noir (ombres, voiles de fond) reste écrit en dur. Un thème = redéfinir les variables de `:root`.
- **Navigation** : la fenêtre principale ne quitte jamais la page de l'appli (`src/main/navigation.ts`, `will-navigate`). Les liens https s'ouvrent dans le navigateur, le reste est bloqué.

## 7. Petits défauts connus et état de la relecture finale

- `steam/api.ts` `getAchievements` : un 403 donne `null` (acceptable : stats privées).
- ✅ `steam/provider.ts` : avertissement journalisé (`console.warn`, sans secret) si la lecture des manifests locaux échoue (`5ee0a3c`).
- ✅ Limite de débit Steam dans les tests : `getAppDetails` accepte un `RateLimiter` injectable (défaut 1 600 ms en prod), suite accélérée d'environ 3 s (`5ee0a3c`).
- ✅ Epic (`5ee0a3c`) :
  - `readEpicInstalled` exclut désormais le namespace `ue` et les manifests DLC (`MainGameAppName !== AppName`) ;
  - `getCatalogItems` découpe les ids en lots de 50 ;
  - les erreurs de chargement par namespace sont journalisées (`console.warn`, sans jeton).
- ✅ Test anti-fuite de clé Steam renforcé avec une clé réaliste de 32 caractères hex (`5ee0a3c`).
- ✅ Correctifs des relectures des étapes 7 et 8, restés non appliqués lors du changement d'IA (`366a439` → `5ec167a`) :
  - garde `will-navigate` sur la fenêtre principale (`366a439`) ;
  - bandeau d'erreur placé sous la barre du haut flottante sur l'accueil et la fiche (`ba3b79c`) ;
  - fiche de jeu mise à jour quand la bibliothèque change (`36db828`, puis sans rechargement réseau dans le dernier correctif) ; `details()` n'émet plus `changed` si le résumé des succès est inchangé ;
  - toast « Mode démo : action simulée » dans Electron (`3bbee05`) ;
  - réglages déplacés dans `SettingsService` (`ce49e36`), avec tests du mappage d'erreurs (`288b9c7`) ;
  - course entre l'enrichissement et l'enregistrement de la session Epic (`0027c7e`) ;
  - succès Steam chargés en arrière-plan pour les 10 jeux joués le plus récemment, et eux seuls (les autres à l'ouverture de leur fiche), spec §7.2 (`1657230`) ;
  - `secrets.bin` illisible sauvegardé en `secrets.bin.bak` avant écrasement, avertissement si `safeStorage` est indisponible (`5ec167a`). Limite : il n'y a qu'**une** sauvegarde. Un nouvel incident plus tard (fichier de nouveau illisible) écrase le `secrets.bin.bak` précédent.
- `library-service.ts` fait encore ~550 lignes : les réglages sont sortis, mais les succès en arrière-plan ont été ajoutés.
- ✅ **Défauts repérés lors de l'exploration du 2026-11-28** (n° 1 à 6, **corrigés** dans `c468222`, lot 1) :
  - une page s'ouvre déjà défilée si la précédente l'était (`App.tsx` ne remet jamais `main.scrollTop` à zéro) ;
  - « Retour » vers la bibliothèque perd la position (1 300 px → 0) ;
  - le fondu de 300 ms des images (`ArtImage`) est rejoué à chaque montage, même pour une image déjà chargée ;
  - infobulles Recharts de la page Stats illisibles (valeurs en noir sur fond sombre) ;
  - jaquette absente : la bannière horizontale est recadrée en 2:3 (titre coupé) ;
  - rangée « Mieux notés, jamais lancés » de l'accueil sans limite (109 cartes avec 1 500 jeux).
- Données : la « dernière session » Epic est toujours `null` (`epic/provider.ts`), donc les jeux Epic n'apparaissent jamais dans « Reprendre » ni avec le point vert.

## 8. Ce qui reste à faire après les 16 étapes

1. ✅ **Relecture finale de toute la branche** + audit sécurité/architecture + corrections de la section 7 (`5ee0a3c`).
2. Ouvrir une **pull request** (brouillon) quand une branche principale existe, ou demander à l'utilisateur.
3. **Test réel par l'utilisateur sous Windows**, avec la checklist du `README.md` (étape 16) :
   - détection des jeux Steam ;
   - Jouer / Installer ;
   - connexion Epic ;
   - mises à jour.
4. Corriger ce que ce test révèle. Les URL exactes de protocole pour « Mettre à jour » sont à confirmer sous Windows.
5. **Mise à jour de l'appli** : l'utilisateur rend le dépôt public, installe la 0.2.0 depuis la première release (tag `v0.2.0` à pousser), puis une 0.2.1 de test doit faire apparaître la pastille. Non testable sous Linux (appli empaquetée Windows uniquement).
   - 2026-11-28 : le tag `v0.2.0` existe sur le dépôt et l'utilisateur dit avoir connecté Steam et Epic dans l'appli.
6. **Propositions d'amélioration** : l'utilisateur a décidé de **toutes** les faire, une par une (feuille de route : section 8 bis, tickets GitHub #1 à #50). Ensuite, pour chaque lot retenu : design court validé, puis plan, puis code (méthode superpowers, TDD). Ordre conseillé : correctifs 1 à 7, puis Apparence (28 → 29, 30, 31, 34), puis grande bibliothèque (13, 14, 18).

## 8 bis. Feuille de route des 49 améliorations

L'utilisateur prévoit de **toutes** les faire, **une par une**. Détail, constats et emplacements dans le code :
`docs/propositions/2026-11-28-ameliorations.md`. Sur GitHub : ticket « feuille de route »
[#1](https://github.com/mizou5532/steammm/issues/1), avec un sous-ticket par idée (**idée n° N = ticket #N+1**).

**Ordre** (décidé avec l'utilisateur le 2026-11-28 : on suit les dépendances, pas les numéros) :
1. ✅ Lot 1 — correctifs : 1 → 7.
   - ✅ 28, ✅ 9, ✅ 30, ✅ 29, ✅ 34, ✅ 33, ✅ 31 faits. Suivant : 32.
2. Fondations et apparence : 28 → 9 → 30 → 29 → 34 → 33 → 31 → 32.
3. **En cours** — Fluidité et navigation : 8 → 10 → 11 → 12 → 13 → 14 → 15 → 16.
   - ✅ 8, ✅ 10, ✅ 11, ✅ 12, ✅ 13 faits. Suivant : 14.
4. Bibliothèque et fiches : 17 → 18 → 46 → 19 → 20 → 21 → 22 → 23 → 24 → 26.
5. Suivi du jeu : 40 → 41 → 42 → 25 → 27 → 43 → 44 → 45 → 47 → 48.
6. Finitions : 35 → 36 → 37 → 38 → 39 → 49.

Pourquoi : 28 (couleurs centralisées) avant toute nouvelle interface, sinon chaque nouvel écran ajoute des couleurs en dur à reprendre ;
9 (cache disque) avant 31 (lire les pixels des images Steam) ; 30 (section Apparence) avant 33-34 ; 22 et 40 avant 25 ;
41 (historique) avant 27 et 44 ; 11 (clavier) avant 49.

**Versions** : l'utilisateur veut des versions **régulières** : publier une version (voir §4 bis) à la fin de chaque idée ou petit lot,
avec des notes en français dans `build/release-notes.md` (affichées dans la pastille « Nouvelle version »).

**Règles** : tests d'abord ; un commit par idée ou par petit lot ; à la livraison, cocher ici (✅ + commit),
mettre le journal à jour, commenter puis fermer le ticket GitHub correspondant.

Sections : A correctifs · B fluidité · C navigation · D affichage · E thèmes · F Windows · G nouvelles fonctions.

| N° | Section | Idée | Lot | Effort | Ticket | État |
|---|---|---|---|---|---|---|
| 1 | A | La page s'ouvre déjà défilée | 1 | petit | [#2](https://github.com/mizou5532/steammm/issues/2) | ✅ `c468222` |
| 2 | A | « Retour » perd la position dans la bibliothèque | 1 | petit | [#3](https://github.com/mizou5532/steammm/issues/3) | ✅ `c468222` |
| 3 | A | Les jaquettes re-clignotent à chaque retour | 1 | petit | [#4](https://github.com/mizou5532/steammm/issues/4) | ✅ `c468222` |
| 4 | A | Infobulles des graphiques illisibles (Stats) | 1 | petit | [#5](https://github.com/mizou5532/steammm/issues/5) | ✅ `c468222` |
| 5 | A | Jaquette absente : bannière recadrée, titre coupé | 1 | petit | [#6](https://github.com/mizou5532/steammm/issues/6) | 🟡 jaquette composée ✅ `c468222` ; reste : adresses d\'images « hachées » des jeux récents (ticket #6 ouvert) |
| 6 | A | Rangée « Mieux notés, jamais lancés » sans limite (+ pastille « Bibliothèque » sur l'accueil) | 1 | petit | [#7](https://github.com/mizou5532/steammm/issues/7) | ✅ `c468222` |
| 7 | B | Changements de page trois fois plus rapides (fondu croisé) | 1 | petit | [#8](https://github.com/mizou5532/steammm/issues/8) | ✅ `c468222` |
| 8 | B | Transition « jaquette → fiche » | 4 | moyen | [#9](https://github.com/mizou5532/steammm/issues/9) | ✅ `70b4be5` |
| 9 | B | Cache d'images sur le disque + couleur dominante en attente | — | moyen | [#10](https://github.com/mizou5532/steammm/issues/10) | ✅ `17e95cd` |
| 10 | B | Actualisation automatique au focus, « Actualisé il y a… », avancement de l'enrichissement | — | petit | [#11](https://github.com/mizou5532/steammm/issues/11) | ✅ `66dd9b5` (parallaxe et découpage du paquet JS : pas faits, mineurs) |
| 11 | C | Boutons latéraux de la souris et raccourcis clavier (+ aide « ? ») | — | moyen | [#12](https://github.com/mizou5532/steammm/issues/12) | ✅ `223d9f5` |
| 12 | C | Ctrl+K en vraie palette de commandes | — | moyen | [#13](https://github.com/mizou5532/steammm/issues/13) | ✅ `a4eb953` |
| 13 | C | Filtres combinables et compacts, vues enregistrées | 3 | moyen | [#14](https://github.com/mizou5532/steammm/issues/14) | ✅ `43ba48e` |
| 14 | C | Gérer les collections (renommer, supprimer, sélection multiple) | 3 | moyen | [#15](https://github.com/mizou5532/steammm/issues/15) | ⬜ à faire |
| 15 | C | Fiche précédente / suivante | — | petit | [#16](https://github.com/mizou5532/steammm/issues/16) | ⬜ à faire |
| 16 | C | Rangées de l'accueil : flèches, fondu au bord, molette | — | petit | [#17](https://github.com/mizou5532/steammm/issues/17) | ⬜ à faire |
| 17 | D | Modes d'affichage : grille réglable, liste, regroupements | — | moyen à gros | [#18](https://github.com/mizou5532/steammm/issues/18) | ⬜ à faire |
| 18 | D | Catégories automatiques pertinentes (genres, tags populaires) | 3 | petit à moyen | [#19](https://github.com/mizou5532/steammm/issues/19) | ⬜ à faire |
| 19 | D | Fiche Epic moins vide | — | petit à moyen | [#20](https://github.com/mizou5532/steammm/issues/20) | ⬜ à faire |
| 20 | D | Panneau « Infos » et « Dans ta bibliothèque aussi » | — | petit | [#21](https://github.com/mizou5532/steammm/issues/21) | ⬜ à faire |
| 21 | D | « Mes captures » (captures Steam locales) | — | moyen | [#22](https://github.com/mizou5532/steammm/issues/22) | ⬜ à faire |
| 22 | D | Succès plus riches (rareté, anti-spoil, toute la bibliothèque) | 4 | moyen | [#23](https://github.com/mizou5532/steammm/issues/23) | ⬜ à faire |
| 23 | D | Avis des joueurs Steam | — | petit à moyen | [#24](https://github.com/mizou5532/steammm/issues/24) | ⬜ à faire |
| 24 | D | Bande-annonce en fond de fiche | — | moyen | [#25](https://github.com/mizou5532/steammm/issues/25) | ⬜ à faire |
| 25 | D | Accueil plus vivant (bannière tournante, nouvelles rangées) | — | moyen | [#26](https://github.com/mizou5532/steammm/issues/26) | ⬜ à faire |
| 26 | D | Vrai avatar Steam | — | petit | [#27](https://github.com/mizou5532/steammm/issues/27) | ⬜ à faire |
| 27 | D | Stats plus parlantes | — | petit à moyen | [#28](https://github.com/mizou5532/steammm/issues/28) | ⬜ à faire |
| 28 | E | Préalable aux thèmes : centraliser les couleurs (174 en dur) | 2 | moyen | [#29](https://github.com/mizou5532/steammm/issues/29) | ✅ `c304392` |
| 29 | E | Couleur d'accent au choix | 2 | petit | [#30](https://github.com/mizou5532/steammm/issues/30) | ✅ `38531a0` |
| 30 | E | Thèmes prêts à l'emploi + section « Apparence » | 2 | moyen | [#31](https://github.com/mizou5532/steammm/issues/31) | ✅ `86d8aed` |
| 31 | E | Ambiance dynamique | 2 | moyen | [#32](https://github.com/mizou5532/steammm/issues/32) | ✅ `b944ca6` |
| 32 | E | Fond ambiant | — | petit | [#33](https://github.com/mizou5532/steammm/issues/33) | ✅ `f05ed27` |
| 33 | E | Effets au survol et réglage des animations | — | petit à moyen | [#34](https://github.com/mizou5532/steammm/issues/34) | ✅ `400b44c` |
| 34 | E | Taille de l'interface et densité | 2 | petit | [#35](https://github.com/mizou5532/steammm/issues/35) | ✅ `33d1c02` |
| 35 | E | Images personnalisées par jeu | — | moyen | [#36](https://github.com/mizou5532/steammm/issues/36) | ⬜ à faire |
| 36 | F | Vrais boutons de fenêtre Windows 11 (Snap) | — | petit | [#37](https://github.com/mizou5532/steammm/issues/37) | ⬜ à faire |
| 37 | F | Mémoriser taille, position et état de la fenêtre | — | petit | [#38](https://github.com/mizou5532/steammm/issues/38) | ⬜ à faire |
| 38 | F | Barre des tâches, zone de notification, démarrage, notifications | — | moyen | [#39](https://github.com/mizou5532/steammm/issues/39) | ⬜ à faire |
| 39 | F | Effet de verre Windows 11 (Mica / Acrylic) | — | petit à moyen | [#40](https://github.com/mizou5532/steammm/issues/40) | ⬜ à faire |
| 40 | G | Statut par jeu, note perso et notes | — | moyen | [#41](https://github.com/mizou5532/steammm/issues/41) | ⬜ à faire |
| 41 | G | Historique, calendrier d'activité, jeux Epic dans « Reprendre » | 4 | moyen à gros | [#42](https://github.com/mizou5532/steammm/issues/42) | ⬜ à faire |
| 42 | G | « En jeu » en direct et durée des sessions | — | moyen | [#43](https://github.com/mizou5532/steammm/issues/43) | ⬜ à faire |
| 43 | G | « Je ne sais pas à quoi jouer » | — | petit | [#44](https://github.com/mizou5532/steammm/issues/44) | ⬜ à faire |
| 44 | G | Récap annuel « Ton année 2026 » | — | moyen | [#45](https://github.com/mizou5532/steammm/issues/45) | ⬜ à faire |
| 45 | G | Gestion du stockage | — | moyen | [#46](https://github.com/mizou5532/steammm/issues/46) | ⬜ à faire |
| 46 | G | Masquer des jeux et regrouper les doublons | 3 | moyen | [#47](https://github.com/mizou5532/steammm/issues/47) | ⬜ à faire |
| 47 | G | Badge « Nouveau » | — | petit | [#48](https://github.com/mizou5532/steammm/issues/48) | ⬜ à faire |
| 48 | G | Jeux gratuits Epic de la semaine | — | petit | [#49](https://github.com/mizou5532/steammm/issues/49) | ⬜ à faire |
| 49 | G | Mode salon (manette) | — | gros | [#50](https://github.com/mizou5532/steammm/issues/50) | ⬜ à faire |

## 9. Journal

- 2026-11-28 — Conception discutée et validée, plan en 16 étapes écrit, maquette (4 écrans) validée par l'utilisateur. Étapes 1 à 6 faites et relues. Étape 7 lancée.
- 2026-11-28 — Étapes 7 et 8 déjà commitées (`adcbbe1`, `e3ec691`), vérifiées (139 tests OK). Étape 9 (`ArtImage` + `GameCover`, `d537978`) faite et testée (143 tests OK).
- 2026-11-28 — Étape 10 (`Hero` + `Home`, `a1ff76f`) faite et testée (145 tests OK).
- 2026-11-28 — Étape 11 (`Library` + `GameMenu`, `da7512d`) faite et testée (149 tests OK).
- 2026-11-28 — Étape 12 (`GameDetail`, `StatTiles`, `AchievementRing`, `Carousel`, `762f7e3`) faite et testée (153 tests OK).
- 2026-11-28 — Étape 13 (`UpdatesPanel` + `TopBar`, `ac37ab4`) faite et testée (155 tests OK).
- 2026-11-28 — Étape 14 (`Stats` avec Recharts, `28f8dc1`) faite et testée (156 tests OK).
- 2026-11-28 — Étape 15 (`Settings` + redirection premier lancement, `3e28dc9`) faite et testée (159 tests OK).
- 2026-11-28 — Étape 16 (`scripts/screenshots.mjs`, `electron-builder.yml`, workflow Windows `.exe`, `README.md`, icônes `build/icon.{png,ico}`, correctifs visuels issus des 6 captures, `2a2d0bb`) faite et vérifiée.
- 2026-11-28 — Relecture finale et durcissement (`5ee0a3c`) : lots de 50 ids catalogue Epic, filtrage manifests UE/DLC, logs `console.warn` sans secret, test anti-fuite Steam 32 car., accélération tests Steam, pont démo réactif et bouton Accueil dans `TopBar` (161 tests OK, 6 captures 0 erreur console).
- 2026-11-28 — Correctif CI Windows (`9254f2f`) : `--publish never` + `publish: null` pour empêcher la publication GitHub implicite d'`electron-builder` (l'installeur `Steammm-Setup-0.1.0.exe` est bien généré).
- 2026-11-28 — Build Windows GitHub Actions **vert** (run `46127822924`, https://github.com/mizou5532/steammm/actions/runs/46127822924) : 161 tests OK sous Windows, artefact `Steammm-Windows-Installer` (~128 Mo, `.exe` NSIS) prêt à télécharger et tester.
- 2026-11-28 — Correctifs des relectures des étapes 7 et 8 (`366a439` → `5ec167a`) : navigation, bandeau d'erreur, fiche rafraîchie, mode démo Electron, `SettingsService`, course enrichissement / session Epic, succès en arrière-plan, sauvegarde de `secrets.bin` (180 tests OK, typecheck et build propres, 6 captures 0 erreur console).
- 2026-11-28 — Décisions sur la relecture : la fiche ouverte n'est plus rechargée à chaque changement (seul son jeu est remplacé depuis l'instantané, sans appel réseau) ; succès en arrière-plan limités aux 10 jeux Steam joués le plus récemment (180 tests OK, typecheck et build propres, 6 captures 0 erreur console).
- 2026-11-28 — Finitions de relecture : la barre du haut ne passe plus à la ligne (champ de recherche qui rétrécit, pseudo tronqué) et le bandeau d'erreur flottant est calé à 82 px, vérifié en capture 1100×800 ; les succès déjà chargés sont gardés si le mode démo s'active pendant le chargement en arrière-plan ; `details()` renvoie l'état actuel du jeu (182 tests OK, typecheck et build propres, 6 captures 0 erreur console).
- 2026-11-28 — Passe QA exploratoire (rendu web, démo) et correctifs : barre du haut opaque (fond `#07080c` 85 %, flou, filet) dès 24 px de défilement sur l'accueil et la fiche ; routes inconnues redirigées vers `/` ; `role="menuitem"` sur « Nouvelle collection… ». Script rejouable ajouté : `npm run qa` (`scripts/qa-explore.mjs`).
- 2026-11-28 — Mise à jour de l'appli elle-même (demande de l'utilisateur) : `electron-updater` + GitHub Releases (`mizou5532/steammm`, public, sans jeton), `AppUpdateService` testé avec un faux updater, pastille « Nouvelle version » + popover (notes, progression, « Redémarrer pour installer », « Réessayer »), carte « Application » dans les Réglages, simulation démo (`steammm.demoAppUpdate`), workflow `release.yml` sur les tags `v*`, version 0.2.0 (`d5c3c03`, `744a1a3` ; 214 tests OK, typecheck et build propres, `npm run qa` OK avec 4 pas « app update », 0 erreur console). Aucun tag créé : la première release reste à publier.
- 2026-11-28 — Correctifs de relecture de la mise à jour de l'appli (`392e27a` + commit ci suivant) : une nouvelle recherche garde la version connue (la pastille ne disparaît plus toutes les 6 h, et un échec de recherche restaure l'état précédent) ; le popover se referme quand plus rien n'est en attente ; « Réessayer » relance l'action qui a échoué (`failedAction`) ; vérifications arrêtées à la fermeture ; entités numériques hors plage gardées telles quelles dans les notes ; releases créées en brouillon puis rendues publiques après l'envoi des fichiers (221 tests OK, typecheck et build propres, `npm run qa` OK).
- 2026-11-28 — Exploration complète à la demande de l'utilisateur (qui a connecté Steam et Epic) : lecture de tout le code, aperçu web en démo piloté par Playwright (~50 captures en 1100×800, 1440×900, 1920×1080, 2560×1440, images du CDN Steam remplacées par des illustrations générées car le CDN est bloqué dans le conteneur) et bibliothèque simulée de 1 500 jeux injectée via `window.steammm`. Mesures : grille à 60 images/s avec 1 500 jeux, changement de page ~470 ms, 6 défauts repérés (section 7). **49 propositions** numérotées dans `docs/propositions/2026-11-28-ameliorations.md`. Aucun code modifié. Branche `claude/nifty-allen-pp24ke`.
- 2026-11-28 — L'utilisateur veut **toutes** les améliorations, une par une : feuille de route ajoutée (section 8 bis) et 50 tickets GitHub créés (#1 suivi, idée n° N = ticket #N+1 ; pas d'étiquettes, l'outil ne peut pas en créer). **Lot 1 livré** (`c468222`) : n° 1-2 défilement (nouvelle page en haut, position restaurée au retour), n° 3 plus de fondu rejoué sur les images déjà vues, n° 4 infobulles lisibles, n° 5 jaquette composée (`CoverArt`), n° 6 rangée limitée à 15 + « Tout voir (N) » + pastille « Bibliothèque » corrigée, n° 7 fondu d'entrée de 150 ms sans attente (changement de page ~470 ms → ~200 ms). 233 tests OK (12 nouveaux), typecheck et build propres, vérifié dans le navigateur (0 erreur console). **Prochaine étape : lot 2 (n° 28 « centraliser les couleurs », puis 29, 30, 31, 34).**
- 2026-11-28 — Version **0.2.1** lancée par le workflow : **publication cassée** (même défaut qu'en 0.2.0) : electron-builder envoie ses fichiers en parallèle et chaque envoi crée sa release (« release doesn't exist ») → deux brouillons par version, la release rendue publique n'a que le `.blockmap` (ni `.exe` ni `latest.yml`) : l'appli installée ne voit pas la mise à jour. Correctif de `release.yml` : le workflow crée lui-même un brouillon unique avec les notes, refuse une release déjà existante, vérifie les trois fichiers sur la release avant de la rendre publique (`--latest`). Releases cassées v0.2.0 / v0.2.1 (publiques et brouillons en double) à supprimer à la main sur GitHub par l'utilisateur. **N° 28 fait** (`c304392`) : 21 écrans comparés au pixel près avant / après (identiques sauf version affichée, dégradés des badges de succès et teintes des graphiques, écart max 26/255, désormais dérivés de l'accent). 235 tests OK. Version **0.2.2** (lot 1 + n° 28) publiée avec le workflow corrigé.
- 2026-11-28 — **N° 9 fait** (`17e95cd`) : cache d'images sur le disque (protocole `steammm-img`, `ImageCache`). Vérifié dans la **vraie appli Electron** lancée ici (binaire Electron installé via `node node_modules/electron/install.js`, écran virtuel `xvfb-run`, pilotage Playwright `_electron`, mode démo) : images passées par le protocole, hôte refusé → 403, CDN Steam injoignable depuis le conteneur → 502 puis image de secours, aucune erreur console. Téléchargement réel à confirmer sous Windows. 245 tests OK.
- 2026-11-28 — **0.2.2 publiée correctement** avec le workflow réparé (un seul brouillon, `.exe` + `.blockmap` + `latest.yml` + notes en français), puis **0.2.3** (n° 9). **N° 30 fait** (`86d8aed`) : 5 thèmes (Nuit, OLED, Ardoise, Néon, Clair) + section « Apparence » des Réglages avec aperçus ; vérifiés en captures sur accueil, bibliothèque, fiche, stats, réglages ; Nuit identique au pixel près hors nouvelle section. Version **0.3.0**. 250 tests OK.
- 2026-11-28 — **N° 29 fait** (`38531a0`) : couleur d'accent au choix (Celle du thème, Or, Cyan, Violet, Menthe, Corail, Rouge, Rose) dans Réglages → Apparence. Version 0.3.1 (avec le n° 34). 254 tests OK.
- 2026-11-28 — **N° 34 fait** (`33d1c02`) : taille de l'interface (90 à 125 %, zoom natif Electron) et densité de la grille dans Réglages → Apparence. Vérifié dans la vraie appli Electron (relance : zoom, thème et accent retenus ; barre du haut entière à 1100 px avec 125 %). Version **0.3.1** = n° 29 + 34. 258 tests OK.
- 2026-11-28 — **N° 33 fait** (`400b44c`) : animations Complètes / Réduites / Aucune, effet 3D au survol des jaquettes (option), flou et transparence désactivables ; magasin réactif d'apparence. Version 0.3.2 (avec le n° 31). 263 tests OK.
- 2026-11-28 — **N° 31 fait** (`b944ca6`) : ambiance aux couleurs du jeu (halo, teinte de la fiche) et accent « Couleur du jeu » ; vérifié en captures. Version **0.3.2** = n° 33 + 31. 268 tests OK.
- 2026-11-28 — **N° 32 fait** (`f05ed27`) : fond ambiant (dernier jeu flouté) derrière Bibliothèque et Stats. **Étape « Fondations et apparence » terminée** (28, 9, 30, 29, 34, 33, 31, 32). Version **0.3.3**. 271 tests OK. Suivant : étape 3, n° 8 (transition jaquette → fiche).
- 2026-11-28 — 0.3.2 publiée ; 0.3.3 lancée. **N° 8 fait** (`70b4be5`) : la jaquette cliquée grandit jusqu'à la bannière de la fiche puis s'efface. Version 0.3.4 (avec le n° 10). 274 tests OK.
- 2026-11-28 — **N° 10 fait** (`66dd9b5`) : actualisation au retour sur l'appli (si > 5 min), « Actualisée il y a … » et avancement de la récupération des infos des jeux sur le bouton Actualiser. Version **0.3.4** = n° 8 + 10. 278 tests OK.
- 2026-11-28 — **N° 11 fait** (`223d9f5`) : boutons latéraux de la souris, Ctrl+1/2/3, Ctrl+,, Alt+←/→, F5, Ctrl+=/−/0, flèches dans la grille, Ctrl+Entrée, aide « ? ». Version **0.3.5**. 284 tests OK.
- 2026-11-28 — 0.3.4 publiée, 0.3.5 lancée. **N° 12 fait** (`a4eb953`) : palette Ctrl+K (jeux récents, recherche par studio / genre / collection, commandes, Ctrl+Entrée = jouer). Version **0.3.6**. 289 tests OK.
- 2026-11-28 — 0.3.5 publiée, 0.3.6 lancée. **N° 13 fait** (`43ba48e`) : filtres combinables, champ « Filtrer… », menus Genres / Collections, puces actives avec ✕, vues enregistrées. Version **0.3.7**. 297 tests OK.
