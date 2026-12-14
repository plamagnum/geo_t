// Короткий опис браузера з рядка user-agent: «Chrome 131 · Android (телефон)».
// Без зовнішніх бібліотек: цього досить, щоб відрізнити пристрої учня.
const BROWSERS = [
  [/EdgA?\/([\d]+)/, "Edge"],
  [/OPR\/([\d]+)/, "Opera"],
  [/YaBrowser\/([\d]+)/, "Яндекс"],
  [/SamsungBrowser\/([\d]+)/, "Samsung Internet"],
  [/Firefox\/([\d]+)/, "Firefox"],
  [/FxiOS\/([\d]+)/, "Firefox"],
  [/CriOS\/([\d]+)/, "Chrome"],
  [/Chrome\/([\d]+)/, "Chrome"],
  [/Version\/([\d]+)[\d.]* .*Safari\//, "Safari"]
];

export function uaInfo(ua = "") {
  const s = String(ua || "");
  if (!s) return { label: "невідомо", browser: "", os: "", device: "unknown" };
  let browser = "";
  for (const [re, name] of BROWSERS) {
    const m = s.match(re);
    if (m) { browser = `${name} ${m[1]}`; break; }
  }
  if (!browser && /node|curl|python|bot|spider|crawl/i.test(s)) browser = s.split(/[\s/]/)[0];
  let os = "";
  if (/Windows NT 10/.test(s)) os = "Windows 10/11";
  else if (/Windows NT/.test(s)) os = "Windows";
  else if (/Android ([\d.]+)/.test(s)) os = `Android ${s.match(/Android ([\d]+)/)[1]}`;
  else if (/iPhone|iPad|iPod/.test(s)) os = `iOS ${(s.match(/OS (\d+)_/) || [])[1] || ""}`.trim();
  else if (/CrOS/.test(s)) os = "ChromeOS";
  else if (/Mac OS X/.test(s)) os = "macOS";
  else if (/Linux/.test(s)) os = "Linux";
  const device = /iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s)) ? "tablet" : /Mobi|iPhone|Android/.test(s) ? "mobile" : "desktop";
  const kind = { tablet: "планшет", mobile: "телефон", desktop: "комп'ютер" }[device];
  return { browser, os, device, label: `${browser || "браузер"}${os ? ` · ${os}` : ""} (${kind})` };
}

export const deviceIcon = (ua) => ({ mobile: "📱", tablet: "📱", desktop: "💻" })[uaInfo(ua).device] || "❔";
