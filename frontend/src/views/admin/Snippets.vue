<script setup>
// «Код для уроку»: список кодів, швидкі дії (QR, посилання, продовжити, закрити, копія).
import { ref, reactive, watch, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { date, plural } from "../../format.js";
import { subject, SUBJECTS, SUBJECT_SHORT, subjectStyle } from "../../lookups.js";
import { snippetUrl, copyText, qrSvg } from "../../snippets.js";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const list = ref([]);
const total = ref(0);
const loading = ref(true);
const filters = reactive({ q: "", state: "" });

async function load() {
  loading.value = true;
  try {
    const res = await api.get("/api/admin/snippets", { ...filters, subject: subject.value, limit: 200 });
    list.value = res.items;
    total.value = res.total;
  } catch (e) {
    notifyError(e);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch(subject, load);
let timer = null;
watch(() => filters.q, () => { clearTimeout(timer); timer = setTimeout(load, 300); });

const expired = (s) => new Date(s.expiresAt) <= new Date();
const daysLeft = (s) => Math.ceil((new Date(s.expiresAt) - Date.now()) / 86400_000);

async function patch(s, body, message) {
  try {
    Object.assign(s, await api.patch(`/api/admin/snippets/${s.id}`, body));
    if (message) notify(message);
  } catch (e) {
    notifyError(e);
  }
}
const extend = (s) => patch(s, { extendDays: 30, active: true }, "Продовжено на 30 днів");
const toggle = (s) => patch(s, { active: !s.active }, s.active ? "Доступ закрито" : "Доступ відкрито");

async function duplicate(s) {
  try {
    const copy = await api.post(`/api/admin/snippets/${s.id}/copy`);
    notify(`Створено копію з кодом ${copy.code}`);
    router.push(`/admin/snippets/${copy.id}`);
  } catch (e) {
    notifyError(e);
  }
}
async function remove(s) {
  if (!window.confirm(`Видалити «${s.title}» (${s.code})? Учні більше не зможуть його відкрити.`)) return;
  try {
    await api.del(`/api/admin/snippets/${s.id}`);
    list.value = list.value.filter((x) => x.id !== s.id);
    notify("Видалено");
  } catch (e) {
    notifyError(e);
  }
}
async function copyLink(s) {
  if (await copyText(snippetUrl(s.code))) notify("Посилання скопійовано");
}
const qr = ref(null);
async function showQr(s) { qr.value = { ...s, svg: await qrSvg(snippetUrl(s.code)) }; }
const accessLabel = (s) => (s.access === "all" ? "усі, хто увійшов" : [s.classes && `${s.classes} ${plural(s.classes, "клас", "класи", "класів")}`, s.students && `${s.students} ${plural(s.students, "учень", "учні", "учнів")}`].filter(Boolean).join(", "));
</script>

<template>
  <div class="row between">
    <h1 class="mb0">Код для уроку</h1>
    <RouterLink class="btn btn-primary" to="/admin/snippets/new"><Icon name="plus" :size="18" /> Новий код</RouterLink>
  </div>
  <p class="muted">Готовий код уроку (HTML, CSS, JavaScript, Python), поділений на кроки. Учні відкривають його за коротким кодом або QR і копіюють те, що не встигли написати. Доступ — лише після входу на сайт; код діє 30 днів (можна продовжити).</p>
  <div class="toolbar-filters">
    <label class="field"><span>Пошук</span><input v-model="filters.q" type="search" placeholder="назва або код"></label>
    <label class="field"><span>Стан</span><select v-model="filters.state" @change="load"><option value="">Усі</option><option value="live">Діють</option><option value="expired">Закриті або прострочені</option></select></label>
  </div>
  <div v-if="loading && !list.length" class="card empty">Завантаження…</div>
  <div v-else-if="!list.length" class="card empty">Ще немає жодного коду. Натисніть «Новий код».</div>
  <div v-else class="table-wrap">
    <table class="table responsive">
      <thead><tr><th>Код</th><th>Назва</th><th>Кроки</th><th>Кому</th><th>Діє до</th><th>Відкрили</th><th></th></tr></thead>
      <tbody>
        <tr v-for="s in list" :key="s.id" class="clickable" :style="{ opacity: s.active && !expired(s) ? 1 : .6 }" @click="router.push(`/c/${s.code}`)">
          <td data-label="Код"><b class="snippet-code" style="font-size: 1.15rem">{{ s.code }}</b></td>
          <td data-label="Назва">
            <span v-if="!subject && SUBJECTS[s.subject]" class="subject-badge" :style="subjectStyle(s.subject)" :title="SUBJECTS[s.subject]">{{ SUBJECT_SHORT[s.subject] }}</span>
            <b> {{ s.title }}</b>
            <div v-if="!s.active" class="muted small">доступ закрито</div>
          </td>
          <td data-label="Кроки">{{ s.openSteps }} / {{ s.steps }}</td>
          <td data-label="Кому" class="small">{{ accessLabel(s) }}</td>
          <td data-label="Діє до" class="nowrap small">
            <span v-if="expired(s)" class="badge badge-bad">минув {{ date(s.expiresAt) }}</span>
            <template v-else>{{ date(s.expiresAt) }}<div class="muted">{{ daysLeft(s) }} дн.</div></template>
          </td>
          <td data-label="Відкрили">{{ s.views }}</td>
          <td class="actions" @click.stop>
            <button class="btn btn-sm btn-icon" type="button" title="QR-код і посилання для учнів" @click="showQr(s)"><Icon name="eye" :size="16" /></button>
            <button class="btn btn-sm btn-icon" type="button" title="Копіювати посилання" @click="copyLink(s)"><Icon name="copy" :size="16" /></button>
            <button v-if="expired(s) || daysLeft(s) < 7" class="btn btn-sm btn-icon" type="button" title="Продовжити на 30 днів" @click="extend(s)"><Icon name="clock" :size="16" /></button>
            <button class="btn btn-sm btn-icon" type="button" :title="s.active ? 'Закрити доступ' : 'Відкрити доступ'" @click="toggle(s)"><Icon :name="s.active ? 'x' : 'check'" :size="16" /></button>
            <RouterLink class="btn btn-sm btn-icon" :to="`/admin/snippets/${s.id}`" title="Редагувати"><Icon name="edit" :size="16" /></RouterLink>
            <button class="btn btn-sm btn-icon" type="button" title="Зробити копію (новий код)" @click="duplicate(s)"><Icon name="plus" :size="16" /></button>
            <button class="btn btn-sm btn-icon btn-danger" type="button" title="Видалити" @click="remove(s)"><Icon name="trash" :size="16" /></button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="total > list.length" class="muted small">Показано {{ list.length }} з {{ total }}.</p>
  </div>

  <Modal v-if="qr" :title="qr.title" wide @close="qr = null">
    <div class="snippet-qr">
      <div class="snippet-qr-img" v-html="qr.svg" />
      <div>
        <p class="muted mb0">Відкрийте на сайті «Код для уроку» і введіть код</p>
        <p class="snippet-qr-code">{{ qr.code }}</p>
        <p class="muted mb0">або перейдіть за посиланням</p>
        <p class="snippet-qr-link">{{ snippetUrl(qr.code) }}</p>
        <RouterLink class="btn mt" :to="{ path: '/admin/qr', query: { url: snippetUrl(qr.code), caption: qr.title } }"><Icon name="qr" :size="18" /> Зберегти QR для друку</RouterLink>
      </div>
    </div>
  </Modal>
</template>
