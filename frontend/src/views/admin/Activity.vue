<script setup>
// Журнал входів і дій учнів з IP-адресами та браузерами, а також зведення за IP.
import { ref, reactive, computed, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notifyError } from "../../store.js";
import { GRADES, classLabel } from "../../lookups.js";
import { dateTime } from "../../format.js";
import { uaInfo, deviceIcon } from "../../ua.js";
import Icon from "../../components/Icon.vue";

const ACTIONS = {
  login: "вхід",
  login_failed: "невдалий вхід",
  register: "реєстрація",
  logout: "вихід",
  password: "зміна пароля",
  test_start: "відкрив тест",
  test_submit: "здав тест",
  game_start: "почав гру",
  game_finish: "завершив гру",
  map_submit: "здав карту",
  arena: "перейшов в арену",
  snippet: "відкрив код",
  geoquiz: "вгадай на карті",
  play: "гра"
};
const BAD = new Set(["login_failed"]);

const route = useRoute();
const router = useRouter();
const tab = ref(route.query.tab === "ips" ? "ips" : "log");
const filters = reactive({ q: route.query.q || "", grade: route.query.grade || "", action: route.query.action || "", ip: route.query.ip || "", days: route.query.days || "30" });
const student = computed(() => route.query.student || "");
const page = ref(1);
const log = ref(null);
const ips = ref(null);
const devices = ref(null);
const loading = ref(false);

const params = () => ({ ...filters, student: student.value || undefined, days: filters.days === "all" ? undefined : filters.days });

async function load() {
  loading.value = true;
  try {
    if (tab.value === "log") log.value = await api.get("/api/admin/activity", { ...params(), page: page.value, limit: 100 });
    else ips.value = (await api.get("/api/admin/activity/ips", params())).ips;
    devices.value = student.value ? await api.get(`/api/admin/activity/user/${student.value}`) : null;
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
}

let timer = 0;
watch(() => ({ ...filters }), () => {
  clearTimeout(timer);
  timer = setTimeout(() => { page.value = 1; load(); }, 300);
});
watch([tab, page, student], load);
onMounted(load);

const pages = computed(() => (log.value ? Math.max(1, Math.ceil(log.value.total / log.value.limit)) : 1));
const studentName = computed(() => log.value?.rows.find((r) => r.user?.id === student.value)?.user?.name || "учня");
const who = (u) => (u ? `${u.name}${u.role === "admin" ? " (учитель)" : ` · ${classLabel(u.grade, u.classLetter)}`}` : "");
const showStudent = (id) => router.push({ query: { ...route.query, student: id, tab: "log" } });
const byIp = (ip) => { filters.ip = ip; tab.value = "log"; };
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Журнал входів</h1>
    <div class="chips">
      <button type="button" class="chip" :aria-pressed="tab === 'log'" @click="tab = 'log'">Журнал дій</button>
      <button type="button" class="chip" :aria-pressed="tab === 'ips'" @click="tab = 'ips'">За IP-адресами</button>
    </div>
  </div>
  <p class="muted small">
    Хто, коли, з якої IP-адреси та з якого пристрою входив, відкривав і здавав роботи. Учні в школі зазвичай виходять в інтернет з однієї адреси,
    тож однакова IP у кількох учнів на уроці — це нормально. Підозріло, коли тест відкрито з двох пристроїв або учень входить з адрес інших учнів.
    Записи зберігаються {{ log?.retentionDays || 180 }} днів (LOG_RETENTION_DAYS).
  </p>

  <div v-if="student" class="alert alert-info row">
    <span>Лише дії {{ studentName }}.</span>
    <span class="spacer" />
    <RouterLink class="btn btn-sm" :to="`/admin/results?student=${student}`"><Icon name="chart" :size="16" /> Роботи</RouterLink>
    <button class="btn btn-sm" type="button" @click="router.push({ query: { ...route.query, student: undefined } })">Усі учні</button>
  </div>
  <div v-if="devices && (devices.ips.length || devices.uas.length)" class="grid grid-2" style="margin-bottom: 12px">
    <div class="card">
      <h3 class="mb0">IP-адреси</h3>
      <table class="table small mt">
        <tbody><tr v-for="r in devices.ips" :key="r.ip"><td><a href="#" @click.prevent="byIp(r.ip)">{{ r.ip || "—" }}</a></td><td>{{ r.count }} дій</td><td class="muted">{{ dateTime(r.last) }}</td></tr></tbody>
      </table>
    </div>
    <div class="card">
      <h3 class="mb0">Пристрої</h3>
      <table class="table small mt">
        <tbody><tr v-for="r in devices.uas" :key="r.ua"><td :title="r.ua">{{ deviceIcon(r.ua) }} {{ uaInfo(r.ua).label }}</td><td>{{ r.count }} дій</td><td class="muted">{{ dateTime(r.last) }}</td></tr></tbody>
      </table>
    </div>
  </div>

  <div class="toolbar-filters">
    <label v-if="!student" class="field"><span>Учень</span><input v-model="filters.q" type="search" placeholder="Ім'я або логін…"></label>
    <label v-if="!student" class="field"><span>Клас</span>
      <select v-model="filters.grade"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select>
    </label>
    <label class="field"><span>Дія</span>
      <select v-model="filters.action"><option value="">Усі</option><option v-for="(label, key) in ACTIONS" :key="key" :value="key">{{ label }}</option></select>
    </label>
    <label class="field"><span>IP-адреса</span><input v-model="filters.ip" type="search" placeholder="напр. 192.168." inputmode="decimal"></label>
    <label class="field"><span>Період</span>
      <select v-model="filters.days"><option value="1">доба</option><option value="7">тиждень</option><option value="30">місяць</option><option value="all">увесь час</option></select>
    </label>
  </div>

  <template v-if="tab === 'log'">
    <div class="table-wrap">
      <table class="table responsive">
        <thead><tr><th>Час</th><th>Хто</th><th>Дія</th><th>IP-адреса</th><th>Пристрій</th></tr></thead>
        <tbody>
          <tr v-if="loading && !log"><td colspan="5" class="empty">Завантаження…</td></tr>
          <tr v-else-if="!log?.rows.length"><td colspan="5" class="empty">Записів немає.</td></tr>
          <tr v-for="r in log?.rows || []" :key="r.id">
            <td class="nowrap small">{{ dateTime(r.at) }}</td>
            <td data-label="Хто">
              <a v-if="r.user" href="#" @click.prevent="showStudent(r.user.id)"><b>{{ r.user.name }}</b></a>
              <span v-else class="muted">логін «{{ r.login }}» (не існує)</span>
              <span v-if="r.user" class="muted small" style="margin-left: 6px">{{ r.user.role === "admin" ? "учитель" : classLabel(r.user.grade, r.user.classLetter) }}</span>
            </td>
            <td data-label="Дія">
              <span class="badge" :class="{ 'badge-bad': BAD.has(r.action) }">{{ ACTIONS[r.action] || r.action }}</span>
              <span v-if="r.title" class="small" style="margin-left: 6px">{{ r.title }}</span>
              <RouterLink v-if="r.submission" class="small" :to="`/admin/results/${r.submission}`"> → робота</RouterLink>
            </td>
            <td data-label="IP"><a href="#" class="nowrap" @click.prevent="byIp(r.ip)">{{ r.ip || "—" }}</a></td>
            <td data-label="Пристрій" class="small" :title="r.ua">{{ deviceIcon(r.ua) }} {{ uaInfo(r.ua).label }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="pages > 1" class="row mt">
      <button class="btn btn-sm" type="button" :disabled="page <= 1" @click="page -= 1"><Icon name="chevronLeft" :size="16" /></button>
      <span class="small">Сторінка {{ page }} з {{ pages }} · записів {{ log.total }}</span>
      <button class="btn btn-sm" type="button" :disabled="page >= pages" @click="page += 1"><Icon name="chevronRight" :size="16" /></button>
    </div>
  </template>

  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>IP-адреса</th><th>Користувачі</th><th>Дій</th><th>Пристроїв</th><th>Остання активність</th></tr></thead>
      <tbody>
        <tr v-if="loading && !ips"><td colspan="5" class="empty">Завантаження…</td></tr>
        <tr v-else-if="!ips?.length"><td colspan="5" class="empty">Записів немає.</td></tr>
        <tr v-for="r in ips || []" :key="r.ip">
          <td><a href="#" @click.prevent="byIp(r.ip)"><b>{{ r.ip }}</b></a></td>
          <td data-label="Користувачі" class="small">
            <b>{{ r.userCount }}</b>:
            <template v-for="(u, i) in r.users" :key="u.id"><template v-if="i">, </template><a href="#" @click.prevent="showStudent(u.id)">{{ who(u) }}</a></template>
            <template v-if="r.userCount > r.users.length"> …</template>
          </td>
          <td data-label="Дій">{{ r.count }}<span v-if="r.failed" class="badge badge-bad" title="Невдалі спроби входу"> {{ r.failed }} невдалих</span></td>
          <td data-label="Пристроїв">{{ r.uaCount }}</td>
          <td data-label="Остання" class="small nowrap">{{ dateTime(r.last) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
