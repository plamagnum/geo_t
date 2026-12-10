<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { auth, notify, notifyError } from "../../store.js";
import { dateTime } from "../../format.js";
import { MAPS } from "../../outline/maps.js";
import OutlineEditor from "../../components/OutlineEditor.vue";
import MapLegend from "../../components/MapLegend.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";
import Icon from "../../components/Icon.vue";

const route = useRoute();
const router = useRouter();
const info = ref(null);
const error = ref("");
const editor = ref(null);
const saveState = ref("");
const busy = ref(false);
let timer = 0;
let pending = null;

const sub = computed(() => info.value?.submission);
const editable = computed(() => !sub.value || sub.value.status === "in_progress" || sub.value.status === "returned");
const overdue = computed(() => info.value?.assignment.dueAt && new Date(info.value.assignment.dueAt) < new Date());
const blocked = computed(() => overdue.value && !info.value.assignment.allowLate);
const backupKey = computed(() => `kontur-task:${auth.user.id}:${route.params.id}`);

onMounted(async () => {
  try {
    info.value = await api.get(`/api/student/assignments/${route.params.id}/map`);
    // Якщо сервер не встиг зберегти останні зміни — відновлюємо з пристрою.
    const local = localStorage.getItem(backupKey.value);
    if (local && editable.value) {
      const saved = JSON.parse(local);
      const serverCount = info.value.submission?.objects?.length || 0;
      if (saved.objects?.length && saved.objects.length !== serverCount && window.confirm("Знайдено незбережені позначки з цього пристрою. Відновити їх?")) {
        info.value.submission = { ...(info.value.submission || { status: "in_progress" }), objects: saved.objects };
        queueSave(saved.objects);
      }
    }
  } catch (e) {
    error.value = e.message;
  }
});

function queueSave(objects) {
  if (!editable.value) return;
  pending = objects;
  saveState.value = "Є незбережені зміни…";
  try { localStorage.setItem(backupKey.value, JSON.stringify({ objects, at: Date.now() })); } catch { /* сховище повне */ }
  clearTimeout(timer);
  timer = setTimeout(flush, 1500);
}

async function flush() {
  if (!pending) return;
  const objects = pending;
  pending = null;
  saveState.value = "Збереження…";
  try {
    const res = await api.put(`/api/student/assignments/${route.params.id}/map`, { objects });
    info.value.submission = res.submission;
    saveState.value = `Збережено о ${new Date().toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}`;
  } catch (e) {
    pending = pending || objects;
    saveState.value = "Не вдалося зберегти — повторимо";
    if (e.status !== 409) timer = setTimeout(flush, 5000);
    else notifyError(e);
  }
}

async function submit() {
  const objects = editor.value.getObjects();
  if (!objects.length && !window.confirm("На карті немає жодної позначки. Усе одно здати?")) return;
  if (objects.length && !window.confirm("Здати роботу вчителю? Після здачі змінювати її не можна.")) return;
  busy.value = true;
  clearTimeout(timer);
  pending = null;
  try {
    const caption = { header: `${info.value.mapWork.title}`, footer: `${auth.user.name}, ${auth.user.grade}${auth.user.classLetter ? `-${auth.user.classLetter}` : ""} клас` };
    let image = editor.value.imageDataUrl(caption);
    // Дуже насичена карта (багато мазків пензлика й балончика) дає важкий PNG — тоді знімок менший.
    if (image.length > 6_000_000) image = editor.value.imageDataUrl({ ...caption, width: 1200 });
    const res = await api.post(`/api/student/assignments/${route.params.id}/map/submit`, { objects, image });
    info.value = res;
    localStorage.removeItem(backupKey.value);
    notify("Роботу здано!");
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}

onBeforeUnmount(() => {
  clearTimeout(timer);
  flush();
});
</script>

<template>
  <div v-if="error" class="alert alert-error">{{ error }} <RouterLink to="/student">До завдань</RouterLink></div>
  <div v-else-if="!info" class="empty">Завантаження…</div>
  <template v-else>
    <div class="row" style="margin-bottom: 8px">
      <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/student')"><Icon name="back" :size="16" /> Завдання</button>
    </div>
    <div class="row between">
      <h1 class="mb0">{{ info.assignment.title }}</h1>
      <div class="row">
        <StatusBadge v-if="sub" :status="sub.status" :late="sub.late" />
        <MarkBadge v-if="sub && sub.mark !== null && sub.mark !== undefined" :mark="sub.mark" />
      </div>
    </div>
    <p class="muted">
      Основа: {{ MAPS[info.mapWork.baseMap]?.title }}<template v-if="info.assignment.dueAt"> · здати до {{ dateTime(info.assignment.dueAt) }}</template>
      <template v-if="sub?.submittedAt"> · здано {{ dateTime(sub.submittedAt) }}</template>
    </p>
    <div v-if="sub?.comment" class="alert" :class="sub.status === 'returned' ? 'alert-warn' : 'alert-ok'" style="margin-bottom: 12px">
      <b>{{ sub.status === "returned" ? "Повернено на доопрацювання" : "Коментар учителя" }}:</b> {{ sub.comment }}
    </div>
    <div v-if="blocked && editable" class="alert alert-error" style="margin-bottom: 12px">Термін здачі минув — здати роботу вже не можна.</div>

    <div class="outline-layout">
      <OutlineEditor ref="editor" :map-key="info.mapWork.baseMap" :objects="sub?.objects || []" :read-only="!editable" :palette="info.mapWork.palette" :allow-reference="sub?.status === 'checked'" @change="queueSave" />
      <aside class="stack">
        <div class="card">
          <h3>Завдання</h3>
          <p v-if="info.mapWork.instructions" style="white-space: pre-line">{{ info.mapWork.instructions }}</p>
          <ol v-if="info.mapWork.tasks.length" class="tasks-list"><li v-for="(t, i) in info.mapWork.tasks" :key="i">{{ t }}</li></ol>
          <p v-if="info.assignment.note" class="muted small">{{ info.assignment.note }}</p>
        </div>
        <div v-if="editable" class="card stack">
          <button class="btn btn-primary btn-block" type="button" :disabled="busy || blocked" @click="submit"><Icon name="send" :size="18" /> {{ busy ? "Надсилання…" : "Здати роботу" }}</button>
          <p class="muted small mb0">{{ saveState || "Позначки зберігаються автоматично." }}</p>
        </div>
        <div class="card">
          <h3>Умовні знаки</h3>
          <MapLegend />
        </div>
      </aside>
    </div>
  </template>
</template>
