# Décisions : ArcadeX

Une ligne par décision, la plus récente en bas : `- AAAA-MM-JJ — décision — pourquoi`.
Ne jamais effacer une ligne : si une décision change, ajoute une nouvelle ligne qui la remplace.

- 2026-12-07 — Kit IA installé (v1.0.1) — mêmes règles et mêmes goûts dans tous mes projets.
- 2026-12-07 — Les décisions d'avant le kit restent valables : voir `PASSATION.md` §3 (archive gelée) — pour ne pas les perdre.
- 2026-12-07 — Nouvelle façon de travailler (kit IA) : tout dans `main`, publication de chaque étape prête sans demander, bilan en 6 titres — choix du propriétaire au questionnaire du 7 déc.
- 2026-12-07 — `PASSATION.md` gelé ; l'état va dans `ETAT.md`, la suite du journal dans `docs/JOURNAL.md` — un seul endroit à jour, plus rapide à lire.
- 2026-12-11 — Installeur Windows renommé `ArcadeX-Setup-X.Y.Z.exe` (n° 21 de l'audit) ; `appId`, `name` du paquet et `publish` gardés — `latest.yml` donne le nom du fichier aux applis installées, la mise à jour automatique continue.
- 2026-12-11 — Connexion Riot (amis Riot, parties et rang VALORANT) écartée du travail du 7 déc. : elle passait par l'accès local non officiel du Riot Client et les serveurs internes de VALORANT, ce que les conditions de Riot n'autorisent pas. Seule la connexion Xbox (fenêtre officielle Microsoft) est gardée ; elle reste inactive tant que l'identifiant d'appli Microsoft (`src/main/xbox/client-id.ts`) est vide.
- 2026-12-11 — ArcadeX n'envoie plus aucune commande à Steam sans un clic (fenêtre Steam qui apparaissait puis disparaissait, et vérification complète lancée toute seule). La vérification des fichiers d'un jeu passe par le bouton « Vérifier les fichiers du jeu (long) » ; surnoms Steam relus au plus toutes les 60 min, seulement si le contrôle direct est déjà connecté.
- 2026-12-11 — Vercel : réglage « Ignored Build Step » retiré ; l'aperçu web se construit de nouveau (protégé par la connexion Vercel, sauf domaine perso).
- 2026-12-18 — Connexion Xbox activée avec l'identifiant public de l'appli Microsoft de Playnite (`src/main/xbox/client-id.ts`, retour `https://login.live.com/oauth20_desktop.srf`) — choix du propriétaire : marche tout de suite, comme les identifiants publics d'Epic ; à remplacer s'il est bloqué un jour.
- 2026-12-18 — GOG : jeux possédés lus dans la base locale de GOG Galaxy (`galaxy-2.0.db`, copie lue avec `node:sqlite` intégré) plutôt qu'une connexion GOG de plus — aucune bibliothèque à ajouter, aucun mot de passe.
- 2026-12-18 — Epic : nouveau lanceur (2026) lu dans `%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl` en plus des anciennes fiches `.item` ; ses jeux sont mis à jour par le lanceur Epic (Legendary ne peut pas les lier sans fiche `.item`).
- 2026-12-19 — GOG sur Mac : base de Galaxy lue dans `/Users/Shared/GOG.com/Galaxy/Storage/galaxy-2.0.db`, jeux installés dans sa table `InstalledBaseProducts` (même chemin que Steam ROM Manager et d'autres outils) — le connecteur GOG ne marchait que sous Windows.
- 2026-12-20 — Page Amis : mise en page « Vitrine » choisie par le propriétaire (maquette 1 sur 4) avec les ajouts A à E (en ce moment, on joue à quoi ce soir, titres du moment, fil en images, anniversaires et courses serrées), plus la liste de tous les amis en bas dans une carte repliable. Tout vient des données Steam déjà relevées (aucun nouvel appel) ; Epic, Riot et les autres ne donnent pas l’activité des amis.
- 2026-12-20 — Boutique : option A (prix demandés à IsThereAnyDeal seulement à l'ouverture, rien de copié sur le PC, pas de relais en ligne) et mise en page « Vitrine » (maquette 2 sur 4, `docs/design/boutique/maquettes.html`) — choix du propriétaire : le plus simple et agréable, léger et rapide.
- 2026-12-20 — Boutique : la clé IsThereAnyDeal est celle de l'utilisateur, collée dans les réglages et gardée avec les autres secrets (comme SteamGridDB) ; jamais dans le dépôt public. Sans clé : repli sur Steam (recherche, prix, soldes) et gratuits Epic.
