<script setup>
import { ref, onMounted, watch } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, SUBJECTS, SUBJECT_SHORT, subject, subjectStyle, FINAL_MARK_SHORT } from "../../lookups.js";
import { timerLabel } from "../../format.js";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const tests = ref([]);
const grade = ref("");
const loading = ref(true);

async function load() {
  loading.value = true;
  try { tests.value = (await api.get("/api/admin/tests", { grade: grade.value, subject: subject.value })).tests; } catch (e) { notifyError(e); } finally { loading.value = false; }
}
onMounted(load);
watch(subject, load);

const timer = (t) => timerLabel(t.settings.timerMode === "total" ? { mode: "total", seconds: t.settings.timerMinutes * 60 } : t.settings.timerMode === "perQuestion" ? { mode: "perQuestion", seconds: t.settings.timerSeconds } : { mode: "off" });

async function duplicate(t) {
  try {
    const { test } = await api.post(`/api/admin/tests/${t._id}/duplicate`);
    notify("Копію створено");
    router.push(`/admin/tests/${test._id}`);
  } catch (e) { notifyError(e); }
}
async function remove(t) {
  if (!window.confirm(`Видалити тест «${t.title}»? Запитання залишаться в банку.`)) return;
  try { await api.del(`/api/admin/tests/${t._id}`); await load(); } catch (e) { notifyError(e); }
}
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Тести</h1>
    <RouterLink class="btn btn-primary" to="/admin/tests/new"><Icon name="plus" :size="18" /> Новий тест</RouterLink>
  </div>
  <div class="chips" style="margin: 12px 0">
    <button type="button" class="chip" :aria-pressed="grade === ''" @click="grade = ''; load()">Усі</button>
    <button v-for="g in GRADES" :key="g" type="button" class="chip" :aria-pressed="grade === g" @click="grade = g; load()">{{ g }} клас</button>
  </div>
  <div v-if="loading" class="empty">Завантаження…</div>
  <div v-else-if="!tests.length" class="card empty">Тестів ще немає. Створіть тест або імпортуйте запитання з JSON.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Назва</th><th>Клас</th><th>Запитань</th><th>Час</th><th>Спроб</th><th></th></tr></thead>
      <tbody>
        <tr v-for="t in tests" :key="t._id" class="clickable" @click="router.push(`/admin/tests/${t._id}`)">
          <td><span v-if="!subject" class="subject-badge" :style="subjectStyle(t.subject)" :title="SUBJECTS[t.subject]">{{ SUBJECT_SHORT[t.subject || "geography"] }}</span> <b>{{ t.title }}</b><div class="muted small">{{ t.topic?.title }}</div></td>
          <td data-label="Клас">{{ t.grade || "—" }}</td>
          <td data-label="Запитань">{{ t.questionCount }}</td>
          <td data-label="Час" class="small">{{ timer(t) }}</td>
          <td data-label="Спроб">{{ t.settings.maxAttempts }}<span v-if="t.settings.maxAttempts > 1" class="muted small"> · {{ FINAL_MARK_SHORT[t.settings.finalMark || "average"] }}</span></td>
          <td class="actions" @click.stop>
            <RouterLink class="btn btn-sm" :to="`/admin/assignments?new=1&test=${t._id}`"><Icon name="send" :size="16" /> Видати</RouterLink>
            <button class="btn btn-sm btn-icon" type="button" title="Копія" @click="duplicate(t)"><Icon name="copy" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(t)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
