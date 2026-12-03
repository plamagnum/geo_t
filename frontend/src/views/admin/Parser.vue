<script setup>
import { ref, reactive, onMounted, onBeforeUnmount, watch } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, loadTopics, topics, topicTitle } from "../../lookups.js";
import { dateTime } from "../../format.js";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const presets = ref([]);
const jobs = ref([]);
const busy = ref(false);
const source = ref("urls");
const SELECTOR_FIELDS = [
  ["question", "Блок запитання *", ".question, .test-item"],
  ["text", "Текст запитання", ".question-text"],
  ["image", "Зображення запитання", ".question img"],
  ["option", "Варіант відповіді", "li, .answer"],
  ["optionText", "Текст варіанта", ".answer-text"],
  ["optionImage", "Зображення варіанта", "img"],
  ["correct", "Ознака правильного варіанта", ".correct, [data-correct=true]"],
  ["explanation", "Пояснення", ".explanation"],
  ["nextPage", "Посилання «наступна сторінка»", "a.next"],
  ["multiple", "Ознака «кілька відповідей» у блоці", ".checkbox, input[type=checkbox]"]
];
const form = reactive({
  urls: "", html: "", baseUrl: "", preset: "naurok", followPagination: false, maxPages: 5, topic: null, grade: null,
  selectors: Object.fromEntries(SELECTOR_FIELDS.map(([k]) => [k, ""]))
});
const SAVED = "parserSelectors";
try { Object.assign(form.selectors, JSON.parse(localStorage.getItem(SAVED) || "{}")); } catch { /* немає */ }

let poll = 0;
async function loadJobs() {
  try {
    jobs.value = (await api.get("/api/admin/parser/jobs")).jobs;
    clearTimeout(poll);
    if (jobs.value.some((j) => j.status === "queued" || j.status === "running")) poll = setTimeout(loadJobs, 3000);
  } catch (e) { notifyError(e); }
}
onMounted(async () => {
  loadTopics().catch(notifyError);
  api.get("/api/admin/parser/presets").then((r) => { presets.value = r.presets; }).catch(notifyError);
  loadJobs();
});
onBeforeUnmount(() => clearTimeout(poll));

async function submit() {
  busy.value = true;
  try {
    const body = {
      preset: form.preset,
      selectors: form.preset === "generic" ? form.selectors : {},
      followPagination: form.preset === "generic" && form.followPagination,
      maxPages: form.maxPages,
      topic: form.topic,
      grade: form.grade,
      urls: source.value === "urls" ? form.urls.split(/\s+/).map((s) => s.trim()).filter(Boolean) : [],
      html: source.value === "html" ? form.html : "",
      baseUrl: source.value === "html" ? form.baseUrl : ""
    };
    if (form.preset === "generic") localStorage.setItem(SAVED, JSON.stringify(form.selectors));
    await api.post("/api/admin/parser/jobs", body);
    notify("Завдання додано в чергу парсера");
    await loadJobs();
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}

// Посилання або HTML з «На Урок» — одразу обираємо відповідний шаблон.
watch(() => [form.urls, form.html], ([urls, html]) => {
  if (/naurok\.com\.ua/i.test(urls) || /tb-single-q/.test(html)) form.preset = "naurok";
});

async function remove(job) {
  if (!window.confirm("Видалити результати цього парсингу?")) return;
  try { await api.del(`/api/admin/parser/jobs/${job._id}`); await loadJobs(); } catch (e) { notifyError(e); }
}
const STATUS = { queued: ["у черзі", "badge-progress"], running: ["виконується…", "badge-wait"], done: ["готово", "badge-ok"], error: ["помилка", "badge-bad"] };
</script>

<template>
  <h1>Парсер запитань</h1>
  <p class="muted">Парсер (Python) завантажує сторінки з тестами, знаходить запитання, варіанти, правильні відповіді та зображення. Результати можна переглянути, виправити й імпортувати в банк запитань.</p>

  <div class="grid grid-2">
    <form class="card stack" @submit.prevent="submit">
      <h3>Нове завдання</h3>
      <div class="chips">
        <button type="button" class="chip" :aria-pressed="source === 'urls'" @click="source = 'urls'">Посилання на сторінки</button>
        <button type="button" class="chip" :aria-pressed="source === 'html'" @click="source = 'html'">Вставити HTML-код</button>
      </div>
      <label v-if="source === 'urls'" class="field"><span>Адреси сторінок (кожна з нового рядка)</span><textarea v-model="form.urls" rows="4" placeholder="https://example.org/tests/geografiya-7-klas" class="code" /></label>
      <template v-else>
        <label class="field"><span>HTML-код сторінки</span><textarea v-model="form.html" rows="8" class="code" placeholder="&lt;div class=&quot;question&quot;&gt;…" /></label>
        <label class="field"><span>Адреса сторінки (щоб завантажити зображення з відносними посиланнями)</span><input v-model="form.baseUrl" type="url" placeholder="https://example.org/tests/1"></label>
      </template>
      <label class="field"><span>Шаблон</span>
        <select v-model="form.preset"><option v-for="p in presets" :key="p.id" :value="p.id">{{ p.title }}</option></select>
      </label>
      <div class="grid grid-2">
        <label class="field"><span>Тема для імпорту</span><select v-model="form.topic"><option :value="null">—</option><option v-for="t in topics" :key="t._id" :value="t._id">{{ topicTitle(t) }}</option></select></label>
        <label class="field"><span>Клас</span><select v-model="form.grade"><option :value="null">—</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
      </div>
      <button class="btn btn-primary" type="submit" :disabled="busy"><Icon name="spider" :size="18" /> Запустити парсинг</button>
    </form>

    <div v-if="form.preset === 'generic'" class="card stack">
      <h3>CSS-селектори</h3>
      <p class="muted small mb0">Відкрийте сторінку з тестом, натисніть правою кнопкою на запитання → «Дослідити елемент» і подивіться класи елементів. Селектори всередині блоку шукаються відносно нього.</p>
      <div class="grid grid-2">
        <label v-for="[key, label, ph] in SELECTOR_FIELDS" :key="key" class="field"><span>{{ label }}</span><input v-model="form.selectors[key]" type="text" class="code" :placeholder="ph"></label>
      </div>
      <label class="check"><input v-model="form.followPagination" type="checkbox"> Переходити на наступні сторінки</label>
      <label v-if="form.followPagination" class="field"><span>Максимум сторінок</span><input v-model.number="form.maxPages" type="number" min="1" max="50"></label>
    </div>
    <div v-else-if="form.preset === 'naurok'" class="card">
      <h3>«На Урок»</h3>
      <p class="small">Вставте посилання на сторінку тесту (<code>naurok.com.ua/test/…</code>) або збережений HTML-код цієї сторінки (Ctrl+U у браузері → скопіювати все). Парсер забирає текст запитань, варіанти й зображення; градуси (<code>3000<sup>0</sup></code>) перетворюються на «°». Назва тесту підставляється автоматично.</p>
      <p class="small mb0"><b>Правильних відповідей на цих сторінках немає.</b> Після парсингу відкрийте результат і клацніть правильний варіант у кожному запитанні: лічильник покаже, скільки ще лишилося. Імпортуються лише запитання з позначеною відповіддю.</p>
    </div>
    <div v-else class="card">
      <h3>Автовизначення</h3>
      <p class="small">Шукає групи перемикачів (radio/checkbox) з однаковою назвою і списки після запитань зі знаком «?». Правильні відповіді визначаються за класами <code>correct</code>, <code>right</code>, <code>правильн…</code>, атрибутом <code>data-correct</code> або позначкою <code>checked</code>.</p>
      <p class="small mb0">Для конкретного сайту краще додати окремий шаблон — надішліть HTML-код сторінки розробнику.</p>
    </div>
  </div>

  <h2>Історія</h2>
  <div v-if="!jobs.length" class="card empty">Парсер ще не запускали.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Джерело</th><th>Створено</th><th>Статус</th><th>Знайдено</th><th></th></tr></thead>
      <tbody>
        <tr v-for="j in jobs" :key="j._id" class="clickable" @click="router.push(`/admin/parser/${j._id}`)">
          <td class="small" style="word-break: break-all"><b v-if="j.pageTitle">{{ j.pageTitle }}<br></b>{{ j.input.urls?.length ? j.input.urls.join(", ") : "вставлений HTML" }}<div class="muted">{{ j.topic?.title }}</div></td>
          <td data-label="Створено" class="small nowrap">{{ dateTime(j.createdAt) }}</td>
          <td data-label="Статус"><span class="badge" :class="STATUS[j.status][1]">{{ STATUS[j.status][0] }}</span><div v-if="j.error" class="error-text small">{{ j.error }}</div></td>
          <td data-label="Знайдено">{{ j.itemCount }}<span v-if="j.importedCount" class="muted small"> (імпортовано {{ j.importedCount }})</span></td>
          <td class="actions" @click.stop><button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(j)"><Icon name="trash" :size="16" /></button></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
