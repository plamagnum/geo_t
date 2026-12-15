<script setup>
// «Вгадай на карті» для вчителя: які карти бачать учні, життя й час на хід, статистика, усі ігри.
import { ref, reactive, computed, onMounted, watch } from "vue";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { dateTime, duration } from "../../format.js";
import { GRADES, loadSchools, schools, classLabel } from "../../lookups.js";
import Icon from "../../components/Icon.vue";

const LEVELS = { easy: "легкий", normal: "середній", hard: "складний" };
const GROUPS = { continent: "Материки — країни", country: "Країни — області, штати", physical: "Фізична географія" };
const settings = ref(null);
const busy = ref(false);
let saved = "";
const dirty = computed(() => settings.value && JSON.stringify(settings.value) !== saved);

async function loadSettings() {
  const s = await api.get("/api/admin/geoquiz/settings");
  settings.value = s;
  saved = JSON.stringify(s);
}
async function save() {
  busy.value = true;
  try {
    const s = settings.value;
    await api.put("/api/admin/geoquiz/settings", {
      normalLives: s.normalLives, hardLives: s.hardLives, hardTurnLimit: s.hardTurnLimit,
      maps: s.maps.map((m) => ({ id: m.id, enabled: m.enabled, title: m.title, subtitle: m.subtitle }))
    });
    await loadSettings();
    notify("Збережено");
  } catch (e) {
    notifyError(e);
  } finally {
    busy.value = false;
  }
}
const grouped = computed(() => Object.entries(GROUPS).map(([key, title]) => ({ key, title, items: settings.value?.maps.filter((m) => m.category === key) || [] })));
const setAll = (on) => settings.value.maps.forEach((m) => { m.enabled = on; });
const resetTitle = (m) => { m.title = m.defaultTitle; m.subtitle = m.defaultSubtitle; };

// Ігри учнів.
const runs = ref([]);
const total = ref(0);
const filters = reactive({ mapId: "", difficulty: "", mode: "", school: "", grade: "", q: "", page: 1 });
async function loadRuns() {
  try {
    const res = await api.get("/api/admin/geoquiz/runs", { ...filters, limit: 50 });
    runs.value = res.runs;
    total.value = res.total;
  } catch (e) {
    notifyError(e);
  }
}
let timer = null;
watch(() => filters.q, () => { clearTimeout(timer); timer = setTimeout(() => { filters.page = 1; loadRuns(); }, 300); });
const refilter = () => { filters.page = 1; loadRuns(); };
async function removeRun(r) {
  if (!window.confirm(`Видалити гру ${r.user?.name || ""} (${r.mapTitle}) з рекордів?`)) return;
  try {
    await api.del(`/api/admin/geoquiz/runs/${r.id}`);
    runs.value = runs.value.filter((x) => x.id !== r.id);
    total.value -= 1;
  } catch (e) {
    notifyError(e);
  }
}

onMounted(() => {
  loadSchools().catch(notifyError);
  loadSettings().catch(notifyError);
  loadRuns();
});
const pages = computed(() => Math.max(1, Math.ceil(total.value / 50)));
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Вгадай на карті</h1>
    <div class="row">
      <RouterLink class="btn" to="/admin/assignments?new=1&geoquiz=ukraine"><Icon name="send" :size="18" /> Видати як завдання</RouterLink>
      <RouterLink class="btn" to="/geoquiz"><Icon name="play" :size="18" /> Зіграти</RouterLink>
    </div>
  </div>
  <p class="muted">Учень бачить назву — і має знайти її на карті: країни материків, області України, штати й провінції інших країн, гори, річки, озера й моря. Вільна гра відкрита всім учням (рекорди — у межах школи); як завдання — з оцінкою в журналі за відсоток знайденого з першої спроби.</p>

  <div v-if="settings" class="card">
    <div class="row between">
      <h3 class="mb0">Рівні складності</h3>
      <button class="btn btn-primary" type="button" :disabled="busy || !dirty" @click="save"><Icon name="check" :size="18" /> Зберегти</button>
    </div>
    <div class="grid grid-3 mt">
      <label class="field"><span>Середній: життів</span><input v-model.number="settings.normalLives" type="number" min="1" max="20" inputmode="numeric"></label>
      <label class="field"><span>Складний: життів</span><input v-model.number="settings.hardLives" type="number" min="1" max="20" inputmode="numeric"></label>
      <label class="field"><span>Складний: секунд на хід</span><input v-model.number="settings.hardTurnLimit" type="number" min="5" max="120" inputmode="numeric"></label>
    </div>
    <p class="hint mb0">Легкий рівень — без обмеження життів, можна пропускати. На складному підписи відгаданих не показуються.</p>
  </div>

  <div v-if="settings" class="card mt">
    <div class="row between">
      <h3 class="mb0">Карти</h3>
      <div class="row">
        <button class="btn btn-sm" type="button" @click="setAll(true)">Увімкнути всі</button>
        <button class="btn btn-sm" type="button" @click="setAll(false)">Вимкнути всі</button>
      </div>
    </div>
    <p class="hint">Вимкнені карти не видно у вільній грі, але їх можна видати як завдання. Назву й опис можна змінити — учні побачать нові.</p>
    <template v-for="g in grouped" :key="g.key">
      <h4 v-if="g.items.length">{{ g.title }}</h4>
      <div v-if="g.items.length" class="table-wrap">
        <table class="table responsive">
          <thead><tr><th>Показувати</th><th>Назва</th><th>Опис</th><th>Ігор</th><th>Гравців</th><th>Середній результат</th><th></th></tr></thead>
          <tbody>
            <tr v-for="m in g.items" :key="m.id" :style="{ opacity: m.enabled ? 1 : .6 }">
              <td data-label="Показувати"><label class="check"><input v-model="m.enabled" type="checkbox" :aria-label="`Показувати ${m.title}`"> {{ m.flag }}</label></td>
              <td data-label="Назва"><input v-model="m.title" type="text" maxlength="60" :aria-label="`Назва ${m.defaultTitle}`"></td>
              <td data-label="Опис"><input v-model="m.subtitle" type="text" maxlength="120" :aria-label="`Опис ${m.defaultTitle}`"></td>
              <td data-label="Ігор">{{ m.games }}</td>
              <td data-label="Гравців">{{ m.players }}</td>
              <td data-label="Середній результат">{{ m.avgPercent !== null ? `${m.avgPercent}%` : "—" }}</td>
              <td class="actions">
                <button v-if="m.title !== m.defaultTitle || m.subtitle !== m.defaultSubtitle" class="btn btn-sm btn-ghost" type="button" title="Стандартна назва" @click="resetTitle(m)"><Icon name="undo" :size="16" /></button>
                <RouterLink class="btn btn-sm btn-icon" :to="`/geoquiz?map=${m.id}`" title="Зіграти"><Icon name="play" :size="16" /></RouterLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <div class="row mt" style="justify-content: flex-end"><button class="btn btn-primary" type="button" :disabled="busy || !dirty" @click="save"><Icon name="check" :size="18" /> Зберегти</button></div>
  </div>

  <div class="card mt">
    <h3>Ігри учнів ({{ total }})</h3>
    <div class="toolbar-filters">
      <label class="field"><span>Пошук</span><input v-model="filters.q" type="search" placeholder="ім’я або логін"></label>
      <label class="field"><span>Карта</span><select v-model="filters.mapId" @change="refilter"><option value="">Усі</option><option v-for="m in settings?.maps || []" :key="m.id" :value="m.id">{{ m.title }}</option></select></label>
      <label class="field"><span>Рівень</span><select v-model="filters.difficulty" @change="refilter"><option value="">Усі</option><option v-for="(l, k) in LEVELS" :key="k" :value="k">{{ l }}</option></select></label>
      <label class="field"><span>Режим</span><select v-model="filters.mode" @change="refilter"><option value="">Усі</option><option value="free">Вільна гра</option><option value="assignment">Завдання</option></select></label>
      <label v-if="schools.length > 1" class="field"><span>Школа</span><select v-model="filters.school" @change="refilter"><option value="">Усі</option><option v-for="s in schools" :key="s._id" :value="s._id">{{ s.name }}</option></select></label>
      <label class="field"><span>Клас</span><select v-model="filters.grade" @change="refilter"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
    </div>
    <p v-if="!runs.length" class="muted">Ще немає завершених ігор.</p>
    <div v-else class="table-wrap">
      <table class="table responsive">
        <thead><tr><th>Учень</th><th>Карта</th><th>Результат</th><th>Помилок</th><th>Час</th><th>Коли</th><th></th></tr></thead>
        <tbody>
          <tr v-for="r in runs" :key="r.id">
            <td data-label="Учень">{{ r.user?.name || "—" }} <span class="muted small">{{ r.user?.role === "admin" ? "учитель" : classLabel(r.grade, r.classLetter) }}</span></td>
            <td data-label="Карта">{{ r.mapTitle }} <span class="muted small">· {{ LEVELS[r.difficulty] }}</span>
              <div v-if="r.assignment" class="small"><RouterLink :to="`/admin/results/${r.submission}`">завдання{{ r.assignment.title ? `: ${r.assignment.title}` : "" }}</RouterLink></div></td>
            <td data-label="Результат"><b>{{ r.percent }}%</b> <span class="muted small">{{ r.solved }}/{{ r.total }}</span>
              <span class="badge" :class="r.status === 'finished' ? 'badge-ok' : 'badge-bad'" style="margin-left: 4px">{{ r.status === "finished" ? "пройдено" : "без життів" }}</span></td>
            <td data-label="Помилок">{{ r.mistakes }}</td>
            <td data-label="Час">{{ duration(r.seconds) }}</td>
            <td data-label="Коли" class="small nowrap">{{ dateTime(r.finishedAt) }}</td>
            <td class="actions"><button v-if="!r.assignment" class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити з рекордів" @click="removeRun(r)"><Icon name="trash" :size="16" /></button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="pages > 1" class="row mt">
      <button class="btn btn-sm" type="button" :disabled="filters.page <= 1" @click="filters.page -= 1; loadRuns()"><Icon name="chevronLeft" :size="16" /></button>
      <span class="small">Сторінка {{ filters.page }} з {{ pages }}</span>
      <button class="btn btn-sm" type="button" :disabled="filters.page >= pages" @click="filters.page += 1; loadRuns()"><Icon name="chevronRight" :size="16" /></button>
    </div>
  </div>
</template>
