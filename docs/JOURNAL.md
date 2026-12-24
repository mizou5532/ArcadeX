# Journal : ArcadeX

On ajoute en bas. On ne relit jamais ce fichier en entier : on cherche un mot précis ou on lit la fin.
Une entrée : `## AAAA-MM-JJ HH:MM — titre`, puis 2 à 5 lignes.

## 2026-12-08 05:15 — Publication 0.3.64 (correctif Steam validé S1 + audit complet + migration ArcadeX)
- Validation terrain sur PC Windows (Steam réel) : RC-2 confirmée dans `content_log.txt`, S1 réussi sur CS2 (730) et REMATCH (2138720) lancés unitairement. Restent non vérifiés en réel : S2 groupé, S5 (mode standard) et S3–S4 / S6–S9.
- Release `v0.3.64` préparée avec notes bilingues EN/FR (`build/release-notes.md`), `engines.node` assoupli à `>=22`, première release publiée directement sous `mizou5532/ArcadeX`.
- Vercel (`<compte Vercel>/steammm`) annule toujours les builds via *Ignored Build Step* (`exit 0` posé le 2026-12-01) : à réactiver dans le tableau de bord Vercel pour valider P-1 en production.

## 2026-12-11 10:37 — Publication 0.3.65 (fini la fenêtre Steam qui flashe, synchro et sauvegardes plus sûres)
- Release `v0.3.65` publiée sous `mizou5532/ArcadeX` (commit `1513b14`) avec notes bilingues EN/FR : ArcadeX n'envoie plus rien à Steam sans un clic (fini la fenêtre qui flashe), surnoms Steam relus aux 60 min, boutons Reprendre/Commencer par jeu, synchro PC ↔ Mac et sauvegardes restaurées plus sûres, installeur Windows renommé **ArcadeX-Setup**, Xbox présent mais inactif en attendant l'enregistrement Microsoft.
- Artefacts vérifiés dans la release : `ArcadeX-Setup-0.3.65.exe`, `.exe.blockmap`, `latest.yml`, zips et dmg Mac (arm64 et x64) avec empreintes SHA-256.
- Entrée ajoutée le 2026-12-16 (audit complet) : ETAT.md et ce journal étaient restés à la 0.3.64.

## 2026-12-16 15:49 — Publication 0.3.66 (boucle de correction de l'audit complet : 37 correctifs)
- Release `v0.3.66` préparée avec notes bilingues EN/FR (`build/release-notes.md`) : les 37 correctifs de l'audit complet du 2026-12-16 (11 Majeurs + 26 Mineurs), fusionnés dans `main` par la PR nº 55 (commit `60cd5d7f`). Ré-audit du code corrigé : aucun problème confirmé restant ; 2 points laissés au propriétaire (m22 réglage Vercel « Ignored Build Step », m25 Legendary sur Mac).
- Faits saillants : le script de mise à jour Mac ne peut plus supprimer l'appli si le déplacement initial échoue ; un historique Xbox devenu privé garde la dernière bibliothèque connue ; une pause Epic manuelle reste en pause après une partie ; coûts par heure justes sous 60 minutes.
- Tests : 1 356 / 1 356 au vert (179 fichiers), `npm run typecheck` 0 erreur, revérifiés sur la branche de la release.

## 2026-12-18 — Connecteurs GOG, Epic, Xbox (0.3.67)
- GOG : `readGalaxyOwned` (src/main/stores/gog.ts) lit `ProductPurchaseDates`/`LibraryReleases` + `GamePieces` (title, originalTitle, originalImages, dlcs) de `galaxy-2.0.db` ; DLC et autres plateformes écartés. `StoreEnv.sqlite` lit une copie (fichiers -wal/-shm compris) via `process.getBuiltinModule('node:sqlite')` (vérifié dans Electron 45 / Node 24.22). Images `gog-statics.com` ajoutées au cache.
- Epic : nouveau lanceur (BoilR n° 641, DLSS Swapper n° 978) ; `readAllEpicInstalled` fusionne ancien et nouveau ; `EpicIds.newLauncher` → mise à jour par le lanceur (ipc.ts). Taille inconnue → « — ». `STEAMMM_EPIC_V2_DIR` pour les tests (fixé dans test/setup.ts).
- Xbox : `XBOX_CLIENT_ID` = identifiant Playnite, retour `oauth20_desktop.srf` ; seule la réponse finale (code/erreur) est interceptée.
- Non essayé en vrai : login.live.com et les serveurs Epic sont bloqués par le réseau du cloud.

## 2026-12-18 — 0.3.68 : affichage en fenêtre réduite (PR nº 57)
- Signalé : un ami de l'utilisateur garde l'appli en fenêtre moyenne ; captures : icônes de la barre du haut sous les boutons natifs de Windows, loupe décentrée.
- Cause : la barre du haut demandait ~1 000 px ; sous cette largeur (fenêtre 1 100 + zoom 110-125 %), elle débordait de ~120 px. Corrigé par `@container` sur `<header>` (`@max-[75rem]` : profil avatar seul, pastille « en jeu » réduite ; `@max-[68rem]` : « 2 en jeu » → « 2 », espacements réduits ; recherche : « Rechercher » puis loupe centrée).
- Bannière (`Hero.tsx`) : `min-h` + contenu `mt-auto` au lieu d'une hauteur fixe et d'un contenu `absolute bottom-*` qui débordait par le haut (logo coupé, surtout Brume).
- Mode salon : variante `short:` (`@custom-variant`, hauteur ≤ 820 px) dans `styles.css`.
- Preuve : `test/renderer/hero-small-window.test.tsx`, 1 384 tests, mesures Playwright sans débordement de 880 à 1 280 px. À vérifier sur Windows en vrai.

## 2026-12-19 — GOG sur Mac (0.3.69)
- Bogue : `detectGog` s'arrêtait hors Windows → « Introuvable sur ce Mac » malgré Galaxy installé (capture du propriétaire, Circle Empires). Correctif : `detectGogMac` (gog.ts) lit `/Users/Shared/GOG.com/Galaxy/Storage/galaxy-2.0.db` (possédés + `InstalledBaseProducts`), `.app` ouvert directement, `goggame-<id>.info` dans `Contents/Resources`. Tests dans gog-galaxy.test.ts.

## 2026-12-20 — Page Amis « Vitrine » (0.3.70)
- Le propriétaire trouvait la page Amis « triste » ; 9 idées proposées, il a pris A à E, puis la maquette 1 « Vitrine » sur 4 (maquettes : `/mnt/project-files/maquettes-amis/`), plus la liste de tous les amis en bas dans une carte repliable.
- `src/shared/friends-fun.ts` (pur, testé) : `liveFriends`, `groupPicks`/`defaultPicks`, `funTitles` (nolife, découvreur, fidèle, collectionneur, vétéran, un titre par ami), `anniversaries` (7 jours, 29 févr. → 1er mars), `rivalries` (écart ≤ 5 h, 10 h chacun), `eventsByDay`. Aperçu : `friendSince` et `topGameName` ajoutés.
- Corrigé au passage : `timeAgo` affichait « Seen 3 h ago » en anglais ; « surtout … » non traduit sur la carte d'un ami. Relecture par une 2e IA : titre dans un bouton (accessibilité) et amis cochés par défaut figés si les données arrivent en retard, corrigés.

## 2026-12-20 — Voir tous les jeux en commun (0.3.71)
- Signalé par le propriétaire (capture) : « Vous l'avez tous (8) » n'affichait que 5 jeux. Ajout de « Voir les N autres » / « Voir moins » sur les deux listes du planificateur, replié quand le groupe change. Test ajouté.

## 2026-12-20 — Fenêtre « Nouvelle version » agrandie (0.3.72)
- Maquette A « Grande carte » implémentée (`AppUpdatePill.tsx`, `release-notes.ts`, `updater.ts`) et publiée sur GitHub Releases (8 fichiers Windows et Mac vérifiés).

## 2026-12-20 04:48 — Boutique comparateur de prix et correctif clé IsThereAnyDeal (0.3.73)
- Option A + mise en page Vitrine : `StoreService` (requêtes à la demande ITAD v2 par en-tête `ITAD-API-Key`, cache disque 12 h prix / 7 j fiches, repli Steam/Epic sans clé, liens filtrés aux boutiques officielles), `StoreRemindersStore` (rappels de jeux gratuits avec notification système + suivi des jeux récupérés), `WishlistService` multi-boutiques + détection de bundles actifs (déclenché seulement à l'ouverture, jamais au démarrage).
- Écrans paresseux : `Store.tsx` (Soldes + bande « En solde, et tes amis l'ont », Gratuits, Bundles, Liste de souhaits), `StoreGame.tsx` (fiche complète, prix partout, plus bas historique, amis + heures, suivi prix), prix dans `SearchPalette.tsx` (debounce 300 ms), carte IsThereAnyDeal + guide en 4 étapes + option « Afficher la Boutique » dans `Settings.tsx`.
- Correctif du badge « Plus bas historique » : `ItadLowService` lit désormais la clé ITAD des secrets chiffrés (en-tête `ITAD-API-Key`). Relecture sécurité/code par une 2e IA appliquée.
- Preuve : 1 481 tests (188 fichiers) au vert deux fois de suite, typecheck 0 erreur, builds Electron + web, QA Playwright 0 erreur (clair/sombre, 1440×900, 1100×700, 880×560). Reste à essayer avec une vraie clé ITAD sur Windows et Mac.

## 2026-12-20 05:27 — Fenêtre « Nouvelle version » illustrée et colorée par sujet (0.3.74)
- Retour du propriétaire sur la capture réelle 0.3.72 → 0.3.73 : les 3 cartes avaient toutes la même étoile et l’ensemble manquait de vie. 4 maquettes proposées (`docs/design/mise-a-jour/maquettes-v2.html`), direction A « Cartes illustrées » choisie.
- `src/shared/release-notes.ts` (`detectReleaseTopic`, `countReleaseKinds`), `src/renderer/components/UpdateFeatureVisuals.tsx` (mini-scènes illustrées + icônes par sujet 100 % via les jetons CSS de thème, zéro couleur en dur), `src/renderer/components/AppUpdatePill.tsx` (pastilles de résumé en haut, cartes illustrées, grille 2 colonnes avec icône colorée en bas).
- Preuve : 1 498 tests (188 fichiers) au vert deux fois de suite, typecheck 0 erreur, builds Electron + web, QA Playwright 0 erreur avec captures inspectées en Nuit, Néon, Clair, `1100 × 700` et `880 × 560`.



## 2026-12-20 — Amis Xbox : fiches et classements par personne (tâche 11 du plan Xbox)
- Une séance précédente s'était arrêtée sur la limite d'usage sans rien enregistrer : `PlatformFriendCard.tsx` et ses tests n'existaient dans aucune branche. Refait à partir de `docs/superpowers/plans/2026-12-07-connexion-xbox-riot.md` (tâche 11, partie Xbox seulement : Riot écarté le 2026-12-11).
- `src/renderer/components/PlatformFriendCard.tsx` : carte d'un ami Xbox avec la puce « Fiche : {nom} » vers sa fiche, sinon « Créer sa fiche » (fiche au nom du gamertag avec son compte Xbox, message « Fiche de {nom} créée », 300 fiches au plus, rien de créé en double si la fiche arrive entre-temps par la synchro). `XboxFriends.tsx` l'utilise.
- `buildLeaderboards` (`src/shared/friends-hub.ts`) : dans « Heures au total » et « Jeux possédés », les heures et jeux Xbox connus d'un ami s'ajoutent à son ami Steam de la même fiche, sinon une ligne `xbox:<xuid>` (lien vers sa fiche s'il en a une) ; « Toi » compte tes jeux du compte Xbox. Jeux privés ignorés. Sans amis Steam, ces deux classements s'affichent dès qu'un ami Xbox a des heures connues.
- `platformCounts` compte aussi les amis Xbox sans fiche. Réglages › Compte Xbox : gamertag inconnu affiché « — ».
- Preuve : 1 528 tests (191 fichiers) au vert, typecheck 0 erreur, build web, captures de la page Amis en Nuit et Clair (320, 375, 390, 1280 px), « Créer sa fiche » cliqué dans un vrai navigateur (aperçu web, données démo). À essayer avec un vrai compte Xbox sur le PC.

## 2026-12-20 — Test réel de la Boutique et 11 correctifs (0.3.77)
- Demande du propriétaire : tester la Boutique comme un humain (navigation, recherche, cohérence) et vérifier que les soldes sont exactes et actives. Méthode : serveur Vite qui remplace les méthodes `store*` du bridge démo par le vrai `StoreService` (rien à changer dans le dépôt), parcours Playwright, comparaison avec l'API Steam (`cc=ca`) et le catalogue GOG (`countryCode=CA&currencyCode=CAD`).
- Constats : rabais en % justes (GOG 25/25, Steam 163/176) et soldes actives ; mais ~7 % de fausses soldes Steam (packs Steam vus comme le jeu, en tête de liste), prix « ~ » trop hauts de 5 à 37 % (USD × taux au lieu du prix canadien), lien cassé du jeu mystère Epic, éditions en double, cartes qui bougent après « Afficher plus », tableau coupé en fenêtre étroite.
- Correctifs 1 à 11 + bonus Steam −100 % ; propriétaire : « Tout (1 à 11) ». Détails dans `ETAT.md`. Nouveaux tests : `test/main/store-exact-prices.test.ts`, `test/shared/store-editions.test.ts`, cas −100 % dans `test/main/steam/api.test.ts`. Test modifié volontairement : `normalizeStoreTitle('Baldur’s Gate 3…')` donne maintenant `baldurs gate 3…` (apostrophe ignorée, pour faire correspondre « Baldur's » et « Baldurs »).
- Reste à essayer sur Windows : cliquer « Acheter chez… » sur 3-4 jeux et comparer le prix ; notification d'un rappel de jeu gratuit.

## 2026-12-20 — Boutiques des lanceurs seulement (0.3.78)
- Demande du propriétaire : « je veux des sources officielles, pas des sites de revente de clés » ; carte : « Lanceurs seulement ».
- `isOfficialShop` + filtres côté CheapShark (ID), ITAD (`parseDeal`, `shops()`), fiches, liste de souhaits et démo ; soldes CheapShark demandées avec `storeID=` des boutiques officielles (vérifié en vrai : 52 et 57 soldes par page, Steam 30/30 identiques à Steam Canada).
- Tests modifiés exprès (revendeurs remplacés par Epic dans les données de test, « Prix dans 3 boutiques » au lieu de 4). Nouveau : `test/shared/store-official.test.ts`.
- Limite : Epic, Ubisoft et EA restent des prix « ~ » estimés (pas de source CAD publique) ; le plus bas historique peut venir d'un revendeur.

## 2026-12-20 — Vrais prix Ubisoft, toutes les boutiques sur la fiche (0.3.79)
- Retour du propriétaire (captures) : prix « ~ » faux (Ubisoft CA$13.00 affiché ~14,43 $), une seule boutique par fiche, revendeurs encore dans le filtre, images manquantes.
- Causes : USD × taux pour Epic/Ubisoft ; la fiche ne lisait que l'édition CheapShark exacte ; liste de boutiques gardée 7 jours dans le cache disque ; vignettes Ubisoft refusées (`&amp;`, hôte non autorisé).
- Mode auto : clé Algolia d'Ubisoft refusée → page de recherche HTML publique ; recherche Epic essayée une fois avec accord → 403 Cloudflare.
- Essai réel : 52 soldes (Steam 31, Ubisoft 6, GOG 3 exacts ; Epic 12 « Voir le prix »), 0 sans image ; fiches 0,4 à 3,2 s.

## 2026-12-20 23:55 — Version 0.3.80 (tri des Soldes choisi au questionnaire)
- Questionnaire rempli : tri « connus et bien notés d'abord », cacher < 500 avis / extensions / jeux pour adultes, 4 rangées du haut, « Ne plus me montrer », serveur maison toutes les 3 h vers Cloudflare.
- Avis Steam via `IStoreBrowseService/GetItems` (public, lots de 50) ; The Serena Villa Files (exemple du propriétaire) caché comme jeu pour adultes (contenu sexuel en 1re étiquette).
- Test réel : 143 soldes sur 180 gardées, en tête Left 4 Dead 2, Portal 2, The Witcher 3 ; 1re ouverture à froid ~14 s, ensuite ~10 ms (cache « périmé mais tout de suite » + préparation au démarrage).

## 2026-12-21 00:15 — Version 0.3.81 (serveur maison de la Boutique)
- Relais Cloudflare Pages + KV en ligne (`arcadex-boutique.pages.dev`), testé : lecture publique, dépôt refusé sans le bon jeton (403), JSON invalide refusé (400).
- `workers.dev` abandonné (adresse avec le nom du compte) ; variable GitHub Actions impossible à créer d'ici (403 du proxy).
- Lecture des prix Epic écrite d'après la forme publique des réponses `searchStore`, mais jamais essayée : le mode auto bloque Epic depuis le cloud. À vérifier sur le MacBook.

## 2026-12-21 — PR 74 fusionnée + Vitrine Boutique « Nuit bleue » (prête pour 0.3.86)
- PR 74 (« fiche express », `claude/project-thread-2fg3s1`) vérifiée (1 633 tests, builds Windows/Mac verts) puis fusionnée dans `main` (`783ee83`).
- Patch `docs/wip/vitrine-nuit-bleue.patch` appliqué, relu, corrigé et supprimé : vitrine H « Nuit bleue » sur la mise en page B (grandes jaquettes 2:3 avec fin d'offre, « Plus bas » et prix givré), titre « Boutique », offre vedette, 5 palettes de Boutique au choix dans Réglages › Apparence.
- Relecture indépendante par une 2e IA appliquée : contraste des 5 palettes >= 4,5:1 sur les 9 thèmes (y compris la carte translucide et le mode sans flou), dates de fin conservées en démo, focus clavier/manette lisible sur les zones sombres, offre vedette sans rognage à 768 px, empilement propre à 320 px, démo Epic alignée sur « Voir le prix », `server/linux/` intact.

## 2026-12-23 — Fuite de handles sous Windows (prête pour 0.3.87)
- Signalé par le propriétaire : 85 000 handles après 53 h (+52 en 2 min), presque tous sur la clé `HKCU\…\Explorer\StartupApproved\Run` (outil `handle64` de Sysinternals).
- Cause : `systemPrefs.get()` appelait `app.getLoginItemSettings()` à chaque lecture d'un réglage (toutes les 3 s avec Sunshine). Dans `shell/browser/browser_win.cc`, Electron fait `RegOpenKeyEx` sans `RegCloseKey` quand l'appli est inscrite au démarrage de Windows.
- Correctif : `get()` lit la mémoire, `fresh()` redemande à Windows. Pistes écartées par la mesure sur de vrais Windows (serveur et Windows 11) : `tasklist`, `reg`, PowerShell, sondes Sunshine, pont CEF, tube Discord.

## 2026-12-23 — 0.3.87 non publiée, remplacée par 0.3.88
- La publication 0.3.87 a échoué aux tests, rien n'est sorti : le 24 décembre (UTC), deux amis de la démo (Sarah et Lucas) fêtent leur amitié le même jour, et `friends-hub.test.tsx` n'attendait qu'un seul « Aujourd’hui ». Test réécrit avec des dates fixées (jour ordinaire et 24 décembre).
- Étiquette `v0.3.87` et brouillon vide impossibles à supprimer depuis une séance dans le nuage : numéro sauté, même contenu en 0.3.88. À supprimer à la main sur GitHub (Releases et Tags).
