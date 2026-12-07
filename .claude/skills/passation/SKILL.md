---
name: passation
description: À utiliser au début d'une séance sur un projet existant, en fin d'étape, quand le quota d'IA approche de la fin, au changement d'IA, ou pour écrire ETAT.md, DECISIONS.md ou le journal.
---

# Passation : reprendre et passer le relais

Le propriétaire utilise plusieurs IA (Claude Code sur l'ordi et dans le nuage, Codex, Antigravity, Gemini, ChatGPT, Muse) et change d'IA quand un quota finit. Le travail doit pouvoir reprendre en 2 minutes, sans relire des pages d'historique.

## Les trois fichiers

| Fichier | Rôle | Règle |
|---|---|---|
| `ETAT.md` (racine) | Où on en est, la prochaine action | 30 lignes au plus. Lu par l'appli Atelier : respecter le format exact ci-dessous. |
| `DECISIONS.md` (racine) | Une ligne par décision | `- AAAA-MM-JJ — décision — pourquoi`. La plus récente en bas. Ne jamais effacer : ajouter une ligne qui remplace. |
| Journal (`docs/JOURNAL.md` ou le chemin noté dans `.claude/mon-kit.json`) | Le détail de chaque séance | On ajoute en bas. On ne le relit jamais en entier : `tail -n 60` ou une recherche d'un mot. |

`PASSATION.md` est une ancienne archive. S'il porte la bannière « Archive gelée », n'y cherche qu'un mot précis. S'il n'est pas gelé, ne le lis pas en entier non plus : lis ses titres, puis seulement les sections utiles.

## Format d'ETAT.md (lu par Atelier)

```markdown
---
projet: Nom du projet
statut: en cours
avancement: 45
derniere_etape: Ce qui vient d'être fini, en une phrase
prochaine_etape: La prochaine action précise, en une phrase
mis_a_jour: 2026-12-07 14:05
par: Claude Code (nuage)
liens:
  - Site: https://exemple.pages.dev
---

## En cours
(Vide quand aucune étape n'est en cours.)
```

- `statut` : `idée`, `en cours`, `en pause`, `terminé`, `abandonné` ou `remplacé`. Rien d'autre.
- `avancement` : nombre entier de 0 à 100, sans « % ». Retire la ligne si le plan ne permet pas de l'estimer ; n'invente jamais.
- `mis_a_jour` : `AAAA-MM-JJ HH:MM`, heure de Montréal, 24 h.
- `## En cours` : l'étape commencée et pas finie (fichiers touchés, ce qui reste). Vide entre deux étapes.
- Après une modification : `node <kit>/outils/installer.mjs . --verifier` si le kit est là, sinon relis l'en-tête à l'œil.

## Reprendre une séance

1. Lis `AGENTS.md` (le bloc du kit, puis les règles du projet).
2. Lis `ETAT.md`, puis les 15 dernières lignes de `DECISIONS.md`.
3. `git log --oneline -15` et `git status` : vérifie que rien n'est à moitié fait.
4. Si `## En cours` n'est pas vide, termine ou annule proprement cette étape avant toute autre chose.
5. Continue le plan. Ne relis pas le journal en entier.

## Fin d'une petite étape (à chaque fois)

1. Tests et preuves selon la compétence `mes-tests`.
2. Mets à jour `ETAT.md` (`derniere_etape`, `prochaine_etape`, `avancement`, `mis_a_jour`, `par`, `## En cours` vidé).
3. Ajoute les décisions prises dans `DECISIONS.md` et 2 à 5 lignes au journal.
4. Commit en français, clair (« Recherche : filtre par date ajouté »), puis pousse sur la branche principale.

## Quota presque fini ou changement d'IA

Dans cet ordre, sans attendre la dernière minute :

1. Tout sauvegarder et pousser (même une étape à moitié faite : décris-la dans `## En cours`).
2. Mettre `ETAT.md` à jour.
3. Écrire le message de relais ci-dessous, prêt à copier.
4. Dire au propriétaire, en une ligne : où on en est et ce qui reste.

### Message de relais (à remplir et à donner tel quel)

```text
Reprends le projet <nom> (dépôt GitHub <propriétaire/dépôt>, branche principale).
1. Lis AGENTS.md, puis ETAT.md, puis la fin de DECISIONS.md. Ne relis aucun journal ni PASSATION.md en entier.
2. Où on en est : <une phrase>.
3. Étape en cours : <ce qui est fait, ce qui reste, fichiers touchés> (ou « aucune »).
4. Prochaine action : <précise>.
5. Attention : <piège connu, test qui échoue, chose à ne pas toucher> (ou « rien »).
Suis le bloc « Mon kit IA » d'AGENTS.md : bilan en 6 titres, preuves avant de dire « fini ».
```

## Erreurs fréquentes

| Erreur | Correction |
|---|---|
| ETAT.md devient un roman | 30 lignes au plus ; le détail va au journal. |
| `avancement: 60 %` | `avancement: 60` (Atelier refuse le « % »). |
| Relire tout le journal ou PASSATION.md pour « avoir le contexte » | Lire ETAT.md et la fin de DECISIONS.md ; chercher un mot précis au besoin. |
| Pousser seulement à la fin de la séance | Pousser à chaque petite étape terminée. |
| Laisser `## En cours` rempli après avoir fini | Le vider : sinon la prochaine IA croit l'étape inachevée. |
