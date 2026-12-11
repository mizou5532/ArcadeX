# Se connecter à Xbox et à Riot (Valorant) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user sign in to Xbox (official Microsoft window) and read their Riot Client, so ArcadeX shows real Xbox hours, achievements and friends, Riot friends with Valorant ranks, and their own Valorant matches and rank.

**Architecture:** Two main-process services, `XboxService` (`src/main/xbox/`) and `RiotService` (`src/main/riot/`), each split into pure parsers (tested on recorded fixtures) and a thin network layer with injected `fetch`/request functions. Xbox account games enter the library through the existing store pipeline (`loadStores` → `mergeStores`); friends and Valorant data reach the renderer through new `SteammmApi` methods, with demo data shared by the demo mode and the web preview.

**Tech Stack:** Electron (main + preload), React 19 + React Query, TypeScript, Vitest (+ jsdom for components), existing `fetchJson` / `HttpError` / `RateLimiter` (`src/main/http.ts`), i18n `t()` / `plural()` with `src/shared/i18n/en.ts`.

**Spec:** `docs/superpowers/specs/2026-12-07-connexion-xbox-riot-design.md`

## Global Constraints

- Read-only everywhere: no message, invitation, presence change or any write to Xbox or Riot (spec §2 anti-objectifs).
- No access to the game process, Vanguard or memory; Riot data only from the Riot Client local API and `pd.<shard>.a.pvp.net` for the user's own PUUID.
- No new third-party service: not OpenXBL, not Henrik, not valorant-api.com. Agent / map / rank names come from tables in the code.
- Xbox client id is public and lives in `src/main/xbox/client-id.ts` as `export const XBOX_CLIENT_ID = '';` (empty until the user gives it). Empty → Xbox card says « Connexion Xbox pas encore activée dans cette version » and nothing else changes.
- Secrets only in `Secrets` (`secrets.bin`): `Secrets.xbox = { refreshToken, xuid, gamertag, avatarUrl? }`. XSTS tokens in memory only. The Riot local password is never stored.
- Riot local TLS: self-signed certificate accepted **only** for `https://127.0.0.1:<lockfile port>`.
- Cadences: Xbox library ≤ 1 fetch / 15 min (plus on login); Xbox friends presence every 2 min when the window is visible, 10 min otherwise; Riot friends every 2 min while the Riot Client runs; Valorant servers at start, after a detected Valorant session end, never more than once per 10 min.
- Valorant cache: `cache/valorant-<puuid>.json`, at most 2000 matches (oldest dropped).
- Each source fails alone, keeps its last data, shows a plain-language error; nothing blocks startup.
- Nothing new in the sync file. Diagnostics show Xbox / Riot state without token, password or id.
- Every user-visible string goes through `t()` / `plural()` with its English in `src/shared/i18n/en.ts` (guard: `test/shared/i18n-leftovers.test.ts`). Demo data lives in `src/shared/demo-*.ts` (French, translated by `DEMO_EN` where shown).
- Tests run in French (`test/setup.ts`). Commit trailer as in CLAUDE.md conversation rules; PASSATION.md (État + Journal) updated and pushed at the end of each task.

## Review Focus

1. **Riot local request aimed elsewhere** — a path such as `//evil.example/x` or `@host` must never leave `127.0.0.1:<port>`, and the TLS bypass must not apply to any other host. Test in Task 6.
2. **Xbox logout or expired login** — after « Se déconnecter » every `xbox:t<titleId>` game disappears and local Xbox games lose their Xbox hours, even though `mergeSource` normally keeps vanished games. Test in Task 4.
3. **A Valorant match the user did not finish / is missing from `players`** (spectated, custom, remake, deleted subject) — must be skipped, not crash the run or count 0-minute wins. Test in Task 7.
4. **Xbox friend with private games or a userstats 403** — profile says « Ses jeux sont privés sur Xbox. », leaderboards skip them, presence still shown. Test in Task 3 and Task 5.
5. **Riot Client closed mid-run / lockfile stale** (port refuses) — friends keep their last list shown offline, state `closed`, no error toast storm. Test in Task 8.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/shared/types.ts` (modify) | `XboxStatus`, `XboxFriend`, `XboxFriendGame`, `XboxFriendsSnapshot`, `XboxFriendProfile`, `RiotStatus`, `RiotFriend`, `ValorantPresence`, `RiotFriendsSnapshot`, `ValorantMatch`, `ValorantSummary`, `Game.xbox`, `SystemPrefs.riotRead`, new `SteammmApi` methods |
| `src/shared/valorant.ts` (create) | Tier → rank name, queue label, map / agent tables, `valorantStats()` |
| `src/shared/friend-links.ts` (modify) | `sameGamertag`, `personOfXbox`, `personOfRiot`, `unlistedPeople` |
| `src/shared/friends-hub.ts` (modify) | Leaderboards by person (Steam + Xbox) |
| `src/shared/demo-platforms.ts` (create) | Demo Xbox account / games / friends, Riot friends, 30 Valorant matches |
| `src/main/xbox/client-id.ts` (create) | Public Azure application id constant |
| `src/main/xbox/auth.ts` (create) | PKCE, authorize URL, redirect parsing, Microsoft token exchange / refresh, Xbox Live token chain |
| `src/main/xbox/api.ts` (create) | titlehub, userstats, peoplehub requests and their parsers |
| `src/main/xbox/library.ts` (create) | `xboxAccountGames()` merge rules, `withXboxAccount()` for the store result |
| `src/main/xbox/service.ts` (create) | `XboxService`: login / logout / status, caches, polling, friend games, profile, demo |
| `src/main/riot/lockfile.ts` (create) | Lockfile path + parsing |
| `src/main/riot/local.ts` (create) | Pinned 127.0.0.1 client, friends / presences / session / token / region / version reads |
| `src/main/riot/presence.ts` (create) | Riot presence parsing, Valorant private blob decoding |
| `src/main/riot/valorant.ts` (create) | pd headers, shard, match-history / match-details / mmr parsing, cache merge |
| `src/main/riot/service.ts` (create) | `RiotService`: polling, Valorant scheduling, cache file, `valorantMinutes()`, demo |
| `src/main/library-service.ts` (modify) | Drop Xbox account data on logout, Xbox minutes vs chronometer, Valorant minutes, session-end hook |
| `src/main/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/main/diagnostics.ts` (modify) | Wiring, login window, prefs, diagnostics lines |
| `src/renderer/bridge.ts` (modify) | Demo API for the new methods |
| `src/renderer/hooks.ts` (modify) | `useXboxStatus`, `useXboxFriends`, `useXboxFriendProfile`, `useRiotStatus`, `useRiotFriends`, `useValorant` |
| `src/renderer/components/PlatformAccountsCard.tsx` (create) | Settings › Autres plateformes: Xbox and Riot cards |
| `src/renderer/components/PlatformFriendCard.tsx` (create) | Xbox / Riot friend card + « Créer sa fiche » + rank pill |
| `src/renderer/pages/XboxFriendProfile.tsx` (create) | Route `/xbox/:xuid` |
| `src/renderer/components/ValorantCard.tsx` (create) | Valorant card (game detail) + compact summary (Stats) |
| `src/renderer/pages/FriendsHub.tsx`, `PersonProfile.tsx`, `FriendProfile.tsx`, `GameDetail.tsx`, `Stats.tsx`, `Settings.tsx`, `components/GameCover.tsx`, `App.tsx` (modify) | Screens |
| `docs/xbox-inscription.md` (create) | Step-by-step Azure registration guide for the user |

---

### Task 1: Shared types and pure helpers

**Files:**
- Modify: `src/shared/types.ts`, `src/shared/friend-links.ts`, `src/shared/i18n/en.ts`
- Create: `src/shared/valorant.ts`
- Test: `test/shared/valorant.test.ts`, `test/shared/friend-links-platforms.test.ts`

**Interfaces:**
- Produces (types, exact):
  ```ts
  export interface XboxGameInfo { titleId: string; gamerscore?: { current: number; total: number }; consoleOnly?: boolean }
  // Game gains: xbox?: XboxGameInfo
  export interface XboxStatus { state: 'unavailable' | 'signed-out' | 'ok' | 'expired' | 'error'; gamertag?: string; avatarUrl?: string; updatedAt: string | null; error?: string; demo?: boolean }
  export interface XboxFriendGame { titleId: string; name: string; minutes: number | null; lastPlayed: string | null; achievements: { unlocked: number; total: number } | null; gamerscore: { current: number; total: number } | null; image?: string }
  export interface XboxFriend { xuid: string; gamertag: string; uniqueGamertag?: string; avatarUrl?: string; status: FriendStatus; gameName?: string; presenceText?: string; totals: { minutes: number; owned: number } | 'private' | null }
  export interface XboxFriendsSnapshot { state: 'signed-out' | 'loading' | 'ok' | 'error'; friends: XboxFriend[]; updatedAt: string | null; demo?: boolean }
  export interface XboxFriendProfile { friend: XboxFriend; games: XboxFriendGame[] | 'private' | null; gamerscore: number | null }
  export interface ValorantPresence { state: 'menus' | 'pregame' | 'ingame'; queue?: string; map?: string; score?: [number, number]; tier?: number }
  export interface RiotFriend { puuid: string; riotId: string; status: FriendStatus; product?: string; valorant?: ValorantPresence }
  export interface RiotStatus { state: 'off' | 'closed' | 'ok' | 'error'; riotId?: string; updatedAt: string | null; error?: string; valorantError?: string; demo?: boolean }
  export interface RiotFriendsSnapshot { state: 'off' | 'closed' | 'ok' | 'error'; friends: RiotFriend[]; updatedAt: string | null; demo?: boolean }
  export interface ValorantMatch { id: string; startedAt: string; minutes: number; queue: string; map: string; agent: string; result: 'win' | 'loss' | 'draw'; score: [number, number]; kills: number; deaths: number; assists: number }
  export interface ValorantSummary { riotId: string; tier: number | null; rr: number | null; bestTier: number | null; matches: ValorantMatch[]; updatedAt: string | null; demo?: boolean }
  // SystemPrefs gains: riotRead?: boolean   (absent = on)
  // SteammmApi gains:
  getXboxStatus(): Promise<XboxStatus>; xboxLogin(): Promise<XboxStatus>; xboxLogout(): Promise<XboxStatus>;
  getXboxFriends(): Promise<XboxFriendsSnapshot>; getXboxFriendProfile(xuid: string): Promise<XboxFriendProfile | null>;
  getRiotStatus(): Promise<RiotStatus>; getRiotFriends(): Promise<RiotFriendsSnapshot>; getValorant(): Promise<ValorantSummary | null>;
  ```
  `ValorantMatch.map` / `.agent` are display names (proper nouns, same in both languages); `.queue` is a code (`competitive`, `unrated`, `swiftplay`, `spikerush`, `deathmatch`, `ggteam`, `onefa`, `hurm`, `premier`, `custom`, other → as is).
- Produces (`src/shared/valorant.ts`):
  `rankName(tier: number | null | undefined): string` · `rankColor(tier: number): string` · `queueLabel(code: string): string` · `mapName(mapId: string): string` · `agentName(uuid: string): string` · `valorantStats(matches: readonly ValorantMatch[]): { count: number; wins: number; winRate: number | null; kd: number | null; minutes: number; since: string | null; topAgents: { agent: string; count: number }[] }`
- Produces (`src/shared/friend-links.ts`):
  `sameGamertag(a: string, b: string): boolean` · `personOfXbox(links, f: { gamertag: string; uniqueGamertag?: string }): LinkedFriend | undefined` · `personOfRiot(links, riotId: string): LinkedFriend | undefined` · `unlistedPeople(links, listed: { steamIds: readonly string[]; xbox: readonly XboxFriend[]; riot: readonly RiotFriend[] }): LinkedFriend[]`

- [ ] **Step 1: Write the failing tests**

```ts
// test/shared/valorant.test.ts
it('nomme les rangs', () => {
  expect(rankName(0)).toBe('Non classé');
  expect(rankName(3)).toBe('Fer 1');
  expect(rankName(14)).toBe('Or 3');
  expect(rankName(21)).toBe('Ascendant 1');
  expect(rankName(27)).toBe('Radiant');
  expect(rankName(null)).toBe('Non classé');
  expect(rankName(99)).toBe('Non classé');
});
it('nomme cartes et agents connus, sinon un repli lisible', () => {
  expect(mapName('/Game/Maps/Bonsai/Bonsai')).toBe('Split');
  expect(mapName('/Game/Maps/Ascent/Ascent')).toBe('Ascent');
  expect(mapName('/Game/Maps/Zzz/NewMap')).toBe('NewMap');
  expect(agentName('add6443a-41bd-e414-f6ad-e58d267f4e95')).toBe('Jett');
  expect(agentName('00000000-0000-0000-0000-000000000000')).toBe('Agent inconnu');
});
it('libellés de file', () => {
  expect(queueLabel('competitive')).toBe('Compétition');
  expect(queueLabel('unrated')).toBe('Non classé');
  expect(queueLabel('weird')).toBe('weird');
});
it('statistiques sur les parties connues', () => {
  const m = (o: Partial<ValorantMatch>): ValorantMatch => ({ id: 'x', startedAt: '2026-12-01T20:00:00Z', minutes: 40, queue: 'competitive', map: 'Ascent', agent: 'Jett', result: 'win', score: [13, 7], kills: 20, deaths: 10, assists: 5, ...o });
  const s = valorantStats([m({ id: 'a' }), m({ id: 'b', result: 'loss', kills: 10, deaths: 20, agent: 'Sage', startedAt: '2026-11-01T20:00:00Z' }), m({ id: 'c', result: 'draw', agent: 'Jett' })]);
  expect(s).toMatchObject({ count: 3, wins: 1, minutes: 120, since: '2026-11-01T20:00:00Z' });
  expect(s.winRate).toBeCloseTo(1 / 3);
  expect(s.kd).toBeCloseTo(50 / 40);
  expect(s.topAgents[0]).toEqual({ agent: 'Jett', count: 2 });
  expect(valorantStats([])).toMatchObject({ count: 0, winRate: null, kd: null, minutes: 0, since: null });
});
```

```ts
// test/shared/friend-links-platforms.test.ts
const links = [
  { id: 'ami:1', name: 'Sarah', accounts: [{ platform: 'steam', id: '76561190000000001' }, { platform: 'xbox', id: 'Sarah Plays' }], createdAt: '' },
  { id: 'ami:2', name: 'Karim', accounts: [{ platform: 'riot', id: 'Karim#EUW' }], createdAt: '' },
  { id: 'ami:3', name: 'Noa', accounts: [{ platform: 'xbox', id: 'Noa#123' }], createdAt: '' },
  { id: 'ami:4', name: 'Lou', accounts: [{ platform: 'epic', id: 'lou' }], createdAt: '' },
] as LinkedFriend[];
it('gamertag : sans casse ni espaces, suffixe compris', () => {
  expect(sameGamertag('Sarah Plays', 'sarahplays')).toBe(true);
  expect(sameGamertag('Noa#123', 'noa#124')).toBe(false);
  expect(personOfXbox(links, { gamertag: 'SARAHPLAYS' })?.id).toBe('ami:1');
  expect(personOfXbox(links, { gamertag: 'Noa', uniqueGamertag: 'Noa#123' })?.id).toBe('ami:3');
  expect(personOfXbox(links, { gamertag: 'Noa' })).toBeUndefined();
});
it('Riot ID sans casse', () => expect(personOfRiot(links, 'karim#euw')?.id).toBe('ami:2'));
it('fiches non listées : aucun de leurs comptes n’est un ami affiché', () => {
  const left = unlistedPeople(links, { steamIds: ['76561190000000001'], xbox: [{ xuid: '1', gamertag: 'Noa', uniqueGamertag: 'Noa#123', status: 'online', totals: null }], riot: [] });
  expect(left.map((p) => p.id)).toEqual(['ami:2', 'ami:4']);
});
```

- [ ] **Step 2: Run to verify they fail** — `npx vitest run test/shared/valorant.test.ts test/shared/friend-links-platforms.test.ts` → FAIL (modules / exports missing).

- [ ] **Step 3: Implement**
  - Types exactly as in Interfaces. Add the `SteammmApi` methods (the preload / bridge / ipc entries come in Tasks 5, 8, 9; until then TypeScript errors there are fixed with stubs in the same commit: preload `invoke('<name>')`, bridge demo returning `{ state: 'unavailable', updatedAt: null }` / `{ state: 'signed-out', friends: [], updatedAt: null }` / `{ state: 'off', … }` / `null`, ipc handlers returning the same).
  - `rankName`: tiers 0–2 « Non classé »; 3–26 groups of three: Fer, Bronze, Argent, Or, Platine, Diamant, Ascendant, Immortel + ` 1|2|3`; 27 Radiant; each base name through `t()`. `rankColor` one hex per group (Radiant gold).
  - Map table (path → name): Ascent→Ascent, Bonsai→Split, Duality→Bind, Triad→Haven, Port→Icebox, Foxtrot→Breeze, Canyon→Fracture, Pitt→Pearl, Jam→Lotus, Juliett→Sunset, Infinity→Abyss, Rook→Corrode, Range→« Le Stand » (t), HURM_Alley→District, HURM_Yard→Piazza, HURM_Bowl→Kasbah, HURM_Helix→Drift, HURM_HighTide→Glitch; match on the last path segment, fallback that segment.
  - Agent table (uuid lower-case → name): Jett add6443a-41bd-e414-f6ad-e58d267f4e95, Reyna a3bfb853-43b2-7238-a4f1-ad90e9e46bcc, Raze f94c3b30-42be-e959-889c-5aa313dba261, Sage 569fdd95-4d10-43ab-ca70-79becc718b46, Sova 320b2a48-4d9b-a075-30f1-1f93a9b638fa, Phoenix eb93336a-449b-9c1b-0a54-a891f7921d69, Brimstone 9f0d8ba9-4140-b941-57d3-a7ad57c6b417, Viper 707eab51-4836-f488-046a-cda6bf494859, Omen 8e253930-4c05-31dd-1b6c-968525494517, Cypher 117ed9e3-49f3-6512-3ccf-0cada7e3823b, Breach 5f8d3a7f-467b-97f3-062c-13acf203c006, Killjoy 1e58de9c-4950-5125-93e9-a0aee9f98746, Skye 6f2a04ca-43e0-be17-7f36-b3908627744d, Yoru 7f94d92c-4234-0a36-9646-3a87eb8b5c89, Astra 41fb69c1-4189-7b37-f117-bcaf1e96f1bf, KAY/O 601dbbe7-43ce-be57-2a40-4abd24953621, Chamber 22697a3d-45bf-8dd7-4fec-84a9e28c69d7, Neon bb2a4828-46eb-8cd1-e765-15848195d751, Fade dade69b4-4f5a-8528-247b-219e5a1facd6, Harbor 95b78ed7-4637-86d9-7e41-71ba8c293152, Gekko e370fa57-4757-3604-3648-499e1f642d3f, Deadlock cc8b64c8-4b25-4ff9-6e7f-37b4da43d235, Iso 0e38b510-41a8-5780-5e8f-568b2a4f2d6c, Clove 1dbf2edd-4729-0984-3115-daa5eed44993, Vyse efba5359-4016-a1e5-7626-b1ae76895940, Tejo b444168c-4e35-8076-db47-ef9bf368f384, Waylay df1cb487-4902-002e-5c17-d28e83e78588. Unknown → `t('Agent inconnu')`.
  - Queue labels (t): competitive « Compétition », unrated « Non classé », swiftplay « Vélocité », spikerush « Spike Rush », deathmatch « Combat à mort », ggteam « Escalade », onefa « Réplication », hurm « Combat à mort par équipe », premier « Premier », custom « Personnalisée ».
  - `valorantStats`: winRate = wins / count; kd = Σkills / max(1, Σdeaths) (null when count 0); since = oldest `startedAt`; topAgents sorted by count desc then name, max 3.
  - `sameGamertag`: both `normalize('NFC').toLocaleLowerCase('fr').replace(/\s+/g, '')` equal. `personOfXbox` matches an xbox account against `gamertag` or `uniqueGamertag`. `personOfRiot` uses `sameAccount` with platform `riot`. `unlistedPeople` keeps people none of whose accounts is a listed Steam id, Xbox friend (by `personOfXbox`) or Riot friend; sorted by name `localeCompare(…, 'fr')`.
  - English for every new key in `en.ts` (scratchpad script `keys.cjs` lists missing keys).

- [ ] **Step 4: Run** — same command → PASS; `npm run typecheck` → no errors.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Xbox et Riot : types partagés, rangs Valorant, liens des fiches"`

---

### Task 2: Xbox sign-in (PKCE, Microsoft tokens, Xbox Live tokens)

**Files:**
- Create: `src/main/xbox/client-id.ts`, `src/main/xbox/auth.ts`
- Modify: `src/main/storage.ts` (`Secrets.xbox`)
- Test: `test/main/xbox-auth.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const XBOX_REDIRECT = 'http://localhost/arcadex-xbox';
  export function pkcePair(rand?: (n: number) => Buffer): { verifier: string; challenge: string };
  export function authorizeUrl(clientId: string, challenge: string, state: string): string;
  export function redirectResult(url: string, state: string): { code: string } | { error: string } | null; // null = not our redirect
  export interface MsTokens { accessToken: string; refreshToken: string; expiresAt: number }
  export function exchangeCode(clientId: string, code: string, verifier: string, fetchImpl?: typeof fetch): Promise<MsTokens>;
  export function refreshMs(clientId: string, refreshToken: string, fetchImpl?: typeof fetch): Promise<MsTokens>;
  export interface XblSession { header: string; xuid: string; gamertag: string; expiresAt: number }
  export function xboxLiveSession(msAccessToken: string, fetchImpl?: typeof fetch): Promise<XblSession>;
  export class XboxAuthError extends Error { constructor(public kind: 'expired' | 'no-account' | 'child' | 'network', message: string) }
  // Secrets: xbox?: { refreshToken: string; xuid: string; gamertag: string; avatarUrl?: string }
  ```
- Endpoints (builder's choice under spec §8, as used by xbox-webapi-python for Azure ids): authorize `https://login.live.com/oauth20_authorize.srf`, token `https://login.live.com/oauth20_token.srf` (form POST: `client_id`, `grant_type`, `code`/`refresh_token`, `redirect_uri`, `code_verifier`, `scope`), scope `XboxLive.signin XboxLive.offline_access`; user token `POST https://user.auth.xboxlive.com/user/authenticate` with `{ RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT', Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: 'd=<access>' } }` and header `x-xbl-contract-version: 1`; XSTS `POST https://xsts.auth.xboxlive.com/xsts/authorize` with `{ RelyingParty: 'http://xboxlive.com', TokenType: 'JWT', Properties: { SandboxId: 'RETAIL', UserTokens: [userToken] } }`; header = `XBL3.0 x=<uhs>;<xsts token>`, xuid / gamertag from `DisplayClaims.xui[0].xid / gtg`. XSTS 401 `XErr` 2148916233 → `no-account`, 2148916238 → `child`.

- [ ] **Step 1: Write the failing tests** (fake `fetchImpl` recording requests)
  - `pkcePair` with a fixed `rand`: verifier is 43–128 chars of `[A-Za-z0-9-._~]`, challenge = base64url(SHA-256(verifier)) without `=`.
  - `authorizeUrl('cid', 'ch', 'st')` has `client_id=cid`, `response_type=code`, `redirect_uri=http://localhost/arcadex-xbox`, `scope=XboxLive.signin XboxLive.offline_access`, `code_challenge=ch`, `code_challenge_method=S256`, `state=st`.
  - `redirectResult('http://localhost/arcadex-xbox?code=abc&state=st', 'st')` → `{ code: 'abc' }`; wrong state → `{ error: … }`; `?error=access_denied&state=st` → `{ error: … }`; `https://login.live.com/…` → `null`.
  - `exchangeCode` posts form fields above and returns `expiresAt = now + expires_in*1000`; HTTP 400 `invalid_grant` on `refreshMs` → rejects `XboxAuthError` kind `expired`.
  - `xboxLiveSession` sends `RpsTicket: 'd=tok'`, then XSTS with the user token, returns `{ header: 'XBL3.0 x=UHS;XSTS', xuid: '2533…', gamertag: 'Moi' }`; XSTS 401 with `XErr: 2148916233` → kind `no-account`.
- [ ] **Step 2: Run** `npx vitest run test/main/xbox-auth.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** with `node:crypto` (`randomBytes`, `createHash`); requests through `fetchImpl` (default `fetch`) with a 15 s timeout; errors never include tokens in messages.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `Xbox : connexion Microsoft (PKCE) et jetons Xbox Live`

---

### Task 3: Xbox Live API client and parsers

**Files:**
- Create: `src/main/xbox/api.ts`, `test/fixtures/xbox/titlehub.json`, `test/fixtures/xbox/userstats.json`, `test/fixtures/xbox/peoplehub.json`
- Test: `test/main/xbox-api.test.ts`

**Interfaces:**
- Consumes: `XblSession.header` (Task 2).
- Produces:
  ```ts
  export interface XboxTitle { titleId: string; name: string; pfn: string | null; productId: string | null; devices: string[]; image?: string; lastPlayed: string | null; achievements: { unlocked: number; total: number } | null; gamerscore: { current: number; total: number } | null }
  export function parseTitles(json: unknown): XboxTitle[];                 // only type === 'Game'
  export function parseMinutes(json: unknown): Map<string, number>;        // titleId → minutes
  export function parsePeople(json: unknown): Omit<XboxFriend, 'totals'>[];
  export interface XboxApi {
    titles(xuid: string): Promise<XboxTitle[] | 'private'>;
    minutes(xuid: string, titleIds: string[]): Promise<Map<string, number> | 'private'>;
    friends(): Promise<Omit<XboxFriend, 'totals'>[]>;
    avatar(xuid: string): Promise<string | undefined>;
  }
  export function createXboxApi(header: () => Promise<string>, opts?: { fetchImpl?: typeof fetch; language?: () => string; limiter?: RateLimiter }): XboxApi;
  ```
- Requests: titles `GET https://titlehub.xboxlive.com/users/xuid(<xuid>)/titles/titlehistory/decoration/achievement,image,detail` (`x-xbl-contract-version: 2`, `Accept-Language` en-US / fr-FR); minutes `POST https://userstats.xboxlive.com/batch` (`x-xbl-contract-version: 2`, body `{ arrangebyfield: 'xuid', xuids: [xuid], groups: [], stats: titleIds.map((id) => ({ name: 'MinutesPlayed', titleid: id })) }`, 50 titles per request); friends `GET https://peoplehub.xboxlive.com/users/me/people/social/decoration/detail,presenceDetail` (`x-xbl-contract-version: 5`); avatar `GET https://profile.xboxlive.com/users/xuid(<xuid>)/profile/settings?settings=GameDisplayPicRaw` (`x-xbl-contract-version: 3`). HTTP 403 on titles / minutes → `'private'`. xuid must match `/^\d{1,20}$/` before it enters a URL.
- Presence mapping: `presenceState` Online + a `presenceDetails` entry with `IsGame && IsPrimary` → `status 'ingame'`, `gameName` = its `PresenceText`'s title (fallback `presenceText`); Online otherwise → `online`; Away → `away`; else `offline`.

- [ ] **Step 1: Write fixtures** (hand-made from the documented shapes: 4 titles incl. one `type: 'App'`, one with `pfn: null` and devices `['XboxSeries']`, one PC game with `pfn: 'Microsoft.624F8B84B80_8wekyb3d8bbwe'`; userstats with string `value`s; peoplehub with 3 people: in game, online, offline) **and failing tests**:
  - `parseTitles(fixture)` drops the App, keeps 3, maps `achievement.currentAchievements/totalAchievements` and `currentGamerscore/totalGamerscore`, `titleHistory.lastTimePlayed`, `displayImage`, `detail.productId`.
  - `parseMinutes(fixture).get('1234')` → 1250 (string parsed); non-numeric values dropped.
  - `parsePeople(fixture)` statuses `['ingame','online','offline']`, in-game `gameName: 'Forza Horizon 5'`, `uniqueGamertag` from `uniqueModernGamertag`.
  - `createXboxApi` with a fake fetch: titles 403 → `'private'`; `minutes(x, 120 ids)` sends 3 requests; `titles('../x')` rejects without calling fetch; every request carries `Authorization` from `header()` and the contract version above.
- [ ] **Step 2: Run** `npx vitest run test/main/xbox-api.test.ts` → FAIL.
- [ ] **Step 3: Implement** with `fetchJson`; parsers tolerate missing fields (never throw on shape).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `Xbox : API Xbox Live (titres, minutes, amis) et lecteurs`

---

### Task 4: Xbox games in the library

**Files:**
- Create: `src/main/xbox/library.ts`
- Modify: `src/main/stores/index.ts` (`StoreLoadResult.xboxAccount?: boolean`), `src/main/library-service.ts` (`mergeStores`, `withTrackedPlaytime`)
- Test: `test/main/xbox-library.test.ts`, `test/main/library-service-xbox.test.ts`

**Interfaces:**
- Consumes: `XboxTitle` (Task 3), `storeGame` (`src/main/stores/game.ts`).
- Produces:
  ```ts
  export const CONSOLE_DEVICES: readonly string[]; // 'XboxOne','XboxSeries','Xbox360','Scarlett','Durango'
  export function xboxAccountGames(titles: readonly XboxTitle[], minutes: ReadonlyMap<string, number>, local: readonly Game[]): Game[]; // returns ALL xbox games: local ones enriched + account-only
  export function withXboxAccount(res: StoreLoadResult, account: { titles: XboxTitle[]; minutes: Map<string, number> } | null): StoreLoadResult;
  ```
- Rules (spec §5.2): same game when `pfn.toLowerCase().startsWith(local.platformId.toLowerCase() + '_')`; titles with neither `pfn` nor a console device are excluded; unmatched → `storeGame('xbox', 't' + titleId, name, { installed: false, playtimeMinutes: minutes ?? null, lastPlayed, achievements: { unlocked, total, recent: [] } | null, art: { cover: image }, xbox: { titleId, gamerscore, consoleOnly } , launch })` where `consoleOnly = has console device && no 'PC'/'Win32' device`, `launch` = `{ install: { url: 'msxbox://game/?productId=<id>' }, store: 'https://www.xbox.com/games/store/-/<id>' }` only when `productId` matches `/^[A-Za-z0-9]{6,20}$/` and not consoleOnly; matched local game keeps its fields and gains `playtimeMinutes` (Xbox minutes when known), `lastPlayed` (later of the two), `achievements`, `xbox`, cover if it had none. `withXboxAccount(res, null)` returns `{ ...res, xboxAccount: false }`; otherwise replaces the xbox games of `res.games` by `xboxAccountGames(...)`, sets `xboxAccount: true`, updates the xbox `status.games` count, and does nothing when the xbox platform is disabled.
- LibraryService: in `mergeStores`, when `res.xboxAccount === false`, `before` (xbox) drops games that have `xbox` set — so account-only games vanish and local games come back without Xbox hours. In `withTrackedPlaytime`, a game with `xbox` and known minutes keeps them, but `lastPlayed` becomes the later of its own and the last chronometer session end.

- [ ] **Step 1: Failing tests**
  - `xboxAccountGames`: local `xbox:Microsoft.624F8B84B80` + title pfn `Microsoft.624F8B84B80_8wekyb3d8bbwe` with 1250 min → one game id `xbox:Microsoft.624F8B84B80`, `installed: true`, `playtimeMinutes: 1250`, `xbox.titleId` set; console-only title → id `xbox:t<id>`, `installed: false`, `xbox.consoleOnly: true`, no `launch.play`; title with `pfn: null` and devices `['PC']` → absent; local game with no title → unchanged.
  - `withXboxAccount` on a result whose status lists xbox `{ games: 1 }` → status games equals the new count; disabled xbox → result unchanged except `xboxAccount`.
  - `library-service-xbox`: refresh with an account (loadStores returns `withXboxAccount(res, account)`) shows `xbox:t42`; next refresh with `withXboxAccount(res, null)` → `xbox:t42` absent and the local game's `playtimeMinutes` back to `null` (or its chronometer minutes) — **Review Focus 2**.
  - Chronometer: a local xbox game with a 30-min live session ending 2026-12-06T22:00Z and Xbox minutes 600 / lastPlayed 2026-12-01 → `playtimeMinutes 600`, `lastPlayed` 2026-12-06T22:00Z.
- [ ] **Step 2: Run** `npx vitest run test/main/xbox-library.test.ts test/main/library-service-xbox.test.ts` → FAIL.
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4: Run** → PASS; then `npx vitest run test/main` → all green.
- [ ] **Step 5: Commit** — `Xbox : jeux du compte dans la bibliothèque (PC et console)`

---

### Task 5: XboxService, IPC and login window

**Files:**
- Create: `src/main/xbox/service.ts`
- Modify: `src/main/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/main/diagnostics.ts`
- Test: `test/main/xbox-service.test.ts`, `test/main/ipc.test.ts` (extend)

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  ```ts
  export interface XboxServiceDeps {
    clientId: string;
    readSecrets(): Promise<Secrets>; writeSecrets(s: Secrets): Promise<void>;
    readCache(name: string): Promise<unknown>; writeCache(name: string, v: unknown): Promise<void>; removeCache(prefix: string): Promise<void>;
    isDemo(): boolean; visible(): boolean; now?: () => Date;
    auth?: { exchangeCode: typeof exchangeCode; refreshMs: typeof refreshMs; xboxLiveSession: typeof xboxLiveSession };
    api?: (header: () => Promise<string>) => XboxApi;
    onChange?: () => void; // library refresh after login / logout
  }
  export class XboxService {
    status(): XboxStatus;
    loginUrl(): { url: string; state: string; verifier: string } | null;           // null when clientId === ''
    finishLogin(code: string, verifier: string): Promise<XboxStatus>;
    logout(): Promise<XboxStatus>;
    libraryData(force?: boolean): Promise<{ titles: XboxTitle[]; minutes: Map<string, number> } | null>; // ≤ 1 fetch / 15 min, cache `xbox-<xuid>.json`
    friends(): XboxFriendsSnapshot;
    tick(): Promise<void>;           // called every 30 s by index.ts; presence due after 2 min visible / 10 min hidden; friend games ≤ 1 friend / 2 s, each ≤ 1 / 6 h, cache `xbox-friends-<xuid>.json`
    friendProfile(xuid: string): Promise<XboxFriendProfile | null>;   // null when not a friend
    diagnostics(): string[];
  }
  export function presenceDue(last: number | null, now: number, visible: boolean): boolean;
  ```
- IPC: `getXboxStatus`, `xboxLogin` (opens `BrowserWindow` partition `xbox-login`, loads `loginUrl().url`, captures `XBOX_REDIRECT` with `session.webRequest.onBeforeRequest({ urls: ['http://localhost/arcadex-xbox*'] })`, cancels the request, `redirectResult`, then `finishLogin`; closed window → `t('Connexion annulée')`), `xboxLogout`, `getXboxFriends`, `getXboxFriendProfile(xuid)` (xuid checked `/^\d{1,20}$/`, demo ids `demo-x-[a-z]+`). index.ts: `loadStores = async () => withXboxAccount(await loadStoreGames(...), await xbox.libraryData().catch(() => null))`, interval 30 s calling `xbox.tick()`, `onChange: () => service.refreshSoon()`.
- Errors: refresh refused → state `expired` + error « Reconnecte-toi à Xbox. »; network → state stays `ok` with `error`, last data kept. `clientId === ''` → state `unavailable`.

- [ ] **Step 1: Failing tests** (fake auth + fake api + in-memory secrets / cache; fixed `now`)
  - `status()` with `clientId: ''` → `{ state: 'unavailable' }` and `loginUrl()` → `null`.
  - `finishLogin` stores `Secrets.xbox` with refresh token, xuid, gamertag; `status().state === 'ok'`; `onChange` called once.
  - `libraryData()` twice within 15 min → api `titles` called once; after 16 min → twice; `libraryData(true)` forces.
  - `refreshMs` rejecting `XboxAuthError('expired')` → state `expired`, `libraryData()` → `null`.
  - `logout()` removes `Secrets.xbox`, calls `removeCache('xbox-')`, state `signed-out`, `onChange` called.
  - `presenceDue(null, 0, true)` true; `(0, 119_000, true)` false; `(0, 120_000, true)` true; `(0, 300_000, false)` false; `(0, 600_000, false)` true.
  - Friends: api `titles` → `'private'` for one friend → his `totals === 'private'`, others `{ minutes, owned }` from title + minutes — **Review Focus 4**; `friendProfile` of that friend → `games: 'private'`.
  - Demo: `isDemo()` true → status `ok` with demo gamertag, `friends()` = demo friends, no api call.
  - ipc: `getXboxFriendProfile('abc')` → `null` without calling the service.
- [ ] **Step 2: Run** `npx vitest run test/main/xbox-service.test.ts test/main/ipc.test.ts` → FAIL.
- [ ] **Step 3: Implement**; diagnostics lines: `Xbox : connecté` / `non connecté` / `à reconnecter` / `indisponible`, friend count, last update — no gamertag, xuid or token.
- [ ] **Step 4: Run** → PASS; `npm run typecheck` clean.
- [ ] **Step 5: Commit** — `Xbox : service, fenêtre de connexion, IPC`

---

### Task 6: Riot Client local access

**Files:**
- Create: `src/main/riot/lockfile.ts`, `src/main/riot/local.ts`, `src/main/riot/presence.ts`, `test/fixtures/riot/friends.json`, `test/fixtures/riot/presences.json`
- Test: `test/main/riot-local.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Lockfile { port: number; password: string }
  export function lockfilePath(platform: NodeJS.Platform, env: { LOCALAPPDATA?: string; HOME?: string }): string | null;
  export function parseLockfile(text: string): Lockfile | null;          // "Riot Client:pid:port:password:https"
  export type LocalGet = (lock: Lockfile, path: string) => Promise<unknown>;
  export function localUrl(lock: Lockfile, path: string): string;        // throws unless host 127.0.0.1 and port lock.port
  export const httpsLocalGet: LocalGet;                                  // node:https, Basic riot:<pw>, rejectUnauthorized:false ONLY in this agent
  export interface RiotLocal {
    session(): Promise<{ puuid: string; riotId: string } | null>;        // /chat/v1/session
    friends(): Promise<RiotFriend[]>;                                    // /chat/v4/friends + /chat/v4/presences
    token(): Promise<{ accessToken: string; entitlement: string; puuid: string }>; // /entitlements/v1/token
    region(): Promise<string | null>;                                    // /riotclient/region-locale → region
    valorantVersion(): Promise<string | null>;                           // /product-session/v1/external-sessions (valorant .version)
  }
  export function createRiotLocal(lock: Lockfile, get?: LocalGet): RiotLocal;
  export function decodeValorantPrivate(b64: string): ValorantPresence | null;
  export function parseFriends(friends: unknown, presences: unknown): RiotFriend[];
  ```
- Presence: `state` chat → online, away → away, dnd → busy, mobile/offline/absent → offline; `product === 'valorant'` and decoded `sessionLoopState` INGAME / PREGAME → status `ingame`. Private blob: old flat shape (`sessionLoopState`, `queueId`, `matchMap`, `partyOwnerMatchScoreAllyTeam`, `partyOwnerMatchScoreEnemyTeam`, `competitiveTier`) **and** new nested shape (`matchPresenceData.{sessionLoopState,queueId,matchMap}`, `partyPresenceData.{partyOwnerMatchScoreAllyTeam,…}`, `playerPresenceData.competitiveTier`); map through `mapName`; invalid base64 / JSON → `null`. Friends are de-duplicated by puuid; `riotId = game_name#game_tag`; entries without a game name are skipped.

- [ ] **Step 1: Failing tests**
  - `parseLockfile('Riot Client:1234:51234:pw:https')` → `{ port: 51234, password: 'pw' }`; bad text / port 0 / port 70000 → `null`.
  - `lockfilePath('win32', { LOCALAPPDATA: 'C:\\U\\AppData\\Local' })` ends with `Riot Games\\Riot Client\\Config\\lockfile`; darwin under `HOME/Library/Application Support/Riot Games/Riot Client/Config/lockfile`; linux → `null`.
  - **Review Focus 1:** `localUrl(lock, '/chat/v4/friends')` → `https://127.0.0.1:51234/chat/v4/friends`; `localUrl(lock, '//evil.example/x')`, `localUrl(lock, 'https://evil.example/')`, `localUrl(lock, '@evil.example/')` all throw.
  - `decodeValorantPrivate` on base64 of the old shape and of the new shape both give `{ state: 'ingame', queue: 'competitive', map: 'Ascent', score: [7, 5], tier: 17 }`; garbage → `null`.
  - `parseFriends(fixtures)` → statuses (`ingame` for a valorant INGAME friend with `valorant.tier`), offline friend kept, duplicate puuid once.
  - `createRiotLocal` with a fake `get` builds the right paths and returns `session().riotId === 'Moi#EUW'`.
- [ ] **Step 2: Run** `npx vitest run test/main/riot-local.test.ts` → FAIL.
- [ ] **Step 3: Implement**; `httpsLocalGet` creates its own `https.Agent({ rejectUnauthorized: false })` used only for `localUrl` results, timeout 5 s, header `Authorization: Basic base64('riot:' + password)`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `Riot : accès local au Riot Client (amis, présence)`

---

### Task 7: Valorant servers (matches, rank) and match cache

**Files:**
- Create: `src/main/riot/valorant.ts`, `test/fixtures/riot/match-history.json`, `test/fixtures/riot/match-details.json`, `test/fixtures/riot/mmr.json`
- Test: `test/main/valorant.test.ts`

**Interfaces:**
- Consumes: `RiotLocal.token / region / valorantVersion` (Task 6), `mapName`, `agentName` (Task 1).
- Produces:
  ```ts
  export function shardOf(region: string | null): 'na' | 'eu' | 'ap' | 'kr' | null;
  export function readShooterLogVersion(text: string): string | null;   // "CI server version: release-…"
  export interface PdAuth { accessToken: string; entitlement: string; version: string | null }
  export function pdHeaders(a: PdAuth): Record<string, string>;
  export function parseHistory(json: unknown): { id: string; startedAt: string }[];
  export function summarizeMatch(json: unknown, puuid: string): ValorantMatch | null;
  export function parseMmr(json: unknown): { tier: number | null; rr: number | null; bestTier: number | null };
  export function mergeMatches(known: readonly ValorantMatch[], added: readonly ValorantMatch[], max?: number): ValorantMatch[]; // newest first, unique id, max 2000
  export function createValorantApi(shard: string, auth: PdAuth, fetchImpl?: typeof fetch): { history(puuid: string): Promise<{ id: string; startedAt: string }[]>; details(id: string): Promise<unknown>; mmr(puuid: string): Promise<unknown> };
  ```
- Values: `shardOf` — NA, LATAM, LA1, LA2, LAN, LAS, BR, BR1 → `na`; EU, EUW, EUW1, EUNE, EUN1, TR, TR1, RU, ME1 → `eu`; AP, OC1, OCE, JP, JP1, SG2, PH2, TH2, TW2, VN2 → `ap`; KR → `kr`; case-insensitive; else `null`. Headers: `Authorization: Bearer <access>`, `X-Riot-Entitlements-JWT`, `X-Riot-ClientPlatform` = base64 of `{"platformType":"PC","platformOS":"Windows","platformOSVersion":"10.0.19042.1.256.64bit","platformChipset":"Unknown"}`, `X-Riot-ClientVersion` only when known. URLs: `https://pd.<shard>.a.pvp.net/match-history/v1/history/<puuid>?startIndex=0&endIndex=20`, `/match-details/v1/matches/<id>`, `/mmr/v1/players/<puuid>`; puuid and match id must match `/^[0-9a-f-]{36}$/i`.
- `summarizeMatch`: player = `players[].subject === puuid` (absent → `null`); `matchInfo.isCompleted === false` or `gameLengthMillis <= 0` → `null`; `minutes = round(gameLengthMillis / 60000)`; `queue = matchInfo.queueID || (isRanked ? 'competitive' : 'custom')`; result from the player's team `won`, `draw` when both teams have equal `roundsWon` and none `won`; `score = [own roundsWon, best other roundsWon]`; deathmatch (no teams) → result `win` when the player has the most kills, else `loss`, score `[kills, best other kills]`.
- `parseMmr`: `tier` / `rr` from `LatestCompetitiveUpdate.TierAfterUpdate / RankedRatingAfterUpdate` (fallback the latest season entry); `bestTier` = max over `QueueSkills.competitive.SeasonalInfoBySeasonID[*]` of the highest key of `WinsByTier` and `CompetitiveTier`; 0 → `null`.

- [ ] **Step 1: Failing tests**
  - `shardOf('EUW')` → `eu`, `shardOf('br')` → `na`, `shardOf('xx')` → `null`.
  - `readShooterLogVersion('…CI server version: release-09.10-shipping-15-2958034\n…')` → `release-09.10-shipping-15-2958034`.
  - `pdHeaders({ accessToken: 'a', entitlement: 'e', version: null })` has no `X-Riot-ClientVersion`; platform header decodes to the JSON above.
  - `summarizeMatch(details, me)` → `{ map: 'Ascent', agent: 'Jett', result: 'win', score: [13, 9], kills: 21, deaths: 14, assists: 6, minutes: 38, queue: 'competitive' }`; **Review Focus 3:** with `me` absent from `players` → `null`; with `isCompleted: false` → `null`; deathmatch fixture variant → `score[0] === kills`.
  - `parseMmr(fixture)` → `{ tier: 17, rr: 54, bestTier: 19 }`; `{}` → all `null`.
  - `mergeMatches` keeps newest first, drops duplicates, `max 3` keeps the 3 newest.
  - `createValorantApi('eu', …).history('not-a-uuid')` rejects without a request.
- [ ] **Step 2: Run** `npx vitest run test/main/valorant.test.ts` → FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `Valorant : parties, rang et cache local`

---

### Task 8: RiotService, IPC and library hours for Valorant

**Files:**
- Create: `src/main/riot/service.ts`
- Modify: `src/main/ipc.ts` (handlers + `riotRead` in `setSystemPrefs`), `src/preload/index.ts`, `src/main/index.ts`, `src/main/diagnostics.ts`, `src/main/library-service.ts` (`LibraryDeps.valorantMinutes?: () => number | null`, `LibraryDeps.onSessionEnd?: (gameId: string) => void`)
- Test: `test/main/riot-service.test.ts`, `test/main/library-service-valorant.test.ts`, `test/main/ipc.test.ts` (extend)

**Interfaces:**
- Consumes: Tasks 6–7.
- Produces:
  ```ts
  export interface RiotServiceDeps {
    enabled(): boolean; isDemo(): boolean; now?: () => Date;
    readLockfile(): Promise<string | null>;
    local?: (lock: Lockfile) => RiotLocal;
    valorantApi?: (shard: string, auth: PdAuth) => ReturnType<typeof createValorantApi>;
    readShooterLog(): Promise<string | null>;
    readCache(name: string): Promise<unknown>; writeCache(name: string, v: unknown): Promise<void>;
    onChange?: () => void;
  }
  export class RiotService {
    status(): RiotStatus; friends(): RiotFriendsSnapshot; valorant(): ValorantSummary | null;
    tick(): Promise<void>;                       // every 30 s from index.ts; local reads due every 2 min; Valorant run when requested and ≥ 10 min since last run
    requestValorant(): void;                     // at start and from LibraryDeps.onSessionEnd('riot:valorant')
    valorantMinutes(): number | null;            // Σ match minutes, null when no matches
    diagnostics(): string[];
  }
  ```
- Behaviour: `enabled()` false → state `off`, no lockfile read, no request. Lockfile missing or local request refused → state `closed`, friends kept with status `offline` — **Review Focus 5**. A Valorant run: token + region + version (external session, else ShooterGame.log), history, details only for unknown ids (sequential, 1 s apart via `RateLimiter`), mmr, `mergeMatches`, write `valorant-<puuid>.json` `{ riotId, tier, rr, bestTier, matches, updatedAt }`; first `valorant()` after start reads that cache. Any Valorant error → `valorantError` set, other data kept. Library: in `withTrackedPlaytime`, `riot:valorant` gets `max(chronometer minutes, valorantMinutes())`; `endSession` calls `deps.onSessionEnd?.(gameId)`.
- IPC: `getRiotStatus`, `getRiotFriends`, `getValorant`; `setSystemPrefs` accepts boolean `riotRead` and calls `riot.tick()` after a change.

- [ ] **Step 1: Failing tests** (fake local / api / files, fixed clock)
  - Disabled → `status().state === 'off'` and `readLockfile` never called.
  - No lockfile → `closed`; then lockfile present → `ok` with `riotId`, friends listed; then local `get` rejects ECONNREFUSED → `closed`, same friends, all `offline`, `onChange` called once per state change (not per tick).
  - Ticks at t = 0, 60 s, 120 s → friends read at 0 and 120 s only.
  - `requestValorant()` at start → one run; a second request 5 min later runs at 10 min, not before; details fetched only for 2 new ids out of 20 when 18 are cached.
  - Cache over 2000 matches trimmed to 2000.
  - `valorantMinutes()` = Σ minutes.
  - `library-service-valorant`: chronometer 300 min, `valorantMinutes` 420 → `riot:valorant` shows 420; chronometer 500 → 500.
  - Demo → status `ok`, demo friends and demo summary, no lockfile read.
  - ipc: `setSystemPrefs({ riotRead: false })` stores `riotRead: false`.
- [ ] **Step 2: Run** `npx vitest run test/main/riot-service.test.ts test/main/library-service-valorant.test.ts test/main/ipc.test.ts` → FAIL.
- [ ] **Step 3: Implement**; wire in index.ts (`readLockfile` from `lockfilePath(process.platform, process.env)`, ShooterGame.log at `%LOCALAPPDATA%\VALORANT\Saved\Logs\ShooterGame.log`, `enabled: () => systemPrefs.get().riotRead !== false`, `isDemo: () => service.demoMode()`, interval shared with Xbox, `requestValorant()` once at startup).
- [ ] **Step 4: Run** → PASS; `npx vitest run test/main` and `npm run typecheck` clean.
- [ ] **Step 5: Commit** — `Riot : service, amis, Valorant et heures de la bibliothèque`

---

### Task 9: Demo and web preview data

**Files:**
- Create: `src/shared/demo-platforms.ts`
- Modify: `src/renderer/bridge.ts`, `src/shared/i18n/demo-en` table if demo strings are shown (`DEMO_EN`), `src/main/xbox/service.ts` and `src/main/riot/service.ts` demo branches (use these exports)
- Test: `test/shared/demo-platforms.test.ts`

**Interfaces:**
- Produces: `DEMO_XBOX_STATUS: XboxStatus`, `demoXboxGames(): Game[]` (8 Xbox games incl. 2 console-only; the existing demo `xbox:Microsoft.624F8B84B80` Forza Horizon 5 gains `xbox` info; the others are added to `DEMO_GAMES` in `src/shared/demo.ts`, so both `LibraryService` demo mode and the bridge show them), `DEMO_XBOX_FRIENDS: XboxFriend[]` (4, one `totals: 'private'`, one gamertag `SarahPlays` to match the demo card Sarah), `demoXboxProfile(xuid): XboxFriendProfile | null`, `DEMO_RIOT_STATUS`, `DEMO_RIOT_FRIENDS: RiotFriend[]` (4, ranks varied, one in game, one `Karim#EUW` and one `Mehdi#7777` to match demo cards), `demoValorant(now: Date): ValorantSummary` (30 matches over the last 45 days).
- Bridge: new methods return these (respecting `systemPrefs.riotRead === false` → `off`, `xboxLogin` → `ok`, `xboxLogout` → `signed-out` until reload).

- [ ] **Step 1: Failing test** — 8 Xbox games, exactly 2 with `xbox.consoleOnly`; one Xbox friend private; `personOfXbox(DEMO_LINKS, …)` finds Sarah; `personOfRiot` finds Karim and Mehdi; `demoValorant(new Date('2026-12-07')).matches.length === 30`, sorted newest first, all within 45 days; xuids match `/^demo-x-[a-z]+$/`.
- [ ] **Step 2: Run** `npx vitest run test/shared/demo-platforms.test.ts` → FAIL.
- [ ] **Step 3: Implement** (deterministic data, no `Math.random`).
- [ ] **Step 4: Run** → PASS; `npx vite build --config vite.web.config.ts` succeeds.
- [ ] **Step 5: Commit** — `Xbox et Riot : données d'exemple (démo et aperçu web)`

---

### Task 10: Settings cards

**Files:**
- Create: `src/renderer/components/PlatformAccountsCard.tsx`
- Modify: `src/renderer/hooks.ts`, `src/renderer/pages/Settings.tsx` (render after `StoresCard`)
- Test: `test/renderer/platform-accounts-card.test.tsx` (jsdom)

**Interfaces:**
- Consumes: API methods (Task 1), hooks.
- Produces hooks: `useXboxStatus()`, `useXboxFriends()` (refetch 60 s), `useXboxFriendProfile(xuid)`, `useRiotStatus()` (refetch 60 s), `useRiotFriends()` (refetch 60 s), `useValorant()` (refetch 5 min); `useXboxLogin()` / `useXboxLogout()` mutations that invalidate `xbox*` and `library` queries.
- Copy (t): Xbox — « Connexion Xbox pas encore activée dans cette version » (unavailable), « Se connecter à Xbox » / « Connexion… », « Connecté en tant que {gamertag} », « Se déconnecter », « Mis à jour {when} », « Reconnecte-toi à Xbox. »; Riot — « Riot Client ouvert — connecté en tant que {riotId} », « Ouvre le Riot Client pour mettre à jour tes infos Riot », switch « Lire mes infos Riot », off text « Lecture Riot coupée : aucune requête. ».

- [ ] **Step 1: Failing tests** (mock `api` like existing renderer tests): unavailable state shows the « pas encore activée » text and no button; signed-out shows « Se connecter à Xbox », click calls `api.xboxLogin`; ok shows gamertag and « Se déconnecter »; Riot closed text; switch off calls `api.setSystemPrefs({ riotRead: false })`.
- [ ] **Step 2: Run** `npx vitest run test/renderer/platform-accounts-card.test.tsx` → FAIL.
- [ ] **Step 3: Implement** with the existing card / pill classes of `StoresCard`.
- [ ] **Step 4: Run** → PASS; `npx vitest run test/shared/i18n-leftovers.test.ts` → PASS.
- [ ] **Step 5: Commit** — `Réglages : cartes Xbox et Riot`

---

### Task 11: Friends page — Xbox and Riot sections, cards, rankings by person

**Files:**
- Create: `src/renderer/components/PlatformFriendCard.tsx`
- Modify: `src/renderer/pages/FriendsHub.tsx`, `src/shared/friends-hub.ts`, `src/shared/friend-links.ts` (`platformCounts` counts Xbox / Riot friends)
- Test: `test/shared/friends-hub-xbox.test.ts`, `test/renderer/platform-friend-card.test.tsx`

**Interfaces:**
- Consumes: `personOfXbox`, `personOfRiot`, `unlistedPeople`, `addPerson`, `rankName`, `rankColor`, `queueLabel`.
- Produces:
  ```ts
  // friends-hub.ts
  export function buildLeaderboards(overview: FriendsOverview, myGames: readonly Game[], me: { name: string; avatarUrl?: string }, xbox?: { friends: readonly XboxFriend[]; links: readonly LinkedFriend[] }): Leaderboard[];
  // friend-links.ts
  export function platformCounts(links, steamFriendIds, extra?: { xbox: readonly XboxFriend[]; riot: readonly RiotFriend[] }): { platform: FriendAccountPlatform; count: number }[];
  ```
- Rankings: in `total` and `owned` only, an Xbox friend with numeric totals adds to the row of the Steam friend of the same card (row id = steamId) or gets a row `xbox:<xuid>` named after the card or the gamertag; « Toi » adds own games with `xbox` set (minutes, count). `recent`, `played`, `affinity` unchanged. Private / null totals skipped.
- Page: boards shown when the Steam overview is ok **or** Xbox friends exist (overview replaced by an empty ok overview then). Sections « Xbox ({n}) » and « Riot ({n}) » after « Tous tes amis », hidden when the state is `signed-out` / `off` with no friends; cards sorted in game, online, away, offline. Xbox card links to `/xbox/:xuid`; Riot card shows a rank pill (`rankName`, `rankColor`) and, in game, « {queue} · {map} · {a}–{b} ». Linked card: « Fiche : {name} » chip linking `/ami/:id`; else button « Créer sa fiche » → `addPerson(links, gamertag | riot game name, { platform, id }, new Date())`, toast « Fiche de {name} créée ». « Sur d’autres plateformes » uses `unlistedPeople`.

- [ ] **Step 1: Failing tests**
  - `buildLeaderboards` with Steam friend `S` (600 min, 3 games) whose card has Xbox `SarahPlays` (totals 400 min, 2 games) → `total` row `S` = 1000, `owned` = 5; Xbox-only friend `N` → row `xbox:N1` with its totals; private Xbox friend absent; `recent` rows unchanged; me row includes my `xbox`-tagged game minutes.
  - `platformCounts` with 2 Xbox and 1 Riot friends → xbox count includes them without double-counting a card that also lists the gamertag.
  - Card: linked friend shows « Fiche : Sarah »; unlinked shows « Créer sa fiche », click saves a new person with the xbox account; Riot in-game shows « Compétition · Ascent · 7–5 » and « Platine 3 ».
- [ ] **Step 2: Run** `npx vitest run test/shared/friends-hub-xbox.test.ts test/renderer/platform-friend-card.test.tsx` → FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** → PASS; full `npx vitest run` green.
- [ ] **Step 5: Commit** — `Amis : sections Xbox et Riot, fiches, classements par personne`

---

### Task 12: Xbox friend profile and linked activity on people

**Files:**
- Create: `src/renderer/pages/XboxFriendProfile.tsx`
- Modify: `src/renderer/App.tsx` (route `/xbox/:xuid`), `src/renderer/pages/PersonProfile.tsx`, `src/renderer/pages/FriendProfile.tsx`
- Test: `test/renderer/xbox-friend-profile.test.tsx`

**Interfaces:**
- Consumes: `useXboxFriendProfile`, `useXboxFriends`, `useRiotFriends`, `personOfXbox`, `personOfRiot`, `FriendAccountsCard` / `RenameButton` (existing, `src/renderer/components/FriendAccounts.tsx`).
- Page: header (avatar, gamertag, status / presence text, gamerscore), « Ses comptes » (the card's `FriendAccountsCard`, else « Créer sa fiche »), « Ensemble » (titleIds both have: my games with `xbox.titleId`), « Ses jeux » sorted by minutes (name, hours or « — », last played, achievements x / y, gamerscore). `games === 'private'` → « Ses jeux sont privés sur Xbox. »; `null` profile → « Cet ami Xbox est introuvable. » with a link back to `/friends`.
- PersonProfile: for an Xbox account matched to a listed Xbox friend, a row with status, current game, hours / games and a link to `/xbox/:xuid`; for a Riot account matched to a Riot friend, status, rank pill, current Valorant match. FriendProfile (Steam): when the person also has a matched Xbox friend with totals, line « Sur Xbox : {hours} sur {n} jeux ».

- [ ] **Step 1: Failing tests** (MemoryRouter at `/xbox/demo-x-sarah` with mocked api): shows gamertag, « Ses jeux » with the first game's hours; private profile text; unknown xuid text.
- [ ] **Step 2: Run** `npx vitest run test/renderer/xbox-friend-profile.test.tsx` → FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `Amis : profil d'un ami Xbox, activité Xbox et Riot sur les fiches`

---

### Task 13: Game pages, covers and stats

**Files:**
- Create: `src/renderer/components/ValorantCard.tsx`
- Modify: `src/renderer/pages/GameDetail.tsx`, `src/renderer/components/GameCover.tsx`, `src/renderer/pages/Stats.tsx`, `src/renderer/detail-layout.ts` (new section id `valorant`)
- Test: `test/renderer/valorant-card.test.tsx`, `test/renderer/primary-action-language.test.ts` (extend), `test/shared/insights-xbox.test.ts`

**Interfaces:**
- Consumes: `useValorant`, `valorantStats`, `rankName`, `rankColor`, `queueLabel`, `Game.xbox`.
- Valorant card (detail of `riot:valorant` only, when `useValorant()` is non-null): rank + best rank pills, RR, win rate, K/D, top agents, « Temps en partie : {h} sur {n} parties connues depuis le {date} », last 10 matches (date, queue, map, agent, Victoire / Défaite / Égalité, score, K/D/A, duration), `valorantError` shown in small text. Compact variant on Stats: rank, win rate, time in game.
- Xbox: detail shows « Gamerscore {current} / {total} » next to achievements; cover and detail show a « Console » badge when `xbox.consoleOnly`; primary action for `consoleOnly` is disabled with « Ce jeu a été joué sur console ».
- Stats: Xbox hours already count through `playtimeMinutes`; the test pins that totals and per-platform time include an `xbox`-tagged game.

- [ ] **Step 1: Failing tests**: Valorant card renders « Platine 3 », « Meilleur rang : Diamant 2 », win rate « 50 % », « 10 parties » listed max; primary action label for a console-only game is « Ce jeu a été joué sur console » and disabled; per-platform stats include an xbox game's 600 minutes (if this passes immediately it stays as a guard — ledger it).
- [ ] **Step 2: Run** `npx vitest run test/renderer/valorant-card.test.tsx test/renderer/primary-action-language.test.ts test/shared/insights-xbox.test.ts` → FAIL (except a guard that already passes).
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** → PASS; full `npx vitest run` green; `npm run typecheck` clean.
- [ ] **Step 5: Commit** — `Jeux : carte Valorant, gamerscore, jeux console, stats`

---

### Task 14: Guide, verification, docs

**Files:**
- Create: `docs/xbox-inscription.md`, `docs/qa/2026-12-07-xbox-riot.md`
- Modify: `PASSATION.md`, `build/release-notes.md` (draft for the next version, English then `## Français`), `scripts/e2e/demo.cjs` (visit `/friends` Xbox / Riot sections and `/game/riot:valorant`)

- [ ] **Step 1: Guide** `docs/xbox-inscription.md` (French, step by step): portal.azure.com › Microsoft Entra ID › Inscriptions d'applications › Nouvelle inscription; name « ArcadeX »; « Comptes Microsoft personnels uniquement »; Plateforme « Applications mobiles et de bureau », URI de redirection `http://localhost/arcadex-xbox`; Authentification › « Autoriser les flux clients publics » = Oui; copy « ID d'application (client) » and send it; no secret to create.
- [ ] **Step 2: Full checks** — `npx vitest run` → all pass (report count); `npm run typecheck` clean; `npm run build` OK; i18n guard green; `keys.cjs` shows no missing key.
- [ ] **Step 3: Web QA** — preview on port 4180, screenshots in both languages of Settings (Xbox + Riot cards), Friends (Xbox / Riot sections, rankings), `/xbox/demo-x-sarah`, `/game/riot:valorant`, a console-only game; English scan (`scratchpad/enqa/scan.cjs`) finds no French on these pages; `npm run qa` passes.
- [ ] **Step 4: E2E demo** — `xvfb-run -a -s "-screen 0 1920x1200x24" node scripts/e2e/demo.cjs` passes with the new steps.
- [ ] **Step 5: Docs** — QA report; PASSATION État + Journal (what works, what needs the Azure id, what the user must check on the real PC per spec §9); release notes draft. Commit and push — `Xbox et Riot : guide d'inscription, vérifications, passation`.
