<script setup>
import { useRouter } from "vue-router";
import { auth, logout } from "../../store.js";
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
      <RouterLink to="/student"><Icon name="list" :size="18" /> Завдання</RouterLink>
      <RouterLink to="/student/results"><Icon name="chart" :size="18" /> Оцінки</RouterLink>
      <RouterLink to="/practice"><Icon name="map" :size="18" /> Тренування</RouterLink>
    </nav>
    <div class="user">
      <RouterLink to="/student/profile" class="btn btn-light btn-sm" :title="auth.user.name"><Icon name="user" :size="16" /><span class="name">{{ auth.user.name }} · {{ auth.user.grade }}{{ auth.user.classLetter ? `-${auth.user.classLetter}` : "" }}</span></RouterLink>
      <button class="btn btn-light btn-sm btn-icon" type="button" title="Вийти" aria-label="Вийти" @click="exit"><Icon name="logout" :size="18" /></button>
    </div>
  </header>
  <main class="page"><RouterView /></main>
</template>
