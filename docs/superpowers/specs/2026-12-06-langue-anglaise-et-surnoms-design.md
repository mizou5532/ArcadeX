# ArcadeX en anglais (langue par défaut) + surnoms des amis — conception

Date : 2026-12-06. Demandé par l'utilisateur après la 0.3.62.

## 1. Pourquoi

Un ami de l'utilisateur a installé ArcadeX et son premier réflexe a été de demander l'anglais. L'appli
est entièrement en français. L'utilisateur, lui, est indifférent à la langue. But : que ses amis non
francophones puissent tout utiliser et tout comprendre, de l'installation à la pastille de mise à jour.

Deuxième demande : retrouver dans ArcadeX les surnoms donnés aux amis sur les autres plateformes
(exemple cité : les surnoms Steam).

## 2. Objectifs

1. Toute l'interface existe en **anglais** et en **français** : écrans, menus de la zone de
   notification, notifications Windows/Mac, boîtes de dialogue, messages d'erreur, toasts.
2. **L'anglais est la langue par défaut** (choix A de l'utilisateur) : premier lancement en anglais,
   y compris pour les installations existantes qui n'ont jamais choisi de langue (l'utilisateur
   lui-même passera en anglais à la mise à jour ; c'est accepté).
3. **Changer de langue** dans les Réglages, effet immédiat, sans redémarrer. L'entrée s'appelle
   « Language / Langue » dans les deux langues pour qu'on la trouve sans lire la langue affichée.
4. Dates, nombres, durées, pluriels et tris suivent la langue choisie.
5. Le contenu récupéré en ligne qui dépend d'une langue (descriptions et genres Steam, succès,
   catalogue Epic) suit la langue choisie pour les nouvelles lectures.
6. Ce que voient les amis hors de l'appli est lisible en anglais : notes de version (pastille
   « New version » et page de la release) et instructions d'installation sur GitHub.
7. **Surnoms** : les surnoms Steam s'affichent partout où un ami Steam apparaît, quand ArcadeX peut
   les lire ; chaque fiche d'ami peut être **renommée** à la main (le surnom pour toutes les
   plateformes).

## 3. Non-objectifs

- D'autres langues que l'anglais et le français (la structure le permettra plus tard).
- Traduire les noms de jeux, les textes écrits par l'utilisateur (collections, fiches) ou les
  actualités des jeux telles que publiées.
- Lire les surnoms des autres plateformes (Epic, Xbox, Riot, Battle.net, Ubisoft, EA, GOG, Rockstar) :
  aucune n'offre d'accès public à la liste d'amis ni aux surnoms (même raison que dans la conception
  des amis multi-plateformes, §6).
- Changer le pays des prix (dollars canadiens) : c'est un réglage de région, pas de langue.

## 4. Anti-objectifs (échec même si « ça marche »)

- Une phrase restée en français dans l'interface anglaise (ou l'inverse) visible en usage normal.
- Un mélange de langues dans un même écran après un changement de langue.
- Un texte anglais qui déborde de son bouton (l'anglais est souvent plus court, mais pas toujours).
- Perdre ou casser des données en changeant de langue.
- Un surnom qui remplace le vrai pseudo au point qu'on ne reconnaît plus l'ami sur Steam.

## 5. Ce qui existe aujourd'hui

- Aucun système de traduction : le français est écrit dans le code (≈ 1 100 lignes de texte dans
  87 fichiers d'écran ; une vingtaine de fichiers du processus principal ; une soixantaine
  d'appels de mise en forme en `fr-FR`).
- Réglages propres à l'ordinateur : `SystemPrefs` (`system-prefs.json`), non synchronisés.
- Les erreurs du processus principal sont tantôt des codes (`steam-game-running`, `invalid-code`)
  traduits par l'interface, tantôt des phrases françaises.
- Contenu en ligne demandé en français : `l: 'french'` (Steam), `language: 'french'`, `locale: 'fr'`
  (Epic).
- Notes de version : `build/release-notes.md` → release GitHub et `latest.yml` ; l'appli en affiche
  les 300 premiers caractères dans la pastille.
- Amis Steam : liste par l'API Web de Steam (sans surnoms). « Contrôle direct Steam » (pont CEF vers
  le client Steam, `src/main/steam/cef-bridge.ts`) existe déjà, en option.
- Fiches d'amis : `LinkedFriend { id, name, accounts, createdAt }`, synchronisées PC ↔ Mac.
- 1 083 tests, dont beaucoup cherchent des textes français.

## 6. Approches envisagées (langue)

| Approche | Pour | Contre |
|---|---|---|
| **A. Dictionnaires typés maison** (retenue) | Aucune dépendance ; une clé manquante dans une langue = erreur de compilation ; partagé entre interface et processus principal | Pluriels et formats à écrire nous-mêmes (avec `Intl`, peu de code) |
| B. Bibliothèque i18next / react-i18next | Standard, pluriels intégrés | Dépendance de plus ; clés en chaînes non vérifiées par défaut ; fichiers JSON séparés du code |
| C. Deux versions de l'appli | — | Double maintenance, aucun changement à chaud : écarté |

Choix A : décision de l'IA (l'utilisateur a laissé le « comment »).

## 7. Conception — langue

### 7.1 Module partagé `src/shared/i18n/`
- `en.ts` : objet de messages, source de vérité des clés, regroupé par écran
  (`library.empty.title`, `friends.add.button`…).
- `fr.ts` : même forme, contrôlée par `satisfies Messages` (type dérivé de `en`) : toute clé
  manquante ou en trop casse `npm run typecheck`.
- Messages paramétrés : fonctions typées (`(p: { name: string }) => …`) plutôt que gabarits en
  chaîne, donc paramètres vérifiés à la compilation ; pluriels par `Intl.PluralRules`.
- `t(lang)` renvoie le dictionnaire ; helpers de mise en forme par langue : date, date relative,
  nombre, taille (Go/GB), durée (« 3 h 05 » / « 3h 05m »), tri (`localeCompare`).
- `type Language = 'en' | 'fr'`, `DEFAULT_LANGUAGE = 'en'`.

### 7.2 Réglage
- `SystemPrefs.language?: Language` ; absent = `'en'`. Propre à chaque ordinateur.
- Réglages › en tête : « Language / Langue » avec English / Français.
- Aperçu web (démo) : `localStorage['steammm.language']`.

### 7.3 Interface
- Contexte React `LanguageProvider` alimenté par les réglages système ; hook `useT()` →
  `{ t, lang, fmt }`. Changer la langue rend tout l'arbre à nouveau ; `<html lang>` suit.
- Tous les textes visibles, `aria-label`, `title`, textes alternatifs et messages d'erreur passent
  par le dictionnaire.

### 7.4 Processus principal
- Lit la langue dans `SystemPrefs` ; reconstruit le menu de la zone de notification et le menu de
  l'appli quand elle change.
- Notifications, boîtes de dialogue, toasts : dans la langue du moment où ils sont créés.
- Erreurs destinées à l'interface : des codes, traduits à l'affichage (les phrases françaises
  actuelles deviennent des codes). `SourceError.message` reste en repli, l'interface traduit
  d'après `source` + `code`.
- Journaux internes (`console.warn`, diagnostic) : inchangés (pas destinés à l'utilisateur).

### 7.5 Contenu en ligne
- Steam : `l: 'english' | 'french'` ; Epic : `locale: 'en' | 'fr'`, `language` du magasin Steam.
- Les métadonnées déjà en cache restent ; à un changement de langue, elles sont marquées à
  rafraîchir et se mettent à jour peu à peu par l'enrichissement existant (pas de rafale de requêtes).

### 7.6 Hors de l'appli
- `build/release-notes.md` en deux parties : anglais d'abord, puis français, séparées par
  `<!-- fr -->`. La release GitHub montre les deux ; l'appli n'affiche que la partie de sa langue.
- `README.md` : section « Install (English) » en tête.

### 7.7 Tests
- Une configuration de test met l'interface en français par défaut : les tests existants restent
  valables tels quels.
- Nouveaux tests : anglais par défaut sans réglage ; changement de langue à chaud ; formats ;
  notes de version découpées ; menu et notifications du processus principal dans les deux langues.
- Garde-fou automatique : un test rend chaque page de l'aperçu en anglais et échoue s'il trouve
  des mots français courants hors des données (noms de jeux, fiches).
- QA web et essais de bout en bout (`scripts/e2e/`) rejoués en anglais **et** en français, avec
  relecture des captures (débordements, coupures).

## 8. Conception — surnoms

### 8.1 Surnoms Steam
- Steam garde les surnoms dans le compte ; ni l'API Web publique ni les fichiers locaux examinés
  (`localconfig.vdf` : nom, historique des noms, avatar, pas de surnom) ne les donnent.
- Source retenue : le **Contrôle direct Steam** déjà présent (pont CEF vers le client Steam), quand
  il est activé : lecture de la liste d'amis du client avec leurs surnoms. Identifiants validés
  (SteamID64), surnoms limités à 32 caractères, nettoyés comme les noms de fiches ; rien d'autre
  n'est lu ni écrit dans Steam.
- **Non vérifiable ici** (pas de client Steam dans le conteneur) : la forme exacte des données du
  client est déduite ; la lecture est prudente (rien d'affiché si la forme diffère) et doit être
  confirmée sur le PC de l'utilisateur. Un indicateur dans Réglages › Contrôle direct dit
  « Surnoms Steam : N trouvés » pour le vérifier.
- Derniers surnoms lus gardés dans `cache/steam-nicknames.json`, pour les afficher quand le
  Contrôle direct n'est pas actif.
- Affichage : le surnom en premier, le pseudo Steam en petit à côté (« Kiki · Karim_FR »), comme
  Steam. Partout où un ami Steam apparaît : page Amis, bouton « Amis Steam », profil, fiche d'un
  jeu, « Jeux en commun ».
- « Même personne ? » compare aussi le surnom Steam au nom des fiches.
- Une fiche créée depuis un ami Steam prend son surnom s'il en a un.

### 8.2 Renommer une fiche
- « Renommer » sur la fiche d'un ami (page `/ami/…` et carte « Ses comptes » d'un ami Steam) :
  même nettoyage et mêmes limites que les noms (40 caractères), synchronisé PC ↔ Mac comme le reste
  de la fiche. C'est le surnom valable pour toutes les plateformes.
- Pour un ami Steam, le nom de sa fiche, s'il diffère de son pseudo, s'affiche comme un surnom.
  Priorité : nom donné dans ArcadeX > surnom Steam > pseudo Steam. Un nom de fiche identique au
  pseudo Steam actuel ne compte pas comme un nom donné (c'est celui recopié à la création).

## 9. Contraintes

- Aucune nouvelle dépendance d'exécution.
- Français : tutoiement conservé ; anglais : ton direct et simple (« you »), mêmes informations.
- Rien de cassé pour la synchro PC ↔ Mac entre une 0.3.62 et la nouvelle version (le champ de
  langue est local ; les fiches gardent la même forme).
- Taille des textes : vérifiée dans les deux langues à 1 100 et 1 920 px.

## 10. Laissé à l'implémentation

- Le découpage exact des clés par écran et leur nom.
- Le libellé anglais précis de chaque texte (relu à l'écran).
- L'ordre de traduction des écrans (par lots, chacun testé).

## 11. Ouvert

- Publication : la demande ne dit pas s'il faut publier. Par défaut, rien n'est publié sans accord.
