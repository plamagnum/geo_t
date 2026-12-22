<script setup>
import { ref, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { dateTime, duration } from "../../format.js";
import { uaInfo, deviceIcon } from "../../ua.js";
import { MAPS } from "../../outline/maps.js";
import { classLabel, SUBJECTS } from "../../lookups.js";
import { gameLabel } from "../../games/index.js";
import OutlineEditor from "../../components/OutlineEditor.vue";
import PlayReview from "../../components/PlayReview.vue";
import GeoQuizMap from "../../components/GeoQuizMap.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";
import Icon from "../../components/Icon.vue";
import QuestionView from "../../components/QuestionView.vue";
import { answerOf } from "../../questionTypes.js";

const route = useRoute();
const router = useRouter();
const sub = ref(null);
const error = ref("");
const form = ref({ mark: null, comment: "" });
const busy = ref(false);

async function load() {
  sub.value = null;
  error.value = "";
  try {
    sub.value = (await api.get(`/api/admin/submissions/${route.params.id}`)).submission;
    form.value = { mark: sub.value.mark, comment: sub.value.comment || "" };
  } catch (e) {
    error.value = e.message;
  }
}
watch(() => route.params.id, load, { immediate: true });

// «Вгадай на карті»: карта з позначками, які регіони знайдено з першої спроби.
const geoMap = ref(null);
const GEO_LEVELS = { easy: "легкий", normal: "середній", hard: "складний" };
watch(() => sub.value?.geoquiz?.mapId, async (id) => {
  geoMap.value = null;
  if (id) try { geoMap.value = await api.get(`/api/geoquiz/maps/${encodeURIComponent(id)}`); } catch { /* карта недоступна */ }
});
const geoMissedNames = computed(() => {
  const g = sub.value?.geoquiz;
  if (!g || !g.missed) return [];
  return g.missed.map((id) => g.labels[id]).filter(Boolean);
});
const geoNotFound = computed(() => {
  const g = sub.value?.geoquiz;
  if (!g || g.status === "playing") return [];
  const solved = new Set(g.solved);
  return Object.keys(g.labels).filter((id) => !solved.has(id)).map((id) => g.labels[id]);
});
const spent = computed(() => (sub.value?.submittedAt ? (new Date(sub.value.submittedAt) - new Date(sub.value.startedAt)) / 1000 : null));

async function save(status) {
  if (status === "checked" && !form.value.mark) return notifyError(new Error("Оберіть оцінку"));
  if (status === "returned" && !form.value.comment.trim()) return notifyError(new Error("Напишіть, що потрібно виправити"));
  busy.value = true;
  try {
    const { submission } = await api.patch(`/api/admin/submissions/${sub.value.id}`, { mark: form.value.mark, comment: form.value.comment, status });
    Object.assign(sub.value, submission);
    notify(status === "returned" ? "Роботу повернено учневі" : "Збережено");
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}

// Завдання з програмування: зарахувати результати перевірки у браузері вчителя.
async function applyRecheck(item, passed) {
  try {
    const res = await api.post(`/api/admin/submissions/${sub.value.id}/recheck`, { question: item.view.id, passed });
    const fresh = (await api.get(`/api/admin/submissions/${sub.value.id}`)).submission;
    sub.value.items = fresh.items;
    Object.assign(sub.value, { score: fresh.score, percent: fresh.percent, mark: fresh.mark });
    form.value.mark = res.mark;
    notify(`Бали перераховано: ${res.score} з ${fresh.maxScore}`);
  } catch (e) { notifyError(e); }
}

async function nextToCheck() {
  try {
    const res = await api.get("/api/admin/submissions", { status: "submitted", limit: 5 });
    const next = res.submissions.find((s) => s.id !== sub.value?.id);
    if (next) router.push(`/admin/results/${next.id}`);
    else notify("Більше немає робіт на перевірці");
  } catch (e) { notifyError(e); }
}

async function remove() {
  if (!window.confirm("Видалити цю роботу? Учень зможе виконати завдання заново.")) return;
  try {
    await api.del(`/api/admin/submissions/${sub.value.id}`);
    notify("Роботу видалено");
    router.push("/admin/results");
  } catch (e) { notifyError(e); }
}

</script>

<template>
  <div v-if="error" class="alert alert-error">{{ error }}</div>
  <div v-else-if="!sub" class="empty">Завантаження…</div>
  <template v-else>
    <div class="row between">
      <div class="row">
        <button class="btn btn-ghost btn-sm" type="button" @click="router.back()"><Icon name="back" :size="16" /> Назад</button>
        <h1 class="mb0">{{ sub.assignment?.title }}</h1>
      </div>
      <div class="row">
        <button class="btn btn-sm" type="button" @click="nextToCheck">Наступна на перевірку <Icon name="chevronRight" :size="16" /></button>
        <button class="btn btn-sm btn-danger" type="button" @click="remove"><Icon name="trash" :size="16" /> Видалити роботу</button>
      </div>
    </div>
    <p class="muted">
      <b>{{ sub.student?.name }}</b> ({{ classLabel(sub.grade, sub.classLetter) }}<template v-if="sub.schoolName">, {{ sub.schoolName }}</template>, {{ sub.student?.login }}) · {{ SUBJECTS[sub.subject] }}, {{ sub.kind === "map" ? "контурна карта" : sub.kind === "geoquiz" ? "вгадай на карті" : sub.kind === "play" ? "гра" : sub.game ? `гра ${gameLabel(sub.game)}` : "тест" }}<template v-if="sub.attempt > 1">, спроба {{ sub.attempt }}</template>
      · здано {{ dateTime(sub.submittedAt) }}<template v-if="sub.assignment?.dueAt"> (термін {{ dateTime(sub.assignment.dueAt) }})</template>
      <template v-if="sub.kind === 'test' && spent !== null"> · витрачено {{ duration(spent) }}</template>
    </p>
    <div class="row" style="margin-bottom: 12px"><StatusBadge :status="sub.status" :late="sub.late" /><span v-if="sub.autoSubmitted" class="badge">здано автоматично (час вийшов)</span></div>
    <details v-if="sub.clients?.length" class="card devices" :open="sub.clients.length > 1" style="margin-bottom: 12px">
      <summary><b>Пристрої:</b> {{ sub.clients.length }}<span v-if="sub.clients.length > 1" class="badge badge-wait" style="margin-left: 6px">⚠ робота виконувалася з кількох пристроїв</span></summary>
      <table class="table small mt">
        <thead><tr><th>IP-адреса</th><th>Пристрій</th><th>Перший запит</th><th>Останній</th><th>Запитів</th></tr></thead>
        <tbody>
          <tr v-for="(c, i) in sub.clients" :key="i">
            <td><RouterLink :to="`/admin/activity?ip=${encodeURIComponent(c.ip)}`">{{ c.ip || "—" }}</RouterLink></td>
            <td :title="c.ua">{{ deviceIcon(c.ua) }} {{ uaInfo(c.ua).label }}</td>
            <td class="nowrap">{{ dateTime(c.firstAt) }}</td>
            <td class="nowrap">{{ dateTime(c.lastAt) }}</td>
            <td>{{ c.hits }}</td>
          </tr>
        </tbody>
      </table>
      <p class="muted small mb0"><RouterLink :to="`/admin/activity?student=${sub.student?.id}`">Увесь журнал учня →</RouterLink></p>
    </details>

    <div class="outline-layout">
      <div>
        <!-- Тест -->
        <template v-if="sub.kind === 'test'">
          <div v-if="sub.status === 'in_progress'" class="alert alert-info">Учень ще виконує тест.</div>
          <template v-for="(item, i) in sub.items" :key="i">
            <QuestionView v-if="item.view" :question="item.view" :number="i + 1" :answer="answerOf(item.view)" review teacher answer-label="відповідь учня" @recheck="applyRecheck(item, $event)" />
            <article v-else class="question"><p class="muted mb0">{{ i + 1 }}. Запитання було видалено з банку.</p></article>
          </template>
        </template>

        <!-- Вгадай на карті -->
        <template v-else-if="sub.kind === 'geoquiz'">
          <div v-if="!sub.geoquiz" class="alert alert-info">Дані гри не збереглися.</div>
          <template v-else>
            <div v-if="sub.geoquiz.status === 'playing'" class="alert alert-info">Учень ще грає.</div>
            <div class="card" style="margin-bottom: 12px">
              <p class="mb0"><b>{{ sub.geoquiz.title }}</b>, {{ GEO_LEVELS[sub.geoquiz.difficulty] }} рівень ·
                {{ sub.geoquiz.status === "finished" ? "карту пройдено" : sub.geoquiz.status === "failed" ? "закінчилися життя" : "у процесі" }}</p>
              <p class="mb0">Відгадано <b>{{ sub.geoquiz.solved.length }} з {{ sub.geoquiz.total }}</b>, з першої спроби — <b>{{ sub.geoquiz.firstTry }}</b> ({{ sub.geoquiz.percent }}%), помилок — <b>{{ sub.geoquiz.mistakes }}</b>, час — <b>{{ duration(sub.geoquiz.seconds) }}</b>.</p>
              <p v-if="geoMissedNames.length" class="small mb0"><b>З помилкою:</b> {{ geoMissedNames.join(", ") }}</p>
              <p v-if="geoNotFound.length" class="small mb0"><b>Не знайдено:</b> {{ geoNotFound.join(", ") }}</p>
            </div>
            <GeoQuizMap v-if="geoMap" :map="geoMap" :solved="sub.geoquiz.solved" :labels="sub.geoquiz.labels" :missed="sub.geoquiz.status === 'playing' ? null : sub.geoquiz.missed" disabled />
          </template>
        </template>

        <!-- Гра з модуля «Ігри» -->
        <template v-else-if="sub.kind === 'play'">
          <div v-if="!sub.play" class="alert alert-info">Учень ще грає.</div>
          <PlayReview v-else :play="sub.play" />
        </template>

        <!-- Контурна карта -->
        <template v-else>
          <OutlineEditor :map-key="sub.mapWork?.baseMap || 'world'" :objects="sub.objects" read-only allow-answers allow-reference :palette="sub.mapWork?.palette" :export-name="`${sub.student?.name}, ${classLabel(sub.grade, sub.classLetter)} клас`" />
          <p v-if="sub.mapImage" class="small"><a :href="sub.mapImage" target="_blank" rel="noopener">Відкрити знімок, надісланий учнем</a></p>
        </template>
      </div>

      <aside class="stack">
        <div class="card stack">
          <h3>Оцінювання</h3>
          <p v-if="sub.kind !== 'map' && sub.score !== null" class="mb0">Автоматично: {{ sub.score }} з {{ sub.maxScore }} балів ({{ sub.percent }}%) → <MarkBadge :mark="sub.mark" /></p>
          <div>
            <span class="label">Оцінка (1–12)</span>
            <div class="chips">
              <button v-for="m in 12" :key="m" type="button" class="chip" style="min-width: 44px; justify-content: center; padding: 0" :aria-pressed="form.mark === m" @click="form.mark = m">{{ m }}</button>
            </div>
          </div>
          <label class="field"><span>Коментар для учня</span><textarea v-model="form.comment" rows="4" maxlength="3000" placeholder="Що добре, що варто виправити…" /></label>
          <button class="btn btn-primary btn-block" type="button" :disabled="busy || sub.status === 'in_progress'" @click="save('checked')"><Icon name="check" :size="18" /> Зарахувати з оцінкою</button>
          <button v-if="sub.kind === 'map'" class="btn btn-block" type="button" :disabled="busy" @click="save('returned')"><Icon name="undo" :size="18" /> Повернути на доопрацювання</button>
          <p v-if="sub.checkedAt" class="muted small mb0">Перевірено {{ dateTime(sub.checkedAt) }}</p>
        </div>
        <div v-if="sub.kind === 'map' && sub.mapWork" class="card">
          <h3>Завдання ({{ MAPS[sub.mapWork.baseMap]?.title }})</h3>
          <p v-if="sub.mapWork.instructions" class="small">{{ sub.mapWork.instructions }}</p>
          <ol class="tasks-list small"><li v-for="(t, i) in sub.mapWork.tasks" :key="i">{{ t }}</li></ol>
          <p class="muted small mb0">Увімкніть «Показати відповіді» під картою, щоб порівняти з еталонними підписами.</p>
        </div>
      </aside>
    </div>
  </template>
</template>
