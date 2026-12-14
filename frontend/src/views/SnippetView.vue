<script setup>
// «Код для уроку»: учень відкриває код за посиланням /c/КОД і копіює те, що не встиг написати.
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import { useRoute } from "vue-router";
import { api } from "../api.js";
import { auth, notify } from "../store.js";
import { date } from "../format.js";
import { LANGS, addedLines, buildPreview, canPreview, downloadFile, downloadZip, copyText, snippetUrl, qrSvg } from "../snippets.js";
import { runPython, pythonStatus, pythonError, errorHint } from "../python/runner.js";
import CodeEditor from "../components/CodeEditor.vue";
import Modal from "../components/Modal.vue";
import Icon from "../components/Icon.vue";

const route = useRoute();
const data = ref(null);
const error = ref("");
const loading = ref(true);
const stepIndex = ref(0);
const fileIndex = ref(0);
const showNew = ref(true);
const teacher = computed(() => data.value?.teacher);
const home = computed(() => (auth.user?.role === "admin" ? "/admin/snippets" : "/student/code"));

async function load({ quiet = false } = {}) {
  try {
    const fresh = await api.get(`/api/snippets/${encodeURIComponent(route.params.code)}`);
    const before = data.value?.openSteps || 0;
    data.value = fresh;
    error.value = "";
    if (quiet && fresh.openSteps > before && !fresh.teacher) {
      notify(`Учитель відкрив крок ${fresh.openSteps}`);
      stepIndex.value = fresh.openSteps - 1;
    }
    if (stepIndex.value >= fresh.steps.length) stepIndex.value = Math.max(0, fresh.steps.length - 1);
  } catch (e) {
    if (!quiet || e.status !== 0) { error.value = e.message; if (!quiet) data.value = null; }
  } finally {
    loading.value = false;
  }
}

// Учитель відкриває кроки під час уроку — сторінка учня підтягує їх сама.
let timer = null;
onMounted(async () => {
  await load();
  if (data.value) {
    stepIndex.value = teacher.value ? 0 : Math.max(0, data.value.steps.length - 1);
    pickFile();
  }
  timer = setInterval(() => { if (!document.hidden && data.value && !teacher.value) load({ quiet: true }); }, 30000);
});
onBeforeUnmount(() => clearInterval(timer));
watch(() => route.params.code, () => { loading.value = true; stepIndex.value = 0; load(); });

const step = computed(() => data.value?.steps[stepIndex.value] || null);
const prevStep = computed(() => (stepIndex.value > 0 ? data.value.steps[stepIndex.value - 1] : null));
const file = computed(() => step.value?.files[fileIndex.value] || step.value?.files[0] || null);

// Що нового в кроці порівняно з попереднім.
const changes = computed(() => {
  if (!step.value) return [];
  return step.value.files.map((f) => {
    if (!prevStep.value) return { isNew: false, lines: [] };
    const old = prevStep.value.files.find((p) => p.name === f.name);
    if (!old) return { isNew: true, lines: [] };
    return { isNew: false, lines: addedLines(old.content, f.content) };
  });
});
// Новий крок — показуємо перший файл, у якому щось змінилося; інакше той самий файл, що й був.
function pickFile(name) {
  const changed = changes.value.findIndex((c) => c.isNew || c.lines.length);
  const same = step.value?.files.findIndex((f) => f.name === name) ?? -1;
  fileIndex.value = changed >= 0 ? changed : Math.max(0, same);
}
watch(stepIndex, (now, before) => {
  pickFile(data.value?.steps[before]?.files[fileIndex.value]?.name);
  consoleOut.value = null;
});
const currentChange = computed(() => changes.value[fileIndex.value] || { isNew: false, lines: [] });
const highlighted = computed(() => (showNew.value ? currentChange.value.lines : []));
const removedFiles = computed(() => (prevStep.value ? prevStep.value.files.filter((p) => !step.value.files.some((f) => f.name === p.name)).map((f) => f.name) : []));

async function copy(f) {
  if (await copyText(f.content)) notify(`Скопійовано ${f.name}`);
  else notify("Не вдалося скопіювати — виділіть код і натисніть Ctrl+C", "error");
}
async function copyNew(f) {
  const lines = f.content.split("\n");
  const text = currentChange.value.lines.map((n) => lines[n - 1]).join("\n");
  if (await copyText(text)) notify("Скопійовано нові рядки");
}
// Назва архіву латиницею: браузери не завжди зберігають кирилицю в назві завантаження.
const zip = () => downloadZip(step.value.files, `${data.value.code}-krok${stepIndex.value + 1}`);

// Перегляд сторінки (HTML/CSS/JS) у пісочниці.
const preview = ref(false);
const previewKey = ref(0);
const logs = ref([]);
const previewable = computed(() => step.value && canPreview(step.value.files));
const srcdoc = computed(() => (preview.value && step.value ? buildPreview(step.value.files) : ""));
const frame = ref(null);
function onMessage(e) {
  if (!frame.value || e.source !== frame.value.contentWindow || !e.data?.snippetConsole) return;
  logs.value.push({ level: String(e.data.level), text: String(e.data.text).slice(0, 2000) });
  if (logs.value.length > 200) logs.value.shift();
}
window.addEventListener("message", onMessage);
onBeforeUnmount(() => window.removeEventListener("message", onMessage));
watch([stepIndex, preview], () => { logs.value = []; });
function reloadPreview() { logs.value = []; previewKey.value += 1; }

// Запуск Python.
const stdin = ref("");
const showInput = ref(false);
const running = ref(false);
const consoleOut = ref(null);
async function run() {
  running.value = true;
  consoleOut.value = null;
  try {
    consoleOut.value = await runPython(file.value.content, stdin.value, { echo: true });
  } finally {
    running.value = false;
  }
}

// Учитель: відкрити кроки, QR-код для проєктора.
async function openUpTo(n) {
  try {
    const res = await api.patch(`/api/admin/snippets/${data.value.id}`, { openSteps: n });
    data.value.openSteps = res.openSteps;
    data.value.steps.forEach((s, i) => { s.open = i < res.openSteps; });
    notify(`Учні бачать кроків: ${res.openSteps}`);
  } catch (e) {
    notify(e.message, "error");
  }
}
const qr = ref("");
async function showQr() { qr.value = await qrSvg(snippetUrl(data.value.code)); }
const link = computed(() => (data.value ? snippetUrl(data.value.code) : ""));
const langTitle = (lang) => LANGS[lang]?.title || lang;
</script>

<template>
  <header class="topbar">
    <RouterLink :to="home" class="brand"><img src="/favicon.svg" alt=""><span>Код для уроку</span></RouterLink>
    <nav><a v-if="data" class="active">{{ data.code }}</a></nav>
    <RouterLink :to="home" class="btn btn-light btn-sm"><Icon name="back" :size="16" /> {{ teacher ? "До списку" : "Мої коди" }}</RouterLink>
  </header>
  <main class="page page-wide snippet-page">
    <p v-if="loading" class="muted">Завантаження…</p>
    <div v-else-if="!data" class="card">
      <p class="alert alert-error">{{ error }}</p>
      <RouterLink :to="home" class="btn">{{ auth.user?.role === "admin" ? "До списку" : "Ввести інший код" }}</RouterLink>
    </div>
    <template v-else>
      <div class="card snippet-head">
        <div class="row between">
          <div>
            <h1>{{ data.title }}</h1>
            <p class="muted small mb0">Код <b class="snippet-code">{{ data.code }}</b> · діє до {{ date(data.expiresAt) }}<template v-if="!teacher && data.totalSteps > data.openSteps"> · відкрито кроків: {{ data.openSteps }} з {{ data.totalSteps }}</template></p>
          </div>
          <div v-if="teacher" class="row">
            <button class="btn btn-sm" type="button" @click="showQr"><Icon name="eye" :size="16" /> QR і посилання</button>
            <RouterLink :to="`/admin/snippets/${data.id}`" class="btn btn-sm"><Icon name="edit" :size="16" /> Редагувати</RouterLink>
          </div>
        </div>
        <p v-if="data.description" class="pre-line snippet-desc">{{ data.description }}</p>
        <p v-if="error" class="alert alert-warn small">{{ error }}</p>
      </div>

      <div v-if="data.steps.length > 1 || teacher" class="snippet-steps" role="tablist" aria-label="Кроки">
        <button v-for="(s, i) in data.steps" :key="i" type="button" role="tab" class="snippet-step" :class="{ active: i === stepIndex, closed: !s.open }" :aria-selected="i === stepIndex" @click="stepIndex = i">
          <span class="snippet-step-n">{{ i + 1 }}</span> {{ s.title || `Крок ${i + 1}` }}<span v-if="!s.open" title="Учні ще не бачать цей крок"> 🔒</span>
        </button>
      </div>

      <div v-if="teacher && step" class="alert alert-info small snippet-teacher row between">
        <span v-if="step.open">Учні бачать цей крок. Відкрито кроків: {{ data.openSteps }} з {{ data.totalSteps }}.</span>
        <span v-else>Учні ще не бачать цей крок.</span>
        <span class="row">
          <button v-if="!step.open" class="btn btn-sm btn-primary" type="button" @click="openUpTo(stepIndex + 1)"><Icon name="eye" :size="16" /> Відкрити учням до цього кроку</button>
          <button v-if="data.openSteps > 1 && step.open" class="btn btn-sm" type="button" @click="openUpTo(stepIndex === data.openSteps - 1 ? stepIndex : stepIndex + 1)">{{ stepIndex === data.openSteps - 1 ? "Закрити цей крок" : "Закрити наступні кроки" }}</button>
        </span>
      </div>

      <div v-if="step" class="card snippet-body">
        <p v-if="step.note" class="pre-line snippet-note">{{ step.note }}</p>
        <div class="row between snippet-files-bar">
          <div class="snippet-files" role="tablist" aria-label="Файли">
            <button v-for="(f, i) in step.files" :key="f.name" type="button" role="tab" class="snippet-file" :class="{ active: i === fileIndex }" :aria-selected="i === fileIndex" @click="fileIndex = i; consoleOut = null">
              {{ f.name }}
              <span v-if="changes[i]?.isNew" class="badge badge-ok">новий</span>
              <span v-else-if="changes[i]?.lines.length" class="badge badge-progress">+{{ changes[i].lines.length }}</span>
            </button>
          </div>
          <div class="row">
            <label v-if="prevStep" class="check small"><input v-model="showNew" type="checkbox"> підсвічувати нові рядки</label>
            <button v-if="step.files.length > 1" class="btn btn-sm" type="button" @click="zip"><Icon name="download" :size="16" /> Усі файли (ZIP)</button>
          </div>
        </div>
        <p v-if="removedFiles.length" class="muted small">У цьому кроці більше немає: {{ removedFiles.join(", ") }}</p>

        <template v-if="file">
          <div class="row between snippet-file-bar">
            <span class="muted small">{{ langTitle(file.lang) }} · {{ file.content.split("\n").length }} рядк.<template v-if="currentChange.lines.length && showNew"> · нові рядки підсвічено зеленим</template></span>
            <span class="row">
              <button class="btn btn-sm btn-primary" type="button" @click="copy(file)"><Icon name="copy" :size="16" /> Копіювати весь файл</button>
              <button v-if="currentChange.lines.length" class="btn btn-sm" type="button" title="Лише підсвічені рядки" @click="copyNew(file)"><Icon name="copy" :size="16" /> Лише нові рядки</button>
              <button class="btn btn-sm" type="button" @click="downloadFile(file)"><Icon name="download" :size="16" /> Завантажити</button>
            </span>
          </div>
          <CodeEditor :key="`${stepIndex}:${file.name}`" :model-value="file.content" readonly :lang="file.lang" :added-lines="highlighted" :min-lines="6" max-height="70vh" :label="file.name" />

          <div v-if="file.lang === 'python'" class="program snippet-run">
            <div class="row program-actions">
              <button class="btn btn-sm" type="button" :disabled="running" @click="run"><Icon name="play" :size="16" /> {{ running ? "Виконується…" : "Запустити" }}</button>
              <button class="btn btn-sm btn-ghost" type="button" :aria-expanded="showInput" @click="showInput = !showInput">Вхідні дані {{ showInput ? "▴" : "▾" }}</button>
              <span v-if="pythonStatus === 'loading'" class="muted small"><span class="spinner" /> Завантажую Python…</span>
              <span v-else-if="pythonStatus === 'failed'" class="error-text small">Python не завантажився: {{ pythonError }}</span>
            </div>
            <label v-if="showInput" class="field">
              <span class="small muted">Кожне значення для input() з нового рядка</span>
              <textarea v-model="stdin" class="code" rows="3" spellcheck="false" autocapitalize="off" />
            </label>
            <div v-if="consoleOut" class="console" role="status">
              <pre v-if="consoleOut.stdout">{{ consoleOut.stdout }}</pre>
              <pre v-if="consoleOut.stderr" class="console-err">{{ consoleOut.stderr }}</pre>
              <template v-if="consoleOut.error">
                <pre class="console-err">{{ consoleOut.error }}</pre>
                <p v-if="errorHint(consoleOut.errorName)" class="console-hint">💡 {{ errorHint(consoleOut.errorName) }}</p>
              </template>
              <p v-if="!consoleOut.stdout && !consoleOut.error && !consoleOut.stderr" class="muted small mb0">Програма нічого не вивела.</p>
            </div>
          </div>
        </template>

        <div v-if="previewable" class="snippet-preview">
          <div class="row between">
            <button class="btn btn-sm" type="button" :aria-expanded="preview" @click="preview = !preview"><Icon name="eye" :size="16" /> {{ preview ? "Сховати сторінку" : "Як виглядає сторінка" }}</button>
            <button v-if="preview" class="btn btn-sm btn-ghost" type="button" @click="reloadPreview"><Icon name="refresh" :size="16" /> Оновити</button>
          </div>
          <template v-if="preview">
            <iframe :key="previewKey" ref="frame" class="snippet-frame" title="Перегляд сторінки" sandbox="allow-scripts allow-modals" :srcdoc="srcdoc" />
            <div v-if="logs.length" class="console snippet-console" aria-label="Консоль">
              <pre v-for="(l, i) in logs" :key="i" :class="{ 'console-err': l.level === 'error', 'console-warn': l.level === 'warn' }">{{ l.text }}</pre>
            </div>
          </template>
        </div>
      </div>
    </template>

    <Modal v-if="qr" title="Код для учнів" wide @close="qr = ''">
      <div class="snippet-qr">
        <div class="snippet-qr-img" v-html="qr" />
        <div>
          <p class="muted mb0">Відкрийте на сайті «Код для уроку» і введіть код</p>
          <p class="snippet-qr-code">{{ data.code }}</p>
          <p class="muted mb0">або перейдіть за посиланням</p>
          <p class="snippet-qr-link">{{ link }}</p>
        </div>
      </div>
    </Modal>
  </main>
</template>
