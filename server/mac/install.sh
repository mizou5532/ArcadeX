#!/bin/bash
# Serveur maison ArcadeX : installation sur le MacBook, en une seule commande.
#
#   curl -fsSL https://raw.githubusercontent.com/mizou5532/ArcadeX/main/server/mac/install.sh | bash
#
# Ce que ça fait (tout dans ~/ArcadeX-Serveur, sans mot de passe administrateur) :
#   1. Node.js 22 (téléchargé de nodejs.org, empreinte SHA-256 vérifiée) ;
#   2. le programme du serveur (dernière version d'ArcadeX sur GitHub) et un navigateur Chromium (Playwright) ;
#   3. un jeton secret créé ici, gardé dans config.json (lisible par toi seulement, jamais affiché) ;
#   4. macOS le lance toutes les 3 h, et au démarrage du Mac (launchd) ;
#   5. un 1er passage tout de suite (avec un petit compte rendu à la fin).
# Pour tout enlever : bash ~/ArcadeX-Serveur/desinstaller.sh
set -euo pipefail

FEED="${1:-https://arcadex-boutique.pages.dev}"
FEED="${FEED%/}"
if [[ ! "$FEED" =~ ^https://[a-z0-9.-]+\.(pages|workers)\.dev$ ]]; then
  echo "Adresse du relais invalide : $FEED" >&2
  exit 1
fi

DIR="$HOME/ArcadeX-Serveur"
LABEL="com.arcadex.serveur"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
REPO="mizou5532/ArcadeX"
PW_VERSION="1.66.1"
mkdir -p "$DIR/cache" "$HOME/Library/LaunchAgents"
cd "$DIR"

case "$(uname -m)" in
  x86_64) ARCH=x64 ;;
  arm64) ARCH=arm64 ;;
  *) echo "Processeur non pris en charge : $(uname -m)" >&2; exit 1 ;;
esac

echo "1/5 · Node.js 22…"
if [ ! -x "$DIR/node/bin/node" ]; then
  SUMS="$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt)"
  LINE="$(grep -E "node-v22\.[0-9.]+-darwin-$ARCH\.tar\.gz$" <<<"$SUMS" | head -1)"
  FILE="$(awk '{print $2}' <<<"$LINE")"
  curl -fsSL -o "$FILE" "https://nodejs.org/dist/latest-v22.x/$FILE"
  echo "$LINE" | shasum -a 256 -c - >/dev/null
  rm -rf node && mkdir node && tar -xzf "$FILE" -C node --strip-components 1 && rm -f "$FILE"
fi
export PATH="$DIR/node/bin:$PATH"

echo "2/5 · Programme du serveur et navigateur (quelques minutes la 1re fois)…"
curl -fsSL -o arcadex-serveur.new.mjs "https://github.com/$REPO/releases/latest/download/arcadex-serveur.mjs"
mv arcadex-serveur.new.mjs arcadex-serveur.mjs
[ -f package.json ] || echo '{ "name": "arcadex-serveur", "private": true, "type": "module" }' > package.json
npm install --silent --no-audit --no-fund "playwright-core@$PW_VERSION" >/dev/null </dev/null
npx --yes "playwright-core@$PW_VERSION" install chromium >/dev/null </dev/null

echo "3/5 · Jeton secret…"
if [ ! -f config.json ]; then
  TOKEN="$(openssl rand -hex 32)"
  umask 077
  printf '{ "feedUrl": "%s", "token": "%s" }\n' "$FEED" "$TOKEN" > config.json
  unset TOKEN
fi
chmod 600 config.json

cat > run.sh <<RUN
#!/bin/bash
# Lancé par macOS toutes les 3 h : met le programme à jour s'il y a une nouvelle version, puis fait un passage.
cd "$DIR"
export PATH="$DIR/node/bin:\$PATH"
if curl -fsSL -o arcadex-serveur.new.mjs "https://github.com/$REPO/releases/latest/download/arcadex-serveur.mjs"; then
  if node --check arcadex-serveur.new.mjs 2>/dev/null; then mv arcadex-serveur.new.mjs arcadex-serveur.mjs; else rm -f arcadex-serveur.new.mjs; fi
fi
exec node arcadex-serveur.mjs
RUN
chmod +x run.sh

cat > desinstaller.sh <<UNINSTALL
#!/bin/bash
launchctl bootout "gui/\$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$PLIST"
# config.json (le jeton) est gardé : sans lui, une réinstallation ne pourrait plus déposer sur le relais.
find "$DIR" -mindepth 1 ! -name config.json -delete
echo "Serveur maison ArcadeX enlevé (jeton gardé dans $DIR/config.json pour une réinstallation)."
UNINSTALL
chmod +x desinstaller.sh

echo "4/5 · Lancement automatique toutes les 3 h…"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/run.sh</string></array>
  <key>StartInterval</key><integer>10800</integer>
  <key>RunAtLoad</key><true/>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>$DIR/launchd.log</string>
  <key>StandardErrorPath</key><string>$DIR/launchd.log</string>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
sleep 2

echo "5/5 · 1er passage (1 à 4 minutes)…"
BEFORE=0
[ -f serveur.log ] && BEFORE="$(wc -l < serveur.log | tr -d ' ')"
# macOS le lance tout de suite (RunAtLoad), puis toutes les 3 h.
OK=""
for _ in 1 2 3; do
  if launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null; then OK=1; break; fi
  sleep 2
done
if [ -z "$OK" ]; then
  echo "macOS n'a pas accepté le lancement automatique. Ouvre une session sur le Mac (pas à distance) et relance la commande." >&2
  exit 1
fi
for _ in $(seq 1 72); do
  sleep 5
  OUT="$(tail -n +"$((BEFORE + 1))" serveur.log 2>/dev/null || true)"
  case "$OUT" in *"Passage fini"*|*"Échec"*) break ;; esac
done

echo
echo "C'est prêt. Compte rendu :"
tail -n +"$((BEFORE + 1))" serveur.log 2>/dev/null | tail -n 3 || echo "(aucun journal : regarde $DIR/launchd.log)"
echo
echo "Journal complet : $DIR/serveur.log · Pour tout enlever : bash $DIR/desinstaller.sh"
