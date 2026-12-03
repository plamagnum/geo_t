// Тонка обгортка над fetch: JSON, помилки з текстом від сервера.
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request(method, url, body, { raw = false } = {}) {
  const options = { method, credentials: "same-origin", headers: {} };
  if (body instanceof FormData) options.body = body;
  else if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new ApiError(0, "Немає з'єднання з сервером. Перевірте інтернет.");
  }
  if (raw && res.ok) return res;
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith("/api/auth/")) window.dispatchEvent(new CustomEvent("auth:expired"));
    throw new ApiError(res.status, data?.error || `Помилка ${res.status}`, data?.details);
  }
  return data;
}

const qs = (params = {}) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? `?${new URLSearchParams(entries)}` : "";
};

export const api = {
  get: (url, params) => request("GET", url + qs(params)),
  post: (url, body) => request("POST", url, body ?? {}),
  put: (url, body) => request("PUT", url, body ?? {}),
  patch: (url, body) => request("PATCH", url, body ?? {}),
  del: (url, params) => request("DELETE", url + qs(params)),
  raw: (url, params) => request("GET", url + qs(params), undefined, { raw: true }),
  upload(file) {
    const form = new FormData();
    form.append("file", file);
    return request("POST", "/api/admin/uploads", form);
  },
  qs
};
