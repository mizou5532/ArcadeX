# Autres plateformes (connecteurs) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detect, show, launch and time the games of Riot, Xbox, Battle.net, Ubisoft, GOG, EA, Amazon, Rockstar and manually-added games next to Steam and Epic.

**Architecture:** A shared platform registry replaces every hard-coded "Steam else Epic". Each launcher gets a pure, injectable detector in `src/main/stores/` (files + one PowerShell registry snapshot), aggregated by `loadStoreGames` and merged by `LibraryService` like Steam/Epic. Launch commands are data (`Game.launch`) validated and run by the main process.

**Tech Stack:** Electron 45, React 19, TypeScript, Vitest (jsdom for renderer), no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-06-connecteurs-design.md`

## Global Constraints

- No new npm dependency (YAML, XML, protobuf, base32 written by hand, small and tested).
- No colour literal in `src/renderer` (test `color-tokens`): platform colours are CSS variables in `styles.css` (`--riot`, `--xbox`, `--battlenet`, `--ubisoft`, `--gog`, `--ea`, `--amazon`, `--rockstar`, `--manual`).
- Ids: `riot:<product>` (live) / `riot:<product>.<patchline>`, `xbox:<Identity Name>`, `battlenet:<uid>`, `ubisoft:<id>`, `gog:<id>`, `ea:<contentId|slug>`, `amazon:<productId>`, `rockstar:<titleId|slug>`, `manual:<12 hex>`.
- Unknown playtime stays `null` (shown « — »). Tests never touch the network, the real registry or real launcher folders.
- Only one PowerShell call for the registry per refresh, Windows only; every detector returns `{ games: [], detected: false }` on another OS unless it supports Mac (Riot, Battle.net).
- Allowed launch URL schemes: `uplay:`, `amazon-games:`, `goggalaxy:`, `origin2:`, `battlenet:`, `msxbox:`, `ms-settings:`, `steam:`, `com.epicgames.launcher:`. `exe` must be an absolute path.
- French UI copy, « Mettre à jour PASSATION.md + commit + push » after each task (CLAUDE.md).

## Review Focus

1. Accents / ™ in titles and paths (UTF-8 registry output, YAML quoted values) must survive → tests in Tasks 3, 4, 7.
2. Paths written with `/`, trailing slashes or other case must still match running programs and install folders → tests in Tasks 4, 9.
3. A truncated or corrupt launcher file (product.db, XML, JSON, YAML) only fails its own connector; the others still load → tests in Tasks 6, 8.
4. The same game on Steam and Xbox (or Epic and GOG) borrows art and groups as versions, never crashes the comparator → tests in Tasks 1, 9.
5. A launch command with a forbidden scheme or a relative exe (tampered cache) is refused, not run → tests in Tasks 3, 10.

---

### Task 1: Shared platform registry

**Files:**
- Create: `src/shared/platforms.ts`, `test/shared/platforms.test.ts`
- Modify: `src/shared/types.ts` (Platform, StorePlatform, LaunchCommand, GameLaunch, Game.launch, StoreStatus, SystemPrefs.stores, SteammmApi methods), `src/shared/library.ts` (groupGames platform order/labels, dedupeRank), `src/shared/game-groups.ts` (symmetric platform comparator), `src/shared/smart-collections.ts` (label + sanitize any platform), `src/shared/insights.ts` (byPlatform for all), `src/shared/links.ts` (Platform param), `src/main/system.ts` (GAME_ID_RE accepts every platform; `stores` prefs), `src/main/discord-rpc.ts` (platformName).
- Test: `test/shared/platforms.test.ts`, additions in `test/shared/library.test.ts`, `test/shared/game-groups.test.ts`, `test/shared/smart-collections.test.ts`, `test/main/system.test.ts`.

**Interfaces — Produces:**
- `type Platform = 'steam'|'epic'|'riot'|'xbox'|'battlenet'|'ubisoft'|'gog'|'ea'|'amazon'|'rockstar'|'manual'`; `type StorePlatform = Exclude<Platform,'steam'|'epic'>`.
- `type LaunchCommand = { url: string } | { exe: string; args?: string[]; cwd?: string } | { open: string }`; `interface GameLaunch { play?; install?; uninstall?: LaunchCommand; store?: string; processNames?: string[] }`; `Game.launch?: GameLaunch`.
- `interface StoreStatus { platform: StorePlatform; enabled: boolean; detected: boolean; games: number; error?: string }`.
- `PLATFORMS: Platform[]` = steam, epic, xbox, riot, battlenet, ubisoft, ea, gog, amazon, rockstar, manual; `STORE_PLATFORMS`; `PLATFORM_INFO: Record<Platform, { name; launcher; idLabel; color; source: 'account'|'local' }>`; `platformName(p)`, `platformColor(p)` (`var(--<p>)`), `isPlatform(v)`, `isStorePlatform(v)`, `platformRank(p)`.
- `SystemPrefs.stores?: Partial<Record<StorePlatform, boolean>>` (absent = enabled).

- [ ] Step 1: tests — names (`riot` → « Riot Games », `xbox` → « Xbox », `battlenet` → « Battle.net », `manual` → « Ajout manuel »), colours are `var(--riot)`…, `isPlatform('riot')` true / `isPlatform('origin')` false, `STORE_PLATFORMS` has 9 entries; `groupGames(…, 'platform')` orders steam, epic, xbox, riot…; `sortGamePriority` comparator symmetric for riot vs xbox; smart rule `{ platform: 'riot' }` kept by sanitize and labelled « Riot Games »; `playArgFrom(['--play=riot:valorant'])` = `riot:valorant`, `--play=evil:x` refused; `SystemPrefsStore` keeps `stores: { xbox: false }` and drops unknown keys.
- [ ] Step 2: run `npx vitest run test/shared test/main/system.test.ts` → new tests fail.
- [ ] Step 3: implement; run the same command → pass; `npm run typecheck` → clean.
- [ ] Step 4: commit `feat(plateformes): registre partagé des plateformes (Riot, Xbox, Battle.net…)`.

### Task 2: Renderer platform UI

**Files:**
- Modify: `src/renderer/styles.css` (tokens for 9 platforms, light-theme variants next to `--steam`/`--epic`), `components/PlatformBadge.tsx` (11 icons), `library-query.ts` (PLATFORMS), `components/LibraryFilters.tsx` + `pages/Library.tsx` (chips for platforms present), `pages/Stats.tsx` (all platforms), `components/GameCover.tsx`, `pages/Home.tsx`, `pages/Salon.tsx`, `pages/GameDetail.tsx` (colour, name, id label, « Ouvrir <lanceur> »), `components/InstallDialog.tsx` (« Ouvrir <lanceur> »), `components/StoragePanel.tsx` (other platforms total).
- Test: `test/renderer/platform-badge.test.tsx` (new), additions to `library-filters.test.tsx`, `stats.test.tsx`, `game-detail.test.tsx`.

**Interfaces — Consumes:** Task 1 helpers. **Produces:** `PlatformIcon({ platform, size })` renders an `svg` for every Platform; `LibraryFilters` prop `platforms?: Platform[]` (default `['steam','epic']`).

- [ ] Step 1: tests — every Platform renders a badge whose sr-only text is its name; filters show a « Riot Games » chip only when a riot game exists; Stats lists Riot minutes; GameDetail of `riot:valorant` shows « Riot Games » and « Produit Riot ».
- [ ] Step 2: run `npx vitest run test/renderer` → new tests fail.
- [ ] Step 3: implement; run again → pass (incl. `color-tokens`).
- [ ] Step 4: commit `feat(ui): logos, couleurs, filtres et stats pour toutes les plateformes`.

### Task 3: Store infrastructure (env, registry snapshot, launch)

**Files:**
- Create: `src/main/stores/env.ts`, `src/main/stores/registry.ts`, `src/main/stores/launch.ts`, `src/main/stores/game.ts`, `test/main/stores/fake-env.ts`, `test/main/stores/registry.test.ts`, `test/main/stores/launch.test.ts`.

**Interfaces — Produces:**
- `interface StoreEnv { platform: NodeJS.Platform; programData: string; programFiles: string; readText(p): Promise<string|null>; readBytes(p): Promise<Buffer|null>; list(p): Promise<string[]|null>; exists(p): Promise<boolean>; registry(): Promise<RegistrySnapshot>; drives(): Promise<string[]> }`, `createStoreEnv(platform?, run?)`, `joinFor(env, ...parts)`.
- `interface UninstallEntry { key; hive: 'HKLM'|'HKLM32'|'HKCU'; displayName?; publisher?; installLocation?; uninstallString?; displayIcon?; displayVersion? }`; `interface RegistrySnapshot { uninstall: UninstallEntry[]; ubisoftInstalls: {id; installDir}[]; gogGames: {id; name?; path?; exe?}[]; rockstarGames: {name; installFolder}[]; launchers: { ubisoft?; gogGalaxy?; rockstar? } }`; `EMPTY_REGISTRY`; `REGISTRY_SCRIPT`; `parseRegistryJson(out): RegistrySnapshot`; `readRegistrySnapshot(platform, run)`; `cleanExePath(raw)`, `splitArgs(s)`.
- `isAllowedLaunchUrl(url)`, `validateLaunchCommand(cmd: unknown): LaunchCommand|null`, `runLaunchCommand(cmd, deps: { openExternal; openPath; spawn })`.
- `storeGame(platform, platformId, title, extra?): Game`, `interface StoreScan { games: Game[]; detected: boolean; error?: string }`, `type StoreDetector = (env: StoreEnv) => Promise<StoreScan>`.

- [ ] Step 1: tests — JSON with one object instead of array, missing keys, `null` values, accents (« Assassin's Creed® Valhalla », « Démo »), garbage → `EMPTY_REGISTRY`; `cleanExePath('"C:\\a b\\x.exe",0')` = `C:\a b\x.exe`; `splitArgs('-a "b c" d')` = `['-a','b c','d']`; non-Windows read never runs PowerShell; `validateLaunchCommand({url:'javascript:x'})` null, `{exe:'game.exe'}` null, `{exe:'C:\\g\\g.exe', args:['-x']}` kept; `runLaunchCommand` routes url/exe/open and rejects when spawn errors.
- [ ] Step 2: run `npx vitest run test/main/stores` → fail.
- [ ] Step 3: implement; run → pass.
- [ ] Step 4: commit `feat(connecteurs): socle (registre Windows, lancement sûr, environnement injectable)`.

### Task 4: Riot Games

**Files:** Create `src/main/stores/riot.ts`, `test/main/stores/riot.test.ts`.
**Interfaces — Produces:** `RIOT_PRODUCTS` (valorant « VALORANT », league_of_legends « League of Legends », bacon « Legends of Runeterra », lion « 2XKO », with processNames), `parseProductSettings(yaml)`, `parseRiotClientInstalls(json)`, `riotProductFromFile(name)`, `detectRiot: StoreDetector`.

- [ ] Step 1: tests — YAML with nested keys and quoted / unquoted values; `valorant.live.product_settings.yaml` → `{product:'valorant', patchline:'live'}`; detection on a fake `C:\ProgramData\Riot Games` tree gives `riot:valorant` (title VALORANT, installPath `C:\Riot Games\VALORANT\live`, play = `{exe: <associated client>, args: ['--launch-product=valorant','--launch-patchline=live']}`), `riot:valorant.pbe` titled « VALORANT (PBE) », unknown product titled from folder, missing folder → `installed:false`, no Riot folder → `detected:false`, Mac root `/Users/Shared/Riot Games`, `riot_client` metadata ignored.
- [ ] Step 2–4: fail → implement → pass; commit `feat(connecteurs): Riot Games (VALORANT, LoL, Runeterra, 2XKO)`.

### Task 5: Xbox / Game Pass PC

**Files:** Create `src/main/stores/xbox.ts`, `test/main/stores/xbox.test.ts`.
**Interfaces — Produces:** `parseGamingRoot(buf): string[]|null`, `parseAppxManifest(xml)`, `parseMicrosoftGameConfig(xml)`, `publisherId(publisher)`, `packageFamilyName(name, publisher)`, `detectXbox: StoreDetector`.

- [ ] Step 1: tests — 28-byte « RGBX » file → `['XboxGames']`, wrong magic / truncated → null; `publisherId('CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US')` = `8wekyb3d8bbwe`; manifest with `&amp;`, `ms-resource:` name → config name → folder name; package without Application skipped; detection: `D:\.GamingRoot` + `C:\XboxGames` → `xbox:Microsoft.624F8B84B80` with play `{exe:'explorer.exe', args:['shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!ForzaHorizon5']}`, install `msxbox://game/?productId=9NKX70BBCDRN`, store `https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN`; non-Windows → not detected.
- [ ] Step 2–4: fail → implement → pass; commit `feat(connecteurs): Xbox / Game Pass PC (jeux GDK)`.

### Task 6: Battle.net

**Files:** Create `src/main/stores/battlenet.ts`, `test/main/stores/battlenet.test.ts` (with a tiny protobuf encoder in the test).
**Interfaces — Produces:** `readProtoFields(buf)`, `decodeProductDb(buf): BnetInstall[]`, `BATTLENET_GAMES`, `battleNetLaunchCode(i)`, `detectBattleNet: StoreDetector`.

- [ ] Step 1: tests — varints > 2^32, unknown fields and wire types skipped, truncated buffer throws; product.db with prometheus / fenris / agent / bna → 2 games (Overwatch 2, Diablo IV), launch `{exe: Battle.net.exe from uninstall DisplayIcon, args:['--exec=launch Pro']}`, unknown uid titled from install folder and launched with its product code; corrupt file → error for Battle.net only; Mac root `/Users/Shared/Battle.net` uses `battlenet://<code>`.
- [ ] Step 2–4: fail → implement → pass; commit `feat(connecteurs): Battle.net (product.db)`.

### Task 7: Registry launchers — Ubisoft, GOG, EA, Amazon, Rockstar

**Files:** Create `src/main/stores/{ubisoft,gog,ea,amazon,rockstar}.ts` and one test file each.
**Interfaces — Produces:** `detectUbisoft`, `detectGog` (+ `parseGogInfo`), `detectEa` (+ `parseInstallerData`), `detectAmazon`, `detectRockstar` — all `StoreDetector`.

- [ ] Step 1: tests — Ubisoft `Installs\5059` + `Uplay Install 5059` → « Assassin's Creed® Valhalla », `uplay://launch/5059/0`; GOG `1207658930_is1` + `goggame-1207658930.info` primary task → exe launch with cwd, fallback `goggalaxy://openGameView/<id>`; EA uninstall entry + `__Installer\installerdata.xml` (`[HKEY_LOCAL_MACHINE\…\Install Dir]bf1.exe`) → `ea:1026023`, exe `D:\EA\Battlefield 1\bf1.exe`, EA app entry ignored; Amazon `Amazon Game Remover.exe -m Game -p amzn1.adg.product.x` → `amazon-games://play/amzn1.adg.product.x`; Rockstar `Grand Theft Auto V` InstallFolder with `PlayGTAV.exe` → exe, otherwise `Launcher.exe -launchTitleInFolder <dir>`, launcher / Social Club ignored; all: missing folder → `installed:false`, empty registry → not detected.
- [ ] Step 2–4: fail → implement → pass; commit `feat(connecteurs): Ubisoft Connect, GOG, EA app, Amazon Games, Rockstar`.

### Task 8: Manual games + aggregator

**Files:** Create `src/main/stores/manual.ts`, `src/main/stores/index.ts`, tests `manual.test.ts`, `index.test.ts`.
**Interfaces — Produces:** `ManualGamesStore(dir)` with `list()`, `add({title, path, target?}, now?)`, `remove(id)`; `isAllowedManualPath(p, platform)`, `titleFromPath(p)`, `manualGameToGame(m, exists)`; `loadStoreGames(env, { enabled(p), manual() }): Promise<StoreLoadResult>` with `StoreLoadResult { games; errors: SourceError[]; status: StoreStatus[] }`.

- [ ] Step 1: tests — `.exe/.lnk/.url` allowed on Windows, `.app` on Mac, relative / `.bat` refused; title « Hades » from `C:\Games\Hades\Hades.exe`; corrupt `manual-games.json` → empty list; aggregator: a throwing detector → `{source:'xbox', message:'Impossible de lire les jeux Xbox.'}` while Riot still loads, disabled platform → no games and `enabled:false`, status counts.
- [ ] Step 2–4: fail → implement → pass; commit `feat(connecteurs): ajout manuel et chargement groupé des connecteurs`.

### Task 9: LibraryService integration

**Files:** Modify `src/main/library-service.ts`, `src/main/launcher.ts` (`runningProcesses`, `trackedGameFromProcesses`), `src/main/epic/art-fallback.ts` (non-Steam art); Test `test/main/library-stores.test.ts`, additions to `test/main/launcher.test.ts`, `test/main/epic/art-fallback.test.ts`.
**Interfaces — Consumes:** `StoreLoadResult`. **Produces:** `LibraryDeps.loadStores?: () => Promise<StoreLoadResult>`, `LibraryDeps.runningProcesses?: () => Promise<{name: string; path?: string}[]>`, `LibraryService.storeStatus(): StoreStatus[]`.

- [ ] Step 1: tests — refresh adds riot/xbox games; a riot game missing next refresh stays `installed:false` with its playtime; a manual game removed disappears; store error keeps previous games and reports the error; no `loadStores` keeps cached store games; running `C:/Riot Games/VALORANT/live/ShooterGame/.../VALORANT-Win64-Shipping.exe` (other case, `/`) starts a session for `riot:valorant`; name-only process `VALORANT-Win64-Shipping` also matches; tracked minutes become `playtimeMinutes`; `markLaunched` sets lastPlayed for xbox; Xbox « Forza Horizon 5 » borrows the Steam twin's cover.
- [ ] Step 2–4: fail → implement → pass (whole `test/main`); commit `feat(connecteurs): bibliothèque, suivi du temps et jaquettes pour toutes les plateformes`.

### Task 10: IPC, preload, bridge, main wiring

**Files:** Modify `src/main/ipc.ts`, `src/preload/index.ts`, `src/renderer/bridge.ts` (demo), `src/main/index.ts`, `src/main/system.ts`; Test additions to `test/main/ipc.test.ts`.
**Interfaces — Produces (SteammmApi):** `getStoreStatus(): Promise<StoreStatus[]>`, `setStoreEnabled(p: StorePlatform, on: boolean): Promise<StoreStatus[]>`, `chooseManualGame(): Promise<{ path: string; title: string } | null>`, `addManualGame(input: { title: string; path: string }): Promise<void>`, `removeManualGame(id: string): Promise<void>`.

- [ ] Step 1: tests — `play('riot:valorant')` runs the game's command through the injected runner (not `openExternal`), `install` uses `launch.install`, missing command → `Error('no-launch')`, tampered `javascript:` command refused; `openStorePage` of xbox opens `launch.store`; `setStoreEnabled('xbox', false)` stores the pref and refreshes; `addManualGame` refuses a relative path; demo mode rejects with `demo`.
- [ ] Step 2–4: fail → implement → pass; `npm run typecheck`, `npm run build`; commit `feat(connecteurs): IPC, préchargement et branchement`.

### Task 11: Settings « Autres plateformes », manual add, demo data

**Files:** Create `src/renderer/components/StoresCard.tsx`, `test/renderer/stores-card.test.tsx`; Modify `pages/Settings.tsx`, `components/GameMenu.tsx` (« Retirer de la bibliothèque » for manual games), `src/shared/demo.ts` (+ demo games VALORANT, League of Legends, Forza Horizon 5, Overwatch 2, Assassin's Creed Valhalla, The Witcher 3 (GOG), Apex Legends (EA), a manual game), `src/renderer/hooks.ts` (`useStoreStatus`).

- [ ] Step 1: tests — card lists 9 platforms with « 2 jeux » / « Non détecté sur ce PC » / « Désactivé », toggle calls `setStoreEnabled('xbox', false)`, « Ajouter un jeu… » → chosen file pre-fills the title → « Ajouter » calls `addManualGame`; GameMenu offers « Retirer de la bibliothèque » only for `manual:` games; demo library contains each new platform and existing demo invariants still hold.
- [ ] Step 2–4: fail → implement → pass; commit `feat(réglages): carte Autres plateformes et ajout manuel`.

### Task 12: Verification and hand-off

- [ ] `npm test`, `npm run typecheck`, `npm run build`, `npx vite build --config vite.web.config.ts`, visual check of Library / Settings / GameDetail in the web preview (0 console error), `npm run qa`.
- [ ] Update `PASSATION.md` (§0 Reprise, §8 quater n° 74 ✅, §9 Journal), `build/release-notes.md` + version `0.3.62` (not published without the owner's OK); commit + push `claude/epic-mayer-bomnj9`.
