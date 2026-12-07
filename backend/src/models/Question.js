import mongoose from "mongoose";
import { SUBJECTS } from "../config.js";

const optionSchema = new mongoose.Schema({
  text: { type: String, default: "", maxlength: 2000 },
  image: { type: String, default: "" },
  correct: { type: Boolean, default: false }
}, { _id: false });

const questionSchema = new mongoose.Schema({
  topic: { type: mongoose.Schema.Types.ObjectId, ref: "Topic", default: null, index: true },
  subject: { type: String, enum: SUBJECTS, default: "geography", index: true },
  grade: { type: Number, default: null, index: true },
  type: { type: String, enum: ["single", "multiple"], default: "single" },
  text: { type: String, required: true, maxlength: 5000 },
  image: { type: String, default: "" },
  options: { type: [optionSchema], validate: (v) => v.length >= 2 },
  explanation: { type: String, default: "", maxlength: 5000 },
  points: { type: Number, default: 1, min: 0.5, max: 10 },
  source: { url: String, job: { type: mongoose.Schema.Types.ObjectId, ref: "ParseJob" } }
}, { timestamps: true });

questionSchema.index({ text: "text" });

export const Question = mongoose.model("Question", questionSchema);
