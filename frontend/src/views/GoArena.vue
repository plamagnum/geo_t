<script setup>
import { ref, onMounted } from "vue";
import { api } from "../api.js";
import { auth } from "../store.js";

// Отримує одноразовий квиток і переходить в арену: там персонаж входить сам, без пароля.
const error = ref("");
onMounted(async () => {
  try {
    const { url } = await api.post("/api/arena/ticket");
    window.location.replace(url);
  } catch (e) {
    error.value = e.status === 404 ? "Арену ще не підключено." : e.message;
  }
});
const back = () => (auth.user?.role === "admin" ? "/admin" : "/student");
</script>

<template>
  <div class="auth-page">
    <div class="auth-card center stack">
      <template v-if="!error">
        <div class="spinner" aria-hidden="true"></div>
        <p class="mb0">Відкриваю арену…</p>
      </template>
      <template v-else>
        <p class="error-text mb0">{{ error }}</p>
        <RouterLink :to="back()" class="btn">Повернутися</RouterLink>
      </template>
    </div>
  </div>
</template>
