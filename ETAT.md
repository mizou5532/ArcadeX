---
projet: ArcadeX
statut: en cours
avancement: 98
derniere_etape: Publication de la version 0.3.64 (correctif Steam validé en S1 sur PC réel + audit complet + migration mizou5532/ArcadeX)
prochaine_etape: Vérifier sur PC Windows la mise à jour auto 0.3.63 → 0.3.64, la CSP dans l'Electron installé, réactiver Vercel (Ignored Build Step), puis tester S2 groupé / S5 / S3–S4 / S6–S9 dès qu'une mise à jour Steam planifiée réapparaît
mis_a_jour: 2026-12-08 05:15
par: Antigravity
liens:
  - https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.64
---

## En cours
Publication de **`0.3.64`** sur `mizou5532/ArcadeX` (première version officielle sous le nouveau dépôt) après validation terrain du scénario décisif **S1** (CS2 + REMATCH unitairement) sur le PC Windows d'Hamza.

## Où en est le projet
- Version : **`0.3.64`** (notes bilingues EN/FR, `engines.node >=22`).
- Correctif Steam (Partie 1) : **S1 réussi en réel** sur CS2 (730) et REMATCH (2138720) un par un (`content_log.txt` a confirmé RC-2 : planification Valve `Update delayed`). **Non roulés en réel** faute de jeux encore planifiés : S2 groupé (« Tout mettre à jour (2) »), S5 (mode standard), S3, S4, S6, S7, S8, S9.
- Audit complet (Partie 2) : 4 Majeurs et 10 Mineurs corrigés (`de17b58`).
- Tests : **1 165 / 1 165 au vert** (157 fichiers), `npm run typecheck` 0 erreur.
- Feuilles de route : n° 1 à 70 faites ; 3ᵉ feuille (n° 71 à 91) presque finie : reste n° 73. N° 91 (succès Epic) arrêté : non faisable.

## À vérifier sur le PC Windows et sur Vercel
- **Transition 0.3.63 → 0.3.64 (P-2)** : ouvrir l'appli installée en `0.3.63` et vérifier qu'elle détecte, télécharge et installe `0.3.64` via la redirection GitHub `steammm` → `ArcadeX`.
- **CSP dans l'Electron packagé (P-3)** : ouvrir la `0.3.64` installée et vérifier qu'aucune image, police ou action ne bloque (0 violation CSP).
- **Vercel (P-1)** : dans le tableau de bord Vercel (`hamzahlal86-9766s-projects/steammm`), retirer `exit 0` dans *Settings › Git › Ignored Build Step* puis relancer un déploiement pour confirmer `dist-web` en ligne.
- **Scénarios Steam restants** : à la prochaine vague de mises à jour planifiées, valider S2 groupé (« Tout mettre à jour (N) »), S5 (mode standard) et S3, S4, S6, S7, S8, S9.

## Historique
L'historique complet est dans `PASSATION.md` (archive gelée) et la suite dans `docs/JOURNAL.md`.
