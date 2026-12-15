<script setup>
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notifyError } from "../../store.js";
import { GRADES, SUBJECTS, SUBJECT_SHORT, subject, hasFeature, loadStudents, students, loadSchools, schools, classLabel, subjectStyle } from "../../lookups.js";
import { gameLabel } from "../../games/index.js";
import { dateTime } from "../../format.js";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";
import Icon from "../../components/Icon.vue";

const route = useRoute();
const router = useRouter();
const q = route.query;
const filters = reactive({
  school: q.school || "", grade: q.grade || "", letter: q.letter || "", student: q.student || "", kind: q.kind || "", status: q.status || "",
  assignment: q.assignment || "", from: q.from || "", to: q.to || "", late: q.late || ""
});
const data = ref({ submissions: [], total: 0, limit: 100, average: null, toCheck: 0 });
const page = ref(1);
const assignments = ref([]);
const loading = ref(false);

async function load() {
  loading.value = true;
  try {
    data.value = await api.get("/api/admin/submissions", { ...filters, subject: subject.value, page: page.value, limit: 100 });
  } catch (e) { notifyError(e); } finally { loading.value = false; }
}
onMounted(async () => {
  loadStudents().catch(notifyError);
  loadSchools().catch(notifyError);
  api.get("/api/admin/assignments").then((r) => { assignments.value = r.assignments; }).catch(notifyError);
  await load();
});
watch(() => ({ ...filters }), () => {
  page.value = 1;
  router.replace({ query: Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) });
  load();
});
watch(page, load);
watch(subject, () => { page.value = 1; load(); });

const studentOptions = computed(() => students.value.filter((s) => (!filters.school || String(s.school) === filters.school)
  && (!filters.grade || s.grade === Number(filters.grade)) && (!filters.letter || s.classLetter === filters.letter)));
const letters = computed(() => [...new Set(schools.value.filter((x) => !filters.school || x._id === filters.school)
  .flatMap((x) => x.classes).filter((c) => (!filters.grade || c.grade === Number(filters.grade)) && c.letter).map((c) => c.letter))].sort());
const pages = computed(() => Math.max(1, Math.ceil(data.value.total / data.value.limit)));
const reset = () => Object.keys(filters).forEach((k) => { filters[k] = ""; });
const exportUrl = computed(() => `/api/admin/submissions/export.csv${api.qs({ ...filters, subject: subject.value })}`);
const titleOf = (a) => a.title || a.test?.title || a.mapWork?.title;
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Результати</h1>
    <a class="btn" :href="exportUrl" download><Icon name="download" :size="18" /> CSV (Excel)</a>
  </div>

  <div class="toolbar-filters mt">
    <label v-if="schools.length > 1" class="field"><span>Школа</span><select v-model="filters.school"><option value="">Усі</option><option v-for="x in schools" :key="x._id" :value="x._id">{{ x.name }}</option></select></label>
    <label class="field"><span>Клас</span><select v-model="filters.grade"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
    <label v-if="letters.length || filters.letter" class="field"><span>Буква</span><select v-model="filters.letter"><option value="">Усі</option><option v-for="l in letters" :key="l" :value="l">{{ l }}</option></select></label>
    <label class="field"><span>Учень</span><select v-model="filters.student"><option value="">Усі учні</option><option v-for="s in studentOptions" :key="s._id" :value="s._id">{{ s.name }} ({{ classLabel(s.grade, s.classLetter) }})</option></select></label>
    <label class="field"><span>Завдання</span><select v-model="filters.assignment"><option value="">Усі</option><option v-for="a in assignments" :key="a._id" :value="a._id">{{ titleOf(a) }}</option></select></label>
    <label v-if="!subject || hasFeature(subject, 'maps')" class="field"><span>Тип</span><select v-model="filters.kind"><option value="">Усі</option><option value="test">Тести</option><option value="map">Контурні карти</option><option value="geoquiz">Вгадай на карті</option></select></label>
    <label class="field"><span>Статус</span><select v-model="filters.status"><option value="">Здані</option><option value="submitted">На перевірці</option><option value="checked">Перевірені</option><option value="returned">Повернені</option><option value="in_progress">Виконуються</option></select></label>
    <label class="field"><span>Здано з</span><input v-model="filters.from" type="date"></label>
    <label class="field"><span>по</span><input v-model="filters.to" type="date"></label>
    <label class="check"><input v-model="filters.late" type="checkbox" true-value="true" false-value=""> Лише із запізненням</label>
    <button class="btn" type="button" @click="reset">Скинути</button>
  </div>

  <div class="row" style="margin-bottom: 10px">
    <span>Знайдено: <b>{{ data.total }}</b></span>
    <span v-if="data.average">· середня оцінка: <b>{{ data.average }}</b></span>
    <span v-if="data.toCheck" class="badge badge-wait">на перевірці: {{ data.toCheck }}</span>
  </div>

  <div class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Учень</th><th>Завдання</th><th>Здано</th><th>Статус</th><th>Бали</th><th>Оцінка</th></tr></thead>
      <tbody>
        <tr v-if="loading && !data.submissions.length"><td colspan="6" class="empty">Завантаження…</td></tr>
        <tr v-else-if="!data.submissions.length"><td colspan="6" class="empty">Немає робіт за цими умовами.</td></tr>
        <tr v-for="s in data.submissions" :key="s.id" class="clickable" @click="router.push(`/admin/results/${s.id}`)">
          <td><b>{{ s.student?.name || "видалений учень" }}</b> <span class="muted small">{{ classLabel(s.grade, s.classLetter) }}<template v-if="schools.length > 1"> · {{ s.schoolName }}</template></span></td>
          <td data-label="Завдання"><span v-if="!subject" class="subject-badge" :style="subjectStyle(s.subject)" :title="SUBJECTS[s.subject]">{{ SUBJECT_SHORT[s.subject] }}</span> {{ s.assignment?.title || "—" }} <span class="muted small">({{ s.kind === "map" ? "карта" : s.kind === "geoquiz" ? "вгадай на карті" : s.game ? gameLabel(s.game) : "тест" }}<template v-if="s.attempt > 1">, спроба {{ s.attempt }}</template>)</span></td>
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
