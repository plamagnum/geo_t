<script setup>
import { ref, reactive, computed, watch, onMounted } from "vue";
import { features, loadFeatures, notifyError } from "../../store.js";
import { SUBJECTS, subject, subjectStyle, classLabel } from "../../lookups.js";
import { loadGames, loadGameStats, playUrl } from "../../play.js";
import { dateTime, plural } from "../../format.js";
import Icon from "../../components/Icon.vue";

const ready = ref(false);
const games = ref([]);
const selected = ref("");
const stats = ref(null);
const filters = reactive({ cls: "" });
const shown = computed(() => games.value.filter((g) => !subject.value || !g.subject || g.subject === subject.value));
const current = computed(() => games.value.find((g) => g.key === selected.value));

onMounted(async () => {
  await loadFeatures();
  ready.value = true;
  if (!features.games) return;
  try { games.value = await loadGames(); } catch (e) { notifyError(e); }
  selected.value = games.value.find((g) => g.graded)?.key || "";
});
watch([selected, () => filters.cls], async () => {
  if (!selected.value) return;
  const [grade, letter] = filters.cls.split("|");
  try { stats.value = await loadGameStats({ game: selected.value, grade, letter }); } catch (e) { notifyError(e); }
});
function showStats(key) {
  filters.cls = "";
  selected.value = key;
  document.getElementById("game-stats")?.scrollIntoView({ behavior: "smooth" });
}
</script>

<template>
  <h1>Ігри</h1>
  <p class="muted">Учні бачать ці ігри в розділі «Ігри» й можуть грати вільно. Щоб результат став оцінкою в журналі, видайте гру як завдання.</p>
  <div v-if="ready && !features.games" class="alert alert-info">Модуль ігор не підключено (сервіс <code>games</code> у docker-compose.yml).</div>
  <div class="game-grid">
    <article v-for="g in shown" :key="g.key" class="game-card">
      <span class="game-icon" aria-hidden="true">{{ g.icon }}</span>
      <h2>{{ g.title }}</h2>
      <p>{{ g.description }}</p>
      <p class="game-meta">
        <span v-if="g.subject" class="subject-badge" :style="subjectStyle(g.subject)">{{ SUBJECTS[g.subject] }}</span>
        <span v-if="g.grades.length" class="badge">{{ g.grades.join(", ") }} клас</span>
        <span v-if="g.minutes" class="badge">≈ {{ g.minutes }} хв</span>
        <span v-if="!g.graded" class="badge badge-wait">без оцінки</span>
      </p>
      <p v-if="g.topics.length" class="muted small mb0">Теми: {{ g.topics.join(", ") }}.</p>
      <div class="row game-actions">
        <a class="btn btn-sm" :href="playUrl(g.key)"><Icon name="play" :size="16" /> Спробувати</a>
        <RouterLink v-if="g.graded" class="btn btn-sm btn-primary" :to="`/admin/assignments?new=1&play=${g.key}`"><Icon name="send" :size="16" /> Видати</RouterLink>
        <button v-if="g.graded" class="btn btn-sm" type="button" @click="showStats(g.key)"><Icon name="chart" :size="16" /> Результати</button>
      </div>
    </article>
  </div>

  <section v-if="current && stats" id="game-stats">
    <div class="row between mt">
      <h2 class="mb0">{{ current.icon }} {{ current.title }}: як грають учні</h2>
      <label class="field"><span class="sr-only">Клас</span>
        <select v-model="filters.cls"><option value="">Усі класи</option><option v-for="c in stats.classes" :key="`${c.grade}|${c.letter}`" :value="`${c.grade}|${c.letter}`">{{ classLabel(c.grade, c.letter) }}</option></select>
      </label>
    </div>
    <div v-if="!stats.students.length" class="card empty mt">Ще ніхто не грав.</div>
    <template v-else>
      <h3>Де помиляються</h3>
      <p class="muted small">Рахується перше проходження кожного учня: далі він уже читав пояснення. Найважчі рішення — угорі.</p>
      <div v-if="!stats.decisions.length" class="card empty">Ще ніхто не дограв до кінця.</div>
      <div v-else class="table-wrap">
        <table class="table responsive">
          <thead><tr><th>Рішення</th><th>Правильно</th><th>Найчастіша помилка</th></tr></thead>
          <tbody>
            <tr v-for="d in stats.decisions" :key="d.scene">
              <td><b>{{ d.title }}</b></td>
              <td data-label="Правильно" class="nowrap"><span class="bar" aria-hidden="true"><i :style="{ width: `${d.percent}%` }" :class="{ low: d.percent < 50 }" /></span> {{ d.right }} з {{ d.total }}</td>
              <td data-label="Найчастіша помилка" class="small">{{ d.wrong[0] ? `${d.wrong[0].text} (${d.wrong[0].count})` : "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <h3>Учні</h3>
      <div class="table-wrap">
        <table class="table responsive">
          <thead><tr><th>Учень</th><th>Клас</th><th>Ігор</th><th>Уперше</th><th>Найкраще</th><th>Чим закінчилося</th><th>Востаннє</th></tr></thead>
          <tbody>
            <tr v-for="s in stats.students" :key="s.userId">
              <td><RouterLink :to="`/admin/results?student=${s.userId}`">{{ s.name }}</RouterLink></td>
              <td data-label="Клас">{{ classLabel(s.grade, s.classLetter) }}</td>
              <td data-label="Ігор">{{ s.plays }}<span v-if="s.playing" class="muted small"> +{{ s.playing }} {{ plural(s.playing, "незавершена", "незавершені", "незавершених") }}</span></td>
              <td data-label="Уперше">{{ s.first === null ? "—" : `${s.first}%` }}</td>
              <td data-label="Найкраще"><b>{{ s.best === null ? "—" : `${s.best}%` }}</b></td>
              <td data-label="Чим закінчилося">{{ s.ending || "—" }}</td>
              <td data-label="Востаннє" class="nowrap small">{{ s.lastAt ? dateTime(s.lastAt) : "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<style scoped>
.bar { display: inline-block; width: 90px; height: 8px; border-radius: 8px; background: var(--line); overflow: hidden; vertical-align: 1px; }
.bar i { display: block; height: 100%; background: var(--accent); }
.bar i.low { background: var(--bad); }
</style>
