<script setup>
// QR-коди: посилання, текст, Wi-Fi, контакти. ?url=…&caption=… — готове посилання з інших розділів.
import { ref, reactive, computed, watch, onMounted } from "vue";
import { useRoute } from "vue-router";
import { notify, notifyError, features } from "../../store.js";
import { schools, loadSchools } from "../../lookups.js";
import { copyText, downloadBlob } from "../../snippets.js";
import { QR_TYPES, QR_LEVELS, emptyValues, cleanLook, makeQr, toSvg, toPng, byteLength, colorWarning } from "../../qr.js";
import Modal from "../../components/Modal.vue";
import Icon from "../../components/Icon.vue";

const route = useRoute();
const STORE = "geo:qr";
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();

const type = ref(QR_TYPES[saved.type] ? saved.type : "url");
const values = reactive(Object.fromEntries(Object.keys(QR_TYPES).map((t) => {
  const blank = emptyValues(t);
  const old = saved.values?.[t] || {};
  return [t, Object.fromEntries(Object.entries(blank).map(([k, v]) => [k, typeof old[k] === typeof v ? old[k] : v]))];
})));
if (!values.url.url) values.url.url = `${location.origin}/`;
const look = reactive(cleanLook(saved.look));
const caption = ref("");

// Готові посилання на розділи сайту.
const quick = computed(() => [
  { label: "Вхід на сайт", path: "/login" },
  ...schools.value.filter((s) => s.registrationOpen).map((s) => ({ label: schools.value.length > 1 ? `Реєстрація: ${s.name}` : "Реєстрація учнів", path: `/register?code=${encodeURIComponent(s.code)}`, caption: `Реєстрація · ${s.name}` })),
  { label: "Контурні карти", path: "/practice" },
  { label: "Ігри", path: "/student/games" },
  { label: "Вгадай на карті", path: "/geoquiz" },
  { label: "Топографічні карти", path: "/topo/" },
  ...(features.codelab ? [{ label: "Майстерня коду", path: features.codelab }] : [])
].map((q) => ({ ...q, url: new URL(q.path, location.origin).href })));
function useQuick(q) {
  values.url.url = q.url;
  caption.value = q.caption || q.label;
}

function applyQuery() {
  const { url, caption: text } = route.query;
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
  type.value = "url";
  values.url.url = url;
  caption.value = typeof text === "string" ? text.slice(0, 80) : "";
}
applyQuery();
watch(() => route.query, applyQuery);
onMounted(() => loadSchools().catch(() => { /* без шкіл лише не буде посилань на реєстрацію */ }));

const fields = computed(() => QR_TYPES[type.value].fields.filter((f) => !f.hiddenIf?.(values[type.value])));
const payload = computed(() => QR_TYPES[type.value].build(values[type.value]));
const cleaned = computed(() => cleanLook(look));
const warning = computed(() => colorWarning(cleaned.value));

const qr = ref(null);
const tooLong = ref(false);
let run = 0;
watch([payload, () => look.level], async () => {
  const mine = ++run;
  let next = null;
  let failed = false;
  if (payload.value) try { next = await makeQr(payload.value, cleaned.value.level); } catch { failed = true; }
  if (mine !== run) return; // поки рахували, дані вже змінилися
  qr.value = next;
  tooLong.value = failed;
}, { immediate: true });

const svg = computed(() => (qr.value ? toSvg(qr.value, cleaned.value) : ""));
const image = computed(() => (svg.value ? `data:image/svg+xml,${encodeURIComponent(svg.value)}` : ""));

watch([type, values, look], () => {
  const keep = Object.fromEntries(Object.entries(values).map(([t, v]) => {
    const secret = QR_TYPES[t].fields.filter((f) => f.secret).map((f) => f.id);
    return [t, Object.fromEntries(Object.entries(v).filter(([k]) => !secret.includes(k)))];
  }));
  try { localStorage.setItem(STORE, JSON.stringify({ type: type.value, values: keep, look: cleaned.value })); } catch { /* приватний режим */ }
}, { deep: true });

const fileName = computed(() => {
  let base = type.value;
  if (type.value === "url") try { const u = new URL(payload.value); base = u.host + u.pathname; } catch { /* лишаємо тип */ }
  return `qr-${base.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60)}`;
});
const savePng = async () => { try { downloadBlob(await toPng(qr.value, cleaned.value), `${fileName.value}.png`); } catch (e) { notifyError(e); } };
const saveSvg = () => downloadBlob(new Blob([svg.value], { type: "image/svg+xml" }), `${fileName.value}.svg`);
const copyContent = async () => { if (await copyText(payload.value)) notify("Вміст скопійовано"); };
async function copyImage() {
  try {
    // Safari вимагає передати саме обіцянку, а не готовий файл.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": toPng(qr.value, cleaned.value) })]);
    notify("Зображення скопійовано");
  } catch {
    notify("Браузер не дозволив скопіювати зображення. Збережіть PNG.", "error");
  }
}

const big = ref(false);
const inputType = { url: "url", tel: "tel", email: "email", text: "text" };
</script>

<template>
  <h1 class="mb0">QR-коди</h1>
  <p class="muted">Оберіть, що закодувати, і заповніть поля: код оновлюється одразу. Дані нікуди не надсилаються, код створюється у вашому браузері.</p>

  <div class="chips qr-types" role="group" aria-label="Що закодувати">
    <button v-for="(t, key) in QR_TYPES" :key="key" type="button" class="chip" :aria-pressed="type === key" @click="type = key; caption = ''">{{ t.label }}</button>
  </div>

  <div class="qr-layout">
    <div>
      <form class="card" autocomplete="off" @submit.prevent>
        <div v-if="type === 'url'" class="qr-quick">
          <span class="label">Сторінки сайту</span>
          <div class="chips">
            <button v-for="q in quick" :key="q.url" type="button" class="btn btn-sm" @click="useQuick(q)">{{ q.label }}</button>
          </div>
        </div>
        <div class="qr-fields">
          <template v-for="f in fields" :key="`${type}-${f.id}`">
            <label v-if="f.kind === 'check'" class="check wide"><input v-model="values[type][f.id]" type="checkbox"> {{ f.label }}</label>
            <label v-else class="field" :class="{ wide: f.wide }">
              <span>{{ f.label }}</span>
              <textarea v-if="f.kind === 'area'" v-model="values[type][f.id]" rows="4" :placeholder="f.placeholder" />
              <select v-else-if="f.kind === 'select'" v-model="values[type][f.id]"><option v-for="[value, label] in f.options" :key="value" :value="value">{{ label }}</option></select>
              <input v-else v-model="values[type][f.id]" :type="inputType[f.kind]" :placeholder="f.placeholder" autocapitalize="none" spellcheck="false" @input="caption = ''">
            </label>
          </template>
          <p v-if="type === 'wifi'" class="hint wide">Пароль видно кожному, хто зчитає код. У браузері він не запам’ятовується.</p>
        </div>
      </form>

      <details class="card qr-look">
        <summary>Вигляд і параметри</summary>
        <div class="qr-fields">
          <label class="field"><span>Колір коду</span><input v-model="look.fg" type="color"></label>
          <label class="field"><span>Колір тла</span><input v-model="look.bg" type="color"></label>
          <label class="field"><span>Корекція помилок</span><select v-model="look.level"><option v-for="(label, key) in QR_LEVELS" :key="key" :value="key">{{ label }}</option></select><p class="hint">Яку частину коду можна пошкодити, щоб він ще читався.</p></label>
          <label class="field"><span>Розмір PNG, пікселів</span><input v-model="look.size" type="number" min="128" max="4096" step="64" inputmode="numeric"><p class="hint">Для друку — від 1024. Дуже щільний код може вийти більшим.</p></label>
          <label class="field wide"><span>Поле навколо коду: {{ look.margin }}</span><input v-model.number="look.margin" type="range" min="0" max="10"><p class="hint">Стандарт — 4. Без поля код на кольоровому тлі може не читатися.</p></label>
          <label class="check wide"><input v-model="look.round" type="checkbox"> Заокруглені точки</label>
        </div>
      </details>
    </div>

    <aside class="qr-tag">
      <div class="qr-image">
        <img v-if="image" :src="image" :alt="`QR-код: ${QR_TYPES[type].label}`">
        <p v-else-if="tooLong" class="error-text">Забагато даних для QR-коду. Скоротіть текст або оберіть нижчий рівень корекції.</p>
        <p v-else class="muted">Заповніть поля, щоб побачити код</p>
      </div>
      <p v-if="warning && qr" class="alert alert-warn small" role="alert">{{ warning }}</p>
      <p class="qr-meta"><span>Вміст: <b>{{ byteLength(payload) }} байт</b></span><span v-if="qr">Версія: <b>{{ qr.version }} ({{ qr.count }}×{{ qr.count }})</b></span></p>
      <div class="qr-actions">
        <button class="btn btn-primary" type="button" :disabled="!qr" @click="savePng"><Icon name="download" :size="18" /> PNG</button>
        <button class="btn" type="button" :disabled="!qr" @click="saveSvg"><Icon name="download" :size="18" /> SVG</button>
        <button class="btn" type="button" :disabled="!qr" title="Копіювати зображення" @click="copyImage"><Icon name="copy" :size="18" /> Картинку</button>
        <button class="btn" type="button" :disabled="!qr" title="Копіювати вміст коду" @click="copyContent"><Icon name="copy" :size="18" /> Вміст</button>
        <button class="btn wide" type="button" :disabled="!qr" @click="big = true"><Icon name="fullscreen" :size="18" /> Показати на проєкторі</button>
      </div>
    </aside>
  </div>

  <Modal v-if="big && qr" :title="caption || QR_TYPES[type].label" wide @close="big = false">
    <div class="qr-big">
      <img :src="image" alt="QR-код">
      <label class="field"><span>Підпис</span><input v-model="caption" type="text" maxlength="80" placeholder="Напр.: Реєстрація, 8-А"></label>
      <p v-if="type === 'url'" class="snippet-qr-link">{{ payload }}</p>
    </div>
  </Modal>
</template>
