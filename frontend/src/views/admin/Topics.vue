<script setup>
import { ref, computed, onMounted } from "vue";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, SUBJECTS, SUBJECT_SHORT, subject, defaultSubject, hasFeature, loadTopics, topics, subjectStyle } from "../../lookups.js";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";

const grade = ref("");
const editing = ref(null);
const busy = ref(false);
onMounted(() => loadTopics(true).catch(notifyError));
const list = computed(() => topics.value.filter((t) => (!grade.value || t.grade === Number(grade.value)) && (!subject.value || (t.subject || "geography") === subject.value)));

const edit = (t) => { editing.value = t ? { ...t, subject: t.subject || "geography" } : { title: "", subject: defaultSubject(), grade: grade.value ? Number(grade.value) : null, practical: false, description: "" }; };
async function save() {
  busy.value = true;
  try {
    const body = { title: editing.value.title, subject: editing.value.subject, grade: editing.value.grade, practical: editing.value.practical, description: editing.value.description };
    if (editing.value._id) await api.put(`/api/admin/topics/${editing.value._id}`, body);
    else await api.post("/api/admin/topics", body);
    editing.value = null;
    notify("Збережено");
    await loadTopics(true);
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}
async function remove(t) {
  if (!window.confirm(`Видалити тему «${t.title}»?`)) return;
  try {
    await api.del(`/api/admin/topics/${t._id}`);
  } catch (e) {
    if (e.status !== 409 || !window.confirm(e.message)) return notifyError(e);
    await api.del(`/api/admin/topics/${t._id}`, { force: true }).catch(notifyError);
  }
  await loadTopics(true);
}
</script>

<template>
  <div class="row between"><h1 class="mb0">Теми</h1><button class="btn btn-primary" type="button" @click="edit()"><Icon name="plus" :size="18" /> Нова тема</button></div>
  <p class="muted">Теми групують запитання, тести й практичні роботи.</p>
  <div class="chips" style="margin-bottom: 12px">
    <button type="button" class="chip" :aria-pressed="grade === ''" @click="grade = ''">Усі</button>
    <button v-for="g in GRADES" :key="g" type="button" class="chip" :aria-pressed="grade === String(g)" @click="grade = String(g)">{{ g }} клас</button>
  </div>
  <div v-if="!list.length" class="card empty">Тем ще немає.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Назва</th><th>Клас</th><th>Тип</th><th>Запитань</th><th></th></tr></thead>
      <tbody>
        <tr v-for="t in list" :key="t._id">
          <td><span v-if="!subject" class="subject-badge" :style="subjectStyle(t.subject)" :title="SUBJECTS[t.subject]">{{ SUBJECT_SHORT[t.subject || "geography"] }}</span> <b>{{ t.title }}</b><div v-if="t.description" class="muted small">{{ t.description }}</div></td>
          <td data-label="Клас">{{ t.grade ? `${t.grade} кл.` : "усі" }}</td>
          <td data-label="Тип"><span class="badge" :class="t.practical ? 'badge-progress' : ''">{{ t.practical ? "практична робота" : "тести" }}</span></td>
          <td data-label="Запитань"><RouterLink :to="`/admin/questions?topic=${t._id}`">{{ t.questionCount }}</RouterLink></td>
          <td class="actions">
            <button class="btn btn-sm btn-icon" type="button" title="Редагувати" @click="edit(t)"><Icon name="edit" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(t)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="editing" :title="editing._id ? 'Редагування теми' : 'Нова тема'" @close="editing = null">
    <form id="topic-form" class="stack" @submit.prevent="save">
      <label class="field"><span>Назва</span><input v-model="editing.title" type="text" required maxlength="200"></label>
      <label class="field"><span>Предмет</span>
        <select v-model="editing.subject"><option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option></select>
      </label>
      <label class="field"><span>Клас</span>
        <select v-model="editing.grade"><option :value="null">Для всіх класів</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select>
      </label>
      <label v-if="hasFeature(editing.subject, 'maps')" class="check"><input v-model="editing.practical" type="checkbox"> Тема практичної роботи (контурні карти)</label>
      <label class="field"><span>Опис</span><textarea v-model="editing.description" maxlength="2000" /></label>
    </form>
    <template #foot>
      <button class="btn" type="button" @click="editing = null">Скасувати</button>
      <button class="btn btn-primary" type="submit" form="topic-form" :disabled="busy">Зберегти</button>
    </template>
  </Modal>
</template>
