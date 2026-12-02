#!/bin/sh
# Puxa o master do GitHub e sobe a versão nova. Rode no servidor:
#   sh /opt/blink/deploy/hetzner/atualizar.sh
set -e
cd "$(dirname "$0")"
git -C ../.. pull --ff-only
docker compose up -d --build
docker image prune -f
docker compose ps
