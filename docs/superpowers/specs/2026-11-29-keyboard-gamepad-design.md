# Navigation au clavier et à la manette — conception courte

Date : 2026-11-29 · Version de départ : 0.3.49

## Intention

L'utilisateur veut pouvoir piloter toute l'appli sans souris, s'il le souhaite. Les flèches doivent sélectionner un jeu et passer au suivant, pas faire défiler la page. Même chose avec une manette branchée.

**Validé par l'utilisateur :** la proposition en 6 points (« Oui, lance »), manette au bureau (le mode canapé reste de côté).

## Ce qui est construit

- **Navigation spatiale partout** (`src/renderer/spatial-nav.ts`, montée une fois dans `Shell`) :
  - ← ↑ → ↓ déplacent le focus vers l'élément sélectionnable le plus proche dans cette direction (boutons, liens, jaquettes, champs) ;
  - si une fenêtre (`role="dialog"`) ou un menu (`role="menu"`) est ouvert, la sélection reste à l'intérieur ;
  - la page défile pour suivre la sélection.
- **Quand rien n'est sélectionné**, la première flèche sélectionne un élément au lieu de faire défiler. Ordre de préférence :
  1. le premier élément `[data-nav-default]` visible (première jaquette / carte) ;
  2. sinon, le premier élément sélectionnable visible du contenu principal.
- **Priorité aux gestions existantes** : grille virtualisée de la bibliothèque, carrousels, menus, champs de texte. Une touche déjà traitée (`defaultPrevented`) est ignorée.
  - Dans un champ de texte, les flèches gardent leur rôle (curseur).
  - Exception : ↑ / ↓ dans un champ d'une seule ligne en sortent.
- **Entrée** active l'élément : comportement natif des boutons et liens, et gestion existante des jaquettes.
- **Échap** : ferme d'abord fenêtre ou menu (comportement existant). Sinon, il revient à la page précédente, sauf sur l'Accueil et dans un champ de texte.
- **Fiche d'un jeu** : « jeu précédent / suivant » passe de ← / → à **Page préc. / Page suiv.** Les flèches servent maintenant à la sélection.
- **Contour de sélection** bien visible : anneau couleur d'accent sur l'élément sélectionné, affiché seulement quand on navigue au clavier ou à la manette (`data-nav="keys"` sur `<html>`, retiré au premier mouvement de souris).
- **Manette** (`src/renderer/gamepad.ts`, API Gamepad, disposition standard Xbox / PlayStation) :

  | Manette | Équivaut à |
  |---|---|
  | croix ou stick gauche | flèches (répétition : 350 ms puis 110 ms) |
  | A / Croix | Entrée (clic sur un bouton ou un lien) |
  | B / Rond | Échap |
  | LB / RB | Page préc. / Page suiv. |
  | Menu (Start) | recherche Ctrl K |

  - Un message « Manette connectée » s'affiche au branchement.
  - La manette n'agit que quand la fenêtre a le focus.
- **Aide « ? »** mise à jour.

## Non-objectifs

- Mode canapé (interface agrandie).
- Clavier virtuel pour la recherche à la manette.
- Vibrations et sons.
- Icônes des boutons de la manette à l'écran.

## Laissé au constructeur

- Le calcul du « plus proche dans la direction » : centre de l'élément dans le demi-plan de la direction, score = distance dans l'axe + 2 × décalage perpendiculaire, avec un bonus quand les éléments se chevauchent sur l'axe perpendiculaire.
- Tests : choix du voisin (rectangles fictifs), comportement du hook en jsdom, traduction manette → touches.
