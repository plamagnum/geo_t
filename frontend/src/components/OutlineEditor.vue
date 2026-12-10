<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch, nextTick } from "vue";
import Icon from "./Icon.vue";
import { OutlineEditor, loadGeoData, renderMapImage, stampIconUrl } from "../outline/editor.js";
import { STAMPS, COLORS, SIZES } from "../outline/stamps.js";
import { MAPS } from "../outline/maps.js";
import { zonesFor, hasZones, loadZonesData, ZONES_SOURCE } from "../outline/zones.js";
import { PRECIP_CLASSES, PRECIP_SOURCE, BELT_LEGEND, loadPrecipData } from "../outline/precip.js";
import { paletteFor } from "../outline/themes.js";
import { RELIEF_CLASSES, TECTONICS, UKRAINE_SOURCE, isUkraine, loadUkraineData } from "../outline/ukraine.js";

const props = defineProps({
  mapKey: { type: String, required: true },
  objects: { type: Array, default: () => [] },
  readOnly: { type: Boolean, default: false },
  // Чи можна вмикати шар «відповіді» (підписи об'єктів) — для тренування й перевірки вчителем.
  allowAnswers: { type: Boolean, default: false },
  // «zones» / «precip» — до кольорів області додається рядок природних зон або класів опадів; під картою — легенда.
  palette: { type: String, default: "default" },
  // Чи можна вмикати еталонні шари: природні зони, опади, ізогієти, пояси тиску (перевірка, тренування, розбір).
  allowReference: { type: Boolean, default: false },
  exportName: { type: String, default: "" }
});
const emit = defineEmits(["change"]);

const card = ref(null);
const stage = ref(null);
const canvas = ref(null);
const textInput = ref(null);
const error = ref("");
const loading = ref(true);
const fullscreen = ref(false);
const ui = reactive({ tool: props.readOnly ? "pan" : "pen", color: COLORS[0][0], zone: null, size: 4, stamp: "city", canUndo: false, canRedo: false, count: 0 });
// Розмір написів на карті: запам'ятовується на пристрої; на вузьких екранах за замовчуванням дрібніший.
const TEXT_SIZES = [[1.25, "великі"], [1, "звичайні"], [0.8, "дрібні"], [0.65, "дуже дрібні"]];
const savedText = Number(localStorage.getItem("kontur:text"));
const initialText = TEXT_SIZES.some(([v]) => v === savedText) ? savedText : (window.innerWidth < 640 ? 0.8 : 1);
const layers = reactive({ text: initialText, grid: true, water: true, borders: true, oblasts: true, answers: false, zones: false, precip: false, isohyets: false, belts: false, relief: false, tectonics: false, minerals: false, economy: false });
const ukraineMap = computed(() => isUkraine(props.mapKey));
const ukraineRef = computed(() => props.allowReference && ukraineMap.value);
const theme = computed(() => paletteFor(props.palette, props.mapKey));
const themeItems = computed(() => theme.value?.items(props.mapKey) || []);
const zonesToggle = computed(() => props.allowReference && hasZones(props.mapKey));
// Легенди під картою: палітра роботи й увімкнені еталонні шари.
const legends = computed(() => {
  const list = [];
  if (theme.value) list.push({ key: props.palette, title: theme.value.title, items: themeItems.value });
  if (layers.zones && zonesToggle.value && props.palette !== "zones") list.push({ key: "zones", title: "Природні зони", items: zonesFor(props.mapKey) });
  if ((layers.precip || layers.isohyets) && props.allowReference && props.palette !== "precip") list.push({ key: "precip", title: "Річна кількість опадів", items: PRECIP_CLASSES });
  if (layers.belts && props.allowReference) list.push({ key: "belts", title: "Пояси тиску й вітри", items: BELT_LEGEND });
  if (layers.relief && ukraineRef.value && props.palette !== "relief") list.push({ key: "relief", title: "Висотні ступені", items: RELIEF_CLASSES });
  if (layers.tectonics && ukraineRef.value && props.palette !== "tectonics") list.push({ key: "tectonics", title: "Тектонічні структури", items: TECTONICS });
  return list;
});
const notes = computed(() => [
  layers.zones && zonesToggle.value ? ZONES_SOURCE : "",
  (layers.precip || layers.isohyets) && props.allowReference ? PRECIP_SOURCE : "",
  (layers.relief && ukraineRef.value) || props.palette === "relief" ? UKRAINE_SOURCE.relief : "",
  (layers.tectonics && ukraineRef.value) || props.palette === "tectonics" ? UKRAINE_SOURCE.tectonics : "",
  layers.oblasts && ukraineMap.value ? UKRAINE_SOURCE.oblasts : ""
].filter((n, i, all) => n && all.indexOf(n) === i));
let zonesData = null;
let precipData = null;
let ukraineData = null;
const text = reactive({ open: false, value: "", left: 0, top: 0, commit: null });
let editor = null;
let data = null;

const TOOLS = [
  ["pan", "Рука — переміщення карти"], ["pen", "Олівець"], ["spray", "Балончик — м’які розмиті мазки"], ["brush", "Пензлик — мазки з текстурою щетини"], ["line", "Лінія"], ["arrow", "Стрілка"],
  ["area", "Область"], ["stamp", "Умовний знак"], ["text", "Підпис"], ["eraser", "Гумка"]
];
const HINTS = {
  pan: "Перетягуй карту. Масштаб — кнопками +/−, коліщатком миші або двома пальцями.",
  pen: "Малюй вільну лінію: річки, кордони, маршрути.",
  line: "Проведи пряму лінію: екватор, меридіан, маршрут.",
  arrow: "Стрілка: течії, вітри, переміщення. Теплі течії — червоні, холодні — сині.",
  spray: "Малюй м’якими розмитими мазками, як балончиком: зручно зафарбовувати зони, опади, теплі й холодні області. Ширину мазка змінюй товщиною лінії.",
  brush: "Пензлик залишає мазки з текстурою щетини, як гуаш чи акварель на папері. Ширину мазка змінюй товщиною лінії.",
  area: "Обведи область — її буде зафарбовано напівпрозорим кольором. Для природних зон обери колір зони в рядку «Зони».",
  stamp: "Обери знак і торкнися карти, щоб поставити його.",
  text: "Торкнися карти й введи підпис.",
  eraser: "Проведи по об’єкту, щоб стерти його."
};
// Знаки господарства — лише на карті України.
const stampKeys = computed(() => Object.keys(STAMPS).filter((key) => STAMPS[key].group !== "economy" || ukraineMap.value));
const stampIcons = computed(() => stampKeys.value.map((key, i, keys) => ({
  key,
  name: STAMPS[key].name,
  url: loading.value ? "" : stampIconUrl(key, ui.color),
  newGroup: i > 0 && STAMPS[key].group !== STAMPS[keys[i - 1]].group
})));

function onChange(state) {
  ui.canUndo = state.canUndo;
  ui.canRedo = state.canRedo;
  ui.count = state.count;
  if (state.changed) emit("change", editor.getObjects());
}

function onTextRequest(pos, commit) {
  text.open = true;
  text.value = "";
  text.left = Math.min(Math.max(4, pos.x - 110), Math.max(4, pos.w - 228));
  text.top = Math.min(Math.max(4, pos.y - 22), Math.max(4, pos.h - 50));
  text.commit = commit;
  nextTick(() => textInput.value?.focus({ preventScroll: true }));
}
function submitText() {
  const value = text.value.trim();
  if (value && text.commit) text.commit(value);
  text.open = false;
}

onMounted(async () => {
  try {
    data = await loadGeoData();
    editor = new OutlineEditor(canvas.value, stage.value, {
      data,
      mapKey: props.mapKey,
      objects: props.objects,
      readOnly: props.readOnly,
      onChange,
      onTextRequest,
      fullscreen: () => fullscreen.value
    });
    editor.setLayers(layers);
    editor.setAnswerSet(props.palette === "precip" ? "precip" : "map");
    editor.setTool(ui.tool);
    loading.value = false;
    if (ukraineMap.value) ensureUkraine();
    ui.stamp = "city";
  } catch (e) {
    error.value = e.message;
  }
});
onBeforeUnmount(() => {
  editor?.destroy();
  document.body.classList.remove("no-scroll");
  document.removeEventListener("keydown", onKey);
});

watch(() => props.mapKey, (key) => editor?.setMap(key, props.objects));
watch(() => props.readOnly, (value) => {
  editor?.setReadOnly(value);
  ui.tool = value ? "pan" : "pen";
  editor?.setTool(ui.tool);
});
watch(layers, () => editor?.setLayers(layers));
watch(() => layers.text, (v) => localStorage.setItem("kontur:text", String(v)));
watch(() => layers.zones, async (on) => {
  if (!on || zonesData) return;
  try {
    zonesData = await loadZonesData();
    editor?.setZonesData(zonesData);
  } catch (e) {
    error.value = e.message;
    layers.zones = false;
  }
});
watch(() => layers.precip || layers.isohyets, async (on) => {
  if (!on || precipData) return;
  try {
    precipData = await loadPrecipData();
    editor?.setPrecipData(precipData);
  } catch (e) {
    error.value = e.message;
    layers.precip = layers.isohyets = false;
  }
});
// Шари карти України (області, висоти, тектоніка, знаки) — один файл, вантажиться за потреби.
async function ensureUkraine() {
  if (ukraineData || !ukraineMap.value) return;
  try {
    ukraineData = await loadUkraineData();
    editor?.setUkraineData(ukraineData);
  } catch (e) {
    error.value = e.message;
  }
}
watch(() => props.mapKey, () => ensureUkraine());
watch(() => props.palette, (palette) => editor?.setAnswerSet(palette === "precip" ? "precip" : "map"));

function pickColor(value) {
  ui.color = value;
  ui.zone = null;
}
function pickZone(zone) {
  ui.color = zone.color;
  ui.zone = zone.key;
  if (ui.tool !== "spray" && ui.tool !== "brush") setTool("area");
}

const setTool = (tool) => {
  ui.tool = tool;
  editor?.setTool(tool);
};
watch(() => ui.color, (v) => { if (editor) editor.color = v; });
watch(() => ui.zone, (v) => { if (editor) editor.zone = v; });
watch(() => ui.size, (v) => { if (editor) editor.size = v; });
watch(() => ui.stamp, (v) => { if (editor) editor.stamp = v; });

function clearAll() {
  if (ui.count && window.confirm("Стерти всі позначки на цій карті?")) editor.clear();
}

function toggleFullscreen() {
  fullscreen.value = !fullscreen.value;
  document.body.classList.toggle("no-scroll", fullscreen.value);
  nextTick(() => {
    editor.css.w = 0;
    editor.resize();
  });
}

function onKey(event) {
  if (!editor) return;
  if (event.key === "Escape" && fullscreen.value) toggleFullscreen();
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && document.activeElement !== textInput.value && !props.readOnly) {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    event.preventDefault();
    if (event.shiftKey) editor.redo();
    else editor.undo();
  }
}
document.addEventListener("keydown", onKey);

function imageCanvas({ header = "", footer = "", width = 2000, answers = false } = {}) {
  const legend = legends.value.flatMap((l) => l.items);
  const answerSet = props.palette === "precip" ? "precip" : "map";
  return renderMapImage(data, props.mapKey, editor.getObjects(), { header, footer, width, answers, answerSet, layers, zones: zonesData, precip: precipData, ukraine: ukraineData, legend, note: notes.value.join(" · ") });
}

function download() {
  const out = imageCanvas({ header: `Контурна карта: ${MAPS[props.mapKey]?.title || ""}`, footer: props.exportName, answers: layers.answers });
  out.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kontur-${props.mapKey}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, "image/png");
}

defineExpose({
  getObjects: () => editor?.getObjects() || [],
  setObjects: (objects) => editor?.setObjects(objects),
  imageDataUrl: (opts) => imageCanvas({ width: 1600, ...opts }).toDataURL("image/png")
});
</script>

<template>
  <div ref="card" class="outline-card" :class="{ 'is-fullscreen': fullscreen }">
    <div class="toolbar" role="toolbar" aria-label="Інструменти">
      <template v-if="!readOnly">
        <button v-for="[tool, title] in TOOLS" :key="tool" type="button" class="tool" :class="{ active: ui.tool === tool }" :title="title" :aria-label="title" :aria-pressed="ui.tool === tool" @click="setTool(tool)">
          <Icon :name="tool" :size="22" />
        </button>
        <span class="sep" />
        <button type="button" class="tool" title="Скасувати (Ctrl+Z)" aria-label="Скасувати" :disabled="!ui.canUndo" @click="editor.undo()"><Icon name="undo" :size="22" /></button>
        <button type="button" class="tool" title="Повторити (Ctrl+Shift+Z)" aria-label="Повторити" :disabled="!ui.canRedo" @click="editor.redo()"><Icon name="redo" :size="22" /></button>
        <button type="button" class="tool" title="Стерти все" aria-label="Стерти все" :disabled="!ui.count" @click="clearAll"><Icon name="trash" :size="22" /></button>
        <span class="sep" />
      </template>
      <button type="button" class="tool" title="Зберегти як PNG" aria-label="Зберегти як PNG" :disabled="loading" @click="download"><Icon name="download" :size="22" /></button>
      <button type="button" class="tool" :class="{ active: fullscreen }" :title="fullscreen ? 'Вийти з повноекранного режиму' : 'На весь екран'" :aria-pressed="fullscreen" @click="toggleFullscreen"><Icon name="fullscreen" :size="22" /></button>
      <slot name="toolbar" />
    </div>

    <template v-if="!readOnly">
      <div class="choices" aria-label="Колір">
        <button v-for="[value, label] in COLORS" :key="value" type="button" class="choice choice-color" :title="label" :aria-label="label" :aria-pressed="!ui.zone && ui.color === value" @click="pickColor(value)"><span :style="{ background: value }" /></button>
        <span class="sep" />
        <button v-for="[value, label] in SIZES" :key="value" type="button" class="choice choice-size" :title="label" :aria-label="label" :aria-pressed="ui.size === value" @click="ui.size = value"><span :style="{ width: `${value + 2}px`, height: `${value + 2}px` }" /></button>
      </div>
      <div v-if="theme" class="choices zone-choices" :aria-label="theme.title">
        <span class="small muted">{{ theme.short }}:</span>
        <button v-for="z in themeItems" :key="z.key" type="button" class="choice choice-zone" :title="z.name" :aria-label="z.name" :aria-pressed="ui.zone === z.key" @click="pickZone(z)"><span :style="{ background: z.color }" /></button>
        <span v-if="ui.zone" class="small zone-current">{{ themeItems.find((z) => z.key === ui.zone)?.name }}</span>
      </div>
      <div v-if="ui.tool === 'stamp'" class="choices" aria-label="Умовні знаки">
        <template v-for="s in stampIcons" :key="s.key">
          <span v-if="s.newGroup" class="sep" />
          <button type="button" class="choice choice-stamp" :title="s.name" :aria-label="s.name" :aria-pressed="ui.stamp === s.key" @click="ui.stamp = s.key"><img :src="s.url" alt=""></button>
        </template>
      </div>
    </template>

    <div ref="stage" class="outline-stage">
      <canvas ref="canvas" />
      <div v-if="loading && !error" class="empty">Завантаження карти…</div>
      <div v-if="error" class="alert alert-error">{{ error }}</div>
      <form v-if="text.open" class="text-entry" :style="{ left: `${text.left}px`, top: `${text.top}px` }" @submit.prevent="submitText">
        <input ref="textInput" v-model="text.value" type="text" maxlength="80" placeholder="Підпис…" aria-label="Текст підпису" @keydown.esc="text.open = false">
        <button class="btn btn-primary btn-sm btn-icon" type="submit" aria-label="Додати"><Icon name="check" /></button>
      </form>
      <div class="zoom-box">
        <button type="button" class="tool" aria-label="Збільшити" @click="editor?.zoom('in')"><Icon name="plus" /></button>
        <button type="button" class="tool" aria-label="Зменшити" @click="editor?.zoom('out')"><Icon name="minus" /></button>
        <button type="button" class="tool" aria-label="Показати всю карту" @click="editor?.zoom('reset')"><Icon name="fit" /></button>
      </div>
    </div>

    <div class="row small" style="margin-top: 6px">
      <label class="check text-size" title="Розмір написів на карті (сітка, відповіді, назви). На зображення для здачі не впливає.">Написи:
        <select v-model.number="layers.text" aria-label="Розмір написів на карті"><option v-for="[v, name] in TEXT_SIZES" :key="v" :value="v">{{ name }}</option></select>
      </label>
      <label class="check"><input v-model="layers.grid" type="checkbox"> Градусна сітка</label>
      <label class="check"><input v-model="layers.water" type="checkbox"> Річки й озера</label>
      <label class="check"><input v-model="layers.borders" type="checkbox"> Кордони</label>
      <label v-if="ukraineMap" class="check"><input v-model="layers.oblasts" type="checkbox"> Області</label>
      <label v-if="allowAnswers" class="check"><input v-model="layers.answers" type="checkbox"> Показати відповіді</label>
      <label v-if="zonesToggle" class="check"><input v-model="layers.zones" type="checkbox"> Природні зони (еталон)</label>
      <template v-if="allowReference">
        <label class="check"><input v-model="layers.precip" type="checkbox"> Опади (еталон)</label>
        <label class="check"><input v-model="layers.isohyets" type="checkbox"> Ізогієти</label>
        <label class="check"><input v-model="layers.belts" type="checkbox"> Пояси тиску й вітри</label>
      </template>
      <template v-if="ukraineRef">
        <label class="check"><input v-model="layers.relief" type="checkbox"> Рельєф (висоти)</label>
        <label class="check"><input v-model="layers.tectonics" type="checkbox"> Тектонічні структури</label>
        <label class="check"><input v-model="layers.minerals" type="checkbox"> Корисні копалини</label>
        <label class="check"><input v-model="layers.economy" type="checkbox"> Господарство</label>
      </template>
    </div>
    <div v-for="l in legends" :key="l.key" class="zone-legend" :aria-label="`Легенда: ${l.title}`">
      <b class="zone-legend-title">{{ l.title }}:</b>
      <span v-for="z in l.items" :key="z.key" class="zone-legend-item"><i :class="{ arrow: z.line }" :style="{ background: z.line ? 'none' : z.color, color: z.color }" />{{ z.name }}</span>
    </div>
    <p v-for="n in notes" :key="n" class="muted small mb0">{{ n }}</p>
    <p v-if="!readOnly" class="hint-line">{{ HINTS[ui.tool] }}</p>
  </div>
</template>

<style scoped>
.text-size { gap: 6px; }
.text-size select { padding: 2px 6px; min-height: 0; width: auto; font-size: inherit; }
</style>
