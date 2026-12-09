// Scratch: перелік вимог (з сервера, один раз) і допоміжні функції.
import { ref } from "vue";
import { api } from "./api.js";

export const requirementCatalog = ref([]);
let loading = null;
export function loadRequirementCatalog() {
  if (!loading) loading = api.get("/api/admin/scratch/requirements").then((d) => { requirementCatalog.value = d.requirements; }).catch((e) => { loading = null; throw e; });
  return loading;
}
export const catalogEntry = (key) => requirementCatalog.value.find((r) => r.key === key);

// Типові набори вимог — додаються одним клацанням.
export const REQUIREMENT_PRESETS = [
  { title: "Анімація", items: [{ check: "greenflag" }, { check: "loop" }, { check: "animation" }] },
  { title: "Гра з керуванням", items: [{ check: "keys" }, { check: "condition" }, { check: "touching" }, { check: "variable" }, { check: "sprites", min: 2 }] },
  { title: "Діалог", items: [{ check: "ask" }, { check: "say" }, { check: "condition" }] },
  { title: "Малювання", items: [{ check: "pen" }, { check: "repeat" }] }
];

export const playerUrl = (file) => `/scratch/player.html?project=${encodeURIComponent(file)}`;
