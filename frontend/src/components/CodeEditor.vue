<script setup>
// Редактор коду (CodeMirror 6): Python (Tab — 4 пробіли), HTML, CSS, JavaScript (2 пробіли).
// CodeMirror завантажується окремим файлом, лише коли редактор з'являється на сторінці.
import { ref, onMounted, onBeforeUnmount, watch } from "vue";

const props = defineProps({
  modelValue: { type: String, default: "" },
  readonly: { type: Boolean, default: false },
  minLines: { type: Number, default: 8 },
  label: { type: String, default: "Код програми" },
  // Номер рядка з помилкою — підсвічується.
  errorLine: { type: Number, default: 0 },
  // Мова підсвічування: python, html, css, javascript, text. Зміна мови — через :key на компоненті.
  lang: { type: String, default: "python" },
  // Рядки, що підсвічуються як нові.
  addedLines: { type: Array, default: () => [] },
  maxHeight: { type: String, default: "" }
});
const emit = defineEmits(["update:modelValue"]);
const host = ref(null);
const loading = ref(true);
let view = null;
let cm = null;

onMounted(async () => {
  cm = await import("./codemirror.js");
  if (!host.value) return;
  view = cm.createEditor(host.value, {
    doc: props.modelValue,
    readonly: props.readonly,
    label: props.label,
    minLines: props.minLines,
    lang: props.lang,
    maxHeight: props.maxHeight,
    onChange: (text) => emit("update:modelValue", text)
  });
  cm.markErrorLine(view, props.errorLine);
  if (props.addedLines.length) cm.markAddedLines(view, props.addedLines);
  loading.value = false;
});
onBeforeUnmount(() => view?.destroy());

// Зміни ззовні (напр., «Початковий код») — замінюємо вміст, якщо він відрізняється.
watch(() => props.modelValue, (text) => {
  if (view && text !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
});
watch(() => props.errorLine, (line) => { if (view) cm.markErrorLine(view, line); });
watch(() => props.addedLines, (lines) => { if (view) cm.markAddedLines(view, lines); });
</script>

<template>
  <div class="code-editor" :class="{ readonly }">
    <div ref="host" />
    <pre v-if="loading" class="code-editor-fallback">{{ modelValue || " " }}</pre>
  </div>
</template>
