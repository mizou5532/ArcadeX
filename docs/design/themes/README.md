# Bibliothèque de thèmes — maquettes et idées (2026-11-28)

Demande de l'utilisateur : une « bibliothèque de thèmes » dans les Réglages, avec des thèmes qui changent
**la disposition, les couleurs et les animations**, pas seulement la palette. Il choisira lesquels ajouter.
**Rien n'est encore choisi ni codé.**

Maquettes (écran d'accueil, 1280 × 800, format `.dc.html` de la toile de design) :
toile en ligne privée de l'utilisateur : https://claude.ai/artifact/BL9PcxVqVR77WcZJcFV67t
(copie des fichiers ici ; `canvas.json` = disposition de la toile).

Les maquettes utilisent les **vraies jaquettes et bannières** des jeux de l'utilisateur (Steam / Epic), envoyées sur la toile : les adresses `/_blob/…` ne marchent que sur la toile. Les images ne sont **pas** dans le dépôt (public ; images des éditeurs).

| # | Fichier | Thème | Disposition | Couleurs / police | Animations |
|---|---|---|---|---|---|
| 1 | `Main.dc.html` | Néon Arcade | Bannière + rangée « High scores » | Violet nuit, rose `#ff2bd6`, cyan `#2bf6ff` ; Orbitron / Rajdhani | Sol quadrillé qui défile, bouton qui pulse rose↔cyan, logo qui grésille, balayage |
| 2 | `Papier.dc.html` | Papier & Encre | Journal : barre latérale « rayons », article à la une, étagère de tranches | Crème `#f4eee2`, encre, rouille `#b3401f` ; Fraunces / Source Serif | Article qui apparaît, tranches de livres qui se soulèvent au survol |
| 3 | `Salon.dc.html` | Console de salon | Une rangée de grandes tuiles, la sélectionnée grossit ; fond = couleur du jeu | Noir profond + couleur du jeu ; Outfit | Fond qui dérive, contour lumineux qui respire, tuiles qui grossissent (cliquables) ; pensé pour la manette (n° 49) |
| 4 | `Terminal.dc.html` | Terminal rétro | Tableau texte (titre, temps, plateforme, état), raccourcis F1–F4 | Vert phosphore `#33ff66` sur noir vert ; VT323 / IBM Plex Mono | Scintillement CRT, lignes de balayage, curseur qui clignote, texte tapé |
| 5 | `Aurore.dc.html` | Aurore givrée | Barre d'icônes + mosaïque de cartes en verre (bento) | Nuit bleue, aurores menthe et violet ; Plus Jakarta Sans | Aurores qui ondulent, cartes qui flottent à l'arrivée |
| 6 | `Suisse.dc.html` | Suisse minimal | Grille 12 colonnes stricte, titre géant, liste numérotée | Blanc cassé, noir, rouge `#e3120b` ; Inter Tight | Glissements secs « en escalier » (steps), pas d'effet doux |
| 7 | `Cosy.dc.html` | Cosy lo-fi | « Pièces » (salon, étagère, carnet), grandes cartes arrondies | Brun chaud, orange `#f2a65a`, crème ; Nunito | Jaquettes qui flottent doucement, vapeur de la tasse |
| 8 | `Holo.dc.html` | Cartes holo | Carte vedette + « main » de cartes ; rareté selon le temps joué | Tapis vert `#0f3b2e`, or `#f5c542` ; Bricolage Grotesque | Reflet holographique qui défile, cartes « distribuées », survol qui redresse la carte |

## Autres idées (non maquettées)

- **Pixel 8-bit** : police pixel, bordures épaisses, palette 16 couleurs, sons courts aux clics.
- **Saisons automatiques** : neige en hiver, feuilles en automne, selon la date.
- **Couleur du jeu partout** : toute l'interface prend la couleur dominante de la jaquette du jeu sélectionné (prolonge « Ambiance aux couleurs du jeu »).
- **Mode cinéma** : bandes noires, bande-annonce plein écran en fond, très peu d'interface.
- **Contraste élevé / accessible** : gros textes, contrastes AAA, aucune animation.
- **Jour / nuit automatique** : le thème suit l'heure (lever et coucher du soleil).
- **Bibliothèque 3D** : étagère en perspective qu'on fait défiler (plus lourd à coder).

## Pour coder la bibliothèque de thèmes (piste)

Aujourd'hui l'Apparence a 5 palettes (`Nuit`, `OLED`, `Ardoise`, `Néon`, `Clair`) via les jetons de couleur centralisés (n° 28).
Un thème « complet » demanderait : jetons de couleur + polices + un **gabarit d'accueil** par thème (bannière, rangée, grille, liste)
+ un jeu d'animations (classes CSS par thème, coupées par « Animations : Aucune » et `prefers-reduced-motion`).
