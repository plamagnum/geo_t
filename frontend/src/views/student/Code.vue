<script setup>
// «Код для уроку»: учень вводить код від учителя або відкриває код, адресований його класу.
import { ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { api } from "../../api.js";
import { date } from "../../format.js";
import { SUBJECTS } from "../../lookups.js";
import Icon from "../../components/Icon.vue";

const router = useRouter();
const code = ref("");
const error = ref("");
const items = ref([]);
const loading = ref(true);

onMounted(async () => {
  try {
    items.value = (await api.get("/api/snippets")).items;
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
});

function open() {
  const value = code.value.trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (value.length < 4) {
    error.value = "Код складається з 4 символів (літери й цифри), напр. K7M2.";
    return;
  }
  router.push(`/c/${value}`);
}
</script>

<template>
  <h1>Код для уроку</h1>
  <div class="card">
    <form class="snippet-code-form" @submit.prevent="open">
      <label class="field mb0">
        <span>Код від учителя</span>
        <input v-model="code" class="snippet-code-input" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="K7M2" aria-label="Код від учителя" @input="error = ''">
      </label>
      <button class="btn btn-primary" type="submit"><Icon name="code" :size="18" /> Відкрити</button>
    </form>
    <p v-if="error" class="alert alert-error small">{{ error }}</p>
    <p class="muted small mb0">Учитель показує код на дошці або дає посилання. Звідти можна скопіювати код, який ви не встигли написати на уроці.</p>
  </div>
  <div class="card">
    <h2>Для вашого класу</h2>
    <p v-if="loading" class="muted">Завантаження…</p>
    <p v-else-if="!items.length" class="muted mb0">Поки що немає. Якщо учитель дав код — введіть його вище.</p>
    <ul v-else class="snippet-list">
      <li v-for="s in items" :key="s.code">
        <RouterLink :to="`/c/${s.code}`">
          <span><b>{{ s.title }}</b><span v-if="SUBJECTS[s.subject]" class="muted small"> · {{ SUBJECTS[s.subject].title }}</span></span>
          <span class="muted small">{{ s.code }} · до {{ date(s.expiresAt) }}</span>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>
