<script setup>
import { onMounted, onBeforeUnmount } from "vue";
import Icon from "./Icon.vue";

const props = defineProps({ title: String, wide: Boolean });
const emit = defineEmits(["close"]);
const onKey = (e) => { if (e.key === "Escape") emit("close"); };
onMounted(() => {
  document.addEventListener("keydown", onKey);
  document.body.classList.add("no-scroll");
});
onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKey);
  document.body.classList.remove("no-scroll");
});
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="modal" :class="{ wide: props.wide }" role="dialog" aria-modal="true" :aria-label="title">
        <div class="modal-head">
          <h2>{{ title }}</h2>
          <button class="btn btn-ghost btn-icon" type="button" aria-label="Закрити" @click="emit('close')"><Icon name="x" /></button>
        </div>
        <div class="modal-body"><slot /></div>
        <div v-if="$slots.foot" class="modal-foot"><slot name="foot" /></div>
      </div>
    </div>
  </Teleport>
</template>
