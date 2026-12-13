<script setup>
import { computed, ref, defineAsyncComponent, onMounted } from "vue";
import { api } from "../api.js";
import { requirementCatalog, loadRequirementCatalog, catalogEntry, REQUIREMENT_PRESETS, playerUrl } from "../scratch.js";
import ImageInput from "./ImageInput.vue";
import Icon from "./Icon.vue";
import { GRADES, SUBJECTS, topicsFor, topicTitle, hasFeature, subjectWith } from "../lookups.js";
import { QUESTION_TYPES } from "../questionTypes.js";
const CodeEditor = defineAsyncComponent(() => import("./CodeEditor.vue"));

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
  if (type === "scratch") {
    if (!q.value.requirements?.length) q.value.requirements = [{ check: "greenflag", min: null, value: "" }, { check: "loop", min: null, value: "" }];
    if (!hasFeature(q.value.subject, "code") && subjectWith("code")) q.value.subject = subjectWith("code");
    loadRequirementCatalog().catch(() => {});
    return;
  }
  if (type === "program") {
    if (!q.value.tests?.length) q.value.tests = [blankTest(), blankTest()];
    if (!hasFeature(q.value.subject, "code") && subjectWith("code")) q.value.subject = subjectWith("code");
    return;
  }
  if (type === "match" && prev !== "match") q.value.options.forEach((o) => { o._extra = false; });
  while (type !== "text" && q.value.options.length < 2) q.value.options.push(blankOption());
  // Для впорядкування й коду зручний моноширинний шрифт.
  if (type === "order" && hasFeature(q.value.subject, "code")) q.value.mono = true;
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

// --- Scratch: вимоги, заготовка, перевірка на прикладі.
onMounted(() => { if (q.value.type === "scratch") loadRequirementCatalog().catch(() => {}); });
const countKinds = computed(() => requirementCatalog.value.filter((r) => r.kind === "count"));
const usageKinds = computed(() => requirementCatalog.value.filter((r) => r.kind !== "count"));
const addRequirement = (check = "condition", min = null) => {
  if (q.value.requirements.some((r) => r.check === check && check !== "opcode")) return;
  q.value.requirements.push({ check, min, value: "" });
};
const addPreset = (preset) => preset.items.forEach((r) => addRequirement(r.check, r.min ?? null));
const removeRequirement = (i) => q.value.requirements.splice(i, 1);
const starterBusy = ref(false);
const scratchError = ref("");
async function uploadStarter(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  starterBusy.value = true;
  scratchError.value = "";
  try {
    const form = new FormData();
    form.append("file", file);
    q.value.starterFile = (await api.post("/api/admin/scratch/upload", form)).url;
  } catch (e) { scratchError.value = e.message; } finally { starterBusy.value = false; }
}
const sample = ref(null);
async function analyzeSample(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  scratchError.value = "";
  try {
    const form = new FormData();
    form.append("file", file);
    form.append("requirements", JSON.stringify(q.value.requirements.map(cleanRequirement)));
    sample.value = { name: file.name, ...(await api.post("/api/admin/scratch/analyze", form)) };
  } catch (e) { scratchError.value = e.message; sample.value = null; }
}

// --- Програма: тести й автозаповнення очікуваного виводу еталонним розв'язком.
const blankTest = () => ({ input: "", output: "", hidden: false });
const addTest = () => q.value.tests.push(blankTest());
const removeTest = (i) => q.value.tests.splice(i, 1);
const filling = ref("");
const fillReport = ref(null);
async function fillOutputs() {
  const { runPython, TEST_TIMEOUT } = await import("../python/runner.js");
  filling.value = "Завантажую Python…";
  const errors = [];
  for (const [i, t] of q.value.tests.entries()) {
    filling.value = `Тест ${i + 1} з ${q.value.tests.length}…`;
    const r = await runPython(q.value.solution, t.input, { timeout: TEST_TIMEOUT });
    if (r.error) errors.push(`Тест ${i + 1}: ${r.error.split("\n").at(-1)}`);
    else t.output = r.stdout.replace(/\s+$/, "");
  }
  filling.value = "";
  fillReport.value = errors.length ? { ok: false, text: errors.join("\n") } : { ok: true, text: `Очікуваний вивід заповнено для ${q.value.tests.length} тестів.` };
}
const removeAccepted = (i) => q.value.accepted.splice(i, 1);
</script>

<script>
import { defaultSubject } from "../lookups.js";

export function blankQuestion(extra = {}) {
  const option = (correct = false) => ({ text: "", image: "", correct, match: "" });
  return {
    subject: defaultSubject(), text: "", image: "", code: "", mono: false, type: "single",
    options: [option(true), option(), option(), option()], accepted: [""], caseSensitive: false,
    starter: "", solution: "", tests: [], starterFile: "", requirements: [],
    explanation: "", points: 1, topic: null, grade: null, ...extra
  };
}

// Запитання з сервера → форма (позначаємо зайві відповіді відповідності).
export function questionToForm(q) {
  return {
    _id: q._id, subject: q.subject || "geography", text: q.text, image: q.image || "", code: q.code || "", mono: Boolean(q.mono),
    type: q.type, caseSensitive: Boolean(q.caseSensitive), accepted: q.accepted?.length ? [...q.accepted] : [""],
    starter: q.starter || "", solution: q.solution || "", tests: (q.tests || []).map((t) => ({ input: t.input || "", output: t.output || "", hidden: Boolean(t.hidden) })),
    starterFile: q.starterFile || "", requirements: (q.requirements || []).map((r) => ({ check: r.check, min: r.min ?? null, value: r.value || "" })),
    options: (q.options || []).map((o) => ({ text: o.text || "", image: o.image || "", correct: Boolean(o.correct), match: o.match || "", _extra: q.type === "match" && !(o.text || "").trim() && !o.image })),
    explanation: q.explanation || "", points: q.points, topic: q.topic?._id || q.topic || null, grade: q.grade ?? null
  };
}

export const cleanRequirement = (r) => ({ check: r.check, min: r.min ? Number(r.min) : null, value: r.check === "opcode" ? (r.value || "").trim() : "" });

// Форма → тіло запиту: прибираємо порожні рядки й службові поля.
export function formToBody(form) {
  const { _id, ...q } = form;
  const filled = (o) => (o.text || "").trim() || o.image;
  let options = q.options;
  if (q.type === "match") options = options.filter((o) => (o._extra ? o.match.trim() : filled(o) || o.match.trim()));
  else if (!["text", "program", "scratch"].includes(q.type)) options = options.filter(filled);
  else options = [];
  const program = q.type === "program";
  return {
    ...q,
    options: options.map(({ _extra, ...o }) => (_extra ? { ...o, text: "", image: "" } : o)),
    accepted: q.type === "text" ? q.accepted.map((a) => a.trim()).filter(Boolean) : [],
    starter: program ? q.starter : "",
    solution: program ? q.solution : "",
    tests: program ? q.tests.filter((t) => t.input.trim() || t.output.trim()) : [],
    starterFile: q.type === "scratch" ? q.starterFile : "",
    requirements: q.type === "scratch" ? q.requirements.map(cleanRequirement) : [],
    ...(program || q.type === "scratch" ? { mono: false } : {})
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

    <!-- Програма -->
    <div v-else-if="q.type === 'program'" class="stack">
      <div>
        <span class="label">Початковий код у редакторі учня <span class="muted small">(необов’язково — заготовка, коментарі-підказки)</span></span>
        <CodeEditor v-model="q.starter" :min-lines="4" label="Початковий код" />
      </div>
      <details class="code-details" :open="Boolean(q.solution)">
        <summary>Еталонний розв'язок <span class="muted small">(бачите лише ви; допомагає заповнити очікуваний вивід)</span></summary>
        <CodeEditor v-model="q.solution" :min-lines="5" label="Еталонний розв'язок" />
      </details>
      <div>
        <span class="label">Тести: вхідні дані (кожне значення для input() з нового рядка) → очікуваний вивід</span>
        <div v-for="(t, i) in q.tests" :key="i" class="test-edit">
          <label class="field"><span class="small muted">Тест {{ i + 1 }}: вхід</span><textarea v-model="t.input" rows="2" spellcheck="false" placeholder="5" /></label>
          <label class="field"><span class="small muted">Очікуваний вивід</span><textarea v-model="t.output" rows="2" spellcheck="false" placeholder="25" /></label>
          <div class="stack" style="gap: 6px; padding-top: 22px">
            <label class="check small" title="Учень бачить лише, пройдено тест чи ні"><input v-model="t.hidden" type="checkbox"> прихований</label>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити тест" :disabled="q.tests.length <= 1" @click="removeTest(i)"><Icon name="trash" :size="16" /></button>
          </div>
        </div>
        <div class="row">
          <button class="btn btn-sm" type="button" :disabled="q.tests.length >= 30" @click="addTest"><Icon name="plus" :size="16" /> Додати тест</button>
          <button class="btn btn-sm" type="button" :disabled="!q.solution.trim() || Boolean(filling)" @click="fillOutputs"><Icon name="play" :size="16" /> {{ filling || "Заповнити вивід з еталонного розв'язку" }}</button>
        </div>
        <pre v-if="fillReport" class="alert small" :class="fillReport.ok ? 'alert-ok' : 'alert-error'" style="white-space: pre-wrap; margin-top: 8px">{{ fillReport.text }}</pre>
        <p class="hint">Вивід порівнюється без пробілів у кінці рядків і порожніх рядків наприкінці. Текст підказок у input("…") не враховується. Бал — частка пройдених тестів. Прихованими тестами зручно перевіряти «граничні» випадки (0, від’ємні числа), щоб учні не підганяли відповідь.</p>
      </div>
    </div>

    <!-- Проєкт Scratch -->
    <div v-else-if="q.type === 'scratch'" class="stack">
      <div>
        <span class="label">Вимоги до проєкту <span class="muted small">(перевіряються автоматично; бал — частка виконаних)</span></span>
        <div v-for="(r, i) in q.requirements" :key="i" class="req-edit">
          <select v-model="r.check" :aria-label="`Вимога ${i + 1}`">
            <optgroup label="Кількість"><option v-for="c in countKinds" :key="c.key" :value="c.key">{{ c.label }}</option></optgroup>
            <optgroup label="Використано в скриптах"><option v-for="c in usageKinds" :key="c.key" :value="c.key">{{ c.label }}</option></optgroup>
          </select>
          <input v-if="r.check === 'opcode'" v-model="r.value" type="text" class="code req-extra" placeholder="motion_glideto" maxlength="100" aria-label="Код блока">
          <input v-else v-model.number="r.min" type="number" min="1" max="1000" class="req-extra" :placeholder="catalogEntry(r.check)?.kind === 'count' ? `≥ ${catalogEntry(r.check)?.min}` : 'разів ≥ 1'" :aria-label="`Мінімум для вимоги ${i + 1}`">
          <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити вимогу" @click="removeRequirement(i)"><Icon name="trash" :size="16" /></button>
        </div>
        <div class="row">
          <button class="btn btn-sm" type="button" :disabled="q.requirements.length >= 30" @click="addRequirement()"><Icon name="plus" :size="16" /> Додати вимогу</button>
          <span class="muted small">Типові набори:</span>
          <button v-for="p in REQUIREMENT_PRESETS" :key="p.title" class="chip" type="button" @click="addPreset(p)">+ {{ p.title }}</button>
        </div>
        <p class="hint">Зараховуються лише блоки, приєднані до скриптів із «капелюшком» (напр. «коли натиснуто ⚑»): розкидані по полю блоки не враховуються. Без вимог бал нараховується за сам факт здачі — тоді оцініть роботу вручну.</p>
      </div>
      <div class="row">
        <span class="label mb0">Заготовка для учнів:</span>
        <template v-if="q.starterFile">
          <a :href="q.starterFile" download="заготовка.sb3" class="small">заготовка.sb3</a>
          <a :href="playerUrl(q.starterFile)" target="_blank" class="small">переглянути</a>
          <button class="btn btn-sm btn-ghost btn-danger" type="button" @click="q.starterFile = ''">Прибрати</button>
        </template>
        <label class="btn btn-sm" :class="{ disabled: starterBusy }"><Icon name="upload" :size="16" /> {{ starterBusy ? "Завантаження…" : q.starterFile ? "Замінити" : "Завантажити .sb3" }}<input type="file" accept=".sb3" hidden :disabled="starterBusy" @change="uploadStarter"></label>
        <span class="muted small">(необов’язково: напр. готові спрайти й фон)</span>
      </div>
      <div>
        <label class="btn btn-sm"><Icon name="check" :size="16" /> Перевірити вимоги на прикладі…<input type="file" accept=".sb3" hidden @change="analyzeSample"></label>
        <div v-if="sample" class="alert alert-info small mt">
          <b>{{ sample.name }}</b>: спрайтів {{ sample.summary.totals.sprites }}, скриптів {{ sample.summary.totals.scripts }}, блоків {{ sample.summary.totals.blocks }}<template v-if="sample.summary.totals.looseBlocks"> (ще {{ sample.summary.totals.looseBlocks }} не приєднано)</template>
          <ul style="margin: 6px 0 0; padding-left: 18px"><li v-for="(c, i) in sample.checks" :key="i">{{ c.passed ? "✓" : "✗" }} {{ c.label }} <span class="muted">({{ c.count }})</span></li></ul>
        </div>
      </div>
      <p v-if="scratchError" class="alert alert-error small">{{ scratchError }}</p>
    </div>

    <label v-if="!['text', 'program', 'scratch'].includes(q.type)" class="check"><input v-model="q.mono" type="checkbox"> Варіанти — код (моноширинний шрифт, відступи зберігаються)</label>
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
