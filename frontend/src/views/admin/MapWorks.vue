<script setup>
import { ref, onMounted } from "vue";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, loadTopics, topics, topicTitle } from "../../lookups.js";
import { MAPS, MAP_LIST } from "../../outline/maps.js";
import { PALETTES, PALETTE_OPTIONS, paletteAvailable, paletteFor } from "../../outline/themes.js";
import Modal from "../../components/Modal.vue";
import OutlineEditor from "../../components/OutlineEditor.vue";
import Icon from "../../components/Icon.vue";

const list = ref([]);
const editing = ref(null);
const preview = ref("");
const busy = ref(false);

async function load() {
  try { list.value = (await api.get("/api/admin/mapworks")).mapWorks; } catch (e) { notifyError(e); }
}
onMounted(() => { load(); loadTopics().catch(notifyError); });

function edit(m) {
  editing.value = m
    ? { _id: m._id, title: m.title, topic: m.topic?._id || null, grade: m.grade, baseMap: m.baseMap, palette: m.palette || "default", instructions: m.instructions, tasksText: m.tasks.join("\n"), maxScore: m.maxScore }
    : { title: "", topic: null, grade: null, baseMap: "africa", palette: "default", instructions: "", tasksText: MAPS.africa.tasks.join("\n"), maxScore: 12 };
}
function useDefaultTasks() {
  const map = MAPS[editing.value.baseMap];
  const theme = paletteFor(editing.value.palette, editing.value.baseMap);
  editing.value.tasksText = (theme ? theme.tasks(map.title) : map?.tasks || []).join("\n");
}

async function save() {
  busy.value = true;
  try {
    const { _id, tasksText, ...rest } = editing.value;
    if (!paletteAvailable(rest.palette, rest.baseMap)) rest.palette = "default";
    const body = { ...rest, tasks: tasksText.split("\n").map((s) => s.trim()).filter(Boolean) };
    if (_id) await api.put(`/api/admin/mapworks/${_id}`, body);
    else await api.post("/api/admin/mapworks", body);
    notify("Збережено");
    editing.value = null;
    await load();
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}
async function remove(m) {
  if (!window.confirm(`Видалити контурну карту «${m.title}»?`)) return;
  try { await api.del(`/api/admin/mapworks/${m._id}`); await load(); } catch (e) { notifyError(e); }
}
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Контурні карти</h1>
    <button class="btn btn-primary" type="button" @click="edit()"><Icon name="plus" :size="18" /> Нова практична робота</button>
  </div>
  <p class="muted">Практична робота — основа карти (материк, світ, Україна) і перелік завдань. Видайте її класу чи окремим учням у розділі «Видані завдання».</p>
  <div v-if="!list.length" class="card empty">Ще немає практичних робіт.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Назва</th><th>Основа</th><th>Клас</th><th>Завдань</th><th></th></tr></thead>
      <tbody>
        <tr v-for="m in list" :key="m._id">
          <td><b>{{ m.title }}</b><div class="muted small">{{ m.topic?.title }}</div></td>
          <td data-label="Основа">{{ MAPS[m.baseMap]?.title }}<div v-if="PALETTES[m.palette]" class="muted small">палітра: {{ PALETTES[m.palette].title.toLowerCase() }}</div></td>
          <td data-label="Клас">{{ m.grade || "—" }}</td>
          <td data-label="Завдань">{{ m.tasks.length }}</td>
          <td class="actions">
            <RouterLink class="btn btn-sm" :to="`/admin/assignments?new=1&mapWork=${m._id}`"><Icon name="send" :size="16" /> Видати</RouterLink>
            <button class="btn btn-sm btn-icon" type="button" title="Переглянути основу" @click="preview = m.baseMap"><Icon name="eye" :size="16" /></button>
            <button class="btn btn-sm btn-icon" type="button" title="Редагувати" @click="edit(m)"><Icon name="edit" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(m)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="editing" :title="editing._id ? 'Редагування практичної роботи' : 'Нова практична робота'" wide @close="editing = null">
    <form id="mapwork-form" class="stack" @submit.prevent="save">
      <label class="field"><span>Назва</span><input v-model="editing.title" type="text" maxlength="200" required placeholder="Практична робота №3. Рельєф Африки"></label>
      <div class="grid grid-3">
        <label class="field"><span>Основа карти</span><select v-model="editing.baseMap"><option v-for="m in MAP_LIST" :key="m.key" :value="m.key">{{ m.title }}</option></select></label>
        <label class="field"><span>Тема</span><select v-model="editing.topic"><option :value="null">—</option><option v-for="t in topics" :key="t._id" :value="t._id">{{ topicTitle(t) }}</option></select></label>
        <label class="field"><span>Клас</span><select v-model="editing.grade"><option :value="null">—</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
      </div>
      <label class="field"><span>Палітра області</span>
        <select v-model="editing.palette"><option v-for="[key, title] in PALETTE_OPTIONS" :key="key" :value="key" :disabled="!paletteAvailable(key, editing.baseMap)">{{ title }}</option></select>
        <small class="muted">Тематична палітра додає рядок кольорів (природні зони, класи опадів; для України — висоти, тектоніка, господарство) і легенду під картою. Кнопка «Підставити типові завдання» бере шаблони обраної палітри. Еталонні шари вчитель бачить під час перевірки, учень — після зарахування.</small>
      </label>
      <label class="field"><span>Інструкція</span><textarea v-model="editing.instructions" rows="2" maxlength="3000" placeholder="Наприклад: користуйся атласом, підписуй об’єкти синім кольором…" /></label>
      <label class="field"><span>Завдання (кожне з нового рядка)</span><textarea v-model="editing.tasksText" rows="6" /></label>
      <div class="row"><button class="btn btn-sm" type="button" @click="useDefaultTasks">Підставити типові завдання для цієї карти</button></div>
      <div><span class="label">Попередній перегляд основи</span><OutlineEditor :key="editing.baseMap" :map-key="editing.baseMap" read-only allow-answers allow-reference :palette="editing.palette" /></div>
    </form>
    <template #foot>
      <button class="btn" type="button" @click="editing = null">Скасувати</button>
      <button class="btn btn-primary" type="submit" form="mapwork-form" :disabled="busy">Зберегти</button>
    </template>
  </Modal>

  <Modal v-if="preview" :title="MAPS[preview]?.title" wide @close="preview = ''">
    <OutlineEditor :map-key="preview" read-only allow-answers allow-reference />
  </Modal>
</template>
