<script setup>
import { ref, onMounted } from "vue";
import { api } from "../../api.js";
import { notifyError } from "../../store.js";
import { dateTime } from "../../format.js";
import MarkBadge from "../../components/MarkBadge.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import Icon from "../../components/Icon.vue";

const stats = ref(null);
onMounted(async () => {
  try { stats.value = await api.get("/api/admin/stats"); } catch (e) { notifyError(e); }
});
</script>

<template>
  <h1>Огляд</h1>
  <div v-if="!stats" class="empty">Завантаження…</div>
  <template v-else>
    <div class="grid grid-4">
      <RouterLink to="/admin/results?status=submitted" class="stat" :class="{ warn: stats.toCheck }" style="text-decoration:none; color:inherit"><b>{{ stats.toCheck }}</b><span>робіт чекають перевірки</span></RouterLink>
      <RouterLink to="/admin/students" class="stat" style="text-decoration:none; color:inherit"><b>{{ stats.students }}</b><span>учнів <template v-for="(n, g) in stats.byGrade" :key="g"> · {{ g }} кл.: {{ n }}</template></span></RouterLink>
      <RouterLink to="/admin/assignments" class="stat" style="text-decoration:none; color:inherit"><b>{{ stats.assignments }}</b><span>активних завдань</span></RouterLink>
      <RouterLink to="/admin/questions" class="stat" style="text-decoration:none; color:inherit"><b>{{ stats.questions }}</b><span>запитань · {{ stats.tests }} тестів · {{ stats.mapWorks }} карт</span></RouterLink>
    </div>
    <div class="row mt">
      <RouterLink class="btn btn-primary" to="/admin/assignments?new=1"><Icon name="send" :size="18" /> Видати завдання</RouterLink>
      <RouterLink class="btn" to="/admin/tests/new"><Icon name="plus" :size="18" /> Новий тест</RouterLink>
      <RouterLink class="btn" to="/admin/questions?new=1"><Icon name="plus" :size="18" /> Нове запитання</RouterLink>
      <RouterLink class="btn" to="/admin/import"><Icon name="upload" :size="18" /> Імпорт JSON</RouterLink>
    </div>
    <h2>Останні здані роботи</h2>
    <div v-if="!stats.recent.length" class="card empty">Ще ніхто нічого не здав.</div>
    <div v-else class="table-wrap">
      <table class="table responsive">
        <thead><tr><th>Учень</th><th>Робота</th><th>Здано</th><th>Статус</th><th>Оцінка</th></tr></thead>
        <tbody>
          <tr v-for="r in stats.recent" :key="r.id" class="clickable" @click="$router.push(`/admin/results/${r.id}`)">
            <td><b>{{ r.student }}</b> <span class="muted small">{{ r.grade }} кл.</span></td>
            <td data-label="Робота">{{ r.title }} <span class="muted small">({{ r.kind === "test" ? "тест" : "карта" }})</span></td>
            <td data-label="Здано" class="nowrap">{{ dateTime(r.submittedAt) }}</td>
            <td data-label="Статус"><StatusBadge :status="r.status" /></td>
            <td data-label="Оцінка"><MarkBadge :mark="r.mark" /></td>
          </tr>
        </tbody>
      </table>
    </div>
  </template>
</template>
