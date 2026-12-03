<script setup>
import { ref } from "vue";
import { api } from "../api.js";
import { notifyError } from "../store.js";
import Icon from "./Icon.vue";

const model = defineModel({ type: String, default: "" });
defineProps({ compact: Boolean });
const busy = ref(false);
const input = ref(null);

async function onFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  busy.value = true;
  try {
    model.value = (await api.upload(file)).url;
  } catch (error) {
    notifyError(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="image-input">
    <img v-if="model" :src="model" class="thumb" alt="">
    <input ref="input" type="file" accept="image/*" hidden @change="onFile">
    <button type="button" class="btn btn-sm" :disabled="busy" @click="input.click()">
      <Icon name="image" :size="16" /> {{ busy ? "Завантаження…" : model ? "Змінити" : compact ? "Фото" : "Додати зображення" }}
    </button>
    <button v-if="model" type="button" class="btn btn-sm btn-ghost" @click="model = ''">Прибрати</button>
  </div>
</template>
