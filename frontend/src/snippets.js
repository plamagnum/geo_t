// «Код для уроку»: мови файлів, нові рядки між кроками, попередній перегляд сторінки, завантаження.

export const LANGS = {
  html: { title: "HTML", ext: ["html", "htm"] },
  css: { title: "CSS", ext: ["css"] },
  javascript: { title: "JavaScript", ext: ["js", "mjs"] },
  python: { title: "Python", ext: ["py"] },
  text: { title: "Текст", ext: ["txt", "md", "json", "csv"] }
};

export function langOf(name) {
  const ext = String(name || "").toLowerCase().split(".").pop();
  return Object.keys(LANGS).find((k) => LANGS[k].ext.includes(ext)) || "text";
}

export const DEFAULT_NAMES = { html: "index.html", css: "style.css", javascript: "script.js", python: "main.py", text: "notes.txt" };

// Номери рядків (з 1), яких немає в попередній версії файлу (найдовша спільна підпослідовність рядків).
const MAX_DIFF = 2500;
export function addedLines(before, after) {
  const a = String(before ?? "").split("\n");
  const b = String(after ?? "").split("\n");
  if (before === after) return [];
  // Спільний початок і кінець — швидко відкидаємо.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  const n = endA - start;
  const m = endB - start;
  const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i + 1);
  if (!m) return [];
  if (!n || n * m > MAX_DIFF * MAX_DIFF) return range(start, endB);
  const trim = (s) => s.trim();
  const A = a.slice(start, endA).map(trim);
  const B = b.slice(start, endB).map(trim);
  const w = m + 1;
  const dp = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const added = [];
  let i = 0;
  let j = 0;
  while (j < m) {
    if (i < n && A[i] === B[j]) { i += 1; j += 1; } else if (i < n && dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i += 1;
    else { if (B[j]) added.push(start + j + 1); j += 1; }
  }
  return added;
}

// Сторінка для попереднього перегляду: CSS і JS-файли кроку вбудовуються замість <link href> і <script src>.
const CONSOLE = `<script>(()=>{const send=(level,args)=>{try{parent.postMessage({snippetConsole:true,level,text:args.map(a=>{if(typeof a==="string")return a;try{return JSON.stringify(a)}catch{return String(a)}}).join(" ")},"*")}catch{}};
for(const level of ["log","info","warn","error"]){const orig=console[level];console[level]=(...args)=>{send(level,args);orig.apply(console,args)}}
addEventListener("error",e=>send("error",[e.message+(e.lineno?" (рядок "+e.lineno+")":"")]));
addEventListener("unhandledrejection",e=>send("error",[String(e.reason)]));})();<\/script>`;

const escapeEnd = (text, tag) => String(text).replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);
const attrRe = (name) => new RegExp(`${name}\\s*=\\s*["']?\\.?\\/?([^"'\\s>]+)["']?`, "i");

export function buildPreview(files) {
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]));
  const htmlFile = byName.get("index.html") || files.find((f) => f.lang === "html");
  const css = files.filter((f) => f.lang === "css");
  const js = files.filter((f) => f.lang === "javascript");
  const used = new Set();
  let page;
  if (htmlFile) {
    page = htmlFile.content
      .replace(/<link\b[^>]*>/gi, (tag) => {
        const href = tag.match(attrRe("href"))?.[1]?.toLowerCase();
        const file = href && byName.get(href);
        if (!file || file.lang !== "css") return tag;
        used.add(file);
        return `<style>${escapeEnd(file.content, "style")}</style>`;
      })
      .replace(/<script\b([^>]*)>\s*<\/script>/gi, (tag, attrs) => {
        const src = attrs.match(attrRe("src"))?.[1]?.toLowerCase();
        const file = src && byName.get(src);
        if (!file || file.lang !== "javascript") return tag;
        used.add(file);
        const module = /type\s*=\s*["']?module/i.test(attrs) ? ' type="module"' : "";
        return `<script${module}>${escapeEnd(file.content, "script")}<\/script>`;
      });
  } else {
    // Без HTML — порожня сторінка зі стилями й скриптами кроку.
    page = `<!DOCTYPE html><html><head><meta charset="utf-8">${css.map((f) => `<style>${escapeEnd(f.content, "style")}</style>`).join("")}</head><body>${js.map((f) => `<script>${escapeEnd(f.content, "script")}<\/script>`).join("")}</body></html>`;
    css.forEach((f) => used.add(f));
    js.forEach((f) => used.add(f));
  }
  // Консоль браузера — у панель під переглядом; вставляємо якомога раніше.
  const head = page.match(/<head[^>]*>/i);
  if (head) page = page.replace(head[0], `${head[0]}<meta charset="utf-8">${CONSOLE}`);
  else page = `<meta charset="utf-8">${CONSOLE}${page}`;
  return page;
}

export const canPreview = (files) => files.some((f) => ["html", "css", "javascript"].includes(f.lang));

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadFile(file) {
  downloadBlob(new Blob([file.content], { type: "text/plain;charset=utf-8" }), file.name);
}

const safeName = (s) => String(s || "code").replace(/[^\w.-]+/g, "_").slice(0, 60) || "code";

export async function downloadZip(files, title) {
  const { zipSync, strToU8 } = await import("fflate");
  const data = zipSync(Object.fromEntries(files.map((f) => [f.name, strToU8(f.content)])), { level: 6 });
  downloadBlob(new Blob([data], { type: "application/zip" }), `${safeName(title)}.zip`);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export const snippetUrl = (code) => `${location.origin}/c/${code}`;

export async function qrSvg(text) {
  const { default: qrcode } = await import("qrcode-generator");
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}
