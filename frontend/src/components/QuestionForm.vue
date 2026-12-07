<script setup>
import { computed } from "vue";
import ImageInput from "./ImageInput.vue";
import Icon from "./Icon.vue";
import { GRADES, SUBJECTS, topicsFor, topicTitle } from "../lookups.js";

// v-model — об'єкт запитання { text, image, type, options[], explanation, points, topic, grade, subject }.
const q = defineModel({ type: Object, required: true });

const correctCount = computed(() => q.value.options.filter((o) => o.correct).length);
function toggleCorrect(i) {
  if (q.value.type === "single") q.value.options.forEach((o, k) => { o.correct = k === i; });
  else q.value.options[i].correct = !q.value.options[i].correct;
}
function setType(type) {
  q.value.type = type;
  if (type === "single" && correctCount.value > 1) {
    const first = q.value.options.findIndex((o) => o.correct);
    q.value.options.forEach((o, k) => { o.correct = k === first; });
  }
}
const addOption = () => q.value.options.push({ text: "", image: "", correct: false });
const removeOption = (i) => q.value.options.splice(i, 1);
function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= q.value.options.length) return;
  const list = q.value.options;
  [list[i], list[j]] = [list[j], list[i]];
}
</script>

<script>
import { defaultSubject } from "../lookups.js";

export function blankQuestion(extra = {}) {
  return { subject: defaultSubject(), text: "", image: "", type: "single", options: [{ text: "", image: "", correct: true }, { text: "", image: "", correct: false }, { text: "", image: "", correct: false }, { text: "", image: "", correct: false }], explanation: "", points: 1, topic: null, grade: null, ...extra };
}
</script>

<template>
  <div class="stack">
    <label class="field"><span>Текст запитання</span><textarea v-model="q.text" required maxlength="5000" rows="3" /></label>
    <div><span class="label">Зображення до запитання</span><ImageInput v-model="q.image" /></div>
    <div>
      <span class="label">Тип</span>
      <div class="chips">
        <button type="button" class="chip" :aria-pressed="q.type === 'single'" @click="setType('single')">Одна правильна відповідь</button>
        <button type="button" class="chip" :aria-pressed="q.type === 'multiple'" @click="setType('multiple')">Кілька правильних</button>
      </div>
    </div>
    <div>
      <span class="label">Варіанти відповідей (позначте правильні)</span>
      <div v-for="(o, i) in q.options" :key="i" class="option-edit" :class="{ correct: o.correct }">
        <label class="check" :title="o.correct ? 'Правильна відповідь' : 'Позначити правильною'">
          <input :type="q.type === 'single' ? 'radio' : 'checkbox'" :checked="o.correct" name="correct" @change="toggleCorrect(i)">
        </label>
        <input v-model="o.text" type="text" :placeholder="`Варіант ${i + 1}`" maxlength="2000">
        <ImageInput v-model="o.image" compact />
        <div class="row" style="gap: 4px">
          <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Вище" :disabled="i === 0" @click="move(i, -1)">↑</button>
          <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Нижче" :disabled="i === q.options.length - 1" @click="move(i, 1)">↓</button>
          <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити варіант" :disabled="q.options.length <= 2" @click="removeOption(i)"><Icon name="trash" :size="16" /></button>
        </div>
      </div>
      <button class="btn btn-sm mt" type="button" :disabled="q.options.length >= 12" @click="addOption"><Icon name="plus" :size="16" /> Додати варіант</button>
      <p v-if="!correctCount" class="hint error-text">Позначте хоча б одну правильну відповідь.</p>
    </div>
    <label class="field"><span>Пояснення (показується учням у розборі)</span><textarea v-model="q.explanation" rows="2" maxlength="5000" /></label>
    <div class="grid grid-4">
      <label class="field"><span>Предмет</span>
        <select v-model="q.subject"><option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option></select>
      </label>
      <label class="field"><span>Тема</span>
        <select v-model="q.topic"><option :value="null">— без теми —</option><option v-for="t in topicsFor(q.subject)" :key="t._id" :value="t._id">{{ topicTitle(t) }}</option></select>
      </label>
      <label class="field"><span>Клас</span>
        <select v-model="q.grade"><option :value="null">—</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select>
      </label>
      <label class="field"><span>Бали</span><input v-model.number="q.points" type="number" min="0.5" max="10" step="0.5" inputmode="decimal"></label>
    </div>
  </div>
</template>
