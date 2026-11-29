# Activité, classements et amis dans la bibliothèque — conception

Date : 2026-11-29 · Version de départ : 0.3.47.
Fait suite à `2026-11-29-friends-design.md` et `2026-11-29-friend-profile-design.md`.

L'utilisateur a choisi trois idées et confié tout le « comment » (« fais-les tous, non-stop »).
Toujours par curiosité : rien d'actif (pas de notifications, pas de messages).

## 1. Ce qui est construit

1. **Fil d'activité « Activité de tes amis ».**
   - Événements datés :
     - « X a ajouté Y à sa bibliothèque » ;
     - « X a lancé Y pour la première fois » ;
     - « X a joué 5 h à Y » : sessions repérées entre deux relevés quotidiens, ≥ 2 h.
   - Résumé des 2 dernières semaines par ami : « X : 12 h, surtout Elden Ring ».
   - Les succès débloqués ne sont **pas** suivis : il faudrait un appel par jeu et par ami (non-objectif).
2. **Classements entre amis**, l'utilisateur inclus (« Toi ») :
   - heures sur 2 semaines ;
   - heures totales ;
   - jeux possédés ;
   - jeux lancés ;
   - affinité avec toi (Jaccard, l'utilisateur exclu de ce classement).
   - Podium (3 premiers) + liste.
3. **Bibliothèque** :
   - filtre « Joué par tes amis » (au moins un ami y a joué) ;
   - tri « Populaire chez tes amis » (nombre d'amis qui y ont joué, puis leurs heures cumulées) ;
   - sur les jaquettes des jeux Steam, jusqu'à 3 mini-avatars d'amis qui y ont joué, puis « +N ».

## 2. Où

- **Page `/friends` « Tes amis »**, dans cet ordre :
  - les classements ;
  - le fil d'activité ;
  - la grille de tous les amis (carte : avatar, statut, heures 2 semaines, lien vers le profil).
- **Accès :**
  - pastille « Amis » dans la navigation (à côté de Stats) ;
  - entrée « Amis » dans la colonne Brume ;
  - lien « Tout voir » en bas de la liste Amis de la barre du haut.
- **Accueil** : rangée « Activité de tes amis » (6 derniers événements), masquée s'il n'y en a pas ou si les amis sont désactivés.

## 3. Données (processus principal, `FriendsService`)

- **Boucle quotidienne** (déjà un ami à la fois, toutes les 2 s) :
  - elle relit aussi `GetRecentlyPlayedGames` (un appel de plus par ami et par jour) ;
  - le résultat est gardé dans le cache `friends.json` (`recent`).
- **Historique** `cache/friends-history.json` : `{ v: 1, steamId, last: { ami: { appId: minutes } }, events: [...] }`.
  - Un ami vu pour la première fois sert de point de départ, sans événement.
  - On garde 300 événements au plus, sur 60 jours.
  - Il est vidé quand le compte Steam change.
- **Nouvel appel `getFriendsOverview()`**, qui renvoie :
  - pour chaque ami : présence, `games: [appId, minutes][] | 'private' | null`, `recent` ;
  - les événements, triés du plus récent au plus ancien.
- Le rendu calcule les classements, l'index « jeu → amis » et le fil, en logique pure (`src/shared/friends-hub.ts`).
- **Mode démo** : aperçu factice cohérent avec les profils démo, avec une dizaine d'événements.

## 4. Choix (tous ceux de Claude)

- Le seuil de « session notable » est fixé à 2 h entre deux relevés.
- Les jeux Epic ne sont pas concernés : les amis sont uniquement Steam.
- Les avatars sur les jaquettes ne s'affichent qu'en grille et pour les jeux joués (> 0 min) par un ami.
- Le filtre et le tri sont des réglages de la bibliothèque comme les autres : enregistrés et pris en compte dans les vues.
- Quand les amis sont désactivés, le filtre et le tri sont sans effet, et la rangée de l'Accueil, la pastille et la page affichent « Amis désactivés ».
