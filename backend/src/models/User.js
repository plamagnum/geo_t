import mongoose from "mongoose";
import { GRADES } from "../config.js";

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  login: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 40 },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["student", "admin"], default: "student", index: true },
  grade: { type: Number, enum: [...GRADES, null], default: null, index: true },
  active: { type: Boolean, default: true },
  lastLoginAt: Date
}, { timestamps: true });

userSchema.methods.toPublic = function toPublic() {
  return { id: this._id, name: this.name, login: this.login, role: this.role, grade: this.grade, active: this.active, createdAt: this.createdAt, lastLoginAt: this.lastLoginAt };
};

export const User = mongoose.model("User", userSchema);
