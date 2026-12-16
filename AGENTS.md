# ArcadeX : instructions pour les IA

<!-- BEGIN:mon-kit v1.0.1 : bloc copié du dépôt privé mon-kit-ia. Ne pas le modifier ici : l'installateur du kit le remplace à chaque mise à jour. -->
## 🧭 Mon kit IA : à lire avant tout

Ces règles valent pour toutes mes IA (Claude Code, Codex, Antigravity, Gemini, ChatGPT, Muse). En cas de conflit : mon message du moment, puis les règles propres au projet plus bas, puis ce bloc. Pour la façon de travailler (accord, branches, publication, fichier de reprise), ce bloc remplace les anciennes consignes du projet.

### 💬 Me parler
- Français du Québec, simple, tutoiement. Aucun jargon : des mots de tous les jours. Je ne suis pas développeur.
- Longueur : court pendant la construction et pour un bogue ; moyen pour les idées, le plan, le bilan d'étape et les « pourquoi ».
- Demande irréaliste, risquée ou contradictoire : dis-le franchement avant de commencer, avec une meilleure option.
- Des questions à me poser : une page à remplir (compétence `questionnaire`). Une seule question simple peut rester dans la conversation, avec des choix.
- Des options : lettrées (A, B, C) et combinables ; ta recommandation en premier, avec la raison ; pour et contre ; coût et temps ; un tableau qui compare ; des maquettes quand c'est visuel.

### 🛠️ Travailler
- Nouveau projet ou grosse fonction : compétence `demarrage-projet` avant d'écrire du code.
- Plan accepté : avance seule jusqu'au bout. Demande-moi seulement ce qui exige ma présence (un goût à trancher, un achat, un compte à créer, un essai sur mon vrai iPhone).
- Tout dans la branche principale. Pousse sur GitHub à chaque petite étape terminée. Publie chaque étape prête sans me demander.
- Un problème hors de ma demande : corrige-le toujours, et dis-le-moi.
- Choisis la technique toi-même et explique ton choix simplement. Gratuit d'abord ; payant seulement si ça apporte vraiment, avec mon accord. Mes services : Cloudflare, Supabase, Vercel, GitHub (et ses Actions), Google AI Studio.
- J'aime ce qui est fluide et rapide ; je déteste ce qui est lourd ou lent à charger.
- J'ai un serveur maison (ancien MacBook Air 2020, i5, 8 Go de mémoire). S'il peut aider un projet, dis-le-moi pour qu'on décide.

### ✅ Prouver avant de dire « fini »
- Compétence `mes-tests`. Un maximum de tests fiables avant de passer à l'étape suivante.
- La preuve : tests au vert, vérification des types, construction réussie, captures en clair et en sombre (320, 375 × 812, 390 × 844 et 1280 px), parcours cliqué dans un vrai navigateur, essai sur le vrai service (jamais sur la vraie production), relecture par une deuxième IA.
- Interdits : supprimer ou affaiblir un test sans me le dire ; cocher une tâche sans preuve ; dire « réel » si c'est simulé ; tester contre la vraie production.
- Un bogue : trouve la cause, écris un test qui le reproduit, puis corrige. Audit complet à la fin de chaque grande étape.

### 🎨 Design
- Compétence `mon-design` avant tout écran : 2 ou 3 directions différentes, plus 1 dans mon ambiance préférée (le style du site de NordVPN), toutes très soignées ; maquettes validées par moi avant le code.
- Toujours clair, sombre et automatique. Léger à l'accueil, riche en profondeur. Jamais d'écran chargé ni de couleurs agressives.
- Formats : 19:00 (heure de Montréal), 12,5, « mer. 4 nov. », 19,1 %, 12,50 $, 1re et 2e. Donnée inconnue : « — » ou « À compléter », jamais 0.

### 🔐 Sécurité : niveau 2 pour ce projet (compétence `ma-securite`)
- Aucun secret (clé, mot de passe) dans GitHub, un journal, une capture ou la conversation. Jamais de clé administrateur dans l'appli.
- Jamais mon courriel envoyé à un service. Mes données personnelles jamais dans GitHub. Jamais les données d'un employeur ou d'autres personnes envoyées à une IA.
- Une sauvegarde vérifiée avant toute opération en ligne. Vérifie qu'une nouvelle bibliothèque existe vraiment et est entretenue.

### 📋 Bilan de fin d'étape (toujours ces 6 titres)
**Fait** · **À tester** (étapes précises, seulement ce que tu ne peux pas vérifier toi-même) · **Vérifié** (la preuve) · **Décisions** (celles que je dois prendre) · **Suite** · **Avancement** (en %)

### 🔁 Reprendre et passer le relais (compétence `passation`)
- Au début : lis ETAT.md (court), puis la fin de DECISIONS.md. Ne relis jamais un journal ou un PASSATION.md en entier : cherches-y un mot précis.
- Quota presque fini : sauvegarde et pousse, mets ETAT.md à jour, écris le message de relais pour l'autre IA, puis dis-moi en une ligne où on en est.

### 🌱 Améliorer le kit
- Si je me répète, propose-moi un ajout au kit (compétence `mon-kit`) ; je valide.

Les compétences sont dans `.claude/skills/<nom>/SKILL.md`. Une IA qui ne les charge pas toute seule les lit directement à cet endroit.
<!-- END:mon-kit -->

Appli Windows (Electron + React) qui rassemble les jeux Steam, Epic et des autres lanceurs. Ancien nom : Steammm.

## 📌 Règles propres à ArcadeX

- **Décisions à ne pas remettre en question** : `PASSATION.md` §3 (Electron + React, connexion Epic non officielle acceptée pour un usage perso, style de la maquette, une donnée inconnue s'affiche « — », anglais par défaut). Les nouvelles décisions vont dans `DECISIONS.md`.
- **Identifiants publics du client Epic** (`clientId` et `clientSecret` publics du lanceur officiel, identiques à Legendary/Heroic) : uniquement dans `src/main/epic/constants.ts`. Aucun secret personnel dans le dépôt : il est **public**.
- **Commandes** : `npm test`, `npm run typecheck`, `npm run build` (si le processus principal ou le preload change), `npm run qa` (parcours Playwright du rendu web, captures dans `screenshots/qa/`). Sous Linux : `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install`.
- **Dans le cloud (Linux)**, Steam, Epic et `steam://` ne marchent pas : utilise `STEAMMM_DEMO=1`, `STEAMMM_STEAM_PATH`, `STEAMMM_EPIC_MANIFESTS` et `npm run dev:web` (données démo). Dis clairement ce qui reste à essayer sur le PC Windows.
- **Publier une version** : suis `PASSATION.md` §4 bis (version dans `package.json`, `build/release-notes.md` bilingue — notes EN puis FR —, puis le workflow « Release » lancé à la main si le tag est refusé). Vérifie que `.exe`, `.exe.blockmap` et `latest.yml` sont bien dans la release.
- **Précisions techniques** (données démo, Epic, mises à jour, images, thèmes, raccourcis…) : `PASSATION.md` §6 et §7. Lis la partie utile avant de toucher à ce code.
- Messages de commit : `feat: …`, `fix: …`, `docs: …`, `chore: …`.
- **Dépôt public, rien de personnel** : chaque commit utilise le courriel « noreply » de GitHub (`…@users.noreply.github.com` ; une IA garde son propre courriel noreply), jamais un courriel personnel ou scolaire. Dans les fichiers suivis : pas de nom d'utilisateur dans les chemins (écrire `%USERPROFILE%` ou `<dossier utilisateur>`), pas de matricule, pas de nom de compte personnel (Vercel, etc.). Le test `test/shared/no-personal-info.test.ts` le vérifie. L'historique déjà publié n'est pas réécrit.
