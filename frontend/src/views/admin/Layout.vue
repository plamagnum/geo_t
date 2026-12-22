<script setup>
import { ref, computed, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { auth, logout, features } from "../../store.js";
import Icon from "../../components/Icon.vue";
import { subject, SUBJECTS, hasFeature } from "../../lookups.js";

const route = useRoute();
const router = useRouter();
const open = ref(false);
const toCheck = ref(0);

async function refreshCount() {
  try { toCheck.value = (await api.get("/api/admin/submissions", { status: "submitted", limit: 1 })).total; } catch { /* ігноруємо */ }
}
onMounted(refreshCount);
watch(() => route.fullPath, () => {
  open.value = false;
  refreshCount();
});

const LINKS = [
  { group: "Робота з класом" },
  { to: "/admin", icon: "home", label: "Огляд", exact: true },
  { to: "/admin/results", icon: "chart", label: "Результати", badge: true },
  { to: "/admin/assignments", icon: "send", label: "Видані завдання" },
  { to: "/admin/students", icon: "users", label: "Учні" },
  { to: "/admin/vault", icon: "key", label: "Сейф паролів" },
  { to: "/admin/activity", icon: "clock", label: "Журнал входів" },
  { to: "/admin/schools", icon: "school", label: "Школи й класи" },
  { group: "Матеріали" },
  { to: "/admin/questions", icon: "quiz", label: "Запитання" },
  { to: "/admin/tests", icon: "list", label: "Тести" },
  { to: "/admin/snippets", icon: "code", label: "Код для уроку" },
  { to: "/admin/games", icon: "dice", label: "Ігри", games: true },
  { to: "/admin/arena", icon: "sword", label: "Запитання арени", arena: true },
  { to: "/admin/maps", icon: "map", label: "Контурні карти", feature: "maps" },
  { to: "/admin/geoquiz", icon: "pin", label: "Вгадай на карті", feature: "maps" },
  { href: "/topo/", icon: "contours", label: "Топографічні карти", feature: "maps" },
  { to: "/admin/topics", icon: "folder", label: "Теми" },
  { to: "/admin/subjects", icon: "book", label: "Предмети" },
  { group: "Інструменти" },
  { to: "/admin/qr", icon: "qr", label: "QR-коди" },
  { to: "/admin/import", icon: "code", label: "Імпорт JSON" },
  { to: "/admin/parser", icon: "spider", label: "Парсер" }
];

// Контурні карти — лише для предметів, де їх увімкнено (розділ «Предмети»).
// «Запитання арени» — лише коли арену підключено.
const links = computed(() => LINKS.filter((l) => (!l.feature || !subject.value || hasFeature(subject.value, l.feature)) && (!l.arena || features.arena) && (!l.games || features.games)));

async function exit() {
  await logout();
  router.replace("/login");
}
</script>

<template>
  <header class="topbar">
    <button class="btn btn-light btn-sm btn-icon menu-toggle" type="button" aria-label="Меню" :aria-expanded="open" @click="open = !open"><Icon name="menu" /></button>
    <RouterLink to="/admin" class="brand"><img src="/favicon.svg" alt=""><span>Кабінет учителя</span></RouterLink>
    <select v-model="subject" class="subject-switch" aria-label="Предмет">
      <option value="">Усі предмети</option>
      <option v-for="(title, key) in SUBJECTS" :key="key" :value="key">{{ title }}</option>
    </select>
    <span class="spacer" />
    <div class="user">
      <RouterLink v-if="features.arena" to="/go/arena" class="btn btn-light btn-sm" title="Арена (адміністрування гри)" aria-label="Арена"><Icon name="sword" :size="16" /></RouterLink>
      <a v-if="features.codelab" :href="features.codelab" class="btn btn-light btn-sm" title="Майстерня коду (прогрес учнів)" aria-label="Майстерня коду"><Icon name="code" :size="16" /></a>
      <RouterLink to="/practice" class="btn btn-light btn-sm" title="Тренування з контурними картами"><Icon name="map" :size="16" /></RouterLink>
      <RouterLink to="/admin/profile" class="btn btn-light btn-sm"><Icon name="user" :size="16" /><span class="name">{{ auth.user.name }}</span></RouterLink>
      <button class="btn btn-light btn-sm btn-icon" type="button" title="Вийти" aria-label="Вийти" @click="exit"><Icon name="logout" :size="18" /></button>
    </div>
  </header>
  <div class="admin">
    <nav class="sidebar" :class="{ open }" aria-label="Адмін-панель">
      <template v-for="(l, i) in links" :key="i">
        <div v-if="l.group" class="group">{{ l.group }}</div>
        <a v-else-if="l.href" :href="l.href"><Icon :name="l.icon" :size="18" /> {{ l.label }}</a>
        <RouterLink v-else :to="l.to" :class="{ 'router-link-active': l.exact ? route.path === l.to : route.path.startsWith(l.to) }" :exact-active-class="''" active-class="">
          <Icon :name="l.icon" :size="18" /> {{ l.label }}
          <span v-if="l.badge && toCheck" class="count" :title="`На перевірці: ${toCheck}`">{{ toCheck }}</span>
        </RouterLink>
      </template>
    </nav>
    <main class="admin-main"><RouterView /></main>
  </div>
</template>
