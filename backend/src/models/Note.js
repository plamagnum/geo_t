import mongoose from "mongoose";

// Особисті нотатки учня: бачить і змінює лише він сам.
const noteSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  content: { type: String, default: "", maxlength: 20000 },
  subject: { type: String, default: "" },
  pinned: { type: Boolean, default: false }
}, { timestamps: true });

noteSchema.index({ student: 1, pinned: -1, updatedAt: -1 });

export const Note = mongoose.model("Note", noteSchema);
