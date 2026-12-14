<script setup>
// Редагування «Коду для уроку»: кроки (кожен — повний стан файлів на цьому етапі), адресати, термін дії.
import { ref, computed, watch, onMounted } from "vue";
import { useRoute, useRouter, onBeforeRouteLeave } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { dateTime } from "../../format.js";
import { subject, SUBJECTS, subjectWith } from "../../lookups.js";
import { LANGS, DEFAULT_NAMES, langOf, addedLines, snippetUrl, qrSvg, copyText } from "../../snippets.js";
import { uaInfo, deviceIcon } from "../../ua.js";
import CodeEditor from "../../components/CodeEditor.vue";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";
import TargetPicker from "./TargetPicker.vue";

const route = useRoute();
const router = useRouter();
const isNew = computed(() => route.params.id === "new");
const form = ref(null);
const meta = ref(null); // code, views, id
const busy = ref(false);
const stepIndex = ref(0);
const fileIndex = ref(0);
const views = ref([]);
let saved = "";
const dirty = computed(() => form.value && JSON.stringify(form.value) !== saved);

const localDate = (value) => {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const in30 = () => localDate(Date.now() + 30 * 86400_000);

function blank() {
  return {
    title: "",
    description: "",
    subject: subject.value || subjectWith("code") || "",
    steps: [{ title: "", note: "", files: [] }],
    openSteps: 1,
    access: "all",
    targets: { classes: [], students: [] },
    expiresAt: in30(),
    active: true
  };
}

async function load() {
  stepIndex.value = 0;
  fileIndex.value = 0;
  if (isNew.value) {
    form.value = blank();
    meta.value = null;
    views.value = [];
  } else {
    try {
      const s = await api.get(`/api/admin/snippets/${route.params.id}`);
      form.value = {
        title: s.title,
        description: s.description,
        subject: s.subject,
        steps: s.steps.map((st) => ({ title: st.title, note: st.note, files: st.files.map((f) => ({ name: f.name, lang: f.lang, content: f.content })) })),
        openSteps: s.openSteps,
        access: s.access,
        targets: { classes: s.targets.classes.map((c) => ({ school: String(c.school), grade: c.grade, letter: c.letter || "" })), students: s.targets.students.map(String) },
        expiresAt: localDate(s.expiresAt),
        active: s.active
      };
      meta.value = { id: s.id, code: s.code, views: s.views, expiresAt: s.expiresAt };
      loadViews();
    } catch (e) {
      notifyError(e);
      router.replace("/admin/snippets");
      return;
    }
  }
  saved = JSON.stringify(form.value);
}
async function loadViews() {
  try { views.value = (await api.get(`/api/admin/snippets/${route.params.id}/views`)).items; } catch { views.value = []; }
}
onMounted(load);
// Після створення адреса змінюється з /new на /:id — перезавантажувати форму тоді не треба.
let justCreated = false;
watch(() => route.params.id, (id, old) => { if (id && id !== old && !justCreated) load(); justCreated = false; });

onBeforeRouteLeave(() => !dirty.value || window.confirm("Зміни не збережено. Вийти без збереження?"));

const step = computed(() => form.value?.steps[stepIndex.value]);
const file = computed(() => step.value?.files[fileIndex.value] || null);
const prevStep = computed(() => (stepIndex.value > 0 ? form.value.steps[stepIndex.value - 1] : null));
const fresh = computed(() => {
  if (!file.value || !prevStep.value) return [];
  const old = prevStep.value.files.find((f) => f.name === file.value.name);
  return old ? addedLines(old.content, file.value.content) : [];
});
watch(stepIndex, () => {
  const name = file.value?.name;
  const i = step.value?.files.findIndex((f) => f.name === name) ?? -1;
  fileIndex.value = Math.max(0, i);
});

// Кроки.
function addStep() {
  // Новий крок — копія попереднього: учитель лише дописує код, нові рядки підсвітяться учням.
  const last = form.value.steps[stepIndex.value];
  form.value.steps.splice(stepIndex.value + 1, 0, { title: "", note: "", files: last.files.map((f) => ({ ...f })) });
  stepIndex.value += 1;
}
function moveStep(dir) {
  const i = stepIndex.value;
  const j = i + dir;
  if (j < 0 || j >= form.value.steps.length) return;
  const steps = form.value.steps;
  [steps[i], steps[j]] = [steps[j], steps[i]];
  stepIndex.value = j;
}
function removeStep() {
  if (form.value.steps.length < 2) return;
  if (!window.confirm(`Видалити крок ${stepIndex.value + 1}?`)) return;
  form.value.steps.splice(stepIndex.value, 1);
  stepIndex.value = Math.min(stepIndex.value, form.value.steps.length - 1);
  form.value.openSteps = Math.min(form.value.openSteps, form.value.steps.length);
}

// Файли.
function uniqueName(name) {
  const names = new Set(step.value.files.map((f) => f.name.toLowerCase()));
  if (!names.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 2; ; i += 1) if (!names.has(`${base}${i}${ext}`.toLowerCase())) return `${base}${i}${ext}`;
}
function addFile(lang) {
  step.value.files.push({ name: uniqueName(DEFAULT_NAMES[lang]), lang, content: "" });
  fileIndex.value = step.value.files.length - 1;
}
function removeFile(i) {
  if (step.value.files[i].content && !window.confirm(`Видалити файл ${step.value.files[i].name} з цього кроку?`)) return;
  step.value.files.splice(i, 1);
  fileIndex.value = Math.max(0, Math.min(fileIndex.value, step.value.files.length - 1));
}
function renamed(f) {
  f.name = f.name.trim().replace(/[^\p{L}\p{N}_.\- ]+/gu, "_");
  const guess = langOf(f.name);
  if (guess !== "text" || !LANGS[f.lang]?.ext.includes(f.name.split(".").pop().toLowerCase())) f.lang = guess;
}
const upload = ref(null);
async function onUpload(e) {
  for (const f of e.target.files) {
    if (f.size > 400_000) { notify(`${f.name}: файл завеликий`, "error"); continue; }
    const content = await f.text();
    const name = f.name.replace(/[^\p{L}\p{N}_.\- ]+/gu, "_").slice(0, 100);
    const existing = step.value.files.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (existing) existing.content = content;
    else step.value.files.push({ name, lang: langOf(name), content });
  }
  fileIndex.value = step.value.files.length - 1;
  e.target.value = "";
}

// Збереження.
function payload() {
  const f = form.value;
  return { ...f, expiresAt: new Date(`${f.expiresAt}T23:59:59`).toISOString() };
}
async function save() {
  const f = form.value;
  if (!f.title.trim()) return notify("Вкажіть назву", "error");
  const empty = f.steps.findIndex((s) => !s.files.length);
  if (empty >= 0) {
    stepIndex.value = empty;
    return notify(`У кроці ${empty + 1} немає жодного файлу`, "error");
  }
  if (f.access === "targets" && !f.targets.classes.length && !f.targets.students.length) return notify("Оберіть класи або учнів", "error");
  busy.value = true;
  try {
    if (isNew.value) {
      const s = await api.post("/api/admin/snippets", payload());
      saved = JSON.stringify(form.value);
      meta.value = { id: s.id, code: s.code, views: 0, expiresAt: s.expiresAt };
      justCreated = true;
      await router.replace(`/admin/snippets/${s.id}`);
      notify(`Збережено. Код для учнів: ${s.code}`);
      showQr();
    } else {
      const s = await api.put(`/api/admin/snippets/${route.params.id}`, payload());
      form.value.openSteps = s.openSteps;
      meta.value.expiresAt = s.expiresAt;
      saved = JSON.stringify(form.value);
      notify("Збережено");
    }
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}

const qr = ref("");
async function showQr() { qr.value = await qrSvg(snippetUrl(meta.value.code)); }
async function copyLink() { if (await copyText(snippetUrl(meta.value.code))) notify("Посилання скопійовано"); }
const langOptions = Object.entries(LANGS);
const classLabelOf = (u) => (u?.grade ? `${u.grade}${u.classLetter ? `-${u.classLetter}` : ""}` : "");
</script>

<template>
  <div v-if="!form" class="empty">Завантаження…</div>
  <template v-else>
    <div class="row between">
      <div class="row">
        <RouterLink class="btn btn-ghost btn-sm" to="/admin/snippets"><Icon name="back" :size="16" /> Код для уроку</RouterLink>
        <h1 class="mb0">{{ isNew ? "Новий код" : form.title || "Без назви" }}</h1>
        <b v-if="meta" class="snippet-code" style="font-size: 1.4rem">{{ meta.code }}</b>
      </div>
      <div class="row">
        <template v-if="meta">
          <button class="btn" type="button" @click="showQr"><Icon name="eye" :size="18" /> QR для учнів</button>
          <button class="btn" type="button" title="Копіювати посилання" @click="copyLink"><Icon name="copy" :size="18" /> Посилання</button>
          <RouterLink class="btn" :to="`/c/${meta.code}`"><Icon name="play" :size="18" /> Перегляд</RouterLink>
        </template>
        <button class="btn btn-primary" type="button" :disabled="busy" @click="save"><Icon name="check" :size="18" /> Зберегти</button>
      </div>
    </div>

    <div class="grid grid-2 mt">
      <div class="card stack">
        <h3>Основне</h3>
        <label class="field"><span>Назва</span><input v-model="form.title" type="text" maxlength="200" required placeholder="Напр.: Сторінка-візитка, урок 5"></label>
        <label class="field"><span>Опис для учнів (необов’язково)</span><textarea v-model="form.description" rows="2" maxlength="5000" /></label>
        <label class="field"><span>Предмет</span><select v-model="form.subject"><option value="">—</option><option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option></select></label>
      </div>
      <div class="card stack">
        <h3>Доступ</h3>
        <div class="grid grid-2">
          <label class="field"><span>Діє до (включно)</span><input v-model="form.expiresAt" type="date" required>
            <p class="hint">За замовчуванням — 30 днів. <a href="#" @click.prevent="form.expiresAt = in30()">+30 днів від сьогодні</a></p></label>
          <label class="field"><span>Учні бачать кроків</span><input v-model.number="form.openSteps" type="number" min="1" :max="form.steps.length" inputmode="numeric">
            <p class="hint">з {{ form.steps.length }}. Решту можна відкрити під час уроку.</p></label>
        </div>
        <label class="check"><input v-model="form.active" type="checkbox"> Доступ відкрито</label>
        <div class="chips">
          <button type="button" class="chip" :aria-pressed="form.access === 'all'" @click="form.access = 'all'">Усім, хто увійшов і знає код</button>
          <button type="button" class="chip" :aria-pressed="form.access === 'targets'" @click="form.access = 'targets'">Лише обраним класам / учням</button>
        </div>
        <p class="hint">{{ form.access === "all" ? "Код бачить будь-хто з облікових записів сайту, кому ви його дали." : "Інші учні отримають «Цей код призначено іншому класу». Обраним класам код також з’явиться в розділі «Код»." }}</p>
      </div>
    </div>
    <div v-if="form.access === 'targets'" class="card mt">
      <h3>Кому</h3>
      <TargetPicker v-model="form.targets" />
    </div>

    <div class="card mt snippet-body">
      <div class="row between">
        <h3 class="mb0">Кроки уроку</h3>
        <p class="hint mb0">Кожен крок — повний код на цьому етапі. Учням підсвічуються рядки, яких не було в попередньому кроці.</p>
      </div>
      <div class="snippet-steps" role="tablist" aria-label="Кроки">
        <button v-for="(s, i) in form.steps" :key="i" type="button" role="tab" class="snippet-step" :class="{ active: i === stepIndex, closed: i >= form.openSteps }" :aria-selected="i === stepIndex" @click="stepIndex = i">
          <span class="snippet-step-n">{{ i + 1 }}</span> {{ s.title || `Крок ${i + 1}` }}<span v-if="i >= form.openSteps" title="Учні ще не бачать"> 🔒</span>
        </button>
        <button v-if="form.steps.length < 30" type="button" class="snippet-step" title="Новий крок — копія поточного" @click="addStep"><Icon name="plus" :size="16" /> Крок</button>
      </div>
      <template v-if="step">
        <div class="grid grid-2">
          <label class="field"><span>Назва кроку</span><input v-model="step.title" type="text" maxlength="200" :placeholder="`Крок ${stepIndex + 1}`"></label>
          <div class="row" style="align-items: flex-end; justify-content: flex-end">
            <button class="btn btn-sm" type="button" :disabled="stepIndex === 0" title="Перемістити ліворуч" @click="moveStep(-1)"><Icon name="chevronLeft" :size="16" /></button>
            <button class="btn btn-sm" type="button" :disabled="stepIndex === form.steps.length - 1" title="Перемістити праворуч" @click="moveStep(1)"><Icon name="chevronRight" :size="16" /></button>
            <button class="btn btn-sm btn-danger" type="button" :disabled="form.steps.length < 2" @click="removeStep"><Icon name="trash" :size="16" /> Видалити крок</button>
          </div>
        </div>
        <label class="field"><span>Пояснення до кроку (необов’язково)</span><textarea v-model="step.note" rows="2" maxlength="5000" placeholder="Що робимо на цьому кроці" /></label>

        <div class="row between snippet-files-bar">
          <div class="snippet-files" role="tablist" aria-label="Файли">
            <button v-for="(f, i) in step.files" :key="i" type="button" role="tab" class="snippet-file" :class="{ active: i === fileIndex }" :aria-selected="i === fileIndex" @click="fileIndex = i">{{ f.name || "без назви" }}</button>
          </div>
          <div class="row">
            <span class="muted small">Додати:</span>
            <button v-for="[key, l] in langOptions.filter(([k]) => k !== 'text')" :key="key" class="btn btn-sm" type="button" @click="addFile(key)"><Icon name="plus" :size="14" /> {{ l.title }}</button>
            <button class="btn btn-sm" type="button" title="Завантажити файли з комп’ютера" @click="upload.click()"><Icon name="upload" :size="16" /> Файли</button>
            <input ref="upload" type="file" multiple hidden accept=".html,.htm,.css,.js,.mjs,.py,.txt,.md,.json,.csv" @change="onUpload">
          </div>
        </div>
        <div v-if="!step.files.length" class="empty">Додайте файл (HTML, CSS, JavaScript, Python) або завантажте з комп’ютера.</div>
        <template v-else-if="file">
          <div class="row">
            <label class="field mb0" style="flex: 1 1 220px"><span>Назва файлу</span><input v-model="file.name" type="text" maxlength="100" spellcheck="false" @change="renamed(file)"></label>
            <label class="field mb0"><span>Мова</span><select v-model="file.lang"><option v-for="[key, l] in langOptions" :key="key" :value="key">{{ l.title }}</option></select></label>
            <button class="btn btn-sm btn-danger" type="button" style="align-self: flex-end" @click="removeFile(fileIndex)"><Icon name="trash" :size="16" /> Видалити файл</button>
          </div>
          <p v-if="fresh.length" class="hint mb0">Нових рядків порівняно з кроком {{ stepIndex }}: {{ fresh.length }} (підсвічено).</p>
          <CodeEditor :key="`${stepIndex}:${fileIndex}:${file.lang}`" v-model="file.content" :lang="file.lang" :added-lines="fresh" :min-lines="14" max-height="75vh" :label="file.name" />
        </template>
      </template>
    </div>

    <div v-if="meta" class="card mt">
      <div class="row between">
        <h3 class="mb0">Хто відкривав ({{ views.length }})</h3>
        <button class="btn btn-sm btn-ghost" type="button" @click="loadViews"><Icon name="refresh" :size="16" /> Оновити</button>
      </div>
      <p v-if="!views.length" class="muted">Ще ніхто з учнів не відкривав цей код.</p>
      <div v-else class="table-wrap">
        <table class="table responsive">
          <thead><tr><th>Учень</th><th>Разів</th><th>Перший раз</th><th>Останній</th><th>Пристрій</th></tr></thead>
          <tbody>
            <tr v-for="(v, i) in views" :key="i">
              <td data-label="Учень">{{ v.user?.name || "видалений" }} <span class="muted small">{{ classLabelOf(v.user) }}</span></td>
              <td data-label="Разів">{{ v.count }}</td>
              <td data-label="Перший раз" class="small">{{ dateTime(v.firstAt) }}</td>
              <td data-label="Останній" class="small">{{ dateTime(v.lastAt) }}</td>
              <td data-label="Пристрій" class="small" :title="`${v.ua}\n${v.ips.join(', ')}`">{{ deviceIcon(v.ua) }} {{ uaInfo(v.ua).label }} <span class="muted">{{ v.ips.join(", ") }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <Modal v-if="qr" :title="form.title" wide @close="qr = ''">
      <div class="snippet-qr">
        <div class="snippet-qr-img" v-html="qr" />
        <div>
          <p class="muted mb0">Відкрийте на сайті «Код для уроку» і введіть код</p>
          <p class="snippet-qr-code">{{ meta.code }}</p>
          <p class="muted mb0">або перейдіть за посиланням</p>
          <p class="snippet-qr-link">{{ snippetUrl(meta.code) }}</p>
        </div>
      </div>
    </Modal>
  </template>
</template>
