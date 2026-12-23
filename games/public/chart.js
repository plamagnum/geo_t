// Карта з координатною сіткою, лінійкою й транспортиром — спільна для «Гармати» й «Дуелі».
// Точки гри — частки ширини й висоти карти (0…1, вісь y вниз). Розміри підписів і знаків задано
// в пікселях екрана (px — скільки одиниць малюнка в пікселі), тож на телефоні вони лишаються читабельними.
const NS = 'http://www.w3.org/2000/svg';
export const W = 1000;
export const GUTTER = { left: 34, bottom: 24 };

export const svg = (tag, attrs = {}, ...children) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v);
  node.append(...children.flat(Infinity).filter(Boolean));
  return node;
};
export const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Малюнок карти, рамка й лінії сітки.
export function frame(map, base, H, px) {
  const halo = { 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3.5 * px, 'stroke-linejoin': 'round' };
  const text = (x, y, label, attrs = {}) => svg('text', { x, y, 'font-size': 13 * px, 'font-weight': 700, fill: '#1d2b33', 'dominant-baseline': 'central', ...halo, ...attrs }, label);
  const { image } = map;
  const parts = [svg('clipPath', { id: 'frame' }, svg('rect', { x: 0, y: 0, width: W, height: H })), svg('image', { href: `${base}${image.src}`, x: image.x * W, y: image.y * H, width: image.w * W, height: image.h * H, preserveAspectRatio: 'none' }),
    // Малюнок може бути ширший за вікно карти — закриваємо зайве полями.
    svg('path', { d: `M${-GUTTER.left * px} 0H0V${H}H${W}V${H + GUTTER.bottom * px}H${-GUTTER.left * px}Z`, fill: '#fff' }), svg('rect', { x: 0, y: 0, width: W, height: H, fill: 'none', stroke: '#33424c', 'stroke-width': 1.5 * px })];
  for (const g of map.grid) {
    const at = g.at * (g.axis === 'x' ? W : H);
    const line = g.axis === 'x' ? { x1: at, x2: at, y1: 0, y2: H } : { y1: at, y2: at, x1: 0, x2: W };
    parts.push(svg('line', { ...line, stroke: g.strong ? '#17496b' : '#3f6f8e', 'stroke-opacity': g.strong ? 0.95 : 0.5, 'stroke-width': (g.strong ? 2.6 : 1) * px }));
  }
  return { parts, text };
}

export const labels = (map, H, px, text) => map.grid.map((g) => (g.axis === 'x'
  ? text(Math.min(g.at * W, W - 11 * px), H + 13 * px, g.label, { 'text-anchor': 'middle', stroke: 'none' })
  : text(-5 * px, Math.max(8 * px, Math.min(g.at * H, H - 6 * px)), g.label, { 'text-anchor': 'end', stroke: 'none' })));

export function rulerLine(map, ruler, H, px, text) {
  const [a, b] = ruler.map((p) => [p.x * W, p.y * H]);
  const cm = map.cm ? Math.hypot((ruler[0].x - ruler[1].x) * map.cm, ((ruler[0].y - ruler[1].y) * map.cm) / map.aspect) : 0;
  return [svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#7a1fa2', 'stroke-width': 2 * px }),
    ...[a, b].map((q) => svg('circle', { cx: q[0], cy: q[1], r: 3 * px, fill: '#7a1fa2' })),
    cm > 0.05 && text((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 13 * px, `${cm.toFixed(1).replace('.', ',')} см`, { 'text-anchor': 'middle', fill: '#5d1480', 'font-size': 15 * px })];
}

// Стрілка напрямку руху цілі.
export const arrow = (x, y, c, px) => {
  const [a, b] = [x + c.dx * 13 * px, y + c.dy * 13 * px];
  const [m, n] = [x + c.dx * 34 * px, y + c.dy * 34 * px];
  const [sx, sy] = [-c.dy * 5 * px, c.dx * 5 * px];
  return `M${a} ${b}L${m} ${n}M${m - c.dx * 8 * px + sx} ${n - c.dy * 8 * px + sy}L${m} ${n}L${m - c.dx * 8 * px - sx} ${n - c.dy * 8 * px - sy}`;
};

// Транспортир із центром у гарматі; ruler — кінці лінійки в одиницях малюнка.
export function protractor([cx, cy], px, ruler) {
  const R = Math.max(118 * px, 210);
  const at = (deg, r) => [cx + Math.sin((deg * Math.PI) / 180) * r, cy - Math.cos((deg * Math.PI) / 180) * r];
  const parts = [svg('circle', { cx, cy, r: R, fill: '#fff', 'fill-opacity': 0.28, stroke: '#33424c', 'stroke-width': 1.2 * px })];
  for (let deg = 0; deg < 360; deg += 5) {
    const long = deg % 30 === 0 ? 14 : deg % 10 === 0 ? 9 : 5;
    const [a, b] = [at(deg, R), at(deg, R - long * px)];
    parts.push(svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#33424c', 'stroke-width': (deg % 10 ? 0.8 : 1.4) * px }));
    if (deg % 30 === 0) {
      const [x, y] = at(deg, R - 25 * px);
      parts.push(svg('text', { x, y, 'font-size': 11.5 * px, 'font-weight': 700, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#1d2b33', 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 * px }, `${deg}`));
    }
  }
  // Промінь від гармати продовжуємо до шкали: ціль може бути ближче, ніж край транспортира.
  const [a, b] = ruler || [];
  const length = ruler ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
  if (length > 10 * px && Math.hypot(a[0] - cx, a[1] - cy) < 2) {
    parts.push(svg('line', { x1: cx, y1: cy, x2: cx + ((b[0] - a[0]) / length) * R, y2: cy + ((b[1] - a[1]) / length) * R, stroke: '#7a1fa2', 'stroke-width': 1.4 * px, 'stroke-dasharray': `${5 * px} ${4 * px}` }));
  }
  return svg('g', { 'clip-path': 'url(#frame)' }, parts);
}

// Де на карті вказівник; біля одного з magnets «прилипає» до нього.
export function pointIn(box, e, magnets = []) {
  const r = box.getBoundingClientRect();
  const size = { x: r.width - GUTTER.left, y: r.height - GUTTER.bottom };
  const p = { x: (e.clientX - r.left - GUTTER.left) / size.x, y: (e.clientY - r.top) / size.y };
  const near = magnets.find((m) => Math.hypot((m.x - p.x) * size.x, (m.y - p.y) * size.y) < 14);
  return near ? { x: near.x, y: near.y } : { x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) };
}

export async function flight(box, a, b, px, color) {
  const lift = Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.28;
  const ball = svg('circle', { r: 5 * px, fill: color });
  box.append(ball);
  const time = 750;
  const t0 = performance.now();
  await new Promise((ok) => {
    const step = (now) => {
      const t = Math.min(1, (now - t0) / time);
      ball.setAttribute('cx', a[0] + (b[0] - a[0]) * t);
      ball.setAttribute('cy', a[1] + (b[1] - a[1]) * t - 4 * lift * t * (1 - t));
      ball.setAttribute('r', (5 + 5 * Math.sin(Math.PI * t)) * px);
      if (t < 1 && box.isConnected) requestAnimationFrame(step); else ok();
    };
    requestAnimationFrame(step);
  });
  ball.remove();
  box.append(svg('circle', { cx: b[0], cy: b[1], r: 16 * px, class: 'boom', fill: '#f08a24' }), svg('circle', { cx: b[0], cy: b[1], r: 8 * px, class: 'boom', fill: '#ffd76a' }));
  await wait(380);
}
