<script setup>
import { STATUS } from "../format.js";
defineProps({ status: String, late: Boolean });
</script>

<template>
  <span class="badge" :class="STATUS[status]?.cls">{{ STATUS[status]?.label || status }}</span>
  <span v-if="late" class="badge badge-bad" title="Здано після терміну">запізн.</span>
</template>
