# Розгортання на сервері

Інструкція для VPS з **AlmaLinux 10** (2 ядра, 6 ГБ RAM), де вже працює шкільний сайт на WordPress за nginx. Новий сайт отримує окремий домен; WordPress не зачіпається. У прикладах домен `mapaznan.com.ua` — замініть його на свій.

```
Інтернет ──► nginx сервера (80/443, сертифікат Let's Encrypt)
              ├─ шкільний сайт (WordPress) — як і раніше
              └─ mapaznan.com.ua ──► 127.0.0.1:8080 ──► Docker:
                                                      frontend (nginx) ─┬─► backend (API) ──► mongo
                                                                        ├─► codelab (/code/) ┤
                                                                        ├─► games (/games/) ─┤
                                                                        ├─► arena (/arena/) ─┘
                                                      parser ──────────────────────────────► mongo
```

Назовні відкриті лише порти 80 і 443 nginx сервера. Контейнери слухають тільки `127.0.0.1`, у MongoDB портів назовні немає.

Усі команди нижче виконуються від `root` (або через `sudo`).

## 1. Домен

У панелі реєстратора домену створіть записи:

| Тип | Ім'я | Значення |
| --- | --- | --- |
| A | `@` | IPv4-адреса сервера |
| A | `www` | IPv4-адреса сервера |
| AAAA | `@`, `www` | IPv6-адреса сервера (якщо є) |

Перевірка: `dig +short mapaznan.com.ua` повертає адресу сервера.

## 2. Підготовка сервера

```bash
dnf -y upgrade
dnf -y install git dnf-plugins-core
```

Swap на 2 ГБ, якщо його ще немає (`swapon --show` нічого не виводить). Він страхує під час оновлень і пікового навантаження:

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap defaults 0 0' >> /etc/fstab
```

Docker з офіційного репозиторію (якщо встановлено `podman-docker`, спершу видаліть його: `dnf remove podman-docker`):

```bash
dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
dnf -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker compose version
```

## 3. Код і налаштування

```bash
git clone https://github.com/plamagnum/geo_t.git /opt/geo_t
cd /opt/geo_t
cp .env.example .env
chmod 600 .env
```

Відредагуйте `/opt/geo_t/.env` (`nano .env`):

1. Розкоментуйте рядок `COMPOSE_FILE=docker-compose.yml:docker-compose.arena.yml:docker-compose.prod.yml`.
2. Згенеруйте секрети командою `openssl rand -hex 32` (для кожного — окремо) і впишіть:
   - `JWT_SECRET`;
   - `ARENA_JWT_SECRET`;
   - `ARENA_SHARED_SECRET`.
3. Задайте надійні паролі:
   - `ADMIN_PASSWORD` (вхід учителя);
   - `ARENA_ADMIN_PASSWORD`;
   - `MONGO_EXPRESS_PASSWORD`.
4. `PASSWORD_KEY` залиште порожнім або теж згенеруйте. Якщо ви переносите дані з ноутбука, скопіюйте **ті самі** `JWT_SECRET` і `PASSWORD_KEY`, що на ноутбуці. Інакше збережені копії паролів учнів не розшифруються. Входу учнів це не завадить, а якщо ви створите сейф паролів, ці ключі вже не знадобляться.
5. `COOKIE_SECURE` і `TRUST_PROXY` змінювати не треба: серверний файл задає їх сам.
6. `LOG_RETENTION_DAYS` визначає, скільки днів зберігати IP-адреси й дані про браузери учнів (журнал входів, статистика арени). За замовчуванням 180. Це персональні дані, тож не тримайте їх довше, ніж потрібно, і повідомте учням (батькам), що сайт їх записує.

> Збережіть копію `.env` поза сервером (наприклад, у менеджері паролів). Без неї резервна копія бази відновлюється, але сесії й копії паролів у простому режимі — ні.

## 4. Образи

**Варіант А — готові образи з GitHub (рекомендовано).** Після кожного `push` у `main` GitHub Actions перевіряє тести й публікує образи в `ghcr.io/plamagnum/geo_t/{backend,frontend,parser,arena,codelab,games}`. Сервер лише завантажує їх, нічого не збираючи.

- Після першого успішного запуску CI відкрийте на GitHub: профіль → **Packages**. Для кожного пакета у **Package settings** встановіть **Change visibility → Public**. Код у репозиторії й так відкритий, а сервер зможе завантажувати образи без входу.
- Якщо пакети мають бути приватними, створіть на GitHub токен (classic) з правом `read:packages` і виконайте на сервері `docker login ghcr.io -u plamagnum`.

```bash
docker compose pull
```

**Варіант Б — збирати на сервері.** Без GitHub Actions, але повільніше (кілька хвилин) і потребує ~2 ГБ вільної пам'яті під час збирання:

```bash
docker compose build
```

## 5. Перший запуск

```bash
cd /opt/geo_t
docker compose up -d
docker compose ps                    # усі сервіси: running (healthy)
curl -s http://127.0.0.1:8080/api/health    # {"ok":true,"db":true}
docker compose logs backend | grep "кодом реєстрації"   # код реєстрації першої школи
```

## 6. nginx, SELinux і сертифікат

Дозвольте nginx звертатися до застосунку на `127.0.0.1:8080`. Без цього SELinux блокує з'єднання, і в браузері буде помилка 502:

```bash
setsebool -P httpd_can_network_connect 1
```

**Крок 1 — HTTP** (для перевірки Let's Encrypt):

```bash
DOMAIN=mapaznan.com.ua
mkdir -p /var/www/letsencrypt && restorecon -Rv /var/www/letsencrypt
sed "s/__DOMAIN__/$DOMAIN/g" /opt/geo_t/deploy/nginx/http.conf.template > /etc/nginx/conf.d/$DOMAIN.conf
nginx -t && systemctl reload nginx
```

**Сертифікат:**

```bash
dnf -y install epel-release && dnf -y install certbot
certbot certonly --webroot -w /var/www/letsencrypt -d $DOMAIN -d www.$DOMAIN
```

**Крок 2 — HTTPS:**

```bash
sed "s/__DOMAIN__/$DOMAIN/g" /opt/geo_t/deploy/nginx/https.conf.template > /etc/nginx/conf.d/$DOMAIN-ssl.conf
nginx -t && systemctl reload nginx
```

Якщо `nginx -t` пише `Address family not supported`, на сервері немає IPv6. Тоді видаліть рядки `listen [::]:...` в обох файлах.

**Автоматичне продовження сертифіката** (якщо для WordPress це вже налаштовано — пропустіть):

```bash
systemctl enable --now certbot-renew.timer
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
certbot renew --dry-run
```

Відкрийте `https://mapaznan.com.ua`. Вхід учителя: `ADMIN_LOGIN` / `ADMIN_PASSWORD` з `.env`.

Порти 80 і 443 у firewalld уже відкриті для WordPress. Інших відкривати не потрібно.

## 7. Перенесення даних з ноутбука

Резервна копія з ноутбука відновлюється на сервері тим самим скриптом, що й щоденні копії. Учні, результати, контурні карти, нотатки й завантажені зображення переносяться повністю.

**На ноутбуці** (у теці geo_t, з оновленим кодом: `git pull`):

- Linux, macOS або Git Bash у Windows:

  ```bash
  BACKUP_DIR=./backup ./deploy/backup.sh
  ```

- PowerShell (звичайне перенаправлення `>` у PowerShell псує двійкові файли, тому так):

  ```powershell
  mkdir backup\laptop
  docker compose exec mongo mongodump --archive=/tmp/mongo.archive.gz --gzip
  docker compose cp mongo:/tmp/mongo.archive.gz backup\laptop\mongo.archive.gz
  docker compose cp backend:/data/uploads backup\laptop\uploads
  tar -czf backup\laptop\uploads.tar.gz -C backup\laptop\uploads .
  ```

**Копіювання на сервер:**

```bash
scp -r backup/<тека копії> root@сервер:/root/from-laptop
```

**На сервері:**

```bash
/opt/geo_t/deploy/restore.sh /root/from-laptop
```

Скрипт попросить підтвердження (`ТАК`) і замінить дані на сервері даними з копії. Робіть це до того, як учні почнуть працювати на сервері.

Після відновлення діють облікові записи з ноутбука. Учитель входить зі **своїм старим паролем** (а не з `ADMIN_PASSWORD` з `.env`). Школи й коди реєстрації — теж ті, що були на ноутбуці.

Що **не** переноситься автоматично:
- **Дані старого geo_CO_46** (MySQL: результати, практичні, нотатки). Структура там інша, тож це окремий імпорт. Поки що збережіть дамп: `docker compose exec -T mysql mysqldump -uroot -p --all-databases > co46.sql` (у теці geo_CO_46 на ноутбуці).
- **Персонажі старої окремої арени.** Учні входять в арену через сайт, і персонажі створюються заново.

## 8. Резервні копії

Щодня о 03:30 зберігаються обидві бази (сайт і арена) та завантажені файли в `/var/backups/geo_t`. Копії зберігаються 14 днів.

```bash
cp /opt/geo_t/deploy/systemd/geo-backup.* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now geo-backup.timer
systemctl start geo-backup.service && journalctl -u geo-backup.service -n 5   # перша копія одразу
ls -lh /var/backups/geo_t/
```

- Копія на тому самому сервері не захистить від його втрати. Регулярно забирайте `/var/backups/geo_t` деінде: `scp`/`rsync` на домашній комп'ютер або `rclone` у хмару.
- Раз на кілька місяців перевіряйте відновлення (наприклад, на ноутбуці: `deploy/restore.sh <копія>`).
- Тривалість зберігання змінює `KEEP_DAYS`, теку — `BACKUP_DIR` (у `geo-backup.service`: `Environment=KEEP_DAYS=30`).

## 9. Оновлення

```bash
/opt/geo_t/deploy/update.sh            # готові образи з GitHub (варіант А)
/opt/geo_t/deploy/update.sh --build    # зібрати на сервері (варіант Б)
```

Скрипт:
1. завантажує свіжі файли з GitHub (`git pull`);
2. робить резервну копію;
3. оновлює образи й перезапускає змінені сервіси (на кілька секунд);
4. видаляє старі образи.

Оновлюйте поза уроками.

## 10. Корисні команди

```bash
cd /opt/geo_t
docker compose ps                         # стан сервісів
docker compose logs -f --tail=100 backend # журнал API (також: arena, parser, frontend, mongo)
docker compose restart backend            # перезапуск одного сервісу
docker stats --no-stream                  # пам'ять і процесор контейнерів
```

**Mongo Express** (перегляд бази) на сервері вимкнено. Щоб скористатися ним:
1. Запустіть його на час роботи: `docker compose --profile tools up -d mongo-express`.
2. Зі свого комп'ютера відкрийте тунель `ssh -L 8081:127.0.0.1:8081 root@сервер` і зайдіть на <http://localhost:8081>.
3. Після роботи зупиніть: `docker compose stop mongo-express`.

## Ресурси

Обмеження пам'яті задано в `docker-compose.prod.yml`. Разом це приблизно 2,7 ГБ максимум, а в спокої значно менше. Решта лишається WordPress і системі.

| Сервіс | Ліміт |
| --- | --- |
| mongo | 1 ГБ (кеш 0,5 ГБ) |
| backend | 512 МБ |
| parser | 384 МБ |
| arena | 256 МБ |
| codelab | 192 МБ |
| games | 192 МБ |
| frontend | 128 МБ |

Журнали контейнерів обмежено: 3 файли по 10 МБ на сервіс.

## Безпека — короткий перелік

- [ ] Усі секрети в `.env` згенеровані, паролі не стандартні; `.env` має права `600` і збережений поза сервером.
- [ ] `docker compose ps` показує порти лише на `127.0.0.1`.
- [ ] Сайт відкривається тільки через `https://`, а `http://` переадресовує на HTTPS.
- [ ] Резервні копії створюються (`systemctl list-timers geo-backup.timer`) і копіюються поза сервер.
- [ ] Учитель створив **сейф паролів** («Сейф паролів» в адмінці), а фразу записано в надійному місці.
- [ ] Вхід на сервер по SSH — за ключем, вхід паролем вимкнено.
