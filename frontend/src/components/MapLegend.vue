<script setup>
import { computed } from "vue";
import { STAMPS } from "../outline/stamps.js";
import { stampIconUrl } from "../outline/editor.js";

const items = computed(() => Object.keys(STAMPS).map((key) => ({ key, name: STAMPS[key].name, url: stampIconUrl(key, "#d62828", 26) })));
</script>

<template>
  <div class="legend">
    <div v-for="i in items" :key="i.key" class="legend-item"><img :src="i.url" alt=""><span>{{ i.name }}</span></div>
    <div class="legend-item"><b style="color:#d62828; font-size: 1.3rem">⟶</b><span>Тепла течія</span></div>
    <div class="legend-item"><b style="color:#1f5ea8; font-size: 1.3rem">⟶</b><span>Холодна течія</span></div>
  </div>
</template>
