// Генерує src/geo-data.js із даних Natural Earth (суспільне надбання).
// Використання: node tools/build-geodata.mjs <тека з geojson-файлами>
// Потрібні файли (https://github.com/nvkelso/natural-earth-vector/tree/master/geojson):
//   ne_50m_land, ne_50m_lakes, ne_50m_rivers_lake_centerlines, ne_50m_admin_0_boundary_lines_land,
//   ne_10m_land, ne_10m_lakes, ne_10m_rivers_lake_centerlines, ne_10m_rivers_europe,
//   ne_10m_admin_0_boundary_lines_land (докладна карта України)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("Вкажіть теку з geojson-файлами Natural Earth.");
  process.exit(1);
}
const read = (name) => JSON.parse(readFileSync(join(dir, `${name}.geojson`), "utf8"));
const Q = 100; // точність 0,01°

// Спрощення Дугласа — Пекера; відрізки вздовж антимеридіана й полюса зберігаються.
const simplify = (points, tolerance) => {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  // Замкнене кільце спершу ділимо в найвіддаленішій від початку точці.
  let far = points.length - 1;
  const [fx, fy] = points[0];
  const [lx, ly] = points[far];
  if (fx === lx && fy === ly) {
    let best = -1;
    points.forEach(([x, y], i) => {
      const d = Math.hypot(x - fx, y - fy);
      if (d > best) { best = d; far = i; }
    });
    keep[far] = 1;
  }
  const stack = far === points.length - 1 ? [[0, far]] : [[0, far], [far, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    let worst = -1;
    let index = -1;
    for (let i = a + 1; i < b; i += 1) {
      const [px, py] = points[i];
      const d = Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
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

const lines = (geometry) => {
  const { type, coordinates } = geometry;
  if (type === "LineString") return [coordinates];
  if (type === "MultiLineString" || type === "Polygon") return coordinates;
  if (type === "MultiPolygon") return coordinates.flat();
  return [];
};

// Відсікання багатокутника прямокутником (Сазерленд — Ходжмен).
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

// Відсікання ламаної: залишаються частини всередині прямокутника.
const clipLine = (line, [x0, y0, x1, y1]) => {
  const inside = ([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const parts = [];
  let current = [];
  line.forEach((p, i) => {
    const keep = inside(p) || (i > 0 && inside(line[i - 1])) || (i < line.length - 1 && inside(line[i + 1]));
    if (keep) current.push(p);
    else if (current.length) {
      parts.push(current);
      current = [];
    }
  });
  if (current.length) parts.push(current);
  return parts.filter((part) => part.length > 1);
};

const pack = (features, { tolerance, minArea = 0, filter = () => true, clip = null, polygons = false }) => {
  const parts = [];
  let count = 0;
  features.filter((f) => f.geometry && filter(f)).forEach((feature) => {
    let source = lines(feature.geometry);
    if (clip) {
      source = polygons
        ? source.map((ring) => clipRing(ring.slice(0, -1), clip)).filter((ring) => ring.length > 3)
        : source.flatMap((line) => clipLine(line, clip));
    }
    source.forEach((line) => {
      if (minArea && ringArea(line) < minArea) return;
      const simple = simplify(line, tolerance);
      if (simple.length < 2) return;
      count += simple.length;
      parts.push(encode(simple));
    });
  });
  return { text: parts.join(";"), count };
};

const land = pack(read("ne_50m_land").features, { tolerance: 0.045, minArea: 0.04 });
const lakes = pack(read("ne_50m_lakes").features, { tolerance: 0.045, minArea: 0.25, filter: (f) => f.properties.scalerank <= 4 });
const rivers = pack(read("ne_50m_rivers_lake_centerlines").features, { tolerance: 0.05, filter: (f) => f.properties.scalerank <= 5 && f.properties.featurecla !== "Lake Centerline" });
// Кордони подано з погляду України (FCLASS_UA), тож Крим залишається частиною України.
const borders = pack(read("ne_50m_admin_0_boundary_lines_land").features, {
  tolerance: 0.05,
  filter: (f) => {
    const ua = f.properties.FCLASS_UA;
    if (ua) return /^International/.test(ua);
    return !/^Line of control/.test(f.properties.FEATURECLA);
  }
});

// Докладніші дані (1:10 млн) для карти України.
const UA = [18.5, 42.3, 44.5, 54.6];
const uaBorderFilter = (f) => {
  const ua = f.properties.FCLASS_UA;
  if (ua) return /^International/.test(ua);
  return !/^Line of control/.test(f.properties.FEATURECLA);
};
const ukraine = {
  bbox: UA,
  land: pack(read("ne_10m_land").features, { tolerance: 0.012, minArea: 0.0004, clip: UA, polygons: true }).text,
  lakes: pack(read("ne_10m_lakes").features, { tolerance: 0.012, minArea: 0.002, clip: UA, polygons: true }).text,
  rivers: [
    pack(read("ne_10m_rivers_lake_centerlines").features, { tolerance: 0.015, clip: UA, filter: (f) => f.properties.scalerank <= 9 && f.properties.featurecla !== "Lake Centerline" }).text,
    pack(read("ne_10m_rivers_europe").features, { tolerance: 0.015, clip: UA, filter: (f) => f.properties.scalerank <= 12 }).text
  ].filter(Boolean).join(";"),
  borders: pack(read("ne_10m_admin_0_boundary_lines_land").features, { tolerance: 0.012, clip: UA, filter: uaBorderFilter }).text
};

const body = `// Автоматично згенеровано tools/build-geodata.mjs. Дані: Natural Earth (суспільне надбання).
// Координати: градуси × ${Q}, різницеве кодування; лінії розділено «;».
window.GEO_DATA = ${JSON.stringify({ scale: Q, land: land.text, lakes: lakes.text, rivers: rivers.text, borders: borders.text, detail: { ukraine } })};
`;
writeFileSync(new URL("../src/geo-data.js", import.meta.url), body);
console.log({ land: land.count, lakes: lakes.count, rivers: rivers.count, borders: borders.count, ukraine: Object.fromEntries(Object.entries(ukraine).map(([k, v]) => [k, String(v).length])), bytes: body.length });
