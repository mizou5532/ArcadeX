#!/bin/bash
# Serveur maison ArcadeX : installation sur un ordinateur sous Linux (Ubuntu), en une seule commande, en SSH.
#
#   curl -fsSL https://raw.githubusercontent.com/mizou5532/ArcadeX/main/server/linux/install.sh | bash
#
# Ce que ça fait (tout dans ~/ArcadeX-Serveur, avec ton compte, pas en administrateur) :
#   1. Node.js 22 (téléchargé de nodejs.org, empreinte SHA-256 vérifiée) ;
#   2. le programme du serveur (dernière version d'ArcadeX sur GitHub) et un navigateur Chromium (Playwright) ;
#      s'il manque des bibliothèques à Ubuntu pour Chromium, ton mot de passe est demandé une fois (sudo) ;
#   3. un jeton secret créé ici, gardé dans config.json (lisible par toi seulement, jamais affiché) ;
#   4. systemd le lance toutes les 3 h et au démarrage, même sans session ouverte (« linger ») ;
#   5. un 1er passage tout de suite (avec un petit compte rendu à la fin).
# Pour tout enlever : bash ~/ArcadeX-Serveur/desinstaller.sh
set -euo pipefail

FEED="${1:-https://arcadex-boutique.pages.dev}"
FEED="${FEED%/}"
if [[ ! "$FEED" =~ ^https://[a-z0-9.-]+\.(pages|workers)\.dev$ ]]; then
  echo "Adresse du relais invalide : $FEED" >&2
  exit 1
fi
if [ "$(id -u)" = 0 ]; then
  echo "Lance la commande avec ton compte habituel, pas en root (sans « sudo » devant)." >&2
  exit 1
fi

DIR="$HOME/ArcadeX-Serveur"
NAME="arcadex-serveur"
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
REPO="mizou5532/ArcadeX"
PW_VERSION="1.66.1"
# En SSH sans session complète, systemctl --user a besoin de savoir où joindre systemd.
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
mkdir -p "$DIR/cache" "$UNITS"
cd "$DIR"
# Vrai si on peut demander le mot de passe (une vraie session SSH avec terminal).
has_tty() { (: </dev/tty) 2>/dev/null; }

case "$(uname -m)" in
  x86_64) ARCH=x64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) echo "Processeur non pris en charge : $(uname -m)" >&2; exit 1 ;;
esac

echo "1/5 · Node.js 22…"
if [ ! -x "$DIR/node/bin/node" ]; then
  SUMS="$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt)"
  LINE="$(grep -E "node-v22\.[0-9.]+-linux-$ARCH\.tar\.gz$" <<<"$SUMS" | head -1)"
  FILE="$(awk '{print $2}' <<<"$LINE")"
  curl -fsSL -o "$FILE" "https://nodejs.org/dist/latest-v22.x/$FILE"
  echo "$LINE" | sha256sum -c - >/dev/null
  rm -rf node && mkdir node && tar -xzf "$FILE" -C node --strip-components 1 && rm -f "$FILE"
fi
export PATH="$DIR/node/bin:$PATH"

echo "2/5 · Programme du serveur et navigateur (quelques minutes la 1re fois)…"
curl -fsSL -o arcadex-serveur.mjs.new "https://github.com/$REPO/releases/latest/download/arcadex-serveur.mjs"
mv arcadex-serveur.mjs.new arcadex-serveur.mjs
[ -f package.json ] || echo '{ "name": "arcadex-serveur", "private": true, "type": "module" }' > package.json
npm install --silent --no-audit --no-fund "playwright-core@$PW_VERSION" >/dev/null </dev/null
if ! npx --yes "playwright-core@$PW_VERSION" install chromium >install-chromium.log 2>&1 </dev/null; then
  echo "Le téléchargement de Chromium a échoué :" >&2
  tail -n 5 install-chromium.log >&2
  exit 1
fi
CHECK='import("playwright-core").then(async (p) => { const b = await p.chromium.launch({ headless: true }); await b.close(); })'
if ! node -e "$CHECK" >/dev/null 2>&1; then
  echo "   Chromium a besoin de quelques bibliothèques d'Ubuntu : ton mot de passe Ubuntu va être demandé (une seule fois)."
  if has_tty && sudo "$DIR/node/bin/node" "$DIR/node_modules/playwright-core/cli.js" install-deps chromium </dev/tty >/dev/null 2>&1 \
     && node -e "$CHECK" >/dev/null 2>&1; then
    echo "   Bibliothèques installées."
  else
    echo "   Chromium ne démarre pas encore : la Boutique sera quand même préparée, mais sans les vrais prix Epic." >&2
    echo "   Pour réessayer : sudo $DIR/node/bin/node $DIR/node_modules/playwright-core/cli.js install-deps chromium" >&2
  fi
fi

echo "3/5 · Jeton secret…"
if [ ! -f config.json ]; then
  TOKEN="$(openssl rand -hex 32 2>/dev/null || od -An -tx1 -N32 /dev/urandom | tr -d ' \n')"
  umask 077
  printf '{ "feedUrl": "%s", "token": "%s" }\n' "$FEED" "$TOKEN" > config.json
  unset TOKEN
  umask 022
fi
chmod 600 config.json

cat > run.sh <<RUN
#!/bin/bash
# Lancé par systemd toutes les 3 h : met le programme à jour s'il y a une nouvelle version, puis fait un passage.
cd "$DIR"
export PATH="$DIR/node/bin:\$PATH"
if curl -fsSL -o arcadex-serveur.mjs.new "https://github.com/$REPO/releases/latest/download/arcadex-serveur.mjs"; then
  if node --check arcadex-serveur.mjs.new 2>/dev/null; then mv arcadex-serveur.mjs.new arcadex-serveur.mjs; else rm -f arcadex-serveur.mjs.new; fi
fi
exec node arcadex-serveur.mjs
RUN
chmod +x run.sh

cat > desinstaller.sh <<UNINSTALL
#!/bin/bash
export XDG_RUNTIME_DIR="\${XDG_RUNTIME_DIR:-/run/user/\$(id -u)}"
systemctl --user disable --now $NAME.timer 2>/dev/null || true
systemctl --user stop $NAME.service 2>/dev/null || true
rm -f "$UNITS/$NAME.timer" "$UNITS/$NAME.service"
systemctl --user daemon-reload 2>/dev/null || true
# config.json (le jeton) est gardé : sans lui, une réinstallation ne pourrait plus déposer sur le relais.
find "$DIR" -mindepth 1 ! -name config.json -delete
echo "Serveur maison ArcadeX enlevé (jeton gardé dans $DIR/config.json pour une réinstallation)."
UNINSTALL
chmod +x desinstaller.sh

echo "4/5 · Lancement automatique toutes les 3 h…"
cat > "$UNITS/$NAME.service" <<UNIT
[Unit]
Description=ArcadeX : préparer la Boutique et la déposer sur le relais

[Service]
Type=oneshot
ExecStart=/bin/bash $DIR/run.sh
WorkingDirectory=$DIR
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=30min
# Les messages vont au journal de systemd (qui fait le ménage tout seul) ; le compte rendu reste dans serveur.log.
UNIT
cat > "$UNITS/$NAME.timer" <<UNIT
[Unit]
Description=ArcadeX : Boutique toutes les 3 h

[Timer]
OnBootSec=3min
OnUnitActiveSec=3h
AccuracySec=1min

[Install]
WantedBy=timers.target
UNIT
# Sans « linger », systemd arrête tout quand la session SSH se ferme et ne relance rien au démarrage.
if [ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" != "yes" ]; then
  loginctl enable-linger "$USER" 2>/dev/null || { has_tty && sudo loginctl enable-linger "$USER" </dev/tty; } || {
    echo "Impossible d'activer le lancement sans session. Lance : sudo loginctl enable-linger $USER, puis relance la commande." >&2
    exit 1
  }
fi
# Juste après « linger », systemd peut prendre quelques secondes à démarrer pour ton compte.
for _ in $(seq 1 15); do systemctl --user show-environment >/dev/null 2>&1 && break; sleep 1; done
systemctl --user show-environment >/dev/null 2>&1 || { echo "systemd n'est pas encore prêt pour ton compte : relance la commande dans une minute." >&2; exit 1; }
# Compté avant d'activer la minuterie : elle peut lancer le 1er passage tout de suite.
BEFORE=0
[ -f serveur.log ] && BEFORE="$(wc -l < serveur.log | tr -d ' ')"
systemctl --user daemon-reload
systemctl --user enable --now "$NAME.timer" >/dev/null

echo "5/5 · 1er passage (1 à 4 minutes)…"
systemctl --user start --no-block "$NAME.service"
for _ in $(seq 1 72); do
  sleep 5
  OUT="$(tail -n +"$((BEFORE + 1))" serveur.log 2>/dev/null || true)"
  case "$OUT" in *"Passage fini"*|*"Échec"*) break ;; esac
done

echo
echo "C'est prêt. Compte rendu :"
tail -n +"$((BEFORE + 1))" serveur.log 2>/dev/null | tail -n 3 || echo "(aucun journal : lance journalctl --user -u $NAME)"
echo
echo "Prochain passage : dans 3 h environ, puis toutes les 3 h (et 3 min après chaque démarrage)."
echo "Journal complet : $DIR/serveur.log · Pour tout enlever : bash $DIR/desinstaller.sh"
echo
echo "Pour que l'ordinateur ne se mette jamais en veille (même couvercle fermé), une seule fois :"
echo "  sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target"
