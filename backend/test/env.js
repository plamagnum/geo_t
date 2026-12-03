// Підключається через --import до завантаження коду застосунку.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "geo-uploads-"));
process.env.TIMER_GRACE_SECONDS = "1";
