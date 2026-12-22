<script setup>
// Розбір гри: чим закінчилася і які рішення прийняв учень.
defineProps({ play: { type: Object, required: true } });
const KINDS = { win: "badge-ok", partial: "badge-wait", lose: "badge-bad" };
</script>

<template>
  <div class="card">
    <p class="outcome"><span class="badge" :class="KINDS[play.kind]">{{ play.kind === "win" ? "перемога" : play.kind === "lose" ? "не дійшов до кінця" : "дійшов до кінця" }}</span> <b>{{ play.ending }}</b></p>
    <p v-if="!play.answers?.length" class="muted mb0">Жодного рішення не було.</p>
    <ol v-else class="decisions">
      <li v-for="a in play.answers" :key="a.scene">
        <p class="mb0"><b>{{ a.question }}</b></p>
        <p class="mb0" :class="a.right ? 'ok' : 'bad'">{{ a.right ? "✓" : "✗" }} {{ a.picked }}</p>
        <p v-if="!a.right" class="mb0">Правильно: <b>{{ a.correct }}</b></p>
        <p class="muted small mb0">{{ a.why }}</p>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.outcome { margin: 0 0 12px; }
.decisions { margin: 0; padding-left: 1.5em; }
.decisions li + li { margin-top: 14px; }
.decisions p { margin-top: 0; }
.ok { color: var(--accent-dark); }
.bad { color: var(--bad); }
</style>
