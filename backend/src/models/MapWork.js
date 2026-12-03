import mongoose from "mongoose";
import { MAP_KEYS } from "../config.js";

const mapWorkSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  topic: { type: mongoose.Schema.Types.ObjectId, ref: "Topic", default: null },
  grade: { type: Number, default: null, index: true },
  baseMap: { type: String, enum: MAP_KEYS, required: true },
  instructions: { type: String, default: "", maxlength: 3000 },
  tasks: [{ type: String, maxlength: 500 }],
  maxScore: { type: Number, default: 12, min: 1, max: 100 }
}, { timestamps: true });

export const MapWork = mongoose.model("MapWork", mapWorkSchema);
