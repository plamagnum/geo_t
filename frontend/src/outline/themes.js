// Тематичні палітри контурних карт: природні зони, опади.
import { zonesFor, hasZones, zoneTasks, ZONES_SOURCE } from "./zones.js";
import { PRECIP_CLASSES, precipTasks, PRECIP_SOURCE } from "./precip.js";

export const PALETTES = {
  zones: { title: "Природні зони", short: "Зони", items: zonesFor, available: hasZones, tasks: zoneTasks, source: ZONES_SOURCE },
  precip: { title: "Річна кількість опадів", short: "Опади", items: () => PRECIP_CLASSES, available: () => true, tasks: precipTasks, source: PRECIP_SOURCE }
};
export const PALETTE_OPTIONS = [["default", "Звичайні кольори"], ...Object.entries(PALETTES).map(([key, p]) => [key, p.title])];
export const paletteFor = (palette, mapKey) => (PALETTES[palette]?.available(mapKey) ? PALETTES[palette] : null);
export const paletteItems = (palette, mapKey) => paletteFor(palette, mapKey)?.items(mapKey) || [];
export const paletteAvailable = (palette, mapKey) => palette === "default" || Boolean(paletteFor(palette, mapKey));
