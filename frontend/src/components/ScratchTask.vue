<script setup>
// Завдання «Проєкт Scratch»: завантаження .sb3, перевірка вимог на сервері, перегляд у вбудованому програвачі.
import { ref, computed } from "vue";
import { api } from "../api.js";
import { playerUrl } from "../scratch.js";
import Icon from "./Icon.vue";

const props = defineProps({
  question: { type: Object, required: true },
  // Спроба, у яку завантажується файл (null — лише перегляд).
  attemptId: { type: String, default: "" },
  disabled: { type: Boolean, default: false },
  review: { type: Boolean, default: false },
  teacher: { type: Boolean, default: false }
});
const emit = defineEmits(["update:question"]);

const input = ref(null);
const busy = ref(false);
const error = ref("");
const playing = ref(false);
const canUpload = computed(() => !props.review && !props.disabled && Boolean(props.attemptId));
const q = computed(() => props.question);
const hasFile = computed(() => Boolean(q.value.file));
const done = computed(() => (q.value.checks || []).filter((c) => c.passed).length);

async function upload(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  error.value = "";
  if (!/\.sb3$/i.test(file.name)) {
    error.value = file.name.toLowerCase().endsWith(".sb2")
      ? "Це проєкт Scratch 2. Відкрийте його в Scratch 3 і збережіть знову — вийде файл .sb3."
      : "Потрібен файл проєкту Scratch з розширенням .sb3 (у Scratch: «Файл → Зберегти на свій комп’ютер»).";
    return;
  }
  if (file.size > 30 * 1024 * 1024) {
    error.value = "Файл завеликий (макс. 30 МБ). Можливо, у проєкті дуже довгі звуки — скоротіть їх.";
    return;
  }
  busy.value = true;
  try {
    const form = new FormData();
    form.append("question", q.value.id);
    form.append("file", file);
    const { attempt } = await api.post(`/api/student/attempts/${props.attemptId}/scratch`, form);
    const fresh = attempt.questions.find((x) => x.id === q.value.id);
    if (fresh) emit("update:question", fresh);
    playing.value = true;
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function remove() {
  if (!window.confirm("Видалити завантажений проєкт?")) return;
  busy.value = true;
  try {
    const { attempt } = await api.del(`/api/student/attempts/${props.attemptId}/scratch/${q.value.id}`);
    const fresh = attempt.questions.find((x) => x.id === q.value.id);
    if (fresh) emit("update:question", fresh);
    playing.value = false;
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="scratch-task">
    <div v-if="question.starterFile && !teacher" class="row">
      <a class="btn btn-sm" :href="question.starterFile" download="заготовка.sb3"><Icon name="download" :size="16" /> Завантажити заготовку</a>
      <span class="muted small">Відкрийте її в Scratch: «Файл → Завантажити з комп’ютера».</span>
    </div>

    <details v-if="canUpload" class="code-details" :open="!hasFile">
      <summary>Як здати проєкт</summary>
      <ol class="small" style="margin: 6px 0 0; padding-left: 20px">
        <li>Створіть проєкт у Scratch 3 — на сайті <b>scratch.mit.edu</b> або в програмі Scratch.</li>
        <li>Оберіть меню <b>«Файл → Зберегти на свій комп’ютер»</b> — збережеться файл <b>.sb3</b>.</li>
        <li>Натисніть «Завантажити проєкт» нижче й виберіть цей файл. Вимоги перевіряться одразу — можна виправити й завантажити ще раз.</li>
      </ol>
    </details>

    <div v-if="question.checks?.length" class="scratch-checks">
      <div class="row between">
        <span class="label mb0">Вимоги до проєкту</span>
        <span v-if="hasFile" class="small"><b>Виконано {{ done }} з {{ question.checks.length }}</b></span>
      </div>
      <ul>
        <li v-for="(c, i) in question.checks" :key="i" :class="hasFile ? (c.passed ? 'ok' : 'bad') : ''">
          <span class="check-mark" aria-hidden="true">{{ hasFile ? (c.passed ? "✓" : "✗") : "•" }}</span>
          <span>{{ c.label }}</span>
          <span v-if="hasFile" class="muted small">{{ c.need > 1 || !c.passed ? `(${c.count}${c.need > 1 ? ` з ${c.need}` : ""})` : "" }}</span>
          <span class="visually-hidden">{{ hasFile ? (c.passed ? "виконано" : "не виконано") : "" }}</span>
        </li>
      </ul>
      <p v-if="hasFile && question.summary?.looseBlocks" class="hint">Блоків, не приєднаних до скриптів: {{ question.summary.looseBlocks }} — вони не виконуються і не зараховуються.</p>
    </div>

    <div class="row">
      <template v-if="canUpload">
        <input ref="input" type="file" accept=".sb3" hidden @change="upload">
        <button class="btn btn-primary btn-sm" type="button" :disabled="busy" @click="input.click()">
          <Icon name="upload" :size="16" /> {{ busy ? "Завантаження…" : hasFile ? "Замінити файл" : "Завантажити проєкт (.sb3)" }}
        </button>
      </template>
      <template v-if="hasFile">
        <span class="small"><Icon name="folder" :size="16" /> {{ question.fileName || "проєкт.sb3" }}</span>
        <button v-if="!playing" class="btn btn-sm" type="button" @click="playing = true"><Icon name="play" :size="16" /> Переглянути</button>
        <a class="btn btn-sm btn-ghost" :href="question.file" :download="question.fileName || 'project.sb3'"><Icon name="download" :size="16" /> Файл</a>
        <button v-if="canUpload" class="btn btn-sm btn-ghost btn-danger" type="button" :disabled="busy" @click="remove"><Icon name="trash" :size="16" /></button>
      </template>
      <span v-else-if="review" class="muted">Проєкт не завантажено.</span>
    </div>
    <p v-if="error" class="alert alert-error small">{{ error }}</p>

    <div v-if="hasFile && playing" class="scratch-frame">
      <iframe :src="playerUrl(question.file)" title="Програвач Scratch" allow="fullscreen; autoplay" allowfullscreen />
    </div>

    <template v-if="teacher && question.sprites?.length">
      <details class="code-details">
        <summary>Будова проєкту: спрайтів {{ question.summary?.sprites }}, скриптів {{ question.summary?.scripts }}, блоків {{ question.summary?.blocks }}</summary>
        <table class="table small mt">
          <thead><tr><th>Об’єкт</th><th>Костюмів / фонів</th><th>Скриптів</th><th>Блоків</th></tr></thead>
          <tbody><tr v-for="(s, i) in question.sprites" :key="i"><td>{{ s.stage ? "Сцена" : s.name }}</td><td>{{ s.costumes }}</td><td>{{ s.scripts }}</td><td>{{ s.blocks }}</td></tr></tbody>
        </table>
        <p class="hint">Щоб подивитися блоки, завантажте файл і відкрийте його в Scratch («Файл → Завантажити з комп’ютера»).</p>
      </details>
    </template>
  </div>
</template>
