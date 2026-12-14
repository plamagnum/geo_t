import mongoose from "mongoose";

// Відповіді учня на запитання арени: розв'язано (золото нараховується один раз)
// і до якого часу не можна відповідати знову після помилки.
const arenaAnswerSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  question: { type: mongoose.Schema.Types.ObjectId, ref: "Question", required: true, index: true },
  solvedAt: { type: Date, default: null },
  gold: { type: Number, default: 0 },
  tries: { type: Number, default: 0 },
  wrong: { type: Number, default: 0 },
  retryAt: { type: Date, default: null }
}, { timestamps: true });

arenaAnswerSchema.index({ student: 1, question: 1 }, { unique: true });

export const ArenaAnswer = mongoose.model("ArenaAnswer", arenaAnswerSchema);
