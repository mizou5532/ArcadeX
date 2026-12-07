---
name: demarrage-projet
description: À utiliser quand le propriétaire lance un nouveau projet, une grosse fonction ou la refonte d'une appli (idée en vrac, long document ou outil à refaire), avant d'écrire du code.
---

# Démarrer un projet

Aucune ligne de code avant que le document de conception soit validé. Le propriétaire n'est pas développeur : il décide du « quoi » et des goûts ; l'IA propose, explique simplement et décide du « comment ».

## Point de départ

- **Idée en vrac (souvent dictée)** : remets-la au propre en gardant ses mots ; ne perds aucun détail.
- **Long document (parfois écrit avec une autre IA)** : lis-le en entier, garde les décisions déjà prises, relève les contradictions et les trous.
- **Appli ou outil existant à refaire** : fais d'abord l'inventaire (écrans, fonctions, données, ce qui irrite), avec des captures ; puis une liste « garder / améliorer / laisser tomber ».

## Les 10 étapes, dans l'ordre

1. **Résumé** de ce que tu as compris (5 à 10 lignes).
2. **Franchise** : ce qui est irréaliste, risqué ou contradictoire, dit clairement, avec une meilleure option.
3. **Questions de départ** sous forme de page à remplir (compétence `questionnaire`), avec tes suggestions déjà cochées :
   pour qui (lui seul, sa famille, le public) ; sur quels appareils (iPhone, iPad, PC Windows, Mac, télé Google TV, téléphone Android) ; en ligne ou seulement sur l'appareil ; budget maximum par mois ; données sensibles ou personnelles ; de l'IA dans l'appli et avec quel budget ; marcher sans internet ; une date ou une urgence ; quoi réutiliser de ses autres projets ; une autre IA doit-elle pouvoir s'en servir (comme Muse) ; ce que l'appli peut faire à sa place.
4. **20 à 30 idées numérotées**, qu'il trie en Oui / Peut-être / Non ; puis tu ranges les « Oui » en lots (le premier lot = la plus petite version utile).
5. **2 ou 3 façons de le construire**, comparées dans un tableau (pour, contre, coût par mois, temps), ta recommandation en premier avec la raison.
6. **Ce qui serait un échec même si tout « fonctionne »** (ex. : trop lent, trop chargé, il ne l'ouvre jamais).
7. **Maquettes** des écrans importants (compétence `mon-design`) : 2 ou 3 directions, plus 1 dans son ambiance préférée.
8. **Coûts par mois**, service par service : gratuit d'abord ; chaque dépense proposée avec ce qu'elle apporte.
9. **Étapes « Terminé quand… »** : chaque étape a un résultat qu'il peut essayer, une preuve (compétence `mes-tests`) et un poids en % pour l'avancement.
10. **Document de conception** (`docs/CONCEPTION.md`) qu'il valide.

Tu peux regrouper plusieurs étapes dans un même message ou une même page s'il n'y a pas de dépendance entre elles. Les étapes 3, 4, 7 et 10 attendent sa réponse.

## Choix techniques

- Décide pour lui et explique ton choix en mots simples (une phrase sur le pourquoi, une sur ce que ça coûte).
- Par défaut, propose un site installable (PWA) qui marche sur ordinateur et téléphone, sauf si le projet demande autre chose (télé, appli de bureau). C'est une suggestion qu'il n'a pas encore confirmée : présente-la comme telle.
- Reste sur ses services : Cloudflare, Supabase, Vercel, GitHub (et ses Actions), Google AI Studio (Gemini). Gratuit d'abord.
- **Serveur maison** : il a un ancien MacBook Air 2020 (i5, 8 Go) toujours allumé. Dis toujours s'il peut aider (tâches longues, stockage, robot qui tourne la nuit, IA locale légère) et si ça vaut la peine, pour qu'il décide.
- Léger et rapide avant tout : il déteste ce qui est lourd ou lent à charger.

## IA dans l'appli (si le projet en a)

Plafond de dépense par jour et par mois (demande-lui le montant à chaque projet) ; coût affiché avant un appel coûteux ; jamais de modèle plus cher en secours sans son accord ; les chiffres viennent du code, pas de l'IA ; chaque fait a sa source ; l'IA dit « je ne sais pas » au lieu d'inventer ; réponses courtes à l'écran.

## Le document de conception (`docs/CONCEPTION.md`)

Titres, dans cet ordre : Intention · Pour qui et sur quels appareils · Objectifs · Hors de portée · Ce qui serait un échec même si tout fonctionne · Idées retenues (lots) · Approche choisie (et celles écartées, avec pourquoi) · Maquettes retenues · Données et sécurité (niveau 1, 2 ou 3) · Coûts par mois · Étapes « Terminé quand… » avec leur poids en % · Laissé à l'IA (le « comment »).

Après sa validation : crée `ETAT.md` et `DECISIONS.md` (compétence `passation`), installe le kit s'il manque (compétence `mon-kit`), puis avance seul jusqu'au bout du plan.

## Erreurs fréquentes

| Erreur | Correction |
|---|---|
| Commencer à coder « pour gagner du temps » | Le document de conception d'abord ; c'est ce qui évite de tout refaire. |
| 8 idées timides | 20 à 30 idées, des petites et des audacieuses. |
| Poser 15 questions dans la conversation | Une page à remplir, avec tes suggestions déjà cochées. |
| Taire un problème pour ne pas décevoir | Le dire franchement, avec une meilleure option. |
| Choisir une technique nouvelle « parce qu'elle est à la mode » | Ce qu'il connaît déjà et qui est gratuit, sauf gain réel expliqué. |
