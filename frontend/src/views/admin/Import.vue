<script setup>
import { QUESTION_TYPES } from "../../questionTypes.js";
import { ref, computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, SUBJECTS, defaultSubject, loadTopics, topicsFor, topicTitle } from "../../lookups.js";
import { importSchema, importExample } from "../../questionSchema.js";
import JsonEditor from "../../components/JsonEditor.vue";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const text = ref(localStorage.getItem("importDraft") || "");
const editorErrors = ref([]);
const serverError = ref("");
const preview = ref(null);
const options = ref({ subject: defaultSubject(), topic: null, grade: null, testTitle: "" });
const busy = ref(false);
const fileInput = ref(null);
onMounted(() => loadTopics().catch(notifyError));

const parsed = computed(() => {
  if (!text.value.trim()) return { error: "Порожньо" };
  try {
    return { data: JSON.parse(text.value) };
  } catch (e) {
    return { error: `Помилка JSON: ${e.message}` };
  }
});

function onText(value) {
  text.value = value;
  preview.value = null;
  serverError.value = "";
  try { localStorage.setItem("importDraft", value); } catch { /* немає місця */ }
}

function loadExample() {
  if (text.value.trim() && !window.confirm("Замінити поточний вміст прикладом?")) return;
  onText(JSON.stringify(importExample, null, 2));
}

async function onFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) return notifyError(new Error("Файл завеликий (макс. 10 МБ)"));
  onText(await file.text());
}

async function send(dryRun) {
  serverError.value = "";
  if (parsed.value.error) return (serverError.value = parsed.value.error);
  busy.value = true;
  try {
    const res = await api.post("/api/admin/questions/import", {
      data: parsed.value.data,
      dryRun,
      subject: options.value.subject,
      topic: options.value.topic,
      grade: options.value.grade,
      testTitle: options.value.testTitle || undefined
    });
    if (dryRun) preview.value = res;
    else {
      notify(`Імпортовано запитань: ${res.count}`);
      localStorage.removeItem("importDraft");
      if (res.test) router.push(`/admin/tests/${res.test._id}`);
      else router.push("/admin/questions");
    }
  } catch (e) {
    serverError.value = e.message;
  } finally {
    busy.value = false;
  }
}

function format() {
  if (!parsed.value.error) onText(JSON.stringify(parsed.value.data, null, 2));
}
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Імпорт запитань із JSON</h1>
    <div class="row">
      <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="onFile">
      <button class="btn" type="button" @click="fileInput.click()"><Icon name="upload" :size="18" /> Відкрити файл</button>
      <button class="btn" type="button" @click="loadExample"><Icon name="code" :size="18" /> Приклад</button>
      <button class="btn" type="button" :disabled="!!parsed.error" @click="format">Форматувати</button>
    </div>
  </div>
  <p class="muted">Вставте JSON або відкрийте файл. Редактор підсвічує помилки формату; перед імпортом натисніть «Перевірити».</p>

  <div class="outline-layout">
    <div class="stack">
      <JsonEditor :model-value="text" :schema="importSchema" @update:model-value="onText" @errors="editorErrors = $event" />
      <div v-if="editorErrors.length" class="alert alert-warn small">
        <b>Редактор знайшов проблеми ({{ editorErrors.length }}):</b>
        <ul style="margin: 4px 0 0; padding-left: 18px"><li v-for="(e, i) in editorErrors.slice(0, 8)" :key="i">{{ e }}</li></ul>
      </div>
      <div v-if="serverError" class="alert alert-error">{{ serverError }}</div>
      <div v-if="preview" class="card">
        <h3>Перевірка пройдена: {{ preview.count }} запитань</h3>
        <div v-for="(q, i) in preview.preview.slice(0, 30)" :key="i" class="q-preview" style="padding: 8px 0; border-top: 1px solid var(--line)">
          <b>{{ i + 1 }}. {{ q.text }}</b>
          <pre v-if="q.code" class="code-block small-code">{{ q.code }}</pre>
          <div v-if="q.type === 'scratch'" class="opts"><span v-for="(r, k) in q.requirements" :key="k">• {{ r.check }}{{ r.min ? ` ≥ ${r.min}` : "" }}{{ r.value ? ` (${r.value})` : "" }}</span></div>
          <div v-else-if="q.type === 'program'" class="opts"><span v-for="(t, k) in q.tests" :key="k" class="mono">{{ t.hidden ? "🔒 " : "" }}{{ (t.input || "—").replace(/\n/g, " ⏎ ") }} → {{ t.output.replace(/\n/g, " ⏎ ") }}</span></div>
          <div v-else-if="q.type === 'text'" class="opts"><span class="ok">✓ {{ q.accepted.join(" / ") }}</span></div>
          <div v-else class="opts"><span v-for="(o, k) in q.options" :key="k" :class="{ ok: o.correct, mono: q.mono }">{{ o.correct ? "✓" : q.type === "order" ? `${k + 1}.` : "•" }} {{ o.text || (o.image ? "[зображення]" : "(зайве)") }}{{ o.match ? ` → ${o.match}` : "" }}</span></div>
          <div class="muted small">{{ QUESTION_TYPES[q.type] }}<template v-if="q.topicTitle"> · тема: {{ q.topicTitle }}</template></div>
        </div>
        <p v-if="preview.count > 30" class="muted small">…і ще {{ preview.count - 30 }}</p>
      </div>
    </div>

    <aside class="stack">
      <div class="card stack">
        <h3>Параметри імпорту</h3>
        <label class="field"><span>Предмет</span>
          <select v-model="options.subject" @change="options.topic = null"><option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option></select>
        </label>
        <label class="field"><span>Тема (якщо не вказана у файлі)</span>
          <select v-model="options.topic"><option :value="null">з файлу / без теми</option><option v-for="t in topicsFor(options.subject)" :key="t._id" :value="t._id">{{ topicTitle(t) }}</option></select>
        </label>
        <label class="field"><span>Клас (якщо не вказаний у файлі)</span>
          <select v-model="options.grade"><option :value="null">з файлу</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select>
        </label>
        <label class="field"><span>Одразу створити тест з назвою</span><input v-model="options.testTitle" type="text" placeholder="необов’язково" maxlength="200"></label>
        <button class="btn btn-block" type="button" :disabled="busy || !text.trim()" @click="send(true)"><Icon name="check" :size="18" /> Перевірити</button>
        <button class="btn btn-primary btn-block" type="button" :disabled="busy || !preview" @click="send(false)"><Icon name="upload" :size="18" /> Імпортувати</button>
      </div>
      <div class="card small">
        <h3>Формат</h3>
        <p>Масив запитань або об’єкт <code>{ "topic", "grade", "questions": [...] }</code>.</p>
        <p>Варіанти — рядки або об’єкти <code>{ "text", "image", "correct" }</code>. Правильні відповіді можна вказати полем <code>"answer": 0</code> або <code>"answers": [0, 2]</code> (нумерація з нуля).</p>
        <p>Тип визначається автоматично: кілька правильних → <code>multiple</code>.</p>
        <p><b>Програма на Python:</b> <code>"type": "program", "starter": "n = int(input())", "solution": "…", "tests": [{ "input": "5", "output": "25" }, { "input": "-3", "output": "9", "hidden": true }]</code> — код учня запускається в браузері на тестах, бал — частка пройдених.</p>
        <p><b>Проєкт Scratch:</b> <code>"type": "scratch", "requirements": ["greenflag", "loop", { "check": "sprites", "min": 2 }]</code> — учень завантажує файл .sb3, вимоги перевіряються автоматично. Перелік вимог — у формі запитання.</p>
        <p><b>Ввести відповідь:</b> <code>"type": "text", "accepted": ["8", "вісім"]</code> або просто <code>"answer": "8"</code>.</p>
        <p><b>Упорядкування:</b> <code>"type": "order"</code>, варіанти — у правильному порядку.</p>
        <p><b>Відповідність:</b> <code>"pairs": [["Україна", "Київ"], …]</code>, зайві — <code>"extra": ["Прага"]</code>.</p>
        <p class="mb0"><b>Код:</b> <code>"code": "print(2 ** 3)"</code>; <code>"mono": true</code> — варіанти моноширинним шрифтом.</p>
      </div>
    </aside>
  </div>
</template>
