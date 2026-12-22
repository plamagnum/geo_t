<script setup>
// Усі ігри в одному місці: модуль games/ і ті, що живуть окремо (арена, майстерня, карта).
import { ref, computed, onMounted } from "vue";
import { features, loadFeatures, notifyError } from "../../store.js";
import { loadGames, playUrl } from "../../play.js";

const games = ref([]);
onMounted(async () => {
  await loadFeatures();
  if (!features.games) return;
  try { games.value = await loadGames(); } catch (e) { notifyError(e); }
});

const others = computed(() => [
  { key: "geoquiz", icon: "📍", title: "Вгадай на карті", text: "Знайдіть країну, область, річку чи гору на карті. 19 карт, три рівні, рекорди школи.", to: "/geoquiz" },
  features.codelab && { key: "codelab", icon: "🧩", title: "Майстерня коду", text: "Впишіть пропущений код і подивіться, що вийде: Python, HTML і CSS, JavaScript.", href: features.codelab },
  features.arena && { key: "arena", icon: "⚔️", title: "Арена", text: "Бої з ботами й однокласниками. Золото й досвід дають за навчання.", to: "/go/arena" }
].filter(Boolean));
</script>

<template>
  <h1>Ігри</h1>
  <div class="game-grid">
    <a v-for="g in games" :key="g.key" class="game-card" :href="playUrl(g.key)">
      <span class="game-icon" aria-hidden="true">{{ g.icon }}</span>
      <h2>{{ g.title }}</h2>
      <p>{{ g.description }}</p>
      <p class="game-meta">
        <span v-if="g.minutes" class="badge">≈ {{ g.minutes }} хв</span>
        <span v-if="g.mine?.open" class="badge badge-wait">гру не закінчено</span>
        <span v-if="g.mine?.plays" class="badge badge-ok">найкращий результат: {{ g.mine.best }}%</span>
      </p>
    </a>
    <component :is="g.to ? 'RouterLink' : 'a'" v-for="g in others" :key="g.key" class="game-card" :to="g.to" :href="g.href">
      <span class="game-icon" aria-hidden="true">{{ g.icon }}</span>
      <h2>{{ g.title }}</h2>
      <p>{{ g.text }}</p>
    </component>
  </div>
</template>
