import mongoose from "mongoose";
import { SUBJECT_FEATURES } from "../config.js";

// Навчальний предмет. Інші документи посилаються на нього ключем (subject: "geography"),
// тому ключ не змінюється після створення.
const subjectSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, match: /^[a-z][a-z0-9-]{1,39}$/ },
  title: { type: String, required: true, trim: true, maxlength: 60 },
  // Коротка назва для значків у списках.
  short: { type: String, trim: true, maxlength: 12, default: "" },
  color: { type: String, match: /^#[0-9a-f]{6}$/i, default: "#475569" },
  features: { type: [{ type: String, enum: SUBJECT_FEATURES }], default: [] },
  order: { type: Number, default: 100 }
}, { timestamps: true });

export const Subject = mongoose.model("Subject", subjectSchema);
