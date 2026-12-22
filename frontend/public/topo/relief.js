(() => {
  "use strict";
  const { boot, byId, listen, context, clamp, fmt } = window.Topo;

  // ---------------------------------------------------------------- Математика
  const mulberry32 = (seed) => () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  const makeNoise = (rand) => {
    const values = new Float32Array(256).map(() => rand() * 2 - 1);
    const perm = new Uint8Array(256).map((_, i) => i);
    for (let i = 255; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    const lattice = (x, y) => values[perm[(perm[x & 255] + y) & 255]];
    const fade = (t) => t * t * (3 - 2 * t);
    const noise = (x, y) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = fade(x - ix);
      const fy = fade(y - iy);
      const a = lattice(ix, iy);
      const b = lattice(ix + 1, iy);
      const c = lattice(ix, iy + 1);
      const d = lattice(ix + 1, iy + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    return (x, y, octaves = 4) => {
      let sum = 0;
      let amplitude = 0.5;
      let frequency = 1;
      for (let i = 0; i < octaves; i += 1) {
        sum += amplitude * noise(x * frequency + i * 17.3, y * frequency - i * 9.1);
        amplitude *= 0.5;
        frequency *= 2.03;
      }
      return sum;
    };
  };

  // Поле висот на регулярній сітці nx × ny; fn(u, v) отримує u, v ∈ [0, 1].
  const createField = (nx, ny, fn) => {
    const data = new Float32Array(nx * ny);
    let min = Infinity;
    let max = -Infinity;
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const z = fn(i / (nx - 1), j / (ny - 1));
        data[j * nx + i] = z;
        if (z < min) min = z;
        if (z > max) max = z;
      }
    }
    const at = (i, j) => data[clamp(j, 0, ny - 1) * nx + clamp(i, 0, nx - 1)];
    // Білінійна інтерполяція в координатах сітки.
    const sample = (gx, gy) => {
      const x = clamp(gx, 0, nx - 1.0001);
      const y = clamp(gy, 0, ny - 1.0001);
      const i = Math.floor(x);
      const j = Math.floor(y);
      const fx = x - i;
      const fy = y - j;
      const a = data[j * nx + i];
      const b = data[j * nx + i + 1];
      const c = data[(j + 1) * nx + i];
      const d = data[(j + 1) * nx + i + 1];
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    const gradient = (gx, gy) => [
      (sample(gx + 0.7, gy) - sample(gx - 0.7, gy)) / 1.4,
      (sample(gx, gy + 0.7) - sample(gx, gy - 0.7)) / 1.4
    ];
    return { nx, ny, data, min, max, at, sample, gradient };
  };

  const levelsFor = (field, step) => {
    const levels = [];
    for (let z = Math.ceil(field.min / step) * step; z <= field.max; z += step) levels.push(Math.round(z * 100) / 100);
    return levels;
  };

  // ------------------------------------------------------- Ізолінії (marching squares)
  // Повертає з’єднані лінії в координатах сітки: [{ level, points: [[x, y]...], closed }].
  const traceLevel = (field, level) => {
    const { nx, ny, data } = field;
    const vOffset = nx * ny;
    const segments = [];
    const lerp = (a, b) => (level - a) / (b - a);
    for (let j = 0; j < ny - 1; j += 1) {
      for (let i = 0; i < nx - 1; i += 1) {
        const a = data[j * nx + i];
        const b = data[j * nx + i + 1];
        const c = data[(j + 1) * nx + i + 1];
        const d = data[(j + 1) * nx + i];
        const index = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
        if (index === 0 || index === 15) continue;
        const top = () => ({ key: j * nx + i, p: [i + lerp(a, b), j] });
        const bottom = () => ({ key: (j + 1) * nx + i, p: [i + lerp(d, c), j + 1] });
        const left = () => ({ key: vOffset + j * nx + i, p: [i, j + lerp(a, d)] });
        const right = () => ({ key: vOffset + j * nx + i + 1, p: [i + 1, j + lerp(b, c)] });
        const add = (e1, e2) => segments.push([e1(), e2()]);
        const centerHigh = (a + b + c + d) / 4 > level;
        switch (index) {
          case 1: case 14: add(left, bottom); break;
          case 2: case 13: add(bottom, right); break;
          case 3: case 12: add(left, right); break;
          case 4: case 11: add(top, right); break;
          case 6: case 9: add(top, bottom); break;
          case 7: case 8: add(left, top); break;
          case 5:
            if (centerHigh) { add(left, top); add(bottom, right); } else { add(top, right); add(left, bottom); }
            break;
          case 10:
            if (centerHigh) { add(top, right); add(left, bottom); } else { add(left, top); add(bottom, right); }
            break;
          default: break;
        }
      }
    }
    const byKey = new Map();
    segments.forEach((segment, n) => segment.forEach((end) => {
      const list = byKey.get(end.key);
      if (list) list.push(n);
      else byKey.set(end.key, [n]);
    }));
    const used = new Uint8Array(segments.length);
    const next = (key) => (byKey.get(key) || []).find((n) => !used[n]);
    const lines = [];
    segments.forEach((segment, n) => {
      if (used[n]) return;
      used[n] = 1;
      const forward = [segment[0].p, segment[1].p];
      const startKey = segment[0].key;
      let key = segment[1].key;
      for (let m = next(key); m !== undefined; m = next(key)) {
        used[m] = 1;
        const [e1, e2] = segments[m];
        const far = e1.key === key ? e2 : e1;
        forward.push(far.p);
        key = far.key;
      }
      const closed = key === startKey;
      const backward = [];
      if (!closed) {
        key = startKey;
        for (let m = next(key); m !== undefined; m = next(key)) {
          used[m] = 1;
          const [e1, e2] = segments[m];
          const far = e1.key === key ? e2 : e1;
          backward.push(far.p);
          key = far.key;
        }
      }
      const points = backward.reverse().concat(forward);
      if (points.length > 2) lines.push({ level, points: closed ? points.slice(0, -1) : points, closed });
    });
    return lines;
  };

  // Згладжування Чайкіна для м’якших ліній.
  const chaikin = (points, closed) => {
    if (points.length < 3) return points;
    const out = closed ? [] : [points[0]];
    const count = closed ? points.length : points.length - 1;
    for (let k = 0; k < count; k += 1) {
      const p = points[k];
      const q = points[(k + 1) % points.length];
      out.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]);
    }
    if (!closed) out.push(points[points.length - 1]);
    return out;
  };

  const traceContours = (field, step) => levelsFor(field, step).flatMap((level) => traceLevel(field, level)
    .map((line) => ({ ...line, points: chaikin(line.points, line.closed) })));

  const polylineLength = (points, closed) => {
    let total = 0;
    const count = closed ? points.length : points.length - 1;
    for (let k = 0; k < count; k += 1) {
      const p = points[k];
      const q = points[(k + 1) % points.length];
      total += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    return total;
  };

  // Точка й дотична на відстані s уздовж лінії.
  const walker = (points, closed) => {
    const count = closed ? points.length : points.length - 1;
    const cumulative = [0];
    for (let k = 0; k < count; k += 1) {
      const p = points[k];
      const q = points[(k + 1) % points.length];
      cumulative.push(cumulative[k] + Math.hypot(q[0] - p[0], q[1] - p[1]));
    }
    const length = cumulative[count];
    return {
      length,
      at(s) {
        const target = closed ? ((s % length) + length) % length : clamp(s, 0, length);
        let lo = 0;
        let hi = count;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (cumulative[mid] <= target) lo = mid;
          else hi = mid;
        }
        const p = points[lo];
        const q = points[(lo + 1) % points.length];
        const segment = cumulative[lo + 1] - cumulative[lo] || 1;
        const t = (target - cumulative[lo]) / segment;
        return { x: p[0] + (q[0] - p[0]) * t, y: p[1] + (q[1] - p[1]) * t, angle: Math.atan2(q[1] - p[1], q[0] - p[0]) };
      }
    };
  };

  // ---------------------------------------------------------------- Кольори
  const HYPSO = [
    [0, [84, 145, 96]], [0.16, [128, 178, 104]], [0.33, [186, 208, 132]], [0.5, [236, 222, 156]],
    [0.66, [226, 186, 126]], [0.82, [196, 146, 98]], [1, [164, 112, 86]]
  ];
  const ramp = (t) => {
    const x = clamp(t, 0, 1);
    for (let k = 1; k < HYPSO.length; k += 1) {
      if (x <= HYPSO[k][0]) {
        const [t0, c0] = HYPSO[k - 1];
        const [t1, c1] = HYPSO[k];
        const f = (x - t0) / (t1 - t0);
        return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
      }
    }
    return HYPSO[HYPSO.length - 1][1];
  };
  const tintFor = (field, z, step, banded) => {
    const range = Math.max(1e-6, field.max - field.min);
    if (!banded) return ramp((z - field.min) / range);
    const bandMid = (Math.floor(z / step) + 0.5) * step;
    return ramp((bandMid - field.min) / range);
  };
  const rgb = (c, k = 1) => `rgb(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))})`;
  const CONTOUR = "#8f5420";
  const CONTOUR_INDEX = "#7a4113";

  // ------------------------------------------------------- Двовимірна карта рельєфу
  // field: поле; metersPerCell: розмір клітинки на місцевості (для відмивання).
  const buildMapLayer = (field, { step, metersPerCell, indexEvery = 5, banded = true, shade = true, tints = true, labels = true, hachures = false, spots = true }) => {
    const { nx, ny } = field;
    // Растр гіпсометричних шарів з відмиванням (освітлення з північного заходу).
    const raster = document.createElement("canvas");
    raster.width = nx;
    raster.height = ny;
    const rctx = raster.getContext("2d");
    const image = rctx.createImageData(nx, ny);
    const exaggeration = 2.2;
    const light = [-Math.SQRT1_2 * Math.cos(Math.PI / 4), -Math.SQRT1_2 * Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)];
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const z = field.data[j * nx + i];
        const color = tints ? tintFor(field, z, step, banded) : [250, 248, 240];
        let k = 1;
        if (shade) {
          const dx = (field.at(i + 1, j) - field.at(i - 1, j)) / (2 * metersPerCell) * exaggeration;
          const dy = (field.at(i, j + 1) - field.at(i, j - 1)) / (2 * metersPerCell) * exaggeration;
          const length = Math.hypot(dx, dy, 1);
          const lambert = (-dx * light[0] - dy * light[1] + light[2]) / length;
          k = 0.42 + 0.82 * lambert;
          if (!tints) k = 0.55 + 0.6 * lambert;
        }
        const p = (j * nx + i) * 4;
        image.data[p] = clamp(color[0] * k, 0, 255);
        image.data[p + 1] = clamp(color[1] * k, 0, 255);
        image.data[p + 2] = clamp(color[2] * k, 0, 255);
        image.data[p + 3] = 255;
      }
    }
    rctx.putImageData(image, 0, 0);

    const lines = traceContours(field, step);
    const isIndex = (level) => Math.abs(Math.round(level / (step * indexEvery)) * step * indexEvery - level) < 1e-6;
    const normalPath = new Path2D();
    const indexPath = new Path2D();
    lines.forEach((line) => {
      const path = isIndex(line.level) ? indexPath : normalPath;
      line.points.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
      if (line.closed) path.closePath();
    });

    // Підписи горизонталей: верх цифр — у бік підвищення.
    const labelList = [];
    if (labels) {
      const labelLevels = lines.filter((line) => isIndex(line.level) || indexEvery === 1);
      const candidates = labelLevels.length ? labelLevels : lines;
      candidates.forEach((line) => {
        const path = walker(line.points, line.closed);
        if (path.length < 28) return;
        const spacing = Math.max(70, path.length / 3);
        for (let s = Math.min(26, path.length / 2); s < path.length - 8; s += spacing) {
          const p = path.at(s);
          if (p.x < 8 || p.y < 6 || p.x > nx - 9 || p.y > ny - 7) continue;
          const before = path.at(s - 7);
          const after = path.at(s + 7);
          let bend = Math.abs(after.angle - before.angle);
          if (bend > Math.PI) bend = 2 * Math.PI - bend;
          if (bend > 0.55) continue;
          if (labelList.some((l) => Math.hypot(l.x - p.x, l.y - p.y) < 22)) continue;
          const [gx, gy] = field.gradient(p.x, p.y);
          let angle = p.angle;
          // «Верх» тексту після повороту на angle: (sin, −cos).
          if (Math.sin(angle) * gx - Math.cos(angle) * gy < 0) angle += Math.PI;
          labelList.push({ x: p.x, y: p.y, angle, text: fmt(line.level, 0) });
        }
      });
    }

    // Бергштрихи: короткі риски вниз по схилу.
    const hachurePath = new Path2D();
    if (hachures) {
      lines.forEach((line) => {
        const path = walker(line.points, line.closed);
        if (path.length < 10) return;
        const spacing = clamp(path.length / 4, 16, 40);
        for (let s = spacing / 2; s < path.length; s += spacing) {
          const p = path.at(s);
          const [gx, gy] = field.gradient(p.x, p.y);
          const length = Math.hypot(gx, gy);
          if (length < 1e-6) continue;
          hachurePath.moveTo(p.x, p.y);
          hachurePath.lineTo(p.x - gx / length * 3.2, p.y - gy / length * 3.2);
        }
      });
    }

    // Відмітки висот: локальні максимуми.
    const spotList = [];
    if (spots) {
      const radius = Math.round(Math.min(nx, ny) / 9);
      for (let j = 4; j < ny - 4; j += 2) {
        for (let i = 4; i < nx - 4; i += 2) {
          const z = field.data[j * nx + i];
          if (z - field.min < (field.max - field.min) * 0.35) continue;
          let peak = true;
          for (let dj = -radius; dj <= radius && peak; dj += 2) {
            for (let di = -radius; di <= radius; di += 2) {
              if ((di || dj) && field.at(i + di, j + dj) > z) { peak = false; break; }
            }
          }
          if (peak && !spotList.some((s) => Math.hypot(s.x - i, s.y - j) < radius)) spotList.push({ x: i, y: j, z });
        }
      }
    }
    return { field, raster, normalPath, indexPath, hachurePath, labels: labelList, spots: spotList };
  };

  // Малює підготовлений шар на полотні розміром w × h (логічні пікселі).
  const drawMapLayer = (ctx, layer, w, h, { profile = null, marker = null } = {}) => {
    const { field } = layer;
    const k = w / (field.nx - 1);
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(layer.raster, -k / 2, -k / 2, w + k, h + k);
    ctx.font = "600 10px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const boxes = new Path2D();
    boxes.rect(0, 0, w, h);
    const placed = layer.labels.map((label) => {
      const width = ctx.measureText(label.text).width + 6;
      const cx = label.x * k;
      const cy = label.y * k;
      const cos = Math.cos(label.angle);
      const sin = Math.sin(label.angle);
      const corners = [[-width / 2, -6], [width / 2, -6], [width / 2, 6], [-width / 2, 6]]
        .map(([x, y]) => [cx + x * cos - y * sin, cy + x * sin + y * cos]);
      corners.forEach(([x, y], n) => (n ? boxes.lineTo(x, y) : boxes.moveTo(x, y)));
      boxes.closePath();
      return { ...label, cx, cy };
    });
    ctx.save();
    ctx.clip(boxes, "evenodd");
    ctx.scale(k, k);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = CONTOUR;
    ctx.lineWidth = 0.85 / k;
    ctx.stroke(layer.normalPath);
    ctx.stroke(layer.hachurePath);
    ctx.strokeStyle = CONTOUR_INDEX;
    ctx.lineWidth = 1.8 / k;
    ctx.stroke(layer.indexPath);
    ctx.restore();
    ctx.fillStyle = "#6b3a12";
    placed.forEach((label) => {
      ctx.save();
      ctx.translate(label.cx, label.cy);
      ctx.rotate(label.angle);
      ctx.fillText(label.text, 0, 0.5);
      ctx.restore();
    });
    layer.spots.forEach((spot) => {
      const x = spot.x * k;
      const y = spot.y * k;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = "#1d1d1d";
      ctx.fill();
      ctx.font = "600 11px system-ui";
      ctx.textAlign = "left";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255,255,255,.75)";
      const text = fmt(spot.z, 1);
      ctx.strokeText(text, x + 5, y - 6);
      ctx.fillStyle = "#1d1d1d";
      ctx.fillText(text, x + 5, y - 6);
    });
    if (profile) {
      const [a, b] = profile;
      ctx.strokeStyle = "rgba(255,255,255,.8)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(a.x * k, a.y * k);
      ctx.lineTo(b.x * k, b.y * k);
      ctx.stroke();
      ctx.strokeStyle = "#c62f26";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      [[a, "A"], [b, "B"]].forEach(([p, name]) => {
        ctx.beginPath();
        ctx.arc(p.x * k, p.y * k, 9, 0, Math.PI * 2);
        ctx.fillStyle = "#c62f26";
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = "700 11px system-ui";
        ctx.textAlign = "center";
        ctx.fillText(name, p.x * k, p.y * k + 0.5);
      });
    }
    if (marker) {
      ctx.beginPath();
      ctx.arc(marker.x * k, marker.y * k, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#1f5ea8";
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  };

  // ----------------------------------------------------------- Тривимірна блок-діаграма
  const createBlock = (view, { onChange } = {}) => {
    const { canvas, ctx } = view;
    const state = { yaw: -32, pitch: 38, exaggeration: 1, field: null, step: 10, profile: null, grid: null, banded: true };
    const N = 64;
    const prepare = () => {
      const { field } = state;
      const ny = Math.round(N * (field.ny - 1) / (field.nx - 1)) + 1;
      const nx = N + 1;
      const sx = (field.nx - 1) / (nx - 1);
      const sy = (field.ny - 1) / (ny - 1);
      const coarse = createField(nx, ny, (u, v) => field.sample(u * (field.nx - 1), v * (field.ny - 1)));
      coarse.min = field.min;
      coarse.max = field.max;
      // Відрізки горизонталей у кожній клітинці (щоб правильно перекривалися пагорбами).
      const cellSegments = new Map();
      levelsFor(field, state.step).forEach((level) => {
        traceLevel(coarse, level).forEach((line) => {
          for (let k = 0; k < line.points.length - (line.closed ? 0 : 1); k += 1) {
            const p = line.points[k];
            const q = line.points[(k + 1) % line.points.length];
            const ci = clamp(Math.floor(Math.min(p[0], q[0]) + 1e-6), 0, nx - 2);
            const cj = clamp(Math.floor(Math.min(p[1], q[1]) + 1e-6), 0, ny - 2);
            const key = cj * nx + ci;
            if (!cellSegments.has(key)) cellSegments.set(key, []);
            cellSegments.get(key).push([p, q, level]);
          }
        });
      });
      state.grid = { field: coarse, nx, ny, sx, sy, cellSegments };
    };
    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#eaf3f8");
      sky.addColorStop(1, "#f9fbf7");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      if (!state.grid) return;
      const { field: g, nx, ny } = state.grid;
      const ax = 1;
      const ay = (ny - 1) / (nx - 1);
      const range = Math.max(1e-6, g.max - g.min);
      const zTop = 0.32 * state.exaggeration;
      const zBase = -0.1;
      const yaw = state.yaw * Math.PI / 180;
      const pitch = state.pitch * Math.PI / 180;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const sinP = Math.sin(pitch);
      const cosP = Math.cos(pitch);
      const r = Math.hypot(ax, ay);
      const S = Math.min(w * 0.94 / (2 * r), h * 0.9 / (2 * r * sinP + (zTop - zBase) * cosP));
      const mid = -(zTop + zBase) * cosP / 2;
      const project = (gx, gy, z) => {
        const x = (gx / (nx - 1) * 2 - 1) * ax;
        const y = (gy / (ny - 1) * 2 - 1) * ay;
        const xr = x * cosY - y * sinY;
        const yr = x * sinY + y * cosY;
        return [w / 2 + xr * S, h / 2 + S * (yr * sinP - z * cosP - mid), yr];
      };
      const zOf = (value) => (value - g.min) / range * zTop;
      const points = new Array(nx * ny);
      for (let j = 0; j < ny; j += 1) {
        for (let i = 0; i < nx; i += 1) points[j * nx + i] = project(i, j, zOf(g.data[j * nx + i]));
      }
      const cells = [];
      for (let j = 0; j < ny - 1; j += 1) {
        for (let i = 0; i < nx - 1; i += 1) {
          const depth = points[j * nx + i][2] + points[j * nx + i + 1][2] + points[(j + 1) * nx + i][2] + points[(j + 1) * nx + i + 1][2];
          cells.push([depth, i, j]);
        }
      }
      cells.sort((p, q) => p[0] - q[0]);
      // Світло з північного заходу (сталий напрямок у просторі моделі).
      const light = [-0.5, -0.5, 0.707];
      const cellWorld = 2 / (nx - 1);
      ctx.lineJoin = "round";
      cells.forEach(([, i, j]) => {
        const a = g.data[j * nx + i];
        const b = g.data[j * nx + i + 1];
        const c = g.data[(j + 1) * nx + i + 1];
        const d = g.data[(j + 1) * nx + i];
        const zx = (zOf(b) + zOf(c) - zOf(a) - zOf(d)) / 2 / cellWorld;
        const zy = (zOf(d) + zOf(c) - zOf(a) - zOf(b)) / 2 / cellWorld;
        const length = Math.hypot(zx, zy, 1);
        const lambert = (-zx * light[0] - zy * light[1] + light[2]) / length;
        const tint = tintFor(g, (a + b + c + d) / 4, state.step, state.banded);
        const fill = rgb(tint, 0.5 + 0.62 * lambert);
        const p1 = points[j * nx + i];
        const p2 = points[j * nx + i + 1];
        const p3 = points[(j + 1) * nx + i + 1];
        const p4 = points[(j + 1) * nx + i];
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.lineTo(p3[0], p3[1]);
        ctx.lineTo(p4[0], p4[1]);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.strokeStyle = fill;
        ctx.lineWidth = 0.7;
        ctx.fill();
        ctx.stroke();
        const segments = state.grid.cellSegments.get(j * nx + i);
        if (segments) {
          ctx.beginPath();
          segments.forEach(([p, q, level]) => {
            const z = zOf(level) + 0.002;
            const s = project(p[0], p[1], z);
            const e = project(q[0], q[1], z);
            ctx.moveTo(s[0], s[1]);
            ctx.lineTo(e[0], e[1]);
          });
          ctx.strokeStyle = "rgba(122,65,19,.85)";
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
      });
      // Бічні стінки блока, що звернені до глядача.
      const sides = [
        { normal: [0, 1], along: (t) => [t * (nx - 1), ny - 1], n: nx },
        { normal: [0, -1], along: (t) => [(1 - t) * (nx - 1), 0], n: nx },
        { normal: [1, 0], along: (t) => [nx - 1, (1 - t) * (ny - 1)], n: ny },
        { normal: [-1, 0], along: (t) => [0, t * (ny - 1)], n: ny }
      ];
      sides.forEach((side) => {
        const facing = side.normal[0] * sinY + side.normal[1] * cosY;
        if (facing <= 0.001) return;
        const top = [];
        for (let k = 0; k < side.n; k += 1) {
          const [gx, gy] = side.along(k / (side.n - 1));
          top.push(project(gx, gy, zOf(g.sample(gx, gy))));
        }
        const [sx, sy] = side.along(0);
        const [ex, ey] = side.along(1);
        const baseStart = project(sx, sy, zBase);
        const baseEnd = project(ex, ey, zBase);
        const wall = new Path2D();
        top.forEach(([x, y], k) => (k ? wall.lineTo(x, y) : wall.moveTo(x, y)));
        wall.lineTo(baseEnd[0], baseEnd[1]);
        wall.lineTo(baseStart[0], baseStart[1]);
        wall.closePath();
        const shadeSide = 0.78 + 0.22 * (side.normal[0] * -0.707 + side.normal[1] * -0.707 > 0 ? 1 : 0.4);
        ctx.fillStyle = rgb([170, 128, 92], shadeSide);
        ctx.fill(wall);
        ctx.save();
        ctx.clip(wall);
        // Шари гірських порід.
        const strata = [[0.15, [196, 160, 112]], [0.45, [150, 108, 78]], [0.7, [184, 150, 104]]];
        strata.forEach(([f, color]) => {
          const z0 = zBase + (zTop - zBase) * f * 0.55;
          const a = project(sx, sy, z0);
          const b = project(ex, ey, z0);
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = rgb(color, shadeSide);
          ctx.lineWidth = Math.max(3, S * 0.035);
          ctx.stroke();
        });
        ctx.restore();
        ctx.strokeStyle = "rgba(60,40,25,.6)";
        ctx.lineWidth = 1;
        ctx.stroke(wall);
      });
      // Лінія профілю.
      if (state.profile) {
        const [a, b] = state.profile;
        ctx.beginPath();
        for (let k = 0; k <= 80; k += 1) {
          const t = k / 80;
          const fx = (a.x + (b.x - a.x) * t) / state.grid.sx;
          const fy = (a.y + (b.y - a.y) * t) / state.grid.sy;
          const p = project(fx, fy, zOf(g.sample(fx, fy)) + 0.006);
          if (k) ctx.lineTo(p[0], p[1]);
          else ctx.moveTo(p[0], p[1]);
        }
        ctx.strokeStyle = "#c62f26";
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      // Стрілка півночі.
      const north = project((nx - 1) / 2, 0, zBase);
      const south = project((nx - 1) / 2, ny - 1, zBase);
      const dx = north[0] - south[0];
      const dy = north[1] - south[1];
      const length = Math.hypot(dx, dy) || 1;
      const ox = w - 30;
      const oy = 34;
      ctx.beginPath();
      ctx.moveTo(ox - dx / length * 14, oy - dy / length * 14);
      ctx.lineTo(ox + dx / length * 14, oy + dy / length * 14);
      ctx.strokeStyle = "#24332a";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ox + dx / length * 14, oy + dy / length * 14, 3, 0, Math.PI * 2);
      ctx.fillStyle = "#c62f26";
      ctx.fill();
      ctx.font = "700 11px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#24332a";
      ctx.fillText("Пн", ox + dx / length * 26, oy + dy / length * 26);
    };
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        draw();
      });
    };
    // Обертання перетягуванням (по горизонталі; мишею — також нахил).
    let drag = null;
    canvas.addEventListener("pointerdown", (event) => {
      drag = { x: event.clientX, y: event.clientY, yaw: state.yaw, pitch: state.pitch, id: event.pointerId };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      state.yaw = drag.yaw + (event.clientX - drag.x) * 0.45;
      if (event.pointerType === "mouse") state.pitch = clamp(drag.pitch + (event.clientY - drag.y) * 0.3, 12, 88);
      if (onChange) onChange(state);
      schedule();
    });
    const end = () => { drag = null; };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    return {
      state,
      setField(field, step, banded = true) {
        state.field = field;
        state.step = step;
        state.banded = banded;
        prepare();
        schedule();
      },
      set(changes) {
        Object.assign(state, changes);
        schedule();
      },
      draw: schedule
    };
  };

  // ---------------------------------------------------------------------- Профіль
  const drawProfile = (view, samples, { step, field, lengthM, hover = null, title = "" }) => {
    const { canvas, ctx } = view;
    const w = canvas.width;
    const h = canvas.height;
    const m = { left: 46, right: 14, top: 22, bottom: 30 };
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#fbfdfb";
    ctx.fillRect(0, 0, w, h);
    if (!samples || samples.length < 2) {
      ctx.fillStyle = "#68776e";
      ctx.font = "13px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("Проведи лінію на карті, щоб побудувати профіль", w / 2, h / 2);
      return null;
    }
    const zs = samples.map((s) => s.z);
    const low = Math.floor((Math.min(...zs) - step * 0.3) / step) * step;
    const high = Math.ceil((Math.max(...zs) + step * 0.3) / step) * step;
    const plotW = w - m.left - m.right;
    const plotH = h - m.top - m.bottom;
    const X = (d) => m.left + d / lengthM * plotW;
    const Y = (z) => m.top + (1 - (z - low) / Math.max(1e-6, high - low)) * plotH;
    // Сітка висот.
    ctx.font = "10px system-ui";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const levels = (high - low) / step;
    const labelEvery = Math.ceil(levels / Math.max(2, Math.floor(plotH / 22)));
    for (let k = 0; k <= levels; k += 1) {
      const z = low + k * step;
      ctx.strokeStyle = k % labelEvery === 0 ? "#d5dfd7" : "#ebf0ec";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(m.left, Y(z));
      ctx.lineTo(w - m.right, Y(z));
      ctx.stroke();
      if (k % labelEvery === 0) {
        ctx.fillStyle = "#5c6d62";
        ctx.fillText(`${fmt(z, 0)}`, m.left - 6, Y(z));
      }
    }
    // Шкала відстаней.
    const niceSteps = [50, 100, 200, 250, 500, 1000, 2000, 5000];
    const tick = niceSteps.find((s) => lengthM / s <= Math.max(3, plotW / 70)) || 5000;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let d = 0; d <= lengthM + 1; d += tick) {
      ctx.strokeStyle = "#ebf0ec";
      ctx.beginPath();
      ctx.moveTo(X(d), m.top);
      ctx.lineTo(X(d), h - m.bottom);
      ctx.stroke();
      ctx.fillStyle = "#5c6d62";
      ctx.fillText(d >= 1000 || tick >= 1000 ? `${fmt(d / 1000, 2)} км` : `${fmt(d, 0)} м`, X(d), h - m.bottom + 6);
    }
    // Заливка профілю кольорами висот.
    const gradient = ctx.createLinearGradient(0, Y(field.max), 0, Y(field.min));
    for (let k = 0; k <= 10; k += 1) gradient.addColorStop(k / 10, rgb(ramp(1 - k / 10)));
    ctx.beginPath();
    ctx.moveTo(X(0), h - m.bottom);
    samples.forEach((s) => ctx.lineTo(X(s.d), Y(s.z)));
    ctx.lineTo(X(lengthM), h - m.bottom);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.beginPath();
    samples.forEach((s, k) => (k ? ctx.lineTo(X(s.d), Y(s.z)) : ctx.moveTo(X(s.d), Y(s.z))));
    ctx.strokeStyle = "#5b3311";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();
    // Осі та підписи.
    ctx.strokeStyle = "#8a9a8f";
    ctx.beginPath();
    ctx.moveTo(m.left, m.top);
    ctx.lineTo(m.left, h - m.bottom);
    ctx.lineTo(w - m.right, h - m.bottom);
    ctx.stroke();
    ctx.fillStyle = "#c62f26";
    ctx.font = "700 12px system-ui";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText("A", m.left + 3, m.top - 7);
    ctx.textAlign = "right";
    ctx.fillText("B", w - m.right, m.top - 7);
    ctx.fillStyle = "#5c6d62";
    ctx.font = "11px system-ui";
    ctx.textAlign = "center";
    const exaggeration = (plotH / (high - low)) / (plotW / lengthM);
    ctx.fillText(`${title && w > 520 ? `${title} · ` : ""}вертикальне збільшення ×${fmt(exaggeration, 0)}`, (m.left + w - m.right) / 2, m.top - 7);
    ctx.save();
    ctx.translate(11, (m.top + h - m.bottom) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("висота, м", 0, 0);
    ctx.restore();
    if (hover !== null) {
      const s = samples[Math.round(clamp(hover, 0, 1) * (samples.length - 1))];
      ctx.strokeStyle = "#1f5ea8";
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(X(s.d), m.top);
      ctx.lineTo(X(s.d), h - m.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(X(s.d), Y(s.z), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#1f5ea8";
      ctx.fill();
      const text = `${fmt(s.z, 0)} м · ${s.d >= 1000 ? `${fmt(s.d / 1000, 2)} км` : `${fmt(s.d, 0)} м`}`;
      ctx.font = "600 11px system-ui";
      const tw = ctx.measureText(text).width + 10;
      const tx = clamp(X(s.d) - tw / 2, m.left, w - m.right - tw);
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.fillRect(tx, m.top + 2, tw, 18);
      ctx.fillStyle = "#1f3b5e";
      ctx.textAlign = "left";
      ctx.fillText(text, tx + 5, m.top + 15);
    }
    return { left: m.left, right: w - m.right };
  };

  // Легенда шкали висот.
  const renderLegend = (node, field, step, banded) => {
    if (!node) return;
    node.replaceChildren();
    const levels = levelsFor(field, step);
    const edges = [field.min, ...levels.filter((z) => z > field.min && z < field.max), field.max];
    const bar = document.createElement("div");
    bar.className = "legend-bar";
    for (let k = 0; k < edges.length - 1; k += 1) {
      const span = document.createElement("span");
      span.style.flex = String(edges[k + 1] - edges[k]);
      span.style.background = rgb(tintFor(field, (edges[k] + edges[k + 1]) / 2, step, banded));
      bar.append(span);
    }
    const scale = document.createElement("div");
    scale.className = "legend-scale";
    [`${fmt(field.min, 0)} м`, "висота", `${fmt(field.max, 0)} м`].forEach((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      scale.append(span);
    });
    node.append(bar, scale);
  };

  // Взаємодія з картою: перетягування задає лінію профілю A–B, дотик/наведення показує висоту.
  const attachMapInput = (canvas, { toGrid, onLine, onPoint, onLeave }) => {
    let drag = null;
    const local = (event) => {
      const rect = canvas.getBoundingClientRect();
      return toGrid((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    };
    canvas.addEventListener("pointerdown", (event) => {
      canvas.setPointerCapture(event.pointerId);
      drag = { start: local(event), moved: false, id: event.pointerId, x: event.clientX, y: event.clientY };
      onPoint(drag.start);
    });
    canvas.addEventListener("pointermove", (event) => {
      const p = local(event);
      if (drag && drag.id === event.pointerId) {
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8) drag.moved = true;
        if (drag.moved) onLine(drag.start, p);
      }
      onPoint(p);
    });
    canvas.addEventListener("pointerup", () => { drag = null; });
    canvas.addEventListener("pointercancel", () => { drag = null; });
    canvas.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse" && onLeave) onLeave(); });
  };

  // ---------------------------------------------------------------- Горизонталі
  boot("горизонталі", () => {
    const stepSelect = byId("contour-step");
    const tintsToggle = byId("terrain-tints");
    const shadeToggle = byId("terrain-shade");
    const labelsToggle = byId("terrain-labels");
    const readout = byId("terrain-height");
    const legend = byId("terrain-legend");
    const pitchInput = byId("terrain-pitch");
    const exaggerationInput = byId("terrain-exaggeration");
    if (!stepSelect || !byId("terrain-canvas")) return;
    const NX = 241;
    const NY = 161;
    const WIDTH_M = 4000; // ширина фрагмента карти на місцевості
    const metersPerCell = WIDTH_M / (NX - 1);
    let field = null;
    let layer = null;
    let profile = [{ x: 30, y: 100 }, { x: 210, y: 60 }];
    let marker = null;
    let hover = null;

    const makeTerrain = (seed) => {
      const rand = mulberry32(seed);
      const fbm = makeNoise(rand);
      const features = [];
      const hills = 3 + Math.floor(rand() * 3);
      for (let k = 0; k < hills; k += 1) {
        features.push({ x: 0.12 + rand() * 0.76, y: 0.15 + rand() * 0.7, r: 0.1 + rand() * 0.14, h: 45 + rand() * 75 });
      }
      if (rand() < 0.7) features.push({ x: 0.2 + rand() * 0.6, y: 0.2 + rand() * 0.6, r: 0.07 + rand() * 0.06, h: -(25 + rand() * 25) });
      const valleyY = 0.25 + rand() * 0.5;
      const valleyBend = (rand() - 0.5) * 0.5;
      const aspect = (NY - 1) / (NX - 1);
      return createField(NX, NY, (u, v) => {
        const y = v * aspect;
        let z = 150 + 70 * fbm(u * 2.4, y * 2.4, 5);
        features.forEach((f) => {
          const dx = u - f.x;
          const dy = y - f.y * aspect;
          z += f.h * Math.exp(-(dx * dx + dy * dy) / (2 * f.r * f.r));
        });
        // Річкова долина, що перетинає ділянку.
        const centre = (valleyY + valleyBend * Math.sin(u * 3.2)) * aspect;
        z -= 32 * Math.exp(-((y - centre) ** 2) / 0.004);
        return z;
      });
    };

    const mapView = context("terrain-canvas", { fluid: true, aspect: (NY - 1) / (NX - 1), onResize: () => drawMap() });
    const profileView = context("profile-canvas", { fluid: true, onResize: () => drawProfileNow() });
    const blockView = context("terrain-3d", { fluid: true, aspect: 0.68, onResize: () => block.draw() });
    const block = createBlock(blockView, {
      onChange: (state) => { if (pitchInput) pitchInput.value = String(Math.round(state.pitch)); }
    });

    const step = () => Number(stepSelect.value) || 10;
    const samplesAlong = () => {
      const [a, b] = profile;
      const length = Math.hypot(b.x - a.x, b.y - a.y) * metersPerCell;
      const count = 220;
      return {
        length,
        samples: Array.from({ length: count + 1 }, (_, k) => {
          const t = k / count;
          return { d: t * length, z: field.sample(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) };
        })
      };
    };
    const drawMap = () => {
      if (!layer) return;
      let hoverMarker = marker;
      if (hover !== null) {
        const [a, b] = profile;
        hoverMarker = { x: a.x + (b.x - a.x) * hover, y: a.y + (b.y - a.y) * hover };
      }
      drawMapLayer(mapView.ctx, layer, mapView.canvas.width, mapView.canvas.height, { profile, marker: hoverMarker });
    };
    let profileFrame = null;
    const drawProfileNow = () => {
      if (!field) return;
      const { length, samples } = samplesAlong();
      profileFrame = drawProfile(profileView, length > 30 ? samples : null, { step: step(), field, lengthM: length, hover, title: `Профіль A–B, ${length >= 1000 ? `${fmt(length / 1000, 2)} км` : `${fmt(length, 0)} м`}` });
    };
    const rebuild = () => {
      layer = buildMapLayer(field, {
        step: step(),
        metersPerCell,
        tints: tintsToggle.checked,
        shade: shadeToggle.checked,
        labels: labelsToggle.checked,
        spots: true
      });
      renderLegend(legend, field, step(), true);
      drawMap();
      drawProfileNow();
      block.setField(field, step(), true);
      block.set({ profile });
    };
    const regenerate = () => {
      field = makeTerrain(Math.floor(Math.random() * 1e9));
      rebuild();
    };

    let raf = 0;
    const redraw = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        drawMap();
        drawProfileNow();
      });
    };
    attachMapInput(mapView.canvas, {
      toGrid: (u, v) => ({ x: clamp(u, 0, 1) * (NX - 1), y: clamp(v, 0, 1) * (NY - 1) }),
      onLine: (a, b) => {
        profile = [a, b];
        hover = null;
        block.set({ profile });
        redraw();
      },
      onPoint: (p) => {
        if (!field) return;
        const z = field.sample(p.x, p.y);
        readout.textContent = `Висота: ${fmt(z, 0)} м · між горизонталями ${fmt(Math.floor(z / step()) * step(), 0)} і ${fmt(Math.ceil(z / step() + 1e-9) * step(), 0)} м`;
      },
      onLeave: () => { readout.textContent = "Висота: —"; }
    });
    const profileCanvas = profileView.canvas;
    const profileHover = (event) => {
      if (!profileFrame) return;
      const rect = profileCanvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) * profileCanvas.width / rect.width;
      hover = clamp((x - profileFrame.left) / (profileFrame.right - profileFrame.left), 0, 1);
      redraw();
    };
    profileCanvas.addEventListener("pointermove", profileHover);
    profileCanvas.addEventListener("pointerdown", profileHover);
    profileCanvas.addEventListener("pointerleave", () => { hover = null; redraw(); });

    [stepSelect, tintsToggle, shadeToggle, labelsToggle].forEach((input) => input.addEventListener("change", rebuild));
    listen("regenerate-terrain", "click", regenerate);
    if (pitchInput) pitchInput.addEventListener("input", () => block.set({ pitch: Number(pitchInput.value) }));
    if (exaggerationInput) exaggerationInput.addEventListener("input", () => block.set({ exaggeration: Number(exaggerationInput.value) }));
    regenerate();
  });

  // ------------------------------------------------------------- Форми рельєфу
  const LANDFORMS = {
    mountain: {
      title: "Гора",
      description: "Значне підвищення з вершиною, від якої поверхня знижується в усі боки. Біля вершини часто ставлять відмітку висоти.",
      clue: "Замкнені горизонталі, бергштрихи спрямовані від центру назовні; висоти зростають до центру.",
      height: (x, y) => 1.05 * Math.exp(-((x * x) / 0.2 + (y * y) / 0.26)) + 0.05 * Math.sin(x * 3 + y * 2)
    },
    hill: {
      title: "Пагорб",
      description: "Невисоке (до 200 м) підвищення з пологими схилами та округлою вершиною.",
      clue: "Кілька замкнених горизонталей, що розташовані рідко, — схили пологі.",
      height: (x, y) => 0.45 * Math.exp(-((x * x) / 0.45 + (y * y) / 0.38))
    },
    depression: {
      title: "Западина (улоговина)",
      description: "Замкнене пониження, у якому поверхня нижча від навколишньої місцевості.",
      clue: "Замкнені горизонталі, але бергштрихи спрямовані всередину, до дна; висоти зменшуються до центру.",
      height: (x, y) => -1.05 * Math.exp(-((x * x) / 0.2 + (y * y) / 0.26))
    },
    ridge: {
      title: "Хребет",
      description: "Витягнуте підвищення; від його осі (вододільної лінії) схили спадають у протилежні боки.",
      clue: "Видовжені горизонталі вигинаються опуклістю в бік зниження.",
      height: (x, y) => 0.95 * Math.exp(-((y + 0.12 * Math.sin(x * 1.5)) ** 2) / 0.12) * (0.75 + 0.25 * Math.cos(x * 1.3)) - 0.15 * Math.abs(x) * 0.3
    },
    valley: {
      title: "Долина",
      description: "Витягнуте пониження між підвищеннями, зазвичай з річкою на дні; поступово знижується в одному напрямку.",
      clue: "Горизонталі вигинаються опуклістю (вершиною «V») вгору за течією, у бік підвищення.",
      height: (x, y) => 0.55 + 0.35 * x - 0.85 * Math.exp(-(y * y) / 0.12) * (0.65 + 0.2 * x) + 0.15 * y * y
    },
    gully: {
      title: "Яр",
      description: "Вузьке глибоке ерозійне пониження з крутими, часто оголеними схилами.",
      clue: "Вузький гострий вигин горизонталей, що розташовані дуже густо.",
      height: (x, y) => 0.3 + 0.25 * x - 0.95 * Math.exp(-((y - 0.06 * Math.sin(x * 4)) ** 2) / 0.012) * (1 / (1 + Math.exp(-(x + 0.6) * 5)))
    },
    saddle: {
      title: "Сідловина",
      description: "Найнижча ділянка між двома сусідніми вершинами на хребті; через сідловини часто прокладають перевали й дороги.",
      clue: "Між двома системами замкнених горизонталей — «пояс», де горизонталі розходяться у вигляді пісочного годинника.",
      height: (x, y) => 0.72 * Math.exp(-(((x - 0.62) ** 2) / 0.16 + (y * y) / 0.3)) + 0.72 * Math.exp(-(((x + 0.62) ** 2) / 0.16 + (y * y) / 0.3)) + 0.12 * Math.exp(-(y * y) / 0.5)
    }
  };
  const FORM_NX = 201;
  const FORM_NY = 135;
  const formField = (key, nx = FORM_NX, ny = FORM_NY) => {
    const model = LANDFORMS[key];
    const aspect = (ny - 1) / (nx - 1);
    return createField(nx, ny, (u, v) => 150 + 100 * model.height((u - 0.5) * 2.8, (v - 0.5) * 2.8 * aspect));
  };

  boot("форми рельєфу", () => {
    const select = byId("landform-select");
    const hachures = byId("hachures-toggle");
    const elevationLabels = byId("elevation-toggle");
    const tints = byId("landform-tints");
    if (!select || !byId("landform-canvas")) return;
    const mapView = context("landform-canvas", { fluid: true, aspect: (FORM_NY - 1) / (FORM_NX - 1), onResize: () => drawMap() });
    const blockView = context("landform-3d", { fluid: true, aspect: 0.68, onResize: () => block.draw() });
    const profileView = context("landform-profile", { fluid: true, onResize: () => drawFormProfile() });
    const block = createBlock(blockView);
    block.set({ pitch: 34, yaw: -28 });
    let field = null;
    let layer = null;
    const profileLine = [{ x: 0, y: (FORM_NY - 1) / 2 }, { x: FORM_NX - 1, y: (FORM_NY - 1) / 2 }];
    const drawMap = () => {
      if (layer) drawMapLayer(mapView.ctx, layer, mapView.canvas.width, mapView.canvas.height, { profile: profileLine });
    };
    const drawFormProfile = () => {
      if (!field) return;
      const lengthM = 2000;
      const samples = Array.from({ length: 201 }, (_, k) => ({ d: k / 200 * lengthM, z: field.sample(k / 200 * (FORM_NX - 1), (FORM_NY - 1) / 2) }));
      drawProfile(profileView, samples, { step: 10, field, lengthM, title: "Профіль A–B" });
    };
    const draw = () => {
      const model = LANDFORMS[select.value];
      field = formField(select.value);
      layer = buildMapLayer(field, {
        step: 10,
        metersPerCell: 2000 / (FORM_NX - 1),
        tints: tints ? tints.checked : true,
        labels: elevationLabels.checked,
        hachures: hachures.checked,
        spots: elevationLabels.checked
      });
      drawMap();
      drawFormProfile();
      block.setField(field, 10, true);
      block.set({ profile: profileLine });
      byId("landform-title").textContent = model.title;
      byId("landform-description").textContent = model.description;
      byId("landform-clue").textContent = `Як розпізнати: ${model.clue}`;
    };
    [select, hachures, elevationLabels, tints].filter(Boolean).forEach((element) => element.addEventListener("change", draw));
    draw();

    // Вікторина: впізнай форму за фрагментом карти.
    const quizView = context("landform-quiz-canvas", { fluid: true, aspect: 0.62, onResize: () => drawQuiz() });
    const options = byId("landform-options");
    const feedback = byId("landform-feedback");
    const names = Object.keys(LANDFORMS);
    let current = null;
    let quizLayer = null;
    let score = 0;
    const drawQuiz = () => {
      if (quizView && quizLayer) drawMapLayer(quizView.ctx, quizLayer, quizView.canvas.width, quizView.canvas.height);
    };
    const nextQuestion = () => {
      const previous = current;
      do current = names[Math.floor(Math.random() * names.length)];
      while (current === previous);
      const qf = formField(current, 161, 101);
      quizLayer = buildMapLayer(qf, { step: 10, metersPerCell: 12.5, tints: false, shade: false, labels: true, hachures: true, spots: false });
      drawQuiz();
      feedback.textContent = "";
      feedback.className = "";
      options.replaceChildren();
      const choices = [current, ...names.filter((key) => key !== current).sort(() => Math.random() - 0.5).slice(0, 3)]
        .sort(() => Math.random() - 0.5);
      let solved = false;
      choices.forEach((key) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "option-button";
        button.textContent = LANDFORMS[key].title;
        button.addEventListener("click", () => {
          if (solved) return;
          if (key === current) {
            button.classList.add("correct");
            feedback.textContent = `Правильно! ${LANDFORMS[key].clue}`;
            feedback.className = "feedback-ok";
            score += 1;
            byId("landform-score").textContent = String(score);
            solved = true;
          } else {
            button.classList.add("incorrect");
            feedback.textContent = "Не зовсім. Подивись на напрямок бергштрихів і підписи висот.";
            feedback.className = "feedback-bad";
          }
        });
        options.append(button);
      });
    };
    listen("new-landform-question", "click", nextQuestion);
    nextQuestion();
  });
})();
