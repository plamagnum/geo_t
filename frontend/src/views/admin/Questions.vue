<script setup>
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError, features } from "../../store.js";
import { GRADES, SUBJECTS, SUBJECT_SHORT, subject, loadTopics, topicsFor, topicTitle, subjectStyle } from "../../lookups.js";
import Modal from "../../components/Modal.vue";
import QuestionForm, { blankQuestion, questionToForm, formToBody } from "../../components/QuestionForm.vue";
import { TYPE_SHORT } from "../../questionTypes.js";
import Icon from "../../components/Icon.vue";
import ArenaModal from "../../components/ArenaModal.vue";

const route = useRoute();
const router = useRouter();
const filters = reactive({ q: route.query.q || "", topic: route.query.topic || "", grade: route.query.grade || "", type: "" });
const page = ref(1);
const data = ref({ questions: [], total: 0, limit: 50 });
const loading = ref(false);
const selected = ref([]);
const editing = ref(null);
const busy = ref(false);
const bulk = reactive({ topic: "", grade: "", subject: "" });
const bulkOpen = ref(false);
const arenaOpen = ref(false);

// Додати обрані запитання в арену (за них учні отримують золото).
async function toArena(settings) {
  busy.value = true;
  try {
    const r = await api.post("/api/admin/arena-questions", { ids: selected.value, ...settings });
    arenaOpen.value = false;
    notify(r.skipped ? `В арену додано: ${r.added}. Пропущено ${r.skipped} — підходять лише запитання з вибором або текстовою відповіддю.` : `В арену додано: ${r.added}`, r.added ? "ok" : "error", 6000);
    await load();
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}

async function load() {
  loading.value = true;
  try {
    data.value = await api.get("/api/admin/questions", { ...filters, subject: subject.value, page: page.value, limit: 50 });
    selected.value = selected.value.filter((id) => data.value.questions.some((q) => q._id === id));
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
}
let searchTimer = 0;
watch(() => ({ ...filters }), () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    page.value = 1;
    load();
  }, 300);
});
watch(page, load);
watch(subject, () => { filters.topic = ""; page.value = 1; load(); });
onMounted(async () => {
  await loadTopics().catch(notifyError);
  await load();
  if (route.query.new) {
    edit();
    router.replace({ query: { ...route.query, new: undefined } });
  }
});

const pages = computed(() => Math.max(1, Math.ceil(data.value.total / data.value.limit)));
const allChecked = computed({
  get: () => data.value.questions.length > 0 && data.value.questions.every((q) => selected.value.includes(q._id)),
  set: (v) => { selected.value = v ? data.value.questions.map((q) => q._id) : []; }
});

function edit(q) {
  if (q) {
    editing.value = questionToForm(q);
  } else {
    editing.value = blankQuestion({ topic: filters.topic && filters.topic !== "none" ? filters.topic : null, grade: filters.grade ? Number(filters.grade) : null });
  }
}

async function save(andNew = false) {
  busy.value = true;
  try {
    const { _id } = editing.value;
    const body = formToBody(editing.value);
    if (_id) await api.put(`/api/admin/questions/${_id}`, body);
    else await api.post("/api/admin/questions", body);
    notify("Запитання збережено");
    editing.value = andNew ? blankQuestion({ topic: body.topic, grade: body.grade, type: body.type, subject: body.subject }) : null;
    await load();
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}

async function remove(q) {
  if (!window.confirm("Видалити запитання? Його буде прибрано з усіх тестів.")) return;
  try {
    await api.del(`/api/admin/questions/${q._id}`);
    await load();
  } catch (e) {
    notifyError(e);
  }
}

async function bulkDelete() {
  if (!window.confirm(`Видалити обрані запитання (${selected.value.length})?`)) return;
  try {
    const res = await api.post("/api/admin/questions/bulk-delete", { ids: selected.value });
    notify(`Видалено: ${res.deleted}`);
    selected.value = [];
    await load();
  } catch (e) {
    notifyError(e);
  }
}

async function bulkUpdate() {
  const body = { ids: selected.value };
  if (bulk.topic) body.topic = bulk.topic === "none" ? null : bulk.topic;
  if (bulk.grade) body.grade = bulk.grade === "none" ? null : Number(bulk.grade);
  if (bulk.subject) body.subject = bulk.subject;
  if (!("topic" in body) && !("grade" in body) && !("subject" in body)) return;
  try {
    const res = await api.post("/api/admin/questions/bulk-update", body);
    notify(`Оновлено: ${res.updated}`);
    bulkOpen.value = false;
    await load();
  } catch (e) {
    notifyError(e);
  }
}

function makeTest() {
  sessionStorage.setItem("newTestQuestions", JSON.stringify(selected.value));
  router.push("/admin/tests/new");
}

async function exportJson() {
  try {
    const params = { ...filters, subject: subject.value };
    if (selected.value.length) params.ids = selected.value.join(",");
    const data = await api.get("/api/admin/questions/export", params);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "questions.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Запитання <span class="muted" style="font-size: 1rem">({{ data.total }})</span></h1>
    <div class="row">
      <button class="btn" type="button" @click="exportJson"><Icon name="download" :size="18" /> Експорт JSON</button>
      <RouterLink class="btn" to="/admin/import"><Icon name="upload" :size="18" /> Імпорт</RouterLink>
      <button class="btn btn-primary" type="button" @click="edit()"><Icon name="plus" :size="18" /> Нове запитання</button>
    </div>
  </div>

  <div class="toolbar-filters mt">
    <label class="field"><span>Пошук</span><input v-model="filters.q" type="search" placeholder="Текст запитання…"></label>
    <label class="field"><span>Тема</span>
      <select v-model="filters.topic"><option value="">Усі теми</option><option value="none">Без теми</option><option v-for="t in topicsFor(subject)" :key="t._id" :value="t._id">{{ topicTitle(t) }}</option></select>
    </label>
    <label class="field"><span>Клас</span>
      <select v-model="filters.grade"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select>
    </label>
    <label class="field"><span>Тип</span>
      <select v-model="filters.type"><option value="">Усі</option><option value="single">Одна відповідь</option><option value="multiple">Кілька відповідей</option></select>
    </label>
  </div>

  <div v-if="selected.length" class="alert alert-info row" style="margin-bottom: 12px">
    <b>Обрано: {{ selected.length }}</b>
    <span class="spacer" />
    <button class="btn btn-sm" type="button" @click="makeTest"><Icon name="list" :size="16" /> Створити тест</button>
    <button v-if="features.arena" class="btn btn-sm" type="button" title="Учні відповідатимуть на них в арені й отримуватимуть золото" @click="arenaOpen = true"><Icon name="sword" :size="16" /> В арену</button>
    <button class="btn btn-sm" type="button" @click="bulkOpen = true"><Icon name="edit" :size="16" /> Змінити тему/предмет/клас</button>
    <button class="btn btn-sm btn-danger" type="button" @click="bulkDelete"><Icon name="trash" :size="16" /> Видалити</button>
  </div>

  <div class="table-wrap">
    <table class="table responsive">
      <thead><tr><th style="width: 40px"><input v-model="allChecked" type="checkbox" aria-label="Обрати всі"></th><th>Запитання</th><th>Тема</th><th>Клас</th><th>Тип</th><th></th></tr></thead>
      <tbody>
        <tr v-if="loading && !data.questions.length"><td colspan="6" class="empty">Завантаження…</td></tr>
        <tr v-else-if="!data.questions.length"><td colspan="6" class="empty">Запитань не знайдено.</td></tr>
        <tr v-for="q in data.questions" :key="q._id">
          <td><input v-model="selected" type="checkbox" :value="q._id" :aria-label="`Обрати: ${q.text}`"></td>
          <td>
            <div class="q-preview" style="cursor: pointer" @click="edit(q)">
              <div class="row" style="gap: 8px; flex-wrap: nowrap; align-items: flex-start">
                <img v-if="q.image" :src="q.image" class="thumb-sm" alt="">
                <span v-if="!subject" class="subject-badge" :style="subjectStyle(q.subject)" :title="SUBJECTS[q.subject]">{{ SUBJECT_SHORT[q.subject || "geography"] }}</span>
                <b>{{ q.text }}</b>
                <span v-if="q.arena?.gold" class="badge" title="Запитання є в арені: золото за правильну відповідь">🪙 {{ q.arena.gold }}</span>
              </div>
              <pre v-if="q.code" class="code-block small-code">{{ q.code }}</pre>
              <div v-if="q.type === 'scratch'" class="opts"><span>вимог: {{ q.requirements?.length || 0 }}<template v-if="q.starterFile"> · є заготовка</template></span></div>
              <div v-else-if="q.type === 'program'" class="opts"><span>тестів: {{ q.tests?.length || 0 }}<template v-if="q.tests?.some((t) => t.hidden)"> (прихованих: {{ q.tests.filter((t) => t.hidden).length }})</template></span></div>
              <div v-else-if="q.type === 'text'" class="opts"><span class="ok">✓ {{ q.accepted.join(" / ") }}</span></div>
              <div v-else-if="q.type === 'order'" class="opts"><span v-for="(o, i) in q.options" :key="i" :class="{ mono: q.mono }">{{ i + 1 }}. {{ o.text || "[зображення]" }}</span></div>
              <div v-else-if="q.type === 'match'" class="opts"><span v-for="(o, i) in q.options" :key="i">{{ o.text || o.image ? `${o.text || "[зображення]"} → ${o.match}` : `(зайве) ${o.match}` }}</span></div>
              <div v-else class="opts"><span v-for="(o, i) in q.options" :key="i" :class="{ ok: o.correct }">{{ o.correct ? "✓" : "•" }} {{ o.text || "[зображення]" }}</span></div>
            </div>
          </td>
          <td data-label="Тема" class="small">{{ q.topic?.title || "—" }}</td>
          <td data-label="Клас">{{ q.grade || "—" }}</td>
          <td data-label="Тип"><span class="badge">{{ TYPE_SHORT[q.type] || q.type }}</span></td>
          <td class="actions">
            <button class="btn btn-sm btn-icon" type="button" title="Редагувати" @click="edit(q)"><Icon name="edit" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(q)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <div v-if="pages > 1" class="row mt" style="justify-content: center">
    <button class="btn btn-sm" type="button" :disabled="page <= 1" @click="page -= 1"><Icon name="chevronLeft" :size="16" /></button>
    <span>Сторінка {{ page }} з {{ pages }}</span>
    <button class="btn btn-sm" type="button" :disabled="page >= pages" @click="page += 1"><Icon name="chevronRight" :size="16" /></button>
  </div>

  <Modal v-if="editing" :title="editing._id ? 'Редагування запитання' : 'Нове запитання'" wide @close="editing = null">
    <form id="question-form" @submit.prevent="save(false)"><QuestionForm v-model="editing" /></form>
    <template #foot>
      <button class="btn" type="button" @click="editing = null">Скасувати</button>
      <button v-if="!editing._id" class="btn" type="button" :disabled="busy" @click="save(true)">Зберегти й додати ще</button>
      <button class="btn btn-primary" type="submit" form="question-form" :disabled="busy">Зберегти</button>
    </template>
  </Modal>

  <Modal v-if="bulkOpen" title="Змінити тему, предмет або клас" @close="bulkOpen = false">
    <div class="stack">
      <label class="field"><span>Тема</span>
        <select v-model="bulk.topic"><option value="">не змінювати</option><option value="none">прибрати тему</option><option v-for="t in topicsFor(subject)" :key="t._id" :value="t._id">{{ topicTitle(t) }}</option></select>
      </label>
      <label class="field"><span>Предмет</span>
        <select v-model="bulk.subject"><option value="">не змінювати</option><option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option></select>
      </label>
      <label class="field"><span>Клас</span>
        <select v-model="bulk.grade"><option value="">не змінювати</option><option value="none">прибрати клас</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select>
      </label>
    </div>
    <template #foot>
      <button class="btn" type="button" @click="bulkOpen = false">Скасувати</button>
      <button class="btn btn-primary" type="button" @click="bulkUpdate">Застосувати</button>
    </template>
  </Modal>
  <ArenaModal v-if="arenaOpen" :title="`В арену: ${selected.length} запит.`" :busy="busy" note="Учні отримають золото за першу правильну відповідь на кожне запитання." @save="toArena" @close="arenaOpen = false" />
</template>
