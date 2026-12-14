<script setup>
// Завдання у форматі гри. Сама гра — модуль із src/games/<ключ>/, рушій — src/games/engine.js.
import { ref, onMounted, onBeforeUnmount, nextTick } from "vue";
import { useRoute, useRouter, onBeforeRouteLeave } from "vue-router";
import { api } from "../../api.js";
import { SUBJECTS } from "../../lookups.js";
import { gameInfo, loadGame } from "../../games/index.js";
import { createEngine } from "../../games/engine.js";
import "../../games/engine.css";
import { vNoCopy } from "../../noCopy.js";

const route = useRoute();
const router = useRouter();
const root = ref(null);
const info = ref(null);
const title = ref("");
const protect = ref(true);
const error = ref("");
let engine = null;

onMounted(async () => {
  try {
    const assignments = (await api.get("/api/student/assignments")).assignments;
    const assignment = assignments.find((a) => a.id === route.params.id);
    const { title: t, protectText, run } = await api.post(`/api/student/assignments/${route.params.id}/game`);
    title.value = t;
    protect.value = protectText !== false;
    info.value = gameInfo(run.game);
    if (!info.value) throw new Error(`Гру «${run.game}» не знайдено. Повідомте вчителя.`);
    const game = await loadGame(run.game);
    const attemptsLeft = assignment ? assignment.test.maxAttempts - assignment.attempts.length - (assignment.attempts.some((x) => x.id === run.id) ? 0 : 1) : 0;
    engine = createEngine({
      runId: run.id,
      navigate: (url) => router.push(url),
      config: {
        game: run.game,
        name: info.value.name,
        icon: info.value.icon,
        hints: info.value.hints.filter((h) => !run.hintsUsed.includes(h)),
        topic: t,
        subject: SUBJECTS[assignment?.subject] || "",
        questions: run.questions,
        backUrl: "/student",
        resultsUrl: "/student/results",
        canReplay: attemptsLeft > 0
      }
    });
    await nextTick();
    game.start(root.value, engine);
  } catch (e) {
    error.value = e.message || "Не вдалося запустити гру";
  }
});

onBeforeRouteLeave(() => {
  if (engine?.unfinished && !window.confirm("Гру не завершено. Відповіді збережено — можна повернутися пізніше. Вийти?")) return false;
  return true;
});
onBeforeUnmount(() => engine?.destroy());
</script>

<template>
  <div class="row between">
    <RouterLink to="/student" class="btn btn-sm">← До завдань</RouterLink>
    <span v-if="info" class="badge badge-progress">{{ info.icon }} {{ info.name }}</span>
  </div>
  <h1 v-if="title" style="margin-top: 12px">{{ title }}</h1>
  <div v-if="error" class="card empty">{{ error }}</div>
  <div v-else ref="root" v-no-copy="protect" class="game-root" :class="info ? `game-${info.key}` : ''"><p class="muted">Завантаження гри…</p></div>
</template>
