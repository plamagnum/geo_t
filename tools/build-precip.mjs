// Генерує frontend/public/precip-data.json — річна кількість опадів для контурних карт.
// Джерело: GPCC Precipitation Climatology Version 2022, норми 1991–2020, сітка 0,5°
// (Global Precipitation Climatology Centre, Deutscher Wetterdienst), https://opendata.dwd.de/climate_environment/GPCC/
// Файли: gpcc_normals_v2022/normals_1991_2020_v2022_05.nc.gz (світ) і, необов'язково,
// normals_1991_2020_v2022_025.nc.gz (докладніші ізогієти для карти України); розпакуйте gunzip.
// Використання: cd tools && npm install && node build-precip.mjs <normals_..._05.nc> [normals_..._025.nc]
//
// Місячні норми підсумовуються в річні; області (≥ поріг) і їхні межі — ізогієти — будуються d3-contour.
// GPCC має дані лише для суходолу: над океаном значення заповнюються сусідніми, а застосунок обрізає шар по суходолу.
import { readFileSync, writeFileSync } from "node:fs";
import { NetCDFReader } from "netcdfjs";
import { contours } from "d3-contour";

const [file, fineFile] = process.argv.slice(2);
if (!file) {
  console.error("Вкажіть шлях до normals_1991_2020_v2022_05.nc.");
  process.exit(1);
}

// Річна сума опадів на сітці; NaN — немає даних (океан).
function annualGrid(path) {
  const nc = new NetCDFReader(readFileSync(path));
  const lat = nc.getDataVariable("lat");
  const lon = nc.getDataVariable("lon");
  const months = nc.getDataVariable("precip");
  const W = lon.length;
  const H = lat.length;
  if (months.length !== 12 || lat[0] < lat[1]) throw new Error("Очікувано 12 місяців і широти з півночі на південь");
  let grid = new Float64Array(W * H);
  for (let i = 0; i < W * H; i += 1) {
    let sum = 0;
    for (const month of months) {
      const v = month[i];
      if (!(v > -1)) { sum = NaN; break; }
      sum += v;
    }
    grid[i] = sum;
  }
  // Заповнення порожніх клітинок середнім сусідів (кілька проходів). Решта — відкритий океан і глибина
  // Антарктиди, де станцій майже немає: 100 мм (полярна пустеля; океан однаково обрізається по суходолу).
  for (let pass = 0; pass < 12; pass += 1) {
    const next = Float64Array.from(grid);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        if (!Number.isNaN(grid[i])) continue;
        let s = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const yy = y + dy;
            if (yy < 0 || yy >= H) continue;
            const v = grid[yy * W + ((x + dx + W) % W)];
            if (!Number.isNaN(v)) { s += v; n += 1; }
          }
        }
        if (n) next[i] = s / n;
      }
    }
    grid = next;
  }
  for (let i = 0; i < grid.length; i += 1) if (Number.isNaN(grid[i])) grid[i] = 100;
  const step = lon[1] - lon[0];
  return { grid, W, H, toGeo: ([x, y]) => [lon[0] - step / 2 + x * step, lat[0] + step / 2 - y * step] };
}

const Q = 100;

// Спрощення Дугласа — Пекера (як у build-geodata.mjs).
const simplify = (points, tolerance) => {
  if (points.length < 5) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let index = -1;
    for (let i = a + 1; i < b; i += 1) {
      const [px, py] = points[i];
      const d = len ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / len : Math.hypot(px - ax, py - ay);
      if (d > worst) { worst = d; index = i; }
    }
    if (worst > tolerance) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
};
const encode = (points) => {
  let px = 0;
  let py = 0;
  const out = [];
  for (const [x, y] of points) {
    const qx = Math.round(x * Q);
    const qy = Math.round(y * Q);
    if (out.length && qx === px && qy === py) continue;
    out.push(qx - px, qy - py);
    px = qx;
    py = qy;
  }
  return out.join(",");
};
// Дрібні плями (менше ~4 клітинок) відкидаються.
const ringArea = (ring) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return Math.abs(a / 2);
};

// Відсікання кільця прямокутником (Сазерленд — Ходжмен).
const clipRing = (ring, [x0, y0, x1, y1]) => {
  const edges = [
    [(p) => p[0] >= x0, (p, q) => [x0, p[1] + (q[1] - p[1]) * (x0 - p[0]) / (q[0] - p[0])]],
    [(p) => p[0] <= x1, (p, q) => [x1, p[1] + (q[1] - p[1]) * (x1 - p[0]) / (q[0] - p[0])]],
    [(p) => p[1] >= y0, (p, q) => [p[0] + (q[0] - p[0]) * (y0 - p[1]) / (q[1] - p[1]), y0]],
    [(p) => p[1] <= y1, (p, q) => [p[0] + (q[0] - p[0]) * (y1 - p[1]) / (q[1] - p[1]), y1]]
  ];
  let output = ring;
  for (const [inside, cross] of edges) {
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i += 1) {
      const p = input[i];
      const q = input[(i + 1) % input.length];
      if (inside(q)) {
        if (!inside(p)) output.push(cross(p, q));
        output.push(q);
      } else if (inside(p)) output.push(cross(p, q));
    }
    if (!output.length) return [];
  }
  output.push(output[0]);
  return output;
};

const pack = ({ grid, W, H, toGeo }, thresholds, { tolerance, minArea, bbox = null, clip = null }) => {
  const out = {};
  let count = 0;
  contours().size([W, H]).thresholds(thresholds)(grid).forEach(({ value, coordinates }) => {
    const rings = coordinates.flat().map((ring) => ring.map(toGeo)).map((ring) => (clip ? clipRing(ring.slice(0, -1), clip) : ring)).filter((ring) => {
      if (ring.length < 4) return false;
      if (ringArea(ring) < minArea) return false;
      if (!bbox) return true;
      return ring.some(([x, y]) => x >= bbox[0] && x <= bbox[2] && y >= bbox[1] && y <= bbox[3]);
    });
    out[value] = rings.map((ring) => {
      const simple = simplify(ring, tolerance);
      count += simple.length;
      return encode(simple);
    }).join(";");
  });
  return { out, count };
};

// Класи для палітри й шару; ізогієти — межі тих самих областей.
const CLASSES = [250, 500, 1000, 2000];
const coarse = annualGrid(file);
const world = pack(coarse, CLASSES, { tolerance: 0.1, minArea: 1 });
// Для карти України — додаткові ізогієти 400–800 мм.
const UA = [18.5, 42.3, 44.5, 54.6];
const fine = fineFile ? annualGrid(fineFile) : coarse;
const ukraine = pack(fine, [300, 400, 500, 600, 700, 800, 1000, 1200], { tolerance: 0.04, minArea: 0.05, bbox: UA });
// Заливка класів для України — з тієї ж сітки, що й ізогієти (вирізано з запасом 1°).
const ukraineBands = pack(fine, CLASSES, { tolerance: 0.04, minArea: 0.02, clip: [UA[0] - 1, UA[1] - 1, UA[2] + 1, UA[3] + 1] });

const body = JSON.stringify({
  scale: Q,
  source: "GPCC Precipitation Climatology v2022, 1991–2020 (DWD)",
  classes: CLASSES,
  bands: world.out,
  detail: { ukraine: { bbox: UA, lines: ukraine.out, bands: ukraineBands.out } }
});
writeFileSync(new URL("../frontend/public/precip-data.json", import.meta.url), body);
console.log({ points: world.count, ukraine: ukraine.count + ukraineBands.count, bytes: body.length });
