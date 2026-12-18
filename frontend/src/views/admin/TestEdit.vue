<script setup>
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, SUBJECTS, defaultSubject, loadTopics, topics, topicsFor, topicTitle, FINAL_MARKS } from "../../lookups.js";
import Modal from "../../components/Modal.vue";
import QuestionForm, { blankQuestion, formToBody } from "../../components/QuestionForm.vue";
import Icon from "../../components/Icon.vue";
import { QUESTION_TYPES } from "../../questionTypes.js";

const route = useRoute();
const router = useRouter();
const isNew = computed(() => route.params.id === "new");
const test = ref(null);
const chosen = ref([]); // документи запитань у порядку тесту
const busy = ref(false);
const pick = reactive({ q: "", topic: "", grade: "", list: [], total: 0 });
const newQuestion = ref(null);

const defaults = () => ({
  title: "", description: "", topic: null, grade: null, subject: defaultSubject(),
  settings: { timerMode: "off", timerMinutes: 20, timerSeconds: 60, shuffleQuestions: true, shuffleOptions: true, showResults: "score", maxAttempts: 20, finalMark: "average", protectText: true, instantFeedback: true }
});

onMounted(async () => {
  await loadTopics().catch(notifyError);
  try {
    if (isNew.value) {
      test.value = defaults();
      const preset = JSON.parse(sessionStorage.getItem("newTestQuestions") || "[]");
      sessionStorage.removeItem("newTestQuestions");
      if (preset.length) chosen.value = (await api.get("/api/admin/questions", { ids: preset.join(","), limit: 500 })).questions;
    } else {
      const data = (await api.get(`/api/admin/tests/${route.params.id}`)).test;
      test.value = { ...defaults(), ...data, topic: data.topic?._id || null, settings: { ...defaults().settings, ...data.settings } };
      chosen.value = data.questionDocs;
    }
    pick.grade = test.value.grade || "";
    pick.topic = test.value.topic || "";
    await search();
  } catch (e) {
    notifyError(e);
  }
});

async function search() {
  try {
    const res = await api.get("/api/admin/questions", { q: pick.q, topic: pick.topic, grade: pick.grade, subject: test.value?.subject, limit: 100 });
    pick.list = res.questions;
    pick.total = res.total;
  } catch (e) { notifyError(e); }
}
let t = 0;
watch(() => [pick.q, pick.topic, pick.grade, test.value?.subject], () => { clearTimeout(t); t = setTimeout(search, 300); });

const chosenIds = computed(() => new Set(chosen.value.map((q) => q._id)));
function toggle(q) {
  if (chosenIds.value.has(q._id)) chosen.value = chosen.value.filter((x) => x._id !== q._id);
  else chosen.value.push(q);
}
const addAll = () => pick.list.forEach((q) => { if (!chosenIds.value.has(q._id)) chosen.value.push(q); });
function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= chosen.value.length) return;
  const list = chosen.value;
  [list[i], list[j]] = [list[j], list[i]];
}
const totalPoints = computed(() => chosen.value.reduce((s, q) => s + (q.points || 1), 0));

async function save() {
  if (!test.value.title.trim()) return notifyError(new Error("Вкажіть назву тесту"));
  busy.value = true;
  try {
    const body = { title: test.value.title, description: test.value.description, topic: test.value.topic, grade: test.value.grade, subject: test.value.subject, settings: test.value.settings, questions: chosen.value.map((q) => q._id) };
    if (isNew.value) {
      const res = await api.post("/api/admin/tests", body);
      notify("Тест створено");
      router.replace(`/admin/tests/${res.test._id}`);
      test.value._id = res.test._id;
    } else {
      await api.put(`/api/admin/tests/${route.params.id}`, body);
      notify("Тест збережено");
    }
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}

function addNew() {
  newQuestion.value = blankQuestion({ topic: test.value.topic, grade: test.value.grade, subject: test.value.subject });
}
async function saveNew() {
  try {
    const body = formToBody(newQuestion.value);
    const { question } = await api.post("/api/admin/questions", body);
    chosen.value.push({ ...question, topic: topics.value.find((x) => x._id === question.topic) || null });
    newQuestion.value = null;
    notify("Запитання додано до тесту");
  } catch (e) { notifyError(e); }
}
</script>

<template>
  <div v-if="!test" class="empty">Завантаження…</div>
  <template v-else>
    <div class="row between">
      <div class="row">
        <RouterLink class="btn btn-ghost btn-sm" to="/admin/tests"><Icon name="back" :size="16" /> Тести</RouterLink>
        <h1 class="mb0">{{ isNew ? "Новий тест" : test.title }}</h1>
      </div>
      <div class="row">
        <RouterLink v-if="!isNew" class="btn" :to="`/admin/assignments?new=1&test=${route.params.id}`"><Icon name="send" :size="18" /> Видати учням</RouterLink>
        <button class="btn btn-primary" type="button" :disabled="busy" @click="save"><Icon name="check" :size="18" /> Зберегти</button>
      </div>
    </div>

    <div class="grid grid-2 mt">
      <div class="card stack">
        <h3>Основне</h3>
        <label class="field"><span>Назва</span><input v-model="test.title" type="text" maxlength="200" required></label>
        <label class="field"><span>Опис для учнів</span><textarea v-model="test.description" rows="2" maxlength="3000" /></label>
        <div class="grid grid-3">
          <label class="field"><span>Предмет</span><select v-model="test.subject"><option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option></select></label>
          <label class="field"><span>Тема</span><select v-model="test.topic"><option :value="null">—</option><option v-for="x in topicsFor(test.subject)" :key="x._id" :value="x._id">{{ topicTitle(x) }}</option></select></label>
          <label class="field"><span>Клас</span><select v-model="test.grade"><option :value="null">—</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
        </div>
      </div>
      <div class="card stack">
        <h3>Налаштування</h3>
        <div>
          <span class="label">Таймер</span>
          <div class="chips">
            <button type="button" class="chip" :aria-pressed="test.settings.timerMode === 'off'" @click="test.settings.timerMode = 'off'">Вимкнено</button>
            <button type="button" class="chip" :aria-pressed="test.settings.timerMode === 'total'" @click="test.settings.timerMode = 'total'">На весь тест</button>
            <button type="button" class="chip" :aria-pressed="test.settings.timerMode === 'perQuestion'" @click="test.settings.timerMode = 'perQuestion'">На кожне запитання</button>
          </div>
        </div>
        <label v-if="test.settings.timerMode === 'total'" class="field"><span>Хвилин на тест</span><input v-model.number="test.settings.timerMinutes" type="number" min="1" max="240" inputmode="numeric"></label>
        <label v-if="test.settings.timerMode === 'perQuestion'" class="field"><span>Секунд на запитання</span><input v-model.number="test.settings.timerSeconds" type="number" min="10" max="600" inputmode="numeric">
          <p class="hint">Запитання показуються по одному, повернутися до попереднього не можна.</p></label>
        <div class="grid grid-2">
          <label class="field"><span>Показ результату</span>
            <select v-model="test.settings.showResults"><option value="none">Лише «здано»</option><option value="score">Оцінка</option><option value="full">Оцінка й розбір відповідей</option></select>
          </label>
          <label class="field"><span>Кількість спроб (1–100)</span><input v-model.number="test.settings.maxAttempts" type="number" min="1" max="100" inputmode="numeric"></label>
        </div>
        <label v-if="test.settings.maxAttempts > 1" class="field"><span>Підсумкова оцінка</span>
          <select v-model="test.settings.finalMark"><option v-for="(label, key) in FINAL_MARKS" :key="key" :value="key">{{ label[0].toUpperCase() + label.slice(1) }}</option></select>
          <p class="hint">Кожна спроба зберігається окремо; підсумок видно учневі й у «Результатах» → «Підсумкові оцінки». Середня округлюється до цілого (9,5 → 10).</p>
        </label>
        <label class="check"><input v-model="test.settings.shuffleQuestions" type="checkbox"> Перемішувати запитання</label>
        <label class="check"><input v-model="test.settings.shuffleOptions" type="checkbox"> Перемішувати варіанти відповідей</label>
        <label class="check"><input v-model="test.settings.protectText" type="checkbox"> Заборонити учням копіювати текст запитань</label>
        <label class="check"><input v-model="test.settings.instantFeedback" type="checkbox" :disabled="test.settings.showResults === 'none'"> Одразу показувати, правильна чи ні відповідь (зелений / червоний)</label>
        <p class="hint" style="margin-top: -6px">{{ test.settings.showResults === "none"
          ? "Не діє, поки учням не показують результат («Лише «здано»»)."
          : "Для запитань з вибором і текстових: після кліку (або кнопки «Перевірити») учень бачить правильну відповідь, а свою змінити вже не може. Інші типи перевіряються після здачі; в іграх — своя підсвітка." }}</p>
      </div>
    </div>

    <div class="grid grid-2 mt">
      <div class="card">
        <div class="row between"><h3 class="mb0">У тесті: {{ chosen.length }} запитань · {{ totalPoints }} балів</h3>
          <button class="btn btn-sm" type="button" @click="addNew"><Icon name="plus" :size="16" /> Нове запитання</button></div>
        <div v-if="!chosen.length" class="empty">Додайте запитання зі списку праворуч.</div>
        <div v-else class="seq-list mt">
          <div v-for="(q, i) in chosen" :key="q._id" class="seq-item">
            <div style="flex: 1; min-width: 0">
              <b>{{ q.text }}</b>
              <div class="muted small">{{ (QUESTION_TYPES[q.type] || q.type).toLowerCase() }} · {{ q.points || 1 }} б.</div>
            </div>
            <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Вище" :disabled="i === 0" @click="move(i, -1)">↑</button>
            <button class="btn btn-sm btn-icon btn-ghost" type="button" title="Нижче" :disabled="i === chosen.length - 1" @click="move(i, 1)">↓</button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Прибрати з тесту" @click="toggle(q)"><Icon name="x" :size="16" /></button>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="row between"><h3 class="mb0">Банк запитань</h3><button class="btn btn-sm" type="button" :disabled="!pick.list.length" @click="addAll">Додати всі знайдені</button></div>
        <div class="toolbar-filters mt">
          <input v-model="pick.q" type="search" placeholder="Пошук…" aria-label="Пошук">
          <select v-model="pick.topic" aria-label="Тема"><option value="">Усі теми</option><option v-for="x in topicsFor(test.subject)" :key="x._id" :value="x._id">{{ topicTitle(x) }}</option></select>
          <select v-model="pick.grade" aria-label="Клас"><option value="">Усі класи</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} кл.</option></select>
        </div>
        <div class="pick-list">
          <div v-if="!pick.list.length" class="empty">Нічого не знайдено.</div>
          <label v-for="q in pick.list" :key="q._id" class="pick-item">
            <input type="checkbox" :checked="chosenIds.has(q._id)" @change="toggle(q)">
            <div class="q-preview">
              <b>{{ q.text }}</b>
              <div v-if="q.type === 'scratch'" class="opts"><span>вимог: {{ q.requirements?.length || 0 }}</span></div>
              <div v-else-if="q.type === 'program'" class="opts"><span>тестів: {{ q.tests?.length || 0 }}</span></div>
              <div v-else-if="q.type === 'text'" class="opts"><span class="ok">✓ {{ q.accepted?.join(" / ") }}</span></div>
              <div v-else class="opts"><span v-for="(o, k) in q.options" :key="k" :class="{ ok: o.correct }">{{ o.correct ? "✓" : q.type === "order" ? `${k + 1}.` : "•" }} {{ o.text || (o.image ? "[зображення]" : "") }}{{ o.match ? ` → ${o.match}` : "" }}</span></div>
            </div>
          </label>
        </div>
        <p v-if="pick.total > pick.list.length" class="muted small">Показано {{ pick.list.length }} з {{ pick.total }} — уточніть пошук.</p>
      </div>
    </div>

    <Modal v-if="newQuestion" title="Нове запитання" wide @close="newQuestion = null">
      <form id="new-q" @submit.prevent="saveNew"><QuestionForm v-model="newQuestion" /></form>
      <template #foot>
        <button class="btn" type="button" @click="newQuestion = null">Скасувати</button>
        <button class="btn btn-primary" type="submit" form="new-q">Додати до тесту</button>
      </template>
    </Modal>
  </template>
</template>
