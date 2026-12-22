<script setup>
import { ref, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api.js";
import { register } from "../store.js";

const route = useRoute();
const router = useRouter();
const form = ref({ name: "", login: "", password: "", password2: "", grade: null, classLetter: "", code: "" });
const grades = ref([5, 6, 7, 8, 9, 10, 11]);
// Перевірка коду школи: показуємо назву, щоб учень бачив, куди реєструється.
const school = ref({ name: "", error: "", checking: false });
const error = ref("");
const busy = ref(false);

onMounted(async () => {
  // QR-код учителя: /register?code=K7M2QX — код школи вписується сам.
  if (typeof route.query.code === "string") form.value.code = route.query.code.slice(0, 20).toUpperCase();
  try {
    const cfg = await api.get("/api/auth/config");
    grades.value = cfg.grades;
  } catch { /* типові значення */ }
});

let timer = 0;
watch(() => form.value.code, (code) => {
  clearTimeout(timer);
  school.value = { name: "", error: "", checking: false };
  if (code.trim().length < 4) return;
  school.value.checking = true;
  timer = setTimeout(async () => {
    try {
      school.value = { name: (await api.get("/api/auth/school", { code: code.trim() })).school.name, error: "", checking: false };
    } catch (e) {
      school.value = { name: "", error: e.message, checking: false };
    }
  }, 400);
});

async function submit() {
  error.value = "";
  if (!form.value.code.trim()) return (error.value = "Введіть код школи від учителя");
  if (!form.value.grade) return (error.value = "Оберіть свій клас");
  if (form.value.password !== form.value.password2) return (error.value = "Паролі не збігаються");
  busy.value = true;
  try {
    const { password2, ...data } = form.value;
    await register(data);
    router.replace("/student");
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="auth-page">
    <form class="auth-card" @submit.prevent="submit">
      <h1><img src="/favicon.svg" width="36" height="36" alt=""> Реєстрація учня</h1>
      <div class="stack">
        <label class="field"><span>Код школи (його дає вчитель)</span>
          <input v-model="form.code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Напр.: K7M2QX" required style="text-transform: uppercase; letter-spacing: .08em">
          <p v-if="school.name" class="hint" style="color: var(--accent)">✓ {{ school.name }}</p>
          <p v-else-if="school.error" class="hint error-text">{{ school.error }}</p>
          <p v-else-if="school.checking" class="hint">Перевірка…</p>
        </label>
        <label class="field"><span>Прізвище та ім’я</span><input v-model="form.name" type="text" autocomplete="name" placeholder="Петренко Олена" required></label>
        <div>
          <span class="label">Клас</span>
          <div class="chips" role="radiogroup" aria-label="Клас">
            <button v-for="g in grades" :key="g" type="button" class="chip" role="radio" :aria-checked="form.grade === g" :aria-pressed="form.grade === g" @click="form.grade = g">{{ g }}</button>
          </div>
        </div>
        <label class="field"><span>Буква класу (якщо є)</span><input v-model="form.classLetter" type="text" maxlength="3" autocomplete="off" placeholder="А, Б, В…" style="max-width: 140px; text-transform: uppercase"></label>
        <label class="field"><span>Логін (латиницею)</span><input v-model="form.login" type="text" autocomplete="username" autocapitalize="none" pattern="[A-Za-z0-9._\-]{3,40}" title="3–40 символів: латинські літери, цифри, . _ -" required></label>
        <div class="grid grid-2">
          <label class="field"><span>Пароль</span><input v-model="form.password" type="password" autocomplete="new-password" minlength="6" required></label>
          <label class="field"><span>Ще раз</span><input v-model="form.password2" type="password" autocomplete="new-password" minlength="6" required></label>
        </div>
        <p class="hint mb0">Учитель зможе підказати пароль, якщо ти його забудеш. Тому придумай новий пароль — не той, що від пошти чи інших сайтів.</p>
        <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
        <button class="btn btn-primary btn-block" type="submit" :disabled="busy">{{ busy ? "Реєстрація…" : "Зареєструватися" }}</button>
        <p class="center mb0">Уже є обліковий запис? <RouterLink to="/login">Увійти</RouterLink></p>
      </div>
    </form>
  </div>
</template>
