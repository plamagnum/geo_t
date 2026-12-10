<script setup>
import { ref } from "vue";
import { api } from "../api.js";
import { auth, notify } from "../store.js";

const form = ref({ current: "", next: "", next2: "" });
const error = ref("");
const busy = ref(false);

async function submit() {
  error.value = "";
  if (form.value.next !== form.value.next2) return (error.value = "Нові паролі не збігаються");
  busy.value = true;
  try {
    await api.post("/api/auth/password", { current: form.value.current, next: form.value.next });
    form.value = { current: "", next: "", next2: "" };
    notify("Пароль змінено");
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div style="max-width: 560px">
    <h1>Профіль</h1>
    <div class="card">
      <p class="mb0"><b>{{ auth.user.name }}</b></p>
      <p class="muted mb0">Логін: {{ auth.user.login }}<template v-if="auth.user.grade"> · {{ auth.user.grade }}{{ auth.user.classLetter ? `-${auth.user.classLetter}` : "" }} клас</template><template v-if="auth.user.schoolName"> · {{ auth.user.schoolName }}</template></p>
    </div>
    <form class="card stack" @submit.prevent="submit">
      <h2>Змінити пароль</h2>
      <label class="field"><span>Поточний пароль</span><input v-model="form.current" type="password" autocomplete="current-password" required></label>
      <label class="field"><span>Новий пароль</span><input v-model="form.next" type="password" autocomplete="new-password" minlength="6" required></label>
      <label class="field"><span>Новий пароль ще раз</span><input v-model="form.next2" type="password" autocomplete="new-password" minlength="6" required></label>
      <p v-if="auth.user.role === 'student'" class="hint mb0">Учитель бачить твій пароль, щоб підказати, якщо забудеш. Не використовуй пароль від пошти чи інших сайтів.</p>
      <div v-if="error" class="alert alert-error">{{ error }}</div>
      <button class="btn btn-primary" type="submit" :disabled="busy">Зберегти</button>
    </form>
  </div>
</template>
