<script setup>
// Запитання будь-якого типу: для проходження тесту і для розбору результату.
// answer — масив індексів (single/multiple/order/match) або рядок (text).
import { ref, computed } from "vue";
import Lightbox from "./Lightbox.vue";
import ProgramTask from "./ProgramTask.vue";
import ScratchTask from "./ScratchTask.vue";
import { isAnswered } from "../questionTypes.js";

const props = defineProps({
  question: { type: Object, required: true },
  number: { type: Number, default: 1 },
  answer: { type: [Array, String, Object], default: () => [] },
  disabled: { type: Boolean, default: false },
  // Режим розбору: показати правильні/неправильні.
  review: { type: Boolean, default: false },
  // Підпис біля відповіді в режимі розбору («відповідь учня» для вчителя).
  answerLabel: { type: String, default: "" },
  // Розбір для вчителя (завдання з програмування: перевірити ще раз).
  teacher: { type: Boolean, default: false },
  // Спроба (для завантаження файлів у завданнях Scratch).
  attemptId: { type: String, default: "" }
});
const emit = defineEmits(["update:answer", "recheck", "update:question"]);
const zoom = ref("");
const q = computed(() => props.question);
const locked = computed(() => props.disabled || props.review);
const list = computed(() => (Array.isArray(props.answer) ? props.answer : []));

const HINTS = {
  single: "Оберіть одну відповідь",
  multiple: "Оберіть усі правильні відповіді",
  text: "Введіть відповідь",
  order: "Розставте в правильному порядку (кнопками ↑ ↓)",
  match: "Для кожного елемента оберіть відповідність",
  program: "Напишіть програму, запустіть її й натисніть «Перевірити»",
  scratch: "Створіть проєкт у Scratch і завантажте файл .sb3"
};

// --- single / multiple
function toggle(id) {
  if (locked.value) return;
  if (q.value.type === "multiple") emit("update:answer", list.value.includes(id) ? list.value.filter((x) => x !== id) : [...list.value, id]);
  else emit("update:answer", [id]);
}
function optionClass(o) {
  const chosen = list.value.includes(o.id);
  if (!props.review) return { selected: chosen };
  return { selected: chosen, right: o.correct === true, wrong: chosen && o.correct === false };
}

// --- order: показуємо порядок учня або (поки він не торкався) початковий перемішаний.
const byId = computed(() => Object.fromEntries((q.value.options || []).map((o) => [o.id, o])));
const orderIds = computed(() => (list.value.length ? list.value : (q.value.options || []).map((o) => o.id)).filter((id) => byId.value[id]));
function move(index, delta) {
  if (locked.value) return;
  const ids = [...orderIds.value];
  const j = index + delta;
  if (j < 0 || j >= ids.length) return;
  [ids[index], ids[j]] = [ids[j], ids[index]];
  emit("update:answer", ids);
}
const confirmOrder = () => emit("update:answer", [...orderIds.value]);
// У розборі: рядок стоїть на своєму місці?
const inPlace = (id, index) => q.value.correctOrder && q.value.correctOrder[index] === id;

// --- match: answer[i] — id обраної правої частини для варіанта з id i.
function pick(leftId, value) {
  if (locked.value) return;
  const size = Math.max(list.value.length, ...q.value.options.map((o) => o.id + 1));
  const next = Array.from({ length: size }, (_, i) => (list.value[i] ?? -1));
  next[leftId] = value === "" ? -1 : Number(value);
  emit("update:answer", next);
}
const chosenMatch = (leftId) => (list.value[leftId] ?? -1);
const matchText = (id) => q.value.matches?.find((m) => m.id === id)?.text || "";

// --- text
const textValue = computed(() => (typeof props.answer === "string" ? props.answer : ""));
const textRight = computed(() => props.review && q.value.correct === true);

const answered = computed(() => isAnswered(q.value, props.answer));
</script>

<template>
  <article class="question" :class="{ 'q-mono': question.mono }">
    <p class="q-title"><span class="q-num">{{ number }}</span><span class="q-text">{{ question.text }}</span></p>
    <pre v-if="question.code" class="code-block"><code>{{ question.code }}</code></pre>
    <img v-if="question.image" :src="question.image" class="q-image" alt="Зображення до запитання" @click="zoom = question.image">
    <p v-if="!review" class="muted small mb0" style="margin: -4px 0 10px">{{ HINTS[question.type] || HINTS.single }}</p>

    <!-- Вибір варіантів -->
    <div v-if="question.type === 'single' || question.type === 'multiple' || !question.type" class="options" :role="question.type === 'multiple' ? 'group' : 'radiogroup'">
      <button
        v-for="o in question.options" :key="o.id" type="button" class="option" :class="optionClass(o)"
        :role="question.type === 'multiple' ? 'checkbox' : 'radio'" :aria-checked="list.includes(o.id)" :disabled="disabled && !review"
        @click="toggle(o.id)"
      >
        <span class="mark-box" :class="question.type === 'multiple' ? 'box' : 'radio'" />
        <span class="opt-body">
          <img v-if="o.image" :src="o.image" alt="" @click.stop="zoom = o.image">
          <span v-if="o.text" class="opt-text">{{ o.text }}</span>
        </span>
        <span v-if="review && o.correct" class="badge badge-ok" style="margin-left:auto">правильно</span>
        <span v-else-if="review && answerLabel && list.includes(o.id)" class="badge" style="margin-left:auto">{{ answerLabel }}</span>
      </button>
    </div>

    <!-- Текстова відповідь -->
    <div v-else-if="question.type === 'text'" class="stack">
      <input
        v-if="!review" type="text" class="text-answer" :value="textValue" :disabled="disabled" maxlength="500"
        autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Ваша відповідь"
        :aria-label="`Відповідь на запитання ${number}`" @input="emit('update:answer', $event.target.value)"
      >
      <template v-else>
        <div class="option" :class="{ right: textRight, wrong: !textRight }" style="cursor: default">
          <span class="opt-body"><span class="opt-text">{{ textValue.trim() || "— без відповіді —" }}</span></span>
          <span v-if="answerLabel" class="badge" style="margin-left: auto">{{ answerLabel }}</span>
        </div>
        <p v-if="question.accepted?.length" class="small mb0">Правильна відповідь: <b>{{ question.accepted.join(" або ") }}</b></p>
      </template>
    </div>

    <!-- Упорядкування -->
    <div v-else-if="question.type === 'order'" class="stack">
      <ol class="order-list">
        <li v-for="(id, i) in orderIds" :key="id" class="order-item" :class="review ? (inPlace(id, i) ? 'right' : 'wrong') : ''">
          <span class="order-num">{{ i + 1 }}</span>
          <span class="opt-body"><img v-if="byId[id].image" :src="byId[id].image" alt="" @click.stop="zoom = byId[id].image"><span v-if="byId[id].text" class="opt-text">{{ byId[id].text }}</span></span>
          <span v-if="!review" class="order-buttons">
            <button type="button" class="btn btn-sm btn-icon" :disabled="disabled || i === 0" :aria-label="`Вище: ${byId[id].text}`" @click="move(i, -1)">↑</button>
            <button type="button" class="btn btn-sm btn-icon" :disabled="disabled || i === orderIds.length - 1" :aria-label="`Нижче: ${byId[id].text}`" @click="move(i, 1)">↓</button>
          </span>
        </li>
      </ol>
      <div v-if="!review && !answered" class="row">
        <span class="muted small">Порядок ще не змінювали.</span>
        <button type="button" class="btn btn-sm" :disabled="disabled" @click="confirmOrder">Залишити такий порядок</button>
      </div>
      <template v-if="review && question.correctOrder && question.correct !== true">
        <p class="small mb0"><b>Правильний порядок:</b></p>
        <ol class="order-list compact">
          <li v-for="(id, i) in question.correctOrder" :key="id" class="order-item"><span class="order-num">{{ i + 1 }}</span><span class="opt-body"><span class="opt-text">{{ byId[id]?.text }}</span></span></li>
        </ol>
      </template>
    </div>

    <!-- Програма -->
    <ProgramTask
      v-else-if="question.type === 'program'" :question="question" :answer="typeof answer === 'object' && !Array.isArray(answer) ? answer : null"
      :disabled="disabled" :review="review" :teacher="teacher" @update:answer="emit('update:answer', $event)" @recheck="emit('recheck', $event)"
    />

    <!-- Проєкт Scratch -->
    <ScratchTask
      v-else-if="question.type === 'scratch'" :question="question" :attempt-id="attemptId" :disabled="disabled" :review="review" :teacher="teacher"
      @update:question="emit('update:question', $event)"
    />

    <!-- Відповідність -->
    <div v-else-if="question.type === 'match'" class="match-list">
      <div v-for="o in question.options" :key="o.id" class="match-row" :class="review ? (o.matchCorrect ? 'right' : 'wrong') : ''">
        <span class="opt-body match-left"><img v-if="o.image" :src="o.image" alt="" @click.stop="zoom = o.image"><span v-if="o.text" class="opt-text">{{ o.text }}</span></span>
        <span class="match-arrow" aria-hidden="true">→</span>
        <select v-if="!review" :value="chosenMatch(o.id) >= 0 ? chosenMatch(o.id) : ''" :disabled="disabled" :aria-label="`Відповідність для: ${o.text}`" @change="pick(o.id, $event.target.value)">
          <option value="">Оберіть…</option>
          <option v-for="m in question.matches" :key="m.id" :value="m.id">{{ m.text }}</option>
        </select>
        <span v-else class="match-answer">
          <span class="opt-text">{{ chosenMatch(o.id) >= 0 ? matchText(chosenMatch(o.id)) : "—" }}</span>
          <span v-if="!o.matchCorrect && o.correctMatch" class="small"> (правильно: <b>{{ o.correctMatch }}</b>)</span>
        </span>
      </div>
    </div>

    <p v-if="review && question.score !== undefined" class="muted small mb0" style="margin-top: 8px">Бали: {{ question.score ?? 0 }} з {{ question.points }}</p>
    <div v-if="review && question.explanation" class="explanation">{{ question.explanation }}</div>
    <Lightbox v-model="zoom" />
  </article>
</template>
