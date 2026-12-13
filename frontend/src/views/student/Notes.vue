<script setup>
import { ref, reactive, computed, onMounted } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { dateTime } from "../../format.js";
import { SUBJECTS, subjectList, subjectStyle } from "../../lookups.js";
import Icon from "../../components/Icon.vue";

const notes = ref([]);
const loading = ref(true);
const busy = ref(false);
const search = ref("");
const filter = ref("");

// Предмет міг бути видалений учителем — тоді нотатка стає «без предмета».
const knownSubject = (key) => (key && SUBJECTS[key] ? key : "");
const empty = () => ({ id: null, title: "", content: "", subject: "", pinned: false });
const form = reactive(empty());
let saved = JSON.stringify(empty());
const dirty = computed(() => JSON.stringify({ ...form }) !== saved);

function fill(note) {
  Object.assign(form, empty(), note ? { id: note.id, title: note.title, content: note.content, subject: knownSubject(note.subject), pinned: note.pinned } : {});
  saved = JSON.stringify({ ...form });
}

const confirmDrop = () => !dirty.value || confirm("Зміни в нотатці не збережено. Відкинути їх?");

async function load() {
  try {
    notes.value = (await api.get("/api/student/notes")).notes;
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
onBeforeRouteLeave(() => confirmDrop());

const shown = computed(() => {
  const q = search.value.trim().toLowerCase();
  return notes.value.filter((n) => (!filter.value || n.subject === filter.value)
    && (!q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)));
});
// Фільтри лише за тими предметами, де вже є нотатки.
const usedSubjects = computed(() => subjectList.value.filter((s) => notes.value.some((n) => n.subject === s.key)));

function edit(note) {
  if (form.id === note.id || !confirmDrop()) return;
  fill(note);
  document.getElementById("note-title")?.focus();
}
function cancel() {
  if (confirmDrop()) fill(null);
}

async function save() {
  busy.value = true;
  try {
    const body = { title: form.title, content: form.content, subject: form.subject, pinned: form.pinned };
    if (form.id) await api.put(`/api/student/notes/${form.id}`, body);
    else await api.post("/api/student/notes", body);
    notify(form.id ? "Нотатку оновлено" : "Нотатку додано");
    fill(null);
    await load();
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}

async function togglePin(note) {
  try {
    await api.put(`/api/student/notes/${note.id}`, { title: note.title, content: note.content, subject: knownSubject(note.subject), pinned: !note.pinned });
    if (form.id === note.id) {
      form.pinned = !note.pinned;
      saved = JSON.stringify({ ...JSON.parse(saved), pinned: form.pinned });
    }
    await load();
  } catch (e) {
    notifyError(e);
  }
}

async function remove(note) {
  if (!confirm(`Видалити нотатку «${note.title}»?`)) return;
  try {
    await api.del(`/api/student/notes/${note.id}`);
    if (form.id === note.id) fill(null);
    notify("Нотатку видалено");
    await load();
  } catch (e) {
    notifyError(e);
  }
}
</script>

<template>
  <h1>Мої нотатки</h1>
  <div class="notes-layout">
    <form class="card stack notes-form" @submit.prevent="save">
      <h2 class="mb0">{{ form.id ? "Редагувати нотатку" : "Нова нотатка" }}</h2>
      <label class="field"><span>Заголовок</span><input id="note-title" v-model="form.title" type="text" required maxlength="200" placeholder="Наприклад, Рельєф України"></label>
      <label class="field"><span>Предмет</span>
        <select v-model="form.subject">
          <option value="">Без предмета</option>
          <option v-for="s in subjectList" :key="s.key" :value="s.key">{{ s.title }}</option>
        </select>
      </label>
      <label class="field"><span>Зміст</span><textarea v-model="form.content" rows="9" maxlength="20000" placeholder="Текст нотатки…"></textarea></label>
      <label class="check"><input v-model="form.pinned" type="checkbox"> Закріпити вгорі списку</label>
      <div class="row">
        <button class="btn btn-primary" type="submit" :disabled="busy">{{ form.id ? "Зберегти зміни" : "Додати нотатку" }}</button>
        <button v-if="form.id || dirty" class="btn" type="button" @click="cancel">Скасувати</button>
      </div>
    </form>

    <section class="stack">
      <div v-if="notes.length" class="row">
        <input v-model="search" type="search" placeholder="Пошук у нотатках" aria-label="Пошук у нотатках" class="notes-search">
        <div v-if="usedSubjects.length" class="chips">
          <button type="button" class="chip" :aria-pressed="filter === ''" @click="filter = ''">Усі</button>
          <button v-for="s in usedSubjects" :key="s.key" type="button" class="chip" :aria-pressed="filter === s.key" @click="filter = s.key">{{ s.title }}</button>
        </div>
      </div>

      <div v-if="loading" class="empty">Завантаження…</div>
      <div v-else-if="!notes.length" class="card empty">
        <div class="notes-empty-icon">📝</div>
        <b>У вас ще немає нотаток</b>
        <p class="muted mb0">Створіть першу нотатку, щоб зберегти важливе з уроку.</p>
      </div>
      <div v-else-if="!shown.length" class="card empty">Нічого не знайдено.</div>
      <article v-for="n in shown" :key="n.id" class="card note-card" :class="{ editing: form.id === n.id }">
        <div class="row between note-head">
          <h3 class="mb0">
            <Icon v-if="n.pinned" name="pin" :size="16" class="note-pin" />
            {{ n.title }}
          </h3>
          <div class="row note-actions">
            <button class="btn btn-sm btn-icon" type="button" :title="n.pinned ? 'Відкріпити' : 'Закріпити'" :aria-label="n.pinned ? 'Відкріпити' : 'Закріпити'" :aria-pressed="n.pinned" @click="togglePin(n)"><Icon name="pin" :size="16" /></button>
            <button class="btn btn-sm btn-icon" type="button" title="Редагувати" aria-label="Редагувати" @click="edit(n)"><Icon name="edit" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" aria-label="Видалити" @click="remove(n)"><Icon name="trash" :size="16" /></button>
          </div>
        </div>
        <div v-if="n.content" class="note-content">{{ n.content }}</div>
        <div class="muted small">
          <span v-if="n.subject && SUBJECTS[n.subject]" class="subject-badge" :style="subjectStyle(n.subject)">{{ SUBJECTS[n.subject] }}</span>
          Оновлено: {{ dateTime(n.updatedAt) }}
        </div>
      </article>
    </section>
  </div>
</template>

<style scoped>
.notes-layout { display: grid; grid-template-columns: minmax(280px, 380px) minmax(0, 1fr); gap: 16px; align-items: start; }
.notes-form { position: sticky; top: 80px; }
.notes-search { flex: 1 1 220px; }
.note-card { display: grid; gap: 8px; }
.note-card.editing { outline: 2px solid var(--accent); }
.note-head { flex-wrap: nowrap; align-items: flex-start; }
.note-head h3 { font-size: 1.05rem; overflow-wrap: anywhere; }
.note-pin { color: var(--accent); vertical-align: -2px; }
.note-actions { flex-wrap: nowrap; gap: 6px; }
.note-actions [aria-pressed="true"] { color: var(--accent); border-color: var(--accent); }
.note-content { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
.notes-empty-icon { font-size: 2.4rem; }
@media (max-width: 900px) {
  .notes-layout { grid-template-columns: 1fr; }
  .notes-form { position: static; }
}
</style>
