#!/usr/bin/env bash
# Installe (ou met à jour) le serveur personnel de Classeur sur un VPS Debian ou Ubuntu.
#   curl -fsSL https://alphkiing.github.io/parler-noir/classeur/serveur/install.sh | bash
# Avec un nom de domaine : ... | bash -s -- cartes.mondomaine.fr
# Ne touche à rien d'existant : s'arrête si un autre site occupe déjà les ports 80 et 443.
main() {
set -euo pipefail
SRC=${CLASSEUR_SRC:-https://alphkiing.github.io/parler-noir/classeur}
APP=/opt/classeur DATA=/var/lib/classeur ENVF=/etc/classeur.env PORT=8787 NODE=v22.24.0 KEYF=/etc/classeur-compsniper.env
FILES="calc.js tools/ventes.mjs serveur/server.mjs serveur/ventes-web.mjs"
stop() { printf '\n\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }
say() { printf '\n\033[1m• %s\033[0m\n' "$1"; }
trap 'printf "\n✗ Arrêt à la ligne %s. Envoie une capture de cet écran.\n" "$LINENO" >&2' ERR

[ "$(id -u)" = 0 ] || stop "Connecte-toi en root, puis relance la commande."
command -v apt-get >/dev/null || stop "Ce script est prévu pour Debian ou Ubuntu."
command -v systemctl >/dev/null || stop "systemd est nécessaire."
if ! command -v ss >/dev/null || ! command -v ip >/dev/null; then stop "Il manque un outil pour vérifier les ports. Tape : apt-get install -y iproute2   puis relance."; fi
case "$(uname -m)" in
  x86_64) ARCH=x64 SUM=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2 ;;
  aarch64) ARCH=arm64 SUM=2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152 ;;
  *) stop "Processeur non pris en charge : $(uname -m)." ;;
esac
if [ -f /etc/caddy/Caddyfile ] && ! grep -q '^# Classeur' /etc/caddy/Caddyfile && ! grep -q '^	root \* /usr/share/caddy' /etc/caddy/Caddyfile; then
  stop "Caddy sert déjà un site sur ce serveur. Je ne touche à rien : envoie-moi ce message."
fi
busy=$(ss -Hltnp '( sport = :80 or sport = :443 )' | grep -v '"caddy"' || true)
[ -z "$busy" ] || { echo "$busy"; stop "Les ports 80 ou 443 sont déjà utilisés par un autre programme. Je ne touche à rien : envoie-moi cet écran."; }
busy=$(ss -Hltnp "( sport = :$PORT )" || true)
[ -z "$busy" ] || systemctl is-active -q classeur || stop "Le port $PORT est déjà utilisé."

HOST=${1:-}
if [ -z "$HOST" ] && [ -f "$ENVF" ]; then HOST=$(sed -n 's/^CLASSEUR_HOTE=//p' "$ENVF"); fi
if [ -z "$HOST" ]; then
  IP=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
  case "$IP" in
    ''|10.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*|100.6[4-9].*|100.[7-9][0-9].*) stop "Adresse publique introuvable ($IP). Relance en ajoutant ton IP à la fin : ... | bash -s -- TON_IP" ;;
  esac
  HOST=$IP
fi
[[ "$HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] && HOST="${HOST//./-}.sslip.io"
[[ "$HOST" =~ ^[a-z0-9.-]+$ ]] || stop "Nom de domaine illisible : $HOST"

say "Installation des outils"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q >/dev/null
apt-get install -yq curl ca-certificates xz-utils gnupg >/dev/null
if ! command -v caddy >/dev/null; then
  if ! apt-cache show caddy >/dev/null 2>&1; then
    curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt -o /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -q >/dev/null
  fi
  apt-get install -yq caddy >/dev/null
fi
T=$(mktemp -d)
if [ "$("$APP/node/bin/node" --version 2>/dev/null || true)" != "$NODE" ]; then
  curl -fsSL "https://nodejs.org/dist/$NODE/node-$NODE-linux-$ARCH.tar.xz" -o "$T/node.tar.xz"
  echo "$SUM  $T/node.tar.xz" | sha256sum -c --quiet
  mkdir -p "$APP"; rm -rf "$APP/node.new"; mkdir "$APP/node.new"
  tar -xJf "$T/node.tar.xz" -C "$APP/node.new" --strip-components=1
  rm -rf "$APP/node"; mv "$APP/node.new" "$APP/node"
fi

say "Installation de Classeur"
mkdir -p "$T/app/tools" "$T/app/serveur"
for f in $FILES; do curl -fsSL "$SRC/$f" -o "$T/app/$f"; done
echo '{"type":"module"}' > "$T/app/package.json"
for f in $FILES; do "$APP/node/bin/node" --check "$T/app/$f"; done
cp -r "$T/app/." "$APP/"; rm -rf "$T"
chown -R root:root "$APP"; chmod -R go-w,a+rX "$APP"
id classeur >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin classeur

if [ -f "$ENVF" ]; then CODE=$(sed -n 's/^CLASSEUR_CODE=//p' "$ENVF"); else
  # 16 caractères sans lettres qui se confondent, tirés au hasard.
  CODE=$(head -c 4096 /dev/urandom | tr -dc 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' | cut -c1-16 | sed 's/..../&-/g;s/-$//')
fi
cat > /usr/local/bin/classeur-cle <<'EOF'
#!/usr/bin/env bash
# Enregistre la clé CompSniper sur ce serveur. Elle ne s'affiche pas et n'en sort jamais, sauf vers CompSniper.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Connecte-toi en root."; exit 1; }
printf 'Colle ta clé CompSniper (rien ne s’affiche, c’est normal), puis Entrée : '
IFS= read -rs K </dev/tty; echo; K=$(printf %s "$K" | tr -d '[:space:]')
[[ "$K" =~ ^[A-Za-z0-9_-]{16,200}$ ]] || { echo "✗ Ça ne ressemble pas à une clé. Elle commence par cs_live_"; exit 1; }
T=$(mktemp); trap 'rm -f "$T"' EXIT
# La clé passe par l'entrée de curl : elle n'apparaît pas dans la liste des programmes.
S=$(printf 'header = "Authorization: Bearer %s"\n' "$K" | curl -s -m 30 -K - -o "$T" -w '%{http_code}' https://api.compsniper.com/v1/account/usage || true)
L=$(sed -n 's/.*"totalAvailable":\([0-9]*\).*/\1/p' "$T" 2>/dev/null || true)
case "$S" in
  200) ;;
  401|403) echo "✗ CompSniper refuse cette clé. Recopie-la depuis Dashboard > API keys."; exit 1 ;;
  *) echo "✗ CompSniper ne répond pas ($S). Réessaie dans un moment."; exit 1 ;;
esac
(umask 077; printf 'CLASSEUR_COMPSNIPER=%s\n' "$K" > /etc/classeur-compsniper.env)
systemctl restart classeur
echo "✓ Clé enregistrée.${L:+ Il te reste $L recherches.}"
EOF
chmod 755 /usr/local/bin/classeur-cle
[ "${#CODE}" -ge 16 ] || stop "Code d'accès illisible dans $ENVF."
(umask 077; printf 'CLASSEUR_CODE=%s\nCLASSEUR_HOTE=%s\nCLASSEUR_PORT=%s\nCLASSEUR_DIR=%s\n' "$CODE" "$HOST" "$PORT" "$DATA" > "$ENVF.new"); mv "$ENVF.new" "$ENVF"

SAFE="User=classeur
Group=classeur
StateDirectory=classeur
StateDirectoryMode=0700
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
CapabilityBoundingSet="
cat > /etc/systemd/system/classeur.service <<EOF
[Unit]
Description=Classeur : collection et ventes
After=network.target
[Service]
EnvironmentFile=$ENVF
EnvironmentFile=-$KEYF
ExecStart=$APP/node/bin/node $APP/serveur/server.mjs
Restart=always
RestartSec=3
$SAFE
[Install]
WantedBy=multi-user.target
EOF
cat > /etc/systemd/system/classeur-ventes.service <<EOF
[Unit]
Description=Classeur : note les ventes Cardmarket de la nuit
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=$APP/node/bin/node $APP/tools/ventes.mjs $DATA/ventes
TimeoutStartSec=600
$SAFE
EOF
cat > /etc/systemd/system/classeur-ventes.timer <<EOF
[Unit]
Description=Classeur : chaque nuit, puis un second essai le matin
[Timer]
OnCalendar=*-*-* 03:23 Europe/Paris
OnCalendar=*-*-* 09:41 Europe/Paris
RandomizedDelaySec=300
Persistent=true
[Install]
WantedBy=timers.target
EOF
cat > /etc/caddy/Caddyfile <<EOF
# Classeur : écrit par l'installateur, ne pas modifier à la main.
$HOST {
	encode gzip
	reverse_proxy 127.0.0.1:$PORT
}
EOF
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || stop "Réglage HTTPS refusé par Caddy."
if command -v ufw >/dev/null; then case "$(ufw status)" in "Status: active"*) ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null ;; esac; fi
systemctl daemon-reload
systemctl enable -q classeur caddy classeur-ventes.timer
systemctl restart classeur caddy classeur-ventes.timer

say "Lecture des ventes Cardmarket"
if systemctl start classeur-ventes; then echo "Ventes notées."; else echo "Pas réussi cette fois : nouvel essai automatique cette nuit."; fi

say "Mise en place du HTTPS (une minute au plus)"
ok=; for _ in $(seq 1 30); do if curl -fsS -m 5 "https://$HOST/" >/dev/null 2>&1; then ok=1; break; fi; sleep 3; done
if [ -z "$ok" ]; then
  journalctl -u caddy --no-pager -n 15 -o cat | grep -iE 'error|acme|challenge' | cut -c1-300 || true
  stop "Le serveur tourne, mais https://$HOST ne répond pas. Ouvre les ports 80 et 443 dans le pare-feu de ton espace client IONOS, puis relance la même commande."
fi
case "$HOST" in *.sslip.io) SHOW=${HOST%.sslip.io}; SHOW=${SHOW//-/.} ;; *) SHOW=$HOST ;; esac
printf '\n\033[32m✓ Ton serveur est prêt.\033[0m\n\n  Dans Classeur : Gérer, puis « Mon serveur »\n\n  Adresse : \033[1m%s\033[0m\n  Code    : \033[1m%s\033[0m\n\n  Garde ce code pour toi : il donne accès à ta collection.\n  Pour le revoir : grep CODE %s\n  Ventes eBay et TCGplayer : tape classeur-cle\n\n' "$SHOW" "$CODE" "$ENVF"
}
main "$@"
