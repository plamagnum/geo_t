<script setup>
import { ref, onMounted } from "vue";
import { useRoute } from "vue-router";
import { api } from "../../api.js";
import { notifyError } from "../../store.js";
import { dateTime } from "../../format.js";
import MarkBadge from "../../components/MarkBadge.vue";
import PlayReview from "../../components/PlayReview.vue";
import Icon from "../../components/Icon.vue";

const route = useRoute();
const data = ref(null);
const failed = ref(false);
onMounted(async () => {
  try { data.value = await api.get(`/api/student/plays/${route.params.id}`); } catch (e) { failed.value = true; notifyError(e); }
});
</script>

<template>
  <RouterLink class="btn btn-ghost btn-sm" to="/student"><Icon name="back" :size="16" /> До завдань</RouterLink>
  <p v-if="failed" class="card empty">Не вдалося відкрити розбір гри.</p>
  <div v-else-if="!data" class="empty">Завантаження…</div>
  <template v-else>
    <h1>{{ data.title }}</h1>
    <p>Спроба {{ data.submission.attempt }}, {{ dateTime(data.submission.submittedAt) }}. Правильних рішень: <b>{{ data.submission.score }} з {{ data.submission.maxScore }}</b> <MarkBadge :mark="data.submission.mark" /></p>
    <p v-if="data.submission.comment"><b>Коментар учителя:</b> {{ data.submission.comment }}</p>
    <PlayReview :play="data.play" />
  </template>
</template>
