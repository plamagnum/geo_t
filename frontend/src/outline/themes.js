// Тематичні палітри контурних карт: природні зони, опади; для карти України — висоти, тектоніка, господарство.
import { zonesFor, hasZones, zoneTasks, ZONES_SOURCE } from "./zones.js";
import { PRECIP_CLASSES, precipTasks, PRECIP_SOURCE } from "./precip.js";
import { RELIEF_CLASSES, TECTONICS, ECONOMY_CLASSES, isUkraine, reliefTasks, tectonicsTasks, economyTasks, UKRAINE_SOURCE } from "./ukraine.js";

export const PALETTES = {
  zones: { title: "Природні зони", short: "Зони", items: zonesFor, available: hasZones, tasks: zoneTasks, source: ZONES_SOURCE },
  precip: { title: "Річна кількість опадів", short: "Опади", items: () => PRECIP_CLASSES, available: () => true, tasks: precipTasks, source: PRECIP_SOURCE },
  relief: { title: "Рельєф: висотні ступені", short: "Висоти", items: () => RELIEF_CLASSES, available: isUkraine, tasks: reliefTasks, source: UKRAINE_SOURCE.relief },
  tectonics: { title: "Тектонічні структури", short: "Тектоніка", items: () => TECTONICS, available: isUkraine, tasks: tectonicsTasks, source: UKRAINE_SOURCE.tectonics },
  economy: { title: "Господарство", short: "Господарство", items: () => ECONOMY_CLASSES, available: isUkraine, tasks: economyTasks, source: "" }
};
export const PALETTE_OPTIONS = [["default", "Звичайні кольори"], ...Object.entries(PALETTES).map(([key, p]) => [key, p.title])];
export const paletteFor = (palette, mapKey) => (PALETTES[palette]?.available(mapKey) ? PALETTES[palette] : null);
export const paletteItems = (palette, mapKey) => paletteFor(palette, mapKey)?.items(mapKey) || [];
export const paletteAvailable = (palette, mapKey) => palette === "default" || Boolean(paletteFor(palette, mapKey));
