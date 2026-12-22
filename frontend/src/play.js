// Модуль «Ігри» (games/): каталог і статистика беруться просто з нього, за адресою /games/api/.
import { features } from "./store.js";

async function get(path) {
  const res = await fetch(`${features.games}api/${path}`).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) throw new Error(data?.error || "Ігри зараз недоступні. Спробуйте за хвилину.");
  return data;
}

export const loadGames = async () => (await get("catalog")).games;
export const loadGameStats = (params) => get(`teacher/stats?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`);
export const playUrl = (key) => `${features.games}#/play/${key}`;
