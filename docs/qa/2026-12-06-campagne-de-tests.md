# Campagne de tests avant la 0.3.62 (6 décembre 2026)

But : avant de fusionner dans `main` et de publier la 0.3.62 (connecteurs multi-plateformes et amis
multi-plateformes), essayer l'appli dans tous les sens, comme une personne le ferait, et corriger
chaque défaut trouvé. Chaque correction a un test qu'on a vu échouer avant et réussir après.

## Résultats

| Campagne | Ce qui est essayé | Résultat |
|---|---|---|
| Tests unitaires (Vitest) | 145 fichiers ; relancés 3 fois en entier et 10 fois pour les fichiers touchés ; une fois avec le réseau coupé | **1 083 / 1 083**, typecheck OK, 0 requête réseau |
| Essais au hasard (graine fixe, rejouables) | 1 500 listes de fiches d'amis hostiles ou absurdes, 20 000 identifiants, 20 000 liens de profil, 150 × 40 ajouts/retraits/liaisons au hasard, 400 fusions entre deux ordinateurs | **5 / 5** (après correction n° 3 ci-dessous) |
| Aperçu web (`npm run qa`) | Parcours de toutes les pages en démo, mises en page, débordements | **59 / 59**, 0 erreur console |
| Vraie appli, démo (`scripts/e2e/demo.cjs`) | Navigation complète ; page Amis (Même personne ? › Associer, ajouter un ami, refus des erreurs, copier un identifiant dans le vrai presse-papiers, retirer avec confirmation) ; « Tes amis sur Riot Games » sur VALORANT ; profils Steam ; clavier seul ; Ctrl+K ; boutique Xbox ouverte dans le navigateur ; 9 thèmes ; fenêtres 1 100, 1 280 et 1 920 px | **58 / 58** |
| Vraie appli, profil réel (`real.cjs`) | Premier lancement sans démo ; données gardées après redémarrage ; fichier abîmé ; fichier hostile (400 fiches, noms piégés `<img onerror>`, comptes invalides) ; limite de 300 fiches ; synchro entre deux profils par un dossier partagé (ajout, ajout d'un compte, suppression) ; démo activée puis coupée | **16 / 16** |
| Appli empaquetée (`packaged.cjs`) | L'appli telle qu'installée (`app.isPackaged`, version 0.3.62) : ajout d'un ami, presse-papiers, lien de profil ouvert dans le navigateur, persistance après redémarrage, bibliothèque vide | **6 / 6** |
| Barre du haut (`topbar.cjs`) | Rien ne déborde ni ne se chevauche à 1 100, 1 180 et 1 280 px | **3 / 3** |
| Grosse bibliothèque (`perf.cjs`) | 3 000 jeux écrits dans le cache (1 685 gardés : sans Epic connecté, ses jeux sont écartés, comme voulu) + 300 fiches d'amis de 5 comptes | **7 / 7** (temps ci-dessous) |
| CI GitHub | Typecheck, tests et build sous Windows et macOS à chaque envoi | vert (voir PASSATION) |

Temps d'affichage avec 1 685 jeux et 300 fiches (appli réelle, machine de test) :
bibliothèque 453 ms, page Amis 424 ms, fiche d'un ami (carte « Ensemble ») 410 ms, VALORANT avec
300 amis Riot 420 ms, stats 412 ms. Défilement de 24 000 px dans la bibliothèque : aucune tâche
de plus de 50 ms (la sonde est étalonnée : une tâche volontaire de 150 ms est bien vue) ; 42 vignettes
seulement sont dans la page à la fois. Mémoire : environ 1 Go, tous processus d'Electron confondus.

## Défauts trouvés et corrigés

1. **Page Amis introuvable dans une fenêtre de moins de 1 280 px sans Steam** : la pastille « Amis »
   se cachait en comptant sur le bouton « Amis Steam », absent sans Steam. Elle reste maintenant
   visible tant que ce bouton n'est pas là.
2. **Fichier de données abîmé écrasé sans copie** : un `user-data.json` ou `history.json` illisible
   était remplacé au premier enregistrement. Il est maintenant gardé à côté (`.bak`).
3. **Nettoyage des noms pas stable** (trouvé par les essais au hasard) : un caractère de contrôle
   entre deux mots laissait un double espace, qu'un second nettoyage retirait ; la synchro voyait
   alors la fiche modifiée sans raison.
4. **Messages trompeurs pour un Riot ID ou un BattleTag** : « Nina#FR » disait « s'écrit Pseudo#TAG »
   alors que seul le tag était trop court. Le message dit maintenant ce qui ne va pas (pseudo, tag
   ou numéro) ; les espaces autour du `#` d'un BattleTag sont acceptés.
5. **« Ctrl K » débordait de la barre de recherche à 1 100 px** : il ne s'affiche que s'il a la place.
6. **Bibliothèque vide** : « Aucun jeu dans ce filtre » sans filtre actif. Elle dit maintenant
   « Aucun jeu pour l'instant » avec un lien vers les réglages.
7. **Test instable sur la CI macOS** (aurait pu bloquer la publication, qui relance les tests) :
   quand Steam retirait un jeu de sa file, le service relisait les manifestes et écrivait le cache
   sans être attendu. Ce travail est maintenant suivi ; les tests n'appellent plus le réseau (11
   requêtes réelles vers la boutique Steam) ; le test de connexion Epic ne dépend plus du hasard.

Avant la campagne, la relecture finale des amis multi-plateformes avait corrigé un autre défaut :
deux changements de fiche rapprochés ne s'annulent plus (commit `13fd401`).

## Points connus, non corrigés

- Thème « Clair » : le texte couleur ambre est peu contrasté (environ 1,8:1). C'est le cas dans toute
  l'appli depuis avant cette version.
- Pas de Content-Security-Policy ; l'isolation d'Electron est en place (sandbox, `contextIsolation`,
  `nodeIntegration` coupé), et les noms piégés ne sont jamais interprétés (vérifié avec 400 fiches).
- `npm audit` : 0 alerte dans ce qui est livré ; 13 dans les outils de build (cross-spawn, tar,
  chaîne d'electron-builder), laissés tels quels pour ne pas changer la fabrication juste avant
  une publication.
- `electron-builder.yml` et `release.yml` publient encore vers `mizou5532/steammm` : GitHub redirige
  vers `arcadex` (la 0.3.60 et la 0.3.61 ont été publiées ainsi).
- Les nombres à 4 chiffres s'affichent sans espace (« 1685 jeux ») : toléré en français.
- Mineurs reportés de la relecture des amis multi-plateformes (détail dans PASSATION §7) : une liste
  de fiches mal formée reçue par l'IPC compte comme une liste vide ; une date de création non ISO
  est gardée ; une fiche seulement Steam peut apparaître sous « Sur d'autres plateformes » ; les noms
  des fiches ne suivent pas un changement de pseudo Steam ; va-et-vient dans le fichier de synchro
  tant qu'une 0.3.61 tourne encore sur l'autre ordinateur ; caractères invisibles acceptés dans les noms.

## À vérifier sur ton PC (impossible ici)

- La mise à jour automatique de la 0.3.61 vers la 0.3.62 sous Windows, et que favoris, collections,
  historique et fiches d'amis sont toujours là.
- Les vrais lanceurs : jeux installés trouvés et « Jouer » qui démarre le jeu (Riot Client, app Xbox,
  Battle.net, Ubisoft Connect, EA app, GOG Galaxy, Amazon Games, Rockstar).
- Les liens de profil (tracker.gg pour VALORANT, overwatch.blizzard.com) avec de vrais amis.
- La synchro entre ton PC et ton Mac par ton dossier partagé.
- Sur Mac, l'appli n'est pas signée : au premier lancement, clic droit › Ouvrir.

## Rejouer les tests

```bash
npm test && npm run typecheck          # unitaires + essais au hasard
npm run qa                              # aperçu web (Playwright requis)
npm run build                           # puis, sous Linux sans écran :
xvfb-run -a -s "-screen 0 1920x1200x24" node scripts/e2e/demo.cjs   # idem real, topbar, perf
npx electron-builder --linux dir --publish never && xvfb-run -a node scripts/e2e/packaged.cjs
```

Chaque script part d'un profil jetable et écrit ses captures dans `$E2E_OUT/run-<nom>/`.
