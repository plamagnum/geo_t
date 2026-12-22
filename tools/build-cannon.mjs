// Готує гру «Морський дозор» (games/library/cannon-sea) з frontend/public/geo-data.json:
//   world.svg, blacksea.svg — суходіл; cannon.json → spots і tracks — місця у відкритому морі.
// Використання: node tools/build-cannon.mjs [ne_10m_land.geojson]   (після зміни вікон карти, windows, у cannon.json)
// Файл Natural Earth (https://github.com/nvkelso/natural-earth-vector/tree/master/geojson) потрібен лише для blacksea.svg.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const dir = join(root, "games/library/cannon-sea");
const geo = JSON.parse(readFileSync(join(root, "frontend/public/geo-data.json"), "utf8"));

const rings = (text) => text.split(";").filter(Boolean).map((ring) => {
  const n = ring.split(",").map(Number);
  let x = 0; let y = 0; const out = [];
  for (let i = 0; i < n.length; i += 2) { x += n[i]; y += n[i + 1]; out.push([x / geo.scale, y / geo.scale]); }
  return out;
});
const land = rings(geo.land);

function svg(file, [west, south, east, north], polygons, minSize) {
  const inside = polygons.filter((r) => {
    const xs = r.map((p) => p[0]); const ys = r.map((p) => p[1]);
    return Math.max(...xs) > west && Math.min(...xs) < east && Math.max(...ys) > south && Math.min(...ys) < north && Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= minSize;
  });
  // Одиниця малюнка — градус; y росте вниз, тому широта з мінусом.
  const d = inside.map((r) => `M${r.map(([x, y]) => `${+x.toFixed(2)} ${+(-y).toFixed(2)}`).join("L")}Z`).join("");
  const w = east - west; const h = north - south;
  writeFileSync(join(dir, file), `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 20}" height="${h * 20}" viewBox="${west} ${-north} ${w} ${h}"><rect x="${west}" y="${-north}" width="${w}" height="${h}" fill="#cfe6f3"/><path d="${d}" fill="#efe3c2" stroke="#9c8a5c" stroke-width="${w / 1500}" stroke-linejoin="round"/></svg>\n`);
  return inside.length;
}
console.log("world.svg, контурів:", svg("world.svg", [-180, -90, 180, 90], land, 0.6));
if (process.argv[2]) {
  // Залишаємо лише берег біля вікна: решту контуру материка стягуємо до його країв.
  const [west, south, east, north] = [26, 39, 43, 49];
  const clip = (ring, inside, cross) => ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return [...(inside(p) ? [p] : []), ...(inside(p) !== inside(q) ? [cross(p, q)] : [])];
  });
  const atX = (x) => (p, q) => [x, p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0])];
  const atY = (y) => (p, q) => [p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]), y];
  const box = (ring) => clip(clip(clip(clip(ring, (p) => p[0] >= west, atX(west)), (p) => p[0] <= east, atX(east)), (p) => p[1] >= south, atY(south)), (p) => p[1] <= north, atY(north));
  const fine = JSON.parse(readFileSync(process.argv[2], "utf8")).features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates)).map((p) => box(p[0])).filter((r) => r.length > 3);
  console.log("blacksea.svg, контурів:", svg("blacksea.svg", [west, south, east, north], fine, 0.05));
}

const onLand = (lon, lat) => {
  let inside = false;
  for (const r of land) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) {
      const [xi, yi] = r[i]; const [xj, yj] = r[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
};
const cache = new Map();
const open = (lat, lon, clear) => {
  const key = `${lat} ${lon} ${clear}`;
  if (!cache.has(key)) cache.set(key, ![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]].some(([a, b]) => onLand(lon + a * clear, lat + b * clear)));
  return cache.get(key);
};

const data = JSON.parse(readFileSync(join(dir, "cannon.json"), "utf8"));
for (const [key, w] of Object.entries(data.windows)) {
  const [west, south, east, north] = w.box;
  const margin = w.grid * 0.6;
  const inBox = (lat, lon) => lat >= south + margin && lat <= north - margin && lon >= west + margin && lon <= east - margin;
  const steps = (from, to, step) => { const out = []; for (let v = Math.ceil(from / step) * step; v <= to; v += step) out.push(v); return out; };
  const pick = (step, clear, test = () => true) => steps(south, north, step).flatMap((lat) => steps(west, east, step).filter((lon) => inBox(lat, lon) && test(lat, lon) && open(lat, lon, clear)).map((lon) => [lat, lon]));
  // cross — на перетині ліній сітки, between — між лініями.
  w.cross = pick(w.grid, w.clear);
  const between = pick(1, w.clear, (lat, lon) => (w.grid < 5 ? lat % w.grid !== 0 || lon % w.grid !== 0 : lat % 5 !== 0 && lon % 5 !== 0));
  const every = Math.max(1, Math.floor(between.length / 40));
  w.between = between.filter((_, i) => i % every === 0).slice(0, 40);
  // Курси: старт і три ходи по w.grid градусів у відкритому морі.
  w.tracks = w.tracksOff ? [] : [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([a, b]) => pick(w.grid, w.clear).filter(([lat, lon]) => [1, 2, 3].every((k) => inBox(lat + a * k * w.grid, lon + b * k * w.grid) && open(lat + a * k * w.grid, lon + b * k * w.grid, w.clear) && open(lat + a * (k - 0.5) * w.grid, lon + b * (k - 0.5) * w.grid, 1))).map(([lat, lon]) => [lat, lon, a, b]));
  console.log(key, "перетини", w.cross.length, "між лініями", w.between.length, "курси", w.tracks.length);
}
const text = JSON.stringify(data, null, 2).replace(/\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)*)\s+\]/g, (_, n) => `[${n.replace(/\s+/g, " ")}]`).replace(/(\[-?\d[^\]]*\],)\n\s+(?=\[-?\d)/g, "$1 ");
writeFileSync(join(dir, "cannon.json"), `${text}\n`);
