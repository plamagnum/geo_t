import mongoose from "mongoose";
import { hasSubject, defaultSubjectKey } from "../services/subjects.js";

const topicSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  subject: { type: String, default: defaultSubjectKey, index: true, validate: { validator: hasSubject, message: "Невідомий предмет" } },
  grade: { type: Number, default: null, index: true },
  // Тема практичної роботи (контурні карти) чи тестова тема.
  practical: { type: Boolean, default: false },
  description: { type: String, default: "", maxlength: 2000 }
}, { timestamps: true });

topicSchema.index({ title: 1, grade: 1 });

export const Topic = mongoose.model("Topic", topicSchema);
