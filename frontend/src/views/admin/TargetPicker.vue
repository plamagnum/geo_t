<script setup>
// Вибір адресатів завдання: цілі класи та/або окремі учні.
import { ref, computed, onMounted } from "vue";
import { GRADES, loadStudents, students } from "../../lookups.js";
import { notifyError } from "../../store.js";

const model = defineModel({ type: Object, required: true }); // { grades: [], students: [] }
const search = ref("");
const gradeFilter = ref("");
onMounted(() => loadStudents(true).catch(notifyError));

const filtered = computed(() => students.value.filter((s) =>
  (!gradeFilter.value || s.grade === Number(gradeFilter.value))
  && (!search.value || `${s.name} ${s.login}`.toLowerCase().includes(search.value.toLowerCase()))));
const toggleGrade = (g) => {
  model.value.grades = model.value.grades.includes(g) ? model.value.grades.filter((x) => x !== g) : [...model.value.grades, g].sort();
};
const toggleStudent = (id) => {
  model.value.students = model.value.students.includes(id) ? model.value.students.filter((x) => x !== id) : [...model.value.students, id];
};
const coveredByGrade = (s) => model.value.grades.includes(s.grade);
const count = computed(() => students.value.filter((s) => coveredByGrade(s) || model.value.students.includes(s._id)).length);
</script>

<template>
  <div class="stack">
    <div>
      <span class="label">Цілі класи</span>
      <div class="chips">
        <button v-for="g in GRADES" :key="g" type="button" class="chip" :aria-pressed="model.grades.includes(g)" @click="toggleGrade(g)">{{ g }} клас</button>
      </div>
    </div>
    <div>
      <span class="label">Окремі учні <template v-if="model.students.length">(обрано {{ model.students.length }})</template></span>
      <div class="toolbar-filters" style="margin-bottom: 8px">
        <input v-model="search" type="search" placeholder="Пошук учня…" aria-label="Пошук учня">
        <select v-model="gradeFilter" aria-label="Клас"><option value="">Усі класи</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} кл.</option></select>
      </div>
      <div class="pick-list" style="max-height: 260px">
        <div v-if="!filtered.length" class="empty">Учнів не знайдено.</div>
        <label v-for="s in filtered" :key="s._id" class="pick-item">
          <input type="checkbox" :checked="model.students.includes(s._id) || coveredByGrade(s)" :disabled="coveredByGrade(s)" @change="toggleStudent(s._id)">
          <span>{{ s.name }} <span class="muted small">· {{ s.grade }} кл. · {{ s.login }}</span><span v-if="coveredByGrade(s)" class="muted small"> (увесь клас)</span></span>
        </label>
      </div>
    </div>
    <p class="muted small mb0">Завдання побачать учнів: <b>{{ count }}</b></p>
  </div>
</template>
