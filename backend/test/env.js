// Підключається через --import до завантаження коду застосунку.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "geo-uploads-"));
process.env.TIMER_GRACE_SECONDS = "1";
// Арена: спільний секрет (≥ 32 символи) — для тестів квитків і внутрішнього API.
process.env.ARENA_SHARED_SECRET = "test-arena-shared-secret-0123456789abcdef";
// Модуль «Ігри»: у тестах замість нього — підставний сервер (play.test.js).
process.env.GAMES_URL = "/games/";
process.env.GAMES_API_URL = "http://127.0.0.1:39117";
