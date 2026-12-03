<script setup>
import { ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api.js";
import { register } from "../store.js";

const router = useRouter();
const form = ref({ name: "", login: "", password: "", password2: "", grade: null, code: "" });
const needCode = ref(false);
const grades = ref([6, 7, 8, 9]);
const error = ref("");
const busy = ref(false);

onMounted(async () => {
  try {
    const cfg = await api.get("/api/auth/config");
    needCode.value = cfg.registrationCodeRequired;
    grades.value = cfg.grades;
  } catch { /* типові значення */ }
});

async function submit() {
  error.value = "";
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
        <label class="field"><span>Прізвище та ім’я</span><input v-model="form.name" type="text" autocomplete="name" placeholder="Петренко Олена" required></label>
        <div>
          <span class="label">Клас</span>
          <div class="chips" role="radiogroup" aria-label="Клас">
            <button v-for="g in grades" :key="g" type="button" class="chip" role="radio" :aria-checked="form.grade === g" :aria-pressed="form.grade === g" @click="form.grade = g">{{ g }} клас</button>
          </div>
        </div>
        <label class="field"><span>Логін (латиницею)</span><input v-model="form.login" type="text" autocomplete="username" autocapitalize="none" pattern="[A-Za-z0-9._\-]{3,40}" title="3–40 символів: латинські літери, цифри, . _ -" required></label>
        <div class="grid grid-2">
          <label class="field"><span>Пароль</span><input v-model="form.password" type="password" autocomplete="new-password" minlength="6" required></label>
          <label class="field"><span>Ще раз</span><input v-model="form.password2" type="password" autocomplete="new-password" minlength="6" required></label>
        </div>
        <label v-if="needCode" class="field"><span>Код від учителя</span><input v-model="form.code" type="text" autocomplete="off" required></label>
        <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
        <button class="btn btn-primary btn-block" type="submit" :disabled="busy">{{ busy ? "Реєстрація…" : "Зареєструватися" }}</button>
        <p class="center mb0">Уже є обліковий запис? <RouterLink to="/login">Увійти</RouterLink></p>
      </div>
    </form>
  </div>
</template>
