import mongoose from "mongoose";

const assignmentSchema = new mongoose.Schema({
  kind: { type: String, enum: ["test", "map"], required: true },
  test: { type: mongoose.Schema.Types.ObjectId, ref: "Test", default: null },
  mapWork: { type: mongoose.Schema.Types.ObjectId, ref: "MapWork", default: null },
  title: { type: String, default: "", maxlength: 200 },
  note: { type: String, default: "", maxlength: 2000 },
  // Завдання бачать учні вказаних класів АБО вказані учні.
  targets: {
    grades: [{ type: Number }],
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }]
  },
  availableFrom: { type: Date, default: () => new Date() },
  dueAt: { type: Date, default: null },
  allowLate: { type: Boolean, default: true },
  active: { type: Boolean, default: true }
}, { timestamps: true });

assignmentSchema.index({ "targets.grades": 1 });
assignmentSchema.index({ "targets.students": 1 });

export const Assignment = mongoose.model("Assignment", assignmentSchema);
