---
projet: ArcadeX
statut: en cours
avancement: 96
derniere_etape: Correctif vérifié des mises à jour Steam CEF (Partie 1) + correctifs d'audit complet (Partie 2 : M-UI-1, P-1, P-2, P-3, m-1, m-2, m-4, m-5, m-6, m-7, m-8, m-UI-1, m-UI-2)
prochaine_etape: Valider le protocole d'acceptation Steam réel S1–S9 sur PC Windows (+ investigation CEF §6), puis pousser et publier la version de transition vers mizou5532/ArcadeX
mis_a_jour: 2026-12-07 20:19
par: Antigravity
liens:
  - https://github.com/mizou5532/ArcadeX/releases
---

## En cours
Validation terrain sur PC Windows réel (Steam réel, port CEF `127.0.0.1:8080`) pour clore le bogue Critique des mises à jour Steam (protocole §5 S1–S9 et investigation §6), déploiement Vercel (P-1), et mise à jour auto de transition vers `mizou5532/ArcadeX` (P-2).

## Où en est le projet
- Version publiée : **0.3.63** (7 déc. 2026). Correctifs Partie 1 + Partie 2 prêts en local sur `main` (à pousser vers `mizou5532/ArcadeX`, push bloqué depuis cette VM cloud avec HTTP 403).
- Tests : **1 165 / 1 165 au vert** (157 fichiers), `npm run typecheck` propre, `npm run build` et `npm run build:web` OK, vérification navigateur en direct OK (0 erreur console/CSP/page).
- Feuilles de route : n° 1 à 70 faites ; 3ᵉ feuille (n° 71 à 91) presque finie : reste n° 73. N° 91 (succès Epic) arrêté : non faisable.

## À vérifier sur le PC Windows
- **Partie 1 (Critique)** : investigation §6 sur Steam réel (`content_log.txt`, réglages Steam, appels isolés CEF sur `127.0.0.1:8080`) + protocole d'acceptation **S1 à S9** (tant que non exécuté sur Windows avec Steam réel, le bogue n'est pas déclaré « réglé »).
- **Partie 2** : déploiement Vercel depuis un clone propre (P-1) et mise à jour automatique d'une installation existante vers la version de transition sur `mizou5532/ArcadeX` (P-2) + validation e2e Electron packagé avec CSP active (P-3).

## Historique
L'historique complet est dans `PASSATION.md` (archive gelée) et la suite dans `docs/JOURNAL.md`.
