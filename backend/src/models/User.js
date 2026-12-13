import mongoose from "mongoose";
import { GRADES } from "../config.js";

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  login: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 40 },
  passwordHash: { type: String, required: true },
  // Зашифрована копія пароля учня — лише для перегляду вчителем (services/passwords.js).
  passwordEnc: { type: String, select: false },
  // Копія пароля в сейфі (services/vault.js): прочитати можна лише з майстер-фразою вчителя.
  passwordSealed: { type: String, select: false },
  role: { type: String, enum: ["student", "admin"], default: "student", index: true },
  school: { type: mongoose.Schema.Types.ObjectId, ref: "School", default: null, index: true },
  grade: { type: Number, enum: [...GRADES, null], default: null, index: true },
  classLetter: { type: String, default: "", maxlength: 3 },
  active: { type: Boolean, default: true },
  lastLoginAt: Date
}, { timestamps: true });

userSchema.methods.toPublic = function toPublic() {
  return { id: this._id, name: this.name, login: this.login, role: this.role, school: this.school, grade: this.grade, classLetter: this.classLetter || "", active: this.active, createdAt: this.createdAt, lastLoginAt: this.lastLoginAt };
};

export const User = mongoose.model("User", userSchema);
