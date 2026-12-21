# Serveur maison de la Boutique

Le MacBook prépare la Boutique toutes les 3 h (Soldes triées, vrais prix Steam, GOG, Ubisoft **et Epic** au
Canada, gratuits, bundles) et la dépose sur le relais Cloudflare. Toutes les applis ArcadeX la lisent
(la tienne, celle de ton ami) ; si le serveur est arrêté depuis plus de 8 h, l'appli fait tout elle-même comme avant.

- `linux/install.sh` : installation en une commande sur le serveur maison **sous Ubuntu** (c'est le cas du MacBook),
  en SSH : `curl -fsSL https://raw.githubusercontent.com/mizou5532/ArcadeX/main/server/linux/install.sh | bash`.
  systemd (service « utilisateur » + minuterie, « linger » activé) le lance toutes les 3 h et au démarrage.
  État : `systemctl --user list-timers` ; messages : `journalctl --user -u arcadex-serveur`.
- `mac/install.sh` : la même chose pour un Mac resté sous macOS (launchd).
- Dans les deux cas, tout va dans `~/ArcadeX-Serveur` ; compte rendu : `serveur.log` ; pour tout enlever :
  `desinstaller.sh` (le jeton `config.json` est gardé pour une réinstallation).
- `worker/index.js` : le relais (Cloudflare Pages `_worker.js` + KV `ARCADEX_BOUTIQUE` lié sous le nom `FEED`),
  https://arcadex-boutique.pages.dev. Lecture publique `GET /v1/<nom>.json` ; dépôt `PUT` réservé au jeton
  du MacBook (le 1er dépôt l'enregistre, empreinte seulement). Pour changer de MacBook : effacer la clé
  `__owner` du KV, puis réinstaller.
- Le programme lui-même : `src/server/serveur.ts`, construit par `npm run build:server` et joint à chaque version
  (`arcadex-serveur.mjs`). Le MacBook prend la nouvelle version tout seul à chaque passage.

Remettre le relais en ligne après une modification de `worker/index.js` (API Cloudflare, envoi direct sans fichiers) :
`POST /accounts/<compte>/pages/projects/arcadex-boutique/deployments` avec les champs `manifest={}`, `branch=main`
et le fichier `_worker.js`.
