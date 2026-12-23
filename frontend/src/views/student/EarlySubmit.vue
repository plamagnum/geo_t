<script setup>
// Здача тесту, у якому майже немає відповідей. Таке трапляється, коли кнопку натиснув хтось інший,
// тому здати одразу не можна: треба зачекати й написати слово.
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import Modal from "../../components/Modal.vue";

defineProps({ answered: { type: Number, required: true }, total: { type: Number, required: true } });
const emit = defineEmits(["close", "submit"]);

const WAIT = 10;
const WORD = "здати";
const wait = ref(WAIT);
const word = ref("");
const ready = computed(() => wait.value === 0 && word.value.trim().toLowerCase() === WORD);
const until = Date.now() + WAIT * 1000;
let timer = 0;
onMounted(() => { timer = setInterval(() => { wait.value = Math.max(0, Math.ceil((until - Date.now()) / 1000)); }, 250); });
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <Modal title="Тест ще не закінчено" @close="emit('close')">
    <p>Відповіді є лише на <b>{{ answered }}</b> з {{ total }} запитань. Якщо здати зараз, за решту буде 0 балів, а оцінка піде в журнал.</p>
    <p>Кнопку натиснули випадково або це зробив хтось інший? Просто поверніться до тесту: відповіді збережено.</p>
    <label class="field"><span>Щоб здати незакінчений тест, напишіть слово «{{ WORD }}»</span><input v-model="word" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20"></label>
    <template #foot>
      <button class="btn btn-danger" type="button" :disabled="!ready" @click="emit('submit')">Здати незакінчений{{ wait ? ` (${wait} с)` : "" }}</button>
      <button class="btn btn-primary" type="button" @click="emit('close')">Повернутися до тесту</button>
    </template>
  </Modal>
</template>
