import mongoose from "mongoose";

const parsedOptionSchema = new mongoose.Schema({
  text: String,
  image: String,
  correct: Boolean
}, { _id: false });

const parsedItemSchema = new mongoose.Schema({
  text: String,
  image: String,
  type: { type: String, enum: ["single", "multiple"], default: "single" },
  options: [parsedOptionSchema],
  explanation: String,
  sourceUrl: String,
  imported: { type: Boolean, default: false }
});

const parseJobSchema = new mongoose.Schema({
  status: { type: String, enum: ["queued", "running", "done", "error"], default: "queued", index: true },
  input: {
    urls: [String],
    html: { type: String, default: "" },
    baseUrl: { type: String, default: "" },
    preset: { type: String, default: "generic" },
    selectors: { type: mongoose.Schema.Types.Mixed, default: {} },
    followPagination: { type: Boolean, default: false },
    maxPages: { type: Number, default: 1 }
  },
  topic: { type: mongoose.Schema.Types.ObjectId, ref: "Topic", default: null },
  grade: { type: Number, default: null },
  items: [parsedItemSchema],
  log: [String],
  pageTitle: { type: String, default: "" },
  error: { type: String, default: "" },
  startedAt: Date,
  finishedAt: Date,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
}, { timestamps: true });

export const ParseJob = mongoose.model("ParseJob", parseJobSchema);
