<script setup>
// Запитання за золото в арені: учитель вибирає їх у розділі «Запитання» (кнопка «В арену»),
// тут — нагорода, класи, статистика відповідей.
import { ref, computed, onMounted } from "vue";
import { api } from "../../api.js";
import { notify, notifyError, features } from "../../store.js";
import { SUBJECTS, SUBJECT_SHORT, subject, subjectStyle } from "../../lookups.js";
import { TYPE_SHORT } from "../../questionTypes.js";
import ArenaModal from "../../components/ArenaModal.vue";
import Icon from "../../components/Icon.vue";

const data = ref(null);
const editing = ref(null);
const busy = ref(false);

async function load() {
  try {
    data.value = await api.get("/api/admin/arena-questions");
  } catch (e) {
    notifyError(e);
  }
}
onMounted(load);

const shown = computed(() => (data.value?.questions || []).filter((q) => !subject.value || q.subject === subject.value));
const totals = computed(() => shown.value.reduce((t, q) => ({ solved: t.solved + q.stats.solved, gold: t.gold + q.stats.gold }), { solved: 0, gold: 0 }));
const gradesLabel = (grades) => (grades?.length ? grades.join(", ") : "усі");

async function save(settings) {
  busy.value = true;
  try {
    await api.put(`/api/admin/arena-questions/${editing.value._id}`, settings);
    editing.value = null;
    notify("Збережено");
    await load();
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}

async function remove(q) {
  if (!confirm(`Прибрати з арени запитання «${q.text.slice(0, 80)}»? У банку запитань воно залишиться.`)) return;
  try {
    await api.del(`/api/admin/arena-questions/${q._id}`);
    notify("Прибрано з арени");
    await load();
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Запитання арени <span v-if="data" class="muted" style="font-size: 1rem">({{ shown.length }})</span></h1>
    <RouterLink class="btn btn-primary" to="/admin/questions"><Icon name="plus" :size="18" /> Додати з банку запитань</RouterLink>
  </div>
  <p class="muted">
    Учні відповідають на ці запитання в арені (вкладка «📚 Навчання») і отримують золото. За кожне запитання — один раз, за першу правильну відповідь.
    Після помилки на те саме запитання можна відповісти знову через {{ data?.retryMinutes || 10 }} хв. Правильні відповіді арена не бачить: їх перевіряє цей сайт.
    Щоб додати запитання, позначте їх у розділі «Запитання» й натисніть «В арену». Підходять типи «одна відповідь», «кілька відповідей» і «текстова відповідь».
  </p>
  <div v-if="features.arena === false" class="alert alert-info">Арену не підключено (немає ARENA_SHARED_SECRET), тож учні цих запитань поки не бачать.</div>
  <p v-if="data && shown.length" class="small">Правильних відповідей: <b>{{ totals.solved }}</b> · видано золота: <b>{{ totals.gold }}</b></p>

  <div class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Запитання</th><th>Золото</th><th>Класи</th><th>Відповіді</th><th></th></tr></thead>
      <tbody>
        <tr v-if="!data"><td colspan="5" class="empty">Завантаження…</td></tr>
        <tr v-else-if="!shown.length"><td colspan="5" class="empty">Запитань в арені ще немає.</td></tr>
        <tr v-for="q in shown" :key="q._id">
          <td>
            <div class="row" style="gap: 8px; flex-wrap: nowrap; align-items: flex-start">
              <img v-if="q.image" :src="q.image" class="thumb-sm" alt="">
              <span v-if="!subject" class="subject-badge" :style="subjectStyle(q.subject)" :title="SUBJECTS[q.subject]">{{ SUBJECT_SHORT[q.subject || "geography"] }}</span>
              <div><b>{{ q.text }}</b>
                <div class="small muted">{{ TYPE_SHORT[q.type] || q.type }}<template v-if="q.topic"> · {{ q.topic.title }}</template></div>
                <div v-if="!q.supported" class="small" style="color: var(--bad)">Тип запитання змінено — в арені воно не показується.</div>
              </div>
            </div>
          </td>
          <td data-label="Золото"><span class="badge">🪙 {{ q.arena.gold }}</span></td>
          <td data-label="Класи">{{ gradesLabel(q.arena.grades) }}</td>
          <td data-label="Відповіді" class="small">
            правильно: <b>{{ q.stats.solved }}</b> з {{ q.stats.tried }} учнів<br>
            <span class="muted">помилок: {{ q.stats.wrong }}</span>
          </td>
          <td class="actions">
            <button class="btn btn-sm btn-icon" type="button" title="Змінити нагороду й класи" @click="editing = q"><Icon name="edit" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Прибрати з арени" @click="remove(q)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <ArenaModal v-if="editing" title="Запитання арени" :gold="editing.arena.gold" :grades="editing.arena.grades" :busy="busy" :note="editing.text" @save="save" @close="editing = null" />
</template>
