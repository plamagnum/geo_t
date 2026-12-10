// Генерує frontend/public/zones-data.json — орієнтовні межі природних зон для контурних карт.
// Джерело: RESOLVE Ecoregions 2017 (Dinerstein et al., 2017), ліцензія CC BY 4.0,
// https://ecoregions.appspot.com/ (архів Ecoregions2017.zip).
// Використання: node tools/build-zones.mjs <шлях до Ecoregions2017.shp>
// Потрібен mapshaper (npm i -g mapshaper або npx mapshaper).
//
// Біоми RESOLVE зведено до шкільних природних зон, тож межі наближені:
// зони показано так, як їх подають в атласах, а не з точністю наукової карти.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const source = process.argv[2];
if (!source) {
  console.error("Вкажіть шлях до Ecoregions2017.shp.");
  process.exit(1);
}

// Класифікація екорегіону: номер біому RESOLVE + широта центру + назва.
const classify = `
var lat = this.centroidY, a = Math.abs(lat), b = BIOME_NUM, n = ECO_NAME || '';
zone = REALM == 'Antarctica' || n == 'Rock and Ice' || /High Arctic|Arctic desert/.test(n) ? 'ice'
  : b == 1 || b == 14 ? (a >= 20 ? 'monsoon' : 'equatorial')
  : b == 2 || b == 3 ? 'monsoon'
  : b == 4 ? 'mixed'
  : b == 5 || b == 6 ? 'taiga'
  : b == 7 ? 'savanna'
  : b == 8 ? (/Patagonian steppe/.test(n) ? 'desertTemperate' : 'steppe')
  : b == 9 ? (a < 25 ? 'savanna' : 'steppe')
  : b == 10 ? 'mountain'
  : b == 11 ? 'tundra'
  : b == 12 ? 'mediterranean'
  : b == 13 ? (a < 34 ? 'desertTropical' : 'desertTemperate')
  : 'ice';
`.replace(/\n/g, " ");

const work = mkdtempSync(join(tmpdir(), "zones-"));
const out = join(work, "zones.json");
try {
  execFileSync("npx", ["--yes", "mapshaper", source,
    "-simplify", "0.6%", "weighted", "keep-shapes",
    "-each", classify,
    "-dissolve2", "zone",
    "-filter-slivers", "min-area=600km2",
    "-o", "format=geojson", "precision=0.01", out], { stdio: "inherit" });
  var features = JSON.parse(readFileSync(out, "utf8")).features;
} finally {
  rmSync(work, { recursive: true, force: true });
}

const Q = 100; // точність 0,01°
const encode = (points) => {
  let px = 0;
  let py = 0;
  const parts = [];
  for (const [x, y] of points) {
    const qx = Math.round(x * Q);
    const qy = Math.round(y * Q);
    if (parts.length && qx === px && qy === py) continue;
    parts.push(qx - px, qy - py);
    px = qx;
    py = qy;
  }
  return parts.join(",");
};
const rings = (g) => (g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : []);

const zones = {};
let count = 0;
features.filter((f) => f.geometry).forEach((f) => {
  const list = rings(f.geometry).filter((ring) => ring.length > 3).map((ring) => {
    count += ring.length;
    return encode(ring);
  });
  zones[f.properties.zone] = [zones[f.properties.zone], ...list].filter(Boolean).join(";");
});

const body = JSON.stringify({
  scale: Q,
  source: "RESOLVE Ecoregions 2017, CC BY 4.0",
  zones
});
writeFileSync(new URL("../frontend/public/zones-data.json", import.meta.url), body);
console.log({ zones: Object.keys(zones), points: count, bytes: body.length });
