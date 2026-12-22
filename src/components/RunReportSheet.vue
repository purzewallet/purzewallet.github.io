<script setup lang="ts">
import { computed, ref } from 'vue';
import { bch, insights, reportText, roundLine, roundStats, summaryLines, type RunKind, type RunReport } from '../lib/runReport';

const props = defineProps<{ reports: RunReport[] }>();
const emit = defineEmits<{ close: []; delete: [id: string] }>();

const filter = ref<'all' | RunKind>('all');
const openId = ref<string | null>(null);
const copied = ref('');
const ended = computed(() => props.reports.filter((report) => report.endedAt && (filter.value === 'all' || report.kind === filter.value)));
const overall = computed(() => {
  const rounds = roundStats(ended.value.flatMap((report) => report.rounds));
  const known = ended.value.filter((report) => report.pnlSats !== undefined);
  return { rounds, net: known.reduce((sum, report) => sum + report.pnlSats!, 0), known: known.length };
});

async function copy(key: string, text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = key;
  } catch {
    copied.value = 'failed';
  }
}
function remove(id: string) {
  if (window.confirm('Delete this report?')) emit('delete', id);
}
</script>

<template>
  <div class="rr-backdrop" @click.self="emit('close')">
    <section class="rr-sheet" role="dialog" aria-modal="true" aria-label="Run reports">
      <header><h2>Run reports</h2><button type="button" @click="emit('close')">Close</button></header>
      <nav>
        <button v-for="kind in (['all', 'autopilot', 'grid', 'limit'] as const)" :key="kind" type="button" :class="{ on: filter === kind }" @click="filter = kind">{{ kind }}</button>
      </nav>
      <p v-if="!ended.length" class="rr-muted">No finished runs yet. A report appears here when a run ends or needs attention.</p>
      <template v-else>
        <p class="rr-muted">
          {{ ended.length }} report(s) · net {{ bch(overall.net) }} over {{ overall.known }} with a known result
          <template v-if="overall.rounds.closed"> · Autopilot rounds won {{ overall.rounds.wins }}/{{ overall.rounds.closed }}</template>
        </p>
        <button type="button" @click="copy('all', ended.map(reportText).join('\n\n==========\n\n'))">{{ copied === 'all' ? 'Copied' : 'Copy all shown' }}</button>
        <p v-if="copied === 'failed'" class="rr-muted">Copy was blocked by the browser.</p>
      </template>
      <article v-for="report in ended" :key="report.id">
        <button type="button" class="rr-row" :aria-expanded="openId === report.id" @click="openId = openId === report.id ? null : report.id">
          <span><b>{{ report.title }}</b><small>{{ new Date(report.startedAt).toLocaleString() }} · {{ report.status }}</small></span>
          <span v-if="report.pnlSats !== undefined" :class="report.pnlSats < 0 ? 'rr-loss' : 'rr-gain'">{{ bch(report.pnlSats) }}</span>
        </button>
        <div v-if="openId === report.id" class="rr-body">
          <dl><template v-for="[key, value] in summaryLines(report)" :key="key"><dt>{{ key }}</dt><dd>{{ value }}</dd></template></dl>
          <template v-if="insights(report).length"><h3>Observations</h3><ul><li v-for="line in insights(report)" :key="line">{{ line }}</li></ul></template>
          <details v-if="report.rounds.length"><summary>Rounds ({{ report.rounds.length }})</summary><p v-for="round in report.rounds" :key="round.key">{{ roundLine(round) }}</p></details>
          <details><summary>Settings</summary><dl><template v-for="(value, key) in report.settings" :key="key"><dt>{{ key }}</dt><dd>{{ value }}</dd></template></dl></details>
          <details><summary>Timeline ({{ report.events.length }})</summary><p v-for="(event, index) in report.events" :key="index">{{ new Date(event.at).toLocaleTimeString() }} · {{ event.text }}</p></details>
          <div class="rr-actions">
            <button type="button" @click="copy(report.id, reportText(report))">{{ copied === report.id ? 'Copied' : 'Copy report' }}</button>
            <button type="button" @click="remove(report.id)">Delete</button>
          </div>
        </div>
      </article>
    </section>
  </div>
</template>

<style scoped>
.rr-backdrop { position: fixed; inset: 0; z-index: 1200; background: rgba(0, 0, 0, 0.6); display: flex; align-items: flex-end; justify-content: center; }
.rr-sheet { width: min(560px, 100%); max-height: 90vh; overflow-y: auto; padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px)); border-radius: 16px 16px 0 0; background: #15101f; color: #fdfcff; overflow-wrap: anywhere; }
header, nav, .rr-row, .rr-actions { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
nav { justify-content: flex-start; flex-wrap: wrap; }
h2 { margin: 0; font-size: 18px; } h3 { font-size: 14px; }
button { min-height: 40px; padding: 6px 12px; border-radius: 12px; border: 1px solid rgba(180, 140, 255, 0.24); background: transparent; color: inherit; text-transform: capitalize; }
button.on { background: rgba(168, 85, 247, 0.25); }
article { margin-top: 10px; }
.rr-row { width: 100%; text-align: left; text-transform: none; }
small { display: block; color: #a9a2c1; }
.rr-body { font-size: 13px; padding: 4px; }
dl { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 4px 10px; }
dt, .rr-muted { color: #a9a2c1; } dd { margin: 0; }
summary { padding: 8px 0; cursor: pointer; }
.rr-gain { color: #5ad48f; } .rr-loss { color: #f4757e; }
</style>
