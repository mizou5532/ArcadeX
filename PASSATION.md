# PASSATION — Steammm

> **À lire en premier par toute IA (ou personne) qui reprend ce projet.**
> Ce fichier dit ce qui a été fait, ce qui est en cours et ce qui reste à faire.
> **Mets-le à jour à la fin de chaque étape** (section « État » + « Journal »), puis commit + push.

Dernière mise à jour : 2026-11-28 — 16 étapes + relecture finale + build Windows `.exe` validés + correctifs de relecture des étapes 7 et 8 appliqués + mise à jour de l'appli via GitHub Releases (version 0.2.0, tag `v0.2.0` présent sur le dépôt). L'utilisateur utilise l'appli avec **Steam + Epic connectés**. Exploration complète et **49 propositions d'amélioration** rédigées (`docs/propositions/2026-11-28-ameliorations.md`), **en attente de son choix** : aucun code modifié depuis.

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

1. Augmenter `version` dans `package.json` (ex. `0.2.0` → `0.3.0`) ; commit + push.
2. `git tag vX.Y.Z` (exactement la version de `package.json`), puis `git push origin vX.Y.Z`.
   **Si l'environnement refuse de pousser des tags** (cas des sessions IA dans le cloud) : lancer le workflow à la main,
   soit via l'API/outil GitHub (`workflow_dispatch` de `release.yml` sur la branche), soit dans GitHub › Actions › « Release (GitHub Releases) » › **Run workflow**.
   Le workflow crée alors lui-même le tag `v<version>` et refuse si ce tag existe déjà.
3. Le workflow `.github/workflows/release.yml` (tags `v*`, `windows-latest`) vérifie que le tag correspond à `package.json`, lance typecheck + tests, puis `electron-builder --win --publish always` crée la release GitHub **en brouillon** (`releaseType: draft`) avec `.exe`, `.exe.blockmap` et `latest.yml`. Après vérification de ces trois fichiers, la dernière étape `gh release edit "vX.Y.Z" --draft=false` rend la release publique : la dernière release publique n'est donc jamais une release sans `latest.yml`. Si le workflow échoue en route, un brouillon peut rester sur GitHub : le supprimer (ou corriger et relancer le workflow) avant de retaguer.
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
- **Défauts repérés lors de l'exploration du 2026-11-28** (non corrigés : n° 1 à 6 de `docs/propositions/2026-11-28-ameliorations.md`, avec emplacements dans le code) :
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
6. **Propositions d'amélioration** : l'utilisateur choisit parmi les 49 idées numérotées de `docs/propositions/2026-11-28-ameliorations.md`. Ensuite, pour chaque lot retenu : design court validé, puis plan, puis code (méthode superpowers, TDD). Ordre conseillé : correctifs 1 à 7, puis Apparence (28 → 29, 30, 31, 34), puis grande bibliothèque (13, 14, 18).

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
