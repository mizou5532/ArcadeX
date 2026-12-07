---
name: mon-design
description: À utiliser avant de dessiner ou de coder un écran, une maquette, un thème, une page de réglages ou un menu, et pour choisir couleurs, polices, animations ou formats d'affichage.
---

# Mon design

Irritant du propriétaire : « le design n'est pas à mon goût du premier coup ». Dans un projet passé, toute l'appli était « vraiment très moche » parce que l'esthétique arrivait à la fin. Ici, le design se décide **avant** le code, avec des maquettes de grande qualité.

## Déroulement

1. **S'inspirer** : relis `ambiances.md` (son ambiance préférée et ses inspirations).
2. **Proposer 3 ou 4 directions** : 2 ou 3 directions vraiment différentes, plus 1 dans son ambiance préférée (le style du site de NordVPN). Chacune très soignée : il a demandé « beaucoup d'efforts », « bonne qualité ».
3. **Maquettes cliquables** des écrans importants (accueil, l'écran principal, réglages), pour chaque direction : téléphone et ordinateur (et télé si le projet y va), en clair et en sombre, avec du vrai contenu (jamais de « lorem ipsum »), et les états vide, chargement et erreur.
4. **Il choisit** (il combine souvent : « A + B »). Note le choix dans DECISIONS.md.
5. **Jetons de design** : couleurs, tailles, espaces, rayons et durées dans un seul fichier, testés (contraste vérifié automatiquement).
6. **Construire**, puis comparer les captures aux maquettes à l'audit (compétence `mes-tests`).

Une maquette est un fichier HTML autonome ou une page publiée ; montre-la en images dans la conversation quand c'est possible.

## Les règles du propriétaire

| Sujet | Règle |
|---|---|
| Densité | Équilibrée sur téléphone, ordinateur et télé. |
| Accueil | Léger à l'accueil, riche en profondeur : l'essentiel d'abord, le détail un toucher plus loin. |
| Thèmes | Toujours clair, sombre et automatique. Plusieurs palettes au choix et une couleur d'accent réglable. |
| Polices | Unbounded pour les titres ; Manrope ou Inter pour le texte ; sinon, choisis selon le projet et explique. Chiffres à chasse fixe dans les tableaux. |
| Menu | Barre d'onglets en bas sur téléphone, menu à gauche sur ordinateur. Presque toujours : Accueil, Recherche, Favoris, Réglages. Télé : navigation à la télécommande, focus très visible. |
| Emojis | Un emoji par titre de section, aucun décoratif. |
| Animations | Douces et rapides (150 à 250 ms), jamais lentes. Réglage « Aucune » et respect de « réduire les animations » du système. |
| Accessibilité | Tout au clavier ; cibles de 44 px au moins ; jamais la couleur seule pour dire un état (ajoute un mot ou une icône) ; taille du texte réglable ; contraste d'au moins 4,5 pour 1 pour le texte. |
| Formats | Voir `formats.md` (19:00, 12,5, « mer. 4 nov. », 19,1 %, 12,50 $, 1re, « — »). |
| Rapidité | Léger et fluide : peu de code à charger, images optimisées, rien qui bloque l'affichage. Il déteste ce qui est lourd ou lent. |
| Images | Calmes et de grande qualité, comme celles d'anthropic.com (nature, science, chic). |

## Jamais

- Un écran chargé.
- Des couleurs agressives, même pour les alertes (une alerte reste douce : fond pâle, mot clair, icône).
- Des mots coupés en plein milieu (pas de `word-break: break-all` ni de césure automatique sur les titres ; `text-wrap: balance` pour les titres).
- Des réglages laids et compliqués.
- Des logos posés sur une pastille blanche (logo sur fond transparent, ou version claire en mode sombre).
- Des animations lentes.

## Réglages et fonctions de base

Avant de dessiner une page de réglages, lis `reglages.md` : la disposition y est tirée des grands guides (Nielsen Norman Group, Android, Microsoft, Apple), comme il l'a demandé. Refais une recherche si le projet a des besoins particuliers, et cite tes sources.

Presque toutes ses applis ont aussi : recherche partout, annuler la dernière action, journal des changements, sauvegarde et restauration, installation sur le téléphone, accès pour une IA (comme Muse), diagnostic à copier quand ça plante, et un bouton de mise à jour avec une pastille quand une version sort.

## Erreurs fréquentes

| Erreur | Correction |
|---|---|
| Coder l'écran, puis demander l'avis | Maquettes validées d'abord. |
| 3 directions qui se ressemblent | Varie vraiment : palette, typographie, densité, forme des cartes. |
| Direction « préférée » bâclée | Même soin que les autres ; c'est souvent celle qu'il choisit. |
| Mode sombre = couleurs inversées | Vrai thème sombre : fonds profonds, accents un peu plus clairs, contrastes vérifiés. |
| Rouge vif pour une erreur | Ton doux (fond pâle et texte foncé de la même teinte), plus un mot et une icône. |
