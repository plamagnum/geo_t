#!/usr/bin/env bash
# Резервна копія: усі бази MongoDB (сайт і арена) та завантажені зображення й файли.
# Запуск з будь-якої теки: /opt/geo_t/deploy/backup.sh
# Змінні: BACKUP_DIR (за замовчуванням /var/backups/geo_t), KEEP_DAYS (14).
# Відновлення: deploy/restore.sh <тека копії>.
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")/.."
BACKUP_DIR="${BACKUP_DIR:-/var/backups/geo_t}"
KEEP_DAYS="${KEEP_DAYS:-14}"
dest="$BACKUP_DIR/$(date +%Y-%m-%d_%H%M%S)"

umask 077
mkdir -p "$BACKUP_DIR"
mkdir "$dest"
trap 'echo "Помилка: копію не створено" >&2; rm -rf "$dest"' ERR

docker compose exec -T mongo mongodump --quiet --archive --gzip > "$dest/mongo.archive.gz"
docker compose exec -T backend tar -czf - -C /data/uploads . > "$dest/uploads.tar.gz"

# Порожній архів означає збій, навіть якщо команда завершилась успішно.
[ -s "$dest/mongo.archive.gz" ] || { echo "Порожній дамп бази" >&2; false; }
gzip -t "$dest/mongo.archive.gz" "$dest/uploads.tar.gz"
(cd "$dest" && sha256sum mongo.archive.gz uploads.tar.gz > SHA256SUMS)
trap - ERR

# Старі копії
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +"$KEEP_DAYS" -exec rm -rf {} +

echo "Копію збережено: $dest ($(du -sh "$dest" | cut -f1))"
