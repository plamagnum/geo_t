// Умовні знаки, кольори й товщини ліній для контурних карт.
// ------------------------------------------------------------- Умовні знаки
export const STAMPS = {
  city: { name: "Місто", draw: (ctx, r, color) => { circle(ctx, 0, 0, r * 0.55, "#fff", color, r * 0.22); circle(ctx, 0, 0, r * 0.2, color); } },
  capital: { name: "Столиця", draw: (ctx, r, color) => { circle(ctx, 0, 0, r * 0.7, "#fff", color, r * 0.18); star(ctx, r * 0.5, color); } },
  peak: { name: "Вершина", draw: (ctx, r, color) => { triangle(ctx, r, color); } },
  volcano: {
    name: "Вулкан",
    draw: (ctx, r) => {
      triangle(ctx, r, "#5b3a1e");
      ctx.strokeStyle = "#e0301e";
      ctx.lineWidth = r * 0.16;
      ctx.lineCap = "round";
      [[-0.45, -1.3], [0, -1.45], [0.45, -1.3]].forEach(([dx, dy]) => {
        ctx.beginPath();
        ctx.moveTo(dx * 0.4 * r, -0.62 * r);
        ctx.lineTo(dx * r, dy * r);
        ctx.stroke();
      });
    }
  },
  pin: {
    name: "Позначка",
    draw: (ctx, r, color) => {
      ctx.beginPath();
      ctx.moveTo(0, r * 0.95);
      ctx.bezierCurveTo(-r * 0.9, -r * 0.1, -r * 0.7, -r * 1.25, 0, -r * 1.25);
      ctx.bezierCurveTo(r * 0.7, -r * 1.25, r * 0.9, -r * 0.1, 0, r * 0.95);
      ctx.fillStyle = color;
      ctx.fill();
      circle(ctx, 0, -r * 0.45, r * 0.3, "#fff");
    }
  },
  num: { name: "Номер", draw: (ctx, r, color, label = "1") => {
    circle(ctx, 0, 0, r * 0.8, color, "#fff", r * 0.12);
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${r * (label.length > 1 ? 0.85 : 1.05)}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, r * 0.05);
  } },
  waterfall: {
    name: "Водоспад",
    draw: (ctx, r) => {
      ctx.strokeStyle = "#1f6fb2";
      ctx.lineWidth = r * 0.22;
      ctx.lineCap = "round";
      [-0.4, 0, 0.4].forEach((dx) => {
        ctx.beginPath();
        ctx.moveTo(dx * r, -r * 0.7);
        ctx.lineTo(dx * r, r * 0.7);
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, -r * 0.7);
      ctx.lineTo(r * 0.8, -r * 0.7);
      ctx.stroke();
    }
  },
  coal: { name: "Кам’яне вугілля", group: "minerals", draw: (ctx, r) => { ctx.fillStyle = "#111"; ctx.fillRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1); } },
  oil: {
    name: "Нафта",
    group: "minerals",
    draw: (ctx, r) => {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.bezierCurveTo(r * 0.25, -r * 0.4, r * 0.65, 0, r * 0.65, r * 0.25);
      ctx.arc(0, r * 0.25, r * 0.65, 0, Math.PI);
      ctx.bezierCurveTo(-r * 0.65, 0, -r * 0.25, -r * 0.4, 0, -r * 0.85);
      ctx.fillStyle = "#111";
      ctx.fill();
    }
  },
  gas: {
    name: "Природний газ",
    group: "minerals",
    draw: (ctx, r) => {
      circle(ctx, 0, 0, r * 0.6, "#fff", "#1f5ea8", r * 0.2);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.6, -Math.PI / 2, Math.PI / 2);
      ctx.fillStyle = "#1f5ea8";
      ctx.fill();
    }
  },
  ore: {
    name: "Залізні руди",
    group: "minerals",
    draw: (ctx, r) => {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.75);
      ctx.lineTo(r * 0.6, 0);
      ctx.lineTo(0, r * 0.75);
      ctx.lineTo(-r * 0.6, 0);
      ctx.closePath();
      ctx.fillStyle = "#b3261e";
      ctx.fill();
      ctx.strokeStyle = "#111";
      ctx.lineWidth = r * 0.12;
      ctx.stroke();
    }
  },
  gold: { name: "Золото", group: "minerals", draw: (ctx, r) => { circle(ctx, 0, 0, r * 0.62, "#f2c230", "#8a6a00", r * 0.14); } },
  // Корисні копалини (карта України, 8 клас) — як в атласі.
  brownCoal: { name: "Буре вугілля", group: "minerals", draw: (ctx, r) => { ctx.fillStyle = "#7a4b22"; ctx.fillRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1); } },
  manganese: {
    name: "Марганцеві руди",
    group: "minerals",
    draw: (ctx, r) => {
      diamond(ctx, r, "#5b2a86");
      ctx.strokeStyle = "#111";
      ctx.lineWidth = r * 0.12;
      ctx.stroke();
    }
  },
  titanium: { name: "Титанові руди", group: "minerals", draw: (ctx, r) => badge(ctx, r, "circle", "#7d8a96", "Ti") },
  uranium: { name: "Уранові руди", group: "minerals", draw: (ctx, r) => badge(ctx, r, "circle", "#f2d230", "U", "#111") },
  graphite: { name: "Графіт", group: "minerals", draw: (ctx, r) => badge(ctx, r, "circle", "#444", "C") },
  salt: {
    name: "Кухонна сіль",
    group: "minerals",
    draw: (ctx, r) => {
      ctx.fillStyle = "#fff";
      ctx.fillRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
      ctx.strokeStyle = "#1f5ea8";
      ctx.lineWidth = r * 0.14;
      ctx.strokeRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, -r * 0.55);
      ctx.lineTo(r * 0.55, r * 0.55);
      ctx.moveTo(r * 0.55, -r * 0.55);
      ctx.lineTo(-r * 0.55, r * 0.55);
      ctx.stroke();
    }
  },
  potash: {
    name: "Калійні солі",
    group: "minerals",
    draw: (ctx, r) => {
      ctx.fillStyle = "#e58fb5";
      ctx.fillRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
      ctx.strokeStyle = "#8a2152";
      ctx.lineWidth = r * 0.12;
      ctx.strokeRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
    }
  },
  sulfur: {
    name: "Сірка",
    group: "minerals",
    draw: (ctx, r) => {
      triangle(ctx, r, "#f2d230");
      ctx.strokeStyle = "#7a6400";
      ctx.lineWidth = r * 0.12;
      ctx.stroke();
    }
  },
  amber: { name: "Бурштин", group: "minerals", draw: (ctx, r) => { circle(ctx, 0, 0, r * 0.6, "#f29a1e", "#8a4a00", r * 0.14); } },
  // Господарство: електростанції, порти, галузі промисловості.
  npp: { name: "АЕС", group: "economy", draw: (ctx, r) => badge(ctx, r, "circle", "#d62828", "А") },
  hpp: { name: "ГЕС", group: "economy", draw: (ctx, r) => badge(ctx, r, "circle", "#1f5ea8", "Г") },
  tpp: { name: "ТЕС", group: "economy", draw: (ctx, r) => badge(ctx, r, "circle", "#5b4636", "Т") },
  port: {
    name: "Морський порт",
    group: "economy",
    draw: (ctx, r) => {
      circle(ctx, 0, 0, r * 0.8, "#fff", "#1f5ea8", r * 0.12);
      ctx.strokeStyle = "#1f5ea8";
      ctx.lineWidth = r * 0.14;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.45);
      ctx.lineTo(0, r * 0.5);
      ctx.moveTo(-r * 0.3, -r * 0.2);
      ctx.lineTo(r * 0.3, -r * 0.2);
      ctx.moveTo(-r * 0.45, r * 0.12);
      ctx.quadraticCurveTo(-r * 0.4, r * 0.5, 0, r * 0.5);
      ctx.quadraticCurveTo(r * 0.4, r * 0.5, r * 0.45, r * 0.12);
      ctx.stroke();
      circle(ctx, 0, -r * 0.55, r * 0.12, null, "#1f5ea8", r * 0.1);
    }
  },
  metal: { name: "Металургія", group: "economy", draw: (ctx, r) => badge(ctx, r, "square", "#3c66a8", "Ме") },
  machine: { name: "Машинобудування", group: "economy", draw: (ctx, r) => badge(ctx, r, "square", "#c0392b", "Мб") },
  chemical: { name: "Хімічна промисловість", group: "economy", draw: (ctx, r) => badge(ctx, r, "square", "#8e44ad", "Х") },
  // Погода (тема «Вода в атмосфері»): хмарність і атмосферні явища, як у щоденнику погоди.
  clear: { name: "Ясно", group: "weather", draw: (ctx, r, color) => { circle(ctx, 0, 0, r * 0.62, "#fff", color, r * 0.16); } },
  partly: {
    name: "Мінлива хмарність",
    group: "weather",
    draw: (ctx, r, color) => {
      circle(ctx, 0, 0, r * 0.62, "#fff", color, r * 0.16);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, -Math.PI / 2, Math.PI / 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  },
  overcast: { name: "Похмуро", group: "weather", draw: (ctx, r, color) => { circle(ctx, 0, 0, r * 0.62, color, color, r * 0.16); } },
  rain: {
    name: "Дощ",
    group: "weather",
    draw: (ctx, r, color) => {
      [[-0.38, 0.3], [0.38, 0.3], [0, -0.35]].forEach(([dx, dy]) => circle(ctx, dx * r, dy * r, r * 0.22, color, "#fff", r * 0.06));
    }
  },
  snow: {
    name: "Сніг",
    group: "weather",
    draw: (ctx, r, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = r * 0.16;
      ctx.lineCap = "round";
      for (let k = 0; k < 3; k += 1) {
        const angle = Math.PI / 2 + k * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * r * 0.7, Math.sin(angle) * r * 0.7);
        ctx.lineTo(-Math.cos(angle) * r * 0.7, -Math.sin(angle) * r * 0.7);
        ctx.stroke();
      }
    }
  },
  hail: {
    name: "Град",
    group: "weather",
    draw: (ctx, r, color) => {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.65);
      ctx.lineTo(r * 0.65, r * 0.5);
      ctx.lineTo(-r * 0.65, r * 0.5);
      ctx.closePath();
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = r * 0.16;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  },
  fog: {
    name: "Туман",
    group: "weather",
    draw: (ctx, r, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = r * 0.16;
      ctx.lineCap = "round";
      [-0.45, 0, 0.45].forEach((dy) => {
        ctx.beginPath();
        ctx.moveTo(-r * 0.7, dy * r);
        ctx.lineTo(r * 0.7, dy * r);
        ctx.stroke();
      });
    }
  },
  thunder: {
    name: "Гроза",
    group: "weather",
    draw: (ctx, r, color) => {
      ctx.beginPath();
      [[0.15, -0.85], [-0.45, 0.1], [-0.02, 0.1], [-0.2, 0.85], [0.5, -0.2], [0.08, -0.2], [0.35, -0.85]].forEach(([x, y], k) => (k ? ctx.lineTo(x * r, y * r) : ctx.moveTo(x * r, y * r)));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = r * 0.06;
      ctx.stroke();
    }
  }
};
export function circle(ctx, x, y, r, fill, stroke, width) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
function star(ctx, r, color) {
  ctx.beginPath();
  for (let k = 0; k < 10; k += 1) {
    const radius = k % 2 ? r * 0.42 : r;
    const angle = -Math.PI / 2 + k * Math.PI / 5;
    ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
function diamond(ctx, r, color) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.75);
  ctx.lineTo(r * 0.6, 0);
  ctx.lineTo(0, r * 0.75);
  ctx.lineTo(-r * 0.6, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
// Знак-позначка: коло чи квадрат із літерами (АЕС, ГЕС, галузі, рідкісні руди).
function badge(ctx, r, shape, fill, text, ink = "#fff") {
  ctx.beginPath();
  if (shape === "circle") ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
  else ctx.rect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = r * 0.1;
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.font = `800 ${r * (text.length > 1 ? 0.72 : 0.95)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 0, r * 0.06);
}
function triangle(ctx, r, color) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.75);
  ctx.lineTo(r * 0.75, r * 0.55);
  ctx.lineTo(-r * 0.75, r * 0.55);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export const COLORS = [
  ["#d62828", "Червоний"], ["#1f5ea8", "Синій"], ["#2a9d8f", "Бірюзовий"], ["#2b9348", "Зелений"],
  ["#e9a100", "Жовтий"], ["#8a5a2b", "Коричневий"], ["#7b2cbf", "Фіолетовий"], ["#111111", "Чорний"]
];
export const SIZES = [[2, "Тонка"], [4, "Середня"], [8, "Товста"]];