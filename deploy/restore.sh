#!/usr/bin/env bash
# Відновлення з копії, створеної deploy/backup.sh (зокрема перенесення з ноутбука на сервер).
#   deploy/restore.sh /var/backups/geo_t/2026-12-13_033000
# УВАГА: поточні дані бази й завантажені файли буде замінено вмістом копії.
set -euo pipefail

src="${1:-}"
if [ -z "$src" ] || [ ! -f "$src/mongo.archive.gz" ] || [ ! -f "$src/uploads.tar.gz" ]; then
  echo "Використання: $0 <тека з mongo.archive.gz і uploads.tar.gz>" >&2
  exit 1
fi
src="$(readlink -f "$src")"
cd "$(dirname "$(readlink -f "$0")")/.."

if [ -f "$src/SHA256SUMS" ]; then
  (cd "$src" && sha256sum -c --quiet SHA256SUMS)
fi
gzip -t "$src/mongo.archive.gz" "$src/uploads.tar.gz"

if [ "${2:-}" != "--yes" ]; then
  read -r -p "Замінити поточні дані копією з $src? Введіть ТАК: " answer
  [ "$answer" = "ТАК" ] || { echo "Скасовано"; exit 1; }
fi

docker compose up -d mongo backend
# Чекаємо, доки база запуститься.
for _ in $(seq 1 30); do
  docker compose exec -T mongo mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1 && break
  sleep 2
done

docker compose exec -T mongo mongorestore --quiet --archive --gzip --drop < "$src/mongo.archive.gz"
docker compose exec -T backend sh -c 'find /data/uploads -mindepth 1 -delete && tar -xzf - -C /data/uploads' < "$src/uploads.tar.gz"

# Перезапуск, щоб сервіси перечитали дані (предмети, сейф паролів тощо).
docker compose up -d
docker compose restart backend
echo "Відновлено з $src"
