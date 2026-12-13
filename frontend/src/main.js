import { createApp } from "vue";
import App from "./App.vue";
import { router } from "./router.js";
import { loadSubjects } from "./lookups.js";
import "./styles.css";

createApp(App).use(router).mount("#app");
// Назви й кольори предметів; до відповіді сервера діють стандартні.
loadSubjects().catch(() => {});
