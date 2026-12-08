## What’s new in 0.3.64

### Steam updates really start now
- **No more false “started” messages**: with **Steam direct control** enabled, clicking **Update** or **Update all** now checks that Steam actually leaves its scheduled state and starts validating or downloading before showing a confirmation.
- **Automatic fallback**: if Steam keeps a game scheduled, ArcadeX prioritizes it in Steam’s queue and, if needed, triggers file validation so the update starts for real.
- **Clear reasons when Steam refuses**: if downloads are paused, a game is running, or the game is set to update only on launch, ArcadeX tells you why and gives you a **Retry** button.

### Reliability, security & polish
- **New official repository**: app updates now come from `mizou5532/ArcadeX` (existing `0.3.63` installs upgrade smoothly).
- **Stronger security & stability**: strict Content Security Policy in the app and web preview, crash fallback screen with a reload button, stricter redirect checks for cached images, and lower background polling when idle.
- **Interface & English polish**: fixed remaining French accessibility labels in English mode, cleaner search bar and header wrapping in the Terminal theme, and smoother layout editing.

---

## Français

## Nouveautés de la version 0.3.64

### Les mises à jour Steam démarrent pour vrai
- **Fini les faux messages « lancées »** : avec le **contrôle direct de Steam**, cliquer sur **Mettre à jour** ou **Tout mettre à jour** vérifie maintenant que Steam sort vraiment de l’état « Planifié » et lance la vérification ou le téléchargement avant de confirmer.
- **Relance automatique** : si Steam laisse un jeu planifié, ArcadeX le place en tête de file et, au besoin, déclenche la validation des fichiers pour forcer le démarrage réel.
- **Causes claires si Steam bloque** : téléchargements en pause, jeu en cours d’exécution ou jeu réglé sur « au lancement seulement » — ArcadeX affiche la raison exacte avec un bouton **Réessayer**.

### Fiabilité, sécurité et finition
- **Nouveau dépôt officiel** : les mises à jour de l’appli passent maintenant par `mizou5532/ArcadeX` (les postes déjà en `0.3.63` font la transition automatiquement).
- **Sécurité et stabilité renforcées** : politique de sécurité stricte (CSP) dans l’appli et l’aperçu web, écran de secours avec bouton de rechargement en cas d’erreur, vérification plus stricte des redirections d’images en cache et moins d’appels en arrière-plan quand l’appli est au repos.
- **Finitions d’interface et d’anglais** : dernières étiquettes d’accessibilité traduites en anglais, champ de recherche et en-tête mieux ajustés dans le thème Terminal, et édition des mises en page plus fluide.
