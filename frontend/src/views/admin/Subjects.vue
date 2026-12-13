<script setup>
import { ref, onMounted } from "vue";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { loadSubjects } from "../../lookups.js";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";

const FEATURES = {
  maps: { label: "Контурні карти", hint: "практичні роботи на контурних картах, тип «Карта» в завданнях" },
  code: { label: "Програмування", hint: "запитання «Програма на Python» і «Проєкт Scratch», моноширинний шрифт" }
};

const list = ref([]);
const editing = ref(null);
const busy = ref(false);

async function reload() {
  try {
    list.value = (await api.get("/api/admin/subjects")).subjects;
    await loadSubjects();
  } catch (e) { notifyError(e); }
}
onMounted(reload);

const edit = (s) => {
  editing.value = s
    ? { _id: s._id, title: s.title, short: s.short, color: s.color, features: [...s.features], order: s.order }
    : { title: "", short: "", color: "#475569", features: [], order: (list.value.at(-1)?.order ?? 0) + 1 };
};

async function save() {
  busy.value = true;
  try {
    const { _id, ...body } = editing.value;
    if (_id) await api.put(`/api/admin/subjects/${_id}`, body);
    else await api.post("/api/admin/subjects", body);
    notify(_id ? "Предмет збережено" : "Предмет додано");
    editing.value = null;
    await reload();
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}

async function remove(s) {
  if (!window.confirm(`Видалити предмет «${s.title}»?`)) return;
  try { await api.del(`/api/admin/subjects/${s._id}`); await reload(); } catch (e) { notifyError(e); }
}

const used = (s) => s.usage.questions + s.usage.tests + s.usage.topics + s.usage.assignments;
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Предмети</h1>
    <button class="btn btn-primary" type="button" @click="edit()"><Icon name="plus" :size="18" /> Додати предмет</button>
  </div>
  <p class="muted">Предмети з'являються в перемикачі в шапці, у формах запитань, тестів і тем, а учні бачать їх на значках завдань. Предмет, у якого вже є матеріали, видалити не можна, але його можна перейменувати.</p>

  <div v-if="!list.length" class="card empty">Завантаження…</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Предмет</th><th>Можливості</th><th>Матеріали</th><th></th></tr></thead>
      <tbody>
        <tr v-for="s in list" :key="s._id">
          <td><span class="subject-badge" :style="{ color: s.color, background: `${s.color}1f` }">{{ s.short || s.title }}</span> <b>{{ s.title }}</b></td>
          <td data-label="Можливості">
            <span v-for="f in s.features" :key="f" class="badge" style="margin-right: 4px">{{ FEATURES[f]?.label || f }}</span>
            <span v-if="!s.features.length" class="muted">тести</span>
          </td>
          <td data-label="Матеріали" class="small">
            <template v-if="used(s)">тем: {{ s.usage.topics }}, запитань: {{ s.usage.questions }}, тестів: {{ s.usage.tests }}, завдань: {{ s.usage.assignments }}</template>
            <span v-else class="muted">ще немає</span>
          </td>
          <td class="actions">
            <button class="btn btn-sm btn-icon" type="button" title="Редагувати" @click="edit(s)"><Icon name="edit" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" :disabled="used(s) > 0 || s.usage.submissions > 0" @click="remove(s)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="editing" :title="editing._id ? 'Редагування предмета' : 'Новий предмет'" @close="editing = null">
    <form id="subject-form" class="stack" @submit.prevent="save">
      <label class="field"><span>Назва</span><input v-model="editing.title" type="text" required maxlength="60" placeholder="Наприклад, Основи здоров'я"></label>
      <label class="field"><span>Коротка назва для значків</span><input v-model="editing.short" type="text" maxlength="12" placeholder="здоров."></label>
      <label class="field"><span>Колір значка</span><input v-model="editing.color" type="color"></label>
      <label class="field"><span>Порядок у списках</span><input v-model.number="editing.order" type="number" min="0" max="1000"></label>
      <div class="stack">
        <b>Додаткові можливості</b>
        <label v-for="(f, key) in FEATURES" :key="key" class="check">
          <input v-model="editing.features" type="checkbox" :value="key"> {{ f.label }} <span class="muted small">— {{ f.hint }}</span>
        </label>
      </div>
      <p class="muted small mb0">Попередній перегляд: <span class="subject-badge" :style="{ color: editing.color, background: `${editing.color}1f` }">{{ editing.short || editing.title || "предмет" }}</span></p>
    </form>
    <template #foot>
      <button class="btn" type="button" @click="editing = null">Скасувати</button>
      <button class="btn btn-primary" type="submit" form="subject-form" :disabled="busy">Зберегти</button>
    </template>
  </Modal>
</template>
