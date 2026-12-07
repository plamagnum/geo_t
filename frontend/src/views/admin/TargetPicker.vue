<script setup>
// Вибір адресатів завдання: цілі паралелі чи окремі класи (7-А) у школах та/або окремі учні.
import { ref, computed, onMounted } from "vue";
import { GRADES, loadStudents, students, loadSchools, schools, classLabel } from "../../lookups.js";
import { notifyError } from "../../store.js";

const model = defineModel({ type: Object, required: true }); // { classes: [{ school, grade, letter }], students: [] }
const search = ref("");
const schoolFilter = ref("");
onMounted(() => {
  loadStudents(true).catch(notifyError);
  loadSchools(true).catch(notifyError);
});

const has = (school, grade, letter = "") => model.value.classes.some((c) => c.school === school && c.grade === grade && (c.letter || "") === letter);
function toggle(school, grade, letter = "") {
  if (has(school, grade, letter)) {
    model.value.classes = model.value.classes.filter((c) => !(c.school === school && c.grade === grade && (c.letter || "") === letter));
    return;
  }
  // Уся паралель замінює окремі класи цієї паралелі.
  const rest = letter ? model.value.classes : model.value.classes.filter((c) => !(c.school === school && c.grade === grade));
  model.value.classes = [...rest, { school, grade, letter }];
}
const wholeGrade = (school, grade) => has(school, grade, "");
// Букви, які вже є в школі (за зареєстрованими учнями), згруповані за паралеллю.
const lettersOf = (s, grade) => s.classes.filter((c) => c.grade === grade && c.letter).map((c) => c.letter);
const sizeOf = (s, grade) => s.classes.filter((c) => c.grade === grade).reduce((n, c) => n + c.students, 0);

const covered = (st) => model.value.classes.some((c) => c.school === String(st.school) && c.grade === st.grade && (!c.letter || c.letter === (st.classLetter || "")));
const filtered = computed(() => students.value.filter((s) =>
  (!schoolFilter.value || String(s.school) === schoolFilter.value)
  && (!search.value || `${s.name} ${s.login} ${s.grade}${s.classLetter || ""}`.toLowerCase().includes(search.value.toLowerCase()))));
const toggleStudent = (id) => {
  model.value.students = model.value.students.includes(id) ? model.value.students.filter((x) => x !== id) : [...model.value.students, id];
};
const count = computed(() => students.value.filter((s) => covered(s) || model.value.students.includes(s._id)).length);
const schoolOf = (id) => schools.value.find((s) => s._id === String(id))?.name || "";
</script>

<template>
  <div class="stack">
    <div>
      <span class="label">Класи</span>
      <div v-for="s in schools" :key="s._id" class="class-block">
        <div v-if="schools.length > 1" style="font-weight: 600; margin-bottom: 6px">{{ s.name }}</div>
        <div class="chips">
          <template v-for="g in GRADES" :key="g">
            <button type="button" class="chip" :aria-pressed="wholeGrade(s._id, g)" :title="sizeOf(s, g) ? `Учнів: ${sizeOf(s, g)}` : 'Учнів ще немає'" @click="toggle(s._id, g)">
              {{ g }} кл.<span v-if="sizeOf(s, g)" class="muted small">&nbsp;· {{ sizeOf(s, g) }}</span>
            </button>
            <button v-for="l in lettersOf(s, g)" :key="`${g}${l}`" type="button" class="chip" :aria-pressed="wholeGrade(s._id, g) || has(s._id, g, l)" :disabled="wholeGrade(s._id, g)" @click="toggle(s._id, g, l)">{{ classLabel(g, l) }}</button>
          </template>
        </div>
      </div>
      <p class="hint">«7 кл.» — уся паралель (і ті, хто зареєструється пізніше); «7-А» — лише цей клас.</p>
    </div>
    <div>
      <span class="label">Окремі учні <template v-if="model.students.length">(обрано {{ model.students.length }})</template></span>
      <div class="toolbar-filters" style="margin-bottom: 8px">
        <input v-model="search" type="search" placeholder="Пошук учня або класу (7А)…" aria-label="Пошук учня">
        <select v-if="schools.length > 1" v-model="schoolFilter" aria-label="Школа"><option value="">Усі школи</option><option v-for="s in schools" :key="s._id" :value="s._id">{{ s.name }}</option></select>
      </div>
      <div class="pick-list" style="max-height: 260px">
        <div v-if="!filtered.length" class="empty">Учнів не знайдено.</div>
        <label v-for="s in filtered" :key="s._id" class="pick-item">
          <input type="checkbox" :checked="model.students.includes(s._id) || covered(s)" :disabled="covered(s)" @change="toggleStudent(s._id)">
          <span>{{ s.name }} <span class="muted small">· {{ classLabel(s.grade, s.classLetter) }}<template v-if="schools.length > 1"> · {{ schoolOf(s.school) }}</template> · {{ s.login }}</span><span v-if="covered(s)" class="muted small"> (увесь клас)</span></span>
        </label>
      </div>
    </div>
    <p class="muted small mb0">Завдання побачать учнів: <b>{{ count }}</b></p>
  </div>
</template>
