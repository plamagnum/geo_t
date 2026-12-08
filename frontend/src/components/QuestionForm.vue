<script setup>
import { computed } from "vue";
import ImageInput from "./ImageInput.vue";
import Icon from "./Icon.vue";
import { GRADES, SUBJECTS, topicsFor, topicTitle } from "../lookups.js";
import { QUESTION_TYPES } from "../questionTypes.js";

// v-model — об'єкт запитання { text, image, code, mono, type, options[], accepted[], caseSensitive, explanation, points, topic, grade, subject }.
// Для типу match: варіант з текстом/зображенням — ліва частина пари, match — права;
// варіант без лівої частини — зайва відповідь (дистрактор).
const q = defineModel({ type: Object, required: true });

const isChoice = computed(() => q.value.type === "single" || q.value.type === "multiple");
const correctCount = computed(() => q.value.options.filter((o) => o.correct).length);
const pairs = computed(() => q.value.options.filter((o) => !o._extra));
const extras = computed(() => q.value.options.filter((o) => o._extra));

function toggleCorrect(i) {
  if (q.value.type === "single") q.value.options.forEach((o, k) => { o.correct = k === i; });
  else q.value.options[i].correct = !q.value.options[i].correct;
}

const blankOption = () => ({ text: "", image: "", correct: false, match: "" });
function setType(type) {
  const prev = q.value.type;
  q.value.type = type;
  if (type === "single" && correctCount.value > 1) {
    const first = q.value.options.findIndex((o) => o.correct);
    q.value.options.forEach((o, k) => { o.correct = k === first; });
  }
  if (type === "text" && !q.value.accepted?.length) q.value.accepted = [""];
  if (type === "match" && prev !== "match") q.value.options.forEach((o) => { o._extra = false; });
  while (type !== "text" && q.value.options.length < 2) q.value.options.push(blankOption());
  // Для впорядкування й коду зручний моноширинний шрифт.
  if (type === "order" && q.value.subject === "informatics") q.value.mono = true;
}

const addOption = () => q.value.options.push(blankOption());
const addExtra = () => q.value.options.push({ ...blankOption(), _extra: true });
const removeOption = (o) => q.value.options.splice(q.value.options.indexOf(o), 1);
function move(o, d) {
  const list = q.value.options;
  const i = list.indexOf(o);
  const j = i + d;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
}
const addAccepted = () => q.value.accepted.push("");
const removeAccepted = (i) => q.value.accepted.splice(i, 1);
</script>

<script>
import { defaultSubject } from "../lookups.js";

export function blankQuestion(extra = {}) {
  const option = (correct = false) => ({ text: "", image: "", correct, match: "" });
  return {
    subject: defaultSubject(), text: "", image: "", code: "", mono: false, type: "single",
    options: [option(true), option(), option(), option()], accepted: [""], caseSensitive: false,
    explanation: "", points: 1, topic: null, grade: null, ...extra
  };
}

// Запитання з сервера → форма (позначаємо зайві відповіді відповідності).
export function questionToForm(q) {
  return {
    _id: q._id, subject: q.subject || "geography", text: q.text, image: q.image || "", code: q.code || "", mono: Boolean(q.mono),
    type: q.type, caseSensitive: Boolean(q.caseSensitive), accepted: q.accepted?.length ? [...q.accepted] : [""],
    options: (q.options || []).map((o) => ({ text: o.text || "", image: o.image || "", correct: Boolean(o.correct), match: o.match || "", _extra: q.type === "match" && !(o.text || "").trim() && !o.image })),
    explanation: q.explanation || "", points: q.points, topic: q.topic?._id || q.topic || null, grade: q.grade ?? null
  };
}

// Форма → тіло запиту: прибираємо порожні рядки й службові поля.
export function formToBody(form) {
  const { _id, ...q } = form;
  const filled = (o) => (o.text || "").trim() || o.image;
  let options = q.options;
  if (q.type === "match") options = options.filter((o) => (o._extra ? o.match.trim() : filled(o) || o.match.trim()));
  else if (q.type !== "text") options = options.filter(filled);
  else options = [];
  return {
    ...q,
    options: options.map(({ _extra, ...o }) => (_extra ? { ...o, text: "", image: "" } : o)),
    accepted: q.type === "text" ? q.accepted.map((a) => a.trim()).filter(Boolean) : []
  };
}
</script>

<template>
  <div class="stack">
    <div>
      <span class="label">Тип запитання</span>
      <div class="chips">
        <button v-for="(title, key) in QUESTION_TYPES" :key="key" type="button" class="chip" :aria-pressed="q.type === key" @click="setType(key)">{{ title }}</button>
      </div>
    </div>
    <label class="field"><span>Текст запитання</span><textarea v-model="q.text" required maxlength="5000" rows="3" /></label>
    <details :open="Boolean(q.code)" class="code-details">
      <summary>Код до запитання <span class="muted small">(необов’язково — напр. для «Що виведе програма?»)</span></summary>
      <textarea v-model="q.code" class="code" rows="5" maxlength="10000" spellcheck="false" placeholder="for i in range(3):&#10;    print(i)" @keydown.tab.prevent="$event.target.setRangeText('    ', $event.target.selectionStart, $event.target.selectionEnd, 'end'); q.code = $event.target.value" />
    </details>
    <div><span class="label">Зображення до запитання</span><ImageInput v-model="q.image" /></div>

    <!-- Одна / кілька правильних -->
    <div v-if="isChoice">
      <span class="label">Варіанти відповідей (позначте правильні)</span>
      <div v-for="(o, i) in q.options" :key="i" class="option-edit" :class="{ correct: o.correct }">
        <label class="check" :title="o.correct ? 'Правильна відповідь' : 'Позначити правильною'">
          <input :type="q.type === 'single' ? 'radio' : 'checkbox'" :checked="o.correct" name="correct" @change="toggleCorrect(i)">
        </label>
        <input v-model="o.text" type="text" :class="{ code: q.mono }" :placeholder="`Варіант ${i + 1}`" maxlength="2000">
        <ImageInput v-model="o.image" compact />
        <div class="row" style="gap: 4px">
          <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Вище" :disabled="i === 0" @click="move(o, -1)">↑</button>
          <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Нижче" :disabled="i === q.options.length - 1" @click="move(o, 1)">↓</button>
          <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити варіант" :disabled="q.options.length <= 2" @click="removeOption(o)"><Icon name="trash" :size="16" /></button>
        </div>
      </div>
      <button class="btn btn-sm mt" type="button" :disabled="q.options.length >= 12" @click="addOption"><Icon name="plus" :size="16" /> Додати варіант</button>
      <p v-if="!correctCount" class="hint error-text">Позначте хоча б одну правильну відповідь.</p>
    </div>

    <!-- Текстова відповідь -->
    <div v-else-if="q.type === 'text'">
      <span class="label">Правильні відповіді (зараховується будь-яка з них)</span>
      <div v-for="(a, i) in q.accepted" :key="i" class="row" style="flex-wrap: nowrap; margin-bottom: 6px">
        <input v-model="q.accepted[i]" type="text" maxlength="500" :placeholder="i ? 'Інший варіант написання' : 'Напр.: 8'" style="flex: 1">
        <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" :disabled="q.accepted.length <= 1" @click="removeAccepted(i)"><Icon name="trash" :size="16" /></button>
      </div>
      <button class="btn btn-sm" type="button" :disabled="q.accepted.length >= 20" @click="addAccepted"><Icon name="plus" :size="16" /> Ще варіант написання</button>
      <label class="check mt"><input v-model="q.caseSensitive" type="checkbox"> Враховувати великі/малі літери</label>
      <p class="hint">Зайві пробіли не враховуються; числа порівнюються як числа (2,5 = 2.5 = 2.50).</p>
    </div>

    <!-- Упорядкування -->
    <div v-else-if="q.type === 'order'">
      <span class="label">Елементи в ПРАВИЛЬНОМУ порядку (учні побачать їх перемішаними)</span>
      <div v-for="(o, i) in q.options" :key="i" class="option-edit">
        <span class="order-num">{{ i + 1 }}</span>
        <input v-model="o.text" type="text" :class="{ code: q.mono }" :placeholder="q.mono ? '    print(x)' : `Крок ${i + 1}`" maxlength="2000" spellcheck="false">
        <ImageInput v-model="o.image" compact />
        <div class="row" style="gap: 4px">
          <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Вище" :disabled="i === 0" @click="move(o, -1)">↑</button>
          <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Нижче" :disabled="i === q.options.length - 1" @click="move(o, 1)">↓</button>
          <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" :disabled="q.options.length <= 2" @click="removeOption(o)"><Icon name="trash" :size="16" /></button>
        </div>
      </div>
      <button class="btn btn-sm mt" type="button" :disabled="q.options.length >= 20" @click="addOption"><Icon name="plus" :size="16" /> Додати елемент</button>
      <p class="hint">Бал нараховується частково: за найдовшу частину, що стоїть у правильному порядку.</p>
    </div>

    <!-- Відповідність -->
    <div v-else-if="q.type === 'match'">
      <span class="label">Пари: ліва частина → правильна відповідність</span>
      <div v-for="(o, i) in pairs" :key="`p${i}`" class="option-edit match-edit">
        <input v-model="o.text" type="text" :class="{ code: q.mono }" :placeholder="`Напр.: Україна`" maxlength="2000">
        <ImageInput v-model="o.image" compact />
        <span class="match-arrow">→</span>
        <input v-model="o.match" type="text" :class="{ code: q.mono }" placeholder="Київ" maxlength="500">
        <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити пару" :disabled="pairs.length <= 2" @click="removeOption(o)"><Icon name="trash" :size="16" /></button>
      </div>
      <button class="btn btn-sm mt" type="button" :disabled="q.options.length >= 20" @click="addOption"><Icon name="plus" :size="16" /> Додати пару</button>
      <div class="mt">
        <span class="label">Зайві відповіді (необов’язково — ускладнюють вибір)</span>
        <div v-for="(o, i) in extras" :key="`e${i}`" class="row" style="flex-wrap: nowrap; margin-bottom: 6px">
          <input v-model="o.match" type="text" maxlength="500" placeholder="Напр.: Прага" style="flex: 1">
          <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="removeOption(o)"><Icon name="trash" :size="16" /></button>
        </div>
        <button class="btn btn-sm" type="button" :disabled="q.options.length >= 20" @click="addExtra"><Icon name="plus" :size="16" /> Зайва відповідь</button>
      </div>
    </div>

    <label v-if="q.type !== 'text'" class="check"><input v-model="q.mono" type="checkbox"> Варіанти — код (моноширинний шрифт, відступи зберігаються)</label>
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
