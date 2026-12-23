<script setup>
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, SUBJECTS, SUBJECT_SHORT, subject, hasFeature, loadStudents, students, loadSchools, schools, classLabel, subjectStyle, FINAL_MARKS, FINAL_MARK_SHORT } from "../../lookups.js";
import { gameLabel } from "../../games/index.js";
import { dateTime } from "../../format.js";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";
import Icon from "../../components/Icon.vue";
import ResetMarks from "./ResetMarks.vue";

const route = useRoute();
const router = useRouter();
const q = route.query;
const filters = reactive({
  school: q.school || "", grade: q.grade || "", letter: q.letter || "", student: q.student || "", kind: q.kind || "", status: q.status || "",
  assignment: q.assignment || "", from: q.from || "", to: q.to || "", late: q.late || ""
});
// «Усі спроби» — кожна робота окремо; «Підсумкові оцінки» — рядок на учня й завдання;
// «Скинуті» — спроби, які вчитель скинув: їх можна повернути.
const view = ref(["final", "reset"].includes(q.view) ? q.view : "all");
const data = ref({ submissions: [], total: 0, limit: 100, average: null, toCheck: 0 });
const finals = ref({ rows: [], total: 0, limit: 100, average: null });
const dropped = ref({ submissions: [], total: 0, limit: 100 });
const picked = ref([]);
const resetting = ref(null); // відкрите вікно скидання: { row } або { filters }
const order = ref(q.order === "new" ? "new" : "name"); // за алфавітом або спершу нові
const page = ref(1);
const assignments = ref([]);
const loading = ref(false);

async function load() {
  loading.value = true;
  try {
    const params = { ...filters, subject: subject.value, page: page.value, limit: 100, sort: order.value };
    if (view.value === "final") finals.value = await api.get("/api/admin/submissions/finals", params);
    else if (view.value === "reset") { dropped.value = await api.get("/api/admin/submissions/reset", params); picked.value = []; }
    else data.value = await api.get("/api/admin/submissions", params);
  } catch (e) { notifyError(e); } finally { loading.value = false; }
}
onMounted(async () => {
  loadStudents().catch(notifyError);
  loadSchools().catch(notifyError);
  api.get("/api/admin/assignments").then((r) => { assignments.value = r.assignments; }).catch(notifyError);
  await load();
});
const syncQuery = () => router.replace({ query: { ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), ...(view.value === "all" ? {} : { view: view.value }), ...(order.value === "new" ? { order: "new" } : {}) } });
watch(() => ({ ...filters }), () => {
  page.value = 1;
  syncQuery();
  load();
});
watch([view, order], () => {
  page.value = 1;
  syncQuery();
  load();
});
watch(page, load);
watch(subject, () => { page.value = 1; load(); });

const studentOptions = computed(() => students.value.filter((s) => (!filters.school || String(s.school) === filters.school)
  && (!filters.grade || s.grade === Number(filters.grade)) && (!filters.letter || s.classLetter === filters.letter)));
const letters = computed(() => [...new Set(schools.value.filter((x) => !filters.school || x._id === filters.school)
  .flatMap((x) => x.classes).filter((c) => (!filters.grade || c.grade === Number(filters.grade)) && c.letter).map((c) => c.letter))].sort());
const current = computed(() => ({ final: finals.value, reset: dropped.value }[view.value] || data.value));
const pages = computed(() => Math.max(1, Math.ceil(current.value.total / current.value.limit)));
const finalHint = (r) => `${FINAL_MARKS[r.mode]}${r.mode === "average" && r.final ? ` (${String(r.final.exact).replace(".", ",")})` : ""}${r.final?.pending ? "; є неперевірені спроби" : ""}`;
const kindOf = (s) => (s.kind === "map" ? "карта" : s.kind === "geoquiz" ? "вгадай на карті" : s.kind === "play" ? "гра" : s.game ? gameLabel(s.game) : "тест");
const reset = () => Object.keys(filters).forEach((k) => { filters[k] = ""; });
const exportUrl = computed(() => `/api/admin/submissions/${view.value === "final" ? "finals" : "export"}.csv${api.qs({ ...filters, subject: subject.value })}`);
// Скинути одразу кільком учням можна, коли обрано клас, учня або завдання.
const canBulk = computed(() => Boolean(filters.assignment || filters.student || filters.grade));
function resetDone() {
  resetting.value = null;
  load();
}
async function restore(ids) {
  try {
    const r = await api.post("/api/admin/submissions/restore", { ids });
    notify(`Повернуто спроб: ${r.restored}`);
    await load();
  } catch (e) { notifyError(e); }
}
const allPicked = computed({ get: () => dropped.value.submissions.length > 0 && picked.value.length === dropped.value.submissions.length, set: (on) => { picked.value = on ? dropped.value.submissions.map((s) => s.id) : []; } });
const titleOf = (a) => a.title || a.test?.title || a.mapWork?.title || a.play?.title;
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Результати</h1>
    <a v-if="view !== 'reset'" class="btn" :href="exportUrl" download><Icon name="download" :size="18" /> CSV (Excel)</a>
  </div>

  <div class="toolbar-filters mt">
    <label v-if="schools.length > 1" class="field"><span>Школа</span><select v-model="filters.school"><option value="">Усі</option><option v-for="x in schools" :key="x._id" :value="x._id">{{ x.name }}</option></select></label>
    <label class="field"><span>Клас</span><select v-model="filters.grade"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
    <label v-if="letters.length || filters.letter" class="field"><span>Буква</span><select v-model="filters.letter"><option value="">Усі</option><option v-for="l in letters" :key="l" :value="l">{{ l }}</option></select></label>
    <label class="field"><span>Учень</span><select v-model="filters.student"><option value="">Усі учні</option><option v-for="s in studentOptions" :key="s._id" :value="s._id">{{ s.name }} ({{ classLabel(s.grade, s.classLetter) }})</option></select></label>
    <label class="field"><span>Завдання</span><select v-model="filters.assignment"><option value="">Усі</option><option v-for="a in assignments" :key="a._id" :value="a._id">{{ titleOf(a) }}</option></select></label>
    <label v-if="!subject || hasFeature(subject, 'maps')" class="field"><span>Тип</span><select v-model="filters.kind"><option value="">Усі</option><option value="test">Тести</option><option value="map">Контурні карти</option><option value="geoquiz">Вгадай на карті</option><option value="play">Ігри</option></select></label>
    <label class="field"><span>Статус</span><select v-model="filters.status"><option value="">Здані</option><option value="submitted">На перевірці</option><option value="checked">Перевірені</option><option value="returned">Повернені</option><option value="in_progress">Виконуються</option></select></label>
    <label class="field"><span>Здано з</span><input v-model="filters.from" type="date"></label>
    <label class="field"><span>по</span><input v-model="filters.to" type="date"></label>
    <label class="check"><input v-model="filters.late" type="checkbox" true-value="true" false-value=""> Лише із запізненням</label>
    <button class="btn" type="button" @click="reset">Очистити фільтри</button>
  </div>

  <div class="chips" style="margin-bottom: 10px">
    <button type="button" class="chip" :aria-pressed="view === 'all'" @click="view = 'all'">Усі спроби</button>
    <button type="button" class="chip" :aria-pressed="view === 'final'" @click="view = 'final'" title="Один рядок на учня й завдання: оцінки за всі спроби й підсумкова (середня, найкраща чи остання — як задано в тесті)">Підсумкові оцінки</button>
    <button type="button" class="chip" :aria-pressed="view === 'reset'" @click="view = 'reset'" title="Спроби, які ви скинули: вони не рахуються, але їх можна повернути">Скинуті</button>
    <label v-if="view !== 'final'" class="order"><span class="muted small">Порядок</span>
      <select v-model="order"><option value="name">За алфавітом</option><option value="new">Спершу нові</option></select></label>
  </div>

  <div v-if="view === 'all'" class="row" style="margin-bottom: 10px">
    <span>Знайдено: <b>{{ data.total }}</b></span>
    <span v-if="data.average">· середня оцінка: <b>{{ data.average }}</b></span>
    <span v-if="data.toCheck" class="badge badge-wait">на перевірці: {{ data.toCheck }}</span>
  </div>
  <div v-else-if="view === 'final'" class="row" style="margin-bottom: 10px">
    <span>Учнів і завдань: <b>{{ finals.total }}</b></span>
    <span v-if="finals.average">· середня з підсумкових: <b>{{ finals.average }}</b></span>
  </div>

  <div v-else class="row" style="margin-bottom: 10px">
    <span>Скинуто спроб: <b>{{ dropped.total }}</b></span>
    <button v-if="picked.length" class="btn btn-sm" type="button" @click="restore(picked)"><Icon name="undo" :size="16" /> Повернути вибрані ({{ picked.length }})</button>
  </div>
  <p v-if="view !== 'reset'" class="row" style="margin: 0 0 10px">
    <button class="btn btn-sm" type="button" :disabled="!canBulk" @click="resetting = { filters: { ...filters, subject } }"><Icon name="undo" :size="16" /> Скинути низькі оцінки…</button>
    <span class="muted small">{{ canBulk ? "для всіх учнів за вибраними фільтрами" : "оберіть клас, учня або завдання" }}<template v-if="view === 'all'">; одному учневі — у «Підсумкових оцінках»</template></span>
  </p>
  <ResetMarks v-if="resetting" v-bind="resetting" @close="resetting = null" @done="resetDone" />

  <div v-if="view === 'reset'" class="table-wrap">
    <table class="table responsive">
      <thead><tr><th><input v-model="allPicked" type="checkbox" aria-label="Вибрати всі"></th><th>Учень</th><th>Завдання</th><th>Здано</th><th>Скинуто</th><th>Оцінка</th><th></th></tr></thead>
      <tbody>
        <tr v-if="loading && !dropped.submissions.length"><td colspan="7" class="empty">Завантаження…</td></tr>
        <tr v-else-if="!dropped.submissions.length"><td colspan="7" class="empty">Скинутих спроб немає.</td></tr>
        <tr v-for="s in dropped.submissions" :key="s.id">
          <td><input v-model="picked" type="checkbox" :value="s.id" :aria-label="`Вибрати: ${s.student?.name}, спроба ${s.attempt}`"></td>
          <td><b>{{ s.student?.name || "видалений учень" }}</b> <span class="muted small">{{ classLabel(s.grade, s.classLetter) }}<template v-if="schools.length > 1"> · {{ s.schoolName }}</template></span></td>
          <td data-label="Завдання">{{ s.assignment?.title || "—" }} <span class="muted small">({{ kindOf(s) }}, спроба {{ s.attempt }})</span></td>
          <td data-label="Здано" class="nowrap small">{{ dateTime(s.submittedAt) }}</td>
          <td data-label="Скинуто" class="nowrap small">{{ dateTime(s.resetAt) }}</td>
          <td data-label="Оцінка"><MarkBadge :mark="s.mark" /></td>
          <td><button class="btn btn-sm" type="button" @click="restore([s.id])">Повернути</button></td>
        </tr>
      </tbody>
    </table>
  </div>

  <div v-else-if="view === 'final'" class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Учень</th><th>Завдання</th><th>Оцінки за спроби</th><th>Підсумок</th><th>Оцінка</th><th></th></tr></thead>
      <tbody>
        <tr v-if="loading && !finals.rows.length"><td colspan="6" class="empty">Завантаження…</td></tr>
        <tr v-else-if="!finals.rows.length"><td colspan="6" class="empty">Немає робіт за цими умовами.</td></tr>
        <tr v-for="r in finals.rows" :key="r.id">
          <td><b>{{ r.student?.name || "видалений учень" }}</b> <span class="muted small">{{ classLabel(r.grade, r.classLetter) }}<template v-if="schools.length > 1"> · {{ r.schoolName }}</template></span></td>
          <td data-label="Завдання"><span v-if="!subject" class="subject-badge" :style="subjectStyle(r.subject)" :title="SUBJECTS[r.subject]">{{ SUBJECT_SHORT[r.subject] }}</span> {{ r.assignment?.title || "—" }} <span class="muted small">({{ kindOf(r) }})</span></td>
          <td data-label="Спроби">
            <span class="attempt-marks">
              <RouterLink v-for="x in r.attempts" :key="x.id" :to="`/admin/results/${x.id}`" class="attempt-mark" :title="`Спроба ${x.attempt}${x.mark === null ? ' — ще не оцінено' : ''}`">
                <MarkBadge v-if="x.mark !== null" :mark="x.mark" /><span v-else class="badge badge-wait">?</span>
              </RouterLink>
            </span>
          </td>
          <td data-label="Підсумок" class="small" :title="finalHint(r)">{{ r.attempts.length > 1 ? FINAL_MARK_SHORT[r.mode] : "одна спроба" }}<template v-if="r.final && r.mode === 'average' && r.attempts.length > 1"> ({{ String(r.final.exact).replace(".", ",") }})</template><span v-if="r.final?.pending" class="badge badge-wait" style="margin-left: 4px">є неперевірені</span></td>
          <td data-label="Оцінка"><MarkBadge :mark="r.final?.mark ?? null" /></td>
          <td><button v-if="r.kind !== 'play'" class="btn btn-sm" type="button" :aria-label="`Скинути оцінки: ${r.student?.name}, ${r.assignment?.title}`" @click="resetting = { row: r }">Скинути…</button></td>
        </tr>
      </tbody>
    </table>
  </div>

  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Учень</th><th>Завдання</th><th>Здано</th><th>Статус</th><th>Бали</th><th>Оцінка</th></tr></thead>
      <tbody>
        <tr v-if="loading && !data.submissions.length"><td colspan="6" class="empty">Завантаження…</td></tr>
        <tr v-else-if="!data.submissions.length"><td colspan="6" class="empty">Немає робіт за цими умовами.</td></tr>
        <tr v-for="s in data.submissions" :key="s.id" class="clickable" @click="router.push(`/admin/results/${s.id}`)">
          <td><b>{{ s.student?.name || "видалений учень" }}</b> <span class="muted small">{{ classLabel(s.grade, s.classLetter) }}<template v-if="schools.length > 1"> · {{ s.schoolName }}</template></span></td>
          <td data-label="Завдання"><span v-if="!subject" class="subject-badge" :style="subjectStyle(s.subject)" :title="SUBJECTS[s.subject]">{{ SUBJECT_SHORT[s.subject] }}</span> {{ s.assignment?.title || "—" }} <span class="muted small">({{ kindOf(s) }}<template v-if="s.attempt > 1">, спроба {{ s.attempt }}</template>)</span></td>
          <td data-label="Здано" class="nowrap small">{{ dateTime(s.submittedAt) }}</td>
          <td data-label="Статус"><StatusBadge :status="s.status" :late="s.late" /><span v-if="s.autoSubmitted" class="badge" title="Здано автоматично після завершення часу">авто</span><span v-if="s.devices > 1" class="badge badge-wait" :title="`Роботу виконували з ${s.devices} пристроїв (IP-адрес: ${s.ips}). Подробиці — у роботі.`">⚠ {{ s.devices }} пристрої</span></td>
          <td data-label="Бали" class="small">{{ s.score !== null ? `${s.score}/${s.maxScore}` : "—" }}</td>
          <td data-label="Оцінка"><MarkBadge :mark="s.mark" /></td>
        </tr>
      </tbody>
    </table>
  </div>
  <div v-if="pages > 1" class="row mt" style="justify-content: center">
    <button class="btn btn-sm" type="button" :disabled="page <= 1" @click="page -= 1"><Icon name="chevronLeft" :size="16" /></button>
    <span>Сторінка {{ page }} з {{ pages }}</span>
    <button class="btn btn-sm" type="button" :disabled="page >= pages" @click="page += 1"><Icon name="chevronRight" :size="16" /></button>
  </div>
</template>

<style scoped>
.order { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
.order select { width: auto; }
.attempt-marks { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.attempt-mark { text-decoration: none; }
</style>
