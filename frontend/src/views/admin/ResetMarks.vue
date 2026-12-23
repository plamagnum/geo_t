<script setup>
// Скидання оцінок. row — рядок «Підсумкових оцінок» (спроби одного учня),
// інакше filters — усі спроби з низькою оцінкою за вибраними фільтрами.
import { ref, computed, watch } from "vue";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { classLabel } from "../../lookups.js";
import { dateTime, duration, plural } from "../../format.js";
import Modal from "../../components/Modal.vue";
import MarkBadge from "../../components/MarkBadge.vue";

const props = defineProps({ row: { type: Object, default: null }, filters: { type: Object, default: null } });
const emit = defineEmits(["close", "done"]);

const max = ref(1);
const list = ref([]); // { id, attempt, mark, startedAt, submittedAt, student, assignment, … }
const total = ref(0);
const picked = ref(new Set());
const loading = ref(false);
const saving = ref(false);

if (props.row) {
  const { student, assignment, grade, classLetter, attempts } = props.row;
  list.value = attempts.map((a) => ({ ...a, student, assignment, grade, classLetter }));
  total.value = attempts.length;
  // Якщо серед спроб є і низькі, і добрі, одразу позначаємо лише низькі.
  const low = attempts.filter((a) => a.mark !== null && a.mark <= 3);
  picked.value = new Set((low.length ? low : attempts).map((a) => a.id));
} else {
  watch(max, async (value) => {
    loading.value = true;
    try {
      const r = await api.get("/api/admin/submissions/reset/preview", { ...props.filters, max: value });
      if (value !== max.value) return;
      list.value = r.submissions;
      total.value = r.total;
      picked.value = new Set(r.submissions.map((s) => s.id));
    } catch (e) { notifyError(e); emit("close"); } finally { loading.value = false; }
  }, { immediate: true });
}

const groups = computed(() => {
  const map = new Map();
  for (const s of list.value) {
    const key = `${s.student?.id}:${s.assignment?.id}`;
    if (!map.has(key)) map.set(key, { key, student: s.student, assignment: s.assignment, grade: s.grade, classLetter: s.classLetter, items: [] });
    map.get(key).items.push(s);
  }
  for (const g of map.values()) g.items.sort((a, b) => a.attempt - b.attempt);
  return [...map.values()];
});
const attempts = (n) => `${n} ${plural(n, "спробу", "спроби", "спроб")}`;
const closed = computed(() => groups.value.some((g) => g.items.some((s) => picked.value.has(s.id)) && g.assignment?.dueAt && g.assignment.allowLate === false && new Date(g.assignment.dueAt) < new Date()));
const spent = (s) => (s.startedAt && s.submittedAt ? duration((new Date(s.submittedAt) - new Date(s.startedAt)) / 1000) : "");
function toggle(ids, on) {
  const next = new Set(picked.value);
  ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
  picked.value = next;
}
const pick = (test) => { picked.value = new Set(list.value.filter(test).map((s) => s.id)); };

async function submit() {
  saving.value = true;
  try {
    const r = await api.post("/api/admin/submissions/reset", { ids: [...picked.value] });
    notify(`Скинуто ${attempts(r.reset)}. Повернути можна у вкладці «Скинуті».`, "ok", 6000);
    emit("done");
  } catch (e) { notifyError(e); } finally { saving.value = false; }
}
</script>

<template>
  <Modal :title="row ? 'Скинути оцінки' : 'Скинути низькі оцінки'" @close="emit('close')">
    <p v-if="!row" class="row">
      <label class="field"><span>Оцінка не вища за</span><select v-model.number="max"><option v-for="n in 12" :key="n" :value="n">{{ n }}</option></select></label>
      <span class="muted small">Враховано фільтри на сторінці «Результати». Ігри з розділу «Ігри» не скидаються.</span>
    </p>
    <p v-if="loading && !list.length" class="muted">Завантаження…</p>
    <p v-else-if="!list.length" class="empty">Таких спроб немає.</p>
    <template v-else>
      <div class="chips">
        <button type="button" class="chip" @click="pick(() => true)">Усі</button>
        <button v-if="row" type="button" class="chip" @click="pick((s) => s.mark !== null && s.mark <= 3)">Лише з оцінкою 1–3</button>
        <button type="button" class="chip" @click="pick(() => false)">Жодної</button>
      </div>
      <p v-if="total > list.length" class="muted small">Показано перші {{ list.length }} з {{ total }}. Решту можна скинути наступним заходом.</p>
      <section v-for="g in groups" :key="g.key" class="reset-group">
        <p><b>{{ g.student?.name || "видалений учень" }}</b> <span class="muted small">{{ classLabel(g.grade, g.classLetter) }} · {{ g.assignment?.title || "—" }}</span></p>
        <label v-for="s in g.items" :key="s.id" class="check">
          <input type="checkbox" :checked="picked.has(s.id)" @change="toggle([s.id], $event.target.checked)">
          <MarkBadge v-if="s.mark !== null" :mark="s.mark" /><span v-else class="badge badge-wait">?</span>
          <span class="small">спроба {{ s.attempt }} <span class="muted">· {{ dateTime(s.submittedAt) }}<template v-if="spent(s)"> · за {{ spent(s) }}</template></span></span>
        </label>
      </section>
      <p class="muted small">Скинуті спроби не рахуються в оцінці й не забирають спроб в учня: тест можна пройти ще раз.</p>
      <p v-if="closed" class="reset-warn small">Термін здачі минув, а здавати із запізненням не можна. Щоб учні пройшли тест ще раз, продовжте термін у «Виданих завданнях».</p>
    </template>
    <template #foot>
      <button class="btn" type="button" @click="emit('close')">Скасувати</button>
      <button class="btn btn-danger" type="button" :disabled="!picked.size || saving || loading" @click="submit">Скинути {{ picked.size ? attempts(picked.size) : "" }}</button>
    </template>
  </Modal>
</template>

<style scoped>
.reset-group { margin: 12px 0; }
.reset-group p { margin: 0 0 4px; }
.reset-group .check { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.reset-warn { color: var(--bad); }
</style>
