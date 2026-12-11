# Conception — Se connecter à Xbox et à Riot (Valorant)

Date : 2026-12-07. Demandé par l'utilisateur : « pour les plateformes ajoutées, par exemple Xbox ou Valorant, j'aimerais pouvoir me connecter à mon compte, pour avoir combien de temps j'ai joué, voir mes amis, combien de temps eux ont joué ; récolter le maximum d'informations. Là c'est un peu vide, je m'attendais à plus. »

## 1. Intention

Aujourd'hui, hors Steam et Epic, ArcadeX ne fait que **repérer les jeux installés** (fichiers des lanceurs, connecteurs de la 0.3.62) : pas d'heures réelles, pas d'amis. L'utilisateur veut que ses plateformes « vivent » dans l'appli comme Steam : ses heures, ses succès, ses amis, qui est en ligne, et les heures de ses amis quand c'est possible.

Choix de l'utilisateur (conversation du 2026-12-07) :
- **Xbox et Riot** d'abord (eux et leurs amis y jouent). Pas Battle.net (Blizzard n'expose ni amis ni heures), **pas League of Legends** (personne n'y joue).
- **Riot en mode prudent (option A)** : pour ses amis, seulement leur **rang Valorant** (déjà présent dans l'info « en ligne », aucune requête en plus) ; **pas** l'historique de parties de ses amis.
- Propositions Xbox validées telles quelles (« oui go ») : §4.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
1. Xbox : se connecter avec la fenêtre officielle Microsoft ; tous les jeux joués sur le compte (PC et console) dans la bibliothèque avec heures, succès / gamerscore, dernière partie ; amis Xbox avec présence ; jeux et heures d'un ami Xbox quand sa confidentialité le permet.
2. Riot : sans rien saisir, grâce au Riot Client ouvert ; amis Riot avec présence (Valorant : mode, carte, score, rang) ; pour soi sur Valorant : rang actuel et meilleur rang, dernières parties détaillées, historique qui grandit, temps passé en partie.
3. Tout ça **relié aux fiches d'amis** existantes (gamertag, Riot ID) et compté dans les stats et les classements.
4. Anglais et français (tout texte par `t()`), mode démo et aperçu web avec des données d'exemple.

**Non-objectifs (cette fois)**
- League of Legends, Battle.net, Ubisoft, EA, GOG.
- Historique Valorant des amis (option B refusée).
- Liste détaillée des succès Xbox d'un jeu (on a le résumé : x / y, gamerscore).
- Écrire quoi que ce soit chez Xbox ou Riot : pas de message, d'invitation, de changement de statut.

**Anti-objectifs (échec même si « ça marche »)**
- Tout ce qui pourrait faire bannir un compte : aucun accès au processus du jeu, à Vanguard ou à la mémoire ; aucune modification de présence ; lecture seule ; peu de requêtes.
- ArcadeX voit le mot de passe Microsoft, ou les données passent par un service tiers.
- Un échec Xbox ou Riot qui casse la bibliothèque, la page Amis ou le démarrage.

## 3. Contraintes

- Electron + React, processus principal pour tout accès réseau (comme Steam / Epic) ; secrets dans `secrets.bin` chiffré (`Secrets` de `src/main/storage.ts`).
- **Xbox exige un identifiant d'appli Microsoft** (« inscription d'appli » Azure, gratuite). Il est **public** (pas de secret : client public avec PKCE) et vit dans le code (`src/main/xbox/client-id.ts`, une constante) : l'utilisateur l'enregistre une fois, ses amis n'ont rien à faire. Tant qu'il est vide, la carte Xbox dit « Connexion Xbox pas encore activée dans cette version » et le reste fonctionne.
- **Riot n'ouvre pas son accès officiel à Valorant aux applis personnelles** : accès local non officiel au Riot Client (lockfile), puis serveurs Valorant avec le jeton de session du client. Lecture seule, cadence basse.
- Aucun nouveau service tiers (ni OpenXBL, ni Henrik, ni valorant-api.com).
- Rien de vérifiable ici sur un vrai compte : tout est construit sur des réponses enregistrées (fixtures) et des faux serveurs ; l'utilisateur vérifie sur son PC (§9).

## 4. Approches envisagées

| | Retenue | Écartée |
|---|---|---|
| Xbox | **OAuth officiel Microsoft** (code + PKCE dans une fenêtre dédiée, comme la connexion Epic) puis API Xbox Live (`user.auth` → `XSTS` → en-tête `XBL3.0`) | OpenXBL (service tiers, clé, 150 requêtes / h, données chez un tiers) ; lire les fichiers locaux de l'appli Xbox (ni heures ni amis) |
| Riot | **API locale du Riot Client** (lockfile : amis, présence, jeton) + serveurs Valorant `pd.<shard>.a.pvp.net` pour **son propre** compte | Clé développeur Riot (refusée aux applis perso pour Valorant) ; API Henrik (tierce, clé, limitée, tout aussi non officielle) |

## 5. Xbox — ce qui est décidé

### 5.1 Connexion
- Réglages › Autres plateformes › Xbox : **« Se connecter »** → fenêtre Microsoft (`BrowserWindow` séparée, comme `captureEpicCode` dans `ipc.ts`) ; la redirection vers `http://localhost/...` est interceptée (pas de serveur local). Portées : connexion Xbox Live + accès hors ligne (jeton de renouvellement).
- Garde dans `Secrets.xbox` : jeton de renouvellement, `xuid`, gamertag, image. Les jetons Xbox courts (XSTS) restent en mémoire jusqu'à expiration.
- **« Se déconnecter »** efface `Secrets.xbox`, les caches Xbox et retire les données Xbox de la bibliothèque (les jeux installés détectés localement restent, comme avant).
- Jeton refusé → bandeau / erreur « Reconnecte-toi à Xbox » (même mécanique que `epicExpired`).

### 5.2 Ta bibliothèque
- Source : historique des titres du compte (titlehub, décorations succès / image / détail) + **minutes jouées** (userstats `MinutesPlayed`, par lots).
- **Fusion avec les jeux Xbox détectés sur le PC** : même jeu si le nom de famille du paquet (PFN) commence par l'identité du paquet local (`xbox:<identité>`). Sinon nouveau jeu `xbox:t<titleId>`, non installé.
- Jeux joués seulement sur console : gardés, marqués `console: true`, petite mention « Console » sur la jaquette / fiche ; « Jouer » indisponible (« Ce jeu a été joué sur console »).
- **Exclus** : titres sans PFN et sans appareil console (ce sont les jeux non-Xbox, Steam par exemple, que la Game Bar note toute seule) — sinon doublons avec Steam.
- Un jeu possédé à la fois sur Steam et sur Xbox / Game Pass reste deux jeux, réunis sur une jaquette par le regroupement des versions existant (`canonicalGameKey`), comme aujourd'hui.
- **Heures : celles de Xbox remplacent le chronomètre d'ArcadeX** pour ces jeux (validé). Le chronomètre reste pour un jeu sans minutes Xbox. Dernière partie = la plus récente des deux.
- Succès : `achievements = { unlocked, total }` + gamerscore x / y affiché sur la fiche.
- Mis à jour à chaque actualisation de la bibliothèque, et au plus une fois toutes les 15 min.

### 5.3 Tes amis Xbox
- Liste d'amis + présence (en ligne, jeu en cours, texte de présence), relue toutes les 2 min quand l'appli est visible (cadence des amis Steam), sinon toutes les 10 min.
- Page **Amis** : section / onglet « Xbox » avec les mêmes cartes que Steam (avatar, statut, jeu en cours) ; les cartes « Tes amis par plateforme » comptent les amis Xbox.
- **Profil d'un ami Xbox** : nouvelle route `/xbox/:xuid` (même gabarit que le profil Steam : en-tête, « Ses comptes », « Ensemble », ses jeux avec heures et succès, jeux en commun). Si sa confidentialité bloque : « Ses jeux sont privés sur Xbox. »
- **Fiches** : un ami Xbox dont le gamertag est dans une fiche (compte `xbox`, comparaison sans casse ni espaces, suffixe `#123` compris) y est relié ; la fiche (`/ami/:id`) montre alors son activité Xbox, et le profil Steam d'une personne reliée montre aussi ses heures Xbox. Un ami Xbox sans fiche : bouton « Créer sa fiche » (même logique que « Renommer » d'un ami Steam).
- **Classements** de la page Amis (total d'heures, jeux possédés) : par **personne** — Steam + Xbox additionnés quand les deux comptes sont dans la même fiche ; « heures sur 2 semaines » reste Steam seul (Xbox ne donne pas ce découpage).

### 5.4 Stats
- Heures Xbox dans les totaux, le temps par plateforme, le calendrier (au jour de la dernière partie quand on n'a que le total — comme les autres totaux importés), le récap de l'année et les badges.

## 6. Riot — ce qui est décidé

### 6.1 Accès
- Lockfile du Riot Client (Windows `%LOCALAPPDATA%\Riot Games\Riot Client\Config\lockfile`, Mac équivalent sous `~/Library/Application Support/Riot Games/Riot Client/Config/`) → port + mot de passe local ; requêtes vers `https://127.0.0.1:<port>` avec authentification basique `riot:<mot de passe>`. Le certificat local auto-signé n'est accepté **que** pour 127.0.0.1 et ce port. Le mot de passe local n'est jamais enregistré.
- Rien dans les Réglages à part un état : « Riot Client ouvert — connecté en tant que Pseudo#TAG » / « Ouvre le Riot Client pour mettre à jour tes infos Riot » et un interrupteur « Lire mes infos Riot » (activé par défaut ; coupé = aucune requête).
- Lu toutes les 2 min quand le Riot Client tourne (amis, présence) ; serveurs Valorant : au démarrage, à la fin d'une session Valorant détectée, et au plus toutes les 10 min.

### 6.2 Amis Riot
- `/chat/v4/friends` + `/chat/v4/presences` ; le champ privé (base64) de la présence Valorant donne mode, carte, score, état de la partie, **rang** (`competitiveTier`) → nom de rang traduit.
- Page Amis : section « Riot », mêmes cartes ; reliés aux fiches par Riot ID (`Pseudo#TAG`, sans casse) ; « Créer sa fiche » pour un ami sans fiche. Pas de profil Riot séparé : l'info vit sur sa fiche (statut, rang, jeu en cours).

### 6.3 Toi sur Valorant
- Jeton du client (`/entitlements/v1/token`), version du client et région / shard lus localement (pas de service tiers).
- `match-history` (ton PUUID) → pour chaque **nouvelle** partie, `match-details` une seule fois ; gardées dans `cache/valorant-<puuid>.json` (2 000 parties au plus, les plus anciennes retirées). Un autre compte Riot = un autre fichier.
- `mmr` → rang actuel, meilleur rang (saisons), points de classement.
- Carte **« Valorant »** sur la fiche du jeu `riot:valorant` (et résumé sur la page Stats) : rang + meilleur rang, dernières parties (date, mode, carte, agent, victoire / défaite / égalité, score, K/D/A, durée), taux de victoire et K/D sur les parties connues, agents les plus joués, **temps en partie** (somme des durées, « sur N parties connues depuis le <date> »).
- **Heures de la bibliothèque pour Valorant : le maximum entre le chronomètre et le temps en partie connu.** (Décision de conception : au début l'historique ne contient que les parties récentes, la somme serait plus petite que le chronomètre ; le temps en partie est montré à part sur la carte.)

## 7. Communs

- **Cartes « Autres plateformes » des Réglages** : Xbox (connecté en tant que, Se connecter / Se déconnecter, dernière mise à jour, erreur en clair), Riot (état du client, interrupteur).
- **Démo / aperçu web** : compte Xbox d'exemple (gamertag, ~8 jeux dont 2 console, minutes, succès), 4 amis Xbox (dont un au profil privé), 4 amis Riot (rangs variés, un en partie), 30 parties Valorant d'exemple. Les fiches d'exemple existantes (Karim : Riot ID `Karim#EUW` ; un ami avec gamertag) se relient.
- **Erreurs** : chaque source échoue seule, garde ses dernières données, message en clair ; jamais de blocage du démarrage.
- **Synchro PC ↔ Mac** : rien de nouveau dans le fichier de synchro (les données de compte restent par machine ; les fiches, déjà synchronisées, portent les gamertags / Riot ID).
- **Rapport de diagnostic** : état Xbox / Riot sans jeton ni identifiant.

## 8. Laissé au constructeur

- Point de connexion Microsoft exact compatible avec un identifiant Azure « comptes Microsoft personnels » et les portées Xbox Live (celui des bibliothèques connues, ex. xbox-webapi-python), et les en-têtes de contrat des services Xbox.
- En-têtes exigés par les serveurs Valorant (plateforme, version du client) et façon locale de lire version / shard.
- Découpage des fichiers (`src/main/xbox/`, `src/main/riot/`), forme exacte des types partagés, découpage de la page Amis (sections ou onglets) tant que §5.3 / §6.2 sont tenus.
- Images de rang Valorant : pastilles dessinées dans l'appli (couleur + nom), pas d'images téléchargées.

## 9. À faire par l'utilisateur / à vérifier sur son PC

1. **Une fois** : créer l'inscription d'appli Microsoft (guide pas à pas fourni dans `docs/xbox-inscription.md` : portail Azure › Inscriptions d'applications › Nouvelle, « Comptes Microsoft personnels uniquement », plateforme « Applications mobiles et de bureau » avec l'URI `http://localhost`, autoriser les flux clients publics) et donner l'**ID d'application** (public) à intégrer.
2. Vérifier : connexion Xbox, jeux PC + console, heures, amis et profil d'un ami (confidentialité), Riot Client ouvert → amis Riot, rang, parties Valorant.
