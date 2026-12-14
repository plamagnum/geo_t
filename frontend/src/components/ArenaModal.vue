<script setup>
// Налаштування запитання арени: скільки золота за правильну відповідь і для яких класів.
import { reactive } from "vue";
import Modal from "./Modal.vue";
import { GRADES } from "../lookups.js";

const props = defineProps({ title: String, gold: { type: Number, default: 10 }, grades: { type: Array, default: () => [] }, busy: Boolean, note: String });
const emit = defineEmits(["save", "close"]);
const form = reactive({ gold: props.gold, grades: [...props.grades] });
const toggle = (g) => { form.grades = form.grades.includes(g) ? form.grades.filter((x) => x !== g) : [...form.grades, g].sort((a, b) => a - b); };
const save = () => emit("save", { gold: Number(form.gold), grades: form.grades });
</script>

<template>
  <Modal :title="title" @close="emit('close')">
    <form id="arena-form" @submit.prevent="save">
      <p v-if="note" class="muted small">{{ note }}</p>
      <label class="field"><span>Золото за правильну відповідь</span>
        <input v-model.number="form.gold" type="number" min="1" max="1000" required inputmode="numeric">
        <p class="hint">Для порівняння: перемога над першим ботом арени дає 25 золота.</p>
      </label>
      <div class="field mt"><span>Для яких класів</span>
        <div class="chips">
          <button type="button" class="chip" :aria-pressed="!form.grades.length" @click="form.grades = []">Усі</button>
          <button v-for="g in GRADES" :key="g" type="button" class="chip" :aria-pressed="form.grades.includes(g)" @click="toggle(g)">{{ g }}</button>
        </div>
      </div>
    </form>
    <template #foot>
      <button class="btn" type="button" @click="emit('close')">Скасувати</button>
      <button class="btn btn-primary" type="submit" form="arena-form" :disabled="busy">Зберегти</button>
    </template>
  </Modal>
</template>
