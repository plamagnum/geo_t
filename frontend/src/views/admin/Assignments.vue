<script setup>
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError, features, loadFeatures } from "../../store.js";
import { loadGames } from "../../play.js";
import { GRADES, SUBJECTS, SUBJECT_SHORT, subject, hasFeature, loadSchools, schools, classLabel, subjectStyle, FINAL_MARKS, FINAL_MARK_SHORT } from "../../lookups.js";
import { dateTime, toLocalInput } from "../../format.js";
import { MAPS } from "../../outline/maps.js";
import Modal from "../../components/Modal.vue";
import TargetPicker from "./TargetPicker.vue";
import Icon from "../../components/Icon.vue";
import { GAMES, gameInfo, gameLabel } from "../../games/index.js";

const route = useRoute();
const router = useRouter();
const list = ref([]);
const filters = reactive({ kind: "", grade: "", school: "" });
const tests = ref([]);
const mapWorks = ref([]);
const geoMaps = ref([]);
// Ігри модуля games/, які можна видати з оцінкою.
const playGames = ref([]);
const PLAY_DEFAULTS = { game: "", attempts: 3, finalMark: "best" };
const chosenPlay = computed(() => playGames.value.find((g) => g.key === editing.value?.play.game));
const GEO_LEVELS = { easy: "Легкий (без обмеження життів, можна пропускати)", normal: "Середній (обмежена кількість життів)", hard: "Складний (мало життів, час на хід, без підписів)" };
const GEO_GROUPS = { continent: "Материки — країни", country: "Країни — області, штати", physical: "Фізична географія" };
const editing = ref(null);
const busy = ref(false);

async function load() {
  try { list.value = (await api.get("/api/admin/assignments", { ...filters, subject: subject.value })).assignments; } catch (e) { notifyError(e); }
}
async function loadSources() {
  const [t, m, g] = await Promise.all([api.get("/api/admin/tests"), api.get("/api/admin/mapworks"), api.get("/api/admin/geoquiz/settings").catch(() => ({ maps: [] }))]);
  tests.value = t.tests;
  mapWorks.value = m.mapWorks;
  geoMaps.value = g.maps;
  await loadFeatures();
  if (features.games) playGames.value = (await loadGames().catch(() => [])).filter((x) => x.graded);
}

watch(subject, load);
// Тести поточного предмета (контурні карти — лише для предметів, де їх увімкнено).
const chosenTest = computed(() => tests.value.find((t) => t._id === editing.value?.test));
const testOptions = computed(() => tests.value.filter((t) => !subject.value || (t.subject || "geography") === subject.value || t._id === editing.value?.test));
const mapsAllowed = computed(() => !subject.value || hasFeature(subject.value, "maps"));

onMounted(async () => {
  loadSchools().catch(notifyError);
  await Promise.all([load(), loadSources().catch(notifyError)]);
  if (route.query.new) {
    edit(null, { test: route.query.test, mapWork: route.query.mapWork, geoquiz: route.query.geoquiz, play: route.query.play });
    router.replace({ query: {} });
  }
});

function edit(a, preset = {}) {
  if (a) {
    editing.value = {
      _id: a._id, kind: a.kind, test: a.test?._id || null, mapWork: a.mapWork?._id || null, game: a.game || "", title: a.title, note: a.note,
      geoquiz: a.geoquiz ? { ...a.geoquiz } : { map: "ukraine", difficulty: "normal", attempts: 3, finalMark: "average" },
      play: a.play ? { game: a.play.game, attempts: a.play.attempts, finalMark: a.play.finalMark } : { ...PLAY_DEFAULTS },
      targets: { classes: a.targets.classes.filter((c) => c.school).map((c) => ({ school: c.school._id, grade: c.grade, letter: c.letter || "" })), students: a.targets.students.map((s) => s._id) },
      availableFrom: toLocalInput(a.availableFrom), dueAt: toLocalInput(a.dueAt), allowLate: a.allowLate, active: a.active
    };
  } else {
    const week = new Date(Date.now() + 7 * 864e5);
    week.setHours(23, 59, 0, 0);
    editing.value = {
      kind: preset.mapWork ? "map" : preset.geoquiz ? "geoquiz" : preset.play ? "play" : "test", test: preset.test || null, mapWork: preset.mapWork || null, game: "", title: "", note: "",
      geoquiz: { map: preset.geoquiz || "ukraine", difficulty: "normal", attempts: 3, finalMark: "average" },
      play: { ...PLAY_DEFAULTS, game: preset.play || "" },
      targets: { classes: [], students: [] }, availableFrom: "", dueAt: toLocalInput(week), allowLate: true, active: true
    };
    const source = preset.test ? tests.value.find((t) => t._id === preset.test) : mapWorks.value.find((m) => m._id === preset.mapWork);
    // Якщо школа одна й у тесту вказано клас — одразу обираємо цю паралель.
    if (source?.grade && schools.value.length === 1) editing.value.targets.classes = [{ school: schools.value[0]._id, grade: source.grade, letter: "" }];
  }
}

async function save() {
  busy.value = true;
  try {
    const { _id, ...e } = editing.value;
    const body = {
      ...e,
      geoquiz: e.kind === "geoquiz" ? e.geoquiz : null,
      play: e.kind === "play" ? e.play : null,
      availableFrom: e.availableFrom ? new Date(e.availableFrom).toISOString() : null,
      dueAt: e.dueAt ? new Date(e.dueAt).toISOString() : null
    };
    if (_id) await api.put(`/api/admin/assignments/${_id}`, body);
    else await api.post("/api/admin/assignments", body);
    notify(_id ? "Завдання оновлено" : "Завдання видано");
    editing.value = null;
    await load();
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}

async function remove(a) {
  if (!window.confirm(`Видалити завдання «${titleOf(a)}»? Усі здані роботи за ним також буде видалено.`)) return;
  try { await api.del(`/api/admin/assignments/${a._id}`); await load(); } catch (e) { notifyError(e); }
}
async function toggleActive(a) {
  try {
    await api.put(`/api/admin/assignments/${a._id}`, { ...a, geoquiz: a.geoquiz || null, play: a.play || null, test: a.test?._id || null, mapWork: a.mapWork?._id || null, targets: { classes: a.targets.classes.filter((c) => c.school).map((c) => ({ school: c.school._id, grade: c.grade, letter: c.letter || "" })), students: a.targets.students.map((s) => s._id) }, active: !a.active });
    await load();
  } catch (e) { notifyError(e); }
}

const geoTitle = (id) => geoMaps.value.find((m) => m.id === id)?.title || id;
const titleOf = (a) => a.title || a.test?.title || a.mapWork?.title || (a.geoquiz ? geoTitle(a.geoquiz.map) : "") || a.play?.title || "—";
const done = (a) => (a.stats.submitted || 0) + (a.stats.checked || 0) + (a.stats.returned || 0);
// «Ліцей №3: 7 кл., 8-А; учні: …» (назва школи — лише якщо шкіл кілька).
const targetLabel = (a) => {
  const bySchool = new Map();
  a.targets.classes.filter((c) => c.school).forEach((c) => {
    const key = c.school.name;
    if (!bySchool.has(key)) bySchool.set(key, []);
    bySchool.get(key).push(c.letter ? classLabel(c.grade, c.letter) : `${c.grade} кл.`);
  });
  const parts = [...bySchool].map(([name, list]) => (schools.value.length > 1 ? `${name}: ${list.join(", ")}` : list.join(", ")));
  if (a.targets.students.length) parts.push(`учні: ${a.targets.students.slice(0, 3).map((s) => s.name).join(", ")}${a.targets.students.length > 3 ? ` +${a.targets.students.length - 3}` : ""}`);
  return parts.join("; ");
};
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Видані завдання</h1>
    <button class="btn btn-primary" type="button" @click="edit()"><Icon name="send" :size="18" /> Видати завдання</button>
  </div>
  <div class="toolbar-filters mt">
    <label v-if="mapsAllowed" class="field"><span>Тип</span><select v-model="filters.kind" @change="load"><option value="">Усі</option><option value="test">Тести</option><option value="map">Контурні карти</option></select></label>
    <label v-if="schools.length > 1" class="field"><span>Школа</span><select v-model="filters.school" @change="load"><option value="">Усі</option><option v-for="x in schools" :key="x._id" :value="x._id">{{ x.name }}</option></select></label>
    <label class="field"><span>Клас</span><select v-model="filters.grade" @change="load"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
  </div>
  <div v-if="!list.length" class="card empty">Завдань ще не видано.</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Завдання</th><th>Кому</th><th>Термін</th><th>Здали</th><th>Перевірити</th><th></th></tr></thead>
      <tbody>
        <tr v-for="a in list" :key="a._id" class="clickable" :style="{ opacity: a.active ? 1 : .55 }" @click="router.push(`/admin/results?assignment=${a._id}`)">
          <td>
            <span class="badge" :class="a.kind === 'test' ? 'badge-ok' : 'badge-progress'">{{ a.kind === "map" ? "карта" : a.kind === "geoquiz" ? "вгадай на карті" : a.kind === "play" ? `${a.play?.icon || ""} гра` : a.game ? gameLabel(a.game) : "тест" }}</span>
            <span v-if="!subject" class="subject-badge" :style="subjectStyle(a.subject)" :title="SUBJECTS[a.subject]">{{ SUBJECT_SHORT[a.subject] }}</span>
            <b> {{ titleOf(a) }}</b>
            <div v-if="a.kind === 'map'" class="muted small">{{ MAPS[a.mapWork?.baseMap]?.title }}</div>
            <div v-if="a.kind === 'geoquiz'" class="muted small">{{ { easy: "легкий", normal: "середній", hard: "складний" }[a.geoquiz?.difficulty] }} рівень · спроб: {{ a.geoquiz?.attempts }}<template v-if="a.geoquiz?.attempts > 1"> · підсумкова {{ FINAL_MARK_SHORT[a.geoquiz.finalMark || "average"] }}</template></div>
            <div v-if="a.kind === 'play'" class="muted small">спроб: {{ a.play?.attempts }}<template v-if="a.play?.attempts > 1"> · підсумкова {{ FINAL_MARK_SHORT[a.play.finalMark] }}</template></div>
            <div v-if="!a.active" class="muted small">приховано від учнів</div>
          </td>
          <td data-label="Кому" class="small">{{ targetLabel(a) }}</td>
          <td data-label="Термін" class="nowrap small">{{ a.dueAt ? dateTime(a.dueAt) : "без терміну" }}<div v-if="new Date(a.availableFrom) > new Date()" class="muted">з {{ dateTime(a.availableFrom) }}</div></td>
          <td data-label="Здали"><b>{{ done(a) }}</b> / {{ a.audience }}<span v-if="a.stats.in_progress" class="muted small"> (виконують: {{ a.stats.in_progress }})</span></td>
          <td data-label="Перевірити"><span v-if="a.stats.submitted" class="badge badge-wait">{{ a.stats.submitted }}</span><span v-else class="muted">—</span></td>
          <td class="actions" @click.stop>
            <button class="btn btn-sm btn-icon" type="button" :title="a.active ? 'Приховати від учнів' : 'Показати учням'" @click="toggleActive(a)"><Icon :name="a.active ? 'eye' : 'x'" :size="16" /></button>
            <button class="btn btn-sm btn-icon" type="button" title="Редагувати" @click="edit(a)"><Icon name="edit" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(a)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="editing" :title="editing._id ? 'Редагування завдання' : 'Видати завдання'" wide @close="editing = null">
    <form id="assignment-form" class="stack" @submit.prevent="save">
      <div v-if="mapsAllowed || playGames.length || editing.kind !== 'test'" class="chips">
        <button type="button" class="chip" :aria-pressed="editing.kind === 'test'" @click="editing.kind = 'test'"><Icon name="quiz" :size="16" /> Тест</button>
        <button v-if="mapsAllowed || editing.kind === 'map'" type="button" class="chip" :aria-pressed="editing.kind === 'map'" @click="editing.kind = 'map'"><Icon name="map" :size="16" /> Контурна карта</button>
        <button v-if="playGames.length || editing.kind === 'play'" type="button" class="chip" :aria-pressed="editing.kind === 'play'" @click="editing.kind = 'play'"><Icon name="dice" :size="16" /> Гра</button>
        <button v-if="mapsAllowed || editing.kind === 'geoquiz'" type="button" class="chip" :aria-pressed="editing.kind === 'geoquiz'" @click="editing.kind = 'geoquiz'"><Icon name="pin" :size="16" /> Вгадай на карті</button>
      </div>
      <template v-if="editing.kind === 'play'">
        <label class="field"><span>Гра</span>
          <select v-model="editing.play.game" required>
            <option value="" disabled>Оберіть гру…</option>
            <option v-for="g in playGames" :key="g.key" :value="g.key">{{ g.icon }} {{ g.title }}{{ g.grades.length ? ` (${g.grades.join(", ")} кл.)` : "" }}</option>
          </select>
          <p v-if="chosenPlay" class="hint">{{ chosenPlay.description }}</p>
        </label>
        <div class="grid grid-2">
          <label class="field"><span>Кількість спроб (1–100)</span><input v-model.number="editing.play.attempts" type="number" min="1" max="100" inputmode="numeric"></label>
          <label v-if="editing.play.attempts > 1" class="field"><span>Підсумкова оцінка</span>
            <select v-model="editing.play.finalMark"><option v-for="(label, key) in FINAL_MARKS" :key="key" :value="key">{{ label[0].toUpperCase() + label.slice(1) }}</option></select>
          </label>
        </div>
        <p class="hint">Оцінка — за частку правильних рішень (100 % → 12). Після кожного рішення учень бачить пояснення, а числа й напрямки в новій спробі інші.</p>
      </template>
      <template v-if="editing.kind === 'geoquiz'">
        <label class="field"><span>Карта</span>
          <select v-model="editing.geoquiz.map" required>
            <optgroup v-for="(label, key) in GEO_GROUPS" :key="key" :label="label">
              <option v-for="m in geoMaps.filter((x) => x.category === key)" :key="m.id" :value="m.id">{{ m.flag }} {{ m.title }} — {{ m.subtitle }}{{ m.enabled ? "" : " (вимкнено у вільній грі)" }}</option>
            </optgroup>
          </select>
        </label>
        <div class="grid grid-2">
          <label class="field"><span>Рівень</span><select v-model="editing.geoquiz.difficulty"><option v-for="(label, key) in GEO_LEVELS" :key="key" :value="key">{{ label }}</option></select></label>
          <label class="field"><span>Кількість спроб (1–100)</span><input v-model.number="editing.geoquiz.attempts" type="number" min="1" max="100" inputmode="numeric"></label>
        </div>
        <label v-if="editing.geoquiz.attempts > 1" class="field"><span>Підсумкова оцінка</span>
          <select v-model="editing.geoquiz.finalMark"><option v-for="(label, key) in FINAL_MARKS" :key="key" :value="key">{{ label[0].toUpperCase() + label.slice(1) }}</option></select>
        </label>
        <p class="hint">Оцінка — за відсоток об’єктів, знайдених з першої спроби (100 % → 12). Кожна спроба — окрема робота в «Результатах», а підсумкова — у «Результатах» → «Підсумкові оцінки».</p>
      </template>
      <label v-if="editing.kind === 'test'" class="field"><span>Тест</span>
        <select v-model="editing.test" required><option :value="null" disabled>Оберіть тест…</option><option v-for="t in testOptions" :key="t._id" :value="t._id">{{ !subject ? `[${SUBJECT_SHORT[t.subject || "geography"]}] ` : "" }}{{ t.title }}{{ t.grade ? ` (${t.grade} кл.)` : "" }} — {{ t.questionCount }} зап.</option></select>
        <p v-if="!testOptions.length" class="hint">Спершу <RouterLink to="/admin/tests/new">створіть тест</RouterLink>.</p>
        <p v-else-if="chosenTest" class="hint">Спроб: {{ chosenTest.settings?.maxAttempts || 1 }}<template v-if="chosenTest.settings?.maxAttempts > 1">, підсумкова оцінка — {{ FINAL_MARKS[chosenTest.settings.finalMark || "average"] }}</template>. Змінити (до 100 спроб) — у <RouterLink :to="`/admin/tests/${chosenTest._id}`">налаштуваннях тесту</RouterLink>.</p>
      </label>
      <label v-if="editing.kind === 'test'" class="field"><span>Формат</span>
        <select v-model="editing.game">
          <option value="">Звичайний тест</option>
          <option v-for="g in GAMES" :key="g.key" :value="g.key">Гра: {{ g.icon }} {{ g.name }}</option>
        </select>
        <p v-if="editing.game" class="hint">{{ gameInfo(editing.game)?.description }} У грі беруть участь лише запитання з вибором відповіді; правильну відповідь учень бачить одразу, таймер тесту не діє. Оцінка й кількість спроб — як у тесті.</p>
      </label>
      <label v-else-if="editing.kind === 'map'" class="field"><span>Контурна карта</span>
        <select v-model="editing.mapWork" required><option :value="null" disabled>Оберіть практичну роботу…</option><option v-for="m in mapWorks" :key="m._id" :value="m._id">{{ m.title }} — {{ MAPS[m.baseMap]?.title }}</option></select>
        <p v-if="!mapWorks.length" class="hint">Спершу <RouterLink to="/admin/maps">створіть практичну роботу</RouterLink>.</p>
      </label>
      <div class="grid grid-2">
        <label class="field"><span>Назва для учнів (необов’язково)</span><input v-model="editing.title" type="text" maxlength="200" placeholder="за замовчуванням — назва тесту чи карти"></label>
        <label class="field"><span>Примітка</span><input v-model="editing.note" type="text" maxlength="2000" placeholder="Напр.: повторіть § 12"></label>
      </div>
      <div class="grid grid-2">
        <label class="field"><span>Доступно з</span><input v-model="editing.availableFrom" type="datetime-local"><p class="hint">Порожньо — одразу.</p></label>
        <label class="field"><span>Здати до</span><input v-model="editing.dueAt" type="datetime-local"><p class="hint">Порожньо — без терміну.</p></label>
      </div>
      <div class="row">
        <label class="check"><input v-model="editing.allowLate" type="checkbox"> Приймати після терміну (з позначкою «запізн.»)</label>
        <label class="check"><input v-model="editing.active" type="checkbox"> Показувати учням</label>
      </div>
      <h3 class="mb0">Кому видати</h3>
      <TargetPicker v-model="editing.targets" />
    </form>
    <template #foot>
      <button class="btn" type="button" @click="editing = null">Скасувати</button>
      <button class="btn btn-primary" type="submit" form="assignment-form" :disabled="busy">{{ editing._id ? "Зберегти" : "Видати" }}</button>
    </template>
  </Modal>
</template>
