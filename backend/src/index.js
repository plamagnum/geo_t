import { createApp } from "./app.js";
import { connectDb } from "./db.js";
import { config } from "./config.js";
import { ensureAdmin, migrate } from "./seed.js";
import { startActivityCleanup } from "./services/activity.js";
import { ensureUploadDirs } from "./services/uploads.js";
import { cleanupRuns } from "./services/geoquiz/runs.js";

if (!config.jwtSecret) {
  console.error("JWT_SECRET не задано");
  process.exit(1);
}

if (config.arenaSecret && config.arenaSecret.length < 32) {
  console.error("ARENA_SHARED_SECRET має містити щонайменше 32 символи (згенеруйте: openssl rand -hex 32)");
  process.exit(1);
}

await ensureUploadDirs();
for (let attempt = 1; ; attempt += 1) {
  try {
    await connectDb();
    break;
  } catch (error) {
    if (attempt >= 10) throw error;
    console.log(`MongoDB недоступна (${error.message}), повтор через 3 с…`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
await ensureAdmin();
await migrate();
startActivityCleanup();
// Покинуті вільні ігри «Вгадай на карті».
setInterval(() => cleanupRuns().catch((err) => console.error("Очищення ігор:", err.message)), 6 * 3600_000).unref();
const app = createApp();
app.listen(config.port, () => console.log(`API слухає порт ${config.port}`));
