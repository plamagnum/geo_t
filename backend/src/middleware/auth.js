import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { User } from "../models/index.js";
import { HttpError } from "./errors.js";

export const COOKIE = "geo_token";
const MAX_AGE = 1000 * 60 * 60 * 24 * 30;

export function issueToken(res, user) {
  const token = jwt.sign({ sub: String(user._id), role: user.role }, config.jwtSecret, { expiresIn: "30d" });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: config.cookieSecure, maxAge: MAX_AGE, path: "/" });
}

export function clearToken(res) {
  res.clearCookie(COOKIE, { path: "/" });
}

// Завантажує користувача з cookie (якщо є). Не відхиляє запит.
export async function loadUser(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await User.findById(payload.sub);
    if (user && user.active) req.user = user;
  } catch {
    clearToken(res);
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return next(new HttpError(401, "Потрібно увійти"));
  next();
}

export function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return next(new HttpError(401, "Потрібно увійти"));
    if (req.user.role !== role) return next(new HttpError(403, "Недостатньо прав"));
    next();
  };
}
