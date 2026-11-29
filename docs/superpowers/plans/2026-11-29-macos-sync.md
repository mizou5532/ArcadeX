# ArcadeX sur Mac + synchronisation — plan

> Exécution native (l'utilisateur : « on se lance »). Spec : `docs/superpowers/specs/2026-11-29-macos-sync-design.md`.

## Global Constraints

- Windows ne régresse pas : tous les tests existants restent verts, release Windows inchangée côté fichiers (`.exe`, `.blockmap`, `latest.yml`).
- Sur Mac, aucune commande Windows (`reg`, `tasklist`, PowerShell) n'est lancée.
- Fusion de synchro : jamais de perte silencieuse ; fichier illisible = pas d'écriture.

## Review Focus

1. Mac sans Steam ou sans Epic installés : appli utilisable, pas d'erreur bloquante.
2. Synchro : même élément modifié des deux côtés, suppression d'un côté, premier rattachement d'une machine qui a déjà des données (base vide).
3. Historique : jamais de double comptage entre machines.
4. Dossier de synchro supprimé ou hors ligne : erreur affichée, données locales intactes.
5. Release : la release n'est publique que quand Windows **et** Mac ont envoyé leurs fichiers.

## Tasks

1. **Plateforme Mac (processus principal)** : `findSteamPath`, `epicManifestsDir`, `isSteamRunning`, `isEpicLauncherRunning`, `runningProcessPaths`, `detectRunningSteamAppId` (registry.vdf), `epicGameFromPaths` (séparateurs), fenêtre (`hiddenInset`), Dock / barre des menus, démarrage. Tests avec `platform` injecté.
2. **Rendu Mac** : `api.platform()` (preload), place des feux tricolores dans `TopBar` / `BrumeSidebar`, pas de `WindowControls`, raccourcis Cmd (déjà `metaKey`).
3. **Build et release Mac** : `electron-builder.yml` (`mac`, `dmg`, arm64 + x64, `identity: null`, `afterPack` ad hoc), `build/icon.icns`, scripts `build:mac`, jobs `windows` + `mac` + `publish` dans `release.yml`, job Mac dans `build-windows.yml` (renommé build).
4. **Mise à jour sur Mac** : `AppUpdateService` en mode « manuel » sur Mac (vérifie la dernière release GitHub, « Télécharger » ouvre la page de la release).
5. **Compatibilité Mac** : `meta.platforms` (Steam `appdetails`, Epic catalogue), `isMacCompatible(game)`, badge, puce « Jouable sur ce Mac », action « Windows seulement ». Tests.
6. **Synchro** : `src/shared/sync.ts` (fusion 3 branches UserData + historique), `src/main/sync-service.ts` (dossier, base, minuterie, état), IPC, carte Réglages. Tests.
7. Vérif : `npm test`, typecheck, build, QA, workflow Mac vert ; relecture ; version 0.3.49 ; PASSATION ; release.
