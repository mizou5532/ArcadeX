# Passation entre IA (fils de travail en cours)

Fichier partagé par les fils de travail : chaque fil a sa section. Lis d'abord `ETAT.md`, puis la section qui te concerne.

## 1. Fenêtre « Nouvelle version » (mise à jour de l'appli) : FAITE, version 0.3.72

**Demande du propriétaire (20 déc. 2026)** : l'encadré qui s'ouvre quand on clique sur « Nouvelle version » était trop petit et difficile à lire. Il voulait plus grand, avec des points plus simples. C'était sa **priorité nº 1**, avant tout le reste.

**Ce qui a été fait**
- 4 maquettes (A grande carte, B diaporama, C panneau à droite, D style NordVPN) : `docs/design/mise-a-jour/maquettes.html` (boutons en haut : maquette, étape, clair/sombre, taille). **Le propriétaire a choisi A.**
- `src/shared/release-notes.ts` : lit les notes (Markdown de `latest.yml` ou HTML de GitHub) en sections et en points ; `splitHighlights` met jusqu'à 3 nouveautés en tuiles, le reste en lignes. Tests : `test/shared/release-notes.test.ts`.
- `src/main/updater.ts` : l'état de mise à jour porte `notesDetail` (sections) en plus de `notes` (texte simple), gardé pendant la recherche, le téléchargement et après une erreur.
- `src/renderer/components/AppUpdatePill.tsx` : la pastille ouvre une grande fenêtre au centre (`UpdateDialog`, 780 px max, voile derrière, Échap, clic à côté, « Plus tard », croix, focus gardé dedans, focus sur le bouton principal). Pied selon l'étape : disponible, téléchargement (barre), prête (Redémarrer maintenant), erreur (Réessayer). La pastille affiche « Téléchargement… N % » puis « Prête à installer ».
- Démo web : `localStorage['steammm.demoAppUpdate']='1'` montre des notes complètes (`bridge.ts`, `DEMO_NOTES_FR/EN`). `npm run qa` vérifie la fenêtre (captures 33 à 37).

**Règle à suivre pour les prochaines notes de version** (`build/release-notes.md`) : utiliser les titres `### New` / `### Improved` / `### Fixed` (FR : `### Nouveautés` / `### Améliorations` / `### Corrections`) et des points `- **Titre court** : une phrase simple.` Sinon la fenêtre marche quand même, mais sans les étiquettes « Nouveau / Amélioré / Corrigé ».

**Vérifié** : 1 437 tests au vert, typecheck 0 erreur, `npm run build` réussi, `npm run qa` réussi (0 erreur console).

**Reste à faire / à essayer sur le PC Windows**
- Voir la fenêtre en vrai à la prochaine mise à jour (0.3.71 → 0.3.72 montrera encore l'ancienne bulle, car c'est l'appli installée qui dessine la fenêtre ; la nouvelle fenêtre apparaîtra pour 0.3.72 → 0.3.73).
- Vérifier la publication de la 0.3.72 : `.exe`, `.exe.blockmap` et `latest.yml` présents sur la release GitHub (si le workflow « Release » a échoué, le relancer à la main, voir `PASSATION.md` §4 bis).
- Idée non faite (pas demandée) : montrer les nouveautés une fois après le redémarrage (« Quoi de neuf »).
