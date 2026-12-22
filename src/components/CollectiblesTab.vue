<script setup lang="ts">
// "Collectibles" dashboard tab: the wallet's CashToken NFTs, grouped by collection.
// Lazy by design: this component is only loaded when the tab is opened, collections start collapsed,
// and an NFT's metadata and image are only requested when its tile is about to be seen.
// Every picture goes through NftImage, so a missing, invalid or unreachable image never shows as a broken icon.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import NftCard from './NftCard.vue';
import NftImage from './NftImage.vue';
import { formatCompactTokenAmount } from '../lib/format/compactNumber';
import {
  CAPABILITY_INFO,
  describeCommitment,
  fallbackNftName,
  groupNftsByCategory,
  imageUriCandidates,
  satsToBchText,
  type NftHolding,
  type NftMetadata,
} from '../lib/nft/nftUtils';

type CollectionMeta = { name: string; symbol?: string; decimals?: number; iconUri?: string };

const props = defineProps<{
  holdings: NftHolding[];
  loadCollection: (category: string) => Promise<CollectionMeta>;
  load: (holding: NftHolding) => Promise<NftMetadata | null>;
  txUrl: (txid: string) => string;
  tokenUrl?: (category: string) => string;
  copy: (text: string, label: string) => void;
  registryEnabled: boolean;
  bchTicker?: string;
  mintingEnabled: boolean;
}>();
const emit = defineEmits<{
  (e: 'send', holding: NftHolding, name: string): void;
  (e: 'mint', holding: NftHolding): void;
  (e: 'enable-minting'): void;
}>();

const PAGE_SIZE = 12;
const EAGER_COLLECTIONS = 40;

const groups = computed(() => groupNftsByCategory(props.holdings));
const collections = ref<Record<string, CollectionMeta>>({});
const expanded = ref<Record<string, boolean>>({});
const shown = ref<Record<string, number>>({});
const selected = ref<NftHolding | null>(null);
const selectedMeta = ref<NftMetadata | null>(null);
const selectedMetaLoading = ref(false);
const detailImageUri = ref<string | null>(null);
const query = ref('');
let gone = false;

const requestedCollections = new Set<string>();

async function ensureCollection(category: string) {
  if (requestedCollections.has(category)) return;
  requestedCollections.add(category);
  try {
    const meta = await props.loadCollection(category);
    if (!gone) collections.value = { ...collections.value, [category]: meta };
  } catch {
    // keep the generic label
  }
}

onMounted(async () => {
  // A small queue instead of one request per collection at once.
  const queue = groups.value.slice(0, EAGER_COLLECTIONS).map((group) => group.category);
  const worker = async () => {
    while (queue.length && !gone) await ensureCollection(queue.shift() as string);
  };
  await Promise.all([worker(), worker(), worker()]);
});

onBeforeUnmount(() => {
  gone = true;
});

function collectionName(category: string): string {
  return collections.value[category]?.name ?? `Collection ${category.slice(0, 8)}…`;
}

function collectionSymbol(category: string): string {
  return collections.value[category]?.symbol?.trim().replace(/^\$+/, '') ?? '';
}

function toggle(category: string) {
  expanded.value = { ...expanded.value, [category]: !expanded.value[category] };
  void ensureCollection(category);
}

function visibleHoldings(group: { category: string; holdings: NftHolding[] }): NftHolding[] {
  return group.holdings.slice(0, shown.value[group.category] ?? PAGE_SIZE);
}

function showMore(category: string) {
  shown.value = { ...shown.value, [category]: (shown.value[category] ?? PAGE_SIZE) + PAGE_SIZE };
}

async function openNft(holding: NftHolding) {
  selected.value = holding;
  selectedMeta.value = null;
  selectedMetaLoading.value = true;
  detailImageUri.value = null;
  void ensureCollection(holding.category);
  try {
    const meta = await props.load(holding);
    if (selected.value?.id === holding.id) selectedMeta.value = meta;
  } finally {
    if (selected.value?.id === holding.id) selectedMetaLoading.value = false;
  }
}

function closeNft() {
  selected.value = null;
  selectedMeta.value = null;
}

const filteredGroups = computed(() => {
  const needle = query.value.trim().toLowerCase();
  if (!needle) return groups.value;
  return groups.value.filter((group) => collectionName(group.category).toLowerCase().includes(needle)
    || collectionSymbol(group.category).toLowerCase().includes(needle)
    || group.category.startsWith(needle));
});

const summaryText = computed(() => {
  const nfts = props.holdings.length;
  const colls = groups.value.length;
  return `${nfts} collectible${nfts === 1 ? '' : 's'} · ${colls} collection${colls === 1 ? '' : 's'}`;
});

// --- detail sheet ---
const commitmentView = computed(() => (selected.value ? describeCommitment(selected.value.commitment) : null));
const detailName = computed(() => selectedMeta.value?.name ?? (selected.value ? fallbackNftName(selected.value) : 'NFT'));
function sendSelectedNft() {
  if (!selected.value) return;
  emit('send', selected.value, detailName.value);
  closeNft();
}

function mintSelectedNft() {
  if (!selected.value || selected.value.capability !== 'minting') return;
  emit('mint', selected.value);
  closeNft();
}

function enableMinter() {
  emit('enable-minting');
}

const detailCollection = computed(() => {
  if (!selected.value) return null;
  const category = selected.value.category;
  const fromList = collections.value[category];
  const fromMeta = selectedMeta.value?.collection;
  return {
    name: fromList?.name && !fromList.name.startsWith('Token ') ? fromList.name : (fromMeta?.name ?? fromList?.name ?? collectionName(category)),
    symbol: fromList?.symbol ?? fromMeta?.symbol,
    description: fromMeta?.description,
    links: fromMeta?.links ?? [],
    decimals: fromList?.decimals ?? 0,
  };
});
const detailSources = computed(() => imageUriCandidates(
  selectedMeta.value?.imageUri,
  selectedMeta.value?.collection?.imageUri,
  selected.value ? collections.value[selected.value.category]?.iconUri : undefined,
));
const detailGroup = computed(() => (selected.value ? groups.value.find((group) => group.category === selected.value?.category) : undefined));
const attachedText = computed(() => {
  const nft = selected.value;
  if (!nft || nft.tokenAmount <= 0n) return '';
  const symbol = detailCollection.value?.symbol?.trim().replace(/^\$+/, '');
  return `${formatCompactTokenAmount(nft.tokenAmount, detailCollection.value?.decimals ?? 0)}${symbol ? ` ${symbol}` : ''}`;
});
const registryNote = computed(() => {
  if (!props.registryEnabled) return 'Names and pictures are not available on test networks, so only on-chain data is shown.';
  if (selectedMetaLoading.value) return '';
  if (!selectedMeta.value) return 'No registry details were found for this NFT, so only its on-chain data is shown.';
  if (!selectedMeta.value.name && !selectedMeta.value.description && !selectedMeta.value.attributes) return 'The registry has no details for this specific NFT. Collection info is shown where available.';
  return '';
});
const shortHash = (value: string) => (value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value);
</script>

<template>
  <section class="collectibles" aria-label="Collectibles">
    <p v-if="!holdings.length" class="hint asset-empty">
      No collectibles yet. NFTs sent to this wallet appear here, grouped by collection.
    </p>

    <template v-else>
      <div class="nft-toolbar">
        <span class="nft-summary">{{ summaryText }}</span>
        <input
          v-if="groups.length > 4"
          v-model="query"
          class="nft-search"
          type="search"
          placeholder="Search collections"
          aria-label="Search collections"
          autocomplete="off"
          spellcheck="false"
        />
      </div>
      <p v-if="!registryEnabled" class="hint">Names and pictures are not available on test networks. On-chain data is shown instead.</p>
      <p v-if="query && !filteredGroups.length" class="hint">No collections match “{{ query }}”.</p>

      <article v-for="group in filteredGroups" :key="group.category" class="nft-collection">
        <button type="button" class="nft-collection-head" :aria-expanded="!!expanded[group.category]" @click="toggle(group.category)">
          <span class="nft-collection-icon">
            <NftImage
              round
              :sources="imageUriCandidates(collections[group.category]?.iconUri)"
              :label="collectionName(group.category)"
              :seed="group.category"
              :pending="!collections[group.category]"
            />
          </span>
          <span class="nft-collection-main">
            <span class="nft-collection-name">{{ collectionName(group.category) }}</span>
            <span class="nft-collection-sub">
              <span class="nft-count">{{ group.holdings.length }} NFT{{ group.holdings.length === 1 ? '' : 's' }}</span>
              <span v-if="group.hasMinting" class="nft-pill cap-minting">Minting</span>
              <span v-if="collectionSymbol(group.category)" class="nft-symbol">{{ collectionSymbol(group.category) }}</span>
            </span>
          </span>
          <FontAwesomeIcon :icon="['fas', 'chevron-down']" :class="{ 'is-flipped': expanded[group.category] }" />
        </button>

        <div v-if="expanded[group.category]" class="nft-grid">
          <NftCard
            v-for="holding in visibleHoldings(group)"
            :key="holding.id"
            :holding="holding"
            :load="load"
            :fallback-image="collections[group.category]?.iconUri"
            @open="openNft"
          />
          <button v-if="group.holdings.length > (shown[group.category] ?? PAGE_SIZE)" type="button" class="nft-more" @click="showMore(group.category)">
            Show more ({{ group.holdings.length - (shown[group.category] ?? PAGE_SIZE) }} left)
          </button>
        </div>
      </article>
    </template>

    <!-- NFT details -->
    <div v-if="selected && detailCollection" class="sheet-overlay" @click.self="closeNft">
      <div class="sheet" role="dialog" aria-modal="true" :aria-label="detailName">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">{{ detailName }}</h2>
            <p class="sheet-sub">{{ detailCollection.name }}<template v-if="detailCollection.symbol"> · {{ detailCollection.symbol.replace(/^\$+/, '') }}</template></p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close" @click="closeNft">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body nft-detail-body">
          <div class="nft-detail-hero">
            <div class="nft-detail-art">
              <NftImage
                fit="contain"
                :sources="detailSources"
                :label="detailName"
                :seed="selected.category"
                :pending="selectedMetaLoading"
                :lazy="false"
                @resolved="detailImageUri = $event"
              />
            </div>
            <a v-if="detailImageUri?.startsWith('https://')" class="cex-link nft-open-image" :href="detailImageUri" target="_blank" rel="noopener noreferrer">
              Open full image <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" />
            </a>
          </div>

          <div class="nft-detail-overview">
            <div class="nft-tags">
              <span class="nft-pill" :class="`cap-${selected.capability}`">{{ CAPABILITY_INFO[selected.capability].label }}</span>
              <span v-if="attachedText" class="nft-pill cap-attached">Carries {{ attachedText }}</span>
              <span v-if="detailGroup" class="nft-pill cap-count">{{ detailGroup.holdings.length }} in this collection</span>
            </div>

            <div class="nft-cap" :class="`cap-${selected.capability}`">
              <FontAwesomeIcon :icon="['fas', selected.capability === 'minting' ? 'triangle-exclamation' : 'circle-info']" aria-hidden="true" />
              <span>
                <strong>{{ CAPABILITY_INFO[selected.capability].label }}</strong>
                <span>{{ CAPABILITY_INFO[selected.capability].hint }}</span>
              </span>
            </div>
          </div>

          <div class="nft-detail-actions">
            <button type="button" class="btn btn-primary btn-block" @click="sendSelectedNft">
              <FontAwesomeIcon :icon="['fas', 'paper-plane']" /> Send NFT
            </button>
          </div>

          <section v-if="selected.capability === 'minting'" class="nft-minter-card" aria-label="NFT minter">
            <div class="nft-minter-icon" aria-hidden="true">
              <FontAwesomeIcon :icon="['fas', 'cube']" />
            </div>
            <div class="nft-minter-copy">
              <span class="nft-minter-eyebrow">Minting authority detected</span>
              <h3>Minter</h3>
              <p v-if="mintingEnabled">This NFT can create a new immutable collectible. The minting authority is retained in your wallet.</p>
              <p v-else>Minting is off by default. Enable it here to create a new collectible with this authority.</p>
            </div>
            <button
              v-if="mintingEnabled"
              type="button"
              class="btn btn-primary btn-small nft-minter-action"
              @click="mintSelectedNft"
            >
              <FontAwesomeIcon :icon="['fas', 'plus']" /> Create NFT
            </button>
            <button
              v-else
              type="button"
              class="btn btn-ghost btn-small nft-minter-action"
              @click="enableMinter"
            >
              <FontAwesomeIcon :icon="['fas', 'shield-halved']" /> Enable minter
            </button>
          </section>

          <p v-if="selectedMetaLoading" class="nft-detail-note" role="status">Looking up NFT details…</p>
          <p v-if="selectedMeta?.description" class="nft-description nft-description-card">{{ selectedMeta.description }}</p>
          <p v-if="registryNote" class="nft-detail-note">{{ registryNote }}</p>

          <section v-if="selectedMeta?.attributes?.length" class="nft-section">
            <h3 class="nft-section-title">Attributes</h3>
            <dl class="card nft-attributes">
              <div v-for="attribute in selectedMeta.attributes" :key="attribute.label">
                <dt>{{ attribute.label }}</dt>
                <dd>{{ attribute.value }}</dd>
              </div>
            </dl>
          </section>

          <section class="nft-section">
            <h3 class="nft-section-title">On-chain details</h3>
            <dl class="card info-card nft-info-card">
              <div class="info-row">
                <dt class="info-label">Commitment</dt>
                <dd class="info-value nft-fact-value">
                  <template v-if="commitmentView?.byteLength">
                    <span class="nft-fact-content">
                      <code>{{ commitmentView.hex.length > 40 ? shortHash(commitmentView.hex) : commitmentView.hex }}</code>
                      <span v-if="commitmentView.text" class="nft-muted">{{ commitmentView.text }}</span>
                      <span class="nft-muted">{{ commitmentView.byteLength }} byte{{ commitmentView.byteLength === 1 ? '' : 's' }}</span>
                    </span>
                    <button type="button" class="mini-btn nft-copy-btn" aria-label="Copy commitment" title="Copy commitment" @click="copy(commitmentView.hex, 'Commitment')">
                      <FontAwesomeIcon :icon="['fas', 'copy']" />
                    </button>
                  </template>
                  <span v-else class="nft-muted">Empty</span>
                </dd>
              </div>
              <div v-if="attachedText" class="info-row">
                <dt class="info-label">Attached tokens</dt>
                <dd class="info-value">{{ attachedText }}</dd>
              </div>
              <div v-if="selected.satoshis > 0n" class="info-row">
                <dt class="info-label">BCH inside</dt>
                <dd class="info-value nft-fact-value">
                  <strong>{{ satsToBchText(selected.satoshis) }} {{ bchTicker ?? 'BCH' }}</strong>
                  <span class="nft-muted">Locked in output</span>
                </dd>
              </div>
              <div class="info-row">
                <dt class="info-label">Collection ID</dt>
                <dd class="info-value nft-fact-value">
                  <code :title="selected.category">{{ shortHash(selected.category) }}</code>
                  <button type="button" class="mini-btn nft-copy-btn" aria-label="Copy collection ID" title="Copy collection ID" @click="copy(selected.category, 'Collection ID')">
                    <FontAwesomeIcon :icon="['fas', 'copy']" />
                  </button>
                  <a v-if="tokenUrl" class="cex-link nft-inline-link" :href="tokenUrl(selected.category)" target="_blank" rel="noopener noreferrer">Explorer</a>
                </dd>
              </div>
              <div class="info-row">
                <dt class="info-label">UTXO</dt>
                <dd class="info-value nft-fact-value">
                  <a class="cex-link" :href="txUrl(selected.txid)" target="_blank" rel="noopener noreferrer">{{ selected.txid.slice(0, 8) }}…{{ selected.txid.slice(-6) }}:{{ selected.vout }}</a>
                  <button type="button" class="mini-btn nft-copy-btn" aria-label="Copy UTXO" title="Copy UTXO" @click="copy(selected.id, 'UTXO')">
                    <FontAwesomeIcon :icon="['fas', 'copy']" />
                  </button>
                </dd>
              </div>
            </dl>
          </section>

          <section class="nft-section">
            <h3 class="nft-section-title">About the collection</h3>
            <div class="card nft-collection-card">
              <div class="nft-collection-meta">
                <strong>{{ detailCollection.name }}</strong>
                <span v-if="detailCollection.symbol" class="nft-muted">{{ detailCollection.symbol.replace(/^\$+/, '') }}</span>
              </div>
              <p v-if="detailCollection.description" class="nft-description">{{ detailCollection.description }}</p>
              <div v-if="detailCollection.links.length" class="nft-links">
                <a v-for="link in detailCollection.links" :key="link.url" class="chip chip-accent" :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }}</a>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.collectibles {
  display: grid;
  gap: 10px;
}

.nft-collection {
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
  overflow: hidden;
}

.nft-collection-head {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.nft-collection-main {
  flex: 1 1 auto;
  display: grid;
  min-width: 0;
}

.nft-collection-name,
.nft-collection-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nft-collection-name {
  font-weight: 700;
}

.nft-collection-sub {
  color: var(--text-muted);
  font-size: 12px;
}

.is-flipped {
  transform: rotate(180deg);
}

.nft-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 0 10px 10px;
}

.nft-more {
  grid-column: 1 / -1;
  padding: 8px;
  border: 0;
  background: none;
  color: var(--accent-text);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.nft-detail-body {
  gap: 12px;
}

.nft-detail-hero {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.nft-detail-art {
  width: min(100%, 300px);
  aspect-ratio: 1;
  max-height: 300px;
  overflow: hidden;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
}

.nft-open-image {
  display: inline-flex;
  align-items: center;
  justify-self: end;
  gap: 6px;
  font-size: 12px;
}

.nft-detail-overview {
  display: grid;
  gap: 8px;
}

.nft-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.nft-cap {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--text);
  font-size: 12.5px;
}

.nft-cap > svg {
  margin-top: 2px;
  color: var(--accent-text);
}

.nft-cap > span {
  display: grid;
  gap: 3px;
}

.nft-cap strong {
  color: var(--accent-text);
}

.nft-cap.cap-minting {
  border-color: var(--border-soft);
  background: var(--warning-bg);
}

.nft-cap.cap-minting > svg,
.nft-cap.cap-minting strong {
  color: var(--warning);
}

.nft-detail-actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}

.nft-detail-actions .btn {
  min-width: 0;
  justify-content: center;
}

.nft-minter-card {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr);
  align-items: center;
  gap: 10px 12px;
  padding: 12px;
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  background: linear-gradient(135deg, var(--accent-soft), var(--surface));
  box-shadow: 0 0 18px var(--accent-glow);
}

.nft-minter-icon {
  display: grid;
  width: 42px;
  height: 42px;
  place-items: center;
  border: 1px solid var(--border);
  border-radius: 13px;
  background: var(--surface);
  color: var(--accent-text);
  font-size: 18px;
}

.nft-minter-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.nft-minter-copy h3,
.nft-minter-copy p {
  margin: 0;
}

.nft-minter-copy h3 {
  font-size: 16px;
  font-weight: 800;
}

.nft-minter-copy p {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.4;
}

.nft-minter-eyebrow {
  color: var(--accent-text);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.nft-minter-action {
  grid-column: 1 / -1;
  width: 100%;
}

.nft-detail-note {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text-muted);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

.nft-description {
  margin: 0;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.nft-description-card {
  padding: 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.nft-attributes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin: 0;
}

.nft-attributes div {
  padding: 6px 8px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
}

.nft-attributes dt {
  color: var(--text-muted);
  font-size: 11px;
}

.nft-attributes dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-weight: 700;
}

.nft-info-card {
  padding: 2px 0;
}

.nft-info-card .info-row {
  display: grid;
  grid-template-columns: minmax(72px, 0.65fr) minmax(0, 1.35fr);
  align-items: center;
  gap: 4px 8px;
  padding: 7px 12px;
}

.nft-info-card dd {
  margin: 0;
  min-width: 0;
}

.nft-fact-value {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 4px 6px;
  min-width: 0;
}

.nft-fact-content {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 2px 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.nft-fact-value code {
  overflow-wrap: anywhere;
  font-size: 12px;
}

.nft-info-card .nft-copy-btn {
  box-sizing: border-box;
  width: 30px;
  min-width: 30px;
  max-width: 30px;
  height: 30px;
  min-height: 30px;
  flex: 0 0 30px;
  align-self: center;
  padding: 0;
  border: 1px solid var(--border-soft);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-muted);
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.nft-info-card .nft-copy-btn:hover:not(:disabled) {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-text);
}

.nft-info-card .nft-copy-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.nft-muted {
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.2;
}

.nft-collection-card {
  display: grid;
  gap: 8px;
  padding: 12px;
}

.nft-collection-meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.nft-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.nft-summary {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-muted);
}

.nft-search {
  flex: 1 1 160px;
  min-width: 0;
  max-width: 260px;
  padding: 7px 12px;
  border: 1px solid var(--border-soft);
  border-radius: 999px;
  background: var(--field-bg);
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.nft-collection-icon {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--border);
}

.nft-collection-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.nft-symbol {
  color: var(--text-faint);
}

.nft-pill {
  justify-self: start;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  white-space: nowrap;
}

.nft-pill.cap-minting {
  background: var(--warning-bg);
  color: var(--warning);
}

.nft-pill.cap-attached {
  background: var(--success-bg);
  color: var(--success);
}

.nft-pill.cap-count {
  background: var(--surface-hover);
  color: var(--text-muted);
}

.nft-links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.nft-section {
  display: grid;
  gap: 8px;
}

.nft-section-title {
  margin: 0;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.nft-inline-link {
  font-size: 12px;
}

@media (max-width: 380px) {
  .nft-info-card .info-row {
    grid-template-columns: minmax(68px, 0.6fr) minmax(0, 1.4fr);
    padding-inline: 10px;
  }
}
</style>
