---
name: mon-kit
description: À utiliser quand un projet n'a pas le kit IA (aucun bloc « Mon kit IA » dans AGENTS.md), quand on demande d'installer ou de mettre à jour le kit, ou quand le propriétaire se répète.
---

# Mon kit IA : installer, mettre à jour, améliorer

Le kit est le dépôt GitHub privé `mizou5532/mon-kit-ia`. Il contient le bloc commun (`noyau/bloc-agents.md`), les compétences (`competences/`), le profil complet du propriétaire (`PROFIL.md`) et l'installateur (`outils/installer.mjs`, Node 18 ou plus, aucune dépendance).

## Installer dans un projet

1. Obtenir le kit : dans le nuage (claude.ai), ajoute le dépôt `mizou5532/mon-kit-ia` à la séance ; sur un ordi, `git clone https://github.com/mizou5532/mon-kit-ia` dans un dossier à part.
2. Choisir le niveau de sécurité (1, 2 ou 3 : voir la compétence `ma-securite`) ; s'il n'est pas connu, propose-le dans le bilan.
3. Lancer, depuis le dossier du projet :
   `node <chemin-du-kit>/outils/installer.mjs . --niveau 2 --nom "Nom du projet"`
   Ajoute `--journal <chemin>` si le projet a déjà un journal ailleurs que `docs/JOURNAL.md`.
4. Lire ce que l'installateur a fait. Il ne touche jamais aux ETAT.md, DECISIONS.md ou journaux existants, ni aux autres compétences du projet.
5. Relire l'ancien AGENTS.md et l'ancien CLAUDE.md : enlever seulement les consignes de façon de travailler qui contredisent le bloc (accord avant de publier, une branche par étape, attendre « Oui, enregistre », lire PASSATION.md en entier). Garder toutes les règles techniques et de sécurité du projet.
6. S'il existe un gros PASSATION.md : recopier ce qui compte encore (règles du projet dans AGENTS.md, état dans ETAT.md, décisions clés dans DECISIONS.md), puis relancer avec `--geler-passation`.
7. `node <chemin-du-kit>/outils/installer.mjs . --verifier` doit dire « Tout est en ordre ».
8. Commit en français (« Kit IA v1.0.0 installé »), puis pousser.

## Installer sur un ordi (une seule fois par ordi)

`node outils/installer.mjs --global` (depuis le dossier du kit). Ça écrit le bloc dans `~/.claude/CLAUDE.md` et les compétences dans `~/.claude/skills/` ; aussi dans `~/.codex/AGENTS.md` et `~/.gemini/GEMINI.md` si Codex ou Gemini sont installés. Toute nouvelle séance sur cet ordi connaît alors ses règles, même dans un dossier vide.

## Mettre à jour

1. Modifier le kit (jamais le bloc directement dans un projet : il serait écrasé).
2. Monter la version dans `package.json` et décrire le changement dans `CHANGELOG.md`.
3. `npm test` dans le kit (tout doit passer), puis `npm run zips` pour refaire les fichiers de claude.ai.
4. Relancer l'installateur dans chaque projet actif (liste dans le README du kit), vérifier, pousser.

## Améliorer le kit quand le propriétaire se répète

Signes : il redonne une consigne déjà donnée dans un autre projet ou une autre séance ; il dit « je te l'ai déjà dit », « comme d'habitude », « toujours ».
1. Propose un ajout précis : le texte exact, et où il irait (bloc commun, une compétence, ou seulement ce projet).
2. Il valide. Sans sa validation, rien ne change dans le kit.
3. Fais la mise à jour ci-dessus.

Ne mets jamais dans le kit : un secret, son courriel, des données personnelles, le nom d'un projet privé (le kit est copié dans des dépôts publics), ni une règle propre à un seul projet (elle va dans l'AGENTS.md de ce projet, sous le bloc).
