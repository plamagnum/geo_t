<script setup>
// Запитання з варіантами: для проходження тесту і для показу результату.
import { ref } from "vue";
import Lightbox from "./Lightbox.vue";

const props = defineProps({
  question: { type: Object, required: true },
  number: { type: Number, default: 1 },
  selected: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  // Режим розбору: показати правильні/неправильні.
  review: { type: Boolean, default: false }
});
const emit = defineEmits(["update:selected"]);
const zoom = ref("");

function toggle(id) {
  if (props.disabled || props.review) return;
  if (props.question.type === "multiple") {
    emit("update:selected", props.selected.includes(id) ? props.selected.filter((x) => x !== id) : [...props.selected, id]);
  } else emit("update:selected", [id]);
}

function optionClass(o) {
  const chosen = props.selected.includes(o.id);
  if (!props.review) return { selected: chosen };
  return { selected: chosen, right: o.correct === true, wrong: chosen && o.correct === false };
}
</script>

<template>
  <article class="question">
    <p class="q-title"><span class="q-num">{{ number }}</span><span>{{ question.text }}</span></p>
    <img v-if="question.image" :src="question.image" class="q-image" alt="Зображення до запитання" @click="zoom = question.image">
    <p class="muted small mb0" style="margin: -4px 0 10px">{{ question.type === "multiple" ? "Оберіть усі правильні відповіді" : "Оберіть одну відповідь" }}</p>
    <div class="options" :role="question.type === 'multiple' ? 'group' : 'radiogroup'">
      <button
        v-for="o in question.options" :key="o.id" type="button" class="option" :class="optionClass(o)"
        :role="question.type === 'multiple' ? 'checkbox' : 'radio'" :aria-checked="selected.includes(o.id)" :disabled="disabled && !review"
        @click="toggle(o.id)"
      >
        <span class="mark-box" :class="question.type === 'multiple' ? 'box' : 'radio'" />
        <span class="opt-body">
          <img v-if="o.image" :src="o.image" alt="" @click.stop="zoom = o.image">
          <span v-if="o.text">{{ o.text }}</span>
        </span>
        <span v-if="review && o.correct" class="badge badge-ok" style="margin-left:auto">правильно</span>
      </button>
    </div>
    <div v-if="review && question.explanation" class="explanation">{{ question.explanation }}</div>
    <Lightbox v-model="zoom" />
  </article>
</template>
