// Реєстр ігор. Кожна тека src/games/<ключ>/ з manifest.json і game.js підхоплюється автоматично
// під час збирання — щоб додати гру, достатньо створити теку (див. src/games/README.md).
//
// manifest.json: { "name": "Мільйонер", "icon": "💰", "description": "…", "hints": ["fifty", "audience"] }
//   hints — підказки, які гра показує учню: "fifty" (50 на 50), "audience" (допомога залу).

const manifests = import.meta.glob("./*/manifest.json", { eager: true, import: "default" });
const scripts = import.meta.glob("./*/game.js");
const styles = import.meta.glob("./*/game.css");

const KEY = /^[a-z0-9_-]{1,50}$/;
const HINTS = ["fifty", "audience"];

export const GAMES = Object.entries(manifests)
  .map(([path, m]) => ({ key: path.split("/")[1], manifest: m }))
  .filter(({ key, manifest }) => KEY.test(key) && manifest?.name && scripts[`./${key}/game.js`])
  .map(({ key, manifest }) => ({
    key,
    name: String(manifest.name),
    icon: String(manifest.icon || "🎮"),
    description: String(manifest.description || ""),
    hints: (manifest.hints || []).filter((h) => HINTS.includes(h))
  }))
  .sort((a, b) => a.name.localeCompare(b.name, "uk"));

export const gameInfo = (key) => GAMES.find((g) => g.key === key) || null;
// «💰 Мільйонер»; для гри, якої вже немає в збірці, — її ключ.
export const gameLabel = (key) => {
  if (!key) return "";
  const g = gameInfo(key);
  return g ? `${g.icon} ${g.name}` : `🎮 ${key}`;
};

// Завантажує код і стилі гри (окремим фрагментом, лише коли учень відкриває гру).
export async function loadGame(key) {
  if (!gameInfo(key)) throw new Error(`Гру «${key}» не встановлено`);
  const [mod] = await Promise.all([scripts[`./${key}/game.js`](), styles[`./${key}/game.css`]?.()]);
  return mod.default;
}
