// Рельєф для гармати: висота в будь-якій точці, видимість по прямій і малюнок топографічної карти.
// Карта (maps у cannon.json) задана в метрах від південно-західного кута: x — на схід, y — на північ.
//   { size: [5000, 4000], corner: { x: 65, y: 11 }, base, step, hills: [[x, y, висота, rx, ry, кут°]], river: { points, depth, width }, forests: [[x, y, r]], roads: [[[x, y], …]] }

function distanceToLine(points, x, y) {
  let best = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  }
  return best;
}

// Річка задана кількома точками; між ними — плавна крива (Катмулл — Ром).
const smooth = new WeakMap();
function riverLine(river) {
  if (!smooth.has(river)) {
    const p = river.points;
    const at = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
    const out = [];
    for (let i = 0; i < p.length - 1; i += 1) {
      for (let k = 0; k < 6; k += 1) {
        const t = k / 6;
        out.push([0, 1].map((c) => 0.5 * (2 * at(i)[c] + (at(i + 1)[c] - at(i - 1)[c]) * t + (2 * at(i - 1)[c] - 5 * at(i)[c] + 4 * at(i + 1)[c] - at(i + 2)[c]) * t * t + (3 * at(i)[c] - at(i - 1)[c] - 3 * at(i + 1)[c] + at(i + 2)[c]) * t ** 3)));
      }
    }
    smooth.set(river, [...out, at(p.length - 1)]);
  }
  return smooth.get(river);
}

function exactHeight(map, x, y) {
  // Невеликі хвилі, щоб горизонталі не були рівними овалами.
  let h = map.base + 4 * Math.sin(x / 290 + y / 610) * Math.cos(y / 260 - x / 700);
  for (const [cx, cy, top, rx, ry, angle = 0] of map.hills) {
    const a = (angle * Math.PI) / 180;
    const u = ((x - cx) * Math.cos(a) + (y - cy) * Math.sin(a)) / rx;
    const v = ((y - cy) * Math.cos(a) - (x - cx) * Math.sin(a)) / ry;
    h += top * Math.exp(-(u * u + v * v));
  }
  if (map.river) h -= map.river.depth * Math.exp(-((distanceToLine(riverLine(map.river), x, y) / map.river.width) ** 2));
  return h;
}

// Висоти рахуються один раз на сітці й далі інтерполюються: під час розстановки цілей їх потрібні сотні тисяч.
const CELL = 25;
const grids = new WeakMap();
function gridOf(map) {
  if (!grids.has(map)) {
    const [nx, ny] = map.size.map((s) => Math.round(s / CELL));
    grids.set(map, Array.from({ length: ny + 1 }, (_, j) => Float64Array.from({ length: nx + 1 }, (__, i) => exactHeight(map, i * CELL, j * CELL))));
  }
  return grids.get(map);
}
function heightAt(map, x, y) {
  const z = gridOf(map);
  const clamp = (v, max) => Math.max(0, Math.min(max - 1e-6, v));
  const u = clamp(x / CELL, z[0].length - 1);
  const v = clamp(y / CELL, z.length - 1);
  const i = Math.floor(u); const j = Math.floor(v);
  const a = u - i; const b = v - j;
  return (z[j][i] * (1 - a) + z[j][i + 1] * a) * (1 - b) + (z[j + 1][i] * (1 - a) + z[j + 1][i + 1] * a) * b;
}

const EYE = 3; // гармата й ціль трохи вищі за землю
// Політ по прямій від a до b. hit — де ядро зачепило схил (частка шляху), clearance — найменший просвіт над землею.
function sight(map, a, b) {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ha = heightAt(map, ...a) + EYE;
  const hb = heightAt(map, ...b) + EYE;
  const n = Math.max(10, Math.ceil(dist / 20));
  let clearance = Infinity;
  let hit = null;
  let top = -Infinity;
  for (let i = 1; i < n; i += 1) {
    const t = i / n;
    const gap = ha + (hb - ha) * t - heightAt(map, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
    top = Math.max(top, ha + (hb - ha) * t - gap);
    if (gap < 0 && hit === null) hit = t;
    // Біля самих кінців просвіт завжди малий — це не перешкода.
    if (t * dist > 150 && (1 - t) * dist > 150) clearance = Math.min(clearance, gap);
  }
  // rise — наскільки найвище місце на шляху вище за обидва кінці.
  return { hit, clearance, dist, rise: top + EYE - Math.max(ha, hb) };
}

function profile(map, a, b, n = 60) {
  return Array.from({ length: n + 1 }, (_, i) => Math.round(heightAt(map, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)));
}

// Горизонталі: «крокуючі квадрати», відрізки зшиваються в ламані.
function contours(map) {
  const cell = CELL;
  const z = gridOf(map);
  const nx = z[0].length - 1;
  const ny = z.length - 1;
  const flat = z.flatMap((row) => [...row]);
  const out = [];
  for (let level = Math.ceil(Math.min(...flat) / map.step) * map.step; level <= Math.max(...flat); level += map.step) {
    // Ребро сітки → точка перетину; кожне внутрішнє ребро належить двом клітинкам, тож лінії стикуються точно.
    const links = new Map();
    const points = new Map();
    const edge = (i, j, vertical) => {
      const key = `${i},${j},${vertical ? 'v' : 'h'}`;
      if (!points.has(key)) {
        const p = z[j][i];
        const q = vertical ? z[j + 1][i] : z[j][i + 1];
        const t = (level - p) / (q - p);
        points.set(key, vertical ? [i * cell, (j + t) * cell] : [(i + t) * cell, j * cell]);
      }
      return key;
    };
    const join = (a, b) => { for (const [p, q] of [[a, b], [b, a]]) links.set(p, [...(links.get(p) || []), q]); };
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const up = [z[j][i], z[j][i + 1], z[j + 1][i + 1], z[j + 1][i]].map((v) => v >= level);
        const e = [];
        if (up[0] !== up[1]) e.push(edge(i, j, false));
        if (up[1] !== up[2]) e.push(edge(i + 1, j, true));
        if (up[2] !== up[3]) e.push(edge(i, j + 1, false));
        if (up[3] !== up[0]) e.push(edge(i, j, true));
        if (e.length >= 2) join(e[0], e[1]);
        if (e.length === 4) join(e[2], e[3]);
      }
    }
    const used = new Set();
    const walk = (from) => {
      const line = [from];
      used.add(from);
      for (;;) {
        const next = links.get(line[line.length - 1]).find((k) => !used.has(k));
        if (!next) break;
        used.add(next);
        line.push(next);
      }
      if (line.length > 2 && links.get(line[line.length - 1]).includes(from)) line.push(from);
      return line.map((k) => points.get(k));
    };
    for (const [key, next] of links) if (next.length === 1 && !used.has(key)) out.push({ level, points: walk(key) });
    for (const key of links.keys()) if (!used.has(key)) out.push({ level, points: walk(key) });
  }
  return out;
}

// Малюнок карти без сітки й підписів координат — їх додає екран. 1 одиниця малюнка = 1 метр.
function mapSvg(map) {
  const [W, H] = map.size;
  const px = ([x, y]) => `${Math.round(x)} ${Math.round(H - y)}`;
  const path = (points) => `M${points.map(px).join('L')}`;
  const thick = map.step * 5;
  const lines = contours(map).filter((c) => c.points.length > 16);
  const labels = [];
  const tops = map.hills.filter((h) => h[2] > 0 && h[6] !== false).map(([x, y]) => {
    // Справжня вершина може бути трохи збоку від центра пагорба: шукаємо підйомом.
    let p = [x, y];
    for (let k = 0; k < 200; k += 1) {
      const next = [[15, 0], [-15, 0], [0, 15], [0, -15]].map(([a, b]) => [p[0] + a, p[1] + b]).sort((a, b) => heightAt(map, ...b) - heightAt(map, ...a))[0];
      if (heightAt(map, ...next) <= heightAt(map, ...p)) break;
      p = next;
    }
    return p;
  }).filter(([x, y]) => x > 100 && y > 100 && x < W - 300 && y < H - 100);
  for (const c of lines.filter((l) => l.level % thick === 0)) {
    // Підпис стоїть «головою» вгору схилом; обираємо місце, де так він ще й читається прямо.
    let best = null;
    for (let i = 4; i < c.points.length - 4; i += 1) {
      const [x, y] = c.points[i];
      if (x < 300 || y < 250 || x > W - 300 || y > H - 250) continue;
      if (tops.some((p) => Math.abs(p[1] - y) < 130 && x > p[0] - 130 && x < p[0] + 330)) continue;
      const gx = heightAt(map, x + 10, y) - heightAt(map, x - 10, y);
      const gy = heightAt(map, x, y + 10) - heightAt(map, x, y - 10);
      const up = gy / Math.hypot(gx, gy);
      const far = Math.min(1, ...labels.map((l) => Math.hypot(l.x - x, l.y - y) / 700));
      const score = up + far;
      if (up > 0.5 && (!best || score > best.score)) best = { score, x, y, angle: (Math.atan2(gx, gy) * 180) / Math.PI, level: c.level };
    }
    if (best) labels.push(best);
  }
  const halo = 'paint-order="stroke" stroke="#fbf7ea" stroke-width="26" stroke-linejoin="round"';
  const label = (l) => `<text x="${Math.round(l.x)}" y="${Math.round(H - l.y)}" transform="rotate(${Math.round(l.angle)} ${Math.round(l.x)} ${Math.round(H - l.y)})" text-anchor="middle" dominant-baseline="central" font-size="80" fill="#8a5a24" ${halo}>${l.level}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W / 2}" height="${H / 2}" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif" font-weight="600">`
    + `<rect width="${W}" height="${H}" fill="#fbf7ea"/>`
    + (map.forests || []).map(([x, y, r]) => [[0, 0, 1], [0.7, 0.3, 0.7], [-0.6, 0.45, 0.65], [0.1, -0.65, 0.7]].map(([a, b, k]) => `<circle cx="${Math.round(x + a * r)}" cy="${Math.round(H - y - b * r)}" r="${Math.round(r * k)}" fill="#d3e8c0"/>`).join('')).join('')
    + `<g fill="none" stroke="#b07a3c" stroke-linejoin="round">${lines.map((c) => `<path d="${path(c.points)}" stroke-width="${c.level % thick === 0 ? 11 : 5}"/>`).join('')}</g>`
    + (map.river ? `<path d="${path(riverLine(map.river))}" fill="none" stroke="#5aa7d6" stroke-width="34" stroke-linejoin="round" stroke-linecap="round"/>` : '')
    + (map.roads || []).map((r) => `<path d="${path(r)}" fill="none" stroke="#fff" stroke-width="36" stroke-linecap="round"/><path d="${path(r)}" fill="none" stroke="#7b6a55" stroke-width="14" stroke-dasharray="60 34"/>`).join('')
    + labels.map(label).join('')
    + tops.map((p) => `<circle cx="${Math.round(p[0])}" cy="${Math.round(H - p[1])}" r="16" fill="#3b2f1c"/><text x="${Math.round(p[0] + 35)}" y="${Math.round(H - p[1])}" dominant-baseline="central" font-size="85" fill="#3b2f1c" ${halo}>${Math.round(heightAt(map, ...p))}</text>`).join('')
    + '</svg>\n';
}

module.exports = { riverLine, heightAt, sight, profile, contours, mapSvg };
