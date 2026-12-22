import { createRouter, createWebHistory } from "vue-router";
import { auth, loadMe } from "./store.js";

const routes = [
  { path: "/", redirect: () => (auth.user?.role === "admin" ? "/admin" : "/student") },
  { path: "/login", component: () => import("./views/Login.vue"), meta: { guest: true, title: "Вхід" } },
  { path: "/register", component: () => import("./views/Register.vue"), meta: { guest: true, title: "Реєстрація" } },
  { path: "/practice", component: () => import("./views/student/Practice.vue"), meta: { public: true, title: "Контурні карти — тренування" } },
  // Перехід в арену з квитком для входу (сама арена — за адресою /arena/).
  // «Код для уроку» за коротким кодом — лише для тих, хто увійшов.
  { path: "/c/:code", component: () => import("./views/SnippetView.vue"), meta: { user: true, title: "Код для уроку" } },
  // «Вгадай на карті» (вільна гра і завдання вчителя ?a=<id>).
  { path: "/geoquiz", component: () => import("./views/GeoQuiz.vue"), meta: { user: true, title: "Вгадай на карті" } },
  { path: "/go/arena", component: () => import("./views/GoArena.vue"), meta: { user: true, title: "Арена" } },
  {
    path: "/student",
    component: () => import("./views/student/Layout.vue"),
    meta: { role: "student" },
    children: [
      { path: "", component: () => import("./views/student/Dashboard.vue"), meta: { title: "Мої завдання" } },
      { path: "test/:id", component: () => import("./views/student/TakeTest.vue"), meta: { title: "Тест" } },
      { path: "map/:id", component: () => import("./views/student/MapTask.vue"), meta: { title: "Контурна карта" } },
      { path: "game/:id", component: () => import("./views/student/PlayGame.vue"), meta: { title: "Гра" } },
      { path: "games", component: () => import("./views/student/Games.vue"), meta: { title: "Ігри" } },
      { path: "play/:id", component: () => import("./views/student/PlayResult.vue"), meta: { title: "Розбір гри" } },
      { path: "results", component: () => import("./views/student/Results.vue"), meta: { title: "Мої оцінки" } },
      { path: "notes", component: () => import("./views/student/Notes.vue"), meta: { title: "Мої нотатки" } },
      { path: "code", component: () => import("./views/student/Code.vue"), meta: { title: "Код для уроку" } },
      { path: "profile", component: () => import("./views/Profile.vue"), meta: { title: "Профіль" } }
    ]
  },
  {
    path: "/admin",
    component: () => import("./views/admin/Layout.vue"),
    meta: { role: "admin" },
    children: [
      { path: "", component: () => import("./views/admin/Overview.vue"), meta: { title: "Огляд" } },
      { path: "results", component: () => import("./views/admin/Results.vue"), meta: { title: "Результати" } },
      { path: "results/:id", component: () => import("./views/admin/Review.vue"), meta: { title: "Перевірка роботи" } },
      { path: "assignments", component: () => import("./views/admin/Assignments.vue"), meta: { title: "Видані завдання" } },
      { path: "questions", component: () => import("./views/admin/Questions.vue"), meta: { title: "Запитання" } },
      { path: "import", component: () => import("./views/admin/Import.vue"), meta: { title: "Імпорт JSON" } },
      { path: "tests", component: () => import("./views/admin/Tests.vue"), meta: { title: "Тести" } },
      { path: "tests/:id", component: () => import("./views/admin/TestEdit.vue"), meta: { title: "Редагування тесту" } },
      { path: "maps", component: () => import("./views/admin/MapWorks.vue"), meta: { title: "Контурні карти" } },
      { path: "topics", component: () => import("./views/admin/Topics.vue"), meta: { title: "Теми" } },
      { path: "subjects", component: () => import("./views/admin/Subjects.vue"), meta: { title: "Предмети" } },
      { path: "students", component: () => import("./views/admin/Students.vue"), meta: { title: "Учні" } },
      { path: "vault", component: () => import("./views/admin/Vault.vue"), meta: { title: "Сейф паролів" } },
      { path: "snippets", component: () => import("./views/admin/Snippets.vue"), meta: { title: "Код для уроку" } },
      { path: "snippets/:id", component: () => import("./views/admin/SnippetEdit.vue"), meta: { title: "Код для уроку" } },
      { path: "qr", component: () => import("./views/admin/QrCodes.vue"), meta: { title: "QR-коди" } },
      { path: "games", component: () => import("./views/admin/Games.vue"), meta: { title: "Ігри" } },
      { path: "geoquiz", component: () => import("./views/admin/GeoQuiz.vue"), meta: { title: "Вгадай на карті" } },
      { path: "arena", component: () => import("./views/admin/ArenaQuestions.vue"), meta: { title: "Запитання арени" } },
      { path: "activity", component: () => import("./views/admin/Activity.vue"), meta: { title: "Журнал входів" } },
      { path: "schools", component: () => import("./views/admin/Schools.vue"), meta: { title: "Школи й класи" } },
      { path: "parser", component: () => import("./views/admin/Parser.vue"), meta: { title: "Парсер запитань" } },
      { path: "parser/:id", component: () => import("./views/admin/ParserJob.vue"), meta: { title: "Результати парсингу" } },
      { path: "profile", component: () => import("./views/Profile.vue"), meta: { title: "Профіль" } }
    ]
  },
  { path: "/:pathMatch(.*)*", component: () => import("./views/NotFound.vue"), meta: { public: true, title: "Не знайдено" } }
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (to, from, saved) => saved || { top: 0 }
});

router.beforeEach(async (to) => {
  if (!auth.ready) await loadMe();
  const role = to.matched.find((r) => r.meta.role)?.meta.role;
  if (to.meta.guest && auth.user) return "/";
  if ((role || to.meta.user) && !auth.user) return { path: "/login", query: { next: to.fullPath } };
  if (role && auth.user.role !== role) return "/";
  return true;
});

router.afterEach((to) => {
  document.title = `${to.meta.title ? `${to.meta.title} · ` : ""}Уроки`;
});

window.addEventListener("auth:expired", () => {
  auth.user = null;
  if (router.currentRoute.value.matched.some((r) => r.meta.role || r.meta.user)) router.push({ path: "/login", query: { next: router.currentRoute.value.fullPath } });
});

// Після оновлення сайту на сервері старі файли сторінок (assets/*.js з іншим хешем) зникають.
// Вкладка, відкрита до оновлення, не може їх завантажити — перезавантажуємо сторінку на потрібну адресу,
// щоб браузер узяв нову версію. Не частіше одного разу на 30 с, щоб не зациклитися.
const RELOAD_KEY = "geo:chunk-reload";
const isChunkError = (error) => /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|error loading dynamically|Unable to preload CSS/i.test(String(error?.message || error));
function reloadTo(path) {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
  if (Date.now() - last < 30000) return false;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  window.location.assign(path || window.location.href);
  return true;
}
router.onError((error, to) => {
  if (isChunkError(error) && reloadTo(to?.fullPath)) return;
  console.error(error);
});
// Інші динамічні імпорти (не сторінки): помилку не ховаємо — для переходу між сторінками її
// перехопить router.onError і відкриє потрібну адресу; якщо ні — перезавантажуємо поточну.
window.addEventListener("vite:preloadError", () => {
  setTimeout(() => reloadTo(), 0);
});
