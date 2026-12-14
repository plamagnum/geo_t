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
// Перегляд поточного пароля учня і, за потреби, встановлення нового.
async function openPassword(s) {
  password.value = { id: s.id, name: s.name, current: undefined, value: "", shown: false, vault: false, stored: false, phrase: "", opening: false };
  try {
    const { password: current, vault, stored } = await api.get(`/api/admin/students/${s.id}/password`);
    if (password.value?.id === s.id) Object.assign(password.value, { current, vault, stored });
  } catch (e) { notifyError(e); password.value = null; }
}
// Сейф паролів: пароль цього учня відкривається майстер-фразою.
async function openFromVault() {
  const p = password.value;
  p.opening = true;
  try {
    const { students } = await api.post("/api/admin/vault/unlock", { phrase: p.phrase, student: p.id });
    Object.assign(p, { current: students[0]?.password || null, phrase: "", shown: true, vault: false });
  } catch (e) { notifyError(e); } finally { p.opening = false; }
}
async function setPassword() {
  const p = password.value;
  try {
    await api.post(`/api/admin/students/${p.id}/password`, { password: p.value });
    notify(`Пароль для ${p.name} змінено`);
    Object.assign(p, { current: p.value, value: "", shown: true });
  } catch (e) { notifyError(e); }
}
async function copyPassword() {
  try { await navigator.clipboard.writeText(password.value.current); notify("Пароль скопійовано"); }
  catch { notify("Не вдалося скопіювати — виділіть пароль вручну"); }
}
async function remove(s) {
  if (!window.confirm(`Видалити учня ${s.name}? Усі його роботи теж буде видалено.`)) return;
  try { await api.del(`/api/admin/students/${s.id}`); await load(); } catch (e) { notifyError(e); }
}
// Виправлення прізвища та імені, зміна школи, класу й букви учня.
const startMove = (s) => { moving.value = { s, name: s.name, school: s.school, grade: s.grade, classLetter: s.classLetter }; };
async function saveMove() {
  const { s, ...patch } = moving.value;
  patch.name = patch.name.replace(/\s+/g, " ").trim();
  if (patch.name.length < 3) return notifyError(new Error("Вкажіть прізвище та ім’я (щонайменше 3 символи)"));
  try {
    const { student } = await api.put(`/api/admin/students/${s.id}`, patch);
    Object.assign(s, student);
    s.schoolName = schools.value.find((x) => x._id === patch.school)?.name || s.schoolName;
    notify("Збережено");
    moving.value = null;
  } catch (e) { notifyError(e); }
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
  <p class="muted">Учні реєструються самі за кодом школи й обирають клас. Тут можна виправити прізвище та ім’я, перевести учня в інший клас чи школу, переглянути чи змінити пароль або вимкнути обліковий запис. Переведення всіх у наступний клас — на сторінці «Школи й класи».</p>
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
          <td><button class="name-edit" type="button" title="Виправити прізвище та ім’я" @click="startMove(s)"><b>{{ s.name }}</b> <Icon name="edit" :size="14" /></button><div class="muted small">{{ s.login }}</div></td>
          <td data-label="Клас"><button class="btn btn-sm" type="button" title="Змінити клас або школу" @click="startMove(s)">{{ classLabel(s.grade, s.classLetter) }} <Icon name="edit" :size="14" /></button></td>
          <td v-if="schools.length > 1" data-label="Школа" class="small">{{ s.schoolName }}</td>
          <td data-label="Робіт">{{ s.submissions }}</td>
          <td data-label="Середня"><MarkBadge :mark="s.average" /></td>
          <td data-label="Останній вхід" class="small nowrap">{{ dateTime(s.lastLoginAt) }}</td>
          <td data-label="Активний"><label class="check"><input type="checkbox" :checked="s.active" @change="update(s, { active: $event.target.checked })"></label></td>
          <td class="actions">
            <button class="btn btn-sm" type="button" @click="router.push(`/admin/results?student=${s.id}`)"><Icon name="chart" :size="16" /> Роботи</button>
            <button class="btn btn-sm btn-icon" type="button" title="Журнал входів: IP-адреси й пристрої" @click="router.push(`/admin/activity?student=${s.id}`)"><Icon name="clock" :size="16" /></button>
            <button class="btn btn-sm btn-icon" type="button" title="Пароль: переглянути або змінити" @click="openPassword(s)">🔑</button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(s)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="password" :title="`Пароль: ${password.name}`" @close="password = null">
    <div class="stack">
      <div class="field">
        <span>Поточний пароль</span>
        <p v-if="password.current === undefined" class="muted mb0">Завантаження…</p>
        <form v-else-if="password.vault && password.stored" class="row password-view" autocomplete="off" @submit.prevent="openFromVault">
          <input v-model="password.phrase" type="password" required maxlength="200" placeholder="Майстер-фраза сейфа" aria-label="Майстер-фраза сейфа" autocomplete="off">
          <button class="btn btn-sm" type="submit" :disabled="password.opening || !password.phrase">{{ password.opening ? "Відкриваю…" : "Відкрити" }}</button>
        </form>
        <div v-else-if="password.current" class="row password-view">
          <input :value="password.shown ? password.current : '•'.repeat(password.current.length)" type="text" readonly aria-label="Поточний пароль" @focus="password.shown && $event.target.select()">
          <button class="btn btn-sm" type="button" @click="password.shown = !password.shown">{{ password.shown ? "Сховати" : "Показати" }}</button>
          <button class="btn btn-sm" type="button" @click="copyPassword">Копіювати</button>
        </div>
        <p v-else-if="password.vault" class="hint mb0">У сейфі ще немає пароля цього учня. Він з’явиться після наступного входу учня, або задайте новий нижче.</p>
        <p v-else class="hint mb0">Пароль невідомий: учень зареєструвався до появи перегляду паролів і відтоді не входив. Він з’явиться після наступного входу учня — або задайте новий нижче.</p>
      </div>
      <label class="field"><span>Новий пароль (повідомте його учневі)</span>
        <div class="row password-view">
          <input v-model="password.value" type="text" minlength="6" maxlength="100" placeholder="щонайменше 6 символів" autocomplete="off">
          <button class="btn btn-sm" type="button" title="Згенерувати" @click="password.value = randomPassword()">Згенерувати</button>
        </div>
      </label>
    </div>
    <template #foot><button class="btn" type="button" @click="password = null">Закрити</button><button class="btn btn-primary" type="button" :disabled="password.value.length < 6" @click="setPassword">Встановити новий</button></template>
  </Modal>
  <Modal v-if="moving" :title="`Учень: ${moving.s.name}`" @close="moving = null">
    <div class="stack">
      <label class="field"><span>Прізвище та ім’я</span><input v-model="moving.name" type="text" maxlength="120" placeholder="Петренко Іван"></label>
      <label class="field"><span>Школа</span><select v-model="moving.school"><option v-for="x in schools" :key="x._id" :value="x._id">{{ x.name }}</option></select></label>
      <div class="grid grid-2">
        <label class="field"><span>Клас</span><select v-model.number="moving.grade"><option v-for="g in GRADES" :key="g" :value="g">{{ g }}</option></select></label>
        <label class="field"><span>Буква</span><input v-model="moving.classLetter" type="text" maxlength="3" placeholder="—" style="text-transform: uppercase"></label>
      </div>
      <p class="hint mb0">Нове ім’я одразу видно в усіх роботах і результатах. Уже здані роботи зберігають клас, у якому їх виконано.</p>
    </div>
    <template #foot><button class="btn" type="button" @click="moving = null">Скасувати</button><button class="btn btn-primary" type="button" @click="saveMove">Зберегти</button></template>
  </Modal>
</template>

<style scoped>
.name-edit { background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer; text-align: left; display: inline-flex; align-items: center; gap: .3rem; }
.name-edit :deep(svg) { opacity: .35; }
.name-edit:hover :deep(svg), .name-edit:focus-visible :deep(svg) { opacity: .9; }
.password-view { gap: .4rem; flex-wrap: nowrap; }
.password-view input { flex: 1; min-width: 0; font-family: ui-monospace, monospace; letter-spacing: .04em; }
</style>
