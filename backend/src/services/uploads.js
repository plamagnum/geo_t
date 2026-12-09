import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";
import { config } from "../config.js";
import { HttpError } from "../middleware/errors.js";

const EXT = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/svg+xml": ".svg" };

export async function ensureUploadDirs() {
  await fs.mkdir(path.join(config.uploadDir, "images"), { recursive: true });
  await fs.mkdir(path.join(config.uploadDir, "maps"), { recursive: true });
  await fs.mkdir(path.join(config.uploadDir, "parsed"), { recursive: true });
  await fs.mkdir(path.join(config.uploadDir, "scratch"), { recursive: true });
}

const randomName = (ext) => `${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}${ext}`;

export const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(config.uploadDir, "images")),
    filename: (req, file, cb) => cb(null, randomName(EXT[file.mimetype] || ".bin"))
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(new HttpError(400, "Дозволені лише зображення PNG, JPG, GIF, WEBP, SVG")))
});

// Зберігає PNG, переданий як data URL (знімок контурної карти).
export async function saveDataUrlPng(dataUrl, folder = "maps") {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!match) throw new HttpError(400, "Некоректне зображення карти");
  const buffer = Buffer.from(match[1], "base64");
  if (buffer.length > 6 * 1024 * 1024) throw new HttpError(413, "Зображення карти завелике");
  if (buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new HttpError(400, "Це не PNG");
  const name = randomName(".png");
  await fs.writeFile(path.join(config.uploadDir, folder, name), buffer);
  return `/uploads/${folder}/${name}`;
}

// Файл у пам'яті (multer.memoryStorage) — для перевірки перед збереженням (проєкти Scratch).
export const memoryUpload = (maxBytes) => {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1 }, defParamCharset: "utf8" }).single("file");
  return (req, res, next) => {
    req.fileLimitMb = Math.round(maxBytes / 1024 / 1024);
    upload(req, res, next);
  };
};

export async function saveBuffer(buffer, folder, ext) {
  const name = randomName(ext);
  await fs.mkdir(path.join(config.uploadDir, folder), { recursive: true });
  await fs.writeFile(path.join(config.uploadDir, folder, name), buffer);
  return `/uploads/${folder}/${name}`;
}

// Назва файлу для показу: без шляху й службових символів.
export const cleanFileName = (name) => String(name || "").replace(/^.*[\\/]/, "").replace(/[\u0000-\u001f<>:"|?*]/g, "").slice(0, 120) || "project.sb3";

// Усі файли, що належать роботі учня: знімок карти й проєкти Scratch.
export const submissionFiles = (sub) => [
  sub.mapImage,
  ...(sub.items || []).map((i) => i.text).filter((t) => typeof t === "string" && t.startsWith("/uploads/scratch/"))
].filter(Boolean);

export async function removeUpload(url) {
  if (!url || !url.startsWith("/uploads/")) return;
  const file = path.join(config.uploadDir, url.slice("/uploads/".length));
  if (!file.startsWith(config.uploadDir + path.sep)) return;
  await fs.unlink(file).catch(() => {});
}
