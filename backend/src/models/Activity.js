import mongoose from "mongoose";

// Журнал дій: входи, початок і здача тестів, ігор, карт — з IP-адресою й браузером (user-agent).
// Записи старші за LOG_RETENTION_DAYS видаляються (services/activity.js).
export const ACTIVITY_ACTIONS = ["login", "login_failed", "register", "logout", "password", "test_start", "test_submit", "game_start", "game_finish", "map_submit", "arena", "snippet", "geoquiz", "play"];

const activitySchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  // Логін, який вводили (для невдалих входів, коли такого користувача немає).
  login: { type: String, default: "" },
  action: { type: String, enum: ACTIVITY_ACTIONS, required: true },
  assignment: { type: mongoose.Schema.Types.ObjectId, ref: "Assignment", default: null },
  submission: { type: mongoose.Schema.Types.ObjectId, ref: "Submission", default: null },
  snippet: { type: mongoose.Schema.Types.ObjectId, ref: "Snippet", default: null },
  title: { type: String, default: "" },
  ip: { type: String, default: "" },
  ua: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now }
}, { versionKey: false });

activitySchema.index({ createdAt: -1 });
activitySchema.index({ ip: 1, createdAt: -1 });
activitySchema.index({ user: 1, createdAt: -1 });
activitySchema.index({ snippet: 1, createdAt: -1 }, { partialFilterExpression: { action: "snippet" } });

export const Activity = mongoose.model("Activity", activitySchema);
