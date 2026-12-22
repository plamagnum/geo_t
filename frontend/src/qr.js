// Генератор QR-кодів: що закодувати (типи вмісту) і як намалювати (SVG, PNG).
// Усе виконується в браузері: паролі Wi-Fi, телефони тощо на сервер не надсилаються.

const wifiEsc = (s) => String(s).replace(/([\\;,:"])/g, "\\$1");
const cardEsc = (s) => String(s).replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
const phone = (s) => String(s).replace(/[^\d+]/g, "");
// Без «https://» телефон покаже адресу як звичайний текст, а не як посилання.
const link = (s) => (!s || /^([a-z][a-z\d+.-]*:\/\/|(mailto|tel|sms|geo|viber|tg):)/i.test(s) ? s : `https://${s}`);

// Поле: { id, label, kind, placeholder, options, wide, secret }. secret — не запам'ятовувати в браузері.
export const QR_TYPES = {
  url: {
    label: "Посилання",
    fields: [{ id: "url", label: "Адреса сторінки", kind: "url", placeholder: "https://example.com", wide: true }],
    build: (v) => link(v.url.trim())
  },
  text: {
    label: "Текст",
    fields: [{ id: "text", label: "Будь-який текст", kind: "area", placeholder: "Напр.: домашнє завдання — § 12, запитання 1–4", wide: true }],
    build: (v) => (v.text.trim() ? v.text : "")
  },
  wifi: {
    label: "Wi-Fi",
    fields: [
      { id: "ssid", label: "Назва мережі (SSID)", kind: "text", placeholder: "School_WiFi" },
      { id: "sec", label: "Захист", kind: "select", options: [["WPA", "WPA / WPA2 / WPA3"], ["WEP", "WEP"], ["nopass", "Без пароля"]] },
      { id: "pass", label: "Пароль", kind: "text", secret: true, hiddenIf: (v) => v.sec === "nopass" },
      { id: "hidden", label: "Прихована мережа", kind: "check", wide: true }
    ],
    build: (v) => (v.ssid ? `WIFI:T:${v.sec};S:${wifiEsc(v.ssid)};${v.sec === "nopass" ? "" : `P:${wifiEsc(v.pass)};`}${v.hidden ? "H:true;" : ""};` : "")
  },
  tel: {
    label: "Телефон",
    fields: [{ id: "tel", label: "Номер телефону", kind: "tel", placeholder: "+380 67 123 45 67" }],
    build: (v) => (phone(v.tel) ? `tel:${phone(v.tel)}` : "")
  },
  sms: {
    label: "SMS",
    fields: [
      { id: "tel", label: "Номер телефону", kind: "tel", placeholder: "+380 67 123 45 67" },
      { id: "msg", label: "Текст повідомлення", kind: "area", placeholder: "Доброго дня!", wide: true }
    ],
    build: (v) => (phone(v.tel) ? `SMSTO:${phone(v.tel)}:${v.msg}` : "")
  },
  mail: {
    label: "Email",
    fields: [
      { id: "to", label: "Кому", kind: "email", placeholder: "name@example.com" },
      { id: "subject", label: "Тема", kind: "text", placeholder: "Домашнє завдання, 8-А" },
      { id: "body", label: "Текст листа", kind: "area", wide: true }
    ],
    build: (v) => {
      if (!v.to.trim()) return "";
      const query = [v.subject && `subject=${encodeURIComponent(v.subject)}`, v.body && `body=${encodeURIComponent(v.body)}`].filter(Boolean);
      return `mailto:${v.to.trim()}${query.length ? `?${query.join("&")}` : ""}`;
    }
  },
  vcard: {
    label: "Візитка",
    fields: [
      { id: "first", label: "Ім’я", kind: "text", placeholder: "Олена" },
      { id: "last", label: "Прізвище", kind: "text", placeholder: "Коваленко" },
      { id: "org", label: "Заклад або компанія", kind: "text", placeholder: "Ліцей №3" },
      { id: "title", label: "Посада", kind: "text", placeholder: "Учитель географії" },
      { id: "tel", label: "Телефон", kind: "tel", placeholder: "+380 67 123 45 67" },
      { id: "email", label: "Email", kind: "email", placeholder: "name@example.com" },
      { id: "site", label: "Сайт", kind: "url", placeholder: "https://example.com" },
      { id: "address", label: "Адреса", kind: "text", placeholder: "м. Київ, вул. Шкільна, 1" }
    ],
    build: (v) => {
      if (!(v.first.trim() || v.last.trim() || phone(v.tel) || v.email.trim())) return "";
      const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:${cardEsc(v.last)};${cardEsc(v.first)};;;`, `FN:${cardEsc(`${v.first} ${v.last}`.trim() || v.org || phone(v.tel) || v.email)}`];
      if (v.org) lines.push(`ORG:${cardEsc(v.org)}`);
      if (v.title) lines.push(`TITLE:${cardEsc(v.title)}`);
      if (phone(v.tel)) lines.push(`TEL;TYPE=CELL:${phone(v.tel)}`);
      if (v.email.trim()) lines.push(`EMAIL:${v.email.trim()}`);
      if (v.site.trim()) lines.push(`URL:${link(v.site.trim())}`);
      if (v.address) lines.push(`ADR:;;${cardEsc(v.address)};;;;`);
      return [...lines, "END:VCARD"].join("\r\n");
    }
  }
};

export const emptyValues = (type) => Object.fromEntries(QR_TYPES[type].fields.map((f) => [f.id, f.kind === "check" ? false : f.kind === "select" ? f.options[0][0] : ""]));

export const QR_LEVELS = { L: "L — 7 %", M: "M — 15 %", Q: "Q — 25 %", H: "H — 30 %" };
export const DEFAULT_LOOK = { fg: "#111111", bg: "#ffffff", level: "M", size: 1024, margin: 4, round: false };

// Налаштування з localStorage могли зіпсуватися або бути зі старої версії.
export function cleanLook(raw) {
  const look = { ...DEFAULT_LOOK, ...raw };
  const number = (value, min, max, fallback) => (Number.isFinite(Number(value)) && value !== "" && value !== null ? Math.min(max, Math.max(min, Math.round(Number(value)))) : fallback);
  return {
    fg: /^#[\da-f]{6}$/i.test(look.fg) ? look.fg : DEFAULT_LOOK.fg,
    bg: /^#[\da-f]{6}$/i.test(look.bg) ? look.bg : DEFAULT_LOOK.bg,
    level: QR_LEVELS[look.level] ? look.level : DEFAULT_LOOK.level,
    size: number(look.size, 128, 4096, DEFAULT_LOOK.size),
    margin: number(look.margin, 0, 10, DEFAULT_LOOK.margin),
    round: Boolean(look.round)
  };
}

const utf8 = (text) => Array.from(new TextEncoder().encode(text));
export const byteLength = (text) => new TextEncoder().encode(text).length;

// Матриця коду: { count, version, dark(рядок, стовпець) }. Якщо даних забагато — виняток.
export async function makeQr(text, level = "M") {
  const { default: qrcode } = await import("qrcode-generator");
  qrcode.stringToBytes = utf8; // інакше кирилиця псується
  const qr = qrcode(0, level);
  qr.addData(text, "Byte");
  qr.make();
  const count = qr.getModuleCount();
  return { count, version: (count - 17) / 4, dark: (r, c) => qr.isDark(r, c) };
}

// Центри малих квадратів вирівнювання (ISO/IEC 18004, додаток E).
export function alignCenters(count) {
  const version = (count - 17) / 4;
  if (version < 2) return [];
  const n = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => count - 7 - step * (n - 2 - i))];
}
// Службові квадрати (три в кутах і малі вирівнювання) завжди суцільні: із заокругленими
// телефони не знаходять код.
function solidModules(count) {
  const centers = alignCenters(count);
  const near = (v) => centers.some((a) => Math.abs(v - a) <= 2);
  return (r, c) => (r < 7 && (c < 7 || c >= count - 7)) || (r >= count - 7 && c < 7) || (near(r) && near(c));
}
function eachDark(qr, look, square, dot) {
  const solid = look.round ? solidModules(qr.count) : () => true;
  for (let r = 0; r < qr.count; r += 1) {
    for (let c = 0; c < qr.count; c += 1) {
      if (qr.dark(r, c)) (solid(r, c) ? square : dot)(c + look.margin, r + look.margin);
    }
  }
}

export function toSvg(qr, look) {
  const side = qr.count + look.margin * 2;
  let squares = "";
  let dots = "";
  eachDark(qr, look, (x, y) => { squares += `M${x} ${y}h1v1h-1z`; }, (x, y) => { dots += `M${x} ${y + 0.5}a.5 .5 0 1 1 1 0a.5 .5 0 1 1-1 0z`; });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${look.size}" height="${look.size}" viewBox="0 0 ${side} ${side}"><rect width="${side}" height="${side}" fill="${look.bg}"/><path fill="${look.fg}" shape-rendering="crispEdges" d="${squares}"/>${dots ? `<path fill="${look.fg}" d="${dots}"/>` : ""}</svg>`;
}

// Модуль — ціле число пікселів, інакше краї розмиваються; залишок розподіляємо по полях.
// Менше 4 пікселів на модуль сканери не читають, тож щільний код може вийти більшим за look.size.
export function toPng(qr, look) {
  const side = qr.count + look.margin * 2;
  const px = Math.max(look.size, side * 4);
  const cell = Math.floor(px / side);
  const offset = Math.floor((px - cell * side) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = look.fg;
  eachDark(
    qr, look,
    (x, y) => ctx.fillRect(offset + x * cell, offset + y * cell, cell, cell),
    (x, y) => {
      ctx.beginPath();
      ctx.arc(offset + (x + 0.5) * cell, offset + (y + 0.5) * cell, cell / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  );
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Не вдалося створити PNG"))), "image/png"));
}

const luminance = (hex) => [1, 3, 5]
  .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);

// Попередження про кольори, з якими сканери часто не справляються.
export function colorWarning({ fg, bg }) {
  const a = luminance(fg);
  const b = luminance(bg);
  if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < 3) return "Низький контраст: телефони можуть не прочитати код.";
  if (a > b) return "Світлий код на темному тлі читають не всі телефони. Надійніше — темний на світлому.";
  return "";
}
