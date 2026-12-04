## Nouveautés de la version 0.3.61

### Mises à jour Steam beaucoup plus fiables (fini les jeux bloqués à 0 %)
- **Correction des 5 causes de blocage** : les mises à jour planifiées dans Steam ne restent plus coincées sur « Préparation · 0 % » ; ArcadeX envoie directement la bonne commande de déclenchement, ne confond plus un report (`Update delayed` / `Update Queued`) avec un démarrage réel, laisse Steam terminer proprement entre deux jeux (1,5 s), réessaie automatiquement jusqu'à 2 fois si Steam reste silencieux, et affiche une erreur claire avec bouton **Réessayer** si besoin.
- **Lancement garanti** : si PowerShell échoue ou tarde, ArcadeX bascule automatiquement sur un lancement direct de `steam.exe` pour que l'ordre arrive toujours à Steam.

### Nouveau : Contrôle direct de Steam (1 clic)
- Active le **Contrôle direct de Steam** dans **Mises à jour** ou **Réglages › Windows/Mac** (crée le marqueur local `.cef-enable-remote-debugging` et redémarre Steam discrètement) pour piloter la file Steam instantanément, sans vérification complète inutile.

### Statistiques en direct et contrôle complet de la file
- **Télémétrie temps réel** dans le panneau **Mises à jour** : **Réseau**, **Pic**, **Disque**, volume de session, graphique double courbe (réseau + disque), progression d'écriture disque (staging), ETA précis, transfert **LAN**, tags **Shaders / Workshop**, taille et date planifiée des mises à jour disponibles.
- **Contrôle total** : **Pause / Reprendre** par jeu, **Pause tout / Reprendre tout**, **Lancer maintenant (Prioriser)** pour basculer immédiatement sur un autre jeu, **Monter / Descendre** dans la file, **Retirer**, **Débrider** la limite de bande passante Steam, **Lancer à la fin**, **Jouer** directement depuis les terminées et bouton **Effacer**.
