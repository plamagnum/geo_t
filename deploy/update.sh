#!/usr/bin/env bash
# Оновлення на сервері: свіжі файли з GitHub, резервна копія, нові образи, перезапуск.
#   deploy/update.sh           — готові образи з ghcr.io (їх збирає GitHub Actions після push у main)
#   deploy/update.sh --build   — зібрати образи на сервері (повільніше, потребує ~2 ГБ вільної пам'яті)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

git pull --ff-only
"$PWD/deploy/backup.sh"

if [ "${1:-}" = "--build" ]; then
  docker compose up -d --build --remove-orphans
else
  docker compose pull
  docker compose up -d --remove-orphans
fi
docker image prune -f >/dev/null
docker compose ps
