<script setup>
import { SUBJECTS, subjectStyle, FINAL_MARKS, FINAL_MARK_SHORT } from "../../lookups.js";
import { gameLabel } from "../../games/index.js";
import { ref, computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { auth, notifyError } from "../../store.js";
import { dateTime, timerLabel, plural } from "../../format.js";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const LEVEL_NAMES = { easy: "легкий", normal: "середній", hard: "складний" };
const items = ref([]);
const loading = ref(true);
const filter = ref("todo");
const now = ref(new Date());
const starting = ref("");

onMounted(load);
async function load() {
  loading.value = true;
  try {
    const res = await api.get("/api/student/assignments");
    items.value = res.assignments;
    now.value = new Date(res.now);
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
}

const last = (a) => a.attempts[a.attempts.length - 1];
const markList = (a) => a.attempts.filter((s) => s.mark !== null && s.mark !== undefined).map((s) => s.mark).join(", ");
const finalTitle = (a) => `Підсумкова оцінка — ${FINAL_MARKS[a.final.mode]}${a.final.mode === "average" ? ` (${String(a.final.exact).replace(".", ",")})` : ""}${a.final.pending ? ". Частину спроб ще перевіряє вчитель." : ""}`;
function state(a) {
  const l = last(a);
  if (!l) return "new";
  if (l.status === "in_progress" || l.status === "returned") return "todo";
  if (a.kind === "test" && a.attempts.length < a.test.maxAttempts) return "retry";
  if (a.kind === "geoquiz" && a.attempts.length < a.geoquiz.attempts) return "retry";
  if (a.kind === "play" && a.attempts.length < a.play.attempts) return "retry";
  return "done";
}
const isOverdue = (a) => a.dueAt && new Date(a.dueAt) < now.value;
const filtered = computed(() => items.value.filter((a) => (filter.value === "todo" ? state(a) !== "done" : state(a) === "done" || state(a) === "retry")));
const counts = computed(() => ({
  todo: items.value.filter((a) => state(a) !== "done").length,
  done: items.value.filter((a) => state(a) === "done" || state(a) === "retry").length
}));

async function open(a) {
  if (a.kind === "map") return router.push(`/student/map/${a.id}`);
  // «Вгадай на карті»: спроби вичерпано — вільна гра на тій самій карті.
  if (a.kind === "geoquiz") return router.push(state(a) === "done" ? `/geoquiz?map=${a.geoquiz.map}&level=${a.geoquiz.difficulty}` : `/geoquiz?a=${a.id}`);
  if (a.kind === "play") return state(a) === "done" ? router.push(`/student/play/${last(a).id}`) : openPlay(a);
  const l = last(a);
  // Гра: виконана — розбір спроби, інакше — гра (таймера немає, підтвердження не потрібне).
  if (a.game) return router.push(state(a) === "done" && l?.status !== "in_progress" ? `/student/test/${l.id}` : `/student/game/${a.id}`);
  if (l && l.status === "in_progress") return router.push(`/student/test/${l.id}`);
  if (state(a) === "done") return router.push(`/student/test/${l.id}`);
  const text = a.test.timer.mode !== "off" ? `Тест має обмеження часу: ${timerLabel(a.test.timer)}. Таймер почнеться одразу. Почати?` : "Почати тест?";
  if (!window.confirm(text)) return;
  starting.value = a.id;
  try {
    const { attempt } = await api.post(`/api/student/assignments/${a.id}/start`);
    router.push(`/student/test/${attempt.id}`);
  } catch (e) {
    notifyError(e);
    load();
  } finally {
    starting.value = "";
  }
}

// Гра з модуля «Ігри» відкривається на власній сторінці.
async function openPlay(a) {
  starting.value = a.id;
  try {
    window.location.href = (await api.post(`/api/student/assignments/${a.id}/play`)).url;
  } catch (e) {
    notifyError(e);
    starting.value = "";
    load();
  }
}

function action(a) {
  const s = state(a);
  const l = last(a);
  if (a.kind === "map") {
    if (!l) return "Почати";
    if (l.status === "in_progress") return "Продовжити";
    if (l.status === "returned") return "Доопрацювати";
    return "Переглянути";
  }
  if (a.kind === "geoquiz") {
    if (l?.status === "in_progress") return "Продовжити";
    if (s === "new") return "Грати";
    return s === "retry" ? "Грати ще раз" : "Потренуватися";
  }
  const game = a.game || a.kind === "play";
  if (l?.status === "in_progress") return "Продовжити";
  if (s === "new") return game ? "Грати" : "Почати тест";
  if (s === "retry") return game ? "Грати ще раз" : "Пройти ще раз";
  return "Результат";
}
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Привіт, {{ auth.user.name.split(" ").slice(-1)[0] }}!</h1>
    <button class="btn btn-sm" type="button" @click="load"><Icon name="refresh" :size="16" /> Оновити</button>
  </div>
  <div class="chips" style="margin: 12px 0 16px">
    <button type="button" class="chip" :aria-pressed="filter === 'todo'" @click="filter = 'todo'">До виконання ({{ counts.todo }})</button>
    <button type="button" class="chip" :aria-pressed="filter === 'done'" @click="filter = 'done'">Виконані ({{ counts.done }})</button>
  </div>

  <div v-if="loading" class="empty">Завантаження…</div>
  <div v-else-if="!filtered.length" class="card empty">
    {{ filter === "todo" ? "Нових завдань немає. Можна потренуватися з контурними картами!" : "Ще немає виконаних завдань." }}
    <div v-if="filter === 'todo'" class="mt row" style="justify-content: center"><RouterLink class="btn" to="/practice"><Icon name="map" :size="18" /> Тренування</RouterLink><RouterLink class="btn" to="/student/games"><Icon name="dice" :size="18" /> Ігри</RouterLink><a class="btn" href="/topo/"><Icon name="contours" :size="18" /> Топографічні карти</a></div>
  </div>
  <div v-else class="task-list">
    <article v-for="a in filtered" :key="a.id" class="task" :class="[`kind-${a.kind}`, { overdue: isOverdue(a) && state(a) !== 'done' }]">
      <div class="row between">
        <span class="badge" :class="a.kind === 'test' ? 'badge-ok' : 'badge-progress'">{{ a.kind === "map" ? "Контурна карта" : a.kind === "geoquiz" ? "📍 Вгадай на карті" : a.kind === "play" ? `${a.play.icon} Гра` : a.game ? `Гра ${gameLabel(a.game)}` : "Тест" }}</span>
        <StatusBadge v-if="last(a)" :status="last(a).status" :late="last(a).late" />
      </div>
      <h3><span class="subject-badge" :style="subjectStyle(a.subject)">{{ SUBJECTS[a.subject] }}</span> {{ a.title }}</h3>
      <p v-if="a.note" class="muted small mb0">{{ a.note }}</p>
      <div class="meta">
        <span v-if="a.dueAt" :class="{ 'error-text': isOverdue(a) && state(a) !== 'done' }"><Icon name="clock" :size="14" /> до {{ dateTime(a.dueAt) }}</span>
        <template v-if="a.kind === 'test'">
          <span>{{ a.test.questionCount }} {{ plural(a.test.questionCount, "запитання", "запитання", "запитань") }}</span>
          <span v-if="!a.game">{{ timerLabel(a.test.timer) }}</span>
          <span v-if="a.test.maxAttempts > 1">спроб: {{ a.attempts.length }}/{{ a.test.maxAttempts }}</span>
        </template>
        <template v-if="a.kind === 'geoquiz'">
          <span>рівень: {{ LEVEL_NAMES[a.geoquiz.difficulty] }}</span>
          <span>спроб: {{ a.attempts.length }}/{{ a.geoquiz.attempts }}</span>
        </template>
        <span v-if="a.kind === 'play'">спроб: {{ a.attempts.length }}/{{ a.play.attempts }}</span>
      </div>
      <p v-if="last(a)?.comment" class="small mb0"><b>Коментар учителя:</b> {{ last(a).comment }}</p>
      <div class="foot">
        <!-- Кілька спроб — підсумкова оцінка (середня, найкраща чи остання — як задав учитель). -->
        <span v-if="a.final && a.final.attempts > 1" class="final-mark" :title="finalTitle(a)">
          <span class="muted small">Підсумкова</span> <MarkBadge :mark="a.final.mark" />
          <span class="muted small">{{ FINAL_MARK_SHORT[a.final.mode] }} з {{ a.final.count }}: {{ markList(a) }}</span>
        </span>
        <MarkBadge v-else-if="last(a) && last(a).mark !== null" :mark="last(a).mark" />
        <span class="spacer" />
        <RouterLink v-if="a.kind === 'play' && state(a) === 'retry'" class="btn" :to="`/student/play/${last(a).id}`">Розбір</RouterLink>
        <button class="btn" :class="{ 'btn-primary': state(a) !== 'done' }" type="button" :disabled="starting === a.id || (isOverdue(a) && !a.allowLate && state(a) === 'new')" @click="open(a)">{{ action(a) }}</button>
      </div>
    </article>
  </div>
</template>

<style scoped>
.final-mark { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; }
</style>
