---
projet: ArcadeX
statut: en cours
avancement: 99
derniere_etape: Version 0.3.78 le 2026-12-20 (comparateur de prix limité aux boutiques des lanceurs, sans revendeurs de clés ; avant : 0.3.77, Boutique testée en réel puis 11 correctifs : fausses soldes Steam retirées, vrais prix CAD Steam et GOG, éditions regroupées, recherche plus juste, lien Epic mystère, gratuits GamerPower)
prochaine_etape: Essayer la 0.3.78 (aucun revendeur dans les fiches de la Boutique) et la 0.3.77 sur Windows et Mac (cliquer « Acheter chez… » sur 3-4 jeux et comparer le prix ; ouvrir Boutique › Soldes, Gratuits, Bundles, fiche jeu et Réglages › « Actif sans clé », vérifier les prix ~ estimés vs Steam exact, rappels de jeux gratuits et la fenêtre « Nouvelle version » illustrée) ; essayer GOG (jeu acheté pas installé), Epic (nouveau lanceur), Xbox, et les scénarios Steam S2/S5/S3–S9
mis_a_jour: 2026-12-20
par: Claude Code (test réel + correctifs Boutique 0.3.76, 2026-12-20)
liens:
  - https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.73
  - https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.74
  - https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.75
  - https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.76
  - https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.77
---

## En cours
**`0.3.78`** (2026-12-20) : **boutiques des lanceurs seulement** (choix du propriétaire « Lanceurs seulement ») : `isOfficialShop` (`src/shared/store.ts`) garde Steam, GOG, Epic (« Epic Game Store » chez ITAD), Ubisoft/Uplay, EA/Origin (« EA Store »), Blizzard/Battle.net, Microsoft/Xbox ; filtre dans `parseDeal` (ITAD), `shops()`, `priceDetailsForIds`, la liste de souhaits (`sanitizeOfferSet`, offres déjà enregistrées comprises) et les données démo ; CheapShark limité aux ID 1, 7, 8, 13, 25, 31 et soldes demandées avec `storeID=` (sinon 6 soldes par page au lieu de ~52). Bundles et gratuits GamerPower inchangés. Limite connue : le « plus bas historique » peut encore venir d'un revendeur. Tests **1 549 / 1 549** (194 fichiers), QA 0 erreur, relecture 2e IA appliquée (noms ITAD d'Epic et d'EA).

**`0.3.77`** (2026-12-20) : **Boutique testée en réel** (interface branchée sur le vrai `StoreService` et les vrais services ; 180 soldes Steam et 25 soldes GOG comparées aux prix canadiens officiels ; rapport dans les fichiers du projet `boutique-tests/`) puis **11 correctifs** : (1) offres Steam des listes vérifiées auprès de Steam Canada (`deps.steamPrices`, un appel groupé, cache 3 h) : fausses soldes (packs confondus avec le jeu, ~7 %) retirées ; (2) vrais prix CAD de GOG via le catalogue public `catalog.gog.com` (titre identique, 6 en parallèle, max 40, cache 3 h) dans soldes, recherche, fiches et liste de souhaits ; (3) jeu mystère Epic → page `free-games` ; (4) fin GamerPower « approximative » (`endsApprox`) ; (5) gratuits GamerPower sans fin publiés il y a > 30 j cachés ; (6) prix normal aberrant ramené à la médiane (`normalizeOutlierRegulars`) ; (7) une carte par jeu (`editionKey`, `dedupeEditions`) ; (8) tri par page, cartes stables ; (9) fiche plus propre en fenêtre étroite ; (10) titres sr-only du tableau ; (11) recherche `titleMatchesQuery`. Bonus : Steam −100 % → prix 0 (`toPrice`) ; `normalizeStoreTitle` ignore les apostrophes. Tests **1 543 / 1 543** (193 fichiers), typecheck, build, QA Playwright 0 erreur, relecture 2e IA appliquée (panne GOG plafonnée à 4 s + pause 10 min, rabais minimum refiltré, « Collector’s Edition », offre Steam retirée de la fiche si non vendue au Canada).

**Amis Xbox** (version 0.3.76, 2026-12-20) : carte d'un ami Xbox avec « Fiche : {nom} » ou « Créer sa fiche », amis Xbox comptés dans les classements « Heures au total » et « Jeux possédés » (réunis par fiche avec l'ami Steam) et dans « Tes amis par plateforme ». Tests **1 528 / 1 528** (191 fichiers). Détails : `docs/JOURNAL.md`.

**`0.3.75`** (2026-12-20) : **Boutique 100 % sans clé par défaut** (option A + choix 1 du propriétaire, car IsThereAnyDeal a mis en pause la création de nouvelles clés jusqu’au T1 2027) : soldes multi-boutiques officielles, recherche, fiches, rabais amis, liste de souhaits et badge « Plus bas historique » via **CheapShark API v1** (tri Deal Rating, `lowerPrice=0.01`, lookup Steam `storeID=1`) ; conversion USD → CAD estimée (`~12,50 $`) au taux quotidien de la **Banque du Canada** (`FXUSDCAD`, cache 24 h) avec prix Steam CAD exact conservé sur les fiches, les rabais amis et la liste de souhaits ; jeux gratuits PC complétés par **GamerPower** (avec lien d’attribution) ; bundles actifs via le fil RSS public CA/CAD d’IsThereAnyDeal (mention « Prix au choix » si pas de prix fixe). Clé IsThereAnyDeal gardée comme bonus facultatif dans Réglages (`#itad`, badge « Actif sans clé »). Correctif bonus : `UpdateDialog` ne vole plus le focus si `Ctrl+K` s’ouvre pendant son animation de fermeture. Détails : `docs/PASSATION.md` §4. Vérifié en direct sur les vrais services publics, relecture sécurité/code par 2e IA appliquée, tests **1 513 / 1 513** (189 fichiers) au vert deux fois de suite, QA Playwright 0 erreur (clair/sombre, 1440×900, 1100×700, 880×560).

**`0.3.74`** (2026-12-20) : **Fenêtre « Nouvelle version » plus vivante** (direction A « Cartes illustrées » choisie par le propriétaire, maquettes `docs/design/mise-a-jour/maquettes-v2.html`) : mini-scènes illustrées automatiques par sujet (`src/renderer/components/UpdateFeatureVisuals.tsx`, `detectReleaseTopic` dans `src/shared/release-notes.ts`), pastilles de résumé en haut (`N nouveautés · N améliorations · N corrections`), grille de cartes avec icône colorée en bas, 100 % sur les jetons de thème (Néon, Nuit, Clair…). Tests **1 498 / 1 498** (188 fichiers) au vert deux fois de suite, QA Playwright 0 erreur (Nuit, Néon, Clair, `1100 × 700` et `880 × 560`).

**`0.3.73`** (2026-12-20) : **Boutique comparateur de prix** (option A, mise en page « Vitrine ») : soldes multi-boutiques officielles sans les jeux déjà possédés, bande « En solde, et tes amis l’ont », jeux gratuits de la semaine (Epic, GOG, Steam) avec temps restant, rappels système et « Déjà dans ta bibliothèque », bundles Humble et Fanatical avec alertes liste de souhaits, fiche complète par jeu, prix dans la recherche rapide (`Ctrl+K`) avant de cliquer, liste de souhaits multi-boutiques et clé gratuite IsThereAnyDeal dans les Réglages (corrige aussi le badge « Plus bas historique » dans l’appli installée). Rien ne se charge avant d’ouvrir la Boutique. Détails : `docs/PASSATION.md` §2. Tests **1 481 / 1 481** (188 fichiers) au vert deux fois de suite, QA Playwright 0 erreur (clair/sombre, 1440×900, 1100×700, 880×560), relecture par 2e IA appliquée. **À tester en vrai avec une clé ITAD sur Windows et Mac.**

**`0.3.72`** (2026-12-20) : la pastille « Nouvelle version » ouvre une grande fenêtre au centre (maquette A choisie par le propriétaire) : 3 nouveautés en tuiles, le reste en une phrase, étiquettes Nouveau / Amélioré / Corrigé. Notes lues en sections par `src/shared/release-notes.ts`. Détails et suite : `docs/PASSATION.md` §1. Tests 1 437 au vert.

**`0.3.71`** (2026-12-20) : « On joue à quoi ce soir ? » affiche « Voir les N autres » / « Voir moins » (le propriétaire voyait « 8 » mais seulement 5 jeux).

**`0.3.70`** (2026-12-20) : page Amis en mise en page « Vitrine » (maquette 1 choisie par le propriétaire) : En ce moment, On joue à quoi ce soir ?, Titres du moment, À ne pas manquer (anniversaires d'amitié, courses serrées), fil en images par jour, Tous tes amis repliable. Logique dans `src/shared/friends-fun.ts`, écran dans `src/renderer/components/FriendsShowcase.tsx`. Tests 1 415 au vert. Images Steam simulées dans le cloud : à voir sur le PC.

Publication de **`0.3.68`** le 2026-12-18 (PR nº 57) : la barre du haut se resserre selon sa largeur (`@container`) au lieu de passer sous les boutons de fenêtre de Windows, la bannière grandit avec son contenu (logo plus coupé), le mode salon se resserre sous 820 px de haut (variante `short:`). Signalé par un ami de l'utilisateur qui garde l'appli en fenêtre moyenne. À vérifier sur un PC Windows en fenêtre réduite.

**`0.3.67`** (2026-12-18) : GOG montre les jeux achetés mais pas installés (base locale de GOG Galaxy `galaxy-2.0.db`, lue sur une copie avec `node:sqlite`) ; Epic lit le **nouveau lanceur** de 2026 (`%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl`) en plus des anciennes fiches `.item`, et confie les mises à jour de ses jeux au lanceur Epic ; connexion Xbox activée avec l'identifiant de Playnite (choix du propriétaire). Tests 1 378 / 1 378. **Rien de tout ça n'a pu être essayé en vrai dans le cloud** (Microsoft et Epic bloqués par le réseau, pas de Windows) : à essayer sur le PC.

Publication de **`0.3.66`** sur `mizou5532/ArcadeX` le 2026-12-16 : les 37 correctifs de la boucle de correction de l'audit complet du même jour (11 Majeurs, 26 Mineurs), fusionnés dans `main` (PR nº 55, commit `60cd5d7f`). La version précédente, **`0.3.65`** (2026-12-11), avait mis fin à la fenêtre Steam qui flashe, rendu la synchro et les sauvegardes plus sûres et renommé l'installeur Windows **ArcadeX-Setup**.

## Où en est le projet
- Version : **`0.3.77`** (notes bilingues EN/FR, `engines.node >=22`).
- Correctif Steam (Partie 1) : **S1 réussi en réel** sur CS2 (730) et REMATCH (2138720) un par un (`content_log.txt` a confirmé RC-2 : planification Valve `Update delayed`). **Non roulés en réel** faute de jeux encore planifiés : S2 groupé (« Tout mettre à jour (2) »), S5 (mode standard), S3, S4, S6, S7, S8, S9.
- Audit complet (Partie 2) : 4 Majeurs et 10 Mineurs corrigés (`de17b58`).
- Audit complet du 2026-12-16 : 39 problèmes confirmés (11 Majeurs, 28 Mineurs) ; **37 corrigés** et prouvés par les tests, ré-audit à zéro problème confirmé ; 2 laissés au propriétaire (m22 réglage Vercel, m25 Legendary sur Mac).
- Tests : **1 513 / 1 513 au vert** (189 fichiers, double passage complet du 20 déc. 2026), `npm run typecheck` 0 erreur, builds Electron et web réussis, QA Playwright 0 erreur.
- Feuilles de route : n° 1 à 70 faites ; 3ᵉ feuille (n° 71 à 91) presque finie : reste n° 73. N° 91 (succès Epic) arrêté : non faisable.

## À vérifier sur le PC Windows et sur Vercel
- **Transition 0.3.63 → 0.3.64 (P-2)** : ouvrir l'appli installée en `0.3.63` et vérifier qu'elle détecte, télécharge et installe `0.3.64` via la redirection GitHub `steammm` → `ArcadeX`.
- **CSP dans l'Electron packagé (P-3)** : ouvrir la `0.3.64` installée et vérifier qu'aucune image, police ou action ne bloque (0 violation CSP).
- **Vercel (P-1)** : dans le tableau de bord Vercel (`<compte Vercel>/steammm`), retirer `exit 0` dans *Settings › Git › Ignored Build Step* puis relancer un déploiement pour confirmer `dist-web` en ligne.
- **Scénarios Steam restants** : à la prochaine vague de mises à jour planifiées, valider S2 groupé (« Tout mettre à jour (N) »), S5 (mode standard) et S3, S4, S6, S7, S8, S9.

## Historique
L'historique complet est dans `PASSATION.md` (archive gelée) et la suite dans `docs/JOURNAL.md`.
