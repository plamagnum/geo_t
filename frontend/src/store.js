import { reactive } from "vue";
import { api } from "./api.js";

export const auth = reactive({ user: null, ready: false });
// Що ввімкнено на сервері: arena — адреса арени, codelab — майстерні коду, games — модуля ігор (або null, якщо не підключено).
export const features = reactive({ arena: null, codelab: null, games: null });
let featuresRequest = null;
// Запит один на весь сеанс; сторінка, якій потрібна відповідь одразу, може її дочекатися.
export function loadFeatures() {
  featuresRequest ??= fetch("/api/config")
    .then(async (res) => { if (res.ok) Object.assign(features, await res.json()); })
    .catch(() => { featuresRequest = null; });
  return featuresRequest;
}

export async function loadMe() {
  try {
    const { user } = await api.get("/api/auth/me");
    auth.user = user;
  } catch {
    auth.user = null;
  }
  auth.ready = true;
  return auth.user;
}

export async function login(login, password) {
  const { user } = await api.post("/api/auth/login", { login, password });
  auth.user = user;
  return user;
}

export async function register(data) {
  const { user } = await api.post("/api/auth/register", data);
  auth.user = user;
  return user;
}

export async function logout() {
  await api.post("/api/auth/logout").catch(() => {});
  auth.user = null;
}

// Сповіщення (toast).
export const toasts = reactive([]);
let toastId = 0;
export function notify(message, type = "ok", timeout = 3500) {
  const id = (toastId += 1);
  toasts.push({ id, message, type });
  setTimeout(() => {
    const index = toasts.findIndex((t) => t.id === id);
    if (index >= 0) toasts.splice(index, 1);
  }, timeout);
}
export const notifyError = (error) => notify(error?.message || String(error), "error", 6000);
