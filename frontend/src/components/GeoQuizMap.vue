<script setup>
// Карта вікторини «Вгадай на карті» (з geo_q): готові SVG-шляхи з сервера в полотні 1000×680,
// масштаб колесом миші, кнопками й двома пальцями, перетягування.
import { ref, computed, watch, onBeforeUnmount } from "vue";
import Icon from "./Icon.vue";

const W = 1000;
const H = 680;
const MAX_ZOOM = 12;

const props = defineProps({
  map: { type: Object, required: true }, // { regions: [{ id, d, x, y }], background, mapStyle, geometryType }
  solved: { type: Array, default: () => [] },
  labels: { type: Object, default: () => ({}) },
  showLabels: { type: Boolean, default: true },
  wrongId: { type: String, default: "" },
  correctId: { type: String, default: "" },
  // Після гри: регіони з помилками й невідгадані.
  missed: { type: Array, default: null },
  disabled: { type: Boolean, default: false }
});
const emit = defineEmits(["select"]);

const svg = ref(null);
const zoom = ref(1);
const pan = ref({ x: 0, y: 0 });
watch(() => props.map, reset);

const solvedSet = computed(() => new Set(props.solved));
const missedSet = computed(() => new Set(props.missed || []));
const ended = computed(() => Array.isArray(props.missed));
const isLine = computed(() => props.map.geometryType === "line");
const fontSize = computed(() => Math.max(4, 11 / Math.sqrt(zoom.value)));
const labelled = computed(() => {
  if (!props.showLabels && !ended.value) return [];
  return props.map.regions.filter((r) => props.labels[r.id] && (ended.value || solvedSet.value.has(r.id)));
});

function stateOf(id) {
  if (props.wrongId === id) return "wrong";
  if (props.correctId === id) return "pulse";
  if (ended.value) {
    if (!solvedSet.value.has(id)) return "unsolved";
    return missedSet.value.has(id) ? "late" : "solved";
  }
  return solvedSet.value.has(id) ? "solved" : "default";
}

function clamp(x, y, z) {
  if (z <= 1) return { x: 0, y: 0 };
  const m = 120;
  return { x: Math.min(m, Math.max(W * (1 - z) - m, x)), y: Math.min(m, Math.max(H * (1 - z) - m, y)) };
}
function zoomAt(factor, fx, fy) {
  const old = zoom.value;
  const next = Math.min(MAX_ZOOM, Math.max(1, old * factor));
  if (next === old) return;
  if (next === 1) return reset();
  const k = next / old;
  zoom.value = next;
  pan.value = clamp(fx - (fx - pan.value.x) * k, fy - (fy - pan.value.y) * k, next);
}
function reset() {
  zoom.value = 1;
  pan.value = { x: 0, y: 0 };
}
const toView = (clientX, clientY) => {
  const r = svg.value.getBoundingClientRect();
  return [((clientX - r.left) / r.width) * W, ((clientY - r.top) / r.height) * H];
};
function onWheel(e) {
  const [x, y] = toView(e.clientX, e.clientY);
  zoomAt(e.deltaY < 0 ? 1.25 : 1 / 1.25, x, y);
}

// Перетягування й масштаб двома пальцями (Pointer Events).
const pointers = new Map();
let moved = 0;
let pinch = null;
function down(e) {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) moved = 0;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: zoom.value };
  }
}
function move(e) {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const rect = svg.value.getBoundingClientRect();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2 && pinch) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const [cx, cy] = toView((a.x + b.x) / 2, (a.y + b.y) / 2);
    zoomAt((pinch.zoom * dist / pinch.dist) / zoom.value, cx, cy);
    moved = 100;
    return;
  }
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  moved += Math.abs(dx) + Math.abs(dy);
  if (zoom.value > 1) pan.value = clamp(pan.value.x + (dx / rect.width) * W, pan.value.y + (dy / rect.height) * H, zoom.value);
}
function up(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
}
onBeforeUnmount(() => pointers.clear());

function pick(region) {
  if (moved > 8 || props.disabled) return;
  emit("select", region.id);
}
</script>

<template>
  <div class="gq-map" :class="[`gq-${map.mapStyle}`, { 'gq-ended': ended }]">
    <div class="gq-zoom">
      <button type="button" title="Наблизити" aria-label="Наблизити" @click="zoomAt(1.4, W / 2, H / 2)"><Icon name="plus" :size="16" /></button>
      <button type="button" title="Віддалити" aria-label="Віддалити" @click="zoomAt(1 / 1.4, W / 2, H / 2)"><Icon name="minus" :size="16" /></button>
      <button type="button" title="Уся карта" aria-label="Уся карта" @click="reset"><Icon name="fit" :size="16" /></button>
    </div>
    <svg ref="svg" :viewBox="`0 0 ${W} ${H}`" class="gq-svg" role="img" aria-label="Карта" @wheel.prevent="onWheel" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="up">
      <g :transform="`translate(${pan.x} ${pan.y}) scale(${zoom})`">
        <g v-if="map.background?.length" class="gq-bg"><path v-for="(d, i) in map.background" :key="i" :d="d" fill-rule="evenodd" /></g>
        <template v-if="isLine">
          <g v-for="r in map.regions" :key="r.id" class="gq-item" :class="`is-${stateOf(r.id)}`" @click="pick(r)">
            <path :d="r.d" class="gq-river" />
            <path :d="r.d" class="gq-river-hit" />
          </g>
        </template>
        <template v-else>
          <g v-for="r in map.regions" :key="r.id" class="gq-item" :class="`is-${stateOf(r.id)}`" @click="pick(r)">
            <path :d="r.d" fill-rule="evenodd" class="gq-region" />
            <path v-if="map.mapStyle === 'lakes'" :d="r.d" class="gq-lake-hit" />
          </g>
        </template>
        <text v-for="r in labelled" :key="`l-${r.id}`" :x="r.x" :y="r.y" class="gq-label" :style="{ fontSize: `${fontSize}px` }">{{ labels[r.id] }}</text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.gq-map { position: relative; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: #f6f8f7; touch-action: none; user-select: none; }
.gq-seas, .gq-rivers, .gq-lakes, .gq-mountains { background: #e8f2fa; }
.gq-zoom { position: absolute; top: 10px; right: 10px; z-index: 1; display: grid; gap: 4px; }
.gq-zoom button { display: grid; place-items: center; width: 36px; height: 36px; border: 1px solid var(--line); border-radius: 8px; background: #fff; cursor: pointer; }
.gq-svg { display: block; width: 100%; height: auto; cursor: grab; }
.gq-svg:active { cursor: grabbing; }
.gq-bg path { fill: #e3e8e5; stroke: #cdd5d0; stroke-width: .7; vector-effect: non-scaling-stroke; pointer-events: none; }
.gq-region { fill: #cfd8d3; stroke: #fff; stroke-width: 1.1; stroke-linejoin: round; vector-effect: non-scaling-stroke; transition: fill .1s; cursor: pointer; }
.gq-item:hover .gq-region { fill: #9cc8f0; }
.gq-mountains .gq-region { fill: rgba(170, 115, 60, .6); stroke: #7a4a1f; }
.gq-lakes .gq-region { fill: #43b3e8; stroke: #1b7fb5; }
.gq-seas .gq-region { fill: rgba(60, 170, 230, .3); stroke: #3aa6dd; }
.gq-mountains .gq-item:hover .gq-region, .gq-lakes .gq-item:hover .gq-region, .gq-seas .gq-item:hover .gq-region { fill: rgba(37, 99, 235, .55); stroke: #1d4ed8; }
.gq-lake-hit { fill: none; stroke: transparent; stroke-width: 10; vector-effect: non-scaling-stroke; cursor: pointer; }
.gq-river { fill: none; stroke: #1f8fd0; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; pointer-events: none; }
.gq-item:hover .gq-river { stroke: #1d4ed8; stroke-width: 4; }
.gq-river-hit { fill: none; stroke: transparent; stroke-width: 16; stroke-linecap: round; vector-effect: non-scaling-stroke; cursor: pointer; }
.is-solved .gq-region { fill: #3fae6a; stroke: #237a47; cursor: default; }
.is-solved .gq-river { stroke: #2a9a57; stroke-width: 3.4; }
.is-late .gq-region { fill: #f2b84b; stroke: #b07d16; }
.is-late .gq-river { stroke: #e0a52b; stroke-width: 3.4; }
.is-unsolved .gq-region { fill: #e98a7d; stroke: #fff; }
.is-unsolved .gq-river { stroke: #d9534f; stroke-width: 3.4; }
.is-pulse .gq-region { fill: #1f7a45; stroke: #c8f0d5; stroke-width: 2; }
.is-pulse .gq-river { stroke: #1f7a45; stroke-width: 5; }
.is-wrong .gq-region { fill: #e04f3f; stroke: #fdd; stroke-width: 2; }
.is-wrong .gq-river { stroke: #e04f3f; stroke-width: 5; }
.gq-ended .gq-item { cursor: default; }
.gq-label { font-weight: 700; fill: #10301d; paint-order: stroke; stroke: rgba(255, 255, 255, .85); stroke-width: 2.5px; stroke-linejoin: round; text-anchor: middle; dominant-baseline: middle; pointer-events: none; }
</style>
