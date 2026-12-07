# La page Réglages

Ce qu'il veut : **une seule page, des sections claires, un aperçu en direct**. Il fuyait les « réglages laids et compliqués ». Il demande de toujours se baser sur les meilleures recherches et sur les grandes compagnies.

## Ce que disent les guides (vérifié le 7 déc. 2026)

- **Nielsen Norman Group** : un interrupteur prend effet tout de suite, sans bouton « Enregistrer ». Étiquette courte et directe, qui décrit ce qui se passe quand c'est activé ; l'état doit se voir sans dépendre de la couleur seule. Si l'effet ne peut pas être immédiat, prends des boutons radio ou une case à cocher. (nngroup.com/articles/toggle-switch-guidelines)
- **Android** : les réglages les plus utilisés en haut ; pas plus de 10 à 15 éléments par écran ; titres brefs et précis (jamais « Réglages généraux ») ; la valeur actuelle affichée sous le titre ; le mot important en premier ; formulations neutres (« Bloquer » plutôt que « Ne jamais… »). (source.android.com/docs/core/settings/settings-guidelines)
- **Microsoft (Windows)** : peu de réglages, de bonnes valeurs par défaut ; le changement s'applique tout de suite ; des sections avec un titre ; une largeur maximale d'environ 1000 à 1100 px sur grand écran ; les sous-options se déplient sur demande ; une section « À propos » en bas (nom, version). Les commandes de tous les jours ne vont pas dans les réglages. (learn.microsoft.com/windows/apps/design/app-settings/guidelines-for-app-settings)
- **Apple** : à relire pour chaque projet Apple (developer.apple.com/design/human-interface-guidelines/settings).

## La disposition à utiliser

```
Réglages                                  [🔎 Chercher un réglage]  (si plus de 15 réglages)
┌───────────────────────────────┬───────────────────────────┐
│ 🎨 Apparence                   │  Aperçu en direct          │
│   Thème : Clair · Sombre · Auto │  (une carte de l'appli,    │
│   Palette : ◯ ◯ ◯ ◯             │   qui change au moment     │
│   Couleur d'accent : ◯ ◯ ◯ ◯    │   où on touche un réglage) │
│   Taille du texte : A─────●── A │                            │
│   Densité : Compacte · Confort  │                            │
│   Animations : Douces · Aucune  │                            │
│ 🤖 IA (si l'appli en a)         │                            │
│   Plafond par jour : 0,50 $     │                            │
│   Plafond par mois : 5,00 $     │                            │
│ 💾 Mes données                  │                            │
│   Exporter · Importer           │                            │
│   Dernière sauvegarde : mer. 4 nov., 19:00                   │
│ ℹ️ À propos                     │                            │
│   Version 1.4.2 · Mise à jour ● │                            │
│   Journal des changements       │                            │
│   Copier le diagnostic          │                            │
└───────────────────────────────┴───────────────────────────┘
```

- Sur téléphone, l'aperçu passe en haut, en petit, et reste visible en faisant défiler.
- Ordre des sections : ce qu'on change le plus souvent en premier ; « À propos » toujours en dernier.
- Chaque réglage montre sa valeur actuelle ; chaque changement s'applique et se sauvegarde tout de suite.
- Un bouton « Revenir aux valeurs de départ » par section, avec la possibilité d'annuler.
- Les réglages propres au projet vont dans leur propre section, au bon endroit dans l'ordre.
- Aucun jargon dans les étiquettes : « Taille du texte », pas « Échelle typographique ».
