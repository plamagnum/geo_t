<script setup>
import { SUBJECTS, subjectStyle, FINAL_MARK_SHORT } from "../../lookups.js";
import { ref, computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notifyError } from "../../store.js";
import { dateTime } from "../../format.js";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";

const router = useRouter();
const results = ref([]);
const finals = ref([]);
const loading = ref(true);
onMounted(async () => {
  try {
    const res = await api.get("/api/student/results");
    results.value = res.results;
    finals.value = res.finals || [];
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
});
// Середня — з підсумкових оцінок: завдання з кількома спробами рахується один раз.
const average = computed(() => {
  const marks = finals.value.map((f) => f.mark).filter((m) => m !== null && m !== undefined);
  return marks.length ? (marks.reduce((a, b) => a + b, 0) / marks.length).toFixed(1) : null;
});
// Підсумок показуємо в рядку останньої спроби завдання.
const lastAttempt = computed(() => {
  const map = new Map();
  results.value.forEach((r) => { if (!map.has(r.assignment) || map.get(r.assignment).attempt < r.attempt) map.set(r.assignment, r); });
  return new Set([...map.values()].map((r) => r.id));
});
const showFinal = (r) => r.final && r.final.attempts > 1 && lastAttempt.value.has(r.id);
const open = (r) => {
  if (r.kind === "geoquiz") return; // результат гри — оцінка; розбору немає
  if (r.kind === "play") return router.push(`/student/play/${r.id}`);
  router.push(r.kind === "test" ? `/student/test/${r.id}` : `/student/map/${r.assignment}`);
};
</script>

<template>
  <h1>Мої оцінки</h1>
  <div v-if="average" class="stat" style="max-width: 260px; margin-bottom: 14px"><b>{{ average }}</b><span>середня оцінка</span></div>
  <div v-if="loading" class="empty">Завантаження…</div>
  <div v-else-if="!results.length" class="card empty">Ще немає зданих робіт.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Робота</th><th>Тип</th><th>Здано</th><th>Статус</th><th>Оцінка</th></tr></thead>
      <tbody>
        <tr v-for="r in results" :key="r.id" class="clickable" @click="open(r)">
          <td><span class="subject-badge" :style="subjectStyle(r.subject)">{{ SUBJECTS[r.subject] }}</span> <b>{{ r.title }}</b><div v-if="r.comment" class="muted small">{{ r.comment }}</div></td>
          <td data-label="Тип">{{ r.kind === "test" ? "Тест" : r.kind === "geoquiz" ? "Вгадай на карті" : r.kind === "play" ? "Гра" : "Контурна карта" }}<template v-if="r.attempt > 1"> (спроба {{ r.attempt }})</template></td>
          <td data-label="Здано" class="nowrap">{{ dateTime(r.submittedAt) }}</td>
          <td data-label="Статус"><StatusBadge :status="r.status" :late="r.late" /></td>
          <td data-label="Оцінка"><MarkBadge :mark="r.mark" /><div v-if="showFinal(r)" class="small nowrap" style="margin-top: 4px">підсумкова <MarkBadge :mark="r.final.mark" /> <span class="muted">{{ FINAL_MARK_SHORT[r.final.mode] }} з {{ r.final.count }}</span></div></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
