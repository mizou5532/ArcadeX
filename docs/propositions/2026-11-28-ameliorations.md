# Propositions d'amélioration — Steammm

Date : 2026-11-28 · Statut : **retenues toutes** par l'utilisateur, à faire une par une. Suivi : `PASSATION.md` §8 bis et tickets GitHub (#1 = feuille de route, idée n° N = ticket #N+1).
Contexte : l'utilisateur utilise l'appli installée avec Steam et Epic connectés, et demande « au moins 15 idées »
sur l'esthétique, la fluidité, la navigation, l'affichage, les thèmes, etc.

## Méthode

- Lecture de tout le code : rendu React (pages, composants, hooks) et processus principal (Steam, Epic, IGDB, stockage, IPC).
- Aperçu web (`vite build` + `vite preview`, mode démo, 30 jeux) piloté avec Playwright : environ 50 captures
  en 1100×800 (taille minimale), 1440×900 (taille par défaut), 1920×1080 et 2560×1440, parcours chronométrés.
- Bibliothèque simulée de **1 500 jeux** (1 125 Steam, 375 Epic, 12 collections, 24 genres) injectée via
  `window.steammm` (le pont démo n'est utilisé que si `window.steammm` est absent) pour éprouver la fluidité.
- Le CDN d'images de Steam est bloqué dans le conteneur : les images ont été remplacées (interception Playwright)
  par des illustrations générées (dégradés, silhouettes, titres). Quelques images volontairement absentes
  (jaquette, logo, bannière) pour tester les replis. Scripts : hors dépôt (bloc-notes de la session).

## Mesures

| Mesure | Résultat |
|---|---|
| Défilement de la grille, 1 500 jeux | 60 images/s, aucune tâche longue, ~580 éléments DOM : la virtualisation fonctionne bien |
| Premier rendu Bibliothèque / Accueil / Stats (1 500 jeux) | ~240 ms / ~250 ms / ~530 ms |
| Changement de page (clic → nouvelle page nette) | ~470 ms (sortie 200 ms puis entrée 200 ms, `AnimatePresence mode="wait"`) |
| Ouverture d'une fiche depuis la bibliothèque défilée à 1 300 px | la fiche s'ouvre **déjà défilée** (scrollTop 478) |
| « Retour » vers la bibliothèque | position **perdue** (1 300 px → 0) |
| Jaquettes juste après un retour | 24/24 transparentes pendant ~150-300 ms (fondu rejoué) |
| Infobulles des graphiques (Recharts) | valeurs écrites en noir `rgb(0,0,0)` sur fond sombre |
| Rangée « Mieux notés, jamais lancés » (1 500 jeux) | 109 cartes sur une seule ligne |
| Puces de filtre (1 500 jeux, 12 collections) | 26 puces sur 3 lignes |
| Accès clavier à la grille | 16 appuis sur Tab pour atteindre… la puce « Epic » ; les flèches ne déplacent rien |
| Couleurs codées en dur dans les `.tsx` | 174, dont 75 × `#a3a8b8` (alors que le jeton `--muted` vaut `#8b90a0`) |
| Paquet JS de l'interface | 1 Mo minifié (312 Ko gzip) en un seul morceau (Recharts + Framer Motion compris) |

Effort : **petit** (quelques fichiers), **moyen** (une fonctionnalité), **gros** (plusieurs écrans ou une nouvelle source de données).

---

## A. Défauts repérés pendant l'exploration

1. **La page s'ouvre au milieu.** Après avoir défilé (bibliothèque, accueil, stats…), la page suivante s'ouvre
   déjà défilée : bannière et titre de la fiche à moitié cachés. *Petit.*
   Où : `src/renderer/App.tsx:56` ne remet à zéro que l'indicateur `scrolled`, jamais `main.scrollTop` ; le `<main>` est partagé par toutes les pages.
2. **« Retour » ramène en haut de la bibliothèque.** La position est perdue. Mémoriser `scrollTop` par entrée
   d'historique et la restaurer après le rendu de la grille virtualisée. *Petit à moyen.* Où : `App.tsx`, `pages/Library.tsx`.
3. **Les jaquettes re-clignotent à chaque retour.** Le fondu de 300 ms est rejoué à chaque montage, même pour une
   image déjà chargée (anti-objectif de la spec §4 : « des images qui clignotent »). Retenir les URL déjà chargées
   (ensemble au niveau du module) et les afficher d'emblée opaques. *Petit.* Où : `components/ArtImage.tsx:16` et `:41`.
4. **Infobulles des graphiques illisibles** (Stats) : texte des valeurs noir sur fond sombre, et un grand cadre
   blanc au survol des barres. Ajouter `itemStyle` / `labelStyle` et un survol discret. *Petit.* Où : `pages/Stats.tsx:38` (`TOOLTIP_STYLE`) et les `Tooltip`.
5. **Jaquette absente = bannière recadrée au hasard.** Sans jaquette verticale, l'appli prend la bannière
   horizontale (460×215) et la coupe en 2:3 : « NDERTAL » au lieu de « Undertale ». Composer une jaquette propre
   (bannière entière centrée sur un fond flou de la même image + titre). À vérifier aussi : pour certains jeux
   récents, Steam range ses images à des adresses « hachées » ; la liste officielle des images de chaque jeu
   (API de la boutique) éviterait des jaquettes manquantes. *Petit (composition) / moyen (adresses).*
   Où : `components/ArtImage.tsx:58` (`coverSrcs`), `src/main/steam/api.ts` (`steamArt`).
6. **Rangée « Mieux notés, jamais lancés » sans limite** (109 cartes dans le test ; les jeux gratuits Epic la
   gonflent vite). Limiter à ~15 + « Voir tout » vers un filtre. *Petit.* Où : `pages/Home.tsx:123`.
   Détail : sur l'accueil, la pastille « Bibliothèque » apparaît sélectionnée (`components/TopBar.tsx:47`).

## B. Fluidité

7. **Transitions de page trois fois plus rapides** : fondu croisé de ~150 ms au lieu de « sortie puis entrée »
   (~470 ms). *Petit.* Où : `App.tsx:57`, `:65`.
8. **Transition « jaquette → fiche »** : la jaquette cliquée s'agrandit et devient la bannière de la fiche
   (élément partagé, `layoutId` de Framer Motion ; suppose le n° 7). *Moyen.*
9. **Cache d'images sur le disque** : protocole local qui garde les images dans les données de l'appli
   (affichage instantané, hors connexion) ; en attendant le chargement, la couleur dominante de l'image plutôt
   qu'un rectangle uni. *Moyen.*
10. **Actualisation sans y penser** : actualiser quand la fenêtre reprend le focus (après une session de jeu) si
    la dernière actualisation date de plus de 5 min ; afficher « Actualisé il y a 3 min » (`refreshedAt` n'est
    affiché nulle part) ; montrer l'avancement de l'enrichissement (1 jeu Steam toutes les 1,6 s : ~13 min pour
    500 jeux au premier lancement). *Petit.* Où : `src/main/index.ts`, `steam/api.ts:10`, `TopBar.tsx`.
    Bonus technique : parallaxe de la bannière en valeurs animées (sans re-rendu React à chaque image) et page
    Stats chargée à la demande (paquet de 1 Mo en un seul morceau).

## C. Navigation

11. **Souris et clavier** : boutons latéraux Précédent / Suivant (aucun gestionnaire `app-command`), Alt+←,
    Ctrl+1/2/3 (Accueil, Bibliothèque, Stats), F5, Ctrl+, (Réglages), flèches dans la grille, Entrée = ouvrir,
    Ctrl+Entrée = jouer, aide « ? » listant les raccourcis. *Moyen.*
12. **Ctrl+K en vraie palette de commandes** : recherche aussi par genre, studio, collection ; résultats avec temps
    de jeu et état ; Ctrl+Entrée = Jouer ; champ vide = jeux récents ; commandes (« Aller aux stats »,
    « Actualiser », « Changer de thème »…). *Moyen.* Où : `components/SearchPalette.tsx`, `shared/library.ts` (`searchGames`).
13. **Filtres combinables et compacts** : un seul filtre possible aujourd'hui (pas de « Installés + Epic +
    Roguelite »). Barre compacte : champ « Filtrer… », menus Plateforme / État / Genre / Collection cumulables,
    filtres actifs en puces avec ✕, et **vues enregistrées** (collections intelligentes, ex. « Courts à finir »). *Moyen.*
    Où : `pages/Library.tsx`, `shared/library.ts` (`Filter`, `filterGames`).
14. **Gérer les collections** : renommer, supprimer (aujourd'hui il faut décocher chaque jeu), couleur ou icône,
    ordre, **sélection multiple** pour ranger 20 jeux d'un coup. *Moyen.* Où : `GameMenu.tsx`, `storage.ts` (`UserData`).
15. **Fiche précédente / suivante** : ← → (et boutons) pour parcourir les fiches dans l'ordre de la liste filtrée. *Petit.*
16. **Rangées de l'accueil** : flèches au survol, fondu sur le bord droit (aujourd'hui la carte est coupée net),
    molette = défilement horizontal. *Petit.* Où : `pages/Home.tsx` (`RowSection`).

## D. Affichage

17. **Modes d'affichage de la bibliothèque** : grille à taille réglable, **liste détaillée** (tableau triable :
    temps, dernière session, taille, note, succès), regroupement (plateforme, genre, statut, année, A-Z avec index). *Moyen à gros.*
18. **Catégories automatiques pertinentes** : `autoCategories` mélange genres et « catégories » Steam ; sur une
    vraie bibliothèque, les puces risquent d'être « Succès Steam », « Steam Cloud », « Cartes à échanger »…
    Exclure ces catégories techniques, privilégier les genres et, mieux, les **tags populaires Steam**
    (Roguelite, Metroidvania, Soulslike…) ; laisser l'utilisateur épingler ses catégories. À vérifier chez l'utilisateur.
    *Petit (exclusion) / moyen (tags).* Où : `shared/library.ts` (`autoCategories`), `steam/api.ts` (`getAppDetails`).
19. **Fiche Epic moins vide** : 3 tuiles sur 4 affichent « — » et la page finit par « Non disponible pour les jeux
    Epic ». Masquer les tuiles sans objet, les remplacer (taille, version, dossier), compléter avec IGDB. *Petit à moyen.*
    Où : `pages/GameDetail.tsx:287`, `components/StatTiles.tsx`.
20. **Panneau « Infos » et « Dans ta bibliothèque aussi »** sur chaque fiche : taille sur le disque, dossier,
    développeur, éditeur, sortie (données déjà là mais non affichées) ; 6 jeux proches par genres. *Petit.*
21. **Tes propres captures** : Steam les range sur le PC (`userdata/<compte>/760/remote/<appid>/screenshots`) ;
    onglet « Mes captures » dans la fiche. *Moyen.*
22. **Succès plus riches** : plus récents d'abord, filtres, **rareté mondiale** (`GetGlobalAchievementPercentagesForApp`,
    sans clé), tes succès les plus rares, succès cachés floutés (champ `hidden` du schéma). Et charger les succès de
    toute la bibliothèque en arrière-plan, lentement (aujourd'hui seulement les 10 jeux les plus récents : le %
    de la page Stats et le tri « Progression des succès » sont partiels). *Moyen.*
    Où : `components/AchievementRing.tsx`, `library-service.ts:37`, `steam/api.ts` (`getAchievements`).
23. **Avis des joueurs Steam** (« Très positives · 96 % ») à côté de Metacritic, souvent absent : API publique
    `appreviews`, sans clé. Tri et filtre possibles. *Petit à moyen.*
24. **Bande-annonce en fond de fiche** : après 2 s, la vidéo du jeu (champ `movies` d'`appdetails`), muette, en
    boucle, désactivable. *Moyen.*
25. **Accueil plus vivant** : bannière qui alterne entre les derniers jeux ou « Suggestion du jour » ; rangées
    « Presque terminés » (succès 70-99 %), « Pas lancé depuis longtemps », favoris, collections épinglées. *Moyen.*
26. **Vrai avatar Steam** dans la barre du haut (`avatarfull` de `GetPlayerSummaries`, aujourd'hui seul le pseudo
    est gardé). *Petit.* Où : `steam/api.ts:47`, `settings-service.ts`, `TopBar.tsx`.
27. **Stats plus parlantes** : « Ces 2 dernières semaines » (`playtime_2weeks`, non lu aujourd'hui) ; nuage
    note/temps avec quadrants (« pépites à lancer », « coups de cœur ») et axe qui démarre près de la note minimale
    (la moitié gauche est vide) ; part de jeux jamais lancés ; temps de jeu par genre réparti sur tous les genres
    (aujourd'hui tout va au premier genre, souvent « Action » chez Steam) ; temps Epic inconnu signalé au lieu
    d'être compté 0. *Petit à moyen.* Où : `pages/Stats.tsx:360`, `shared/library.ts:128` et `:149`, `steam/api.ts:51`.

## E. Thèmes et personnalisation

28. **Préalable : centraliser les couleurs.** 174 couleurs écrites en dur dans les écrans ; tant qu'elles ne
    passent pas par des variables, aucun thème ne peut changer toute l'appli. *Moyen, invisible mais indispensable.*
    Où : tous les `.tsx`, `styles.css` (`--muted: #8b90a0` contre `#a3a8b8` partout).
29. **Couleur d'accent au choix** (jaune actuel, cyan, violet, menthe, corail, rouge…) : boutons Jouer, anneaux,
    graphiques. *Petit après le n° 28.*
30. **Thèmes prêts à l'emploi** : « Nuit » (actuel), « OLED » (noir pur), « Ardoise » (bleu-gris doux),
    « Néon » (violet-rose), « Clair ». Nouvelle section **Apparence** dans les Réglages avec aperçu en direct. *Moyen.*
31. **Ambiance dynamique** : la fiche et l'accueil prennent les couleurs de l'illustration du jeu (halo, dégradés,
    bouton teinté). Option « Accent automatique ». *Moyen.*
32. **Fond ambiant** : illustration floutée du dernier jeu en fond très discret des pages Bibliothèque et Stats. *Petit.*
33. **Effets au survol et réglage des animations** : jaquette qui s'incline en 3D avec un reflet qui suit la souris
    (option) ; intensité des animations (complètes, réduites, aucune) ; flou et transparence désactivables (PC modestes). *Petit à moyen.*
34. **Taille de l'interface** : zoom 90 % → 125 % (1440p, 4K) et densité de la grille. *Petit.*
35. **Images personnalisées par jeu** : choisir une autre jaquette, bannière ou logo (fichier local ou catalogue
    communautaire type SteamGridDB, clé facultative). *Moyen.*

## F. Intégration Windows

36. **Vrais boutons de fenêtre Windows 11** (`titleBarOverlay`) : disposition Snap au survol d'« Agrandir » ;
    aujourd'hui boutons dessinés, icône « Agrandir » jamais changée en « Restaurer ». *Petit.* Où : `index.ts:25`, `WindowControls.tsx`.
37. **Mémoriser taille, position et état agrandi de la fenêtre** (toujours 1440×900 au centre aujourd'hui). *Petit.* Où : `index.ts:21`.
38. **Barre des tâches et système** : clic droit sur l'icône → jeux récents à lancer (Jump List), icône dans la
    zone de notification, option « Lancer au démarrage », notifications Windows (mise à jour de jeu terminée). *Moyen.*
39. **Effet de verre Windows 11** (Mica / Acrylic, `backgroundMaterial`) en option. *Petit à moyen.*

## G. Nouvelles fonctions

40. **Statut par jeu** : À jouer / En cours / Terminé / 100 % / Abandonné, note perso (étoiles) et notes libres ;
    filtre et rangée « En cours ». *Moyen.*
41. **Historique de jeu et calendrier d'activité** : instantané quotidien du temps de jeu → graphiques par semaine
    et par mois, calendrier façon « contributions » ; le passé reconstitué avec les dates de déblocage des succès.
    Donne aussi une « dernière session » aux jeux Epic (toujours `null` : **les jeux Epic n'apparaissent jamais dans
    « Reprendre »**), déduite quand leur temps de jeu augmente. *Moyen à gros.* Où : `epic/provider.ts:90`, `storage.ts`.
42. **« En jeu » en direct** : Steam écrit le jeu en cours dans le registre (`RunningAppID`) ; badge « En jeu · 1 h 12 »
    et chronométrage des sessions (Epic : détection du processus par dossier d'installation). *Moyen.*
43. **« Je ne sais pas à quoi jouer »** : tirage au sort animé avec filtres (installés, jamais lancés, courts…). *Petit.*
44. **Récap annuel « Ton année 2026 »** façon Wrapped : heures, top 5, genre préféré, succès de l'année, mois le
    plus actif. *Moyen.*
45. **Gestion du stockage** : jeux installés triés par taille, « pas lancé depuis 6 mois », espace libre par disque,
    désinstallation déléguée au launcher (`steam://uninstall/<appid>`). *Moyen.*
46. **Masquer des jeux** (démos, outils, jeux gratuits sans intérêt) et **regrouper les doublons Steam / Epic** en une
    carte (option ; la spec §7.1 prévoyait de « reconsidérer plus tard » la décision n° 7). *Moyen.*
47. **Badge « Nouveau »** sur les jeux apparus depuis la dernière visite (date de première détection gardée en local). *Petit.*
48. **Jeux gratuits Epic de la semaine** : carte sur l'accueil, bouton vers la boutique (API publique ; à arbitrer, la
    boutique intégrée est un non-objectif). *Petit.*
49. **Mode salon (manette)** : navigation complète à la manette (API Gamepad) et interface agrandie pour la télé. *Gros.*

---

## Ordre conseillé

1. **Confort immédiat** : 1 à 7 (petits correctifs, gros effet ressenti).
2. **Apparence** : 28 puis 29, 30, 31, 34 (la demande « thèmes »).
3. **Grande bibliothèque** : 13, 14, 18 (+ 46 si beaucoup de jeux gratuits Epic).
4. **Coups de cœur** : 8, 41, 22.

## Questions ouvertes

- Quelles idées l'utilisateur retient (numéros) et dans quel ordre.
- À vérifier sur sa vraie bibliothèque : jaquettes coupées ou en dégradé (n° 5) ; puces de catégories affichées (n° 18) ;
  taille approximative de la bibliothèque Steam + Epic.
