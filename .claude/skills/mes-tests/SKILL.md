---
name: mes-tests
description: À utiliser avant d'écrire ou de changer du code, avant de dire « fini » ou de cocher une tâche, quand un bogue est signalé, et à la fin de chaque grande étape (audit complet).
---

# Mes tests : un maximum de tests fiables, et la preuve avant « fini »

Le propriétaire déteste les bogues et ne peut pas lire le code. Son plus gros irritant : une IA qui dit « fini » alors que ça ne marche pas vraiment. Ici, « fini » veut dire : prouvé, avec des tests fiables, avant de passer à l'étape suivante.

## Quand écrire les tests (décision du kit)

- **Logique, calculs, données, API** : le test d'abord. Écris-le, regarde-le échouer, puis écris le code jusqu'au vert.
- **Bogue** : trouve la cause, écris un test qui reproduit le bogue (il doit échouer), corrige, le test passe. Jamais de correctif au hasard.
- **Écran** : écris le parcours cliqué en même temps que l'écran, avant de dire « fini ».

## Tester « en tant qu'ordi » et « en tant qu'humain »

**En tant qu'ordi** : tests unitaires de chaque fonction (cas normal, limites, erreurs, valeurs vides), tests de l'API (réponses, erreurs, accès refusé), vérification des types, construction, analyse de code.

**En tant qu'humain** : plusieurs parcours complets, dans de vrais navigateurs, comme une vraie personne :
- les parcours principaux du document de conception, du début à la fin ;
- au clavier seulement ; au doigt sur petit écran ;
- les erreurs humaines : double clic, retour arrière, recharger au milieu, faute de frappe, champ vide, texte très long, accents (é, à, ç, « »), copier-coller ;
- les conditions difficiles : réseau lent, hors ligne puis retour, service tiers en panne ;
- les réglages : clair, sombre, texte agrandi à 200 %, animations « Aucune ».

## La preuve exigée avant « fini »

| Preuve | Comment |
|---|---|
| Tests automatiques au vert | Donne le compte exact (ex. « 214 tests, 0 échec »). |
| Vérification des types | Sortie sans erreur. |
| Construction réussie | Sortie sans erreur ni avertissement nouveau. |
| Captures en clair et en sombre | 320, 375 × 812, 390 × 844 et 1280 px (et 1920 × 1080 pour une appli de télé). Regarde-les toi-même : texte coupé, chevauchement, contraste. |
| Parcours cliqué dans un vrai navigateur | Playwright avec Chromium, Firefox et WebKit (le moteur de Safari). |
| Essai sur le vrai service | La vraie API, le vrai Cloudflare ou Supabase, avec un compte ou des données d'essai, ou un déploiement d'aperçu. Jamais sur la vraie production ni sur les vraies données du propriétaire. |
| Relecture par une deuxième IA | Une autre IA (ou une nouvelle séance) relit les changements et cherche les bogues ; corrige ce qu'elle trouve. |

Écris le niveau exact atteint : **construit**, **vérifié sur l'ordi** ou **vérifié en ligne**. Jamais plus que ce qui a été fait.

## Les quatre interdits

1. Supprimer ou affaiblir un test sans le dire au propriétaire (et sans raison écrite dans DECISIONS.md).
2. Cocher une tâche sans preuve.
3. Dire « réel » ou « vérifié » si c'est simulé ou seulement imaginé.
4. Tester contre la vraie production.

## Des tests fiables

- Aucun « attendre 2 secondes » : attends un état visible (un texte, un bouton actif).
- Choisis les éléments comme un humain : par rôle et par texte (`getByRole`, `getByLabel`), pas par classe CSS.
- Chaque test prépare ses propres données et ne dépend pas de l'ordre des autres.
- Lance les parcours deux fois de suite (`--repeat-each=2`) avant de dire « fini » : un test qui passe une fois sur deux est un bogue à régler, pas à ignorer.

## Exemple : écrans et navigateurs du propriétaire (Playwright)

```ts
// playwright.config.ts : chaque parcours tourne dans 3 moteurs × 4 tailles.
import { defineConfig, devices } from "@playwright/test";

const tailles = { "320": { width: 320, height: 640 }, "iphone": { width: 375, height: 812 }, "iphone-recent": { width: 390, height: 844 }, "ordi": { width: 1280, height: 800 } };
const moteurs = { chromium: devices["Desktop Chrome"], firefox: devices["Desktop Firefox"], webkit: devices["Desktop Safari"] };

export default defineConfig({
  testDir: "tests/parcours",
  retries: 0, // un test instable doit échouer, pas être relancé en silence
  use: { baseURL: "http://localhost:5173", locale: "fr-CA", timezoneId: "America/Toronto" },
  projects: Object.entries(moteurs).flatMap(([moteur, appareil]) =>
    Object.entries(tailles).map(([nom, viewport]) => ({ name: `${moteur}-${nom}`, use: { ...appareil, viewport } })),
  ),
});
```

Pour les captures en sombre : `test.use({ colorScheme: "dark" })` dans un deuxième fichier, ou `page.emulateMedia({ colorScheme: "dark" })` avant la capture.

## Ce que le propriétaire teste lui-même

Seulement ce que tu ne peux pas vérifier : son vrai iPhone (Safari réel, installation sur l'écran d'accueil, notifications), sa télé, un compte qu'il est seul à avoir. Donne des étapes précises et numérotées dans « À tester », avec le résultat attendu à chaque étape.

## Audit complet (à la fin de chaque grande étape)

Fais tout, corrige tout ce que tu trouves, puis fais le bilan :
1. Toute la suite de tests, deux fois ; aucun test instable.
2. Sécurité selon le niveau du projet (compétence `ma-securite`), avec une revue de sécurité des changements.
3. Design : captures comparées aux maquettes validées ; textes coupés, chevauchements, contrastes.
4. Accessibilité : tout au clavier, focus visible, cibles de 44 px, contrastes (outil axe ou Lighthouse).
5. Rapidité : chargement léger ; sur le web, viser LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1 (seuils « bons » de Google, web.dev/articles/vitals).
6. Formats : heures, dates, montants, pourcentages, données inconnues (« — », jamais 0).
7. Coûts : plafonds d'IA respectés, rien de payant ajouté sans accord.
8. Données réelles : relis un échantillon tiré au hasard (ex. 25 éléments) et corrige les défauts.
9. ETAT.md, DECISIONS.md et journal à jour.

## Erreurs fréquentes

| Pensée | Réalité |
|---|---|
| « Ça devrait marcher. » | Sans preuve, ce n'est pas fini. Lance la vérification. |
| « Le test est trop strict, je l'assouplis. » | Interdit sans le dire. Corrige le code, ou explique pourquoi le test était faux. |
| « Je l'ai vérifié en simulation, c'est bon en ligne. » | Écris « vérifié sur l'ordi ». « En ligne » seulement après l'essai en ligne. |
| « Le parcours a échoué une fois, je relance. » | Un test instable est un bogue. Trouve pourquoi. |
| « Le propriétaire testera. » | Il ne teste que ce que tu ne peux pas vérifier. |
