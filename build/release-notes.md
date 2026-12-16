## What’s new in 0.3.66

### A full check-up release
- **37 fixes from a complete audit**: every connector, screen and shared calculation in ArcadeX was reviewed end to end. Each fix ships with its own regression test — **1,356 tests, all passing**.

### Your library can’t be wiped by accident
- **Mac updates are safer**: if moving the app fails during a self-update, your current copy stays intact and relaunches. The old copy is deleted only after the new one is safely in place.
- **Xbox history going private no longer erases anything**: if your Xbox play history becomes private, ArcadeX keeps your last known library and its cache, and shows a clear message instead of emptying your library.

### Epic & wishlist
- **A manual Epic pause stays paused**: pausing Epic updates by hand no longer restarts them when a game session ends.
- **Epic library refresh always finishes**: paging is now capped, and a repeating cursor stops the refresh with a partial result instead of looping forever.
- **Wishlist changes can’t be lost**, even if several edits land at the exact same moment.

### Numbers & polish
- **Cost per hour is right for short sessions**: games played under an hour no longer get their cost divided by a full hour — your best and worst investment rankings are correct again.
- Linking a friend whose Steam account is also yours now creates their card as expected.
- Fixed truncated dates in English (“Played today”, not “Ed today”), the search counter, the Favourites row total, and several plurals and labels in both languages.

---

## Français

## Nouveautés de la version 0.3.66

### Une version de vérification complète
- **37 correctifs issus d’un audit complet** : chaque connecteur, chaque écran et chaque calcul partagé d’ArcadeX a été revu de bout en bout. Chaque correctif arrive avec son propre test de régression — **1 356 tests, tous au vert**.

### Ta bibliothèque ne peut plus être effacée par accident
- **Mises à jour Mac plus sûres** : si le déplacement de l’appli échoue pendant une mise à jour automatique, ta copie actuelle reste intacte et se relance. L’ancienne copie n’est supprimée qu’une fois la nouvelle bien en place.
- **Un historique Xbox devenu privé n’efface plus rien** : si ton historique de jeu Xbox devient privé, ArcadeX garde ta dernière bibliothèque connue et son cache, et affiche un message clair au lieu de vider ta bibliothèque.

### Epic et liste de souhaits
- **Une pause Epic manuelle reste en pause** : mettre les mises à jour Epic en pause à la main ne les relance plus à la fin d’une partie.
- **L’actualisation de la bibliothèque Epic se termine toujours** : la pagination est plafonnée, et un curseur qui se répète arrête l’actualisation avec un résultat partiel au lieu de boucler sans fin.
- **Les modifications de la liste de souhaits ne peuvent plus se perdre**, même si plusieurs changements arrivent exactement au même moment.

### Chiffres et finition
- **Le coût par heure est juste pour les courtes sessions** : les jeux joués moins d’une heure ne voient plus leur coût divisé par une heure complète — tes classements des meilleurs et des pires investissements sont de nouveau exacts.
- Associer un ami dont le compte Steam est aussi le tien crée maintenant sa fiche comme prévu.
- Dates tronquées en anglais corrigées (« Played today », pas « Ed today »), compteur de recherche, total de la rangée Favoris, et plusieurs pluriels et libellés dans les deux langues.
