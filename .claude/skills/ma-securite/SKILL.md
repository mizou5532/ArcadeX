---
name: ma-securite
description: À utiliser quand on touche à une clé, une connexion, des données personnelles, une base en ligne, une mise en ligne, une suppression, une bibliothèque ou un envoi de données à une IA.
---

# Ma sécurité

Le propriétaire veut **le plus pratique possible**, sauf s'il demande plus de sécurité au début d'un projet. Les règles absolues ne se négocient jamais ; le reste se décide au cas par cas, selon le niveau du projet.

## Règles absolues (tous les projets)

1. Aucun secret (clé, mot de passe, jeton) dans GitHub, un journal, une capture d'écran ou la conversation. Les secrets vont dans les coffres prévus (`wrangler secret`, `.dev.vars` non suivi par Git, variables chiffrées de Vercel, Supabase ou GitHub).
2. Jamais le courriel du propriétaire envoyé à un service (ni dans une requête, ni dans un en-tête, ni dans une adresse web).
3. Une sauvegarde **vérifiée** avant toute opération en ligne (base de données, fichiers, configuration) : faire l'export, relire le nombre d'éléments, noter où il est rangé.
4. Les données personnelles du propriétaire jamais dans GitHub (ni dans les tests, ni dans les exemples).
5. Une nouvelle bibliothèque : vérifier qu'elle existe vraiment sous ce nom exact, qu'elle est entretenue (mise à jour depuis moins d'un an, utilisée, licence libre) et qu'il ne s'agit pas d'une imitation au nom voisin. Pas besoin de demander avant de l'ajouter.
6. Jamais de clé administrateur dans l'appli ou le navigateur (ex. la clé « service_role » de Supabase) : seulement côté serveur.
7. Ses données personnelles peuvent aller à une IA (Gemini ou autre). Jamais celles d'un employeur ni d'autres personnes.

## Mise en ligne, migration, suppression

Le propriétaire a choisi de ne plus donner son accord avant ces opérations. En échange, chacune suit ces règles :
- sauvegarde vérifiée juste avant (règle 3) ;
- la base en ligne est la référence : ne jamais l'écraser avec une copie locale ;
- migrations par ajout seulement (ajouter une colonne ou une table ; ne pas renommer ni effacer d'un coup) ;
- une suppression se fait seulement si la sauvegarde existe, et elle est listée dans le bilan ;
- toujours un moyen de revenir en arrière (version précédente gardée, procédure de restauration testée) ;
- tout est écrit dans le bilan de fin d'étape, section « Fait ».

## Les trois niveaux

| Niveau | Pour quoi | Exigences (chaque niveau ajoute aux précédents) |
|---|---|---|
| 1 | Sur mon appareil, pour moi seul | Règles absolues ; aucune donnée d'autres personnes. |
| 2 | En ligne, pour moi ou ma famille | Accès protégé avec le moins de connexions possible (une seule connexion mémorisée longtemps, par exemple Cloudflare Access ou une clé d'accès) ; chaque route de l'API vérifie l'accès ; sauvegardes automatiques et restauration essayée ; revue de sécurité des changements à chaque audit de grande étape. |
| 3 | Public ou données sensibles | Liste de contrôle OWASP ASVS niveau 2 ; tests d'autorisation (personne ne voit les données d'un autre) ; limites de requêtes ; journaux sans données personnelles ; obligations de la Loi 25 (Québec) vérifiées ; revue de sécurité avant chaque mise en ligne importante. |

Le niveau de chaque projet est aussi écrit dans son AGENTS.md. Nouveau projet : propose un niveau dans le document de conception, il valide.

## Connexions et accès

- Le moins de connexions possible : une connexion qui dure (30 jours ou plus) sur ses appareils, pas de mot de passe à retaper.
- Préférer ce qui protège sans rien demander : Cloudflare Access, clé d'accès (passkey), lien privé avec jeton pour un outil personnel.
- Une appli qui agit à sa place (envoyer un courriel, publier, payer) : seulement si le projet le prévoit, décidé au démarrage du projet.

## Erreurs fréquentes

| Erreur | Correction |
|---|---|
| Coller une clé dans la conversation « juste pour tester » | Demande au propriétaire de la mettre dans le coffre du service ; jamais dans la conversation. |
| Capture d'écran qui montre une clé ou un courriel | Masque-les avant de partager la capture. |
| `.dev.vars` ou `.env` ajouté par `git add -A` | Vérifie `.gitignore` avant le premier commit ; `installer.mjs --verifier` signale les secrets suivis par Git. |
| « Je restaure la base locale en ligne pour corriger » | Interdit : la base en ligne est la référence. Corrige par une migration par ajout. |
| Bibliothèque trouvée de mémoire | Vérifie son nom exact et sa date de dernière mise à jour sur le registre (`npm view <nom> time.modified`). |
