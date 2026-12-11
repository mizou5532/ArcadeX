## What’s new in 0.3.65

### No more Steam window flashing
- **The Steam window no longer pops up for half a second**: ArcadeX used to send commands to Steam on its own (to start updates), which briefly showed the Steam window. It now sends nothing to Steam unless you click.
- **Steam friend nicknames** are read every 60 minutes instead of 10, without opening Steam.
- **What changes for you**: without Steam direct control, ArcadeX follows Steam instead of starting updates itself. A new **Verify game files (long)** button forces it when you need to.

### Steam updates
- **Resume** and **Start now** now act on one game only; **Resume all** is the only button that restarts everything.
- A double-click no longer sends two requests for the same game.
- The counter tells you what was started and what is queued, and shows **Waiting for Steam** until Steam confirms.

### Safer sync between PC and Mac
- A damaged data file is set aside and the last good copy comes back.
- If one side suddenly loses almost all its games, ArcadeX keeps everything and warns you instead of erasing.
- A failed save is never sent to the other computer, and changes made on both computers merge better, even when their clocks differ.

### Safer save backups
- Before a restore, your current save folder is kept aside (“before-restore”) instead of being overwritten.
- An unfinished backup is marked as incomplete and listed last.
- ArcadeX asks you for the right folder when it doesn’t know it, and refuses dangerous places like your user folder or a disk root.

### Epic, covers, links and more
- Signing out of Epic really removes the sign-in.
- Images and links can no longer be redirected to another site, and the Epic sign-in only accepts Epic pages over https.
- Gold text is easier to read in the light theme, the app starts faster, and “today”, “tomorrow” and weekdays are translated.
- The Windows installer is now named **ArcadeX-Setup**. The first update after this change downloads in full.
- **Xbox** is added but stays off until a Microsoft app registration is set up.

---

## Français

## Nouveautés de la version 0.3.65

### Fini la fenêtre de Steam qui flashe
- **La fenêtre de Steam n’apparaît plus une demi-seconde** : ArcadeX envoyait des commandes à Steam tout seul (pour lancer des mises à jour), ce qui faisait apparaître sa fenêtre. Maintenant, il n’envoie rien à Steam sans que tu cliques.
- **Les surnoms de tes amis Steam** sont relus aux 60 minutes au lieu de 10, sans ouvrir Steam.
- **Ce qui change pour toi** : sans le contrôle direct de Steam, ArcadeX suit Steam au lieu de lancer les mises à jour lui-même. Un nouveau bouton **Vérifier les fichiers du jeu (long)** sert à les forcer.

### Mises à jour Steam
- **Reprendre** et **Lancer maintenant** agissent sur un seul jeu ; seul **Reprendre tout** relance tout.
- Un double-clic n’envoie plus deux demandes pour le même jeu.
- Le compteur dit ce qui est lancé et ce qui attend, et affiche **En attente de Steam** tant que Steam n’a pas confirmé.

### Synchro PC ↔ Mac plus sûre
- Un fichier de données abîmé est mis de côté et la dernière bonne copie revient.
- Si un côté perd presque tous ses jeux d’un coup, ArcadeX garde tout et t’avertit au lieu d’effacer.
- Une sauvegarde ratée n’est jamais envoyée à l’autre ordi, et les changements faits sur les deux ordis se mélangent mieux, même si leurs horloges ne sont pas à la même heure.

### Sauvegardes de parties plus sûres
- Avant une restauration, ton dossier actuel est mis de côté (« avant-restauration ») au lieu d’être écrasé.
- Une copie pas finie est marquée « incomplète » et placée en dernier.
- ArcadeX te demande le bon dossier quand il ne le connaît pas, et refuse les endroits dangereux comme ton dossier personnel ou la racine d’un disque.

### Epic, jaquettes, liens et le reste
- Se déconnecter d’Epic efface vraiment la connexion.
- Les images et les liens ne peuvent plus être redirigés vers un autre site, et la connexion Epic n’accepte que les pages d’Epic en https.
- Le texte doré est plus lisible en thème clair, l’appli démarre plus vite, et « aujourd’hui », « demain » et les jours de la semaine sont traduits.
- L’installeur Windows s’appelle maintenant **ArcadeX-Setup**. La première mise à jour après ce changement se télécharge au complet.
- **Xbox** est ajouté, mais reste éteint tant que l’accès Microsoft n’est pas créé.
