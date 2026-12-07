import mongoose from "mongoose";

const schoolSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 200 },
  // Код, який учні вводять під час реєстрації: він визначає школу.
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 20 },
  registrationOpen: { type: Boolean, default: true }
}, { timestamps: true });

export const School = mongoose.model("School", schoolSchema);
