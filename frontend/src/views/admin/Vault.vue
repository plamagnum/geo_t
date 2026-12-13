<script setup>
import { ref, reactive, computed, nextTick, onMounted, onBeforeUnmount } from "vue";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { GRADES, loadSchools, schools, classLabel } from "../../lookups.js";

const state = ref(null);
const busy = ref(false);
const create = reactive({ phrase: "", confirm: "" });
const unlock = reactive({ phrase: "", school: "", grade: "", classLetter: "" });
const change = reactive({ old: "", phrase: "", confirm: "" });
const destroyWord = ref("");
const revealed = ref(null); // розшифровані паролі живуть лише в пам'яті цієї сторінки
const shown = ref(false);

async function load() {
  try { state.value = await api.get("/api/admin/vault"); } catch (e) { notifyError(e); }
}
onMounted(() => { load(); loadSchools().catch(notifyError); });

// Розшифровані паролі зникають самі через 5 хвилин і під час виходу зі сторінки.
let hideTimer = 0;
function hide() {
  clearTimeout(hideTimer);
  revealed.value = null;
  shown.value = false;
}
onBeforeUnmount(hide);

async function run(fn) {
  busy.value = true;
  try { await fn(); } catch (e) {
    notifyError(e);
    if (e.status === 429 || e.status === 403) load();
  } finally { busy.value = false; }
}

const createVault = () => run(async () => {
  const { moved } = await api.post("/api/admin/vault/create", { ...create });
  Object.assign(create, { phrase: "", confirm: "" });
  notify(moved ? `Сейф створено. Перенесено паролів: ${moved}` : "Сейф створено");
  await load();
});

const open = () => run(async () => {
  const { students } = await api.post("/api/admin/vault/unlock", { ...unlock, grade: unlock.grade || null, school: unlock.school || null });
  unlock.phrase = "";
  revealed.value = students;
  shown.value = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hide, 5 * 60 * 1000);
});

const changePhrase = () => run(async () => {
  await api.post("/api/admin/vault/change", { ...change });
  Object.assign(change, { old: "", phrase: "", confirm: "" });
  notify("Майстер-фразу змінено");
});

const destroyVault = () => run(async () => {
  if (!confirm("Видалити сейф і всі збережені в ньому паролі? Це незворотно.")) return;
  await api.post("/api/admin/vault/destroy", { confirm: destroyWord.value });
  destroyWord.value = "";
  hide();
  notify("Сейф видалено");
  await load();
});

const letters = computed(() => {
  const list = schools.value.filter((x) => !unlock.school || x._id === unlock.school)
    .flatMap((x) => x.classes).filter((c) => (!unlock.grade || c.grade === Number(unlock.grade)) && c.letter).map((c) => c.letter);
  return [...new Set(list)].sort();
});
async function printList() {
  shown.value = true;
  await nextTick();
  window.print();
}
const missing = computed(() => revealed.value?.filter((s) => !s.password).length || 0);
const lockedMin = computed(() => Math.ceil((state.value?.lockedFor || 0) / 60));
</script>

<template>
  <h1>Сейф паролів учнів</h1>
  <div v-if="!state" class="card empty">Завантаження…</div>

  <template v-else-if="!state.configured">
    <div class="card stack vault-card">
      <h2 class="mb0">Створення сейфа</h2>
      <p class="mb0">Зараз копії паролів учнів зашифровано ключем сервера: хто має копію бази даних і файл <code>.env</code>, той може їх прочитати.
        Сейф шифрує паролі так, що прочитати їх можна <b>лише з вашою майстер-фразою</b>. Сама фраза ніде не зберігається.</p>
      <div class="alert alert-warn">Запишіть фразу в надійному місці. Якщо її забути, збережені паролі відновити неможливо: залишиться лише встановлення нових паролів у розділі «Учні».</div>
      <p class="muted mb0">Учнів: {{ state.total }}. Збережених копій паролів, які буде перенесено в сейф: {{ state.simple }}. Решта з'явиться після наступного входу учня або після зміни пароля.</p>
      <form class="stack" autocomplete="off" @submit.prevent="createVault">
        <label class="field"><span>Майстер-фраза (щонайменше {{ state.minPhrase }} символів)</span><input v-model="create.phrase" type="password" required :minlength="state.minPhrase" maxlength="200" autocomplete="new-password"></label>
        <label class="field"><span>Повторіть фразу</span><input v-model="create.confirm" type="password" required maxlength="200" autocomplete="new-password"></label>
        <div><button class="btn btn-primary" type="submit" :disabled="busy">{{ busy ? "Створення…" : "Створити сейф" }}</button></div>
      </form>
    </div>
  </template>

  <template v-else>
    <p class="muted">Паролі учнів зберігаються зашифрованими. Нові паролі (реєстрація, вхід, зміна пароля) потрапляють у сейф самі, без фрази.
      Збережено: <b>{{ state.sealed }}</b> з {{ state.total }}.</p>
    <div v-if="state.lockedFor" class="alert alert-error">Забагато невдалих спроб. Сейф заблоковано ще на {{ lockedMin }} хв.</div>

    <form class="card stack vault-card" autocomplete="off" @submit.prevent="open">
      <h2 class="mb0">Переглянути паролі</h2>
      <div class="toolbar-filters">
        <label v-if="schools.length > 1" class="field"><span>Школа</span><select v-model="unlock.school"><option value="">Усі</option><option v-for="x in schools" :key="x._id" :value="x._id">{{ x.name }}</option></select></label>
        <label class="field"><span>Клас</span><select v-model="unlock.grade"><option value="">Усі</option><option v-for="g in GRADES" :key="g" :value="g">{{ g }} клас</option></select></label>
        <label v-if="letters.length" class="field"><span>Буква</span><select v-model="unlock.classLetter"><option value="">Усі</option><option v-for="l in letters" :key="l" :value="l">{{ l }}</option></select></label>
      </div>
      <label class="field"><span>Майстер-фраза</span><input v-model="unlock.phrase" type="password" required maxlength="200" autocomplete="off"></label>
      <div><button class="btn btn-primary" type="submit" :disabled="busy || state.lockedFor > 0">{{ busy ? "Відкриваю…" : "Відкрити сейф" }}</button></div>
    </form>

    <section v-if="revealed" class="card stack vault-list">
      <div class="row between">
        <h2 class="mb0">Паролі ({{ revealed.length }})</h2>
        <div class="row">
          <button class="btn btn-sm" type="button" @click="shown = !shown">{{ shown ? "Сховати" : "Показати" }}</button>
          <button class="btn btn-sm" type="button" @click="printList">Друк</button>
          <button class="btn btn-sm" type="button" @click="hide">Закрити</button>
        </div>
      </div>
      <p v-if="missing" class="hint mb0">Без пароля: {{ missing }}. Ці учні ще не входили після створення сейфа або перегляду паролів. Пароль з'явиться після їхнього входу, або задайте новий у розділі «Учні».</p>
      <div v-if="!revealed.length" class="empty">Учнів не знайдено.</div>
      <div v-else class="table-wrap">
        <table class="table responsive">
          <thead><tr><th>Учень</th><th>Клас</th><th v-if="schools.length > 1">Школа</th><th>Логін</th><th>Пароль</th></tr></thead>
          <tbody>
            <tr v-for="s in revealed" :key="s.id" :style="{ opacity: s.active ? 1 : .55 }">
              <td><b>{{ s.name }}</b></td>
              <td data-label="Клас">{{ classLabel(s.grade, s.classLetter) }}</td>
              <td v-if="schools.length > 1" data-label="Школа" class="small">{{ s.schoolName }}</td>
              <td data-label="Логін" class="mono">{{ s.login }}</td>
              <td data-label="Пароль" class="mono">
                <template v-if="s.password">{{ shown ? s.password : "••••••••" }}</template>
                <span v-else class="muted">невідомий</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="muted small mb0">Список зникне сам через 5 хвилин або коли ви підете з цієї сторінки.</p>
    </section>

    <details class="card vault-card">
      <summary><b>Змінити майстер-фразу</b></summary>
      <form class="stack mt" autocomplete="off" @submit.prevent="changePhrase">
        <label class="field"><span>Поточна фраза</span><input v-model="change.old" type="password" required maxlength="200" autocomplete="off"></label>
        <label class="field"><span>Нова фраза (щонайменше {{ state.minPhrase }} символів)</span><input v-model="change.phrase" type="password" required :minlength="state.minPhrase" maxlength="200" autocomplete="new-password"></label>
        <label class="field"><span>Повторіть нову фразу</span><input v-model="change.confirm" type="password" required maxlength="200" autocomplete="new-password"></label>
        <div><button class="btn btn-primary" type="submit" :disabled="busy || state.lockedFor > 0">Змінити фразу</button></div>
      </form>
    </details>

    <details class="card vault-card">
      <summary><b>Я забув(-ла) фразу: видалити сейф</b></summary>
      <form class="stack mt" @submit.prevent="destroyVault">
        <p class="mb0">Усі паролі в сейфі буде стерто. Учні входитимуть як раніше. Нові копії паролів знову зберігатимуться в простому режимі, доки ви не створите новий сейф.</p>
        <label class="field"><span>Щоб підтвердити, введіть слово ВИДАЛИТИ</span><input v-model="destroyWord" type="text" required autocomplete="off"></label>
        <div><button class="btn btn-danger" type="submit" :disabled="busy || destroyWord.trim() !== 'ВИДАЛИТИ'">Видалити сейф</button></div>
      </form>
    </details>
  </template>
</template>

<style scoped>
.vault-card { max-width: 760px; margin-bottom: 14px; }
.vault-card summary { cursor: pointer; }
.mono { font-family: ui-monospace, Menlo, Consolas, monospace; letter-spacing: .03em; }
@media print {
  h1, .vault-card, .alert, .muted, .hint { display: none !important; }
  .vault-list { box-shadow: none; border: 0; padding: 0; }
}
</style>
