# ArcadeX sur Mac + synchronisation PC ↔ Mac — conception

Date : 2026-11-29 · Version de départ : 0.3.48

## 1. Intention

L'utilisateur a aussi un MacBook. Il veut y retrouver ArcadeX pour lancer les jeux disponibles sur Mac,
synchronisé avec l'appli de son PC Windows. Il a dit « on se lance » après une étude de faisabilité
qui présentait 3 parties, 3 limites et les choix par défaut repris ci-dessous.

## 2. Décisions

### Prises avec l'utilisateur

- On fait les 3 parties :
  - l'appli sur Mac ;
  - les jeux compatibles Mac ;
  - la synchronisation.

### Choix de Claude, annoncés et modifiables

- **Synchro** : un dossier que l'utilisateur choisit dans les Réglages, sur les deux machines. Il marche avec OneDrive, iCloud Drive, Dropbox ou Google Drive. Ni serveur ni compte.
- **Pas de certificat Apple** pour l'instant.
  - L'appli Mac est signée « ad hoc » (sans Apple), ce qui suffit pour qu'elle s'ouvre sur Apple Silicon. Il faut l'autoriser une fois dans Réglages Système › Confidentialité et sécurité.
  - La mise à jour automatique est impossible sans certificat. Sur Mac, la pastille « Nouvelle version » ouvre la page de la release pour télécharger le `.dmg`.
- **Un seul code** pour les deux systèmes : le code propre à Windows existant est conservé, et le Mac reçoit ses équivalents.

## 3. Non-objectifs

- Lancer des jeux Windows sur Mac (Wine, CrossOver, etc.).
- Mises à jour Epic par Legendary sur Mac : c'est le lanceur Epic qui les fait.
- « Jouer » discret, qui réduit la fenêtre du lanceur : sur Mac, le lanceur s'ouvre normalement.
- Effet de verre Mica / Acrylic sur Mac.
- Synchroniser :
  - la clé API Steam, la session Epic et les clés IGDB / SteamGridDB, chiffrées par machine et à saisir sur chaque machine ;
  - les préférences d'affichage, propres à chaque écran : thème, zoom, dispositions de la fiche et des Stats, vues enregistrées ;
  - les images perso importées depuis un fichier du PC (seules les images perso venant d'une adresse web sont synchronisées).

## 4. Partie 1 — l'appli sur Mac

| Sujet | Windows (actuel) | Mac |
|---|---|---|
| Dossier Steam | registre `SteamPath` | `~/Library/Application Support/Steam` s'il existe |
| Fiches Epic installées | `C:\ProgramData\Epic\…\Manifests` | `~/Library/Application Support/Epic/EpicGamesLauncher/Data/Manifests` |
| Steam lancé ? | `tasklist` | `pgrep -x steam_osx` |
| Jeu Steam en cours | registre `RunningAppID` | `RunningAppID` dans `<Steam>/registry.vdf` |
| Programmes en cours (temps Epic) | PowerShell | `ps -axo comm=` (chemins complets) |
| Boutons de fenêtre | `titleBarOverlay` | feux tricolores natifs (`titleBarStyle: 'hiddenInset'`), place réservée à gauche dans la barre du haut |
| Barre des tâches / zone de notification | liste de raccourcis + icône | menu du Dock (jeux récents) + icône dans la barre des menus |
| Lancer au démarrage | `setLoginItemSettings` | idem (fonctionne sur Mac) |
| Fenêtre fermée | quitte, ou zone de notification | reste dans le Dock (comportement Mac habituel) |

- **Build** : `electron-builder --mac`, `.dmg` pour Apple Silicon (arm64) et Intel (x64), icône `.icns`.
  - Signature ad hoc par un `afterPack` (`codesign --force --deep --sign -`).
  - Construction sur `macos-latest` dans le workflow de release.
  - La release ne devient publique qu'une fois les fichiers Windows **et** Mac envoyés.
- Les comparaisons de chemins (temps de jeu Epic) tiennent compte des deux systèmes : `\` sous Windows, `/` sous Mac.

## 5. Partie 2 — jeux compatibles Mac

- **Steam** : `appdetails` donne `platforms: { windows, mac, linux }` → `meta.platforms`, gardé avec la fiche.
- **Epic** :
  - le catalogue donne `releaseInfo[].platform` (`Windows`, `Mac`) ;
  - sinon, un jeu Epic installé sur ce Mac est forcément compatible ;
  - sinon, on reprend la fiche Steam du même jeu.
- **Sur Mac** :
  - un badge « Mac » sur les jaquettes des jeux compatibles ;
  - une puce « Jouable sur ce Mac » dans la Bibliothèque ;
  - pour un jeu Windows seulement, l'action principale devient « Windows seulement » (désactivée) au lieu d'« Installer / Jouer » ;
  - un jeu de compatibilité inconnue garde « Installer » : on ne bloque pas sur une donnée absente.
- **Sur Windows** : rien ne change (pas de badge ni de puce).

## 6. Partie 3 — synchronisation

- **Réglages › Synchronisation** :
  - « Choisir le dossier de synchro » (sélecteur de dossier du système) ;
  - « Synchroniser maintenant » ;
  - « Arrêter » ;
  - l'état : « Synchronisé il y a 3 min », « Jamais synchronisé » ou l'erreur.
- **Fichier** `<dossier>/ArcadeX-sync.json` : `{ v: 1, updatedAt, device, userData, history }`.
- **Quand** :
  - au démarrage ;
  - toutes les 5 min ;
  - 3 s après une modification des données perso ;
  - au retour de la fenêtre au premier plan.
  - Le fichier n'est réécrit que si le contenu fusionné a changé.
- **Fusion** (logique pure, testable) : **à trois branches** entre la version locale, la version distante et la **dernière version synchronisée** (gardée en local, `sync-base.json`).
  - Pour chaque élément (un jeu dans les favoris, la note d'un jeu, le journal d'un jeu, une collection…) :
    - seul ce côté-ci a changé → on garde ce côté-ci ;
    - seul l'autre a changé → on prend l'autre ;
    - les deux ont changé → le plus récent gagne (`updatedAt` du fichier contre l'heure de la dernière modification locale).
  - Une suppression d'un côté est donc bien propagée, ce qu'une simple union ne permettrait pas.
- **Historique de jeu** : il est observé sur chaque machine à partir des **mêmes** totaux Steam. On fusionne donc par **maximum** par (jeu, jour), jamais par somme :
  - `lastSeen` et `epicLastPlayed` : le plus grand / le plus récent ;
  - `firstSeen` : le plus ancien ;
  - `sessions` : union sans doublons, à partir de la même heure de début ;
  - `days` est recalculé ;
  - `liveCounted` reste propre à chaque machine.
- **Robustesse** :
  - fichier illisible ou d'une version future : on ne l'écrase pas, et on affiche l'erreur ;
  - écriture atomique (`.tmp` puis renommage) ;
  - le mode démo ne se synchronise jamais.

## 7. Laissé au constructeur

- Noms, découpage des fichiers et détails de l'interface, dans le style existant.
- Tests unitaires : chemins Mac, `registry.vdf`, `ps`, fusion, compatibilité.
- Vérification par le workflow sur `macos-latest` : typecheck, tests, construction du `.dmg`.
- Le vrai test sur le MacBook est fait par l'utilisateur.
