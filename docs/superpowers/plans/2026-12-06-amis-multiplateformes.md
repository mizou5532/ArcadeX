# Amis multi-plateformes — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Relier les comptes d'un ami sur plusieurs plateformes et montrer des statistiques « ensemble » qui traversent les plateformes.

**Architecture:** Logique pure dans `src/shared/friend-links.ts` (règles des identifiants, nettoyage, opérations, liens publics, statistiques « ensemble ») ; liens rangés dans les données perso (`UserData.friendLinks`, synchronisés par `sync-merge.ts`) ; deux appels IPC (`getFriendLinks`, `setFriendLinks`) revalidés dans le processus principal ; interface : carte « Ses comptes » + « Ensemble » sur le profil d'ami, fiche `/ami/:id`, page Amis, carte « Tes amis sur <plateforme> » des fiches de jeu.

**Tech Stack:** Electron 45, React 19, TypeScript, Tailwind 4, @tanstack/react-query, Vitest (+ jsdom), Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-06-amis-multiplateformes-design.md`

## Global Constraints

- Interface en français, tutoiement ; aucune couleur littérale dans `src/renderer` (classes et jetons du thème).
- Toute donnée venue du rendu est revalidée dans le processus principal (`cleanFriendLinks`) ; aucun nouvel hôte réseau.
- Plateformes d'un compte d'ami : `steam`, `epic`, `xbox`, `riot`, `battlenet`, `ubisoft`, `ea`, `gog`, `rockstar`.
- Personne : id `ami:<12 hex>`, nom 1–40 caractères, 1–12 comptes, un seul compte Steam, 300 personnes au plus ; un compte (plateforme + id sans casse) appartient à une seule personne.
- Liens publics : `https://steamcommunity.com/profiles/<17 chiffres>/`, `https://tracker.gg/valorant/profile/riot/<Riot ID encodé>/overview`, `https://overwatch.blizzard.com/fr-fr/career/<Pseudo-1234 encodé>/` ; rien pour les autres.
- Le comportement Steam existant ne change pas, sauf « Jeux en commun » (copies d'autres plateformes).
- Tests de rendu : `// @vitest-environment jsdom` en tête de fichier.

## Review Focus

1. Identifiants avec accents, espaces et casse (`  élodie#euw `, `Élodie#EUW` déjà pris, `Karim` sans `#` pour Riot) → nettoyés, refusés en double, message clair si mal formés.
2. Un ami Steam relié puis retiré de la liste d'amis Steam → sa fiche reste joignable (`/ami/:id`), sans boucle de redirection.
3. Données de synchro venues d'une autre version ou abîmées → entrées invalides écartées, jamais d'erreur ; aller-retour sans perte.
4. Page Amis sans Steam configuré → « Ajouter un ami » et « Sur d'autres plateformes » utilisables.
5. Un même jeu sur deux de mes plateformes (Steam + GOG) ou masqué → compté une fois (copie Steam d'abord), jamais s'il est masqué.

---

### Task 1: Modèle et règles des comptes d'amis

**Files:**
- Modify: `src/shared/types.ts` (types seulement)
- Create: `src/shared/friend-links.ts`
- Test: `test/shared/friend-links.test.ts`

**Interfaces:**
- Produces (types) : `type FriendAccountPlatform = 'steam' | 'epic' | 'xbox' | 'riot' | 'battlenet' | 'ubisoft' | 'ea' | 'gog' | 'rockstar'` ; `interface FriendAccount { platform: FriendAccountPlatform; id: string }` ; `interface LinkedFriend { id: string; name: string; accounts: FriendAccount[]; createdAt: string }`.
- Produces (fonctions) :
  - `FRIEND_PLATFORMS: readonly FriendAccountPlatform[]`, `isFriendPlatform(v: unknown): v is FriendAccountPlatform`
  - `accountRule(p): { label: string; placeholder: string; hint: string }`
  - `checkAccount(p, raw: unknown): { id: string } | { error: string }`
  - `sameAccount(a: FriendAccount, b: FriendAccount): boolean`
  - `cleanFriendLinks(raw: unknown): LinkedFriend[]`
  - `newFriendId(rand?: () => number): string`
  - `accountUrl(a: FriendAccount): string | null`
  - `personOfSteam(links, steamId): LinkedFriend | undefined`, `accountOwner(links, a): LinkedFriend | undefined`
  - `addAccount(links, target: { personId: string } | { steamId: string; name: string }, a, now: Date, rand?): LinkedFriend[]`
  - `removeAccount(links, personId, a): LinkedFriend[]`, `removePerson(links, personId): LinkedFriend[]`
  - `addPerson(links, name, a, now, rand?): { links: LinkedFriend[]; id: string }`
  - `linkToSteam(links, personId, steamId, steamName, now, rand?): LinkedFriend[]`
  - `sameNameSuggestions(links, steamFriends: { steamId: string; name: string }[]): { personId: string; steamId: string }[]`
  - `platformsInCommon(myGames: readonly Game[], accounts: readonly FriendAccount[], steamFriend: boolean): FriendAccountPlatform[]`
  - `playTogether(myGames: readonly Game[], platforms: readonly FriendAccountPlatform[], max = 8): Game[]`
  - `friendsOnPlatform(links, p): { person: LinkedFriend; ids: string[] }[]`
  - `platformCounts(links, steamFriendIds: readonly string[]): { platform: FriendAccountPlatform; count: number }[]`

- [ ] **Step 1: tests (RED)** — `test/shared/friend-links.test.ts`, au moins :
  - `checkAccount('riot', '  Élodie#EUW ')` → `{ id: 'Élodie#EUW' }` ; `'Karim'` → erreur contenant `Pseudo#TAG` ; tag de 6 caractères refusé ; pseudo de 2 caractères refusé.
  - `checkAccount('battlenet', 'Karim#2194')` ok ; `'Ka rim#2194'` et `'Karim#12'` refusés.
  - `checkAccount('steam', '76561198000000001')` ok, `'demo-karim'` ok, `'123'` refusé ; `checkAccount('epic', 'a')` refusé, `'\u0007x'` refusé, 33 caractères refusé.
  - `cleanFriendLinks` : garde une personne valide ; écarte id mal formé, nom vide, aucun compte valide, deuxième compte Steam d'une personne, compte déjà pris (même casse ignorée) par une personne précédente, 13e compte, 301e personne, non-tableau → `[]`.
  - `accountUrl` : Steam 17 chiffres → `https://steamcommunity.com/profiles/76561198000000001/` ; démo → null ; Riot `C9 leaf#XITER` → `https://tracker.gg/valorant/profile/riot/C9%20leaf%23XITER/overview` ; BattleTag `ZeeDoes#1992` → `https://overwatch.blizzard.com/fr-fr/career/ZeeDoes-1992/` ; Xbox → null.
  - `addAccount` sur un ami Steam sans fiche → crée `{ name, accounts: [steam, compte] }` ; un compte pris ailleurs est déplacé et la fiche vidée disparaît ; un compte Steam ajouté remplace l'ancien.
  - `removeAccount` du dernier compte → la fiche disparaît ; `linkToSteam` fusionne une fiche hors Steam dans celle de l'ami Steam (comptes réunis sans doublon).
  - `sameNameSuggestions` : nom égal sans accents ni casse, ou pseudo avant `#` égal → suggestion ; fiche déjà reliée à Steam → aucune.
  - `platformsInCommon` : ignore les jeux masqués ; Steam seulement si `steamFriend` ; ordre de `FRIEND_PLATFORMS`.
  - `playTogether` : installés d'abord puis plus joués, jamais Steam ni masqués, `max` respecté.
  - `friendsOnPlatform` et `platformCounts` (Steam = nombre d'amis Steam + fiches avec un compte Steam hors de cette liste).
- [ ] **Step 2: run** `npx vitest run test/shared/friend-links.test.ts` — Expected: FAIL (module absent).
- [ ] **Step 3: implement** `src/shared/friend-links.ts` (normalisation NFC ; comparaison sans casse par `toLocaleLowerCase('fr')`).
- [ ] **Step 4: run** — Expected: PASS ; `npm run typecheck` propre.
- [ ] **Step 5: commit** `feat(amis): modèle et règles des comptes d'amis multi-plateformes`.

### Task 2: Jeux en commun toutes plateformes

**Files:** Modify `src/shared/friend-profile.ts`, `src/renderer/pages/FriendProfile.tsx` (badge) ; Test `test/shared/friend-profile.test.ts`.

**Interfaces:** `CommonGame` gagne `myPlatform: Platform`. `buildProfileStats` rapproche ses jeux Steam de mes jeux non masqués : AppID Steam d'abord, sinon titre normalisé (`normalize` de `library.ts`) parmi mes jeux hors Steam (installé, puis plus joué).

- [ ] **Step 1: tests (RED)** — ma copie GOG de « The Witcher 3 » rapprochée de son AppID 292030 (`myPlatform: 'gog'`, mes minutes) ; si j'ai aussi la copie Steam, c'est elle ; copie masquée ignorée ; succès comparés seulement pour les copies Steam (pas d'erreur sur une copie GOG) ; affinité augmentée par le rapprochement.
- [ ] **Step 2: run** `npx vitest run test/shared/friend-profile.test.ts` — Expected: FAIL.
- [ ] **Step 3: implement** + badge « toi sur <plateforme> » dans « Jeux en commun » (test de rendu dans `test/renderer/friend-profile.test.tsx`).
- [ ] **Step 4: run** — Expected: PASS.
- [ ] **Step 5: commit** `feat(amis): jeux en commun avec mes copies des autres plateformes`.

### Task 3: Rangement, synchronisation, IPC et aperçu web

**Files:** Modify `src/main/storage.ts`, `src/main/library-service.ts`, `src/main/sync-merge.ts`, `src/main/ipc.ts`, `src/preload/index.ts`, `src/shared/types.ts` (SteammmApi), `src/renderer/bridge.ts`, `src/shared/demo-friends.ts`, `src/renderer/hooks.ts`. Tests : `test/main/storage.test.ts`, `test/main/library-friend-links.test.ts`, `test/main/sync-merge.test.ts`, `test/main/ipc.test.ts`, `test/renderer/bridge-friend-links.test.ts`, `test/renderer/library-sync.test.tsx`.

**Interfaces:**
- `UserData.friendLinks?: LinkedFriend[]` (lu par `cleanFriendLinks`).
- `LibraryService.friendLinks(): Promise<LinkedFriend[]>` ; `LibraryService.setFriendLinks(raw: unknown): Promise<LinkedFriend[]>` (nettoie, enregistre, annonce le changement ; démo : en mémoire, départ `demoFriendLinks()`).
- Synchro : éléments `friend:<id>` ; `unflattenUserData` les repasse par `cleanFriendLinks`.
- SteammmApi : `getFriendLinks(): Promise<LinkedFriend[]>` ; `setFriendLinks(list: LinkedFriend[]): Promise<LinkedFriend[]>`.
- `demoFriendLinks(): LinkedFriend[]` (Karim : Riot + Battle.net ; Sarah : Xbox + Epic ; Lucas : Epic ; hors Steam : Mehdi (Riot + Ubisoft), Jade (Battle.net + GOG), Nora (EA, même nom que l'amie Steam Nora → suggestion)).
- Hooks : `useFriendLinks()` (clé `['friend-links']`), `useSetFriendLinks(): (next: LinkedFriend[]) => Promise<void>` ; `useLibrarySync` invalide `['friend-links']`.

- [ ] **Step 1: tests (RED)** — lecture disque nettoyée ; service : enregistre + `changed`, démo sans écriture ; synchro : aller-retour, entrée invalide écartée, version ancienne sans `friend:` → rien ; IPC : non-tableau → `[]` enregistré tel quel nettoyé ; aperçu web : départ démo, nettoyage identique ; invalidation de `['friend-links']`.
- [ ] **Step 2: run** les fichiers de test — Expected: FAIL.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run** + `npm run typecheck` + `npm run build` — Expected: PASS.
- [ ] **Step 5: commit** `feat(amis): liens d'amis rangés, synchronisés et exposés par l'IPC`.

### Task 4: « Ses comptes » et « Ensemble » sur le profil d'un ami Steam

**Files:** Create `src/renderer/components/FriendAccounts.tsx` ; Modify `src/renderer/pages/FriendProfile.tsx` ; Test `test/renderer/friend-accounts.test.tsx`.

**Interfaces:** `FriendAccountsCard({ person, steam }: { person: LinkedFriend | undefined; steam?: { steamId: string; name: string } })`, `TogetherCard({ name, accounts, steamFriend }: { name: string; accounts: FriendAccount[]; steamFriend: boolean })`.

- [ ] **Step 1: tests (RED)** — liste des comptes avec logo, identifiant, « Copier » (presse-papiers), « Voir le profil » (lien `https` attendu, `target="_blank"`) seulement si `accountUrl` ; ajout : choix de plateforme, aide, erreur en clair, compte déjà associé à X refusé, succès → `setFriendLinks` appelé avec la nouvelle liste ; retrait ; « Ensemble » : plateformes en commun et jeux à lancer ensemble, message si aucune.
- [ ] **Step 2: run** `npx vitest run test/renderer/friend-accounts.test.tsx` — Expected: FAIL.
- [ ] **Step 3: implement** + insertion dans `FriendProfile.tsx` (« Ses comptes » sous l'en-tête, même profil privé ; « Ensemble » dans la grille).
- [ ] **Step 4: run** — Expected: PASS.
- [ ] **Step 5: commit** `feat(amis): comptes associés et statistiques ensemble sur le profil d'ami`.

### Task 5: Fiche d'un ami hors Steam (`/ami/:id`)

**Files:** Create `src/renderer/pages/PersonProfile.tsx` ; Modify `src/renderer/App.tsx` ; Test `test/renderer/person-profile.test.tsx`.

- [ ] **Step 1: tests (RED)** — nom, comptes, « Ensemble » ; fiche avec compte Steam d'un ami Steam actuel → redirection `/friend/:steamId` ; compte Steam qui n'est plus un ami → fiche affichée (pas de boucle) ; « C'est aussi un ami Steam ? » → `linkToSteam` puis `/friend/:steamId` ; « Retirer cet ami » en deux clics ; id inconnu → « Ami introuvable ».
- [ ] **Step 2: run** — Expected: FAIL.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run** — Expected: PASS.
- [ ] **Step 5: commit** `feat(amis): fiche d'un ami hors Steam`.

### Task 6: Page Amis

**Files:** Modify `src/renderer/pages/FriendsHub.tsx` ; Create `src/renderer/components/AddFriendForm.tsx` ; Test `test/renderer/friends-hub.test.tsx` (existant, étendu).

- [ ] **Step 1: tests (RED)** — « Ajouter un ami » (nom + plateforme + identifiant → nouvelle fiche, ouverture de `/ami/:id`) ; section « Sur d'autres plateformes » ; logos des autres comptes sur la carte d'un ami Steam ; « Même personne ? » → « Associer » (`linkToSteam`) et « Ignorer » (mémorisé localement) ; « Tes amis par plateforme » ; Steam indisponible → message Steam + parties multi-plateformes présentes.
- [ ] **Step 2: run** — Expected: FAIL.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run** — Expected: PASS.
- [ ] **Step 5: commit** `feat(amis): page Amis multi-plateformes`.

### Task 7: « Tes amis sur <plateforme> » sur la fiche d'un jeu

**Files:** Modify `src/renderer/components/FriendsSection.tsx`, `src/renderer/pages/GameDetail.tsx` ; Test `test/renderer/platform-friends.test.tsx`.

- [ ] **Step 1: tests (RED)** — VALORANT (Riot) : Karim et Mehdi avec leur Riot ID à copier ; jeu Steam : carte Steam inchangée ; plateforme sans ami : rien ; jeu manuel : rien.
- [ ] **Step 2: run** — Expected: FAIL.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run** — Expected: PASS.
- [ ] **Step 5: commit** `feat(amis): amis d'une plateforme sur la fiche de ses jeux`.

### Task 8: Vérification, QA web, notes de version, passation

**Files:** `scripts/qa-explore.mjs`, `build/release-notes.md`, `PASSATION.md`.

- [ ] **Step 1:** pas de QA pour la fiche `/ami/:id`, l'ajout d'un ami, « Ses comptes » et la carte « Tes amis sur Riot Games ».
- [ ] **Step 2: run** `npm test`, `npm run typecheck`, `npm run build`, `npm run qa` — Expected: tout vert.
- [ ] **Step 3:** notes de version 0.3.62 (section amis), PASSATION (État + Journal).
- [ ] **Step 4: commit** `chore(amis): QA, notes de version et passation`.

## Registre des décisions prises pendant la réalisation

Écarts au plan ou choix qu'il laissait ouverts, avec ce que chacun coûte s'il est faux. La relecture
finale a été faite par l'IA elle-même, sans second relecteur.

- **Étape 1** — Identifiants souples mais cadrés (Riot : pseudo 3 à 16, tag 3 à 5 ; BattleTag : 2 à 12 lettres ou chiffres, numéro de 4 à 6 chiffres ; autres : 2 à 32 caractères), les règles exactes n'étant pas publiées ou variant selon la région. *Coût :* un identifiant exotique valide refusé (l'aide montre le format).
- **Étape 1** — `linkToSteam` et `addAccount` gardent eux-mêmes les règles (un seul compte Steam, compte déplacé, fiche vide retirée), en plus de `cleanFriendLinks`. *Coût :* aucun.
- **Étape 1** — Vérification d'espace redondante retirée du BattleTag (trouvée par mutation). *Coût :* aucun.
- **Étape 2** — Titres rapprochés par `canonicalGameKey` (la règle du regroupement des doublons), pas par l'ancien `normalize`. *Coût :* les éditions d'un même jeu se rapprochent, ce qui est voulu.
- **Étape 2** — Ton temps sur une autre plateforme peut être inconnu : jamais meneur ni conseil « jamais lancé », affiché « — ». *Coût :* un « — » au lieu de « 0 h ».
- **Étape 2** — Une de tes copies ne sert qu'un de ses jeux (le plus joué la prend) ; tes copies Steam ne sont jamais rapprochées par le titre. *Coût :* une seconde édition à lui listée sous « Karim l'a, pas toi ».
- **Étape 3** — Le fichier de synchro dit quels types il connaît (`kinds`) ; ce qu'un fichier d'une ancienne version dit des fiches est ignoré, sinon elle effacerait les fiches des deux côtés. *Coût :* une fiche supprimée sur un ordinateur encore en ancienne version revient.
- **Étape 3** — Fiches triées par date de création puis identifiant avant nettoyage, pour que les deux ordinateurs tranchent pareil. *Coût :* aucun visible.
- **Étape 3** — L'IPC ne transmet qu'une liste (sinon une liste vide) et le service nettoie tout. *Coût :* aucun (voir le premier mineur reporté).
- **Étape 4** — Steam n'est pas proposé dans « Associer un compte » : il vient de la liste d'amis. *Coût :* on ne peut pas noter le SteamID de quelqu'un hors de tes amis Steam.
- **Étape 4** — Un compte déjà associé à quelqu'un d'autre est refusé (« Ce compte est déjà associé à … ») au lieu d'être déplacé. *Coût :* une étape de plus pour le déplacer.
- **Étape 4** — « Ses comptes » suit toujours la fiche à jour (trouvé en TDD : juste après la création, le compte ajouté ne pouvait pas être retiré). *Coût :* aucun.
- **Étape 4** — « Ensemble » s'affiche aussi sur un profil Steam privé (il n'utilise aucune donnée Steam de l'ami). *Coût :* une carte de plus.
- **Étape 4** — Carte de profil commune (`ProfileCard.tsx`). *Coût :* aucun.
- **Étape 5** — Depuis « Profil introuvable », la fiche s'ouvre sans renvoi automatique vers le profil (pas d'aller-retour). *Coût :* aucun.
- **Étape 5** — « C'est aussi un ami Steam ? » seulement pour une fiche sans compte Steam et une liste d'amis non vide ; l'ami au même nom est présélectionné. *Coût :* invisible sans Steam configuré.
- **Étape 5** — Après « Relier », la page ouvre d'elle-même le profil Steam. *Coût :* aucun.
- **Étape 6** — L'entrée « Amis » reste visible sauf si les amis Steam sont coupés et qu'aucune fiche n'existe ; elle s'allume aussi sur `/ami/…`. *Coût :* sans Steam, la partie Steam de la page dit « Amis indisponibles ».
- **Étape 6** — « Sur d'autres plateformes » liste toute fiche sans ami Steam actuel, jamais deux fois. *Coût :* une fiche Steam + Riot y apparaît quand Steam est coupé.
- **Étape 6** — « Ajouter un ami » refuse un compte d'une autre fiche et une 301ᵉ fiche, avec un message. *Coût :* une étape de plus pour déplacer un compte.
- **Étape 6** — Formulaire de compte et logos communs (`AccountForm`, `PlatformLogos`). *Coût :* aucun.
- **Étape 6** — « Ignorer » de « Même personne ? » est gardé sur cet ordinateur seulement (200 au plus). *Coût :* la suggestion revient une fois sur l'autre ordinateur.
- **Étape 7** — Sur la fiche d'un jeu, identifiants à copier mais pas de lien « Voir le profil » (tracker.gg serait faux pour League of Legends ou Diablo IV). *Coût :* un clic de plus, par la fiche de l'ami.
- **Étape 7** — Une ligne par ami avec tous ses comptes sur la plateforme ; la carte prend la place « amis » de la mise en page de la fiche. *Coût :* aucun.
- **Étape 8** — Six parcours QA et des audits de mise en page ajoutés. *Coût :* aucun.
- **Étape 8** — Noms des plateformes à côté des logos dans « Sur d'autres plateformes » (les logos seuls se lisaient mal). *Coût :* aucun.
- **Relecture finale** — Refusé : importer automatiquement listes d'amis, présence ou heures des autres plateformes (non-objectif §6 : pas d'accès public, il faudrait se connecter). *Coût :* identifiants tapés à la main.
- **Relecture finale** — Refusé : comptes PlayStation et Nintendo (non-objectif §6). *Coût :* ces comptes ne peuvent pas être notés.

Mineurs reportés : voir PASSATION §7 et `docs/qa/2026-12-06-campagne-de-tests.md`.
