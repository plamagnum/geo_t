<script setup>
import { useRouter } from "vue-router";
import { auth, logout, features } from "../../store.js";
import Icon from "../../components/Icon.vue";

const router = useRouter();
async function exit() {
  await logout();
  router.replace("/login");
}
</script>

<template>
  <header class="topbar">
    <RouterLink to="/student" class="brand"><img src="/favicon.svg" alt=""><span>Мої уроки</span></RouterLink>
    <nav aria-label="Розділи">
      <RouterLink to="/student" title="Завдання" aria-label="Завдання"><Icon name="list" :size="18" /> <span class="nav-label">Завдання</span></RouterLink>
      <RouterLink to="/student/results" title="Оцінки" aria-label="Оцінки"><Icon name="chart" :size="18" /> <span class="nav-label">Оцінки</span></RouterLink>
      <RouterLink to="/student/code" title="Код для уроку" aria-label="Код для уроку"><Icon name="code" :size="18" /> <span class="nav-label">Код</span></RouterLink>
      <RouterLink to="/student/notes" title="Нотатки" aria-label="Нотатки"><Icon name="note" :size="18" /> <span class="nav-label">Нотатки</span></RouterLink>
      <RouterLink v-if="features.arena" to="/go/arena" title="Арена" aria-label="Арена"><Icon name="sword" :size="18" /> <span class="nav-label">Арена</span></RouterLink>
      <a v-if="features.codelab" :href="features.codelab" title="Майстерня коду: Python, HTML, JavaScript" aria-label="Майстерня коду"><Icon name="code" :size="18" /> <span class="nav-label">Майстерня</span></a>
      <RouterLink to="/geoquiz" title="Вгадай на карті" aria-label="Вгадай на карті"><Icon name="pin" :size="18" /> <span class="nav-label">Вгадай</span></RouterLink>
      <RouterLink to="/practice" title="Тренування" aria-label="Тренування"><Icon name="map" :size="18" /> <span class="nav-label">Тренування</span></RouterLink>
      <a href="/topo/" title="Топографічні карти: інтерактивний урок" aria-label="Топографічні карти"><Icon name="contours" :size="18" /> <span class="nav-label">Топографія</span></a>
    </nav>
    <div class="user">
      <RouterLink to="/student/profile" class="btn btn-light btn-sm" :title="auth.user.name"><Icon name="user" :size="16" /><span class="name">{{ auth.user.name }} · {{ auth.user.grade }}{{ auth.user.classLetter ? `-${auth.user.classLetter}` : "" }}</span></RouterLink>
      <button class="btn btn-light btn-sm btn-icon" type="button" title="Вийти" aria-label="Вийти" @click="exit"><Icon name="logout" :size="18" /></button>
    </div>
  </header>
  <main class="page"><RouterView /></main>
</template>
