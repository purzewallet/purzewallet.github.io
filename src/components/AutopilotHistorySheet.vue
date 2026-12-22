<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AutopilotSettingsInput } from '../lib/defi/autopilot';
import {
  buildAnalysisPrompt, exitBreakdown, exportFileName, exportRuns, finishedAutopilotReports, historyTotals,
  parseAiReply, tokenBreakdown, type AiReplyResult,
} from '../lib/autopilotHistory';
import { bch, insights, reportText, roundLine, roundStats, type RunReport } from '../lib/runReport';

const props = defineProps<{
  reports: RunReport[];
  /** USD per BCH (already in the display currency), or null. */
  bchRate: number | null;
  currentInput: AutopilotSettingsInput;
  /** False while a run is live: settings cannot be swapped under it from here. */
  canApply: boolean;
}>();
const emit = defineEmits<{ close: []; delete: [id: string]; apply: [input: AutopilotSettingsInput] }>();

const filter = ref<'all' | 'gain' | 'loss'>('all');
const openId = ref<string | null>(null);
const picked = ref<Set<string>>(new Set());
const deleteArm = ref<string | null>(null);
const note = ref('');

const finished = computed(() => finishedAutopilotReports(props.reports));
const shown = computed(() => finished.value.filter((report) => {
  if (filter.value === 'gain') return (report.pnlSats ?? 0) > 0;
  if (filter.value === 'loss') return (report.pnlSats ?? 0) < 0;
  return true;
}));
const totals = computed(() => historyTotals(shown.value));
const tokens = computed(() => tokenBreakdown(shown.value));
const exits = computed(() => Object.entries(exitBreakdown(shown.value)));

const usd = (sats: number) => (props.bchRate === null ? '' : ` · ${(sats / 1e8 * props.bchRate).toFixed(2)}`);
const tone = (sats: number | undefined) => (sats === undefined ? '' : sats < 0 ? 'rr-loss' : sats > 0 ? 'rr-gain' : '');
const when = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
function length(report: RunReport) {
  const minutes = Math.round(((report.endedAt ?? Date.now()) - report.startedAt) / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}
function record(report: RunReport) {
  const stats = roundStats(report.rounds);
  return `${stats.wins}W / ${stats.losses}L${stats.noFill ? ` / ${stats.noFill} unfilled` : ''}`;
}

// --- Choosing what an AI looks at ---------------------------------------------------------------
type Scope = 'selected' | 'last5' | 'all';
const scope = ref<Scope>('last5');
const withTimeline = ref(false);
const analysisOpen = ref(false);
const analysisRuns = computed(() => {
  if (scope.value === 'selected') return finished.value.filter((report) => picked.value.has(report.id));
  if (scope.value === 'last5') return finished.value.slice(0, 5);
  return finished.value.slice(0, 15);
});
const prompt = computed(() => (analysisRuns.value.length ? buildAnalysisPrompt(analysisRuns.value, { includeTimeline: withTimeline.value }) : ''));

function togglePick(id: string) {
  const next = new Set(picked.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  picked.value = next;
  if (next.size) scope.value = 'selected';
}
function analyzeOne(id: string) {
  picked.value = new Set([id]);
  scope.value = 'selected';
  analysisOpen.value = true;
}

async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    note.value = done;
    return true;
  } catch {
    note.value = 'Copy was blocked by the browser. Use Share or Download instead.';
    return false;
  }
}
async function share(text: string, title: string) {
  try {
    if (navigator.share) await navigator.share({ title, text });
    else await copyText(text, 'Copied. Paste it anywhere.');
  } catch { /* cancelled */ }
}
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function openAi(site: 'claude' | 'chatgpt') {
  if (!(await copyText(prompt.value, 'Prompt copied. Paste it into the chat.'))) return;
  window.open(site === 'claude' ? 'https://claude.ai/new' : 'https://chatgpt.com/', '_blank', 'noopener,noreferrer');
}
function downloadJson() {
  download(`purze-autopilot-${analysisRuns.value.length}-runs.json`, JSON.stringify(exportRuns(analysisRuns.value, { includeTimeline: withTimeline.value }), null, 2), 'application/json');
}

// --- Taking an AI's answer back -----------------------------------------------------------------
const reply = ref('');
const replyResult = ref<AiReplyResult | null>(null);
function readReply() {
  replyResult.value = reply.value.trim() ? parseAiReply(reply.value, props.currentInput) : null;
}
function useReply() {
  if (replyResult.value?.ok) emit('apply', replyResult.value.input);
}
async function paste() {
  try {
    reply.value = await navigator.clipboard.readText();
    readReply();
  } catch {
    note.value = 'Paste into the box with a long press.';
  }
}

function remove(id: string) {
  if (deleteArm.value !== id) {
    deleteArm.value = id;
    return;
  }
  deleteArm.value = null;
  picked.value.delete(id);
  emit('delete', id);
}
</script>

<template>
  <div class="ah-backdrop" @click.self="emit('close')">
    <section class="ah-sheet" role="dialog" aria-modal="true" aria-label="Autopilot history">
      <header><h2>Autopilot history</h2><button type="button" @click="emit('close')">Close</button></header>

      <p v-if="!finished.length" class="ah-muted">No finished Autopilot runs yet. When a run ends, it is saved here with every round, so you can review it and ask an AI how to improve your settings.</p>
      <template v-else>
        <nav aria-label="Filter runs">
          <button v-for="item in ([['all', 'All'], ['gain', 'Gains'], ['loss', 'Losses']] as const)" :key="item[0]" type="button" :class="{ on: filter === item[0] }" @click="filter = item[0]">{{ item[1] }}</button>
        </nav>

        <div class="ah-card">
          <div class="ah-big" :class="tone(totals.netSats)">{{ bch(totals.netSats) }}<small>{{ usd(totals.netSats) }}</small></div>
          <p class="ah-muted">Net over {{ totals.knownRuns }} run{{ totals.knownRuns === 1 ? '' : 's' }} with a known result ({{ totals.profitableRuns }} up, {{ totals.losingRuns }} down)</p>
          <dl>
            <dt>Rounds won</dt><dd>{{ totals.roundsWon }} / {{ totals.roundsClosed }}<template v-if="totals.winRate !== null"> ({{ Math.round(totals.winRate) }}%)</template></dd>
            <dt>Buys never filled</dt><dd>{{ totals.noFill }}</dd>
            <dt>Average round</dt><dd>{{ totals.avgRoundMinutes === null ? '—' : `${Math.round(totals.avgRoundMinutes)} min` }}</dd>
            <dt>Best / worst run</dt><dd>{{ totals.bestRunSats === null ? '—' : `${bch(totals.bestRunSats)} / ${bch(totals.worstRunSats ?? 0)}` }}</dd>
            <template v-if="exits.length"><dt>Rounds ended by</dt><dd>{{ exits.map(([why, count]) => `${count}× ${why}`).join(', ') }}</dd></template>
          </dl>
          <details v-if="tokens.length">
            <summary>Results by token ({{ tokens.length }})</summary>
            <p v-for="token in tokens" :key="token.token" class="ah-line"><b>{{ token.token }}</b> {{ token.wins }}/{{ token.rounds }} won <span :class="tone(token.netSats)">{{ bch(token.netSats) }}</span></p>
          </details>
        </div>

        <button type="button" class="ah-cta" @click="analysisOpen = !analysisOpen">{{ analysisOpen ? 'Hide AI analysis' : 'Analyze with AI' }}</button>
        <p v-if="note" class="ah-muted" role="status">{{ note }}</p>

        <div v-if="analysisOpen" class="ah-card" aria-label="AI analysis">
          <p class="ah-muted">Builds one message with your settings, rounds and results. It has no wallet name, address or transaction id. Review it before you send it anywhere.</p>
          <div class="ah-row">
            <button type="button" :class="{ on: scope === 'last5' }" @click="scope = 'last5'">Last 5</button>
            <button type="button" :class="{ on: scope === 'all' }" @click="scope = 'all'">Up to 15</button>
            <button type="button" :class="{ on: scope === 'selected' }" :disabled="!picked.size" @click="scope = 'selected'">Ticked ({{ picked.size }})</button>
          </div>
          <label class="ah-check"><input v-model="withTimeline" type="checkbox" /> Include the last timeline lines of each run</label>
          <p class="ah-muted">{{ analysisRuns.length }} run{{ analysisRuns.length === 1 ? '' : 's' }} · {{ prompt.length.toLocaleString() }} characters</p>
          <div class="ah-row">
            <button type="button" :disabled="!prompt" @click="copyText(prompt, 'Prompt copied.')">Copy prompt</button>
            <button type="button" :disabled="!prompt" @click="share(prompt, 'Purze Autopilot review')">Share…</button>
            <button type="button" :disabled="!prompt" @click="openAi('claude')">Copy + open Claude</button>
            <button type="button" :disabled="!prompt" @click="openAi('chatgpt')">Copy + open ChatGPT</button>
            <button type="button" :disabled="!prompt" @click="downloadJson">Download JSON</button>
          </div>
          <details>
            <summary>Preview the message</summary>
            <pre class="ah-pre">{{ prompt }}</pre>
          </details>

          <h3>Got an answer?</h3>
          <p class="ah-muted">Paste the AI's reply. Purze reads only the settings block at the end, checks every number against its own limits, and fills the setup form. It never starts anything.</p>
          <textarea v-model="reply" rows="4" placeholder="Paste the AI reply here" @input="readReply"></textarea>
          <div class="ah-row"><button type="button" @click="paste">Paste</button></div>
          <template v-if="replyResult">
            <p v-if="!replyResult.ok" class="ah-loss" role="alert">{{ replyResult.error }}</p>
            <template v-else>
              <p v-if="!replyResult.changes.length" class="ah-muted">These values match your current settings.</p>
              <ul v-else><li v-for="line in replyResult.changes" :key="line">{{ line }}</li></ul>
              <p v-for="warning in replyResult.warnings" :key="warning" class="ah-muted">{{ warning }}</p>
              <button type="button" class="ah-cta" :disabled="!canApply || !replyResult.changes.length" @click="useReply">Use these settings</button>
              <p v-if="!canApply" class="ah-muted">A run is still on the Autopilot screen. Finish or dismiss it there first, then use these settings.</p>
              <p v-else class="ah-muted">An AI can be wrong. Read each value and the warnings on the setup screen before you engage.</p>
            </template>
          </template>
        </div>

        <p v-if="!shown.length" class="ah-muted">No runs match this filter.</p>
        <article v-for="report in shown" :key="report.id">
          <div class="ah-run">
            <input type="checkbox" :checked="picked.has(report.id)" :aria-label="`Include the run from ${when(report.startedAt)} in the AI analysis`" @change="togglePick(report.id)" />
            <button type="button" class="ah-head" :aria-expanded="openId === report.id" @click="openId = openId === report.id ? null : report.id">
              <span><b>{{ when(report.startedAt) }}</b><small>{{ report.status }} · {{ length(report) }} · {{ record(report) }}</small></span>
              <span v-if="report.pnlSats !== undefined" :class="tone(report.pnlSats)">{{ bch(report.pnlSats) }}</span>
              <span v-else class="ah-muted">holding tokens</span>
            </button>
          </div>
          <div v-if="openId === report.id" class="ah-body">
            <p v-if="report.endReason" class="ah-muted">Ended because: {{ report.endReason }}</p>
            <ul v-if="insights(report).length"><li v-for="line in insights(report)" :key="line">{{ line }}</li></ul>
            <details open><summary>Settings used</summary><dl><template v-for="(value, key) in report.settings" :key="key"><dt>{{ key }}</dt><dd>{{ value }}</dd></template></dl></details>
            <details v-if="report.rounds.length"><summary>Rounds ({{ report.rounds.length }})</summary><p v-for="item in report.rounds" :key="item.key" class="ah-line">{{ roundLine(item) }}</p></details>
            <details><summary>Timeline ({{ report.events.length }})</summary><p v-for="(event, index) in report.events" :key="index" class="ah-line">{{ new Date(event.at).toLocaleTimeString() }} · {{ event.text }}</p></details>
            <div class="ah-row">
              <button type="button" @click="copyText(reportText(report), 'Report copied.')">Copy report</button>
              <button type="button" @click="download(exportFileName(report, 'txt'), reportText(report), 'text/plain')">Download</button>
              <button type="button" @click="analyzeOne(report.id)">Analyze this run</button>
              <button type="button" :class="{ danger: deleteArm === report.id }" @click="remove(report.id)">{{ deleteArm === report.id ? 'Tap again to delete' : 'Delete' }}</button>
            </div>
          </div>
        </article>
      </template>
    </section>
  </div>
</template>

<style scoped>
.ah-backdrop { position: fixed; inset: 0; z-index: 1300; background: var(--overlay, rgba(0, 0, 0, 0.6)); display: flex; align-items: flex-end; justify-content: center; }
.ah-sheet { width: min(600px, 100%); max-height: 92vh; overflow-y: auto; padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px)); border-radius: 16px 16px 0 0; background: var(--sheet-bg-solid, #171328); color: var(--text, #fdfcff); overflow-wrap: anywhere; }
header, nav, .ah-row, .ah-head, .ah-run { display: flex; gap: 8px; align-items: center; }
header, .ah-head { justify-content: space-between; }
.ah-row, nav { flex-wrap: wrap; margin: 8px 0; }
h2 { margin: 0; font-size: 18px; } h3 { margin: 14px 0 4px; font-size: 14px; }
button { min-height: 40px; padding: 6px 12px; border-radius: 12px; border: 1px solid var(--border, rgba(180, 140, 255, 0.24)); background: transparent; color: inherit; font: inherit; font-size: 13px; }
button.on { background: var(--accent-soft, rgba(168, 85, 247, 0.25)); border-color: var(--accent, #a855f7); }
button:disabled { opacity: 0.45; }
button.danger { border-color: var(--danger, #f4757e); color: var(--danger, #f4757e); }
.ah-cta { width: 100%; background: linear-gradient(135deg, var(--accent, #a855f7), var(--accent-2, #7c3aed)); border: 0; color: #fff; font-weight: 700; margin: 8px 0; }
.ah-card { margin: 10px 0; padding: 12px; border-radius: 14px; border: 1px solid var(--border-soft, rgba(255, 255, 255, 0.08)); background: var(--surface, rgba(255, 255, 255, 0.06)); }
.ah-big { font-size: 22px; font-weight: 800; } .ah-big small { font-size: 12px; font-weight: 500; color: var(--text-muted, #a9a2c1); }
.ah-run { margin-top: 10px; }
.ah-run input { width: 22px; height: 22px; flex: none; }
.ah-head { flex: 1; width: 100%; text-align: left; }
.ah-head small { display: block; color: var(--text-muted, #a9a2c1); }
.ah-body { font-size: 13px; padding: 4px 4px 4px 30px; }
.ah-line { margin: 4px 0; font-size: 12.5px; }
.ah-check { display: flex; gap: 8px; align-items: center; font-size: 13px; margin: 6px 0; }
.ah-pre { max-height: 240px; overflow: auto; white-space: pre-wrap; font-size: 11px; padding: 8px; border-radius: 10px; background: rgba(0, 0, 0, 0.25); }
textarea { width: 100%; box-sizing: border-box; padding: 8px; border-radius: 12px; border: 1px solid var(--border, rgba(180, 140, 255, 0.24)); background: var(--surface, rgba(255, 255, 255, 0.06)); color: inherit; font: inherit; font-size: 13px; }
dl { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 4px 10px; font-size: 13px; }
dt, .ah-muted { color: var(--text-muted, #a9a2c1); } dd { margin: 0; } .ah-muted { font-size: 12.5px; }
summary { padding: 8px 0; cursor: pointer; }
.rr-gain { color: var(--success, #5ad48f); } .rr-loss, .ah-loss { color: var(--danger, #f4757e); }
</style>
