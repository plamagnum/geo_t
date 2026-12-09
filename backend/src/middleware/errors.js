import mongoose from "mongoose";

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Express 4 не ловить помилки async-обробників — обгортаємо їх.
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const notFound = (what = "Запис") => new HttpError(404, `${what} не знайдено`);

// Перевірка тіла запиту схемою zod.
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    throw new HttpError(400, details[0] ? `${details[0].path || "дані"}: ${details[0].message}` : "Некоректні дані", details);
  }
  return result.data;
}

export function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  let status = err.status || 500;
  let message = err.message || "Помилка сервера";
  if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = "Некоректний ідентифікатор";
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join("; ");
  } else if (err.code === 11000) {
    status = 409;
    message = "Такий запис уже існує";
  } else if (err.type === "entity.too.large") {
    status = 413;
    message = "Занадто великий запит";
  } else if (err.name === "MulterError") {
    status = 400;
    message = err.code === "LIMIT_FILE_SIZE" ? `Файл завеликий (макс. ${req.fileLimitMb || 5} МБ)` : err.message;
  }
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && process.env.NODE_ENV === "production" ? "Помилка сервера" : message, details: err.details });
}
