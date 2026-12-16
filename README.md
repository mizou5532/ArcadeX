# ArcadeX

## Install (English)

ArcadeX gathers all your games (Steam, Epic Games, Xbox / Game Pass PC, Riot, Battle.net, Ubisoft Connect, EA app, GOG, Amazon Games, Rockstar) in one app, with your friends, stats and updates. The app opens in **English**; you can switch to French in **Settings › Language / Langue**.

1. Open the [Releases](https://github.com/mizou5532/ArcadeX/releases/latest) page.
2. **Windows**: download `ArcadeX-Setup-X.Y.Z.exe` (named `Steammm-Setup-X.Y.Z.exe` up to version 0.3.64) and run it. Windows SmartScreen may warn you (unsigned app): *More info → Run anyway*.
3. **Mac**: download `ArcadeX-X.Y.Z-arm64.dmg` (Apple silicon) or `ArcadeX-X.Y.Z-x64.dmg` (Intel), open it and drag ArcadeX into *Applications*. The first time, right-click the app › *Open*.
4. In **Settings**, connect your Steam account (profile link + Steam Web API key) and, if you want, Epic Games. Or turn on **demo mode** to look around first.

After that, ArcadeX checks for new versions by itself: click the **New version** badge at the top to update.

---

**ArcadeX** (ancien nom : Steammm) est une application de bureau **Windows** (Electron + React) qui réunit dans une seule interface sombre et fluide toute ta bibliothèque **Steam** et **Epic Games**, avec fiches de jeu détaillées, suivi des mises à jour, collections personnelles et statistiques graphiques.

> Usage strictement personnel. ArcadeX ne télécharge pas les fichiers de jeu : les actions **Jouer**, **Installer** et **Mettre à jour** délèguent au launcher officiel (Steam ou Epic Games Launcher).

---

## Fonctionnalités

- **Accueil** : grande bannière « Reprendre » sur ton dernier jeu joué, rangées *Reprendre*, *Mises à jour disponibles*, *Mieux notés, jamais lancés* et *Installés*.
- **Bibliothèque unifiée** : grille de jaquettes 2:3 virtualisée (fluide même avec 2 000+ jeux), filtres plateforme / installés / favoris / mises à jour / genres auto / collections personnelles, tri persisté, recherche instantanée (`Ctrl+K`).
- **Fiches de jeu riches** : bannière plein écran, barre de stats (dernière session, temps de jeu, succès, note critique Metacritic/IGDB), captures en carrousel plein écran, actus Steam filtrables, anneau et liste complète des succès.
- **Mises à jour** : détection locale pour Steam (`StateFlags` + barre de progression en direct) et comparaison des versions publiées pour Epic, panneau dédié dans la barre du haut.
- **Stats** : heures par plateforme, heures par genre, top 10, activité par année de dernière session et nuage de points note critique vs heures jouées.
- **Mise à jour de l'appli** : quand une nouvelle version est publiée, une pastille « Nouvelle version » apparaît dans la barre du haut ; un clic pour télécharger, un clic pour redémarrer et installer.
- **Mode démo** : 47 jeux d'exemple utilisables sans aucune clé API (`STEAMMM_DEMO=1` ou interrupteur dans les Réglages).

---

## Installer ArcadeX (première fois)

1. Ouvre la page [Releases](https://github.com/mizou5532/ArcadeX/releases) du dépôt.
2. Télécharge `ArcadeX-Setup-X.Y.Z.exe` (`Steammm-Setup-X.Y.Z.exe` jusqu’à la version 0.3.64) dans la dernière version et lance-le.
3. Windows SmartScreen peut avertir (exécutable non signé) : *Informations complémentaires → Exécuter quand même*.

Ensuite, plus besoin de revenir sur GitHub : ArcadeX vérifie les nouvelles versions au démarrage puis toutes les 6 heures. Quand une version est disponible, clique sur la pastille **Nouvelle version** → **Télécharger et installer** → **Redémarrer pour installer**. Tu peux aussi lancer la recherche depuis Réglages → *Application*.

---

## Installation et développement

Prérequis : **Node.js 22+**.

```bash
npm install
```

### Commandes utiles

| Commande | Description |
|---|---|
| `npm run dev` | Lance l'application Electron en développement |
| `npm run dev:web` | Lance uniquement l'interface dans le navigateur (mode démo) |
| `npm test` | Exécute la suite de tests unitaires et d'interface (Vitest) |
| `npm run typecheck` | Vérifie le typage TypeScript (`main`, `preload`, `renderer`) |
| `npm run build` | Compile l'application Electron (`out/`) |
| `npm run build:win` | Construit l'installeur Windows NSIS (`dist/ArcadeX-Setup-*.exe`) |
| `npm run qa` | Parcours QA exploratoire du rendu web (Playwright requis) : OK/FAIL, audits, captures dans `screenshots/qa/`, code de sortie non nul en cas d'échec |
| `node scripts/screenshots.mjs` | Génère 6 captures d'écran de vérification dans `screenshots/` |

Variables d'environnement utiles en développement :
- `STEAMMM_DEMO=1` : force le mode démo au démarrage.
- `STEAMMM_STEAM_PATH` : surcharge le dossier d'installation Steam.
- `STEAMMM_EPIC_MANIFESTS` : surcharge le dossier des manifests Epic (`.item`).

---

## Configuration des comptes (dans l'appli → Réglages)

Les clés et jetons sont chiffrés localement avec `safeStorage` (DPAPI sous Windows) et ne sont jamais stockés en clair ni envoyés à un tiers.

### 1. Steam
1. Crée ta clé Steam Web API sur [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey).
2. Dans tes paramètres de confidentialité Steam, passe **« Détails du jeu »** en **Public** (obligatoire pour que l'API renvoie ta bibliothèque et ton temps de jeu).
3. Dans ArcadeX → **Réglages**, indique l'URL de ton profil ou ton SteamID64 (pré-rempli automatiquement si Steam est installé localement) puis ta clé API.

### 2. Epic Games (facultatif)
- Sans connexion, ArcadeX détecte déjà tes jeux Epic installés via les manifests locaux (`C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests`).
- Pour voir **toute** ta bibliothèque Epic (y compris non installés) et détecter les mises à jour :
  - Clique sur **« Se connecter à Epic »** dans Réglages et connecte-toi dans la fenêtre dédiée.
  - En cas de souci avec la fenêtre, utilise **« Coller le code »** en collant soit le code d'autorisation brut, soit tout le JSON renvoyé par Epic.

### 3. Notes de la critique IGDB (facultatif)
ArcadeX affiche en priorité la note **Metacritic** (via Steam). Pour compléter les jeux sans note Metacritic (notamment Epic) :
1. Crée une application sur la [console développeur Twitch](https://dev.twitch.tv/console/apps).
2. Renseigne le **Client ID** et le **Client Secret** dans Réglages → *Notes de la critique*.

---

## Build Windows (`.exe`)

Le workflow GitHub Actions [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml) (« Build (Windows .exe et Mac .dmg) ») se déclenche sur les push des branches `claude/**` et `main` (ou manuellement via *Run workflow*) et comporte deux jobs : `build-windows` sur `windows-latest`, qui publie l'installeur `ArcadeX-Setup-*.exe` en artefact téléchargeable, et le job Mac, qui produit les `.dmg`.

### Publier une nouvelle version

1. Augmente `version` dans `package.json` (ex. `0.3.0`), commit et push.
2. `git tag v0.3.0` puis `git push origin v0.3.0`.
3. Le workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) vérifie que le tag correspond à `package.json`, lance les tests, construit l'installeur, l'envoie dans une release GitHub en brouillon (`.exe`, `.exe.blockmap`, `latest.yml`) puis rend la release publique une fois les fichiers en place. Les applis installées affichent alors la pastille.

> L'exécutable n'étant pas signé numériquement en v1, Windows SmartScreen affichera un avertissement au premier lancement (*Informations complémentaires → Exécuter quand même*).

---

## Checklist de test sous Windows

À vérifier lors du premier essai réel sur PC Windows :

- [ ] **Jeux Steam installés détectés** (y compris sur une bibliothèque secondaire si tu as plusieurs disques)
- [ ] **« Jouer » lance un jeu Steam** (`steam://rungameid/<appid>`)
- [ ] **« Installer » ouvre Steam sur le bon jeu** (`steam://install/<appid>`)
- [ ] **Connexion Epic réussie** (fenêtre intégrée ou méthode « Coller le code »)
- [ ] **Jeux Epic non installés visibles** dans la bibliothèque
- [ ] **« Installer » / « Jouer » Epic** ouvre bien l'Epic Games Launcher sur le bon jeu
- [ ] **Badge MAJ Steam apparaît pendant une MAJ et la barre avance** en direct dans le panneau Mises à jour
- [ ] **MAJ Epic détectée** lorsqu'un jeu Epic installé n'est pas sur la dernière version
- [ ] **Mise à jour d’ArcadeX** : après publication d'une version plus récente, la pastille « Nouvelle version » apparaît (≤ 10 s après le lancement), le téléchargement avance et « Redémarrer pour installer » relance l'appli dans la nouvelle version

### Nouveautés à vérifier (versions 0.3.26 à 0.3.37, n° 70)

- [ ] **Boutons de fenêtre Windows 11** : survoler « Agrandir » affiche les dispositions Snap ; leur couleur suit le thème
- [ ] **Fenêtre mémorisée** : taille, position et état agrandi repris au lancement suivant
- [ ] **Barre des tâches** : clic droit sur l'icône → les 5 derniers jeux joués, et un clic lance le jeu
- [ ] **Zone de notification** : icône près de l'horloge ; avec l'option, « Fermer » garde ArcadeX en arrière-plan
- [ ] **Lancer au démarrage de Windows** (option) : ArcadeX démarre caché dans la zone de notification
- [ ] **Notification** quand la mise à jour d'un jeu est terminée
- [ ] **Effet de verre** (Apparence) : Mica et Acrylique laissent voir le fond de Windows
- [ ] **Images** : plus de jeux sans jaquette (sinon noter 2 ou 3 jeux concernés)
- [ ] **Mise à jour Steam directe** : « Mettre à jour » lance la mise à jour sans ouvrir la page Téléchargements de Steam ni le jeu ; étape, vitesse et temps restant s'affichent
- [ ] **Mise à jour Epic par ArcadeX** (Réglages › Windows › « Par ArcadeX ») : la mise à jour se télécharge dans ArcadeX, « Annuler » fonctionne, puis le lanceur Epic voit le jeu à jour
