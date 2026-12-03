<script setup>
import { ref, reactive, onMounted, watch } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES } from "../../lookups.js";
import { dateTime } from "../../format.js";
import MarkBadge from "../../components/MarkBadge.vue";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const list = ref([]);
const filters = reactive({ grade: "", q: "" });
const promote = ref(null);
const password = ref(null);

async function load() {
  try { list.value = (await api.get("/api/admin/students", filters)).students; } catch (e) { notifyError(e); }
}
onMounted(load);
let t = 0;
watch(() => ({ ...filters }), () => { clearTimeout(t); t = setTimeout(load, 300); });

async function update(s, patch) {
  try {
    const { student } = await api.put(`/api/admin/students/${s.id}`, patch);
    Object.assign(s, student);
    notify("Збережено");
  } catch (e) { notifyError(e); load(); }
}
async function setPassword() {
  try {
    await api.post(`/api/admin/students/${password.value.id}/password`, { password: password.value.value });
    notify(`Пароль для ${password.value.name} змінено`);
    password.value = null;
  } catch (e) { notifyError(e); }
}
async function remove(s) {
  if (!window.confirm(`Видалити учня ${s.name}? Усі його роботи теж буде видалено.`)) return;
  try { await api.del(`/api/admin/students/${s.id}`); await load(); } catch (e) { notifyError(e); }
}
async function doPromote() {
  const { from, to } = promote.value;
  if (!window.confirm(`Перевести всіх учнів ${from} класу в ${to} клас?`)) return;
  try {
    const res = await api.post("/api/admin/students/promote", { from, to });
    notify(`Переведено: ${res.updated}`);
    promote.value = null;
    await load();
  } catch (e) { notifyError(e); }
}
const randomPassword = () => Math.random().toString(36).slice(2, 10);
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Учні <span class="muted" style="font-size: 1rem">({{ list.length }})</span></h1>
    <button class="btn" type="button" @click="promote = { from: 6, to: 7 }">Перевести клас</button>
  </div>
  <p class="muted">Учні реєструються самі на сторінці входу й обирають клас. Тут можна змінити клас, скинути пароль або вимкнути обліковий запис.</p>
  <div class="toolbar-filters">
    <label class="field"><span>Пошук</span><input v-model="filters.q" type="search" placeholder="Ім’я або логін"></label>
    <label class="field"><span>Клас</span><select v-model="filters.grade"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
  </div>
  <div v-if="!list.length" class="card empty">Учнів не знайдено.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Учень</th><th>Клас</th><th>Робіт</th><th>Середня</th><th>Останній вхід</th><th>Активний</th><th></th></tr></thead>
      <tbody>
        <tr v-for="s in list" :key="s.id" :style="{ opacity: s.active ? 1 : .55 }">
          <td><b>{{ s.name }}</b><div class="muted small">{{ s.login }}</div></td>
          <td data-label="Клас"><select :value="s.grade" style="min-height: 36px; width: auto" aria-label="Клас" @change="update(s, { grade: Number($event.target.value) })"><option v-for="g in GRADES" :key="g" :value="g">{{ g }}</option></select></td>
          <td data-label="Робіт">{{ s.submissions }}</td>
          <td data-label="Середня"><MarkBadge :mark="s.average" /></td>
          <td data-label="Останній вхід" class="small nowrap">{{ dateTime(s.lastLoginAt) }}</td>
          <td data-label="Активний"><label class="check"><input type="checkbox" :checked="s.active" @change="update(s, { active: $event.target.checked })"></label></td>
          <td class="actions">
            <button class="btn btn-sm" type="button" @click="router.push(`/admin/results?student=${s.id}`)"><Icon name="chart" :size="16" /> Роботи</button>
            <button class="btn btn-sm btn-icon" type="button" title="Новий пароль" @click="password = { id: s.id, name: s.name, value: randomPassword() }">🔑</button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(s)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="password" :title="`Новий пароль: ${password.name}`" @close="password = null">
    <label class="field"><span>Пароль (повідомте його учневі)</span><input v-model="password.value" type="text" minlength="6"></label>
    <template #foot><button class="btn" type="button" @click="password = null">Скасувати</button><button class="btn btn-primary" type="button" @click="setPassword">Встановити</button></template>
  </Modal>
  <Modal v-if="promote" title="Перевести учнів у наступний клас" @close="promote = null">
    <div class="grid grid-2">
      <label class="field"><span>З класу</span><select v-model.number="promote.from"><option v-for="g in GRADES" :key="g" :value="g">{{ g }}</option></select></label>
      <label class="field"><span>У клас</span><select v-model.number="promote.to"><option v-for="g in GRADES" :key="g" :value="g">{{ g }}</option></select></label>
    </div>
    <p class="hint">Порада: на початку року переводьте від старших до молодших (8→9, потім 7→8, 6→7).</p>
    <template #foot><button class="btn" type="button" @click="promote = null">Скасувати</button><button class="btn btn-primary" type="button" @click="doPromote">Перевести</button></template>
  </Modal>
</template>
