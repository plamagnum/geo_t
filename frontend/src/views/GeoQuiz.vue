<script setup>
// «Вгадай на карті» (з geo_q): країни материків, області й штати, гори, річки, озера, моря.
// Хід гри веде сервер. ?a=<id завдання> — гра за завданням учителя (оцінка в журнал).
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api.js";
import { auth, notifyError } from "../store.js";
import { classLabel } from "../lookups.js";
import GeoQuizMap from "../components/GeoQuizMap.vue";
import MarkBadge from "../components/MarkBadge.vue";
import Icon from "../components/Icon.vue";

const route = useRoute();
const router = useRouter();
const LEVELS = {
  easy: { label: "Легкий", icon: "🙂" },
  normal: { label: "Середній", icon: "😐" },
  hard: { label: "Складний", icon: "🔥" }
};
const GROUPS = [
  { key: "continent", title: "Материки — країни" },
  { key: "country", title: "Країни — області, штати, провінції" },
  { key: "physical", title: "Фізична географія" }
];

const maps = ref([]);
const rules = ref({});
const mine = ref([]);
const difficulty = ref(localStorage.getItem("geoquiz:level") || "normal");
watch(difficulty, (v) => localStorage.setItem("geoquiz:level", v));
const geometry = ref(null);
const run = ref(null);
const assignment = ref(null);
const loading = ref(true);
const busy = ref(false);
const feedback = ref(null);
const wrongId = ref("");
const correctId = ref("");
const leaderboard = ref([]);
const error = ref("");
const home = computed(() => (auth.user?.role === "admin" ? "/admin/geoquiz" : "/student"));
const assignmentId = computed(() => (typeof route.query.a === "string" ? route.query.a : ""));

const ruleText = (key) => {
  const r = rules.value[key];
  if (!r) return "";
  return [r.lives ? `${r.lives} ${r.lives < 5 ? "життя" : "життів"}` : "без обмеження життів", r.allowSkip ? "можна пропускати" : "", r.turnLimit ? `${r.turnLimit} с на хід` : "", r.showLabels ? "підписи відгаданих" : "без підписів"].filter(Boolean).join(" · ");
};
const bestOf = (mapId) => mine.value.filter((m) => m.mapId === mapId).reduce((acc, m) => ({ ...acc, [m.difficulty]: m }), {});
const grouped = computed(() => GROUPS.map((g) => ({ ...g, items: maps.value.filter((m) => m.category === g.key) })).filter((g) => g.items.length));
const current = computed(() => maps.value.find((m) => m.id === run.value?.mapId) || null);
const ended = computed(() => run.value && run.value.status !== "playing");

// Таймери: загальний час гри і (на складному рівні) час на хід.
const seconds = ref(0);
const turnLeft = ref(0);
let tick = null;
let timeoutSent = false;
function startClock() {
  clearInterval(tick);
  seconds.value = run.value?.seconds || 0;
  turnLeft.value = run.value?.turnLeft || 0;
  timeoutSent = false;
  if (!run.value || ended.value) return;
  tick = setInterval(() => {
    seconds.value += 1;
    if (run.value.turnLimit && !busy.value) {
      turnLeft.value = Math.max(0, turnLeft.value - 1);
      if (!turnLeft.value && !timeoutSent) sendTimeout();
    }
  }, 1000);
}
onBeforeUnmount(() => clearInterval(tick));
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function setRun(next, { restartClock = false } = {}) {
  const turnChanged = !run.value || next.target !== run.value.target || next.status !== run.value.status || restartClock;
  run.value = next;
  if (!assignmentId.value) localStorage.setItem("geoquiz:run", next.status === "playing" ? String(next.id) : "");
  if (ended.value) {
    clearInterval(tick);
    seconds.value = next.seconds;
    loadLeaderboard();
    loadMine();
  } else if (turnChanged) {
    turnLeft.value = next.turnLeft;
    timeoutSent = false;
  }
}

async function loadGeometry(mapId) {
  if (geometry.value?.id === mapId) return;
  geometry.value = null;
  geometry.value = await api.get(`/api/geoquiz/maps/${encodeURIComponent(mapId)}`);
}
async function loadLeaderboard() {
  if (!run.value) return;
  try {
    leaderboard.value = (await api.get("/api/geoquiz/leaderboard", { mapId: run.value.mapId, difficulty: run.value.difficulty })).rows;
  } catch { leaderboard.value = []; }
}
async function loadMine() {
  try { mine.value = (await api.get("/api/geoquiz/mine")).best; } catch { /* не критично */ }
}

onMounted(async () => {
  try {
    const cat = await api.get("/api/geoquiz/catalog");
    maps.value = cat.maps;
    rules.value = cat.rules;
    loadMine();
    if (assignmentId.value) {
      const res = await api.post(`/api/student/assignments/${assignmentId.value}/geoquiz`);
      assignment.value = res.assignment;
      await loadGeometry(res.run.mapId);
      setRun(res.run, { restartClock: true });
      startClock();
      loadLeaderboard();
    } else {
      const saved = localStorage.getItem("geoquiz:run");
      const pre = typeof route.query.map === "string" ? route.query.map : "";
      if (saved && !pre) {
        try {
          const res = await api.get(`/api/geoquiz/runs/${saved}`);
          if (res.run.status === "playing" && maps.value.some((m) => m.id === res.run.mapId)) {
            difficulty.value = res.run.difficulty;
            await loadGeometry(res.run.mapId);
            setRun(res.run, { restartClock: true });
            startClock();
            loadLeaderboard();
          }
        } catch { localStorage.removeItem("geoquiz:run"); }
      }
      if (pre && maps.value.some((m) => m.id === pre)) {
        if (LEVELS[route.query.level]) difficulty.value = route.query.level;
        await start(pre);
      }
    }
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
});

async function start(mapId) {
  if (run.value && !ended.value && run.value.solved.length && !window.confirm("Почати нову гру? Поточну буде покинуто.")) return;
  busy.value = true;
  feedback.value = null;
  try {
    await loadGeometry(mapId);
    const res = await api.post("/api/geoquiz/runs", { mapId, difficulty: difficulty.value });
    setRun(res.run, { restartClock: true });
    startClock();
    loadLeaderboard();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}
function changeLevel(key) {
  difficulty.value = key;
  if (run.value && !assignment.value) start(run.value.mapId);
}
function chooseOther() {
  if (run.value && !ended.value && run.value.solved.length && !window.confirm("Покинути поточну гру?")) return;
  run.value = null;
  geometry.value = null;
  clearInterval(tick);
  localStorage.setItem("geoquiz:run", "");
}

let flash = null;
async function select(regionId) {
  if (!run.value || ended.value || busy.value) return;
  if (run.value.solved.includes(regionId)) return;
  busy.value = true;
  try {
    const res = await api.post(`/api/geoquiz/runs/${run.value.id}/answer`, { region: regionId });
    clearTimeout(flash);
    if (res.result === "correct") {
      correctId.value = regionId;
      wrongId.value = "";
      feedback.value = { ok: true, text: `Правильно! Це ${res.target}.` };
      flash = setTimeout(() => { correctId.value = ""; }, 700);
    } else if (res.result === "wrong") {
      wrongId.value = regionId;
      feedback.value = { ok: false, text: `Ні, це ${res.clicked}. Шукайте: ${res.target}.` };
      flash = setTimeout(() => { wrongId.value = ""; }, 1000);
    } else {
      feedback.value = { ok: false, text: `Час вийшов: ${res.target}.` };
    }
    setRun(res.run);
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}
async function skip() {
  if (busy.value) return;
  busy.value = true;
  try {
    setRun((await api.post(`/api/geoquiz/runs/${run.value.id}/skip`)).run);
    feedback.value = null;
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}
async function sendTimeout() {
  timeoutSent = true;
  try {
    const res = await api.post(`/api/geoquiz/runs/${run.value.id}/timeout`);
    if (res.result === "timeout") feedback.value = { ok: false, text: `Час вийшов: ${res.target}.` };
    setRun(res.run, { restartClock: res.result === "early" });
  } catch (e) {
    notifyError(e);
  }
}
async function again() {
  if (assignment.value) {
    try {
      const res = await api.post(`/api/student/assignments/${assignmentId.value}/geoquiz`);
      assignment.value = res.assignment;
      setRun(res.run, { restartClock: true });
      startClock();
      feedback.value = null;
    } catch (e) {
      notifyError(e);
    }
    return;
  }
  start(run.value.mapId);
}

const hearts = computed(() => (run.value?.maxLives ? "❤️".repeat(run.value.lives) + "🤍".repeat(run.value.maxLives - run.value.lives) : ""));
const attemptsLeft = computed(() => (assignment.value ? assignment.value.attempts - assignment.value.used : 0));
const isMe = (row) => String(row.user) === String(auth.user?.id || auth.user?._id);
</script>

<template>
  <header class="topbar">
    <RouterLink :to="home" class="brand"><img src="/favicon.svg" alt=""><span>Вгадай на карті</span></RouterLink>
    <nav><a v-if="run && current" class="active">{{ current.flag }} {{ current.title }}</a></nav>
    <RouterLink :to="assignment ? '/student' : home" class="btn btn-light btn-sm"><Icon name="back" :size="16" /> {{ assignment ? "До завдань" : "До кабінету" }}</RouterLink>
  </header>
  <main class="page page-wide geoquiz">
    <p v-if="loading" class="muted">Завантаження…</p>
    <div v-else-if="error" class="card"><p class="alert alert-error">{{ error }}</p><RouterLink :to="home" class="btn">Назад</RouterLink></div>

    <!-- Вибір карти -->
    <template v-else-if="!run">
      <div class="row between">
        <h1 class="mb0">Вгадай на карті</h1>
        <div class="chips" role="radiogroup" aria-label="Рівень складності">
          <button v-for="(l, key) in LEVELS" :key="key" type="button" class="chip" role="radio" :aria-checked="difficulty === key" :aria-pressed="difficulty === key" @click="difficulty = key">{{ l.icon }} {{ l.label }}</button>
        </div>
      </div>
      <p class="muted">{{ LEVELS[difficulty].label }} рівень: {{ ruleText(difficulty) }}. Оберіть карту — і знаходьте на ній те, що назве гра.</p>
      <section v-for="g in grouped" :key="g.key" class="gq-group">
        <h2>{{ g.title }}</h2>
        <div class="gq-cards">
          <button v-for="m in g.items" :key="m.id" type="button" class="gq-card" :disabled="busy" @click="start(m.id)">
            <span class="gq-card-title">{{ m.flag }} {{ m.title }}</span>
            <span class="muted small">{{ m.subtitle }}</span>
            <span class="gq-best">
              <span v-for="(b, key) in bestOf(m.id)" :key="key" class="badge" :class="b.completed ? 'badge-ok' : 'badge-wait'" :title="`${LEVELS[key].label}: найкраще ${b.best}%, ігор ${b.games}`">{{ LEVELS[key].icon }} {{ b.best }}%</span>
            </span>
          </button>
        </div>
      </section>
      <p v-if="!maps.length" class="card empty">Учитель ще не відкрив жодної карти.</p>
    </template>

    <!-- Гра -->
    <template v-else>
      <div class="row between gq-head">
        <div>
          <h1 class="mb0">{{ assignment ? assignment.title : current?.title }}</h1>
          <p class="muted small mb0">
            {{ current?.subtitle }} · {{ LEVELS[run.difficulty].icon }} {{ LEVELS[run.difficulty].label }}
            <template v-if="assignment"> · завдання, спроба {{ assignment.used }} з {{ assignment.attempts }}</template>
          </p>
        </div>
        <div v-if="!assignment" class="row">
          <div class="chips">
            <button v-for="(l, key) in LEVELS" :key="key" type="button" class="chip" :aria-pressed="run.difficulty === key" :title="ruleText(key)" @click="changeLevel(key)">{{ l.icon }} {{ l.label }}</button>
          </div>
          <button class="btn btn-sm" type="button" @click="chooseOther"><Icon name="map" :size="16" /> Інша карта</button>
        </div>
      </div>
      <p v-if="assignment?.note" class="alert alert-info small">{{ assignment.note }}</p>

      <div class="gq-stats" aria-live="polite">
        <span class="gq-pill">Відгадано <b>{{ run.solved.length }} / {{ run.total }}</b></span>
        <span class="gq-pill">З першої спроби <b>{{ run.firstTry }}</b></span>
        <span v-if="run.maxLives" class="gq-pill" :title="`Життя: ${run.lives} з ${run.maxLives}`">{{ hearts }}</span>
        <span class="gq-pill gq-pill-bad">Помилок <b>{{ run.mistakes }}</b></span>
        <span class="gq-pill">⏱ {{ clock(seconds) }}</span>
      </div>

      <section v-if="!ended" class="gq-prompt card">
        <div class="gq-prompt-row">
          <span class="muted">Знайдіть на карті:</span>
          <b class="gq-target">{{ run.target }}</b>
          <span v-if="run.turnLimit" class="gq-turn" :class="{ urgent: turnLeft <= 5 }">⏳ {{ turnLeft }} с</span>
          <button v-if="run.allowSkip" class="btn btn-sm btn-ghost" type="button" :disabled="busy" @click="skip">Пропустити</button>
        </div>
        <p v-if="feedback" class="gq-feedback" :class="feedback.ok ? 'ok' : 'bad'">{{ feedback.text }}</p>
      </section>

      <section v-else class="card gq-finish" :class="{ fail: run.status === 'failed' }">
        <h2>{{ run.status === "finished" ? "Карту пройдено! 🎉" : "Життя закінчилися" }}</h2>
        <p>
          Відгадано <b>{{ run.solved.length }} з {{ run.total }}</b> за <b>{{ clock(run.seconds) }}</b>,
          з першої спроби — <b>{{ run.firstTry }}</b> ({{ run.percent }}%), помилок — <b>{{ run.mistakes }}</b>.
        </p>
        <p v-if="run.mark" class="row">Оцінка за завдання: <MarkBadge :mark="run.mark" /></p>
        <p class="muted small">На карті тепер підписано все: <span class="gq-key solved" /> з першої спроби, <span class="gq-key late" /> з помилкою, <span class="gq-key unsolved" /> не знайдено.</p>
        <div class="row">
          <button v-if="!assignment || attemptsLeft > 0" class="btn btn-primary" type="button" @click="again"><Icon name="refresh" :size="18" /> {{ assignment ? `Ще спроба (залишилось ${attemptsLeft})` : "Грати знову" }}</button>
          <button v-if="!assignment" class="btn" type="button" @click="chooseOther"><Icon name="map" :size="18" /> Інша карта</button>
          <RouterLink v-else to="/student" class="btn"><Icon name="list" :size="18" /> До завдань</RouterLink>
        </div>
      </section>

      <GeoQuizMap v-if="geometry" :map="geometry" :solved="run.solved" :labels="run.labels" :show-labels="run.showLabels" :wrong-id="wrongId" :correct-id="correctId" :missed="ended ? run.missed : null" :disabled="busy && !ended" @select="select" />
      <p v-else class="muted">Завантаження карти…</p>

      <section class="card mt">
        <h3>Рекорди: {{ current?.title }}, {{ LEVELS[run.difficulty].label.toLowerCase() }} рівень</h3>
        <p v-if="!leaderboard.length" class="muted mb0">Ще ніхто не завершив цю карту на цьому рівні. Будьте першими!</p>
        <div v-else class="table-wrap">
          <table class="table responsive">
            <thead><tr><th>#</th><th>Гравець</th><th>З першої спроби</th><th>Відгадано</th><th>Помилок</th><th>Час</th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in leaderboard" :key="r.user" :class="{ 'gq-me': isMe(r) }">
                <td data-label="#">{{ ["🥇", "🥈", "🥉"][i] || i + 1 }}</td>
                <td data-label="Гравець">{{ r.name }} <span class="muted small">{{ r.teacher ? "учитель" : classLabel(r.grade, r.classLetter) }}</span></td>
                <td data-label="З першої спроби"><b>{{ r.percent }}%</b></td>
                <td data-label="Відгадано">{{ r.solved }}/{{ r.total }}<span v-if="r.completed" class="badge badge-ok" style="margin-left: 6px">пройдено</span></td>
                <td data-label="Помилок">{{ r.mistakes }}</td>
                <td data-label="Час">{{ clock(r.seconds) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="muted small mb0">Найкращий результат кожного гравця{{ auth.user?.role === "admin" ? "" : " вашої школи" }}.</p>
      </section>
    </template>
  </main>
</template>

<style scoped>
.gq-group h2 { margin: 18px 0 10px; font-size: 1.1rem; }
.gq-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
.gq-card { display: grid; gap: 4px; align-content: start; min-height: 96px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); font: inherit; text-align: left; cursor: pointer; box-shadow: var(--shadow); }
.gq-card:hover { border-color: var(--accent); background: var(--accent-light); }
.gq-card-title { font-weight: 700; }
.gq-best { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.gq-head { margin-bottom: 10px; }
.gq-stats { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.gq-pill { padding: 5px 11px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); font-size: .92rem; }
.gq-pill-bad b { color: var(--bad); }
.gq-prompt { position: sticky; top: 8px; z-index: 2; margin-bottom: 10px; padding: 12px 16px; }
.gq-prompt-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.gq-target { font-size: 1.45rem; color: var(--accent-dark); }
.gq-turn { padding: 3px 10px; border-radius: 999px; background: var(--warn-light); color: var(--warn); font-weight: 700; }
.gq-turn.urgent { background: var(--bad-light); color: var(--bad); }
.gq-feedback { margin: 6px 0 0; font-weight: 600; }
.gq-feedback.ok { color: var(--accent-dark); }
.gq-feedback.bad { color: var(--bad); }
.gq-finish { margin-bottom: 10px; border-color: #b8d9c4; background: var(--accent-light); }
.gq-finish.fail { border-color: #e7c2bd; background: var(--bad-light); }
.gq-finish h2 { margin-top: 0; }
.gq-key { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -1px; }
.gq-key.solved { background: #3fae6a; }
.gq-key.late { background: #f2b84b; }
.gq-key.unsolved { background: #e98a7d; }
.gq-me td { background: var(--accent-light); font-weight: 600; }
@media (max-width: 640px) {
  .gq-head h1 { font-size: 1.35rem; }
  .gq-head .chip { padding: 4px 10px; font-size: .85rem; }
  .gq-head .btn-sm { padding: 4px 10px; }
  .gq-stats { gap: 4px; margin-bottom: 8px; }
  .gq-pill { padding: 3px 8px; font-size: .8rem; }
  .gq-prompt { padding: 8px 12px; }
  .gq-prompt-row { gap: 6px 10px; }
  .gq-prompt-row > .muted { font-size: .85rem; }
  .gq-target { font-size: 1.2rem; }
}
</style>
