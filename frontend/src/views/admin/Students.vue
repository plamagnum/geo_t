<script setup>
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, loadSchools, schools, classLabel } from "../../lookups.js";
import { dateTime } from "../../format.js";
import MarkBadge from "../../components/MarkBadge.vue";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";

const route = useRoute();
const router = useRouter();
const list = ref([]);
const filters = reactive({ school: route.query.school || "", grade: route.query.grade || "", letter: route.query.letter || "", q: "" });
const password = ref(null);
const moving = ref(null);

async function load() {
  try { list.value = (await api.get("/api/admin/students", filters)).students; } catch (e) { notifyError(e); }
}
onMounted(() => { load(); loadSchools().catch(notifyError); });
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
// Зміна школи, класу й букви учня.
const startMove = (s) => { moving.value = { s, school: s.school, grade: s.grade, classLetter: s.classLetter }; };
async function saveMove() {
  const { s, ...patch } = moving.value;
  await update(s, patch);
  s.schoolName = schools.value.find((x) => x._id === patch.school)?.name || s.schoolName;
  moving.value = null;
}
// Букви класів обраної школи (для фільтра).
const letters = computed(() => {
  const list = schools.value.filter((x) => !filters.school || x._id === filters.school)
    .flatMap((x) => x.classes).filter((c) => (!filters.grade || c.grade === Number(filters.grade)) && c.letter).map((c) => c.letter);
  return [...new Set(list)].sort();
});
const randomPassword = () => Math.random().toString(36).slice(2, 10);
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Учні <span class="muted" style="font-size: 1rem">({{ list.length }})</span></h1>
    <RouterLink class="btn" to="/admin/schools"><Icon name="school" :size="18" /> Школи й коди</RouterLink>
  </div>
  <p class="muted">Учні реєструються самі за кодом школи й обирають клас. Тут можна перевести учня в інший клас чи школу, скинути пароль або вимкнути обліковий запис. Переведення всіх у наступний клас — на сторінці «Школи й класи».</p>
  <div class="toolbar-filters">
    <label class="field"><span>Пошук</span><input v-model="filters.q" type="search" placeholder="Ім’я або логін"></label>
    <label v-if="schools.length > 1" class="field"><span>Школа</span><select v-model="filters.school"><option value="">Усі</option><option v-for="x in schools" :key="x._id" :value="x._id">{{ x.name }}</option></select></label>
    <label class="field"><span>Клас</span><select v-model="filters.grade"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
    <label v-if="letters.length || filters.letter" class="field"><span>Буква</span><select v-model="filters.letter"><option value="">Усі</option><option v-for="l in letters" :key="l" :value="l">{{ l }}</option></select></label>
  </div>
  <div v-if="!list.length" class="card empty">Учнів не знайдено.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Учень</th><th>Клас</th><th v-if="schools.length > 1">Школа</th><th>Робіт</th><th>Середня</th><th>Останній вхід</th><th>Активний</th><th></th></tr></thead>
      <tbody>
        <tr v-for="s in list" :key="s.id" :style="{ opacity: s.active ? 1 : .55 }">
          <td><b>{{ s.name }}</b><div class="muted small">{{ s.login }}</div></td>
          <td data-label="Клас"><button class="btn btn-sm" type="button" title="Змінити клас або школу" @click="startMove(s)">{{ classLabel(s.grade, s.classLetter) }} <Icon name="edit" :size="14" /></button></td>
          <td v-if="schools.length > 1" data-label="Школа" class="small">{{ s.schoolName }}</td>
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
  <Modal v-if="moving" :title="`Клас учня: ${moving.s.name}`" @close="moving = null">
    <div class="stack">
      <label class="field"><span>Школа</span><select v-model="moving.school"><option v-for="x in schools" :key="x._id" :value="x._id">{{ x.name }}</option></select></label>
      <div class="grid grid-2">
        <label class="field"><span>Клас</span><select v-model.number="moving.grade"><option v-for="g in GRADES" :key="g" :value="g">{{ g }}</option></select></label>
        <label class="field"><span>Буква</span><input v-model="moving.classLetter" type="text" maxlength="3" placeholder="—" style="text-transform: uppercase"></label>
      </div>
      <p class="hint mb0">Уже здані роботи зберігають клас, у якому їх виконано.</p>
    </div>
    <template #foot><button class="btn" type="button" @click="moving = null">Скасувати</button><button class="btn btn-primary" type="button" @click="saveMove">Зберегти</button></template>
  </Modal>
</template>
