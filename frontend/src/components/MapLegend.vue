<script setup>
import { computed } from "vue";
import { STAMPS } from "../outline/stamps.js";
import { stampIconUrl } from "../outline/editor.js";

const items = computed(() => Object.keys(STAMPS).map((key) => ({ key, name: STAMPS[key].name, group: STAMPS[key].group, url: stampIconUrl(key, STAMPS[key].group === "weather" ? "#1f5ea8" : "#d62828", 26) })));
const groups = computed(() => [
  { key: "minerals", title: "Корисні копалини" },
  { key: "economy", title: "Господарство: електростанції, порти, промисловість" },
  { key: "weather", title: "Погода: хмарність і атмосферні явища" }
].map((g) => ({ ...g, items: items.value.filter((i) => i.group === g.key) })));
const main = computed(() => items.value.filter((i) => !i.group));
</script>

<template>
  <div class="legend">
    <div v-for="i in main" :key="i.key" class="legend-item"><img :src="i.url" alt=""><span>{{ i.name }}</span></div>
    <div class="legend-item"><b style="color:#d62828; font-size: 1.3rem">⟶</b><span>Тепла течія</span></div>
    <div class="legend-item"><b style="color:#1f5ea8; font-size: 1.3rem">⟶</b><span>Холодна течія</span></div>
  </div>
  <template v-for="g in groups" :key="g.key">
    <p class="small muted" style="margin: 10px 0 4px">{{ g.title }}</p>
    <div class="legend">
      <div v-for="i in g.items" :key="i.key" class="legend-item"><img :src="i.url" alt=""><span>{{ i.name }}</span></div>
    </div>
  </template>
</template>
