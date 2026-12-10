// Генерує frontend/public/ukraine-data.json — тематичні шари контурної карти України (8 клас):
//   relief     — смуги висот (гіпсометрія) за моделлю ICON-EU (DWD Open Data, висоти згладжені до ≈6,5 км);
//   oblasts    — межі областей і точки для підписів (Natural Earth, суспільне надбання);
//   tectonics  — тектонічні структури: шкільна схема, контури задано вручну нижче й обрізано кордоном України.
// Використання:
//   python3 tools/icon-grid.py <тека з HSURF/CLAT/CLON.grib2> icon.json
//   cd tools && npm install && node build-ukraine.mjs icon.json <ne_10m_admin_1_states_provinces.geojson>
import { readFileSync, writeFileSync } from "node:fs";
import { contours } from "d3-contour";

const [iconFile, admin1File] = process.argv.slice(2);
if (!iconFile || !admin1File) {
  console.error("Вкажіть icon.json і ne_10m_admin_1_states_provinces.geojson.");
  process.exit(1);
}
const Q = 100;
// Рамка карти України з запасом.
const FRAME = [19.5, 42.5, 43.5, 54.0];

// ------------------------------------------------------------ Допоміжне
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
const ringArea = (ring) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return Math.abs(a / 2);
};
// Рядки d3-contour ідуть згори вниз (з півночі на південь).
const contourRings = (values, W, H, threshold, toGeo, { tolerance, minArea }) => {
  const [shape] = contours().size([W, H]).thresholds([threshold])(values);
  return shape.coordinates.flat()
    .map((ring) => ring.map(toGeo))
    .filter((ring) => ring.length > 3 && ringArea(ring) >= minArea)
    .map((ring) => simplify(ring, tolerance));
};
const pack = (rings) => rings.map(encode).join(";");
let points = 0;
const count = (rings) => { rings.forEach((r) => { points += r.length; }); return rings; };

// ---------------------------------------------------------- Рельєф (висоти)
const icon = JSON.parse(readFileSync(iconFile, "utf8"));
const RELIEF = [100, 200, 300, 500, 1000];
const relief = {};
{
  const { lon0, lat0, dx, dy, nx, ny } = icon;
  const i0 = Math.max(0, Math.floor((FRAME[0] - lon0) / dx));
  const i1 = Math.min(nx - 1, Math.ceil((FRAME[2] - lon0) / dx));
  const j0 = Math.max(0, Math.floor((FRAME[1] - lat0) / dy));
  const j1 = Math.min(ny - 1, Math.ceil((FRAME[3] - lat0) / dy));
  const W = i1 - i0 + 1;
  const H = j1 - j0 + 1;
  const values = new Float64Array(W * H);
  for (let y = 0; y < H; y += 1) {
    const row = icon.HSURF[j1 - y];
    for (let x = 0; x < W; x += 1) values[y * W + x] = row[i0 + x];
  }
  // Значення — у центрах клітинок: x = 0,5 ↔ lon0 + i0·dx.
  const toGeo = ([x, y]) => [lon0 + (i0 + x - 0.5) * dx, lat0 + (j1 - y + 0.5) * dy];
  RELIEF.forEach((h) => { relief[h] = pack(count(contourRings(values, W, H, h, toGeo, { tolerance: 0.025, minArea: 0.004 }))); });
}

// ------------------------------------------------------------------ Області
const admin1 = JSON.parse(readFileSync(admin1File, "utf8")).features
  .filter((f) => f.properties.iso_3166_2?.startsWith("UA-"));
// Короткі назви для підписів (Крим і Севастополь — Україна).
const NAMES = {
  "UA-05": "Вінницька", "UA-07": "Волинська", "UA-09": "Луганська", "UA-12": "Дніпропетровська", "UA-14": "Донецька",
  "UA-18": "Житомирська", "UA-21": "Закарпатська", "UA-23": "Запорізька", "UA-26": "Івано-Франківська", "UA-30": "м. Київ",
  "UA-32": "Київська", "UA-35": "Кіровоградська", "UA-40": "м. Севастополь", "UA-43": "АР Крим", "UA-46": "Львівська",
  "UA-48": "Миколаївська", "UA-51": "Одеська", "UA-53": "Полтавська", "UA-56": "Рівненська", "UA-59": "Сумська",
  "UA-61": "Тернопільська", "UA-63": "Харківська", "UA-65": "Херсонська", "UA-68": "Хмельницька", "UA-71": "Черкаська",
  "UA-74": "Чернігівська", "UA-77": "Чернівецька"
};
// Точки підписів, де центр NE незручний (зміщено вручну).
const LABEL_AT = { "UA-30": null, "UA-40": null, "UA-32": [30.0, 50.95], "UA-43": [34.3, 45.35], "UA-26": [24.55, 48.75] };
if (admin1.length !== 27) throw new Error(`Очікувалось 27 одиниць, знайдено ${admin1.length}`);
const polys = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
// Внутрішні межі — відрізки, спільні для двох одиниць.
const key = ([x, y]) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
const segments = new Map();
admin1.forEach((f, id) => {
  polys(f.geometry).forEach((poly) => poly.forEach((ring) => {
    for (let k = 1; k < ring.length; k += 1) {
      const a = key(ring[k - 1]);
      const b = key(ring[k]);
      if (a === b) continue;
      const s = a < b ? `${a}|${b}` : `${b}|${a}`;
      const entry = segments.get(s) || { owners: new Set(), a: ring[k - 1], b: ring[k] };
      entry.owners.add(id);
      segments.set(s, entry);
    }
  }));
});
// Збираємо внутрішні відрізки в ламані.
const inner = [...segments.values()].filter((s) => s.owners.size > 1);
const byPoint = new Map();
inner.forEach((s, i) => {
  [key(s.a), key(s.b)].forEach((k) => byPoint.set(k, [...(byPoint.get(k) || []), i]));
});
const used = new Uint8Array(inner.length);
const lines = [];
inner.forEach((s, start) => {
  if (used[start]) return;
  used[start] = 1;
  const line = [s.a, s.b];
  for (const dir of [1, -1]) {
    for (;;) {
      const end = dir > 0 ? line[line.length - 1] : line[0];
      const next = (byPoint.get(key(end)) || []).find((i) => !used[i]);
      if (next === undefined || (byPoint.get(key(end)) || []).length > 2) break;
      used[next] = 1;
      const seg = inner[next];
      const point = key(seg.a) === key(end) ? seg.b : seg.a;
      if (dir > 0) line.push(point);
      else line.unshift(point);
    }
  }
  lines.push(simplify(line, 0.008));
});
count(lines);
const labels = admin1.map((f) => {
  const iso = f.properties.iso_3166_2;
  const at = iso in LABEL_AT ? LABEL_AT[iso] : [f.properties.longitude, f.properties.latitude];
  return at ? [NAMES[iso], Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100] : null;
}).filter(Boolean);

// ---------------------------------------------------- Маска території України
const STEP = 0.02;
const M = { lon0: 21.9, lat0: 44.2, nx: Math.round((40.4 - 21.9) / STEP), ny: Math.round((52.5 - 44.2) / STEP) };
const rasterize = (rings) => {
  // Заповнення рядками: парність перетинів з ребрами всіх кілець.
  const mask = new Uint8Array(M.nx * M.ny);
  for (let row = 0; row < M.ny; row += 1) {
    const lat = M.lat0 + (row + 0.5) * STEP;
    const xs = [];
    rings.forEach((ring) => {
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k, k += 1) {
        const [x1, y1] = ring[j];
        const [x2, y2] = ring[k];
        if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + (lat - y1) / (y2 - y1) * (x2 - x1));
      }
    });
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - M.lon0) / STEP - 0.5));
      const c1 = Math.min(M.nx - 1, Math.floor((xs[k + 1] - M.lon0) / STEP - 0.5));
      for (let c = c0; c <= c1; c += 1) mask[row * M.nx + c] = 1;
    }
  }
  return mask;
};
// Кожну одиницю растеризуємо окремо, щоб парність не «вирізала» Київ із Київської області.
const ukraine = new Uint8Array(M.nx * M.ny);
admin1.forEach((f) => polys(f.geometry).forEach((poly) => {
  rasterize(poly).forEach((v, i) => { if (v) ukraine[i] = 1; });
}));

// ------------------------------------------------- Тектонічні структури (схема)
// Порядок важливий: наступна структура перекриває попередні. Контури — наближені, як на шкільній карті.
const TECTONICS = [
  ["blackSea", [[26.5, 48.3], [33.0, 48.3], [38.6, 47.6], [38.6, 45.8], [33.0, 45.4], [28.0, 44.8], [26.5, 45.3]]],
  ["scythian", [[31.0, 46.15], [33.0, 46.4], [35.0, 46.5], [36.0, 46.3], [37.4, 45.6], [37.2, 44.6], [35.6, 44.6], [33.3, 44.2], [32.0, 45.0], [31.0, 45.5]]],
  ["volynPodillia", [[21.5, 52.6], [27.5, 52.6], [27.5, 49.0], [28.6, 48.1], [28.2, 47.3], [21.5, 47.3]]],
  ["voronezh", [[31.0, 53.0], [41.0, 53.0], [41.0, 48.95], [38.5, 49.1], [37.0, 49.8], [34.0, 51.2], [31.0, 52.1]]],
  // Північно-східний край щита заходить під западину: її контур (далі в списку) задає межу без щілин.
  ["shield", [[26.4, 52.2], [29.7, 52.2], [30.9, 52.0], [30.8, 51.0], [31.8, 50.2], [33.5, 49.6], [35.2, 49.0], [36.6, 48.75], [37.6, 48.4],
    [38.0, 47.6], [38.6, 47.1], [37.6, 46.8], [36.8, 46.6], [35.6, 46.8], [35.2, 47.2], [33.5, 47.3], [31.5, 47.5], [30.0, 47.7],
    [28.9, 47.95], [28.0, 48.35], [27.2, 49.2], [26.6, 50.3], [26.1, 51.0]]],
  ["dnieperDonets", [[29.7, 52.3], [30.8, 52.3], [32.2, 52.1], [33.6, 51.55], [35.0, 50.95], [36.6, 50.25], [38.0, 49.65], [38.8, 49.25],
    [38.3, 48.85], [37.1, 48.75], [36.2, 48.5], [35.0, 48.75], [33.5, 49.25], [31.8, 49.75], [30.7, 50.45], [30.2, 51.1]]],
  ["donets", [[37.15, 47.95], [37.3, 48.6], [37.8, 48.95], [38.6, 49.1], [39.5, 48.95], [40.4, 48.75], [40.4, 47.85], [39.2, 47.65], [38.2, 47.6], [37.6, 47.75]]],
  ["preCarpathian", [[23.2, 50.45], [24.0, 49.72], [24.8, 49.12], [25.9, 48.37], [26.5, 48.05], [25.4, 47.7], [25.25, 48.15], [24.65, 48.6],
    [24.05, 48.95], [23.4, 49.3], [22.55, 49.42], [22.4, 49.85]]],
  ["carpathian", [[22.55, 49.42], [23.4, 49.3], [24.05, 48.95], [24.65, 48.6], [25.25, 48.15], [25.4, 47.7], [24.0, 47.75], [23.5, 48.1],
    [22.9, 48.5], [22.3, 48.85], [22.1, 49.2]]],
  ["transcarpathian", [[22.0, 49.0], [22.3, 48.85], [22.9, 48.5], [23.5, 48.1], [24.0, 47.75], [22.8, 47.75], [22.0, 48.1]]],
  ["crimean", [[33.35, 44.45], [33.75, 44.35], [34.4, 44.5], [35.1, 44.75], [35.65, 44.95], [35.55, 45.15], [34.5, 45.0], [33.8, 44.85], [33.5, 44.72]]]
];
const owner = new Int16Array(M.nx * M.ny).fill(-1);
TECTONICS.forEach(([, ring], index) => {
  rasterize([ring]).forEach((v, i) => { if (v && ukraine[i]) owner[i] = index; });
});
const tectonics = {};
{
  const { nx: W, ny: H } = M;
  const toGeo = ([x, y]) => [M.lon0 + x * STEP, M.lat0 + (H - y) * STEP];
  TECTONICS.forEach(([name], index) => {
    const values = new Float64Array(W * H);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) values[y * W + x] = owner[(H - 1 - y) * W + x] === index ? 1 : 0;
    tectonics[name] = pack(count(contourRings(values, W, H, 0.5, toGeo, { tolerance: 0.012, minArea: 0.002 })));
  });
}

const body = JSON.stringify({
  scale: Q,
  source: {
    relief: "Висоти: модель ICON-EU, DWD Open Data (згладжено до ≈6,5 км, тому вершини нижчі за справжні)",
    oblasts: "Межі областей: Natural Earth",
    tectonics: "Тектонічні структури: спрощена шкільна схема"
  },
  relief,
  oblasts: { lines: pack(lines), labels },
  tectonics
});
writeFileSync(new URL("../frontend/public/ukraine-data.json", import.meta.url), body);
console.log({ points, bytes: body.length, lines: lines.length, labels: labels.length });
