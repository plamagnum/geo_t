<script setup>
// Завдання «Програма на Python»: редактор, запуск із власними вхідними даними, перевірка тестами.
// answer — { code, passed }: passed — результати тестів для цього коду або null (код змінено після перевірки).
import { ref, computed, onMounted } from "vue";
import CodeEditor from "./CodeEditor.vue";
import Icon from "./Icon.vue";
import { runPython, runTests, preloadPython, pythonStatus, pythonError, errorHint, normalizeOutput } from "../python/runner.js";

const props = defineProps({
  question: { type: Object, required: true },
  answer: { type: Object, default: null },
  disabled: { type: Boolean, default: false },
  review: { type: Boolean, default: false },
  // Розбір для вчителя: видно приховані тести й еталонний розв'язок, можна перевірити ще раз.
  teacher: { type: Boolean, default: false }
});
const emit = defineEmits(["update:answer", "recheck"]);

const tests = computed(() => props.question.tests || []);
const code = computed(() => props.answer?.code ?? props.question.starter ?? "");
const stored = computed(() => props.answer?.passed || null);
const editable = computed(() => !props.review && !props.disabled);

const firstOpen = tests.value.find((t) => !t.hidden);
const stdin = ref(firstOpen?.input || "");
const showInput = ref(Boolean(firstOpen?.input) || /input\s*\(/.test(code.value));
const consoleOut = ref(null);
const results = ref(null); // детальні результати останньої перевірки в цьому браузері
const checkedCode = ref(null);
const running = ref("");
const progress = ref(0);

onMounted(() => { preloadPython().catch(() => {}); });

function setCode(text) {
  if (!editable.value) return;
  emit("update:answer", { code: text, passed: text === checkedCode.value && results.value ? results.value.map((r) => r.passed) : null });
}
function reset() {
  if (code.value !== props.question.starter && !window.confirm("Повернути початковий код? Ваш код буде втрачено.")) return;
  setCode(props.question.starter || "");
}

const errorLineOf = (text) => {
  const all = [...String(text || "").matchAll(/File "main\.py", line (\d+)/g)];
  return all.length ? Number(all.at(-1)[1]) : 0;
};
const errorLine = computed(() => errorLineOf(consoleOut.value?.error));

async function run() {
  running.value = "run";
  consoleOut.value = null;
  try {
    consoleOut.value = await runPython(code.value, stdin.value, { echo: true });
  } catch (e) {
    consoleOut.value = { stdout: "", error: `Не вдалося запустити Python: ${e.message}`, errorName: "" };
  } finally {
    running.value = "";
  }
}

async function check() {
  running.value = "tests";
  progress.value = 0;
  const snapshot = code.value;
  try {
    const res = await runTests(snapshot, tests.value, (n) => { progress.value = n; });
    return res;
  } catch (e) {
    consoleOut.value = { stdout: "", error: `Не вдалося запустити Python: ${e.message}`, errorName: "" };
    return null;
  } finally {
    running.value = "";
  }
}

async function checkMine() {
  const snapshot = code.value;
  const res = await check();
  if (!res) return;
  results.value = res;
  checkedCode.value = snapshot;
  if (editable.value && snapshot === code.value) emit("update:answer", { code: snapshot, passed: res.map((r) => r.passed) });
}

// Вчитель: перезапуск тестів на коді учня.
const recheck = ref(null);
async function recheckStudent() {
  const res = await check();
  if (!res) return;
  results.value = res;
  const now = res.map((r) => r.passed);
  recheck.value = { passed: now, same: JSON.stringify(now) === JSON.stringify(stored.value || []) };
}
const countOf = (list) => (list || []).filter(Boolean).length;

const stale = computed(() => !props.review && results.value && checkedCode.value !== code.value);
const statusOf = (i) => {
  const r = results.value && !stale.value ? results.value[i] : null;
  if (r) return r.passed;
  if (stored.value) return stored.value[i] === true;
  return null;
};
const shownPassed = computed(() => (results.value && !stale.value ? results.value.map((r) => r.passed) : stored.value));
const canSeeTest = (t) => !t.hidden || props.teacher;
const busy = computed(() => Boolean(running.value));
</script>

<template>
  <div class="program">
    <div class="row between program-bar">
      <span class="label mb0">{{ teacher ? "Програма учня" : review ? "Ваша програма" : "Ваша програма (Python)" }}</span>
      <span v-if="pythonStatus === 'loading'" class="muted small"><span class="spinner" /> Завантажую Python…</span>
      <span v-else-if="pythonStatus === 'failed'" class="error-text small">Python не завантажився: {{ pythonError }}</span>
    </div>
    <CodeEditor :model-value="code" :readonly="!editable" :error-line="errorLine" :min-lines="review ? 3 : 8" label="Код програми на Python" @update:model-value="setCode" />

    <div class="row program-actions">
      <button class="btn btn-sm" type="button" :disabled="busy" @click="run"><Icon name="play" :size="16" /> {{ running === "run" ? "Виконується…" : "Запустити" }}</button>
      <button v-if="!teacher && tests.length" class="btn btn-sm btn-primary" type="button" :disabled="busy" @click="checkMine"><Icon name="check" :size="16" /> {{ running === "tests" ? `Перевірка ${progress}/${tests.length}…` : "Перевірити" }}</button>
      <button v-if="teacher && tests.length" class="btn btn-sm btn-primary" type="button" :disabled="busy" @click="recheckStudent"><Icon name="refresh" :size="16" /> {{ running === "tests" ? `Перевірка ${progress}/${tests.length}…` : "Перевірити ще раз" }}</button>
      <button v-if="editable && question.starter !== undefined" class="btn btn-sm btn-ghost" type="button" :disabled="busy || code === question.starter" @click="reset">Початковий код</button>
      <button class="btn btn-sm btn-ghost" type="button" :aria-expanded="showInput" @click="showInput = !showInput">Вхідні дані {{ showInput ? "▴" : "▾" }}</button>
    </div>

    <label v-if="showInput" class="field">
      <span class="small muted">Вхідні дані для «Запустити» — кожне значення для input() з нового рядка</span>
      <textarea v-model="stdin" class="code" rows="3" spellcheck="false" autocapitalize="off" />
    </label>

    <div v-if="consoleOut" class="console" role="status">
      <pre v-if="consoleOut.stdout" class="console-out">{{ consoleOut.stdout }}</pre>
      <pre v-if="consoleOut.stderr" class="console-err">{{ consoleOut.stderr }}</pre>
      <template v-if="consoleOut.error">
        <pre class="console-err">{{ consoleOut.error }}</pre>
        <p v-if="errorHint(consoleOut.errorName)" class="console-hint">💡 {{ errorHint(consoleOut.errorName) }}<template v-if="errorLine"> (рядок {{ errorLine }})</template></p>
      </template>
      <p v-if="!consoleOut.stdout && !consoleOut.error && !consoleOut.stderr" class="muted small mb0">Програма нічого не вивела.</p>
      <p v-if="consoleOut.ms !== undefined && !consoleOut.timeout" class="muted small mb0">Виконано за {{ consoleOut.ms }} мс</p>
    </div>

    <div v-if="tests.length" class="program-tests">
      <div class="row between">
        <span class="label mb0">Тести</span>
        <span v-if="shownPassed" class="small"><b>Пройдено {{ countOf(shownPassed) }} з {{ tests.length }}</b></span>
      </div>
      <p v-if="stale" class="alert alert-warn small">Код змінено після перевірки — натисніть «Перевірити» ще раз, щоб результат зарахувався.</p>
      <p v-else-if="!review && !shownPassed" class="muted small">Натисніть «Перевірити»: програму буде запущено на всіх тестах. Бал — за кількість пройдених.</p>
      <div v-for="(t, i) in tests" :key="i" class="test-case" :class="{ ok: statusOf(i) === true, bad: statusOf(i) === false }">
        <div class="row between">
          <span><b>Тест {{ i + 1 }}</b><span v-if="t.hidden" class="muted small"> · прихований</span></span>
          <span v-if="statusOf(i) === true" class="badge badge-ok">пройдено</span>
          <span v-else-if="statusOf(i) === false" class="badge badge-bad">не пройдено</span>
        </div>
        <div v-if="canSeeTest(t)" class="test-io">
          <div><span class="muted small">Вхідні дані</span><pre>{{ t.input || "—" }}</pre></div>
          <div><span class="muted small">Очікуваний вивід</span><pre>{{ normalizeOutput(t.output) || "—" }}</pre></div>
          <div v-if="results && !stale && results[i]">
            <span class="muted small">Вивід програми</span>
            <pre :class="{ 'console-err': !results[i].passed }">{{ results[i].error ? (results[i].timeout ? results[i].error : results[i].error.split("\n").at(-1)) : (normalizeOutput(results[i].stdout) || "— нічого —") }}</pre>
          </div>
        </div>
        <p v-else-if="results && !stale && results[i] && !results[i].passed && results[i].error" class="small error-text mb0">{{ results[i].timeout ? "Перевищено час" : results[i].error.split("\n").at(-1) }}</p>
      </div>
    </div>

    <template v-if="teacher">
      <div v-if="recheck" class="alert small" :class="recheck.same ? 'alert-ok' : 'alert-warn'">
        <template v-if="recheck.same">Перевірка у вашому браузері підтвердила результат: {{ countOf(recheck.passed) }} з {{ tests.length }}.</template>
        <template v-else>
          Результат відрізняється від збереженого: було {{ countOf(stored) }} з {{ tests.length }}, зараз {{ countOf(recheck.passed) }} з {{ tests.length }}.
          <button class="btn btn-sm mt" type="button" @click="emit('recheck', recheck.passed); recheck = null">Зарахувати нові результати</button>
        </template>
      </div>
      <details v-if="question.solution" class="code-details">
        <summary>Еталонний розв'язок</summary>
        <pre class="code-block"><code>{{ question.solution }}</code></pre>
      </details>
    </template>
  </div>
</template>
