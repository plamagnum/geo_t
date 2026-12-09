// Завантажує готові веб-збірки Scratch 3 (scratch-vm, scratch-render, scratch-storage, scratch-audio)
// у public/scratch/lib/ — для вбудованого програвача проєктів (public/scratch/player.html).
// Версії зафіксовано на останніх випусках під ліцензією BSD-3-Clause (новіші — AGPL-3.0).
// Пакети не встановлюються в node_modules: їхні залежності величезні, а потрібні лише готові файли.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "public", "scratch", "lib");
const PACKAGES = [
  { name: "scratch-vm", version: "4.8.115", files: { "dist/web/scratch-vm.js": "scratch-vm.js", "dist/web/extension-worker.js": "extension-worker.js" } },
  { name: "scratch-render", version: "1.2.126", files: { "dist/web/scratch-render.min.js": "scratch-render.js" } },
  { name: "scratch-storage", version: "2.3.284", files: { "dist/web/scratch-storage.min.js": "scratch-storage.js", "dist/web/f6240eab828e6d415177.worker.js": "f6240eab828e6d415177.worker.js" } },
  { name: "scratch-audio", version: "1.0.332", files: { "dist.js": "scratch-audio.js" } }
];
const stamp = PACKAGES.map((p) => `${p.name}@${p.version}`).join("\n");
const stampFile = join(dest, "VERSIONS.txt");

if (existsSync(stampFile) && readFileSync(stampFile, "utf8").trim() === stamp) process.exit(0);

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "scratch-"));
try {
  for (const p of PACKAGES) {
    const tgz = execFileSync("npm", ["pack", `${p.name}@${p.version}`, "--silent", "--pack-destination", tmp], { encoding: "utf8" }).trim().split("\n").at(-1);
    const out = join(tmp, p.name);
    mkdirSync(out);
    execFileSync("tar", ["-xzf", join(tmp, tgz), "-C", out]);
    for (const [from, to] of Object.entries(p.files)) copyFileSync(join(out, "package", from), join(dest, to));
    copyFileSync(join(out, "package", "LICENSE"), join(dest, `LICENSE-${p.name}.txt`));
  }
  writeFileSync(stampFile, `${stamp}\n`);
  console.log(`Scratch → public/scratch/lib/ (${PACKAGES.map((p) => `${p.name}@${p.version}`).join(", ")})`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
