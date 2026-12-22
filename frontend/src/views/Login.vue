<script setup>
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { login } from "../store.js";

const route = useRoute();
const router = useRouter();
const form = ref({ login: "", password: "" });
const error = ref("");
const busy = ref(false);

async function submit() {
  error.value = "";
  busy.value = true;
  try {
    const user = await login(form.value.login, form.value.password);
    const next = typeof route.query.next === "string" && route.query.next.startsWith("/") && !route.query.next.startsWith("//") ? route.query.next : null;
    // Окремі застосунки на цьому ж домені (майстерня коду) — повне перезавантаження сторінки.
    if (next && /^\/(code|games)\//.test(next)) window.location.assign(next);
    else router.replace(next || (user.role === "admin" ? "/admin" : "/student"));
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
      <h1><img src="/favicon.svg" width="36" height="36" alt=""> Вхід</h1>
      <p class="muted mb0">Тести й практичні роботи для 5–11 класів</p>
      <div class="stack">
        <label class="field"><span>Логін</span><input v-model="form.login" type="text" autocomplete="username" autocapitalize="none" required></label>
        <label class="field"><span>Пароль</span><input v-model="form.password" type="password" autocomplete="current-password" required></label>
        <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
        <button class="btn btn-primary btn-block" type="submit" :disabled="busy">{{ busy ? "Вхід…" : "Увійти" }}</button>
        <p class="center mb0">Ще немає облікового запису? <RouterLink to="/register">Зареєструватися</RouterLink></p>
        <p class="center small mb0"><RouterLink to="/practice">Потренуватися з контурними картами без входу</RouterLink></p>
        <p class="center small mb0"><a href="/topo/">Урок «Топографічні карти» без входу</a></p>
      </div>
    </form>
  </div>
</template>
