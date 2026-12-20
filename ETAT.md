---
projet: ArcadeX
statut: en cours
avancement: 98
derniere_etape: Version 0.3.72 le 2026-12-20 (grande fenêtre « Nouvelle version », maquette A)
prochaine_etape: Lire docs/PASSATION.md (passation entre IA) ; vérifier que la release 0.3.72 contient .exe, .exe.blockmap et latest.yml ; Essayer la nouvelle page Amis sur le PC (vraies images Steam, bouton Lancer) ; essayer sur le PC Windows GOG (jeu acheté pas installé), Epic (nouveau lanceur) et la connexion Xbox ; puis vérifier sur PC Windows la mise à jour auto 0.3.63 → 0.3.64, la CSP dans l'Electron installé, réactiver Vercel (Ignored Build Step), puis tester S2 groupé / S5 / S3–S4 / S6–S9 dès qu'une mise à jour Steam planifiée réapparaît
mis_a_jour: 2026-12-20
par: Claude (fenêtre Nouvelle version, 2026-12-20)
liens:
  - https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.66
---

## En cours
**`0.3.72`** (2026-12-20) : la pastille « Nouvelle version » ouvre une grande fenêtre au centre (maquette A choisie par le propriétaire) : 3 nouveautés en tuiles, le reste en une phrase, étiquettes Nouveau / Amélioré / Corrigé. Notes lues en sections par `src/shared/release-notes.ts`. Détails et suite : `docs/PASSATION.md` §1. Tests 1 437 au vert.

**`0.3.71`** (2026-12-20) : « On joue à quoi ce soir ? » affiche « Voir les N autres » / « Voir moins » (le propriétaire voyait « 8 » mais seulement 5 jeux).

**`0.3.70`** (2026-12-20) : page Amis en mise en page « Vitrine » (maquette 1 choisie par le propriétaire) : En ce moment, On joue à quoi ce soir ?, Titres du moment, À ne pas manquer (anniversaires d'amitié, courses serrées), fil en images par jour, Tous tes amis repliable. Logique dans `src/shared/friends-fun.ts`, écran dans `src/renderer/components/FriendsShowcase.tsx`. Tests 1 415 au vert. Images Steam simulées dans le cloud : à voir sur le PC.

Publication de **`0.3.68`** le 2026-12-18 (PR nº 57) : la barre du haut se resserre selon sa largeur (`@container`) au lieu de passer sous les boutons de fenêtre de Windows, la bannière grandit avec son contenu (logo plus coupé), le mode salon se resserre sous 820 px de haut (variante `short:`). Signalé par un ami de l'utilisateur qui garde l'appli en fenêtre moyenne. À vérifier sur un PC Windows en fenêtre réduite.

**`0.3.67`** (2026-12-18) : GOG montre les jeux achetés mais pas installés (base locale de GOG Galaxy `galaxy-2.0.db`, lue sur une copie avec `node:sqlite`) ; Epic lit le **nouveau lanceur** de 2026 (`%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl`) en plus des anciennes fiches `.item`, et confie les mises à jour de ses jeux au lanceur Epic ; connexion Xbox activée avec l'identifiant de Playnite (choix du propriétaire). Tests 1 378 / 1 378. **Rien de tout ça n'a pu être essayé en vrai dans le cloud** (Microsoft et Epic bloqués par le réseau, pas de Windows) : à essayer sur le PC.

Publication de **`0.3.66`** sur `mizou5532/ArcadeX` le 2026-12-16 : les 37 correctifs de la boucle de correction de l'audit complet du même jour (11 Majeurs, 26 Mineurs), fusionnés dans `main` (PR nº 55, commit `60cd5d7f`). La version précédente, **`0.3.65`** (2026-12-11), avait mis fin à la fenêtre Steam qui flashe, rendu la synchro et les sauvegardes plus sûres et renommé l'installeur Windows **ArcadeX-Setup**.

## Où en est le projet
- Version : **`0.3.66`** (notes bilingues EN/FR, `engines.node >=22`).
- Correctif Steam (Partie 1) : **S1 réussi en réel** sur CS2 (730) et REMATCH (2138720) un par un (`content_log.txt` a confirmé RC-2 : planification Valve `Update delayed`). **Non roulés en réel** faute de jeux encore planifiés : S2 groupé (« Tout mettre à jour (2) »), S5 (mode standard), S3, S4, S6, S7, S8, S9.
- Audit complet (Partie 2) : 4 Majeurs et 10 Mineurs corrigés (`de17b58`).
- Audit complet du 2026-12-16 : 39 problèmes confirmés (11 Majeurs, 28 Mineurs) ; **37 corrigés** et prouvés par les tests, ré-audit à zéro problème confirmé ; 2 laissés au propriétaire (m22 réglage Vercel, m25 Legendary sur Mac).
- Tests : **1 356 / 1 356 au vert** (179 fichiers, passage complet du 16 déc. 2026 après la boucle de correction de l'audit), `npm run typecheck` 0 erreur, builds Electron et web réussis.
- Feuilles de route : n° 1 à 70 faites ; 3ᵉ feuille (n° 71 à 91) presque finie : reste n° 73. N° 91 (succès Epic) arrêté : non faisable.

## À vérifier sur le PC Windows et sur Vercel
- **Transition 0.3.63 → 0.3.64 (P-2)** : ouvrir l'appli installée en `0.3.63` et vérifier qu'elle détecte, télécharge et installe `0.3.64` via la redirection GitHub `steammm` → `ArcadeX`.
- **CSP dans l'Electron packagé (P-3)** : ouvrir la `0.3.64` installée et vérifier qu'aucune image, police ou action ne bloque (0 violation CSP).
- **Vercel (P-1)** : dans le tableau de bord Vercel (`<compte Vercel>/steammm`), retirer `exit 0` dans *Settings › Git › Ignored Build Step* puis relancer un déploiement pour confirmer `dist-web` en ligne.
- **Scénarios Steam restants** : à la prochaine vague de mises à jour planifiées, valider S2 groupé (« Tout mettre à jour (N) »), S5 (mode standard) et S3, S4, S6, S7, S8, S9.

## Historique
L'historique complet est dans `PASSATION.md` (archive gelée) et la suite dans `docs/JOURNAL.md`.
