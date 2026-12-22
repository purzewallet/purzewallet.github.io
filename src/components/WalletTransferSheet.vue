<script setup lang="ts">
// Move BCH or CashTokens from one of your saved wallets to another without switching the active wallet.
// The sheet only collects the choices; opening the wallets, the locked-funds check and the broadcast all
// happen in the callbacks App.vue passes in, so the same safety rules apply as for a normal send.
import { computed, onMounted, ref, watch } from 'vue';
import AssetIcon from './AssetIcon.vue';
import UiSelect from './UiSelect.vue';
import { formatFixedDecimal, parseFixedDecimal } from '../lib/defi/limitOrderMath';
import { groupThousands } from '../lib/format/compactNumber';

export type TransferToken = {
  category: string;
  name: string;
  symbol?: string;
  decimals: number;
  iconUri?: string;
  /** Everything the wallet holds of this token. */
  balanceRaw: bigint;
  /** Part of it reserved by open limit orders and Auto Spot Grids. */
  lockedRaw: bigint;
};

export type TransferHoldings = {
  /** BCH in coins that carry no token. */
  pureBchSats: bigint;
  lockedBchSats: bigint;
  pureUtxoCount: number;
  tokens: TransferToken[];
  /** An order or grid of this wallet is broadcasting a trade right now. */
  busy: boolean;
};

export type TransferRequest = {
  from: string;
  to: string;
  toAddress: string;
} & (
  | { kind: 'bch'; sats: bigint; max: boolean }
  | { kind: 'token'; category: string; amount: bigint }
);

const BCH_DECIMALS = 8;
const DUST_SATS = 546n;
/** A token send also pays a small BCH output and the network fee out of the source wallet. */
const TOKEN_SEND_MIN_BCH_SATS = 1_500n;

const props = defineProps<{
  wallets: Array<{ name: string; type: string }>;
  initialFrom: string;
  bchTicker: string;
  loadHoldings: (walletName: string) => Promise<TransferHoldings>;
  resolveAddress: (walletName: string, tokenAware: boolean) => Promise<string>;
  transfer: (request: TransferRequest) => Promise<{ txId?: string }>;
  txUrl: (txid: string) => string;
}>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'done', payload: { from: string; to: string }): void;
}>();

const view = ref<'form' | 'confirm' | 'done'>('form');
const fromName = ref(props.wallets.some((w) => w.name === props.initialFrom) ? props.initialFrom : props.wallets[0]?.name ?? '');
const toName = ref('');
const assetKey = ref('bch');
const amountText = ref('');
const maxFilledText = ref<string | null>(null);

const holdings = ref<TransferHoldings | null>(null);
const isLoadingHoldings = ref(false);
const holdingsError = ref('');
let holdingsRequestId = 0;

const isReviewing = ref(false);
const isSending = ref(false);
const formError = ref('');
const sendError = ref('');
const toAddress = ref('');
const resultTxId = ref('');
const sentSummary = ref('');

const walletOptions = computed(() => props.wallets.map((w) => ({ value: w.name, label: `${w.name} (${w.type})` })));
const toOptions = computed(() => props.wallets.filter((w) => w.name !== fromName.value).map((w) => ({ value: w.name, label: `${w.name} (${w.type})` })));

const spendableTokens = computed(() => (holdings.value?.tokens ?? []).filter((token) => token.balanceRaw > 0n));
const selectedToken = computed(() => spendableTokens.value.find((token) => token.category === assetKey.value) ?? null);
const isBch = computed(() => assetKey.value === 'bch');
const decimals = computed(() => (isBch.value ? BCH_DECIMALS : selectedToken.value?.decimals ?? 0));
const assetLabel = computed(() => (isBch.value ? props.bchTicker : selectedToken.value?.symbol || selectedToken.value?.name || 'token'));

function display(raw: bigint, places: number): string {
  return groupThousands(formatFixedDecimal(raw, places));
}

function tokenLabel(token: TransferToken): string {
  return `${token.symbol || token.name} · ${display(token.balanceRaw > token.lockedRaw ? token.balanceRaw - token.lockedRaw : 0n, token.decimals)}`;
}

const assetOptions = computed(() => {
  const h = holdings.value;
  const bchFree = h ? (h.pureBchSats > h.lockedBchSats ? h.pureBchSats - h.lockedBchSats : 0n) : 0n;
  return [
    { value: 'bch', label: `${props.bchTicker} · ${display(bchFree, BCH_DECIMALS)}` },
    ...spendableTokens.value.map((token) => ({ value: token.category, label: tokenLabel(token) })),
  ];
});

const totalRaw = computed(() => (isBch.value ? holdings.value?.pureBchSats ?? 0n : selectedToken.value?.balanceRaw ?? 0n));
const lockedRaw = computed(() => (isBch.value ? holdings.value?.lockedBchSats ?? 0n : selectedToken.value?.lockedRaw ?? 0n));
const lockedShownRaw = computed(() => (lockedRaw.value < totalRaw.value ? lockedRaw.value : totalRaw.value));
const availableRaw = computed(() => (totalRaw.value > lockedRaw.value ? totalRaw.value - lockedRaw.value : 0n));

const parsedAmount = computed<{ raw: bigint | null; error: string }>(() => {
  const text = amountText.value.trim();
  if (!text) return { raw: null, error: '' };
  try {
    return { raw: parseFixedDecimal(text, decimals.value), error: '' };
  } catch (error) {
    return { raw: null, error: error instanceof Error ? error.message : 'Enter a valid amount' };
  }
});

const isMaxRequest = computed(() => isBch.value && maxFilledText.value !== null && amountText.value === maxFilledText.value);

const blocker = computed(() => {
  if (!fromName.value || !toName.value) return 'Choose two wallets';
  if (fromName.value === toName.value) return 'Choose two different wallets';
  if (isLoadingHoldings.value || !holdings.value) return 'Loading balances…';
  if (holdings.value.busy) return 'A trade is in progress';
  if (!isBch.value && !selectedToken.value) return 'Choose what to move';
  const { raw, error } = parsedAmount.value;
  if (error) return error;
  if (raw === null) return 'Enter an amount';
  if (raw > availableRaw.value) {
    return lockedRaw.value > 0n ? `Not enough unlocked ${assetLabel.value}` : `Not enough ${assetLabel.value}`;
  }
  if (isBch.value && raw < DUST_SATS) return `Minimum is ${formatFixedDecimal(DUST_SATS, BCH_DECIMALS)} ${props.bchTicker}`;
  if (!isBch.value) {
    const h = holdings.value;
    const freeBch = h.pureBchSats > h.lockedBchSats ? h.pureBchSats - h.lockedBchSats : 0n;
    if (freeBch < TOKEN_SEND_MIN_BCH_SATS) return `${fromName.value} needs a little ${props.bchTicker} for the fee`;
  }
  return '';
});

function feeEstimateSats(): bigint {
  const inputs = Math.max(1, holdings.value?.pureUtxoCount ?? 1);
  return BigInt(10 + 148 * inputs + 68 + 20);
}

function setMax() {
  if (!holdings.value) return;
  if (isBch.value) {
    // Leaves room for the network fee, which is paid out of what is sent.
    const free = availableRaw.value - feeEstimateSats();
    amountText.value = free > 0n ? formatFixedDecimal(free, BCH_DECIMALS) : '';
    maxFilledText.value = amountText.value;
  } else {
    amountText.value = availableRaw.value > 0n ? formatFixedDecimal(availableRaw.value, decimals.value) : '';
    maxFilledText.value = null;
  }
}

async function loadFromHoldings() {
  const requestId = ++holdingsRequestId;
  const name = fromName.value;
  holdings.value = null;
  holdingsError.value = '';
  if (!name) return;
  isLoadingHoldings.value = true;
  try {
    const result = await props.loadHoldings(name);
    if (requestId !== holdingsRequestId) return;
    holdings.value = result;
  } catch (error) {
    if (requestId !== holdingsRequestId) return;
    holdingsError.value = error instanceof Error ? error.message : 'Could not load this wallet';
  } finally {
    if (requestId === holdingsRequestId) isLoadingHoldings.value = false;
  }
}

function ensureDestination() {
  if (toName.value && toName.value !== fromName.value && props.wallets.some((w) => w.name === toName.value)) return;
  toName.value = props.wallets.find((w) => w.name !== fromName.value)?.name ?? '';
}

function onFromChange(value: string) {
  if (isSending.value) return;
  fromName.value = value;
  assetKey.value = 'bch';
  amountText.value = '';
  maxFilledText.value = null;
  formError.value = '';
  ensureDestination();
  void loadFromHoldings();
}

function onToChange(value: string) {
  toName.value = value;
  formError.value = '';
}

function onAssetChange(value: string) {
  assetKey.value = value;
  amountText.value = '';
  maxFilledText.value = null;
  formError.value = '';
}

function flipWallets() {
  if (!toName.value || isSending.value) return;
  const nextFrom = toName.value;
  const nextTo = fromName.value;
  toName.value = nextTo;
  onFromChange(nextFrom);
  toName.value = nextTo;
}

async function review() {
  if (blocker.value || isReviewing.value) return;
  formError.value = '';
  isReviewing.value = true;
  try {
    toAddress.value = await props.resolveAddress(toName.value, !isBch.value);
    if (!toAddress.value) throw new Error(`Could not read an address for ${toName.value}`);
    view.value = 'confirm';
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Could not read the destination wallet';
  } finally {
    isReviewing.value = false;
  }
}

function buildRequest(): TransferRequest | null {
  const raw = parsedAmount.value.raw;
  if (raw === null) return null;
  const base = { from: fromName.value, to: toName.value, toAddress: toAddress.value };
  return isBch.value
    ? { ...base, kind: 'bch', sats: raw, max: isMaxRequest.value }
    : { ...base, kind: 'token', category: assetKey.value, amount: raw };
}

async function confirmTransfer() {
  const request = buildRequest();
  if (!request || isSending.value) return;
  sendError.value = '';
  isSending.value = true;
  try {
    const { txId } = await props.transfer(request);
    resultTxId.value = txId ?? '';
    sentSummary.value = `${groupThousands(amountText.value.trim())} ${assetLabel.value} from ${request.from} to ${request.to}`;
    view.value = 'done';
    emit('done', { from: request.from, to: request.to });
  } catch (error) {
    sendError.value = error instanceof Error ? error.message : 'The transfer failed';
  } finally {
    isSending.value = false;
  }
}

function backToForm() {
  if (isSending.value) return;
  sendError.value = '';
  view.value = 'form';
}

function transferMore() {
  amountText.value = '';
  maxFilledText.value = null;
  sendError.value = '';
  resultTxId.value = '';
  view.value = 'form';
  void loadFromHoldings();
}

function requestClose() {
  if (isSending.value) return;
  emit('close');
}

function shortAddress(address: string): string {
  const bare = address.includes(':') ? address.split(':')[1] : address;
  return bare.length > 20 ? `${bare.slice(0, 8)}…${bare.slice(-6)}` : bare;
}

watch(() => props.wallets.map((w) => w.name).join('|'), () => {
  if (!props.wallets.some((w) => w.name === fromName.value)) onFromChange(props.wallets[0]?.name ?? '');
  else ensureDestination();
});

onMounted(() => {
  ensureDestination();
  void loadFromHoldings();
});
</script>

<template>
  <div class="sheet-overlay" @click.self="requestClose">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Transfer between wallets">
      <div class="sheet-head">
        <div>
          <h2 class="sheet-title">Transfer between wallets</h2>
          <p class="sheet-sub">Move funds between your own wallets. Your active wallet stays selected.</p>
        </div>
        <button type="button" class="sheet-close" aria-label="Close transfer" :disabled="isSending" @click="requestClose">
          <FontAwesomeIcon :icon="['fas', 'xmark']" />
        </button>
      </div>

      <div class="sheet-body">
        <!-- Form -->
        <template v-if="view === 'form'">
          <p v-if="wallets.length < 2" class="hint">Add a second wallet to transfer between wallets.</p>
          <template v-else>
            <div class="field">
              <label for="xfer-from">From</label>
              <UiSelect class="compact-select" id="xfer-from" :model-value="fromName" :options="walletOptions" @update:modelValue="onFromChange" />
            </div>
            <div class="xfer-flip">
              <button type="button" class="mini-btn" aria-label="Swap the two wallets" title="Swap the two wallets" :disabled="!toName || isSending" @click="flipWallets">
                <FontAwesomeIcon :icon="['fas', 'arrow-right-arrow-left']" />
              </button>
            </div>
            <div class="field">
              <label for="xfer-to">To</label>
              <UiSelect class="compact-select" id="xfer-to" :model-value="toName" :options="toOptions" @update:modelValue="onToChange" />
            </div>

            <p v-if="holdingsError" class="hint xfer-warn" role="alert">
              {{ holdingsError }}
              <button type="button" class="link-btn" @click="loadFromHoldings">Retry</button>
            </p>
            <p v-else-if="isLoadingHoldings" class="hint" role="status">Loading {{ fromName }}…</p>

            <template v-else-if="holdings">
              <div class="field">
                <label for="xfer-asset">What to move</label>
                <UiSelect class="compact-select" id="xfer-asset" :model-value="assetKey" :options="assetOptions" @update:modelValue="onAssetChange" />
              </div>

              <div class="xfer-box">
                <div class="xfer-row">
                  <label class="xfer-muted" for="xfer-amount">Amount</label>
                  <span class="xfer-muted">
                    Available {{ display(availableRaw, decimals) }}
                    <button type="button" class="link-btn" @click="setMax">Max</button>
                  </span>
                </div>
                <div class="xfer-amount-row">
                  <input id="xfer-amount" v-model="amountText" type="text" inputmode="decimal" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="0" />
                  <span class="xfer-unit">
                    <AssetIcon v-if="selectedToken" :uri="selectedToken.iconUri" :alt="`${selectedToken.name} icon`" :visible="true" />
                    {{ assetLabel }}
                  </span>
                </div>
                <p v-if="lockedShownRaw > 0n" class="xfer-muted">
                  <FontAwesomeIcon :icon="['fas', 'lock']" /> {{ display(lockedShownRaw, decimals) }} {{ assetLabel }} is locked in {{ fromName }}'s orders &amp; grids and can't be moved.
                </p>
              </div>

              <p v-if="holdings.busy" class="hint xfer-warn" role="alert">{{ fromName }} has an order or grid trading right now. Try again in a moment.</p>
              <p v-if="formError" class="hint xfer-warn" role="alert">{{ formError }}</p>

              <button type="button" class="btn btn-primary" :disabled="!!blocker || isReviewing" @click="review">
                {{ isReviewing ? 'Checking…' : (blocker || 'Review transfer') }}
              </button>
              <p class="hint">Transfers are sent to the first address of the receiving wallet. NFTs can be sent from the normal Send screen.</p>
            </template>
          </template>
        </template>

        <!-- Confirm -->
        <template v-else-if="view === 'confirm'">
          <div class="xfer-box">
            <div class="xfer-row"><span class="xfer-muted">From</span><strong>{{ fromName }}</strong></div>
            <div class="xfer-row"><span class="xfer-muted">To</span><strong>{{ toName }}</strong></div>
            <div class="xfer-row"><span class="xfer-muted">Amount</span><strong>{{ groupThousands(amountText.trim()) }} {{ assetLabel }}</strong></div>
            <div class="xfer-row"><span class="xfer-muted">To address</span><span class="xfer-address">{{ shortAddress(toAddress) }}</span></div>
          </div>
          <p class="hint">
            <template v-if="isMaxRequest">Everything spendable is sent, and the network fee comes out of that amount.</template>
            <template v-else>The network fee is paid from {{ fromName }}'s {{ bchTicker }}.</template>
            This can't be undone.
          </p>
          <p v-if="isSending" class="hint" role="status">Broadcasting…</p>
          <p v-if="sendError" class="hint xfer-warn" role="alert">{{ sendError }}</p>
          <div class="xfer-actions">
            <button type="button" class="btn btn-ghost" :disabled="isSending" @click="backToForm">Back</button>
            <button type="button" class="btn btn-primary" :disabled="isSending" @click="confirmTransfer">{{ isSending ? 'Sending…' : 'Confirm transfer' }}</button>
          </div>
        </template>

        <!-- Done -->
        <template v-else>
          <div class="xfer-box">
            <p><FontAwesomeIcon :icon="['fas', 'check']" /> Sent {{ sentSummary }}.</p>
            <p v-if="resultTxId" class="xfer-muted">
              <a class="cex-link" :href="txUrl(resultTxId)" target="_blank" rel="noopener noreferrer">{{ resultTxId.slice(0, 8) }}…{{ resultTxId.slice(-6) }}</a>
            </p>
          </div>
          <p class="hint">Balances update in a few seconds, once the transaction is seen on the network.</p>
          <div class="xfer-actions">
            <button type="button" class="btn btn-ghost" @click="transferMore">Transfer more</button>
            <button type="button" class="btn btn-primary" @click="requestClose">Done</button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.xfer-box {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
}

.xfer-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
}

.xfer-muted {
  color: var(--text-muted);
  font-size: 0.85rem;
}

.xfer-warn {
  color: var(--danger, #e5636b);
}

.xfer-flip {
  display: flex;
  justify-content: center;
  margin: -4px 0;
}

.xfer-amount-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.xfer-amount-row input {
  flex: 1;
  min-width: 0;
  font-size: 1.3rem;
}

.xfer-unit {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}

.xfer-address {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.85rem;
}

.xfer-actions {
  display: flex;
  gap: 10px;
}

.xfer-actions .btn {
  flex: 1;
}
</style>
