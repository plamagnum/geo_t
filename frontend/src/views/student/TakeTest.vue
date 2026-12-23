<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { duration, dateTime, markClass, timerLabel } from "../../format.js";
import { FINAL_MARK_SHORT } from "../../lookups.js";
import MarkBadge from "../../components/MarkBadge.vue";
import QuestionView from "../../components/QuestionView.vue";
import { isAnswered, answerOf, needsCheck } from "../../questionTypes.js";
import { runTests, preloadPython } from "../../python/runner.js";
import Icon from "../../components/Icon.vue";
import EarlySubmit from "./EarlySubmit.vue";
import { vNoCopy } from "../../noCopy.js";

const route = useRoute();
const router = useRouter();
const attempt = ref(null);
const title = ref("");
const error = ref("");
const answers = ref({});
const current = ref(0);
const remaining = ref(null);
const busy = ref(false);
const dirty = ref(false);
const early = ref(false); // вікно «Тест ще не закінчено»
let clockOffset = 0;
let ticker = 0;
let saveTimer = 0;

const inProgress = computed(() => attempt.value?.status === "in_progress");
const perQuestion = computed(() => attempt.value?.timer.mode === "perQuestion");
const questions = computed(() => attempt.value?.questions || []);
const reviewMode = computed(() => !inProgress.value && questions.value.some((q) => q.revealed));
const answeredCount = computed(() => questions.value.filter((q) => isAnswered(q, answers.value[q.id])).length);

function apply(data) {
  attempt.value = data.attempt;
  if (data.title) title.value = data.title;
  clockOffset = new Date(data.attempt.serverNow).getTime() - Date.now();
  const map = {};
  data.attempt.questions.forEach((q) => { map[q.id] = answerOf(q); });
  answers.value = map;
  if (perQuestion.value) current.value = 0;
  else current.value = Math.min(current.value, Math.max(0, data.attempt.questions.length - 1));
  dirty.value = false;
  if (data.attempt.status !== "in_progress") early.value = false;
  if (data.attempt.status === "in_progress" && data.attempt.questions.some((q) => q.type === "program")) preloadPython().catch(() => {});
  tick();
}

// Миттєва перевірка: одна відповідь — одразу зелений чи червоний (вибір однієї — після кліку, інші — кнопкою).
const checkingId = ref("");
function onAnswer(q, value) {
  if (q.locked) return;
  answers.value[q.id] = value;
  if (q.instant && q.type === "single") checkNow(q);
}
async function checkNow(q) {
  if (checkingId.value || q.locked) return;
  checkingId.value = q.id;
  try {
    const { question } = await api.post(`/api/student/attempts/${attempt.value.id}/check`, { question: q.id, answer: answers.value[q.id] ?? [] });
    replaceQuestion(question);
  } catch (e) {
    notifyError(e);
    if (e.status === 409) await load();
  } finally {
    checkingId.value = "";
  }
}

// Завдання Scratch: сервер повернув оновлене запитання після завантаження файлу.
function replaceQuestion(fresh) {
  const list = attempt.value.questions;
  const i = list.findIndex((x) => x.id === fresh.id);
  if (i >= 0) list.splice(i, 1, { ...fresh, index: list[i].index });
  answers.value[fresh.id] = answerOf(fresh);
}

// Програми, змінені після перевірки, перевіряємо перед здачею — інакше бали за них не зарахуються.
const checking = ref("");
async function checkPrograms(list) {
  const pending = list.filter((q) => needsCheck(q, answers.value[q.id]));
  for (const [k, q] of pending.entries()) {
    checking.value = pending.length > 1 ? `Перевіряю програми (${k + 1} з ${pending.length})…` : "Перевіряю програму…";
    const code = answers.value[q.id].code;
    try {
      const res = await runTests(code, q.tests);
      answers.value[q.id] = { code, passed: res.map((r) => r.passed) };
    } catch { /* не вдалося запустити Python — здаємо як є, учитель перевірить у розборі */ }
  }
  checking.value = "";
}

// Нова спроба того самого завдання (гра — на сторінці гри).
async function retry() {
  const r = attempt.value.retry;
  if (r.game) return router.push(`/student/game/${r.assignment}`);
  const t = attempt.value.timer;
  if (t.mode !== "off" && !window.confirm(`Тест має обмеження часу: ${timerLabel(t)}. Таймер почнеться одразу. Почати?`)) return;
  busy.value = true;
  try {
    const { attempt: fresh } = await api.post(`/api/student/assignments/${r.assignment}/start`);
    await router.push(`/student/test/${fresh.id}`);
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}
watch(() => route.params.id, (id, old) => { if (id && id !== old) { error.value = ""; current.value = 0; load(); window.scrollTo(0, 0); } });

async function load() {
  try {
    apply(await api.get(`/api/student/attempts/${route.params.id}`));
  } catch (e) {
    error.value = e.message;
  }
}

function deadline() {
  const a = attempt.value;
  if (!a || !inProgress.value) return null;
  if (a.timer.mode === "total") return a.deadlineAt;
  if (a.timer.mode === "perQuestion") return a.cursorDeadlineAt;
  return null;
}

function tick() {
  const d = deadline();
  if (!d) {
    remaining.value = null;
    return;
  }
  remaining.value = Math.max(0, (new Date(d).getTime() - (Date.now() + clockOffset)) / 1000);
  if (remaining.value <= 0 && !busy.value) onTimeUp();
}

async function onTimeUp() {
  if (perQuestion.value) {
    notify("Час на запитання вийшов");
    await next(true);
  } else {
    notify("Час вийшов — тест здано автоматично");
    await submit(true);
  }
}

watch(answers, () => {
  if (!inProgress.value || perQuestion.value) return;
  dirty.value = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 700);
}, { deep: true });

async function save() {
  if (!dirty.value || !inProgress.value) return;
  dirty.value = false;
  try {
    const res = await api.put(`/api/student/attempts/${attempt.value.id}/answers`, { answers: answers.value });
    if (res.status !== "in_progress") await load();
  } catch (e) {
    dirty.value = true;
    if (e.status === 409) await load();
    else notifyError(e);
  }
}

// Відповідей менше ніж на половину запитань — окреме вікно: таку здачу треба підтвердити словом.
async function submit(auto = false) {
  if (!auto) {
    const left = questions.value.length - answeredCount.value;
    if (answeredCount.value * 2 < questions.value.length) { early.value = true; return; }
    if (!window.confirm(left ? `Без відповіді: ${left}. Здати тест?` : "Здати тест?")) return;
  }
  busy.value = true;
  clearTimeout(saveTimer);
  try {
    await checkPrograms(questions.value);
    const res = await api.post(`/api/student/attempts/${attempt.value.id}/submit`, { answers: answers.value });
    apply(res);
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (e) {
    notifyError(e);
    await load();
  } finally {
    busy.value = false;
  }
}

async function next(auto = false) {
  const q = questions.value[0];
  if (!q) return;
  if (!auto && !isAnswered(q, answers.value[q.id]) && !window.confirm("Ви не обрали відповідь. Перейти далі? Повернутися буде не можна.")) return;
  busy.value = true;
  try {
    await checkPrograms([q]);
    apply(await api.post(`/api/student/attempts/${attempt.value.id}/next`, { question: q.id, selected: answers.value[q.id] ?? [] }));
  } catch (e) {
    notifyError(e);
    await load();
  } finally {
    busy.value = false;
  }
}

const beforeUnload = (event) => {
  if (inProgress.value && dirty.value) {
    save();
    event.preventDefault();
  }
};

onMounted(() => {
  load();
  ticker = setInterval(tick, 250);
  window.addEventListener("beforeunload", beforeUnload);
});
onBeforeUnmount(() => {
  clearInterval(ticker);
  clearTimeout(saveTimer);
  save();
  window.removeEventListener("beforeunload", beforeUnload);
});

const lowTime = computed(() => remaining.value !== null && remaining.value <= (perQuestion.value ? 10 : 60));
const progress = computed(() => {
  const a = attempt.value;
  if (!a) return 0;
  return perQuestion.value ? a.cursor / a.total * 100 : answeredCount.value / Math.max(1, a.total) * 100;
});
const shown = computed(() => (inProgress.value ? [questions.value[current.value]].filter(Boolean) : questions.value));
</script>

<template>
  <div v-if="error" class="alert alert-error">{{ error }} <RouterLink to="/student">До завдань</RouterLink></div>
  <div v-else-if="!attempt" class="empty">Завантаження…</div>
  <template v-else>
    <div class="row" style="margin-bottom: 8px">
      <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/student')"><Icon name="back" :size="16" /> Завдання</button>
    </div>
    <h1>{{ title }}</h1>

    <!-- Проходження -->
    <template v-if="inProgress">
      <div class="quiz-head">
        <span v-if="remaining !== null" class="timer" :class="{ low: lowTime }" role="timer" aria-live="off"><Icon name="clock" :size="16" /> {{ duration(remaining) }}</span>
        <span class="small muted nowrap">
          <template v-if="perQuestion">Запитання {{ attempt.cursor + 1 }} з {{ attempt.total }}</template>
          <template v-else>Відповіли: {{ answeredCount }} з {{ attempt.total }}</template>
        </span>
        <div class="progress" aria-hidden="true"><i :style="{ width: `${progress}%` }" /></div>
        <button v-if="!perQuestion" class="btn btn-primary btn-sm" type="button" :disabled="busy" @click="submit(false)">Здати тест</button>
      </div>

      <div v-if="!perQuestion && questions.length > 1" class="qnav" aria-label="Перехід між запитаннями">
        <button v-for="(q, i) in questions" :key="q.id" type="button" :class="{ current: i === current, answered: isAnswered(q, answers[q.id]), 'q-right': q.locked && q.correct, 'q-wrong': q.locked && !q.correct }" :aria-label="`Запитання ${i + 1}${q.locked ? (q.correct ? ', правильно' : ', неправильно') : ''}`" @click="current = i">{{ i + 1 }}</button>
      </div>

      <template v-for="q in shown" :key="q.id">
        <!-- Перевірене запитання (миттєва перевірка) показуємо як розбір: зелений — правильно, червоний — ні. -->
        <QuestionView
          v-no-copy="attempt.protectText" :question="q" :number="perQuestion ? attempt.cursor + 1 : current + 1"
          :answer="answers[q.id] ?? []" :disabled="busy || checkingId === q.id" :review="Boolean(q.locked)" :attempt-id="attempt.id"
          @update:answer="onAnswer(q, $event)" @update:question="replaceQuestion"
        />
        <p v-if="q.locked" class="instant-result" :class="q.correct ? 'ok' : 'bad'" role="status">{{ q.correct ? "✓ Правильно!" : q.score > 0 ? "Частково правильно" : "✗ Неправильно" }}</p>
        <div v-else-if="q.instant && q.type !== 'single'" class="row" style="margin-top: 8px">
          <button class="btn" type="button" :disabled="busy || checkingId === q.id || !isAnswered(q, answers[q.id])" @click="checkNow(q)"><Icon name="check" :size="18" /> Перевірити відповідь</button>
          <span class="muted small">Після перевірки змінити відповідь не можна.</span>
        </div>
      </template>

      <div class="row between mt">
        <template v-if="perQuestion">
          <span class="muted small">Повернутися до попередніх запитань не можна.</span>
          <button class="btn btn-primary" type="button" :disabled="busy" @click="next(false)">{{ attempt.cursor + 1 >= attempt.total ? "Завершити" : "Далі" }} <Icon name="chevronRight" :size="18" /></button>
        </template>
        <template v-else>
          <button class="btn" type="button" :disabled="current === 0" @click="current -= 1"><Icon name="chevronLeft" :size="18" /> Назад</button>
          <button v-if="current < questions.length - 1" class="btn btn-primary" type="button" @click="current += 1">Далі <Icon name="chevronRight" :size="18" /></button>
          <button v-else class="btn btn-primary" type="button" :disabled="busy" @click="submit(false)">Здати тест</button>
        </template>
      </div>
      <EarlySubmit v-if="early" :answered="answeredCount" :total="questions.length" @close="early = false" @submit="early = false; submit(true)" />
      <p v-if="checking" class="alert alert-info small">{{ checking }}</p>
      <p v-if="dirty" class="muted small">Збереження…</p>
    </template>

    <!-- Результат -->
    <template v-else>
      <div class="card result-hero">
        <template v-if="attempt.mark !== undefined">
          <div class="big-mark" :class="markClass(attempt.mark)">{{ attempt.mark }}</div>
          <div>
            <p class="mb0" style="font-size: 1.2rem"><b>Оцінка: {{ attempt.mark }} з 12</b></p>
            <p class="mb0 muted">Бали: {{ attempt.score }} з {{ attempt.maxScore }} ({{ attempt.percent }}%)</p>
            <p class="mb0 muted small">Здано {{ dateTime(attempt.submittedAt) }}<template v-if="attempt.autoSubmitted"> · автоматично після завершення часу</template><template v-if="attempt.late"> · із запізненням</template></p>
          </div>
        </template>
        <div v-else>
          <p class="mb0" style="font-size: 1.2rem"><b>Тест здано</b></p>
          <p class="mb0 muted">Результат повідомить учитель. Здано {{ dateTime(attempt.submittedAt) }}.</p>
        </div>
      </div>
      <template v-if="reviewMode">
        <h2>Розбір відповідей</h2>
        <QuestionView v-for="(q, i) in questions" :key="q.id" v-no-copy="attempt.protectText" :question="q" :number="i + 1" :answer="answerOf(q)" review />
      </template>
      <!-- Кілька спроб: підсумкова оцінка й повторне проходження. -->
      <div v-if="attempt.retry && attempt.retry.max > 1" class="card retry-card">
        <p class="mb0">Спроба <b>{{ attempt.attempt }}</b> з {{ attempt.retry.max }}<template v-if="attempt.retry.left"> · залишилось {{ attempt.retry.left }}</template></p>
        <div v-if="attempt.retry.final && attempt.retry.final.count > 1" class="retry-final">
          <span>Підсумкова оцінка</span> <MarkBadge :mark="attempt.retry.final.mark" />
          <span class="muted small">{{ FINAL_MARK_SHORT[attempt.retry.final.mode] }} з {{ attempt.retry.final.count }}: {{ attempt.retry.marks.join(", ") }}<template v-if="attempt.retry.final.mode === 'average' && attempt.retry.final.exact !== attempt.retry.final.mark"> (= {{ String(attempt.retry.final.exact).replace(".", ",") }})</template></span>
        </div>
        <p v-else-if="!attempt.retry.left" class="mb0 muted small">Усі спроби використано.</p>
        <p v-else-if="!attempt.retry.canRetry" class="mb0 muted small">Термін здачі минув — нову спробу почати не можна.</p>
      </div>
      <div class="row mt">
        <button v-if="attempt.retry?.canRetry" class="btn btn-primary" type="button" :disabled="busy" @click="retry"><Icon name="refresh" :size="18" /> Пройти ще раз</button>
        <RouterLink class="btn" :class="{ 'btn-primary': !attempt.retry?.canRetry }" to="/student">До завдань</RouterLink>
      </div>
    </template>
  </template>
</template>

<style scoped>
.retry-card { display: grid; gap: 8px; margin-top: 12px; }
.retry-card p { margin: 0; }
.retry-final { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
</style>
