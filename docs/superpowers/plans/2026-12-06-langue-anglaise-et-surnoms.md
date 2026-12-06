# Version anglaise + surnoms d'amis — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ArcadeX entièrement utilisable en anglais (langue par défaut) et en français, langue changeable à chaud ; surnoms Steam affichés et fiches d'amis renommables.

**Architecture:** dictionnaire « à la gettext » : le texte français reste dans le code comme clé, enveloppé par `t('…')` ; `src/shared/i18n/en.ts` donne l'anglais de chaque clé, et le type de `t` n'accepte que les clés présentes dans `en.ts` (traduction manquante = erreur de typecheck). La langue vit dans `SystemPrefs.language` (absent = anglais), lue par le processus principal et par l'interface (contexte React `useT()`).

**Tech Stack:** Electron, React 19, TypeScript, `Intl` (pluriels, dates, nombres), Vitest, Playwright (QA web et `scripts/e2e`).

**Spec:** `docs/superpowers/specs/2026-12-06-langue-anglaise-et-surnoms-design.md` (approuvée ; publication 0.3.63 autorisée).

## Global Constraints

- Langues : `'en' | 'fr'` ; `DEFAULT_LANGUAGE = 'en'` ; réglage propre à l'ordinateur, non synchronisé.
- Libellé du réglage : « Language / Langue » dans les deux langues.
- Aucune nouvelle dépendance d'exécution.
- Français inchangé (tutoiement) ; anglais direct (« you »), mêmes informations.
- Prix : pays inchangé (CA). Noms de jeux et textes de l'utilisateur jamais traduits.
- Tests : l'environnement de test des écrans est en français (les tests existants restent tels quels).
- Toute traduction manquante doit casser `npm run typecheck`.
- Surnoms : SteamID64 validés, surnoms ≤ 32 caractères nettoyés comme les noms de fiches ; noms de fiches ≤ 40.

## Review Focus

1. Texte français resté dans l'interface anglaise (chaîne non enveloppée, constante de module, `aria-label`, `title`, `placeholder`, message venu du processus principal) → passe QA anglaise avec détecteur de mots français.
2. Changement de langue à chaud : un écran ou un menu de la zone de notification qui garde l'ancienne langue → test de bascule + menu reconstruit.
3. Débordements de texte anglais à 1 100 px → audits de mise en page QA en anglais.
4. Dates, nombres, durées et pluriels en anglais (« 1 game » / « 2 games », « Dec 6 ») → tests du module de formats.
5. Surnoms : données du client Steam absentes ou d'une autre forme → rien d'affiché, pas d'erreur ; un nom de fiche égal au pseudo Steam n'écrase pas le surnom.

## Ruling (écart à la spec §7.1)

Clés = texte français (pas de clés par écran ni de `fr.ts`). Même garantie (typecheck) ; diff mécanique ;
interface française et tests inchangés. Coût si faux : clés longues ; modifier un texte français oblige
à modifier la clé anglaise (le typecheck le signale).

---

### Task 1: Socle de traduction et réglage de langue

**Files:** Create `src/shared/i18n/index.ts`, `src/shared/i18n/en.ts`, `src/renderer/i18n.tsx`, `test/setup-renderer.ts`, `test/shared/i18n.test.ts`, `test/renderer/language.test.tsx`. Modify `src/shared/types.ts` (`SystemPrefs.language`), `src/main/system.ts`, `src/main/ipc.ts`, `src/preload/*`, `src/renderer/bridge.ts`, `src/renderer/main.tsx`, `src/renderer/pages/Settings.tsx`, `vitest.config.ts`.

**Interfaces — Produces:**
- `type Language = 'en' | 'fr'`; `DEFAULT_LANGUAGE`; `type MsgKey = keyof typeof en`.
- `translate(lang, key: MsgKey, params?: Record<string, string | number>): string` — `{name}` remplacé ; nombre mis en forme selon la langue.
- `plural(lang, n, one: MsgKey, other: MsgKey, params?)`.
- `formatters(lang)` → `{ number, date, dateShort, relative, size, duration, compare }`.
- Interface : `<LanguageProvider>`, `useT()` → `{ t(key, params?), lang, fmt, plural }`.
- Pont : `getLanguage(): Promise<Language>`, `setLanguage(l)`. Main : `currentLanguage()`, événement de changement.

- [ ] Tests (rouges) : `translate('fr', k)` rend la clé ; `translate('en', k)` rend l'anglais ; paramètres ; pluriels en/fr ; formats (`1,234` / `1 234`, dates) ; une clé absente → `@ts-expect-error` ; sans réglage l'appli rend en anglais ; « Language / Langue » change l'affichage sans recharger.
- [ ] Implémenter ; `test/setup-renderer.ts` met la langue des tests d'écran à `fr`.
- [ ] `npm test`, `npm run typecheck` verts ; commit `feat(i18n): socle de traduction et réglage de langue`.

### Tasks 2 à 7: Traduire l'interface par lots

Pour chaque lot : envelopper chaque texte visible (texte, `aria-label`, `title`, `placeholder`, `alt`,
messages de toast et d'erreur, libellés de constantes de module — gardés en clé et traduits à
l'affichage) ; mises en forme `fr-FR` → `fmt` ; entrées anglaises ajoutées à `en.ts` ; un test du lot
rendu en anglais vérifie quelques textes clés et l'absence de mots français ; tests du lot verts ;
commit `feat(i18n): <lot> en anglais`.

- **Task 2 — Coquille :** `App`, `TopBar`, `BrumeSidebar`, `WindowControls`, `SearchPalette`, `ShortcutsHelp`, `shortcuts.ts`, `toast.ts`, `ErrorBanner`, `AppUpdatePill`, `hooks.ts`, `bridge.ts` (aperçu web), `shared/format.ts`.
- **Task 3 — Bibliothèque et accueil :** `Library`, `LibraryFilters`, `LibraryList`, `library-query.ts`, `SelectionBar`, `CollectionsManager`, `game-grouping.ts`, `Home`, `Hero`, `Carousel`, `GameCover`, `ArtImage`, `CoverZoom`, `RandomGameModal`, `PlatformBadge`, `shared/platforms.ts`, `shared/library.ts`, `shared/smart-collections.ts`, `shared/memories.ts`, `shared/recommendations.ts`.
- **Task 4 — Fiche d'un jeu :** `GameDetail`, `GameMenu`, `GameLinks`, `GamePrices`, `GameTimeToBeat`, `GameJournal`, `GameTodos`, `GameHistoryPanel`, `GameTrackerCard`, `GameSavesCard`, `InstallDialog`, `install-dialog.ts`, `CustomArtModal`, `art-editor.ts`, `DetailLayoutEditor`, `DetailSection`, `detail-layout.ts`, `AchievementRing`, `UpdatesPanel`, `StoragePanel`, `shared/steam-sales.ts`.
- **Task 5 — Amis :** `FriendsHub`, `FriendProfile`, `PersonProfile`, `FriendAccounts`, `AddFriendForm`, `FriendsButton`, `FriendsSection`, `FriendActivity`, `shared/friend-links.ts` (messages), `shared/friend-profile.ts`, `shared/friends-hub.ts`.
- **Task 6 — Stats, souhaits, salon :** `Stats`, `StatsInsights`, `StatTiles`, `stats-layout.ts`, `StatsLayoutEditor`, `ActivityCalendar`, `YearRecapModal`, `chart-theme.ts`, `shared/insights.ts`, `Wishlist`, `wishlist-seen.ts`, `Salon`, `SalonHud`, `gamepad.ts`, `GamepadTesterModal`, `spatial-nav.ts`.
- **Task 7 — Réglages et le reste :** `Settings`, `StoresCard`, `SyncCard`, `DiagnosticModal`, `appearance.ts`, `ambient.ts`, `cover-transition.ts`, `scroll-memory.ts`, `image-src.ts`, `RichText`, données de démo visibles (`shared/demo.ts`, `demo-friends.ts`) en anglais quand la langue est l'anglais.

### Task 8: Processus principal et contenu en ligne

**Files:** `src/main/index.ts` (menus, notifications), `ipc.ts` (dialogues, toasts, erreurs), `updater.ts`, `mac-self-update.ts`, `library-service.ts` (`SourceError`), `saves.ts`, `sync-service.ts`, `steam/*`, `stores/*`, `diagnostics.ts` (textes montrés), `steam/api.ts`, `steam/friends-api.ts`, `wishlist-service.ts`, `epic/api.ts`.
- [ ] Tests rouges : menu de la zone de notification en anglais puis français après changement ; notification « Update finished » ; erreur de source traduite à l'affichage ; requêtes Steam avec `l=english` / `l=french` selon la langue.
- [ ] Implémenter (`mainT(key, params)` lit `currentLanguage()` ; menu reconstruit à l'événement ; erreurs en codes ou traduites).
- [ ] Verts ; commit `feat(i18n): processus principal et contenu en ligne dans la langue choisie`.

### Task 9: Notes de version et README

- [ ] Test rouge : `pickNotes(text, 'en')` rend la partie anglaise, `'fr'` la partie après `<!-- fr -->`, texte sans marqueur rendu tel quel.
- [ ] `build/release-notes.md` anglais puis français ; `updater.ts` choisit la partie ; README : « Install (English) » en tête.
- [ ] Commit `feat(i18n): notes de version et installation en anglais`.

### Task 10: Surnoms

**Files:** `src/main/steam/cef-bridge.ts` (`readNicknames(): Promise<Map<string, string> | null>`), `friends-service.ts` (cache `cache/steam-nicknames.json`, `FriendsSnapshot.friends[].nickname?`), `src/shared/friend-links.ts` (`renamePerson(links, id, name)`), `friends-hub.ts` (suggestions sur surnom), écrans d'amis, Réglages (« Surnoms Steam : N trouvés »).
- [ ] Tests rouges : lecture prudente (forme inconnue → `null`, ids invalides ignorés, surnoms nettoyés et tronqués) ; cache relu sans Contrôle direct ; affichage « surnom · pseudo » ; priorité nom ArcadeX > surnom > pseudo (nom = pseudo actuel ne compte pas) ; « Même personne ? » par surnom ; « Renommer » (vide refusé, 40 caractères, synchro).
- [ ] Implémenter ; verts ; commit `feat(amis): surnoms Steam et fiches renommables`.

### Task 11: Vérification dans les deux langues

- [ ] `scripts/qa-explore.mjs` : passe anglaise complète avec détecteur de mots français (hors noms de jeux) + passe française existante.
- [ ] `scripts/e2e/*` : langue choisie par variable `E2E_LANG` ; démo et profil réel en anglais (premier lancement en anglais, bascule en français et retour).
- [ ] Captures relues dans les deux langues à 1 100 et 1 920 px ; corrections RED→GREEN.
- [ ] `npm test`, `npm run typecheck`, `npm run build`, appli empaquetée ; commit.

### Task 12: Publication 0.3.63

- [ ] Version 0.3.63, notes de version bilingues, PASSATION (État + Journal), rapport QA.
- [ ] CI verte (Windows, macOS) ; fusion dans `main` (avance rapide) ; workflow Release ; téléchargement vérifié (tailles, SHA-512, version et textes anglais présents dans `app.asar`).
