<script setup>
import { toasts } from "./store.js";
</script>

<template>
  <RouterView />
  <div class="toasts" aria-live="polite">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="`toast-${t.type}`">{{ t.message }}</div>
  </div>
</template>
