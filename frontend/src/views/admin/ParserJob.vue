<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, SUBJECTS, defaultSubject, loadTopics, topicsFor, topicTitle } from "../../lookups.js";
import { dateTime } from "../../format.js";
import Lightbox from "../../components/Lightbox.vue";
import Icon from "../../components/Icon.vue";

const route = useRoute();
const router = useRouter();
const job = ref(null);
const items = ref([]);
const selected = ref([]);
const target = ref({ subject: defaultSubject(), topic: null, grade: null, testTitle: "" });
const busy = ref(false);
const zoom = ref("");
const onlyMissing = ref(false);
let poll = 0;

async function load() {
  try {
    job.value = (await api.get(`/api/admin/parser/jobs/${route.params.id}`)).job;
    items.value = job.value.items.map((i) => ({ ...i, options: i.options.map((o) => ({ ...o })) }));
    selected.value = items.value.filter((i) => !i.imported && i.options.some((o) => o.correct)).map((i) => i._id);
    target.value.topic = job.value.topic?._id || target.value.topic;
    target.value.grade = job.value.grade ?? target.value.grade;
    if (!target.value.testTitle && job.value.pageTitle) target.value.testTitle = job.value.pageTitle;
    clearTimeout(poll);
    if (job.value.status === "queued" || job.value.status === "running") poll = setTimeout(load, 2500);
  } catch (e) { notifyError(e); }
}
onMounted(() => { loadTopics().catch(notifyError); load(); });
onBeforeUnmount(() => clearTimeout(poll));

const hasAnswer = (i) => i.options.some((o) => o.correct);
function toggleCorrect(item, k) {
  if (item.type === "single") item.options.forEach((o, n) => { o.correct = n === k ? !o.correct : false; });
  else item.options[k].correct = !item.options[k].correct;
  if (hasAnswer(item) && !item.imported && !selected.value.includes(item._id)) selected.value.push(item._id);
}
function setType(item, type) {
  item.type = type;
  // Для одиночного вибору лишаємо лише першу позначену відповідь.
  if (type === "single") { let seen = false; item.options.forEach((o) => { if (o.correct && seen) o.correct = false; if (o.correct) seen = true; }); }
}
const pending = computed(() => items.value.filter((i) => !i.imported));
const answered = computed(() => pending.value.filter(hasAnswer).length);
const visible = computed(() => items.value.map((item, n) => ({ item, n })).filter(({ item }) => !onlyMissing.value || (!item.imported && !hasAnswer(item))));
function nextMissing() {
  const item = pending.value.find((i) => !hasAnswer(i));
  if (!item) return notify("Усі запитання мають відповідь");
  document.getElementById(`item-${item._id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}
const allChecked = computed({
  get: () => items.value.length > 0 && items.value.filter((i) => !i.imported).every((i) => selected.value.includes(i._id)),
  set: (v) => { selected.value = v ? items.value.filter((i) => !i.imported).map((i) => i._id) : []; }
});

async function importSelected() {
  const chosen = items.value.filter((i) => selected.value.includes(i._id));
  const missing = chosen.filter((i) => !hasAnswer(i));
  if (missing.length) return notifyError(new Error(`Позначте правильну відповідь у ${missing.length} запитанн(ях) або зніміть з них вибір`));
  busy.value = true;
  try {
    const res = await api.post(`/api/admin/parser/jobs/${job.value._id}/import`, {
      items: chosen.map((i) => ({ itemId: i._id, question: { text: i.text, image: i.image || "", type: i.options.filter((o) => o.correct).length > 1 ? "multiple" : i.type, options: i.options, explanation: i.explanation || "" } })),
      subject: target.value.subject,
      topic: target.value.topic,
      grade: target.value.grade,
      testTitle: target.value.testTitle || undefined
    });
    notify(`Імпортовано: ${res.count}`);
    if (res.test) router.push(`/admin/tests/${res.test._id}`);
    else await load();
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}

async function retry() {
  try { await api.post(`/api/admin/parser/jobs/${job.value._id}/retry`); await load(); } catch (e) { notifyError(e); }
}
</script>

<template>
  <div v-if="!job" class="empty">Завантаження…</div>
  <template v-else>
    <div class="row between">
      <div class="row"><RouterLink class="btn btn-ghost btn-sm" to="/admin/parser"><Icon name="back" :size="16" /> Парсер</RouterLink><h1 class="mb0">Результати парсингу</h1></div>
      <button v-if="job.status === 'done' || job.status === 'error'" class="btn btn-sm" type="button" @click="retry"><Icon name="refresh" :size="16" /> Запустити ще раз</button>
    </div>
    <p class="muted small" style="word-break: break-all">{{ job.input.urls?.join(", ") || "вставлений HTML" }} · {{ dateTime(job.createdAt) }}</p>
    <div v-if="job.status === 'queued' || job.status === 'running'" class="alert alert-info">Парсер працює… Сторінка оновиться автоматично.</div>
    <div v-if="job.error" class="alert alert-error">{{ job.error }}</div>
    <details v-if="job.log?.length" class="mt" :open="!items.length">
      <summary>Журнал ({{ job.log.length }})</summary>
      <div class="log">{{ job.log.join("\n") }}</div>
    </details>

    <template v-if="items.length">
      <div class="card mt">
        <div class="grid grid-4" style="align-items: end">
          <label class="field"><span>Предмет</span><select v-model="target.subject" @change="target.topic = null"><option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option></select></label>
          <label class="field"><span>Тема</span><select v-model="target.topic"><option :value="null">—</option><option v-for="t in topicsFor(target.subject)" :key="t._id" :value="t._id">{{ topicTitle(t) }}</option></select></label>
          <label class="field"><span>Клас</span><select v-model="target.grade"><option :value="null">—</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
          <label class="field"><span>Одразу створити тест</span><input v-model="target.testTitle" type="text" placeholder="назва (необов’язково)"></label>
          <button class="btn btn-primary" type="button" :disabled="busy || !selected.length" @click="importSelected"><Icon name="upload" :size="18" /> Імпортувати ({{ selected.length }})</button>
        </div>
      </div>
      <div class="row mt" style="margin-bottom: 8px">
        <label class="check"><input v-model="allChecked" type="checkbox"> Обрати всі</label>
        <label class="check"><input v-model="onlyMissing" type="checkbox"> Лише без відповіді</label>
        <span class="badge" :class="answered === pending.length ? 'badge-ok' : 'badge-wait'">Відповіді позначено: {{ answered }} з {{ pending.length }}</span>
        <button v-if="answered < pending.length" class="btn btn-sm" type="button" @click="nextMissing">До наступного без відповіді <Icon name="chevronRight" :size="16" /></button>
      </div>
      <p class="muted small">Клацніть на варіант, щоб позначити/зняти правильну відповідь. Жовті — без відповіді. Імпортуються лише обрані запитання з відповіддю.</p>
      <div v-for="{ item, n } in visible" :id="`item-${item._id}`" :key="item._id" class="parsed-item" :class="{ imported: item.imported, noanswer: !item.imported && !hasAnswer(item) }">
        <input v-model="selected" type="checkbox" :value="item._id" :disabled="item.imported" :aria-label="`Обрати запитання ${n + 1}`" style="width: 20px; height: 20px; margin-top: 4px">
        <div class="stack" style="min-width: 0">
          <div class="row" style="align-items: flex-start; flex-wrap: nowrap">
            <span class="q-num">{{ n + 1 }}</span>
            <textarea v-model="item.text" rows="2" :disabled="item.imported" aria-label="Текст запитання" style="min-height: 44px" />
            <span v-if="item.imported" class="badge badge-ok">імпортовано</span>
          </div>
          <img v-if="item.image" :src="item.image" class="thumb-sm" style="width: 120px; height: auto; cursor: zoom-in" alt="" @click="zoom = item.image">
          <div class="chips">
            <button v-for="(o, k) in item.options" :key="k" type="button" class="chip" :aria-pressed="o.correct" :disabled="item.imported" @click="toggleCorrect(item, k)">
              <img v-if="o.image" :src="o.image" alt="" style="height: 28px"> {{ o.text || "[зображення]" }}
            </button>
          </div>
          <div class="row small">
            <span class="muted">Тип:</span>
            <button type="button" class="chip" :aria-pressed="item.type === 'single'" :disabled="item.imported" @click="setType(item, 'single')">одна відповідь</button>
            <button type="button" class="chip" :aria-pressed="item.type === 'multiple'" :disabled="item.imported" @click="setType(item, 'multiple')">кілька відповідей</button>
          </div>
          <a v-if="item.sourceUrl" :href="item.sourceUrl" target="_blank" rel="noopener noreferrer" class="muted small">джерело</a>
        </div>
      </div>
    </template>
    <div v-else-if="job.status === 'done'" class="card empty mt">Запитань не знайдено. Перевірте селектори в журналі та спробуйте ще раз.</div>
    <Lightbox v-model="zoom" />
  </template>
</template>
