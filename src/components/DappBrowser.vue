<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { dapps, getAllCategories, getDappByUrl, getFeaturedDapps, searchDapps } from '../data/dapps';
import type { Dapp } from '../types/dapp';

const props = defineProps<{ sessionUrls: (string | undefined)[] }>();
const emit = defineEmits<{ (e: 'connect', dapp: Dapp): void }>();
const query = ref('');
const category = ref('All');
const info = ref<Dapp | null>(null);
const copied = ref(false);
const pageOpen = ref(false);
function openPage() { history.pushState({ dappPage: true }, ''); pageOpen.value = true; }
const closePage = () => history.back();
const onPop = () => { pageOpen.value = false; info.value = null; };
onMounted(() => window.addEventListener('popstate', onPop));
onBeforeUnmount(() => window.removeEventListener('popstate', onPop));
const list = computed(() => searchDapps(query.value).filter((d) => category.value === 'All' || d.category === category.value));
const connected = computed(() => new Set(props.sessionUrls.map((u) => getDappByUrl(u)?.id)));
const open = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
function connect(d: Dapp) {
  info.value = null;
  if (connected.value.has(d.id)) { open(d.deepLink); return; }
  open(d.connectUrl);
  closePage();
  emit('connect', d);
}
async function copy(url: string) {
  try { await navigator.clipboard.writeText(url); copied.value = true; } catch { copied.value = false; }
}
const reload = () => window.location.reload();
function createCampaignUrl(deepLink: string) {
  return new URL('create', deepLink).href;
}
</script>

<template>
  <button type="button" class="dapp-entry" @click="openPage">
    <span><b>Browse dApps</b><small>{{ dapps.length }} apps · DEX, DeFi, games and more</small></span><span aria-hidden="true">›</span>
  </button>
  <Teleport v-if="pageOpen" to=".app-shell">
  <section class="dapps dapp-page" aria-label="Browse dApps">
    <header><button type="button" class="pill back" aria-label="Back" @click="closePage">‹ Back</button><h3>Browse dApps</h3></header>
    <p class="muted">From minisatoshi.cash/ecosystem · Edit in src/data/dapps.json</p>
    <template v-if="dapps.length">
      <div class="scroll featured">
        <article v-for="d in getFeaturedDapps()" :key="d.id" class="card feature" @click="info = d; copied = false">
          <div class="line"><img v-if="d.logoUrl" :src="d.logoUrl" alt="" class="logo" /><span v-else class="logo">{{ d.logoEmoji }}</span>
            <span class="grow"><small class="tag">FEATURED</small><b>{{ d.name }}</b><span class="muted">{{ d.tagline }}</span></span></div>
          <p class="muted clamp">{{ d.description }}</p>
          <button type="button" class="go" :class="{ on: connected.has(d.id) }" @click.stop="connect(d)">{{ connected.has(d.id) ? 'Connected ✓' : 'Connect' }}</button>
        </article>
      </div>
      <div class="scroll">
        <button v-for="c in ['All', ...getAllCategories()]" :key="c" type="button" class="pill" :class="{ active: category === c }" @click="category = c">{{ c }}</button>
      </div>
      <input v-model="query" type="search" placeholder="Search dApps..." aria-label="Search dApps" />
      <div v-for="d in list" :key="d.id" class="card line" @click="info = d; copied = false">
        <img v-if="d.logoUrl" :src="d.logoUrl" alt="" class="logo" /><span v-else class="logo">{{ d.logoEmoji }}</span>
        <span class="grow"><b>{{ d.name }}</b><span class="muted">{{ d.tagline }}</span><small class="tag">{{ d.category }}</small></span>
        <button type="button" class="go" :class="{ on: connected.has(d.id) }" @click.stop="connect(d)">{{ connected.has(d.id) ? 'Connected ✓' : 'Connect' }}</button>
      </div>
      <p v-if="!list.length" class="muted">No matches.</p>
    </template>
    <p v-else class="muted">No dApps found · Check src/data/dapps.json <button type="button" class="pill" @click="reload">Reload</button></p>

    <Teleport v-if="info" to=".app-shell">
      <div class="dapp-overlay" @click.self="info = null">
        <div class="dapp-sheet" role="dialog" aria-modal="true" :aria-label="info.name">
          <span class="logo">{{ info.logoEmoji }}</span>
          <b>{{ info.name }}</b><span class="muted">{{ info.tagline }}</span>
          <p>{{ info.description }}</p>
          <small class="tag">{{ info.category }}</small><span class="muted url">{{ info.url }}</span>
          <button type="button" class="pill" @click="open(info.deepLink)">{{ info.category === 'Crowdfunding' ? 'Browse Campaigns' : 'Open dApp ↗' }}</button>
          <button v-if="info.category === 'Crowdfunding'" type="button" class="pill" @click="open(createCampaignUrl(info.deepLink))">Create Campaign</button>
          <button type="button" class="go" @click="connect(info)">{{ connected.has(info.id) ? 'Connected ✓' : 'Connect' }}</button>
          <button type="button" class="pill" @click="copy(info.deepLink)">{{ copied ? 'Copied ✓' : 'Copy Link' }}</button>
          <button type="button" class="pill" @click="info = null">Close</button>
        </div>
      </div>
    </Teleport>
  </section>
  </Teleport>
</template>

<style scoped>
.dapps, .dapp-sheet, .grow { display: flex; flex-direction: column; min-width: 0; gap: 8px; }
.grow { flex: 1; gap: 2px; }
h3, p { margin: 0; }
.muted { color: var(--text-muted); font-size: 12px; }
.url { overflow-wrap: anywhere; }
.scroll { display: flex; gap: 8px; overflow-x: auto; flex-shrink: 0; scrollbar-width: none; }
.featured { gap: 12px; scroll-snap-type: x mandatory; }
.card { color: var(--text); flex-shrink: 0; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px; cursor: pointer; }
.feature { flex: 0 0 260px; min-height: 150px; scroll-snap-align: start; display: flex; flex-direction: column; gap: 6px; }
.line { display: flex; align-items: center; gap: 10px; }
.logo { width: 44px; height: 44px; flex-shrink: 0; display: grid; place-items: center; font-size: 28px; }
b { font-size: 15px; }
.tag { align-self: flex-start; color: var(--accent); font-size: 11px; }
.clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.pill, .go { flex-shrink: 0; min-width: 72px; min-height: 40px; padding: 0 14px; white-space: nowrap; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--text-muted); font: inherit; cursor: pointer; }
.pill.active { border-color: #a855f7; background: rgba(168, 85, 247, 0.2); color: var(--accent); }
.go { min-width: 84px; border: 0; border-radius: 12px; background: #a855f7; color: #fff; }
.go.on { background: rgba(34, 197, 94, 0.2); color: #22c55e; }
input { min-height: 44px; flex-shrink: 0; }
.dapp-page { position: fixed; inset: 0; z-index: 900; overflow-y: auto; padding: calc(12px + env(safe-area-inset-top, 0px)) 16px calc(24px + env(safe-area-inset-bottom, 0px)); background: var(--bg-base); color: var(--text); }
header { display: flex; align-items: center; gap: 12px; }
.dapp-entry { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 56px; padding: 10px 14px; border: 1px solid var(--accent); border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.dapp-entry > span:first-child { display: flex; flex-direction: column; }
.dapp-entry small { color: var(--text-muted); }
.dapp-overlay { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: flex-end; background: rgba(0, 0, 0, 0.7); }
.dapp-sheet { width: 100%; max-height: 85vh; overflow-y: auto; padding: 16px; border-radius: 16px 16px 0 0; background: var(--bg-base); color: var(--text); }
</style>
