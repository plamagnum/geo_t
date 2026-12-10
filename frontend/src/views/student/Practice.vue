<script setup>
import { ref, watch, computed } from "vue";
import { auth } from "../../store.js";
import { MAPS, MAP_LIST } from "../../outline/maps.js";
import { hasZones } from "../../outline/zones.js";
import OutlineEditor from "../../components/OutlineEditor.vue";
import MapLegend from "../../components/MapLegend.vue";
import Icon from "../../components/Icon.vue";

// Вільне тренування: позначки зберігаються лише на цьому пристрої.
const mapKey = ref(localStorage.getItem("kontur:last") || "africa");
const load = (key) => {
  try {
    const saved = JSON.parse(localStorage.getItem(`kontur:${key}`) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};
const objects = ref(load(mapKey.value));
const map = computed(() => MAPS[mapKey.value]);
watch(mapKey, (key) => {
  objects.value = load(key);
  localStorage.setItem("kontur:last", key);
});
function save(list) {
  try { localStorage.setItem(`kontur:${mapKey.value}`, JSON.stringify(list)); } catch { /* немає місця */ }
}
const zonesPalette = ref(localStorage.getItem("kontur:palette") === "zones");
watch(zonesPalette, (on) => localStorage.setItem("kontur:palette", on ? "zones" : "default"));
const home = computed(() => (auth.user ? (auth.user.role === "admin" ? "/admin" : "/student") : "/login"));
</script>

<template>
  <header class="topbar">
    <RouterLink :to="home" class="brand"><img src="/favicon.svg" alt=""><span>Географія</span></RouterLink>
    <nav><a class="active">Контурні карти — тренування</a></nav>
    <RouterLink :to="home" class="btn btn-light btn-sm"><Icon name="back" :size="16" /> {{ auth.user ? "До кабінету" : "Увійти" }}</RouterLink>
  </header>
  <main class="page page-wide">
    <div class="row between" style="margin-bottom: 10px">
      <h1 class="mb0">Контурна карта: {{ map.title }}</h1>
      <div class="row">
        <label v-if="hasZones(mapKey)" class="check"><input v-model="zonesPalette" type="checkbox"> Палітра природних зон</label>
        <label class="field" style="min-width: 220px"><span class="sr-only">Карта</span>
          <select v-model="mapKey"><option v-for="m in MAP_LIST" :key="m.key" :value="m.key">{{ m.title }}</option></select>
        </label>
      </div>
    </div>
    <div class="outline-layout">
      <OutlineEditor :key="mapKey" :map-key="mapKey" :objects="objects" allow-answers allow-zones :palette="zonesPalette ? 'zones' : 'default'" :export-name="auth.user?.name || 'Учень(-иця): ______________'" @change="save" />
      <aside class="stack">
        <div class="card">
          <h3>Завдання для тренування</h3>
          <ol class="tasks-list"><li v-for="(t, i) in map.tasks" :key="i">{{ t }}</li></ol>
          <p class="muted small">Увімкни «Показати відповіді» або «Природні зони (еталон)», щоб перевірити себе. Позначки зберігаються на цьому пристрої.</p>
        </div>
        <div class="card"><h3>Умовні знаки</h3><MapLegend /></div>
      </aside>
    </div>
  </main>
</template>
