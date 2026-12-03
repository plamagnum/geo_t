<script setup>
const model = defineModel({ type: String, default: "" });
</script>

<template>
  <Teleport to="body">
    <div v-if="model" class="lightbox" @click="model = ''"><img :src="model" alt=""></div>
  </Teleport>
</template>
