## Nouveautés de la version 0.3.56

### Télémétrie en direct & HUD TV (Mode salon)
- **Overlay « Stats TV » affichable/masquable en 1 clic** (ou touche `F3`) dans le Mode salon : affiche en direct les **FPS**, le **frametime (ms)**, la **résolution physique et fréquence (Hz)**, la **latence locale Sunshine**, l'utilisation **CPU / RAM / GPU (et température °C NVIDIA)**, le type de réseau (**Ethernet / Wi-Fi**) et l'état du stream **Sunshine**.

### Signaler un problème & Rapports de diagnostic
- **Bouton « Problème » dans le Mode salon** (et accès dans **Réglages › Diagnostic & manette**) :
  - **Enregistrement continu d'incident** (`● REC`) : enregistre en continu les métriques (FPS, pics de frametime, CPU/GPU/RAM, latence, manettes et extrait nettoyé de `sunshine.log`) depuis le début du problème jusqu'à son arrêt.
  - **Capture instantanée** : sauvegarde un rapport complet en un clic (format `.json` + résumé `.md` prêt à copier pour déboguer, sans aucun mot de passe ni clé API).
  - Historique des rapports avec boutons **Copier**, **Ouvrir le dossier** et **Supprimer**, plus rappel du raccourci Moonlight en jeu (`L1 + R1 + Create + Options`).

### Test manette & latence (PS5 DualSense / Xbox)
- **Zone « Test manette » dédiée dans le Mode salon et les Réglages** :
  - Détection automatique des manettes **PlayStation DualSense/DualShock** (`✕ ○ □ △ L1 R1 L2 R2 Create Options`) et **Xbox**, avec suspension automatique de la navigation manette pendant le test.
  - Visualisation temps réel des **sticks gauche/droit** avec détection de dérive au repos, **barres de pression L2/R2**, grille interactive de tous les boutons, **fréquence de sondage (Hz)**, **test de vibrations** et **mini-test de latence / réactivité (ms)**.
