# Autres plateformes : Riot, Xbox, Battle.net, Ubisoft, GOG, EA, Amazon, Rockstar et ajout manuel — conception

Date : 2026-12-06 · Version de départ : 0.3.61 (ArcadeX) · Ancien n° 74 (« GOG / Xbox / ajout manuel ») repris et élargi.

## 1. Intention

Demande du propriétaire : « Rajoute d'autres connecteurs, par exemple Valorant, Xbox, etc., et fais un maximum de tests ».
ArcadeX réunit aujourd'hui **Steam + Epic** ; ses autres jeux (VALORANT, jeux du Game Pass PC, Battle.net…) n'y
apparaissent pas. Réussi = en ouvrant ArcadeX sur son PC, il voit **tous** ses jeux installés, chacun avec le logo de sa
plateforme, il peut les **lancer** depuis ArcadeX, et leur **temps de jeu** se remplit tout seul.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
1. Détecter les jeux **installés** de 8 lanceurs, sans connexion à un compte : Riot Games, Xbox (app Xbox / Game Pass PC /
   Microsoft Store, jeux GDK), Battle.net, Ubisoft Connect, GOG (Galaxy ou installeurs), EA app, Amazon Games,
   Rockstar Games Launcher.
2. **Ajout manuel** de n'importe quel jeu (`.exe`, raccourci `.lnk` / `.url`, appli `.app` sur Mac).
3. Pour chacun : Jouer, Installer (ouvre le lanceur), Désinstaller (lanceur), Ouvrir le dossier, page boutique quand elle existe.
4. Temps de jeu et sessions **mesurés par ArcadeX** (programme du jeu en cours), comme les jeux Epic sans temps (A2).
5. Fiche, genres, captures et jaquettes par la boutique Steam (même jeu, A1) ; SteamGridDB / IGDB en repli (déjà en place).
6. Partout dans l'interface : logo, couleur, nom, filtres, regroupement, stats, collections intelligentes, Mode salon.
7. Réglages : carte « Autres plateformes » (état de chaque connecteur, nombre de jeux, interrupteur) + jeux ajoutés à la main.
8. Un maximum de tests automatisés (chaque format lu, chaque connecteur, l'intégration, l'interface).

**Non-objectifs**
- Jeux possédés mais jamais installés (exigerait une connexion à chaque compte : Xbox Live, Riot, Battle.net…).
- Statistiques VALORANT / LoL (API Riot réservée aux applis validées par Riot), succès Xbox, mises à jour de ces jeux.
- itch.io et la base SQLite de GOG Galaxy / Amazon (pas de lecteur SQLite embarqué).

**Anti-objectifs**
- Lancer quoi que ce soit d'autre que le jeu demandé (aucune commande venue du rendu n'est exécutée telle quelle).
- Ralentir l'appli : une seule commande PowerShell pour tout le registre, par actualisation, jamais par jeu.
- Casser Steam / Epic : un connecteur en échec n'efface rien et ne bloque pas les autres.
- Afficher « 0 h » pour un temps inconnu (règle du projet : « — »).

## 3. Contraintes

- Aucun test possible ici sur un vrai Windows / Mac : tout ce qui touche au système est injecté (`StoreEnv` : lecture de
  fichiers, dossiers, registre, plateforme) et chaque format est testé avec des fichiers d'exemple conformes aux sources.
- Sources des formats : crate Rust libre `game-scanner` 1.1.1 (Riot, Battle.net, Ubisoft, Amazon, GOG), documentation
  Microsoft (MicrosoftGame.config, appxmanifest), algorithme connu de l'identifiant d'éditeur Windows (vérifié sur la valeur
  publique `8wekyb3d8bbwe`), format `.GamingRoot` (28 octets : « RGBX », nombre de dossiers, chemins UTF-16).
- Couleurs : jamais en dur dans `src/renderer` (test `color-tokens`) → jetons CSS `--riot`, `--xbox`…
- Identifiants de jeu stables (données perso, historique, synchro) : `riot:valorant`, `xbox:<Identity Name>`,
  `battlenet:<uid>`, `ubisoft:<id>`, `gog:<id>`, `ea:<contentId>`, `amazon:<productId>`, `rockstar:<titleId>`, `manual:<hex>`.

## 4. Approches envisagées

1. **Détection locale par lanceur (retenue)** : fichiers et registre que chaque lanceur écrit déjà. Rapide, sans compte,
   fonctionne hors ligne ; ne voit que les jeux installés (les jeux vus une fois restent « non installés »).
2. Connexion aux comptes (Xbox Live, GOG, Riot…) : bibliothèque complète, mais une connexion non officielle par service,
   fragile, et rien pour Riot (pas d'API de bibliothèque). Écartée pour cette version.
3. Lecture d'un agrégateur tiers (base de Playnite / GOG Galaxy 2) : dépend d'un autre logiciel installé et de SQLite. Écartée.

## 5. Conception

### 5.1 Plateformes (partagé)
- `Platform` = `'steam' | 'epic' | 'riot' | 'xbox' | 'battlenet' | 'ubisoft' | 'gog' | 'ea' | 'amazon' | 'rockstar' | 'manual'`.
- `src/shared/platforms.ts` : `PLATFORMS` (ordre d'affichage), `PLATFORM_INFO` (nom, lanceur, couleur `var(--…)`,
  `source: 'account' | 'local'`), `platformName`, `platformColor`, `isPlatform`, `STORE_PLATFORMS` (les 9 nouvelles).
- Tous les « Steam sinon Epic » du rendu et de `shared` passent par ces fonctions.

### 5.2 Lancement
- `Game.launch?: GameLaunch` (rempli par le processus principal seulement) :
  `{ play?: LaunchCommand; install?: LaunchCommand; uninstall?: LaunchCommand; store?: string; processNames?: string[] }`,
  `LaunchCommand = { url: string } | { exe: string; args?: string[]; cwd?: string } | { open: string }`.
- Exécution (`src/main/stores/launch.ts`) : `url` → `shell.openExternal` (schémas autorisés seulement : `uplay:`,
  `amazon-games:`, `goggalaxy:`, `origin2:`, `battlenet:`, `msxbox:`, `steam:`, `com.epicgames.launcher:`) ;
  `exe` → `spawn` détaché sans shell ; `open` → `shell.openPath` (raccourci / `.app`).
- Riot : `RiotClientServices.exe --launch-product=<p> --launch-patchline=<l>` (installer = même commande : le client
  propose l'installation) ; désinstaller : `--uninstall-product` / `--uninstall-patchline`.
- Xbox : `explorer.exe shell:AppsFolder\<PackageFamilyName>!<AppId>` ; installer : `msxbox://game/?productId=<StoreId>` ;
  boutique : `https://www.xbox.com/fr-CA/games/store/-/<StoreId>`.
- Battle.net : `Battle.net.exe --exec="launch <CODE>"` (Mac : `battlenet://<CODE>`).
- Ubisoft : `uplay://launch/<id>/0`, `uplay://install/<id>`, `uplay://uninstall/<id>`.
- GOG : programme principal de `goggame-<id>.info` (jeux sans DRM), repli `goggalaxy://openGameView/<id>`.
- EA : programme de `__Installer/installerdata.xml` (`<filePath>` avec préfixe `[HKEY…\Install Dir]` résolu), l'EA app
  démarre d'elle-même ; repli : programme de l'icône de désinstallation.
- Amazon : `amazon-games://play/<id>`. Rockstar : `Launcher.exe -launchTitleInFolder "<dossier>"`.
- Manuel : `.exe` → `exe`, `.lnk` / `.url` / `.app` → `open`.

### 5.3 Détection (`src/main/stores/`)
- `env.ts` : `StoreEnv` (lecture, liste de dossiers, existence, registre, plateforme, variables `ProgramData`, `LOCALAPPDATA`…).
- `registry.ts` : un seul PowerShell (UTF-8, `ConvertTo-Json`) lit les clés de désinstallation (HKLM 64/32 bits + HKCU) et
  quelques clés de lanceurs (Ubisoft `Installs`, GOG `Games`, Rockstar) → `RegistrySnapshot` ; analyseur testé (objet seul ou
  tableau, valeurs manquantes, sortie illisible = instantané vide).
- `riot.ts` : `<ProgramData>/Riot Games/Metadata/**/*.product_settings.yaml` (`product_install_full_path`) +
  `RiotClientInstalls.json` (`associated_client`, `rc_default`) ; Mac : `/Users/Shared/Riot Games`. Produits connus :
  `valorant` (VALORANT), `league_of_legends` (League of Legends), `bacon` (Legends of Runeterra), `lion` (2XKO) ; inconnu =
  nom du dossier. Programmes : `VALORANT-Win64-Shipping`, `League of Legends`, `LoR`…
- `xbox.ts` : `.GamingRoot` de chaque disque (`C:` à `Z:`) + `C:\XboxGames` + `C:\Program Files\ModifiableWindowsApps` ;
  chaque sous-dossier avec `Content\appxmanifest.xml` (ou `appxmanifest.xml`) : `Identity Name/Publisher/Version`,
  `DisplayName` (sinon `ShellVisuals DefaultDisplayName` de `MicrosoftGame.config`, sinon nom du dossier), `Application Id`,
  `StoreId` ; identifiant d'éditeur calculé (SHA-256 UTF-16LE, 8 octets, base32 Crockford).
- `battlenet.ts` : décodeur protobuf minimal de `Battle.net/Agent/product.db` (`product_installs` : `uid`, `product_code`,
  `settings.install_path`, état installé) ; `agent`, `bna`, `battle.net` ignorés ; table des codes de lancement.
- `ubisoft.ts` : `Ubisoft\Launcher\Installs\<id>` (`InstallDir`) + désinstallation `Uplay Install <id>` (`DisplayName`).
- `gog.ts` : désinstallation `<id>_is1` d'éditeur GOG.com et clé `GOG.com\Games\<id>` ; `goggame-<id>.info` (`name`, `playTasks`).
- `ea.ts` : désinstallation d'éditeur Electronic Arts avec `__Installer/installerdata.xml` (`contentID`, `gameTitle`, `filePath`).
- `amazon.ts` : désinstallation dont la commande contient `Amazon Game Remover.exe … -p <id>`.
- `rockstar.ts` : désinstallation d'éditeur Rockstar Games dont la commande contient `-uninstall=<titleId>` (lanceur et
  Social Club exclus).
- `manual.ts` : jeux ajoutés à la main (`manual-games.json`, propre à l'ordinateur, non synchronisé).
- `index.ts` : `loadStoreGames(env, enabled)` lance les connecteurs en parallèle, chacun isolé (une erreur = un message
  « Impossible de lire les jeux <Plateforme> » pour lui seul), et rend aussi l'état de chaque connecteur pour les Réglages.

### 5.4 Bibliothèque (`LibraryService`)
- Nouvelle dépendance facultative `loadStores` (absente dans les tests = jeux de ces plateformes gardés tels quels).
- Fusion par plateforme : un jeu vu une fois puis absent reste **non installé** (comme un jeu possédé Steam / Epic).
- Connecteur désactivé : ses jeux sont retirés de l'affichage (pas des données perso).
- Temps de jeu suivi pour toutes les plateformes autres que Steam : `runningTrackedGame` (chemins **et** noms de programmes,
  le dossier le plus long gagne), `withTrackedPlaytime`, `markLaunched`, dernière session.
- Jaquettes manquantes : recherche boutique Steam pour toutes les plateformes autres que Steam (une fois par jeu).
- `launchStoreGame(id, action)` ; `system.ts` accepte les nouveaux identifiants (`--play=`, liste de raccourcis).

### 5.5 Interface
- `PlatformBadge` / `PlatformIcon` : 11 logos simplifiés dessinés à la main (formes + lettres, pas les marques exactes).
- Filtres de la bibliothèque : une puce par plateforme **présente** ; regroupement « Plateforme » dans l'ordre de `PLATFORMS`.
- Stats : répartition par plateforme pour toutes ; fiche : ID de la plateforme, « Ouvrir <lanceur> » ; fenêtre « Installer » :
  « Ouvrir <lanceur> » ; Réglages : carte « Autres plateformes » + « Ajouter un jeu » (sélecteur de fichier du système).
- Démo : quelques jeux de chaque nouvelle plateforme (VALORANT, LoL, Forza Horizon 5, Overwatch 2…).

## 6. Laissé au constructeur
Ordre exact des fichiers, textes d'aide, forme des logos, découpage des tests.

## 7. À vérifier sur le PC de l'utilisateur
Chaque connecteur avec ses vrais jeux (chemins, titres, lancement), suivi du temps de VALORANT (programme protégé par
l'anti-triche : repli par nom de programme), lancement des jeux Game Pass par `shell:AppsFolder`, EA (programme direct).
