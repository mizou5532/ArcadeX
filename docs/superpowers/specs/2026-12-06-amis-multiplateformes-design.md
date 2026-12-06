# Amis multi-plateformes — conception

Date : 2026-12-06. Demande de l'utilisateur : « me donner la possibilité d'associer les comptes de mes amis entre les différentes plateformes : si j'ai un ami sur Steam et sur un autre lanceur, je peux lire son profil pour avoir les statistiques ensemble ; réfléchis à comment bien l'intégrer, regarde ce que font les autres et inspire-toi ». L'utilisateur a demandé de procéder jusqu'à la publication : les choix ci-dessous sont les miens, notés comme tels.

## 1. Pourquoi

ArcadeX réunit déjà les jeux de 11 plateformes, mais les amis restent ceux de Steam. Un même ami joue à VALORANT sur Riot, à Overwatch sur Battle.net et à Forza sur Xbox : l'utilisateur veut le voir comme **une seule personne**, retrouver ses identifiants pour l'inviter, et comparer leurs jeux quelle que soit la plateforme.

## 2. Ce que font les autres (recherche du 2026-12-06)

- **GOG Galaxy 2.0** : « une seule liste d'amis » qui réunit les amis de toutes les plateformes branchées, avec leur statut.
- **Discord (Connexions)** : une personne relie ses comptes Steam, Xbox, PlayStation, Epic, Battle.net, Riot ; chacun s'affiche sur son profil. Les données de jeu Steam n'apparaissent que si le profil Steam est public.
- **Epic Games** : relier son compte Steam fait apparaître en suggestions les amis Steam qui ont aussi un compte Epic.
- **Exophase** : un profil qui cumule heures et succès de plusieurs plateformes, avec classements.
- **Steam** : « Jeux à jouer ensemble » (jeux en commun avec un ami) et comparaison des succès.

On en retient : **la personne d'abord, ses comptes ensuite** (Discord, GOG) ; des **suggestions** pour relier sans effort (Epic) ; une **comparaison « vous deux »** qui traverse les plateformes (Exophase, Steam) ; et l'honnêteté sur ce qui est lisible (profils privés).

## 3. Ce qui est lisible, plateforme par plateforme

| Plateforme | Identifiant | Lire son profil |
|---|---|---|
| Steam | SteamID (amis Steam) | Oui, dans l'appli (profil d'ami existant : jeux, heures, succès) |
| Riot Games | Riot ID `Pseudo#TAG` | Page publique VALORANT sur tracker.gg (`/valorant/profile/riot/Pseudo%23TAG/overview`) |
| Battle.net | BattleTag `Pseudo#1234` | Page de carrière Overwatch (`overwatch.blizzard.com/fr-fr/career/Pseudo-1234/`, si publique) |
| Epic Games, Xbox, Ubisoft, EA, GOG, Rockstar | pseudo | Pas de page publique fiable ni d'accès sans compte : l'identifiant se **copie** pour l'ajouter dans le lanceur |

Aucune de ces plateformes (hors Steam) n'offre d'accès libre aux jeux d'un ami : Riot interdit de distribuer une clé, Xbox exige une application Microsoft déclarée, Ubisoft, EA et Rockstar n'ont rien de public, et Rockstar a retiré les profils Social Club.

## 4. Approches envisagées

1. **Fiches d'amis reliées, données locales synchronisées (retenue).** Une « personne » regroupe ses comptes ; les comptes Steam gardent tout le profil existant ; les autres donnent un identifiant à copier et, quand elle existe, une page publique. Les statistiques « ensemble » croisent ce qu'on sait : ses jeux Steam avec **toute** la bibliothèque de l'utilisateur (même jeu sur une autre plateforme), les plateformes en commun et les jeux de l'utilisateur sur ces plateformes. Fiable, sans compte ni clé de plus, testable ici.
2. **Se connecter aux autres plateformes** (compte Microsoft pour Xbox, liste d'amis Epic, clés Riot…) pour importer amis et statistiques, à la GOG Galaxy. Plus riche, mais repose sur des accès non publics qui peuvent casser du jour au lendemain, impossibles à vérifier depuis le conteneur, et Riot l'interdit. Écartée pour cette version (piste pour plus tard : Xbox et Epic).
3. **Passer par des services tiers** (OpenXBL, API de tracker.gg, Exophase) : comptes et clés chez des tiers, quotas, données personnelles envoyées ailleurs. Écartée.

## 5. Conception retenue

### 5.1 Modèle

- Plateformes d'un compte d'ami : `steam`, `epic`, `xbox`, `riot`, `battlenet`, `ubisoft`, `ea`, `gog`, `rockstar` (les lanceurs du PC ; ni Amazon, sans fonction sociale, ni l'ajout manuel).
- `FriendAccount = { platform, id }` ; `LinkedFriend = { id: 'ami:<12 hex>', name, accounts, createdAt }`.
- Règles (mes choix, tolérants mais stricts sur la forme) :
  - nom de la personne : 1 à 40 caractères, espaces en trop retirés ;
  - Steam : SteamID64 (17 chiffres) ou identifiant d'ami de la démo ; **un seul compte Steam par personne** (il porte le profil riche) ;
  - Riot ID : `Pseudo#TAG`, pseudo 3 à 16 caractères (lettres de toutes langues, chiffres, espaces), tag 3 à 5 lettres ou chiffres ;
  - BattleTag : `Pseudo#1234`, pseudo 2 à 12 caractères sans espace, 4 à 6 chiffres ;
  - autres pseudos : 2 à 32 caractères, sans caractère de contrôle ;
  - un compte (plateforme + identifiant, sans tenir compte des majuscules) n'appartient qu'à une personne ; au plus 12 comptes par personne et 300 personnes ;
  - une personne sans aucun compte disparaît.
- Rangement : dans les données perso (`UserData.friendLinks`), donc **synchronisées PC ↔ Mac** par le dossier de synchro (éléments `friend:<id>`), comme les notes ou les collections. Mode démo : en mémoire, avec quelques liens d'exemple.

### 5.2 Où ça se voit

- **Profil d'un ami Steam** (`/friend/:steamId`) : carte **« Ses comptes »** (logo, plateforme, identifiant, « Copier », « Voir le profil » si une page existe, retrait) avec **« Associer un compte »** (plateforme + identifiant, aide sur le format, erreur en clair). Carte **« Ensemble »** : plateformes en commun et jeux à lancer ensemble sur ces plateformes. « Jeux en commun » compte aussi tes copies sur une autre plateforme (« toi sur GOG »).
- **Fiche d'un ami hors Steam** (`/ami/:id`) : nom, ses comptes (même carte), « Ensemble », et « C'est aussi un ami Steam ? » pour le relier à un ami Steam (les deux fiches n'en font plus qu'une).
- **Page Amis** (`/friends`) : bouton **« Ajouter un ami »** (nom + premier compte) ; section **« Sur d'autres plateformes »** (personnes sans Steam, avec les logos de leurs comptes) ; logos des autres comptes sur les cartes des amis Steam ; **« Même personne ? »** quand une fiche hors Steam porte le nom (ou le pseudo avant `#`) d'un ami Steam ; résumé **« Tes amis par plateforme »**. La page fonctionne même sans Steam configuré (seules les parties Steam attendent Steam).
- **Fiche d'un jeu hors Steam** : carte **« Tes amis sur <plateforme> »** — les personnes qui ont un compte sur la plateforme du jeu, avec leur identifiant à copier pour les inviter.

### 5.3 Statistiques « ensemble »

- **Jeux en commun toutes plateformes** : ses jeux Steam rapprochés de ta bibliothèque par l'AppID Steam, sinon par le titre normalisé (même règle que le regroupement des doublons). Seuls les jeux non masqués comptent ; une copie Steam passe avant une autre copie.
- **Plateformes en commun** : celles où tu as au moins un jeu (non masqué) et où il a un compte ; Steam compte s'il est ton ami Steam.
- **À lancer ensemble** : pour chaque plateforme en commun autre que Steam, tes jeux de cette plateforme, installés d'abord, puis les plus joués ; 8 au plus.
- Les comparaisons d'heures existantes restent sur Steam (ses heures ailleurs sont inconnues) et le disent.

### 5.4 Sécurité et robustesse

- Le processus principal revalide toute liste reçue (`cleanFriendLinks`) : rien n'est écrit sans être nettoyé ; une liste abîmée (fichier, synchro) perd seulement ses entrées invalides.
- Les liens « Voir le profil » sont fabriqués à partir d'identifiants validés, encodés, vers trois adresses fixes en `https` ; ils s'ouvrent dans le navigateur comme les autres liens de l'appli.
- Aucun appel réseau nouveau.

## 6. Non-buts

- Importer automatiquement les listes d'amis des autres plateformes, leurs présences ou leurs heures (approche 2).
- Discuter avec les amis, les inviter dans une partie.
- PlayStation et Nintendo (pas des lanceurs PC de l'appli) : piste pour plus tard.

## 7. Laissé au développeur

Mise en page fine des cartes, textes d'aide exacts, tri des listes (par nom, en `fr`).
