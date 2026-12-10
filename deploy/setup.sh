#!/usr/bin/env bash
# Set up (or update) the Magic Doors website on Ubuntu 24.04 (Oracle Cloud Always Free, ARM64 or x86_64).
#   sudo bash setup.sh <hostname>        e.g. 140-238-1-2.sslip.io
# Idempotent: run it again to update to the latest code from GitHub.
set -euo pipefail
HOST="${1:?usage: setup.sh <hostname>}"
REPO="https://github.com/hendraraman/uandi-magic-doors.git"
APP=/opt/magic-doors/app
PY=/opt/magic-doors/py
DATA=/var/lib/magic-doors
NODE_MAJOR=22
export DEBIAN_FRONTEND=noninteractive

echo "== packages"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates xz-utils python3-venv python3-pip iptables-persistent debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null

echo "== Node.js $NODE_MAJOR (official build)"
if ! node -v 2>/dev/null | grep -q "^v$NODE_MAJOR"; then
  ARCH=$(uname -m); case "$ARCH" in aarch64) NA=arm64 ;; x86_64) NA=x64 ;; *) echo "unsupported $ARCH"; exit 1 ;; esac
  FILE=$(curl -fsSL "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/SHASUMS256.txt" | grep -o "node-v[0-9.]*-linux-$NA.tar.xz" | head -1)
  curl -fsSL "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/$FILE" -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
fi
node -v

echo "== Caddy (automatic HTTPS)"
if ! command -v caddy >/dev/null; then
  curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg --yes
  curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi

echo "== app user and code"
id magicdoors >/dev/null 2>&1 || useradd --system --home /opt/magic-doors --shell /usr/sbin/nologin magicdoors
mkdir -p /opt/magic-doors "$DATA"
if [ -d "$APP/.git" ]; then git -C "$APP" fetch -q origin && git -C "$APP" reset -q --hard origin/main; else git clone -q "$REPO" "$APP"; fi
[ -f /tmp/ai.pack ] && mv /tmp/ai.pack "$APP/ai.pack"
cd "$APP"
npm ci --omit=dev --no-audit --no-fund --ignore-scripts=false >/dev/null 2>&1 || npm install --omit=dev --no-audit --no-fund >/dev/null
npm rebuild onnxruntime-node sharp >/dev/null 2>&1 || true

echo "== the pronunciation judge (Python)"
[ -x "$PY/bin/python" ] || python3 -m venv "$PY"
"$PY/bin/pip" install -q --upgrade pip
"$PY/bin/pip" install -q -r scorer/requirements.txt   # exact versions tested on the desktop build

echo "== models (Hugging Face)"
node scripts/fetch-models.mjs "$APP/models" --python "$PY/bin/python"

chown -R magicdoors:magicdoors /opt/magic-doors "$DATA"

echo "== teacher PIN (random, only on first setup)"
PINFILE="$DATA/TEACHER-PIN.txt"
[ -f "$PINFILE" ] || (tr -dc '0-9' < /dev/urandom | head -c 8 > "$PINFILE"; chmod 600 "$PINFILE")
chown magicdoors:magicdoors "$PINFILE"

echo "== service"
sed -e "s#@APP@#$APP#g" -e "s#@PY@#$PY#g" -e "s#@DATA@#$DATA#g" -e "s#@PIN@#$(cat "$PINFILE")#g" deploy/magic-doors.service > /etc/systemd/system/magic-doors.service
systemctl daemon-reload
systemctl enable -q magic-doors
systemctl restart magic-doors

echo "== web: HTTPS for $HOST"
sed "s#@HOST@#$HOST#g" deploy/Caddyfile.template > /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy

echo "== firewall (Oracle images block 80/443 in iptables)"
for P in 80 443; do
  iptables -C INPUT -p tcp --dport $P -m state --state NEW -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport $P -m state --state NEW -j ACCEPT
done
netfilter-persistent save >/dev/null

echo "== waiting for the app to be ready"
for i in $(seq 1 120); do
  if curl -fs http://127.0.0.1:5178/api/status | grep -q '"ready":true'; then echo "READY: https://$HOST"; echo "TEACHER PIN: $(cat "$PINFILE")  (change it in Teacher → Settings)"; exit 0; fi
  sleep 5
done
echo "App did not become ready; see: journalctl -u magic-doors -n 80"; exit 1
