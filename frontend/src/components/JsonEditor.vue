<script setup>
// Обгортка над vanilla-jsoneditor: режими «текст» і «дерево», перевірка за JSON Schema.
import { ref, onMounted, onBeforeUnmount, watch } from "vue";
import { createJSONEditor, createAjvValidator } from "vanilla-jsoneditor";

const props = defineProps({
  modelValue: { type: String, default: "" },
  schema: { type: Object, default: null },
  mode: { type: String, default: "text" }
});
const emit = defineEmits(["update:modelValue", "errors"]);
const target = ref(null);
let editor = null;
let lastText = props.modelValue;

onMounted(() => {
  editor = createJSONEditor({
    target: target.value,
    props: {
      content: { text: props.modelValue || "" },
      mode: props.mode,
      mainMenuBar: true,
      navigationBar: true,
      statusBar: true,
      askToFormat: true,
      validator: props.schema ? createAjvValidator({ schema: props.schema }) : undefined,
      onChange(content, previous, { contentErrors }) {
        lastText = content.text !== undefined ? content.text : JSON.stringify(content.json, null, 2);
        emit("update:modelValue", lastText);
        const errors = contentErrors?.parseError ? [contentErrors.parseError.message] : (contentErrors?.validationErrors || []).map((e) => `${e.path.join(".") || "/"}: ${e.message}`);
        emit("errors", errors);
      }
    }
  });
});

watch(() => props.modelValue, (value) => {
  if (editor && value !== lastText) {
    lastText = value;
    editor.set({ text: value });
  }
});

onBeforeUnmount(() => editor?.destroy());
</script>

<template>
  <div ref="target" class="jsoneditor-box" />
</template>
