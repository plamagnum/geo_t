<script setup>
import { ref, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../../api.js";
import { notify, notifyError } from "../../store.js";
import { dateTime, duration } from "../../format.js";
import { MAPS } from "../../outline/maps.js";
import { classLabel, SUBJECTS } from "../../lookups.js";
import OutlineEditor from "../../components/OutlineEditor.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import MarkBadge from "../../components/MarkBadge.vue";
import Lightbox from "../../components/Lightbox.vue";
import Icon from "../../components/Icon.vue";

const route = useRoute();
const router = useRouter();
const sub = ref(null);
const error = ref("");
const form = ref({ mark: null, comment: "" });
const busy = ref(false);
const zoom = ref("");

async function load() {
  sub.value = null;
  error.value = "";
  try {
    sub.value = (await api.get(`/api/admin/submissions/${route.params.id}`)).submission;
    form.value = { mark: sub.value.mark, comment: sub.value.comment || "" };
  } catch (e) {
    error.value = e.message;
  }
}
watch(() => route.params.id, load, { immediate: true });

const spent = computed(() => (sub.value?.submittedAt ? (new Date(sub.value.submittedAt) - new Date(sub.value.startedAt)) / 1000 : null));

async function save(status) {
  if (status === "checked" && !form.value.mark) return notifyError(new Error("Оберіть оцінку"));
  if (status === "returned" && !form.value.comment.trim()) return notifyError(new Error("Напишіть, що потрібно виправити"));
  busy.value = true;
  try {
    const { submission } = await api.patch(`/api/admin/submissions/${sub.value.id}`, { mark: form.value.mark, comment: form.value.comment, status });
    Object.assign(sub.value, submission);
    notify(status === "returned" ? "Роботу повернено учневі" : "Збережено");
  } catch (e) { notifyError(e); } finally { busy.value = false; }
}

async function nextToCheck() {
  try {
    const res = await api.get("/api/admin/submissions", { status: "submitted", limit: 5 });
    const next = res.submissions.find((s) => s.id !== sub.value?.id);
    if (next) router.push(`/admin/results/${next.id}`);
    else notify("Більше немає робіт на перевірці");
  } catch (e) { notifyError(e); }
}

async function remove() {
  if (!window.confirm("Видалити цю роботу? Учень зможе виконати завдання заново.")) return;
  try {
    await api.del(`/api/admin/submissions/${sub.value.id}`);
    notify("Роботу видалено");
    router.push("/admin/results");
  } catch (e) { notifyError(e); }
}

// Варіанти в тому порядку, у якому їх бачив учень.
const orderedOptions = (item) => (item.optionOrder?.length ? item.optionOrder : item.question.options.map((_, i) => i))
  .filter((i) => item.question.options[i])
  .map((i) => ({ ...item.question.options[i], index: i, chosen: item.selected.includes(i) }));
</script>

<template>
  <div v-if="error" class="alert alert-error">{{ error }}</div>
  <div v-else-if="!sub" class="empty">Завантаження…</div>
  <template v-else>
    <div class="row between">
      <div class="row">
        <button class="btn btn-ghost btn-sm" type="button" @click="router.back()"><Icon name="back" :size="16" /> Назад</button>
        <h1 class="mb0">{{ sub.assignment?.title }}</h1>
      </div>
      <div class="row">
        <button class="btn btn-sm" type="button" @click="nextToCheck">Наступна на перевірку <Icon name="chevronRight" :size="16" /></button>
        <button class="btn btn-sm btn-danger" type="button" @click="remove"><Icon name="trash" :size="16" /> Видалити роботу</button>
      </div>
    </div>
    <p class="muted">
      <b>{{ sub.student?.name }}</b> ({{ classLabel(sub.grade, sub.classLetter) }}<template v-if="sub.schoolName">, {{ sub.schoolName }}</template>, {{ sub.student?.login }}) · {{ SUBJECTS[sub.subject] }}, {{ sub.kind === "test" ? "тест" : "контурна карта" }}<template v-if="sub.attempt > 1">, спроба {{ sub.attempt }}</template>
      · здано {{ dateTime(sub.submittedAt) }}<template v-if="sub.assignment?.dueAt"> (термін {{ dateTime(sub.assignment.dueAt) }})</template>
      <template v-if="sub.kind === 'test' && spent !== null"> · витрачено {{ duration(spent) }}</template>
    </p>
    <div class="row" style="margin-bottom: 12px"><StatusBadge :status="sub.status" :late="sub.late" /><span v-if="sub.autoSubmitted" class="badge">здано автоматично (час вийшов)</span></div>

    <div class="outline-layout">
      <div>
        <!-- Тест -->
        <template v-if="sub.kind === 'test'">
          <div v-if="sub.status === 'in_progress'" class="alert alert-info">Учень ще виконує тест.</div>
          <article v-for="(item, i) in sub.items" :key="i" class="question">
            <template v-if="item.question">
              <p class="q-title"><span class="q-num" :style="{ background: item.correct ? 'var(--accent)' : item.score > 0 ? '#c08a00' : 'var(--bad)' }">{{ i + 1 }}</span><span>{{ item.question.text }}</span></p>
              <img v-if="item.question.image" :src="item.question.image" class="q-image" alt="" @click="zoom = item.question.image">
              <div class="options">
                <div v-for="o in orderedOptions(item)" :key="o.index" class="option" :class="{ right: o.correct, wrong: o.chosen && !o.correct }" style="cursor: default">
                  <span class="mark-box" :class="item.question.type === 'multiple' ? 'box' : 'radio'" :style="o.chosen ? { background: 'var(--ink)', borderColor: 'var(--ink)' } : {}" />
                  <span class="opt-body"><img v-if="o.image" :src="o.image" alt=""><span>{{ o.text }}</span></span>
                  <span v-if="o.chosen" class="badge" style="margin-left: auto">відповідь учня</span>
                </div>
              </div>
              <p class="muted small mb0" style="margin-top: 8px">Бали: {{ item.score ?? 0 }} з {{ item.points ?? item.question.points }}<template v-if="!item.selected.length"> · без відповіді</template></p>
            </template>
            <p v-else class="muted">Запитання було видалено з банку.</p>
          </article>
        </template>

        <!-- Контурна карта -->
        <template v-else>
          <OutlineEditor :map-key="sub.mapWork?.baseMap || 'world'" :objects="sub.objects" read-only allow-answers :export-name="`${sub.student?.name}, ${classLabel(sub.grade, sub.classLetter)} клас`" />
          <p v-if="sub.mapImage" class="small"><a :href="sub.mapImage" target="_blank" rel="noopener">Відкрити знімок, надісланий учнем</a></p>
        </template>
      </div>

      <aside class="stack">
        <div class="card stack">
          <h3>Оцінювання</h3>
          <p v-if="sub.kind === 'test' && sub.score !== null" class="mb0">Автоматично: {{ sub.score }} з {{ sub.maxScore }} балів ({{ sub.percent }}%) → <MarkBadge :mark="sub.mark" /></p>
          <div>
            <span class="label">Оцінка (1–12)</span>
            <div class="chips">
              <button v-for="m in 12" :key="m" type="button" class="chip" style="min-width: 44px; justify-content: center; padding: 0" :aria-pressed="form.mark === m" @click="form.mark = m">{{ m }}</button>
            </div>
          </div>
          <label class="field"><span>Коментар для учня</span><textarea v-model="form.comment" rows="4" maxlength="3000" placeholder="Що добре, що варто виправити…" /></label>
          <button class="btn btn-primary btn-block" type="button" :disabled="busy || sub.status === 'in_progress'" @click="save('checked')"><Icon name="check" :size="18" /> Зарахувати з оцінкою</button>
          <button v-if="sub.kind === 'map'" class="btn btn-block" type="button" :disabled="busy" @click="save('returned')"><Icon name="undo" :size="18" /> Повернути на доопрацювання</button>
          <p v-if="sub.checkedAt" class="muted small mb0">Перевірено {{ dateTime(sub.checkedAt) }}</p>
        </div>
        <div v-if="sub.kind === 'map' && sub.mapWork" class="card">
          <h3>Завдання ({{ MAPS[sub.mapWork.baseMap]?.title }})</h3>
          <p v-if="sub.mapWork.instructions" class="small">{{ sub.mapWork.instructions }}</p>
          <ol class="tasks-list small"><li v-for="(t, i) in sub.mapWork.tasks" :key="i">{{ t }}</li></ol>
          <p class="muted small mb0">Увімкніть «Показати відповіді» під картою, щоб порівняти з еталонними підписами.</p>
        </div>
      </aside>
    </div>
    <Lightbox v-model="zoom" />
  </template>
</template>
