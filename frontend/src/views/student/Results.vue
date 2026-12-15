<script setup>
import { SUBJECTS, subjectStyle } from "../../lookups.js";
import { ref, computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notifyError } from "../../store.js";
import { dateTime } from "../../format.js";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";

const router = useRouter();
const results = ref([]);
const loading = ref(true);
onMounted(async () => {
  try {
    results.value = (await api.get("/api/student/results")).results;
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
});
const average = computed(() => {
  const marks = results.value.map((r) => r.mark).filter((m) => m !== null && m !== undefined);
  return marks.length ? (marks.reduce((a, b) => a + b, 0) / marks.length).toFixed(1) : null;
});
const open = (r) => {
  if (r.kind === "geoquiz") return; // результат гри — оцінка; розбору немає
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
          <td data-label="Тип">{{ r.kind === "test" ? "Тест" : r.kind === "geoquiz" ? "Вгадай на карті" : "Контурна карта" }}<template v-if="r.attempt > 1"> (спроба {{ r.attempt }})</template></td>
          <td data-label="Здано" class="nowrap">{{ dateTime(r.submittedAt) }}</td>
          <td data-label="Статус"><StatusBadge :status="r.status" :late="r.late" /></td>
          <td data-label="Оцінка"><MarkBadge :mark="r.mark" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
