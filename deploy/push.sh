#!/usr/bin/env bash
# Deploy or update the website from this computer:   bash deploy/push.sh <server-ip> [hostname]
# Copies the encrypted AI keys (ai.pack) over SSH, then runs setup.sh on the server (code comes from GitHub).
set -euo pipefail
IP="${1:?usage: push.sh <server-ip> [hostname]}"
HOST="${2:-$(echo "$IP" | tr . -).sslip.io}"
KEY="${MAGICDOORS_SSH_KEY:-$HOME/.ssh/magicdoors_oracle}"
SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new ubuntu@$IP"
cd "$(dirname "$0")/.."
[ -f ai.pack ] && scp -i "$KEY" -o StrictHostKeyChecking=accept-new ai.pack "ubuntu@$IP:/tmp/ai.pack"
scp -i "$KEY" deploy/setup.sh "ubuntu@$IP:/tmp/setup.sh"
$SSH "sudo bash /tmp/setup.sh $HOST"
echo "Site: https://$HOST"
