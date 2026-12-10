// Рушій контурної карти: основа (суходіл, вода, кордони, сітка), позначки учня, масштаб, інструменти.
// Не залежить від Vue: компонент OutlineEditor.vue лише керує ним.
import { MAPS } from "./maps.js";
import { STAMPS, COLORS, circle } from "./stamps.js";
import { ZONES, MAP_ZONES } from "./zones.js";
import { PRECIP_CLASSES, PRESSURE_BELTS, WINDS, PRECIP_POINTS } from "./precip.js";
import { RELIEF_CLASSES, TECTONICS, TECTONIC_LABELS, MINERALS, ECONOMY } from "./ukraine.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const W = 1000;

// ------------------------------------------------------------------- Дані
let geoPromise = null;
export function loadGeoData() {
  if (!geoPromise) {
    geoPromise = fetch("/geo-data.json").then((r) => {
      if (!r.ok) throw new Error("Не вдалося завантажити контури материків");
      return r.json();
    }).catch((error) => {
      geoPromise = null;
      throw error;
    });
  }
  return geoPromise;
}

const decode = (text, scale) => (text ? text.split(";").map((part) => {
  const numbers = part.split(",");
  const points = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    x += Number(numbers[i]);
    y += Number(numbers[i + 1]);
    points.push([x / scale, y / scale]);
  }
  return points;
}) : []);

const decoded = new Map();
function layerData(data, detail) {
  const key = detail || "world";
  if (!decoded.has(key)) {
    const source = detail ? data.detail[detail] : data;
    decoded.set(key, {
      clip: detail ? source.bbox : null,
      land: decode(source.land, data.scale),
      lakes: decode(source.lakes, data.scale),
      rivers: decode(source.rivers, data.scale),
      borders: decode(source.borders, data.scale)
    });
  }
  return decoded.get(key);
}

// ------------------------------------------------------- Побудова основи карти
const bases = new Map();
export function buildBase(data, key) {
  if (bases.has(key)) return bases.get(key);
  const map = MAPS[key];
  const H = W / map.aspect;
  const hw = map.half;
  const hh = hw / map.aspect;
  const [ox, oy] = map.offset || [0, 0];
  const project = (lon, lat) => {
    const [x, y] = map.projection(lon, lat);
    return [(x - ox + hw) / (2 * hw) * W, (oy + hh - y) / (2 * hh) * H];
  };
  const layers = layerData(data, map.detail);
  const visible = (points) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    points.forEach(([x, y]) => {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    });
    return x1 > -W * 0.05 && x0 < W * 1.05 && y1 > -H * 0.05 && y0 < H * 1.05;
  };
  // Штучні ребра (шов 180°, полюс, межа вирізаного фрагмента) не обводимо.
  const clip = layers.clip;
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const artificial = (a, b) => (Math.abs(a[0]) > 179.99 && Math.abs(b[0]) > 179.99)
    || (a[1] < -89.99 && b[1] < -89.99)
    || (clip && ((near(a[0], clip[0]) && near(b[0], clip[0])) || (near(a[0], clip[2]) && near(b[0], clip[2]))
      || (near(a[1], clip[1]) && near(b[1], clip[1])) || (near(a[1], clip[3]) && near(b[1], clip[3]))));
  const addPolygons = (rings, fillPath, strokePath) => {
    rings.forEach((ring) => {
      const points = ring.map(([lon, lat]) => project(lon, lat));
      if (!visible(points)) return;
      points.forEach(([x, y], k) => (k ? fillPath.lineTo(x, y) : fillPath.moveTo(x, y)));
      fillPath.closePath();
      let pen = false;
      for (let k = 1; k < ring.length; k += 1) {
        if (artificial(ring[k - 1], ring[k])) {
          pen = false;
          continue;
        }
        if (!pen) strokePath.moveTo(points[k - 1][0], points[k - 1][1]);
        strokePath.lineTo(points[k][0], points[k][1]);
        pen = true;
      }
    });
  };
  const addLines = (lines, path) => {
    lines.forEach((line) => {
      const points = line.map(([lon, lat]) => project(lon, lat));
      if (!visible(points)) return;
      points.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
    });
  };
  const land = new Path2D();
  const coast = new Path2D();
  const lakes = new Path2D();
  const lakeShore = new Path2D();
  const rivers = new Path2D();
  const borders = new Path2D();
  addPolygons(layers.land, land, coast);
  addPolygons(layers.lakes, lakes, lakeShore);
  addLines(layers.rivers, rivers);
  addLines(layers.borders, borders);

  const g = map.grid;
  const sampleStep = g / 10;
  const graticule = new Path2D();
  const gridLines = [];
  for (let lon = -180; lon < 180; lon += g) {
    const points = [];
    for (let lat = -90; lat <= 90.0001; lat += sampleStep) points.push(project(lon, Math.min(90, lat)));
    if (!visible(points)) continue;
    points.forEach(([x, y], k) => (k ? graticule.lineTo(x, y) : graticule.moveTo(x, y)));
    gridLines.push({ kind: "lon", value: lon, points });
  }
  for (let lat = -90 + g; lat < 90; lat += g) {
    if (Math.abs(lat) > 85) continue;
    const points = [];
    for (let lon = -180; lon <= 180.0001; lon += sampleStep) points.push(project(lon, lat));
    if (!visible(points)) continue;
    points.forEach(([x, y], k) => (k ? graticule.lineTo(x, y) : graticule.moveTo(x, y)));
    gridLines.push({ kind: "lat", value: lat, points });
  }
  const parallel = (lat) => {
    const path = new Path2D();
    for (let lon = -180, k = 0; lon <= 180.0001; lon += 0.5, k += 1) {
      const [x, y] = project(lon, lat);
      if (k) path.lineTo(x, y);
      else path.moveTo(x, y);
    }
    return path;
  };
  const equator = parallel(0);
  const special = new Path2D();
  [23.44, -23.44, 66.56, -66.56].forEach((lat) => special.addPath(parallel(lat)));
  const place = (list) => list.map(([name, lon, lat, type]) => {
    const [x, y] = project(lon, lat);
    return { name, x, y, type };
  });
  const answers = place(map.answers);
  // Підписи для перевірки роботи «Опади»: лише ті, що потрапляють у рамку карти.
  const precipAnswers = place(PRECIP_POINTS.filter((p) => !p[4] || p[4].includes(key))).filter(({ x, y }) => x > 0 && x < W && y > 0 && y < H);
  const base = { key, title: map.title, detail: map.detail, grid: map.grid, W, H, project, visible, artificial, precipAnswers, land, coast, lakes, lakeShore, rivers, borders, graticule, gridLines, equator, special, answers, zonePaths: null, ukraine: null };
  bases.set(key, base);
  return base;
}

// Еталонні природні зони: багатокутники в координатах основи (будуються один раз на карту).
export function attachZones(base, zonesData) {
  if (!zonesData || base.zonePaths) return base.zonePaths;
  const keys = MAP_ZONES[base.key] || [];
  base.zonePaths = keys.map((key) => {
    const path = new Path2D();
    decode(zonesData.zones[key], zonesData.scale).forEach((ring) => {
      const points = ring.map(([lon, lat]) => base.project(lon, lat));
      if (!base.visible(points)) return;
      points.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
      path.closePath();
    });
    return { key, color: ZONES[key].color, path };
  });
  return base.zonePaths;
}

// Відсікання кільця прямокутником (Сазерленд — Ходжмен).
function clipRing(ring, [x0, y0, x1, y1]) {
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
  return output;
}

// Глобальні кільця (майже вся Земля) в азимутальних проєкціях «вивертаються» біля антипода.
// Тому кільце ріжемо на клітинки 30° × 30° і відкидаємо шматки з розривом проєкції.
const TILE = 30;
function tiledRings(ring) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  ring.forEach(([x, y]) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  });
  if (x1 - x0 <= TILE && y1 - y0 <= TILE) return [ring];
  const pieces = [];
  for (let lon = Math.floor(x0 / TILE) * TILE; lon < x1; lon += TILE) {
    for (let lat = Math.floor(y0 / TILE) * TILE; lat < y1; lat += TILE) {
      const piece = clipRing(ring, [lon, lat, lon + TILE, lat + TILE]);
      if (piece.length > 2) pieces.push(densify(piece));
    }
  }
  return pieces;
}
// Довгі відрізки вздовж меж клітинок (меридіани, паралелі) у проєкції мають бути дугами, а не хордами.
function densify(ring) {
  const out = [];
  ring.forEach((p, k) => {
    const q = ring[(k + 1) % ring.length];
    out.push(p);
    const n = Math.floor(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])));
    for (let i = 1; i < n; i += 1) out.push([p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n]);
  });
  return out;
}
// Шматок біля антипода центру карти: там масштаб проєкції «вибухає» — зсув на 0,25° дає великий стрибок.
const regular = (base, ring, points) => ring.every(([lon, lat], k) => {
  const [x, y] = points[k];
  const [x2, y2] = base.project(lon + 0.25, lat);
  const [x3, y3] = base.project(lon, lat > 0 ? lat - 0.25 : lat + 0.25);
  return Math.hypot(x2 - x, y2 - y) < base.W * 0.04 && Math.hypot(x3 - x, y3 - y) < base.W * 0.04;
});

// Опади: області за класами, ізогієти з підписами.
export function attachPrecip(base, precipData) {
  if (!precipData || base.precip) return base.precip;
  // Для України — докладніші дані (сітка 0,25°).
  const detail = base.detail && precipData.detail?.[base.detail];
  const bandSource = detail?.bands || precipData.bands;
  const bands = PRECIP_CLASSES.slice(1).map((c) => {
    const path = new Path2D();
    decode(bandSource[c.min], precipData.scale).flatMap(tiledRings).forEach((ring) => {
      const points = ring.map(([lon, lat]) => base.project(lon, lat));
      if (!base.visible(points) || !regular(base, ring, points)) return;
      points.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
      path.closePath();
    });
    return { color: c.color, path };
  });
  // Для України — докладніші ізогієти; для решти карт — межі класів.
  const lineSets = detail ? detail.lines : Object.fromEntries(PRECIP_CLASSES.slice(1).map((c) => [c.min, precipData.bands[c.min]]));
  const lines = new Path2D();
  const labels = [];
  const probe = document.createElement("canvas").getContext("2d");
  const onLand = ([x, y]) => probe.isPointInPath(base.land, x, y, "evenodd");
  const minGap = base.W * 0.08;
  const jump = base.W * 0.15;
  Object.entries(lineSets).forEach(([value, text]) => {
    decode(text, precipData.scale).forEach((ring) => {
      const points = ring.map(([lon, lat]) => base.project(lon, lat));
      if (!base.visible(points)) return;
      let pen = false;
      let run = [];
      const flush = () => {
        // Підпис посередині найдовшої частини лінії, що лежить на суходолі.
        let best = [];
        let current = [];
        run.forEach((p) => {
          const ok = p[0] > 20 && p[1] > 20 && p[0] < base.W - 20 && p[1] < base.H - 20 && onLand(p);
          if (ok) current.push(p);
          if (!ok || p === run[run.length - 1]) {
            if (current.length > best.length) best = current;
            current = [];
          }
        });
        if (best.length > 4) {
          const [x, y] = best[Math.floor(best.length / 2)];
          if (!labels.some((l) => Math.hypot(l.x - x, l.y - y) < minGap)) labels.push({ x, y, text: value });
        }
        run = [];
      };
      for (let k = 1; k < ring.length; k += 1) {
        if (base.artificial(ring[k - 1], ring[k]) || Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]) > jump) {
          pen = false;
          flush();
          continue;
        }
        if (!pen) {
          lines.moveTo(points[k - 1][0], points[k - 1][1]);
          run.push(points[k - 1]);
        }
        lines.lineTo(points[k][0], points[k][1]);
        run.push(points[k]);
        pen = true;
      }
      flush();
    });
  });
  base.precip = { bands, lines, labels };
  return base.precip;
}

// Карта України: висотні ступені, тектонічні структури, межі й підписи областей, точкові об'єкти.
export function attachUkraine(base, ukraineData) {
  if (!ukraineData || base.ukraine || base.key !== "ukraine") return base.ukraine;
  const polygons = (text) => {
    const path = new Path2D();
    decode(text, ukraineData.scale).forEach((ring) => {
      ring.forEach(([lon, lat], k) => {
        const [x, y] = base.project(lon, lat);
        if (k) path.lineTo(x, y);
        else path.moveTo(x, y);
      });
      path.closePath();
    });
    return path;
  };
  const place = (list) => list.map(([name, lon, lat, symbol]) => {
    const [x, y] = base.project(lon, lat);
    return { name, x, y, symbol };
  });
  const oblastLines = new Path2D();
  decode(ukraineData.oblasts.lines, ukraineData.scale).forEach((line) => line.forEach(([lon, lat], k) => {
    const [x, y] = base.project(lon, lat);
    if (k) oblastLines.lineTo(x, y);
    else oblastLines.moveTo(x, y);
  }));
  base.ukraine = {
    relief: RELIEF_CLASSES.slice(1).map((c) => ({ color: c.color, path: polygons(ukraineData.relief[c.min]) })),
    tectonics: TECTONICS.map((t) => ({ color: t.color, path: polygons(ukraineData.tectonics[t.key] || "") })),
    tectonicLabels: place(TECTONIC_LABELS),
    oblastLines,
    oblastLabels: place(ukraineData.oblasts.labels),
    minerals: place(MINERALS),
    economy: place(ECONOMY)
  };
  return base.ukraine;
}

// Схема поясів атмосферного тиску й постійних вітрів (без зовнішніх даних).
function beltsFor(base) {
  if (base.belts) return base.belts;
  const parallel = (path, lat, from, to) => {
    const step = from < to ? 1 : -1;
    for (let lon = from; step > 0 ? lon <= to : lon >= to; lon += step) {
      const [x, y] = base.project(lon, Math.max(-89.9, Math.min(89.9, lat)));
      path.lineTo(x, y);
    }
  };
  const low = new Path2D();
  const high = new Path2D();
  const marks = [];
  const inside = ([x, y]) => x > 12 && y > 12 && x < base.W - 12 && y < base.H - 12;
  const step = Math.max(20, base.grid * 2);
  PRESSURE_BELTS.forEach(([a, b, kind]) => {
    const path = kind === "low" ? low : high;
    const [x0, y0] = base.project(-180, a);
    path.moveTo(x0, y0);
    parallel(path, a, -180, 180);
    parallel(path, b, 180, -180);
    path.closePath();
    const mid = Math.abs(a + b) / 2 > 85 ? Math.sign(a + b) * 84 : (a + b) / 2;
    for (let lon = -180 + step / 2; lon < 180; lon += step) {
      const p = base.project(lon, mid);
      if (inside(p) && !marks.some((m) => m.lat === mid && Math.hypot(m.x - p[0], m.y - p[1]) < base.W * 0.12)) marks.push({ x: p[0], y: p[1], lat: mid, text: kind === "low" ? "Н" : "В", kind });
    }
  });
  const winds = [];
  WINDS.forEach(([name, [dx0, lat0], [dx1, lat1]]) => {
    for (let lon = -180 + step / 4; lon < 180; lon += step) {
      const points = [];
      for (let t = 0; t <= 1.0001; t += 0.125) points.push(base.project(lon + dx0 + (dx1 - dx0) * t, lat0 + (lat1 - lat0) * t));
      if (!points.every(inside)) continue;
      const length = Math.hypot(points[8][0] - points[0][0], points[8][1] - points[0][1]);
      if (length < base.W * 0.015 || length > base.W * 0.25) continue;
      if (winds.some((w) => Math.hypot(w.points[4][0] - points[4][0], w.points[4][1] - points[4][1]) < base.W * 0.07)) continue;
      winds.push({ name, points });
    }
  });
  base.belts = { low, high, marks, winds };
  return base.belts;
}

function paintReference(target, base, layers, px) {
  const ua = base.ukraine;
  if (ua && (layers.relief || layers.tectonics)) {
    target.save();
    target.clip(base.land, "evenodd");
    target.globalAlpha = 0.9;
    if (layers.relief) {
      target.fillStyle = RELIEF_CLASSES[0].color;
      target.fill(base.land, "evenodd");
      ua.relief.forEach(({ color, path }) => {
        target.fillStyle = color;
        target.fill(path, "evenodd");
      });
    }
    if (layers.tectonics) {
      // Обведення тим самим кольором закриває волосяні щілини між сусідніми структурами.
      target.lineWidth = 1.2 * px;
      target.lineJoin = "round";
      ua.tectonics.forEach(({ color, path }) => {
        target.fillStyle = color;
        target.strokeStyle = color;
        target.fill(path, "evenodd");
        target.stroke(path);
      });
      target.globalAlpha = 1;
      target.strokeStyle = "rgba(70,50,40,.55)";
      target.lineWidth = 0.6 * px;
      ua.tectonics.forEach(({ path }) => target.stroke(path));
    }
    target.restore();
  }
  if (layers.precip && base.precip) {
    target.save();
    target.clip(base.land, "evenodd");
    target.globalAlpha = 0.85;
    target.fillStyle = PRECIP_CLASSES[0].color;
    target.fill(base.land, "evenodd");
    base.precip.bands.forEach(({ color, path }) => {
      target.fillStyle = color;
      target.fill(path, "evenodd");
    });
    target.restore();
  }
  if (layers.isohyets && base.precip) {
    target.save();
    target.clip(base.land, "evenodd");
    target.strokeStyle = "#0d4a8f";
    target.lineWidth = 1.1 * px;
    target.lineJoin = "round";
    target.stroke(base.precip.lines);
    target.restore();
  }
  if (layers.belts) {
    const belts = beltsFor(base);
    target.save();
    target.fillStyle = "rgba(46,120,210,.16)";
    target.fill(belts.low);
    target.fillStyle = "rgba(232,120,40,.16)";
    target.fill(belts.high);
    target.restore();
  }
}

// Множник розміру написів (налаштування «Написи»: на смартфоні дрібніші, щоб не закривали карту).
const textScale = (layers) => clamp(Number(layers.text) || 1, 0.5, 1.5);

function paintReferenceLabels(target, base, f, ratio, layers) {
  const ts = textScale(layers);
  const toScreen = (x, y) => [x * f.s + f.tx, y * f.s + f.ty];
  const onScreen = ([x, y]) => x > 0 && y > 0 && x < f.w && y < f.h;
  target.save();
  target.setTransform(ratio, 0, 0, ratio, 0, 0);
  target.textAlign = "center";
  target.textBaseline = "middle";
  target.lineJoin = "round";
  if (layers.belts) {
    const belts = beltsFor(base);
    target.strokeStyle = "#3d5a80";
    target.fillStyle = "#3d5a80";
    target.lineWidth = 1.8;
    belts.winds.forEach(({ points }) => {
      const screen = points.map(([x, y]) => toScreen(x, y));
      if (!screen.every(onScreen)) return;
      target.beginPath();
      screen.forEach(([x, y], k) => (k ? target.lineTo(x, y) : target.moveTo(x, y)));
      target.stroke();
      drawArrowHead(target, screen[screen.length - 2], screen[screen.length - 1], 9 * ts);
    });
    target.font = `800 ${Math.round(17 * ts)}px system-ui, sans-serif`;
    target.lineWidth = 4 * ts;
    belts.marks.forEach(({ x, y, text, kind }) => {
      const p = toScreen(x, y);
      if (!onScreen(p)) return;
      target.strokeStyle = "rgba(255,255,255,.9)";
      target.fillStyle = kind === "low" ? "#1d5fae" : "#c2561a";
      target.strokeText(text, p[0], p[1]);
      target.fillText(text, p[0], p[1]);
    });
  }
  const ua = base.ukraine;
  if (ua) paintUkraineLabels(target, ua, toScreen, onScreen, f, base, layers);
  if (layers.isohyets && base.precip) {
    target.font = `700 ${Math.round(10 * ts)}px system-ui, sans-serif`;
    target.lineWidth = 3 * ts;
    target.lineJoin = "round";
    base.precip.labels.forEach(({ x, y, text }) => {
      const p = toScreen(x, y);
      if (!onScreen(p)) return;
      target.strokeStyle = "rgba(255,255,255,.95)";
      target.fillStyle = "#0d4a8f";
      target.strokeText(text, p[0], p[1]);
      target.fillText(text, p[0], p[1]);
    });
  }
  target.restore();
}

// Підписи областей і тектонічних структур, знаки корисних копалин і господарства (екранні координати).
function paintUkraineLabels(target, ua, toScreen, onScreen, f, base, layers) {
  const k = clamp(Math.sqrt(f.s * base.W / 900), 0.85, 1.6) * textScale(layers);
  const halo = (text, x, y) => {
    target.strokeText(text, x, y);
    target.fillText(text, x, y);
  };
  // Зайняті місця на екрані: знаки й підписи не мають перекривати одне одного.
  const boxes = [];
  const free = (box) => !boxes.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3]);
  // Знаки з підписами; збіг місць (одне місто — кілька галузей) розводимо вбік.
  const points = [...(layers.minerals ? ua.minerals : []), ...(layers.economy ? ua.economy : [])];
  const r = 7 * k;
  const marks = [];
  points.forEach(({ name, x, y, symbol }) => {
    let [sx, sy] = toScreen(x, y);
    if (!onScreen([sx, sy])) return;
    let shift = 0;
    while (marks.some((m) => Math.hypot(m.x - sx, m.y - sy) < r * 1.9) && shift < 6) {
      sx += r * 1.9;
      shift += 1;
    }
    marks.push({ x: sx, y: sy, name, symbol });
    boxes.push([sx - r, sy - r, sx + r, sy + r]);
  });
  if (layers.oblasts) {
    target.font = `italic 600 ${Math.round(10 * k)}px system-ui, sans-serif`;
    target.lineWidth = 3;
    target.strokeStyle = "rgba(255,255,255,.85)";
    target.fillStyle = "rgba(110,50,90,.9)";
    ua.oblastLabels.forEach(({ name, x, y }) => {
      const p = toScreen(x, y);
      if (!onScreen(p)) return;
      const w = target.measureText(name).width / 2;
      const box = [p[0] - w, p[1] - 6 * k, p[0] + w, p[1] + 6 * k];
      // Назва області поступається знакам: її не малюємо, якщо вона на них налазить.
      if (!free(box)) return;
      boxes.push(box);
      halo(name, p[0], p[1]);
    });
  }
  if (layers.tectonics) {
    target.font = `700 ${Math.round(10.5 * k)}px system-ui, sans-serif`;
    target.lineWidth = 3.2;
    target.strokeStyle = "rgba(255,255,255,.9)";
    target.fillStyle = "#3b2a22";
    ua.tectonicLabels.forEach(({ name, x, y }) => {
      const p = toScreen(x, y);
      if (!onScreen(p)) return;
      // Довгі назви — у два рядки.
      const words = name.split(" ");
      const lines = words.length > 2 ? [words.slice(0, -2).join(" "), words.slice(-2).join(" ")] : [name];
      const h = 12 * k;
      lines.forEach((line, i) => halo(line, p[0], p[1] + (i - (lines.length - 1) / 2) * h));
    });
  }
  marks.forEach(({ x, y, symbol }) => {
    target.save();
    target.translate(x, y);
    target.shadowColor = "rgba(255,255,255,.95)";
    target.shadowBlur = 3;
    STAMPS[symbol].draw(target, r, "#d62828", "");
    target.restore();
  });
  // Підпис — праворуч від знака (або ліворуч), якщо там вільно; та сама назва поруч не повторюється.
  target.font = `600 ${Math.round(9.5 * k)}px system-ui, sans-serif`;
  target.lineWidth = 3;
  target.strokeStyle = "rgba(255,255,255,.9)";
  target.fillStyle = "#2b2b2b";
  const named = [];
  marks.forEach(({ x, y, name }) => {
    if (named.some((n) => n.name === name && Math.hypot(n.x - x, n.y - y) < r * 14)) return;
    const w = target.measureText(name).width;
    const right = [x + r + 2, y - 6 * k, x + r + 2 + w, y + 6 * k];
    const left = [x - r - 2 - w, y - 6 * k, x - r - 2, y + 6 * k];
    const box = free(right) ? right : free(left) ? left : null;
    if (!box) return;
    boxes.push(box);
    named.push({ name, x, y });
    target.textAlign = "left";
    halo(name, box[0], y);
  });
  target.textAlign = "center";
}

// ---------------------------------------------------------------- Малювання
const frameFor = (base, w, h, view) => {
  const s = w / base.W * view.zoom;
  return { s, tx: w / 2 - view.cx * s, ty: h / 2 - view.cy * s, w, h };
};

function paintBase(target, base, f, ratio, layers) {
  target.save();
  target.setTransform(ratio, 0, 0, ratio, 0, 0);
  target.clearRect(0, 0, f.w, f.h);
  target.setTransform(ratio * f.s, 0, 0, ratio * f.s, ratio * f.tx, ratio * f.ty);
  const px = 1 / f.s;
  target.fillStyle = "#dcedf6";
  target.fillRect(0, 0, base.W, base.H);
  target.fillStyle = "#fffdf6";
  target.fill(base.land, "evenodd");
  if (layers.zones && base.zonePaths) {
    target.save();
    target.clip(base.land, "evenodd");
    target.globalAlpha = 0.85;
    base.zonePaths.forEach(({ color, path }) => {
      target.fillStyle = color;
      target.fill(path, "evenodd");
    });
    target.restore();
  }
  paintReference(target, base, layers, px);
  if (layers.water) {
    target.fillStyle = "#dcedf6";
    target.fill(base.lakes, "evenodd");
    target.strokeStyle = "#4b8fbf";
    target.lineWidth = 0.7 * px;
    target.stroke(base.lakeShore);
    target.strokeStyle = "#3f8dc6";
    target.lineWidth = 0.9 * px;
    target.lineJoin = "round";
    target.stroke(base.rivers);
  }
  if (layers.oblasts && base.ukraine) {
    target.strokeStyle = "rgba(120,60,100,.7)";
    target.lineWidth = 0.7 * px;
    target.setLineDash([3 * px, 1.6 * px, 0.8 * px, 1.6 * px]);
    target.lineJoin = "round";
    target.stroke(base.ukraine.oblastLines);
    target.setLineDash([]);
  }
  if (layers.borders) {
    target.strokeStyle = "#b0417a";
    target.lineWidth = 0.9 * px;
    target.setLineDash([4 * px, 2.5 * px]);
    target.stroke(base.borders);
    target.setLineDash([]);
  }
  if (layers.grid) {
    target.strokeStyle = "rgba(60,120,160,.45)";
    target.lineWidth = 0.6 * px;
    target.stroke(base.graticule);
    target.strokeStyle = "rgba(40,90,130,.8)";
    target.lineWidth = 1.1 * px;
    target.stroke(base.equator);
    target.setLineDash([5 * px, 4 * px]);
    target.lineWidth = 0.8 * px;
    target.stroke(base.special);
    target.setLineDash([]);
  }
  target.strokeStyle = "#2c5a78";
  target.lineWidth = 1 * px;
  target.lineJoin = "round";
  target.stroke(base.coast);
  target.strokeStyle = "#24332a";
  target.lineWidth = 2 * px;
  target.strokeRect(0, 0, base.W, base.H);
  target.restore();
  if (layers.grid) paintGridLabels(target, base, f, ratio, textScale(layers));
  paintReferenceLabels(target, base, f, ratio, layers);
}

const gridLabel = (kind, value) => {
  if (value === 0) return "0°";
  const abs = Math.abs(value);
  if (kind === "lat") return `${abs}° ${value > 0 ? "пн" : "пд"}`;
  if (abs === 180) return "180°";
  return `${abs}° ${value > 0 ? "сх" : "зх"}`;
};

function paintGridLabels(target, base, f, ratio, ts = 1) {
  target.save();
  target.setTransform(ratio, 0, 0, ratio, 0, 0);
  target.font = `600 ${Math.round(10 * ts)}px system-ui`;
  target.lineWidth = 3 * ts;
  target.lineJoin = "round";
  target.strokeStyle = "rgba(255,255,255,.85)";
  target.fillStyle = "#2c5a78";
  const pad = 4;
  const used = [];
  base.gridLines.forEach((line) => {
    let best = null;
    line.points.forEach(([mx, my]) => {
      const x = mx * f.s + f.tx;
      const y = my * f.s + f.ty;
      if (x < pad || y < pad || x > f.w - pad || y > f.h - pad) return;
      if (line.kind === "lon" ? (!best || y > best[1]) : (!best || x < best[0])) best = [x, y];
    });
    if (!best) return;
    const edge = Math.min(best[0], best[1], f.w - best[0], f.h - best[1]);
    if (edge > 40) return;
    const text = gridLabel(line.kind, line.value);
    const width = target.measureText(text).width;
    let [x, y] = best;
    if (line.kind === "lon") {
      target.textAlign = "center";
      x = clamp(x, width / 2 + 3, f.w - width / 2 - 3);
      y = Math.min(y, f.h - 6) - 2;
    } else {
      target.textAlign = "left";
      x = Math.max(x, 4) + 2;
      y -= 3;
    }
    if (used.some(([ux, uy]) => Math.abs(ux - x) < width && Math.abs(uy - y) < 11 * ts)) return;
    used.push([x, y]);
    target.strokeText(text, x, y);
    target.fillText(text, x, y);
  });
  target.restore();
}

function drawArrowHead(target, a, b, size) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  target.beginPath();
  target.moveTo(b[0], b[1]);
  target.lineTo(b[0] - size * Math.cos(angle - 0.45), b[1] - size * Math.sin(angle - 0.45));
  target.lineTo(b[0] - size * Math.cos(angle + 0.45), b[1] - size * Math.sin(angle + 0.45));
  target.closePath();
  target.fill();
}

// Балончик: мазок малюється далеко за межами полотна, а на місце повертається лише його розмита тінь.
// shadowBlur працює в усіх браузерах (на відміну від ctx.filter).
function drawSpray(target, o) {
  const m = target.getTransform();
  const k = Math.hypot(m.a, m.b) || 1;
  const shift = 20000 / k;
  target.shadowColor = o.color;
  target.shadowBlur = o.w * 0.55 * k;
  target.shadowOffsetX = 20000;
  target.globalAlpha = o.zone ? 0.75 : 0.6;
  target.beginPath();
  if (o.points.length === 1) {
    target.arc(o.points[0][0] - shift, o.points[0][1], o.w / 2, 0, Math.PI * 2);
    target.fill();
  } else {
    o.points.forEach(([x, y], k2) => (k2 ? target.lineTo(x - shift, y) : target.moveTo(x - shift, y)));
    target.stroke();
  }
}

// Пензлик із текстурою: мазок зі щетинок різної товщини й насиченості з «сухими» розривами,
// як від справжнього пензля. Випадковість задає seed мазка, тож він однаковий після перезавантаження.
function brushRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawBrush(target, o) {
  const rnd = brushRandom(o.seed || 1);
  const pts = o.points;
  const w = o.w;
  const base = o.zone ? 0.8 : 0.65;
  if (pts.length === 1) {
    // Короткий дотик — відбиток щетинок.
    const [x, y] = pts[0];
    target.globalAlpha = base * 0.3;
    target.beginPath();
    target.arc(x, y, w * 0.45, 0, Math.PI * 2);
    target.fill();
    for (let k = 0; k < 26; k += 1) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * w * 0.5;
      target.globalAlpha = base * (0.35 + rnd() * 0.65);
      target.beginPath();
      target.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, w * (0.04 + rnd() * 0.07), 0, Math.PI * 2);
      target.fill();
    }
    return;
  }
  // Нормалі за згладженим напрямком і відстань уздовж мазка.
  const normals = [];
  const dist = [0];
  for (let k = 0; k < pts.length; k += 1) {
    const a = pts[Math.max(0, k - 2)];
    const b = pts[Math.min(pts.length - 1, k + 2)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    normals.push([-(b[1] - a[1]) / length, (b[0] - a[0]) / length]);
    if (k) dist.push(dist[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  }
  const total = dist[dist.length - 1];
  // Мазок звужується на початку й наприкінці, як від натиску пензля.
  const taper = (d) => 0.45 + 0.55 * Math.min(1, d / (w * 1.2), (total - d) / (w * 1.2));
  target.lineCap = "butt";
  // Легка підкладка, щоб мазок читався як цілісна пляма.
  target.globalAlpha = base * 0.32;
  target.lineWidth = w * 0.8;
  target.beginPath();
  pts.forEach(([x, y], k) => (k ? target.lineTo(x, y) : target.moveTo(x, y)));
  target.stroke();
  const count = 22;
  const chunk = w * 0.35;
  for (let b = 0; b < count; b += 1) {
    const offset = ((b + 0.5) / count - 0.5 + (rnd() - 0.5) * 1.4 / count) * w;
    const width = w * (0.045 + rnd() * 0.08);
    const strength = 0.5 + rnd() * 0.5;
    // Сухий пензель: гладкий «шум» уздовж мазка задає розриви й насиченість щетинки.
    const f1 = 0.9 + rnd() * 1.8;
    const f2 = 2.6 + rnd() * 3;
    const fw = 0.3 + rnd() * 0.6;
    const p1 = rnd() * 6.3;
    const p2 = rnd() * 6.3;
    const pw = rnd() * 6.3;
    const dry = rnd() < 0.3 ? 0.15 + rnd() * 0.45 : -1;
    const start = rnd() * w * 0.5;
    const end = total - rnd() * w * 0.5;
    const ink = (d) => (Math.sin(d / w * f1 + p1) + 0.6 * Math.sin(d / w * f2 + p2)) / 1.6;
    const at = (k) => {
      const off = (offset + Math.sin(dist[k] / w * fw + pw) * w * 0.04) * taper(dist[k]);
      return [pts[k][0] + normals[k][0] * off, pts[k][1] + normals[k][1] * off];
    };
    target.lineWidth = width;
    // Щетинка малюється відрізками ≈ третина ширини мазка, кожен зі своєю насиченістю.
    let k = 0;
    while (k < pts.length - 1) {
      const from = k;
      while (k < pts.length - 1 && dist[k] - dist[from] < chunk) k += 1;
      const mid = (dist[from] + dist[k]) / 2;
      const n = ink(mid);
      if (mid < start || mid > end || n < dry) continue;
      target.globalAlpha = base * strength * (0.6 + 0.4 * (n + 1) / 2);
      target.beginPath();
      for (let q = from; q <= k; q += 1) {
        const [x, y] = at(q);
        if (q === from) target.moveTo(x, y);
        else target.lineTo(x, y);
      }
      target.stroke();
    }
  }
}

export function drawObject(target, o) {
  target.save();
  target.strokeStyle = o.color;
  target.fillStyle = o.color;
  target.lineWidth = o.w;
  target.lineCap = "round";
  target.lineJoin = "round";
  if (o.type === "spray") drawSpray(target, o);
  else if (o.type === "brush") drawBrush(target, o);
  else if (o.type === "pen" || o.type === "area") {
    if (o.points.length === 1) {
      target.beginPath();
      target.arc(o.points[0][0], o.points[0][1], o.w / 2, 0, Math.PI * 2);
      target.fill();
    } else {
      target.beginPath();
      o.points.forEach(([x, y], k) => (k ? target.lineTo(x, y) : target.moveTo(x, y)));
      if (o.type === "area") {
        target.closePath();
        target.globalAlpha = o.zone ? 0.7 : 0.3;
        target.fill();
        target.globalAlpha = 1;
      }
      target.stroke();
    }
  } else if (o.type === "line" || o.type === "arrow") {
    const size = o.head || o.w * 4;
    const [a, b] = [o.a, o.b];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const end = o.type === "arrow" && length > size ? [b[0] - (b[0] - a[0]) / length * size * 0.6, b[1] - (b[1] - a[1]) / length * size * 0.6] : b;
    target.beginPath();
    target.moveTo(a[0], a[1]);
    target.lineTo(end[0], end[1]);
    target.stroke();
    if (o.type === "arrow") drawArrowHead(target, a, b, size);
  } else if (o.type === "stamp") {
    target.translate(o.x, o.y);
    const stamp = STAMPS[o.symbol] || STAMPS.pin;
    target.shadowColor = "rgba(255,255,255,.95)";
    target.shadowBlur = 4;
    stamp.draw(target, o.r, o.color, o.label);
  } else if (o.type === "text") {
    target.font = `600 ${o.size}px system-ui, sans-serif`;
    target.textAlign = "center";
    target.textBaseline = "middle";
    target.lineWidth = o.size * 0.28;
    target.strokeStyle = "rgba(255,255,255,.92)";
    target.strokeText(o.text, o.x, o.y);
    target.fillText(o.text, o.x, o.y);
  }
  target.restore();
}

function paintObjects(target, objects, f, ratio, draft) {
  target.save();
  target.setTransform(ratio * f.s, 0, 0, ratio * f.s, ratio * f.tx, ratio * f.ty);
  objects.forEach((o) => drawObject(target, o));
  if (draft) drawObject(target, draft);
  target.restore();
}

function paintAnswers(target, base, f, ratio, set = "map", ts = 1) {
  target.save();
  target.setTransform(ratio, 0, 0, ratio, 0, 0);
  const fontScale = clamp(Math.sqrt(f.s * base.W / 700), 0.85, 1.5) * ts;
  (set === "precip" ? base.precipAnswers : base.answers).forEach(({ name, x: mx, y: my, type }) => {
    const x = mx * f.s + f.tx;
    const y = my * f.s + f.ty;
    if (x < -40 || y < -20 || x > f.w + 40 || y > f.h + 20) return;
    const size = 11 * fontScale;
    let labelY = y;
    let align = "center";
    let labelX = x;
    target.save();
    target.translate(x, y);
    if (type === "p" || type === "v") {
      STAMPS[type === "p" ? "peak" : "volcano"].draw(target, 6 * fontScale, "#6b3a12");
      labelX = x + 7 * fontScale;
      labelY = y - 2;
      align = "left";
    } else if (type === "c" || type === "k") {
      STAMPS[type === "k" ? "capital" : "city"].draw(target, 6 * fontScale, "#b3261e");
      labelX = x + 8 * fontScale;
      align = "left";
    } else if (type === "x") {
      circle(target, 0, 0, 3.2 * fontScale, "#b3261e", "#fff", 1.2);
      labelX = x + 6 * fontScale;
      align = "left";
    }
    target.restore();
    const water = type === "w" || type === "i" || type === "l";
    target.font = `${water || type === "r" ? "italic " : ""}600 ${type === "w" ? size * 1.05 : size}px system-ui, sans-serif`;
    target.textAlign = align;
    target.textBaseline = "middle";
    target.lineWidth = 3 * Math.min(1, ts);
    target.lineJoin = "round";
    target.strokeStyle = "rgba(255,255,255,.9)";
    target.fillStyle = water ? "#1a5f99" : type === "r" ? "#7a4a1d" : "#5a1612";
    target.strokeText(name, labelX, labelY);
    target.fillText(name, labelX, labelY);
  });
  target.restore();
}

export function stampIconUrl(symbol, color, size = 30) {
  const icon = document.createElement("canvas");
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  icon.width = icon.height = size * ratio;
  const ictx = icon.getContext("2d");
  ictx.setTransform(ratio, 0, 0, ratio, size / 2 * ratio, size / 2 * ratio);
  STAMPS[symbol].draw(ictx, size * 0.36, color, "1");
  return icon.toDataURL();
}

// Повне зображення карти (без масштабу) для збереження/здачі.
export function renderMapImage(data, key, objects, { width = 2000, header = "", footer = "", layers = {}, answers = false, answerSet = "map", zones = null, precip = null, ukraine = null, legend = [], note = "" } = {}) {
  const base = buildBase(data, key);
  attachZones(base, zones);
  attachPrecip(base, precip);
  attachUkraine(base, ukraine);
  const headerH = header ? Math.round(width * 0.045) : 0;
  const mapH = Math.round(width / (base.W / base.H));
  // Легенда природних зон — смуга під картою.
  const font = Math.round(width * 0.011);
  const columns = Math.max(1, Math.floor(width / (font * 26)));
  const rowH = Math.round(font * 1.9);
  const legendH = legend.length ? Math.ceil(legend.length / columns) * rowH + rowH * (note ? 1.6 : 0.6) : 0;
  const out = document.createElement("canvas");
  out.width = width;
  out.height = mapH + headerH + legendH;
  const octx = out.getContext("2d");
  octx.fillStyle = "#fff";
  octx.fillRect(0, 0, out.width, out.height);
  if (header) {
    octx.fillStyle = "#24332a";
    octx.font = `700 ${Math.round(headerH * 0.42)}px system-ui, sans-serif`;
    octx.textBaseline = "middle";
    octx.fillText(header, 20, headerH / 2);
    if (footer) {
      octx.font = `${Math.round(headerH * 0.32)}px system-ui, sans-serif`;
      octx.textAlign = "right";
      octx.fillText(footer, width - 20, headerH / 2);
      octx.textAlign = "left";
    }
  }
  const f = frameFor(base, width, mapH, { zoom: 1, cx: base.W / 2, cy: base.H / 2 });
  const mapCanvas = document.createElement("canvas");
  mapCanvas.width = width;
  mapCanvas.height = mapH;
  const mctx = mapCanvas.getContext("2d");
  // Зображення для друку й здачі — завжди зі звичайними написами.
  const shown = { grid: true, water: true, borders: true, ...layers, text: 1 };
  paintBase(mctx, base, f, 1, shown);
  paintObjects(mctx, objects, f, 1, null);
  if (answers) paintAnswers(mctx, base, f, 1, answerSet);
  octx.drawImage(mapCanvas, 0, headerH);
  if (legendH) {
    const top = headerH + mapH + rowH * 0.3;
    const colW = width / columns;
    octx.font = `${font}px system-ui, sans-serif`;
    octx.textBaseline = "middle";
    octx.textAlign = "left";
    legend.forEach(({ name, color, line }, i) => {
      const x = 20 + (i % columns) * colW;
      const y = top + Math.floor(i / columns) * rowH + rowH / 2;
      if (line) {
        octx.strokeStyle = color;
        octx.fillStyle = color;
        octx.lineWidth = Math.max(2, font * 0.15);
        octx.beginPath();
        octx.moveTo(x, y);
        octx.lineTo(x + font * 1.6, y);
        octx.stroke();
        drawArrowHead(octx, [x, y], [x + font * 2, y], font * 0.6);
      } else {
        octx.fillStyle = color;
        octx.fillRect(x, y - font * 0.6, font * 2, font * 1.2);
        octx.strokeStyle = "#555";
        octx.lineWidth = 1;
        octx.strokeRect(x, y - font * 0.6, font * 2, font * 1.2);
      }
      octx.fillStyle = "#24332a";
      octx.fillText(name, x + font * 2.6, y, colW - font * 3.2);
    });
    if (note) {
      octx.font = `${Math.round(font * 0.85)}px system-ui, sans-serif`;
      octx.fillStyle = "#666";
      octx.fillText(note, 20, out.height - rowH * 0.6);
    }
  }
  return out;
}

// --------------------------------------------------------------- Редактор
export class OutlineEditor {
  constructor(canvas, stage, { data, mapKey, objects = [], readOnly = false, onChange = () => {}, onTextRequest = () => {}, fullscreen = () => false }) {
    this.canvas = canvas;
    this.stage = stage;
    this.ctx = canvas.getContext("2d");
    this.baseCanvas = document.createElement("canvas");
    this.data = data;
    this.readOnly = readOnly;
    this.onChange = onChange;
    this.onTextRequest = onTextRequest;
    this.isFullscreen = fullscreen;
    this.objects = JSON.parse(JSON.stringify(objects || []));
    this.undoStack = [];
    this.redoStack = [];
    this.tool = readOnly ? "pan" : "pen";
    this.color = COLORS[0][0];
    this.size = 4;
    this.stamp = "city";
    this.zone = null;
    this.zonesData = null;
    this.precipData = null;
    this.ukraineData = null;
    this.answerSet = "map";
    this.layers = { grid: true, water: true, borders: true, answers: false, zones: false, precip: false, isohyets: false, belts: false };
    this.css = { w: 0, h: 0, dpr: 1 };
    this.draft = null;
    this.baseDirty = true;
    this.pointers = new Map();
    this.gesture = null;
    this.raf = 0;
    this.setMap(mapKey, this.objects);
    this.bind();
  }

  // ------------------------------------------------------------- Стан
  setMap(key, objects = []) {
    this.key = MAPS[key] ? key : "world";
    this.base = buildBase(this.data, this.key);
    attachZones(this.base, this.zonesData);
    attachPrecip(this.base, this.precipData);
    attachUkraine(this.base, this.ukraineData);
    this.objects = JSON.parse(JSON.stringify(objects || []));
    this.undoStack = [];
    this.redoStack = [];
    this.view = { zoom: 1, cx: this.base.W / 2, cy: this.base.H / 2 };
    this.css.w = 0;
    this.resize();
    this.schedule(true);
    this.emit(false);
  }

  setObjects(objects) {
    this.objects = JSON.parse(JSON.stringify(objects || []));
    this.undoStack = [];
    this.redoStack = [];
    this.schedule();
    this.emit(false);
  }

  getObjects() {
    return JSON.parse(JSON.stringify(this.objects));
  }

  setZonesData(zonesData) {
    this.zonesData = zonesData;
    attachZones(this.base, zonesData);
    this.schedule(true);
  }

  setPrecipData(precipData) {
    this.precipData = precipData;
    attachPrecip(this.base, precipData);
    this.schedule(true);
  }

  setUkraineData(ukraineData) {
    this.ukraineData = ukraineData;
    attachUkraine(this.base, ukraineData);
    this.schedule(true);
  }

  setAnswerSet(set) {
    this.answerSet = set;
    this.schedule();
  }

  setLayers(layers) {
    this.layers = { ...this.layers, ...layers };
    this.schedule(true);
  }

  setReadOnly(value) {
    this.readOnly = value;
    if (value) this.tool = "pan";
    this.canvas.dataset.tool = this.tool;
  }

  setTool(tool) {
    this.tool = this.readOnly ? "pan" : tool;
    this.canvas.dataset.tool = this.tool;
  }

  emit(changed = true) {
    this.onChange({ changed, canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0, count: this.objects.length });
  }

  checkpoint() {
    this.undoStack.push(JSON.stringify(this.objects));
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
  }

  commit(object) {
    this.checkpoint();
    this.objects.push(object);
    this.schedule();
    this.emit();
  }

  restore(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(this.objects));
    this.objects = JSON.parse(from.pop());
    this.schedule();
    this.emit();
  }

  undo() { this.restore(this.undoStack, this.redoStack); }
  redo() { this.restore(this.redoStack, this.undoStack); }

  clear() {
    if (!this.objects.length) return;
    this.checkpoint();
    this.objects = [];
    this.schedule();
    this.emit();
  }

  // ------------------------------------------------------------- Вид
  frame() { return frameFor(this.base, this.css.w, this.css.h, this.view); }

  clampView() {
    const v = this.view;
    v.zoom = clamp(v.zoom, 1, 12);
    const halfW = this.base.W / 2 / v.zoom;
    const halfH = this.base.H / 2 / v.zoom;
    v.cx = clamp(v.cx, halfW, this.base.W - halfW);
    v.cy = clamp(v.cy, halfH, this.base.H - halfH);
  }

  toMap(sx, sy) {
    const f = this.frame();
    return [(sx - f.tx) / f.s, (sy - f.ty) / f.s];
  }

  zoomAt(sx, sy, factor) {
    const anchor = this.toMap(sx, sy);
    this.view.zoom = clamp(this.view.zoom * factor, 1, 12);
    const s = this.css.w / this.base.W * this.view.zoom;
    this.view.cx = anchor[0] - (sx - this.css.w / 2) / s;
    this.view.cy = anchor[1] - (sy - this.css.h / 2) / s;
    this.clampView();
    this.schedule(true);
  }

  zoom(mode) {
    if (mode === "reset") {
      this.view = { zoom: 1, cx: this.base.W / 2, cy: this.base.H / 2 };
      this.schedule(true);
    } else this.zoomAt(this.css.w / 2, this.css.h / 2, mode === "in" ? 1.5 : 1 / 1.5);
  }

  render() {
    this.raf = 0;
    if (!this.base || !this.css.w) return;
    const { dpr } = this.css;
    const f = this.frame();
    if (this.baseDirty) {
      paintBase(this.baseCanvas.getContext("2d"), this.base, f, dpr, this.layers);
      this.baseDirty = false;
    }
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.baseCanvas, 0, 0);
    paintObjects(ctx, this.objects, f, dpr, this.draft);
    if (this.layers.answers) paintAnswers(ctx, this.base, f, dpr, this.answerSet, textScale(this.layers));
  }

  schedule(baseToo = false) {
    if (baseToo) this.baseDirty = true;
    if (!this.raf) this.raf = requestAnimationFrame(() => this.render());
  }

  resize() {
    if (!this.base) return;
    const aspect = this.base.W / this.base.H;
    const available = this.stage.clientWidth;
    if (!available) return;
    let w = available;
    if (this.isFullscreen()) {
      const maxH = Math.max(200, window.innerHeight - this.stage.getBoundingClientRect().top - 12);
      w = Math.min(available, maxH * aspect);
    } else if (window.innerWidth > 700) {
      w = Math.min(available, Math.max(320, window.innerHeight * 0.8) * aspect);
    }
    w = Math.floor(w);
    const h = Math.round(w / aspect);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (w === this.css.w && h === this.css.h && dpr === this.css.dpr) return;
    this.css = { w, h, dpr };
    this.canvas.width = this.baseCanvas.width = Math.round(w * dpr);
    this.canvas.height = this.baseCanvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.schedule(true);
  }

  // ---------------------------------------------------------- Інструменти
  hits(o, p, tolerance) {
    const seg = (q, a, b) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const length = dx * dx + dy * dy;
      const t = length ? clamp(((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / length, 0, 1) : 0;
      return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
    };
    if (o.type === "pen" || o.type === "area" || o.type === "spray" || o.type === "brush") {
      if (o.points.length === 1) return Math.hypot(p[0] - o.points[0][0], p[1] - o.points[0][1]) < tolerance + o.w;
      for (let k = 1; k < o.points.length; k += 1) if (seg(p, o.points[k - 1], o.points[k]) < tolerance + o.w / 2) return true;
      return false;
    }
    if (o.type === "line" || o.type === "arrow") return seg(p, o.a, o.b) < tolerance + o.w / 2;
    if (o.type === "stamp") return Math.hypot(p[0] - o.x, p[1] - o.y) < tolerance + o.r;
    if (o.type === "text") {
      this.ctx.font = `600 ${o.size}px system-ui, sans-serif`;
      const half = this.ctx.measureText(o.text).width / 2;
      return Math.abs(p[0] - o.x) < half + tolerance && Math.abs(p[1] - o.y) < o.size / 2 + tolerance;
    }
    return false;
  }

  eraseAt(p) {
    const tolerance = 10 / this.frame().s;
    for (let k = this.objects.length - 1; k >= 0; k -= 1) {
      if (this.hits(this.objects[k], p, tolerance)) {
        if (!this.gesture.changed) {
          this.checkpoint();
          this.gesture.changed = true;
        }
        this.objects.splice(k, 1);
        this.schedule();
        return;
      }
    }
  }

  startTool(sx, sy) {
    const p = this.toMap(sx, sy);
    const s = this.frame().s;
    const w = this.size / s;
    const color = this.color;
    switch (this.tool) {
      case "pen":
      case "area":
        this.draft = { type: this.tool, color, w, points: [p] };
        if (this.tool === "area" && this.zone) this.draft.zone = this.zone;
        return { type: "draw" };
      case "spray":
        // Ширина мазка: 12, 18 або 30 пікселів на екрані залежно від обраної товщини.
        this.draft = { type: "spray", color, w: (this.size * 3 + 6) / s, points: [p] };
        if (this.zone) this.draft.zone = this.zone;
        return { type: "draw" };
      case "brush":
        // Ширина як у балончика: 12, 18 або 30 пікселів на екрані.
        this.draft = { type: "brush", color, w: (this.size * 3 + 6) / s, seed: 1 + Math.floor(Math.random() * 2 ** 30), points: [p] };
        if (this.zone) this.draft.zone = this.zone;
        return { type: "draw" };
      case "line":
      case "arrow":
        this.draft = { type: this.tool, color, w, a: p, b: p, head: (this.size * 2.5 + 8) / s };
        return { type: "draw" };
      case "stamp": {
        const number = String(this.objects.filter((o) => o.type === "stamp" && o.symbol === "num").length + 1);
        this.draft = { type: "stamp", symbol: this.stamp, color, x: p[0], y: p[1], r: (10 + this.size) / s, label: this.stamp === "num" ? number : undefined };
        return { type: "draw" };
      }
      case "text":
        return { type: "text" };
      case "eraser": {
        this.gesture = { type: "erase", changed: false };
        this.eraseAt(p);
        return this.gesture;
      }
      default:
        return { type: "pan", start: [sx, sy], view: { ...this.view } };
    }
  }

  moveTool(sx, sy) {
    const p = this.toMap(sx, sy);
    const d = this.draft;
    const g = this.gesture;
    if (g.type === "erase") this.eraseAt(p);
    else if (g.type === "pan") {
      const s = this.frame().s;
      this.view.cx = g.view.cx - (sx - g.start[0]) / s;
      this.view.cy = g.view.cy - (sy - g.start[1]) / s;
      this.clampView();
      this.schedule(true);
    } else if (d) {
      if (d.type === "pen" || d.type === "area" || d.type === "spray" || d.type === "brush") {
        const last = d.points[d.points.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) * this.frame().s > 1.5) d.points.push(p);
      } else if (d.type === "line" || d.type === "arrow") d.b = p;
      else if (d.type === "stamp") {
        d.x = p[0];
        d.y = p[1];
      }
      this.schedule();
    }
  }

  finishTool(sx, sy) {
    const g = this.gesture;
    if (g.type === "draw" && this.draft) {
      const d = this.draft;
      this.draft = null;
      const tooShort = (d.type === "line" || d.type === "arrow") && Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * this.frame().s < 4;
      if (d.type === "area" && d.points.length < 3) d.type = "pen";
      if (!tooShort) this.commit(d);
      else this.schedule();
    } else if (g.type === "erase" && g.changed) this.emit();
    else if (g.type === "text") {
      const anchor = this.toMap(sx, sy);
      const s = this.frame().s;
      this.onTextRequest({ x: sx, y: sy, w: this.css.w, h: this.css.h }, (text) => {
        const size = { 2: 12, 4: 15, 8: 20 }[this.size] || 15;
        this.commit({ type: "text", text: text.slice(0, 80), color: this.color, x: anchor[0], y: anchor[1], size: size / s });
      });
    }
  }

  localPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  bind() {
    const c = this.canvas;
    this.handlers = {
      down: (event) => {
        if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 1) return;
        c.setPointerCapture(event.pointerId);
        const point = this.localPoint(event);
        this.pointers.set(event.pointerId, point);
        if (this.pointers.size === 2) {
          this.draft = null;
          const [a, b] = [...this.pointers.values()];
          this.gesture = { type: "pinch", distance: Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], view: { ...this.view } };
          this.schedule();
          return;
        }
        if (this.pointers.size > 2) return;
        if (event.button === 1 || this.readOnly) this.gesture = { type: "pan", start: point, view: { ...this.view } };
        else this.gesture = this.startTool(point[0], point[1]);
        this.schedule();
      },
      move: (event) => {
        if (!this.pointers.has(event.pointerId) || !this.gesture) return;
        const point = this.localPoint(event);
        this.pointers.set(event.pointerId, point);
        const g = this.gesture;
        if (g.type === "pinch") {
          if (this.pointers.size < 2) return;
          const [a, b] = [...this.pointers.values()];
          const distance = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const startFrame = frameFor(this.base, this.css.w, this.css.h, g.view);
          const anchor = [(g.mid[0] - startFrame.tx) / startFrame.s, (g.mid[1] - startFrame.ty) / startFrame.s];
          this.view.zoom = clamp(g.view.zoom * distance / g.distance, 1, 12);
          const s = this.css.w / this.base.W * this.view.zoom;
          this.view.cx = anchor[0] - (mid[0] - this.css.w / 2) / s;
          this.view.cy = anchor[1] - (mid[1] - this.css.h / 2) / s;
          this.clampView();
          this.schedule(true);
          return;
        }
        if (g.type !== "idle") this.moveTool(point[0], point[1]);
      },
      up: (event) => {
        if (!this.pointers.has(event.pointerId)) return;
        const point = this.pointers.get(event.pointerId);
        this.pointers.delete(event.pointerId);
        const g = this.gesture;
        if (!g) return;
        if (g.type === "pinch") {
          this.gesture = this.pointers.size ? { type: "idle" } : null;
          return;
        }
        if (event.type === "pointercancel") {
          this.draft = null;
          this.schedule();
        } else if (g.type !== "idle") this.finishTool(point[0], point[1]);
        if (!this.pointers.size) this.gesture = null;
      },
      wheel: (event) => {
        event.preventDefault();
        const [sx, sy] = this.localPoint(event);
        this.zoomAt(sx, sy, Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0018)));
      },
      menu: (event) => event.preventDefault(),
      resize: () => this.resize()
    };
    c.addEventListener("pointerdown", this.handlers.down);
    c.addEventListener("pointermove", this.handlers.move);
    c.addEventListener("pointerup", this.handlers.up);
    c.addEventListener("pointercancel", this.handlers.up);
    c.addEventListener("wheel", this.handlers.wheel, { passive: false });
    c.addEventListener("contextmenu", this.handlers.menu);
    window.addEventListener("resize", this.handlers.resize);
    if ("ResizeObserver" in window) {
      this.observer = new ResizeObserver(this.handlers.resize);
      this.observer.observe(this.stage);
    }
    this.canvas.dataset.tool = this.tool;
  }

  destroy() {
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.handlers.down);
    c.removeEventListener("pointermove", this.handlers.move);
    c.removeEventListener("pointerup", this.handlers.up);
    c.removeEventListener("pointercancel", this.handlers.up);
    c.removeEventListener("wheel", this.handlers.wheel);
    c.removeEventListener("contextmenu", this.handlers.menu);
    window.removeEventListener("resize", this.handlers.resize);
    this.observer?.disconnect();
    if (this.raf) cancelAnimationFrame(this.raf);
  }
}
