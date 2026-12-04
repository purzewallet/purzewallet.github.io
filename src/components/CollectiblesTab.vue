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

        <div class="sheet-body">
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
          <a v-if="detailImageUri && detailImageUri.startsWith('https://')" class="cex-link nft-open-image" :href="detailImageUri" target="_blank" rel="noopener noreferrer">Open full image</a>

          <div class="nft-tags">
            <span class="nft-pill" :class="`cap-${selected.capability}`">{{ CAPABILITY_INFO[selected.capability].label }}</span>
            <span v-if="attachedText" class="nft-pill cap-attached">Carries {{ attachedText }}</span>
            <span v-if="detailGroup" class="nft-pill cap-count">{{ detailGroup.holdings.length }} in this collection</span>
          </div>

          <div class="nft-cap" :class="`cap-${selected.capability}`">
            <strong>{{ CAPABILITY_INFO[selected.capability].label }}</strong>
            <span>{{ CAPABILITY_INFO[selected.capability].hint }}</span>
          </div>

          <p v-if="selectedMetaLoading" class="hint">Looking up details…</p>
          <p v-if="selectedMeta?.description" class="nft-description">{{ selectedMeta.description }}</p>
          <p v-if="registryNote" class="hint">{{ registryNote }}</p>

          <section v-if="selectedMeta?.attributes?.length" class="nft-section">
            <h3 class="nft-section-title">Attributes</h3>
            <dl class="nft-attributes">
              <div v-for="attribute in selectedMeta.attributes" :key="attribute.label">
                <dt>{{ attribute.label }}</dt>
                <dd>{{ attribute.value }}</dd>
              </div>
            </dl>
          </section>

          <section class="nft-section">
            <h3 class="nft-section-title">On-chain data</h3>
            <dl class="nft-facts">
              <dt>Commitment</dt>
              <dd>
                <template v-if="commitmentView?.byteLength">
                  <code>{{ commitmentView.hex.length > 40 ? shortHash(commitmentView.hex) : commitmentView.hex }}</code>
                  <span v-if="commitmentView.text" class="nft-muted"> “{{ commitmentView.text }}”</span>
                  <span class="nft-muted"> · {{ commitmentView.byteLength }} byte{{ commitmentView.byteLength === 1 ? '' : 's' }}</span>
                  <button type="button" class="link-btn" @click="copy(commitmentView.hex, 'Commitment')">Copy</button>
                </template>
                <span v-else class="nft-muted">None (empty)</span>
              </dd>
              <template v-if="attachedText">
                <dt>Attached tokens</dt>
                <dd>{{ attachedText }}</dd>
              </template>
              <template v-if="selected.satoshis > 0n">
                <dt>BCH inside</dt>
                <dd>{{ satsToBchText(selected.satoshis) }} {{ bchTicker ?? 'BCH' }} <span class="nft-muted">· locked in the NFT's output</span></dd>
              </template>
              <dt>Collection ID</dt>
              <dd>
                <code>{{ shortHash(selected.category) }}</code>
                <button type="button" class="link-btn" @click="copy(selected.category, 'Collection ID')">Copy</button>
                <a v-if="tokenUrl" class="cex-link nft-inline-link" :href="tokenUrl(selected.category)" target="_blank" rel="noopener noreferrer">Token explorer</a>
              </dd>
              <dt>UTXO</dt>
              <dd>
                <a class="cex-link" :href="txUrl(selected.txid)" target="_blank" rel="noopener noreferrer">{{ selected.txid.slice(0, 8) }}…{{ selected.txid.slice(-6) }}:{{ selected.vout }}</a>
                <button type="button" class="link-btn" @click="copy(selected.id, 'UTXO')">Copy</button>
              </dd>
            </dl>
          </section>

          <section v-if="detailCollection.description || detailCollection.links.length" class="nft-section">
            <h3 class="nft-section-title">About the collection</h3>
            <p v-if="detailCollection.description" class="nft-description">{{ detailCollection.description }}</p>
            <div v-if="detailCollection.links.length" class="nft-links">
              <a v-for="link in detailCollection.links" :key="link.url" class="chip chip-accent" :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }}</a>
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

.nft-cap {
  display: grid;
  gap: 2px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--text);
  font-size: 12.5px;
}

.nft-cap strong {
  color: var(--accent-text);
}

.nft-cap.cap-minting {
  background: var(--warning-bg);
}

.nft-cap.cap-minting strong {
  color: var(--warning);
}

.nft-description {
  margin: 0;
  white-space: pre-line;
  overflow-wrap: anywhere;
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

.nft-facts {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 8px 14px;
  margin: 0;
  font-size: 12.5px;
}

.nft-facts dt,
.nft-muted {
  color: var(--text-muted);
}

.nft-facts dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.nft-facts code {
  font-size: 12px;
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

.nft-detail-art {
  aspect-ratio: 1;
  max-height: 320px;
  width: 100%;
}

.nft-open-image {
  justify-self: end;
  font-size: 12px;
}

.nft-tags,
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
  margin-left: 8px;
  font-size: 12px;
}
</style>
