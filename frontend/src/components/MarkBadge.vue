<script setup>
import { markClass } from "../format.js";
defineProps({ mark: { type: Number, default: null } });
</script>

<template>
  <span v-if="mark !== null && mark !== undefined" class="mark" :class="markClass(mark)" :title="`Оцінка ${mark} з 12`">{{ mark }}</span>
  <span v-else class="muted">—</span>
</template>
