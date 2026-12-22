<script setup>
import { ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { loadSchools, schools, classLabel } from "../../lookups.js";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const editing = ref(null);
const busy = ref(false);
const reload = () => loadSchools(true).catch(notifyError);
onMounted(reload);

const edit = (s) => { editing.value = s ? { _id: s._id, name: s.name, code: s.code, registrationOpen: s.registrationOpen } : { name: "", code: "", registrationOpen: true }; };

async function save() {
  busy.value = true;
  try {
    const { _id, ...body } = editing.value;
    if (_id) await api.put(`/api/admin/schools/${_id}`, body);
    else await api.post("/api/admin/schools", body);
    notify(_id ? "Школу збережено" : "Школу додано");
    editing.value = null;
    await reload();
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}

async function toggleRegistration(s) {
  try {
    await api.put(`/api/admin/schools/${s._id}`, { name: s.name, registrationOpen: !s.registrationOpen });
    await reload();
  } catch (e) { notifyError(e); }
}

async function newCode(s) {
  if (!window.confirm(`Створити новий код для «${s.name}»? Старий код перестане працювати (уже зареєстровані учні входять як раніше).`)) return;
  try { await api.post(`/api/admin/schools/${s._id}/code`); await reload(); notify("Новий код створено"); } catch (e) { notifyError(e); }
}

async function copy(s) {
  const text = `Реєстрація: ${location.origin}/register\nКод школи: ${s.code}`;
  try { await navigator.clipboard.writeText(text); notify("Скопійовано посилання й код"); } catch { window.prompt("Скопіюйте:", text); }
}

// QR веде на реєстрацію, де код школи вже вписано.
const registrationQr = (s) => ({ path: "/admin/qr", query: { url: `${location.origin}/register?code=${encodeURIComponent(s.code)}`, caption: `Реєстрація · ${s.name}` } });

async function remove(s) {
  if (!window.confirm(`Видалити школу «${s.name}»?`)) return;
  try { await api.del(`/api/admin/schools/${s._id}`); await reload(); } catch (e) { notifyError(e); }
}

async function promote(s) {
  if (!window.confirm(`Перевести всіх учнів «${s.name}» у наступний клас?\n\n5→6, 6→7 … 10→11. Учні 11 класу стануть випускниками: їхні облікові записи вимкнуться, результати збережуться.\n\nРобіть це один раз на початку навчального року.`)) return;
  try {
    const res = await api.post("/api/admin/students/promote", { school: s._id });
    notify(`Переведено: ${res.promoted}, випускників: ${res.graduated}`);
    await reload();
  } catch (e) { notifyError(e); }
}

const openClass = (s, c) => router.push({ path: "/admin/students", query: { school: s._id, grade: c.grade, letter: c.letter } });
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Школи й класи</h1>
    <button class="btn btn-primary" type="button" @click="edit()"><Icon name="plus" :size="18" /> Додати школу</button>
  </div>
  <p class="muted">У кожної школи свій код. Учень вводить його під час реєстрації й автоматично потрапляє у свою школу, а клас і букву обирає сам. Повідомте код учням (наприклад, напишіть на дошці) або покажіть QR: він відкриває реєстрацію з уже вписаним кодом.</p>

  <div v-if="!schools.length" class="card empty">Завантаження…</div>
  <div v-for="s in schools" :key="s._id" class="card stack" style="margin-bottom: 14px">
    <div class="row between">
      <div>
        <h2 class="mb0">{{ s.name }}</h2>
        <span class="muted small">учнів: {{ s.students }}</span>
      </div>
      <div class="row">
        <button class="btn btn-sm btn-icon" type="button" title="Редагувати" @click="edit(s)"><Icon name="edit" :size="16" /></button>
        <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(s)"><Icon name="trash" :size="16" /></button>
      </div>
    </div>
    <div class="row">
      <span class="label mb0">Код реєстрації:</span>
      <code style="font-size: 1.25rem; letter-spacing: .12em; padding: 4px 10px">{{ s.code }}</code>
      <button class="btn btn-sm" type="button" @click="copy(s)"><Icon name="copy" :size="16" /> Копіювати</button>
      <RouterLink v-if="s.registrationOpen" class="btn btn-sm" :to="registrationQr(s)" title="QR-код: відкриває реєстрацію з уже вписаним кодом школи"><Icon name="qr" :size="16" /> QR</RouterLink>
      <button class="btn btn-sm" type="button" @click="newCode(s)"><Icon name="refresh" :size="16" /> Новий код</button>
      <label class="check"><input type="checkbox" :checked="s.registrationOpen" @change="toggleRegistration(s)"> Реєстрація відкрита</label>
    </div>
    <div>
      <span class="label">Класи</span>
      <div v-if="!s.classes.length" class="muted small">Учні ще не зареєструвалися.</div>
      <div v-else class="chips">
        <button v-for="c in s.classes" :key="`${c.grade}${c.letter}`" type="button" class="chip" @click="openClass(s, c)">{{ classLabel(c.grade, c.letter) }} <span class="muted small">· {{ c.students }}</span></button>
      </div>
    </div>
    <div><button class="btn btn-sm" type="button" :disabled="!s.students" @click="promote(s)"><Icon name="chevronRight" :size="16" /> Перевести всіх у наступний клас</button></div>
  </div>

  <Modal v-if="editing" :title="editing._id ? 'Редагування школи' : 'Нова школа'" @close="editing = null">
    <form id="school-form" class="stack" @submit.prevent="save">
      <label class="field"><span>Назва</span><input v-model="editing.name" type="text" required maxlength="200" placeholder="Ліцей №3"></label>
      <label class="field"><span>Код реєстрації</span><input v-model="editing.code" type="text" maxlength="20" placeholder="порожньо — створити випадковий" style="text-transform: uppercase"><p class="hint">4–20 латинських літер або цифр.</p></label>
      <label class="check"><input v-model="editing.registrationOpen" type="checkbox"> Реєстрація відкрита</label>
    </form>
    <template #foot>
      <button class="btn" type="button" @click="editing = null">Скасувати</button>
      <button class="btn btn-primary" type="submit" form="school-form" :disabled="busy">Зберегти</button>
    </template>
  </Modal>
</template>
