---
name: questionnaire
description: À utiliser quand il faut poser plus d'une ou deux questions au propriétaire, lui faire choisir entre des options ou recueillir ses goûts (démarrage, choix de design, tri d'idées).
---

# Questionnaire : une page à remplir

Le propriétaire veut ses questions « comme ce questionnaire » : une page avec du contexte, des choix déjà cochés quand on devine sa réponse, une case de commentaire, l'enregistrement automatique et un bouton qui copie tout. Une seule question simple peut rester dans la conversation, avec des choix.

## Comment faire

1. Copie `modele.html` (dans le dossier de cette compétence). Ne touche qu'au bloc marqué « À REMPLIR » : `CONFIG` puis `S`.
2. `CONFIG` : `titre`, `intro` (une ou deux phrases), `cle` unique (ex. `monprojet-demarrage-v1`) pour que deux questionnaires ne se mélangent pas.
3. `S` : les sections et leurs questions (format ci-dessous).
4. Ouvre la page dans un navigateur et vérifie : aucune erreur, une réponse se coche, « Voir le texte » donne la bonne réponse.
5. Donne-la : en page publiée (un artefact sur claude.ai si l'outil est là), sinon en fichier HTML envoyé, ou rangé dans `docs/questionnaires/` du projet.
6. Quand il colle ses réponses : résume ce que tu en retiens, note les décisions dans `DECISIONS.md`, puis continue.

## Le format d'une question

```js
{id:"approche", k:"one", t:"Quelle façon de le construire ?",
 c:"Le contexte : pourquoi on pose la question, les pour et les contre, le coût et le temps.",
 vl:"Dans ton message :", v:"ce que tu sais déjà de sa réponse, avec sa source.",
 o:["A. Site installable (recommandé)","B. Appli de bureau","C. Les deux"],
 s:0, src:"r", autre:1}
```

| Champ | Rôle |
|---|---|
| `k` | `one` (un choix), `many` (plusieurs ; `max` pour limiter), `grid` (`rows` × `cols`), `text` (réponse libre ; `ph` pour le texte d'aide) |
| `s` | Ta suggestion, cochée en pointillé : un index pour `one`, une liste pour `many`, `{rangée: colonne}` pour `grid`. Omets-la si tu ne sais pas. |
| `src` | D'où vient la suggestion : `d` (ses dépôts), `r` (ta recommandation), `m` (son message). |
| `autre:1` | Ajoute « Autre » avec une case à remplir. |
| `chips` | Des réponses toutes faites à toucher pour une question `text`. |

Chaque question reçoit d'office une case de commentaire et un bouton « Décide pour moi ».

## Les règles de ses options

- Lettrées (A, B, C) et combinables quand ça a du sens.
- Ta recommandation en premier, marquée « (recommandé) », la raison dans le contexte.
- Les pour et les contre, le coût par mois et le temps, dans le contexte de la question (ou un tableau dans `c`).
- Pour un choix visuel, mets les maquettes ou des images à côté (lien ou image dans le contexte).
- Des mots de tous les jours ; 5 à 25 questions par page ; les plus importantes en premier.

## Erreurs fréquentes

| Erreur | Correction |
|---|---|
| 12 questions en vrac dans la conversation | Une page à remplir. |
| Une question sans contexte | Toujours `c` : pourquoi on demande, ce que ça change. |
| Aucune suggestion cochée alors que la réponse est probable | Coche-la (`s`, `src`) : il confirme en un toucher. |
| Même `cle` que le questionnaire précédent | Les réponses se mélangent : une `cle` neuve par questionnaire. |
