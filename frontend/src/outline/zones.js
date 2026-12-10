// Природні зони: палітра для учнів, легенда й еталонний шар (орієнтовні межі за RESOLVE Ecoregions 2017).

// Порядок — від полюсів до екватора, як у легендах атласів.
export const ZONES = {
  ice: { name: "Арктичні й антарктичні пустелі", color: "#f3f7fb" },
  tundra: { name: "Тундра й лісотундра", color: "#b7a3d3" },
  taiga: { name: "Тайга (хвойні ліси)", color: "#2f7d6d" },
  mixed: { name: "Мішані й широколисті ліси", color: "#8cc665" },
  steppe: { name: "Лісостепи й степи", color: "#f1e17a" },
  desertTemperate: { name: "Напівпустелі й пустелі помірного поясу", color: "#d8c3a0" },
  mediterranean: { name: "Твердолисті вічнозелені ліси й чагарники", color: "#e38a7a" },
  desertTropical: { name: "Тропічні й субтропічні пустелі", color: "#f9c98a" },
  savanna: { name: "Савани й рідколісся", color: "#dda93a" },
  monsoon: { name: "Перемінно-вологі (мусонні) ліси", color: "#5cbf9f" },
  equatorial: { name: "Вологі екваторіальні ліси", color: "#1d6b33" },
  mountain: { name: "Області висотної поясності", color: "#a8917f" }
};

// Зони, які вивчають на кожній основі (порядок легенди).
const ALL = Object.keys(ZONES);
export const MAP_ZONES = {
  world: ALL,
  eurasia: ALL,
  europe: ["ice", "tundra", "taiga", "mixed", "steppe", "desertTemperate", "mediterranean", "mountain"],
  africa: ["mediterranean", "desertTropical", "savanna", "monsoon", "equatorial", "mountain"],
  northAmerica: ["ice", "tundra", "taiga", "mixed", "steppe", "desertTemperate", "mediterranean", "desertTropical", "savanna", "monsoon", "equatorial", "mountain"],
  southAmerica: ["mixed", "steppe", "desertTemperate", "mediterranean", "desertTropical", "savanna", "monsoon", "equatorial", "mountain"],
  australia: ["mixed", "steppe", "mediterranean", "desertTropical", "savanna", "monsoon", "equatorial", "mountain"],
  antarctica: ["ice"]
};

export const zonesFor = (mapKey) => (MAP_ZONES[mapKey] || []).map((key) => ({ key, ...ZONES[key] }));
export const hasZones = (mapKey) => Boolean(MAP_ZONES[mapKey]?.length);
export const ZONES_SOURCE = "Межі зон орієнтовні. Джерело: RESOLVE Ecoregions 2017 (Dinerstein et al.), CC BY 4.0";

let zonesPromise = null;
export function loadZonesData() {
  if (!zonesPromise) {
    zonesPromise = fetch("/zones-data.json").then((r) => {
      if (!r.ok) throw new Error("Не вдалося завантажити природні зони");
      return r.json();
    }).catch((error) => {
      zonesPromise = null;
      throw error;
    });
  }
  return zonesPromise;
}

// Типові завдання практичної роботи «Природні зони».
export const zoneTasks = (title) => [
  `Користуючись атласом, зафарбуй природні зони (${title}) кольорами з рядка «Зони» інструментом «Область».`,
  "Підпиши назви природних зон або постав їхні номери з легенди.",
  "Познач області висотної поясності.",
  "Підпиши 2–3 характерні рослини й тварини однієї із зон.",
  "Зроби висновок: як зміна природних зон пов’язана з кліматичними поясами?"
];
