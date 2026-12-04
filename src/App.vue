<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { BaseWallet, Config, DefaultProvider, HDWallet, NetworkType, TestNetHDWallet, TestNetWallet, TokenMintRequest, TokenSendRequest, UnitEnum, Wallet, convert } from 'mainnet-js';
import { IndexedDBProvider } from '@mainnet-cash/indexeddb-storage';
import type { IWalletKit, WalletKitTypes } from '@reown/walletkit';
import { base58AddressToLockingBytecode, binToHex, cashAddressToLockingBytecode, decodeTransaction, encodeLockingBytecodeP2pkh, hexToBin, lockingBytecodeToCashAddress, secp256k1, sha256 } from '@bitauth/libauth';
import type { WcSignMessageRequest, WcSignTransactionRequest } from '@bch-wc2/interfaces';
import { buildOwnAccountIndexScanCandidates, DERIVATION_PATHS, DERIVATION_SCAN_CANDIDATES, type DerivationPathType, OWN_ACCOUNT_INDEX_GAP_LIMIT, parseDerivationPath, resolveDerivationPaths } from './lib/derivation';
import UiSelect from './components/UiSelect.vue';
import InfoHint from './components/InfoHint.vue';
import PriceDisplayBar from './components/PriceDisplayBar.vue';
import HistoryClearBar, { type HistoryClearScope } from './components/HistoryClearBar.vue';
import { ADDRESS_PLACEHOLDER, CUSTOM_EXPLORER_STORAGE_KEY, DEFAULT_EXPLORER_ID, EXPLORER_STORAGE_KEY, EXPLORERS, TX_PLACEHOLDER, explorerAddressUrl, explorerTxUrl, isExplorerId, isValidExplorerTemplate, readCustomExplorer, readSavedExplorerId, saveCustomExplorer, saveExplorerId, type CustomExplorer, type ExplorerId } from './lib/explorers';
import DerivationPicker, { type DerivationChoice } from './components/DerivationPicker.vue';
import AssetIcon from './components/AssetIcon.vue';
import ScanFundsCard from './components/ScanFundsCard.vue';
import SwapSheet, { type SwapToken } from './components/SwapSheet.vue';
import { createNftMetadataLoader, nftHoldingsFromUtxos, type NftHolding } from './lib/nft/nftUtils';
import {
  fungibleTotalsFromUtxos,
  formatNftGroups,
  isMempoolConflictMessage,
  nftGroupsHaveMinting,
  nftSendSpec,
  orderNftsForSweep,
  summarizeNftsByCategory,
  sweepFeeTopUp,
  tallyMovedNft,
  totalNftCount,
  type MovedNftGroup,
  type ScanNftCategorySummary,
} from './lib/nft/nftSweep';
import { fetchPoolSpotPriceText } from './lib/defi/cauldronSpotPrice';
import { compactDecimalText, formatCompactTokenAmount, formatCompactUsdPrice, formatPriceDecimalText, type PriceDecimals } from './lib/format/compactNumber';
import type { CauldronRow } from './components/CauldronTab.vue';
import { useCauldron, type CauldronContext } from './composables/useCauldron';
import { cauldronChainPublicKeyHashes, fetchCauldronPools, positionValueSats, publicKeyHashFromAddress, totalValueSats, type CauldronUtxo } from './lib/defi/cauldronPools';
import { formatFixedDecimal, isLimitPriceTriggered, isTradeWithinLimit, LIMIT_PRICE_DECIMALS, LIMIT_PRICE_SCALE, limitOrderMarketRelation, limitPriceFromMarketOffset, marketPriceBchScaledFromSatsPerUnit, maxSpendAtLimitSats, parseFixedDecimal, type LimitOrder, type LimitOrderSide } from './lib/defi/limitOrderMath';
import { CAULDRON_TOKEN_LIST_BROWSE_LIMIT, fetchCauldronTokenMarket, fetchCauldronTokens, fetchCauldronTokensByIds, isCauldronTokenId, type CauldronListedToken, type CauldronTokenMarket } from './lib/defi/cauldronTokenList';
import { autoSpotGridCanStopAndSell, autoSpotGridExitLabel, autoSpotGridHoldingAmountRaw, autoSpotGridExitReason, autoSpotGridPendingTriggers, autoSpotGridRangeState, planAutoSpotGrid, AUTO_GRID_DEFAULT_INTERVALS, AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT, AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT, calculateAutoSpotGridPnlSats, calculateGridLevels, GRID_PRICE_DECIMALS, LEGACY_GRID_PRICE_DECIMALS, gridPriceBchScaledFromUsd, marketPriceUsdScaledFromSatsPerUnit, satsToUsdCents, suggestAutoSpotGridPriceRange, tokenAmountForBchBudgetSats, usdCentsToSats, type AutoSpotGrid, type AutoSpotGridExitReason, type AutoSpotGridLot, type AutoSpotGridTrade } from './lib/defi/autoSpotGrid';
import { useNostrVault } from './composables/useNostrVault';
import { checkImportCandidate, duplicateToast, readExistingFingerprints, samePathWarning, type ImportCandidate } from './lib/duplicateWallet';
import { normalizeMnemonic, normalizePrivateKey, parseWalletId, splitPath } from './lib/walletIdentity';
import type { AllocationEntry } from './components/WalletAllocationChart.vue';
import type { ConnectProtocol } from './components/wizardconnect/WizardConnectConnect.vue';

// Loaded on demand: each of these only renders after the person opens that tab, chart or dialog,
// so their code stays out of the first download (important on mobile data).
const CauldronTab = defineAsyncComponent(() => import('./components/CauldronTab.vue'));
const CollectiblesTab = defineAsyncComponent(() => import('./components/CollectiblesTab.vue'));
const WalletAllocationChart = defineAsyncComponent(() => import('./components/WalletAllocationChart.vue'));
const WizardConnectConnect = defineAsyncComponent(() => import('./components/wizardconnect/WizardConnectConnect.vue'));
const WizardConnectConnectDialog = defineAsyncComponent(() => import('./components/wizardconnect/WizardConnectConnectDialog.vue'));
const WizardConnectSessionRequestDialog = defineAsyncComponent(() => import('./components/wizardconnect/WizardConnectSessionRequestDialog.vue'));
const WizardConnectSessions = defineAsyncComponent(() => import('./components/wizardconnect/WizardConnectSessions.vue'));
const WizardConnectHelp = defineAsyncComponent(() => import('./components/wizardconnect/WizardConnectHelp.vue'));
import { createWizardConnectStore } from './stores/wizardconnectStore';
import { MAX_WALLET_NAME_LENGTH, copyWalletToName, validateWalletName } from './lib/walletVaultStorage';
import { looksLikeWizardUri, normalizeWizardUri } from './lib/wizardconnect/uri';

type WalletKind = 'single' | 'hd';
type SessionMap = Record<string, {
  peerName: string;
  peerUrl?: string;
  peerIcon?: string;
  accounts: string[];
}>;

type ManagedWallet = {
  name: string;
  type: WalletKind;
  source?: 'created' | 'imported';
};

type WalletBalanceEntry = {
  sats: bigint;
  loading: boolean;
  error?: string;
};

type ActiveWallet = Wallet | HDWallet | TestNetWallet | TestNetHDWallet;

type TokenSummary = {
  category: string;
  displayName: string;
  decimals: number;
  symbol?: string;
  iconUri?: string;
  fungibleAmount: bigint;
};

type TokenMetadata = {
  name: string;
  symbol?: string;
  decimals: number;
  iconUri?: string;
};

type ScanTokenBalance = {
  category: string;
  displayName: string;
  symbol?: string;
  decimals: number;
  amount: bigint;
};

type ScanNftGroup = ScanNftCategorySummary & { displayName: string; symbol?: string };

type DerivationScanResult = {
  label: string;
  parent: string;
  full: string;
  chain: number;
  index: number;
  switchable: boolean;
  address: string;
  balanceSats: bigint;
  tokenBalances: ScanTokenBalance[];
  /** Every NFT found on this path (one entry per NFT UTXO). */
  nfts: NftHolding[];
  /** The same NFTs summarised per collection, with names, for display. */
  nftGroups: ScanNftGroup[];
  error?: string;
};

type ConsolidationResult = {
  label: string;
  address: string;
  movedSats: bigint;
  movedTokens: { category: string; amount: bigint; symbol?: string; displayName: string; decimals: number }[];
  movedNfts: MovedNftGroup[];
  skipped?: string;
  error?: string;
};

type UsdRateCache = {
  rate: number;
  updatedAt: number;
  /** 24h % change for BCH/USD when the price source provides it. */
  change24h?: number | null;
};

type FiatRateCache = {
  rates: Record<string, number>;
  updatedAt: number;
};

type ManageWalletDetails = {
  name: string;
  type: WalletKind;
  source?: 'created' | 'imported';
  isActive: boolean;
  address?: string;
  tokenAddress?: string;
  derivation?: string;
  /** Single-address wallet that has a recovery phrase, so it can be converted to HD. */
  canConvertToHd?: boolean;
  error?: string;
};

type SelectOption = {
  value: string;
  label: string;
};

type PendingWcRequest = {
  topic: string;
  id: number;
  method: string;
  peerName: string;
  event: WalletKitTypes.SessionRequest;
};

type PendingWcConnectionProposal = {
  id: number;
  appName: string;
  appUrl?: string;
  appIcon?: string;
};

type NotificationSettingKey = 'sendFunds' | 'receiveFunds' | 'walletConnectApproval' | 'tradingActivity';

type NotificationItem = {
  id: string;
  label: string;
  icon: string;
  settingKey: NotificationSettingKey;
};

type NotificationEventItem = {
  id: string;
  type: NotificationSettingKey;
  label: string;
  icon: string;
  message: string;
  createdAt: number;
  read: boolean;
};

type TokenHistoryItem = {
  hash: string;
  timestamp?: number;
  blockHeight: number;
  valueChange: number;
  tokenAmountChanges: {
    category: string;
    amount: bigint;
    nftAmount: bigint;
  }[];
};

type TokenSendHistoryRow = {
  hash: string;
  timestamp?: number;
  blockHeight: number;
  amount: bigint;
  direction: 'sent' | 'received';
};

type BchSendHistoryRow = {
  hash: string;
  timestamp?: number;
  blockHeight: number;
  amountSats: bigint;
  direction: 'sent' | 'received';
};

type AssetItem = {
  key: string;
  kind: 'bch' | 'token';
  displayName: string;
  symbol?: string;
  iconUri?: string;
  usdValueText: string;
  cauldronPriceText: string;
  amountText: string;
  canSend: boolean;
  category?: string;
  decimals?: number;
  fungibleAmount?: bigint;
};

// The wallet has three main screens (Dashboard, Token Detail, Settings). Everything
// else - send, receive, wallet list, etc. - is a bottom sheet layered on top of them.
type AppScreen = 'dashboard' | 'token' | 'orders' | 'settings';
type OverlayScreen = 'none' | 'wallet-list' | 'token-list' | 'send-asset' | 'mint-nft' | 'swap' | 'limit-order' | 'orders-picker' | 'manage-wallet' | 'create-import' | 'about' | 'receive' | 'notifications' | 'allocation-chart' | 'activity';

type WcSessionView = {
  topic: string;
  peerName: string;
  peerUrl?: string;
  peerIcon?: string;
  host: string;
  /** First account the session is bound to, without the "bch:" namespace prefix. */
  address: string;
  /** True when the session's account is exactly the address selected on the Dashboard. */
  inSync: boolean;
  isCauldron: boolean;
};

type ActivityRow = {
  key: string;
  hash: string;
  direction: 'sent' | 'received';
  amountText: string;
  timeText: string;
};

const WALLETCONNECT_PROJECT_ID = '3fd234b8e2cd0e1da4bc08a0011bbf64';
const TOKEN_NAME_CACHE_STORAGE_KEY = 'slim.tokenNameCache.v2';
const USD_RATE_CACHE_STORAGE_KEY = 'slim.usdRateCache.v1';
const FIAT_RATE_CACHE_STORAGE_KEY = 'slim.fiatRateCache.v1';
const FIAT_CURRENCY_STORAGE_KEY = 'slim.fiatCurrency.v1';
const HIDDEN_TOKEN_CATEGORIES_STORAGE_KEY = 'slim.hiddenTokenCategories.v1';
const COINPAPRIKA_BCH_TICKER_URL = 'https://api.coinpaprika.com/v1/tickers/bch-bitcoin-cash';
const FAVORITE_TOKEN_CATEGORIES_STORAGE_KEY = 'slim.favoriteTokenCategories.v1';
const NOTIFICATION_SETTINGS_STORAGE_KEY = 'slim.notificationSettings.v1';
const NOTIFICATION_EVENTS_STORAGE_KEY = 'slim.notificationEvents.v1';
const IPFS_GATEWAY = 'https://dweb.link/ipfs/';
const IPFS_GATEWAYS_LIST = [
  'https://dweb.link/ipfs/',
  'https://ipfs.io/ipfs/',
  'https://cloudflare-ipfs.com/ipfs/',
  'https://gateway.pinata.cloud/ipfs/',
];
const BCH_ICON_URI = 'https://bitcoincash.org/img/green/bitcoin-cash-circle.svg';
const MAX_TOKEN_NAME_CACHE_ENTRIES = 350;
const SUPPORTED_FIAT_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'CNY', 'INR', 'PHP'];
const DEFAULT_FIAT_CURRENCY = 'USD';
// Grids and limit orders convert USD <-> BCH with this rate, so a stale rate shows up as a price that
// does not match Cauldron. Keep it fresh (a few small requests a minute while Purze is open).
const USD_RATE_CACHE_TTL_DESKTOP_MS = 45 * 1000;
const USD_RATE_CACHE_TTL_MOBILE_MS = 60 * 1000;
const USD_FIAT_RATE_API_KEY = 'bec0eef0773f6adde5c947ba';
const USD_FIAT_RATE_API_URL = `https://v6.exchangerate-api.com/v6/${USD_FIAT_RATE_API_KEY}/latest/USD`;
const USD_FIAT_RATE_FALLBACK_URL = `https://api.exchangerate.host/latest?base=USD&symbols=${SUPPORTED_FIAT_CURRENCIES.join(',')}`;
const TOKEN_EXPLORER_BASE_URL = 'https://tokenexplorer.cash/?tokenId=';
const LIMIT_ORDERS_STORAGE_KEY = 'purze.limitOrders.v1';
const AUTO_SPOT_GRIDS_STORAGE_KEY = 'purze.autoSpotGrids.v1';
const LIMIT_ORDER_CHECK_INTERVAL_MS = 15_000;
const LIMIT_ORDER_RECHECK_AFTER_FILL_MS = 5_000;
const LIMIT_ORDER_REFERENCE_REFRESH_INTERVAL_MS = 60_000;
const AUTO_GRID_ENTRY_SLIPPAGE_BPS = 200n;
// Grid level trades fire when the pools' reserve price crosses a level, but they fill at the average price
// after the pools' ~0.3% fee. Without room for that, a trade waits and the price often drifts back first.
const AUTO_GRID_TRADE_SLIPPAGE_BPS = 50n;
// While a grid trade is waiting for the quote to clear its limit, look again soon instead of after a full interval.
const LIMIT_ORDER_PENDING_RECHECK_MS = 5_000;
const AUTO_GRID_EXIT_SLIPPAGE_BPS = 200n;
const AUTO_GRID_INITIAL_FEE_BUFFER_SATS = 10_000n;
const THEME_STORAGE_KEY = 'slim.theme.v1';
const CAULDRON_URL = 'https://app.cauldron.quest';
const CASH_TOKEN_BURN_ADDRESS = 'bitcoincash:r0lxr93av56s6ja253zmg6tjgwclfryeardw6v427e74uv6nfkrlc2s5qtune';
const SHOW_CAULDRON_TAB_STORAGE_KEY = 'slim.showCauldronTab.v1';
const CAULDRON_DISCLAIMER_STORAGE_KEY = 'slim.cauldronDisclaimerSeen.v1';
const CAULDRON_HOST = 'app.cauldron.quest';
const NETWORK_STORAGE_KEY = 'slim.network.v1';
const SETTINGS_OPEN_STORAGE_KEY = 'slim.settingsOpen.v1';
const SHOW_NOSTR_BACKUP_STORAGE_KEY = 'slim.showNostrBackup.v1';
const SCAN_DETECT_ONLY_STORAGE_KEY = 'slim.scanDetectOnly.v1';
const NFT_MINTING_STORAGE_KEY = 'slim.nftMintingEnabled.v1';
const FONT_PREFERENCE_STORAGE_KEY = 'slim.fontPreference.v1';
// Cauldron (Riften Labs) indexer: GET /price/<category>/current -> { price } in sats per SMALLEST
// token unit, taken from the token's BCH liquidity pool. Mainnet only. Used to value tokens in USD.
const CAULDRON_INDEXER_URL = 'https://indexer.riften.net/cauldron';
const TOKEN_PRICE_TTL_MS = 5 * 60 * 1000;
// Chipnet is BCH's testnet that carries the latest upgrades (CashTokens etc.). It is the network
// mainnet-js's TestNetWallet / TestNetHDWallet classes talk to.
const CHIPNET_EXPLORER_BASE_URL = 'https://chipnet.imaginary.cash';
const CHIPNET_FAUCET_URL = 'https://tbch.googol.cash/';
const PURZE_DONATION_BCH_ADDRESS = 'bitcoincash:qzpqd03t44jxhurupha9s2px0pv0ztpgcgardzcfkm';

type NetworkMode = 'mainnet' | 'chipnet';

const walletConnectRuntime = globalThis as typeof globalThis & {
  __purzeWalletConnectCore?: unknown;
  __purzeWalletConnectInitPromise?: Promise<IWalletKit>;
};

const status = ref('Ready');
const toastMessage = ref('');
const toastVisible = ref(false);
let toastTimer: ReturnType<typeof setTimeout> | null = null;
const wallets = ref<ManagedWallet[]>([]);
const walletBalances = ref<Record<string, WalletBalanceEntry>>({});
const walletNfts = ref<Record<string, boolean>>({});
const activeWalletName = ref('');
const activeWalletType = ref<WalletKind>('single');
const activeWallet = ref<ActiveWallet | null>(null);

const newWalletName = ref('');
const mode = ref<'create' | 'import'>('create');
const importSourceType = ref<'seed' | 'wif'>('seed');
const importSeed = ref('');
const importWif = ref('');
const importWalletType = ref<WalletKind>('single');
const derivationPathType = ref<DerivationPathType>('standard');
const customDerivationPath = ref('');
const showSeedPhrase = ref(false);
const derivationScanResults = ref<DerivationScanResult[]>([]);
const isScanningDerivations = ref(false);
const derivationScanMessage = ref('');
const derivationUpdateType = ref<DerivationPathType>('standard');
const customDerivationPathUpdate = ref('');
const isUpdatingDerivation = ref(false);
const activeWalletScanResults = ref<DerivationScanResult[]>([]);
const isScanningActiveWalletDerivations = ref(false);
const activeWalletScanMessage = ref('');
const isConsolidating = ref(false);
const consolidationMessage = ref('');
const consolidationResults = ref<ConsolidationResult[]>([]);
const showConsolidateConfirm = ref(false);
const showEmptyScanPaths = ref(false);
const actionSheetWalletName = ref<string | null>(null);
const manageWalletDetails = ref<ManageWalletDetails | null>(null);
const loadingManageWalletDetails = ref(false);
const manageModalMode = ref<'overview' | 'derivation' | 'backup'>('overview');
const APP_VERSION = __APP_VERSION__;
const showAdvancedDerivation = ref(false);
const renameInput = ref('');
const isRenamingWallet = ref(false);
const renameError = ref('');
const activeOverlayScreen = ref<OverlayScreen>('none');
const receiveAddressType = ref<'bch' | 'token'>('bch');
const receiveQrDataUrl = ref('');
const isGeneratingReceiveQr = ref(false);
const donationModalVisible = ref(false);
const donationAddressType = ref<'bch' | 'token'>('bch');
const donationQrDataUrl = ref('');
const isGeneratingDonationQr = ref(false);
const managerMode = ref<'none' | 'backup' | 'derivation'>('none');

// --- Redesign state: screens, theme, dashboard QR, WalletConnect review ---
const activeScreen = ref<AppScreen>('dashboard');
const theme = ref<'dark' | 'light'>('dark');
const fontPreference = ref<'manrope' | 'system'>('manrope');
const derivationPanelOpen = ref(false);
const dashboardQrType = ref<'bch' | 'token'>('bch');
const dashboardQrDataUrl = ref('');
const detailAssetKey = ref<string | null>(null);
const detailTab = ref<'transactions' | 'info'>('transactions');
const showAllDashboardAssets = ref(false);
const wcReviewOpen = ref(false);
const isResyncingWc = ref(false);
// What the address shared with dApps actually holds (a dApp can only see this one address).
type ExposedFunds = { address: string; sats: bigint; tokenCategories: number };
const exposedFunds = ref<ExposedFunds | null>(null);
const isCheckingExposedFunds = ref(false);
const exposedFundsError = ref('');
const bchChange24h = ref<number | null>(null);
const backupSectionEl = ref<HTMLElement | null>(null);
const derivationSectionEl = ref<HTMLElement | null>(null);

// --- Optional Nostr encrypted backup / restore -------------------------------------------
// All logic lives in src/composables/useNostrVault.ts and src/lib/*. The wallet keeps working
// exactly as before without it; it only reads the existing wallet storage (to back up) and
// writes through the same replaceNamed() + wallet-list calls as the import flow (to restore).
async function commitRestoredWallets(list: ManagedWallet[], nextActive: string | null) {
  wallets.value = list;
  walletBalances.value = {};
  saveWallets();
  if (!nextActive) return;
  try {
    await loadActiveWallet(nextActive);
  } catch {
    status.value = 'Wallets restored, but the selected wallet could not be loaded. Reload the page.';
  }
}

const {
  formatNostrDate,
  nostrOpen,
  nostrFlow,
  nostrStep,
  nostrBusy,
  nostrError,
  nostrNsecInput,
  nostrPassphraseInput,
  nostrPassphraseConfirm,
  nostrShowNsec,
  nostrShowPassphrase,
  nostrIdentity,
  nostrRelayNote,
  nostrExisting,
  nostrRestoreItems,
  nostrConflict,
  nostrConfirmChecked,
  nostrConfirmText,
  nostrResult,
  nostrSelectedCount,
  nostrAllSelected,
  nostrNeedsPassphraseConfirm,
  nostrReplaceLocalConfirmed,
  nostrMinPassphraseLength,
  openNostrBackup,
  openNostrRestore,
  closeNostr,
  submitNostrCredentials,
  chooseNostrReplaceBackup,
  chooseNostrRestoreExisting,
  createNostrBackup,
  toggleNostrAll,
  toggleNostrItem,
  confirmNostrSelection,
  chooseNostrReplaceLocal,
  confirmNostrReplaceLocal,
  chooseNostrMerge,
  backNostrToSelection,
} = useNostrVault({
  wallets,
  activeWalletName,
  commitWallets: commitRestoredWallets,
  setStatus: (message: string) => {
    status.value = message;
  },
});

const bchBalance = ref<bigint>(0n);
const usdBalance = ref<number | null>(null);
const bchUsdRate = ref<number | null>(null);
const fiatCurrency = ref<string>(DEFAULT_FIAT_CURRENCY);
const usdToFiatRate = ref<number>(1);
const fiatBalance = ref<number | null>(null);
const fiatRateCache = ref<FiatRateCache | null>(null);
const walletAddress = ref('');
const tokenWalletAddress = ref('');
const tokenList = ref<TokenSummary[]>([]);
const tokenNameCache = ref<Record<string, TokenMetadata>>({});
const hiddenTokenCategories = ref<Record<string, true>>({});
const favoriteTokenCategories = ref<Record<string, true>>({});
const usdRateCache = ref<UsdRateCache | null>(null);
const sendMode = ref<'bch' | 'token'>('bch');
const sendModalTabView = ref<'send' | 'history'>('send');
const sendToAddress = ref('');
const sendBchAmount = ref('');
const sendUsdAmount = ref('');
const sendTokenCategory = ref('');
const sendTokenAmount = ref('');
const selectedSendNft = ref<{ holding: NftHolding; name: string } | null>(null);
const selectedMintNft = ref<NftHolding | null>(null);
const mintNftCommitment = ref('');
const mintNftCommitmentByteLength = computed(() => new TextEncoder().encode(mintNftCommitment.value).length);
const mintNftReview = ref<{ feeSats: bigint; commitmentHex: string } | null>(null);
const isPreparingMintNft = ref(false);
const mintNftError = ref('');
watch(mintNftCommitment, () => {
  mintNftReview.value = null;
  mintNftError.value = '';
});
const sendDestinationMode = ref<'external' | 'wallet'>('external');
const sendToWalletName = ref('');
const isResolvingWalletAddress = ref(false);
const sendToWalletError = ref('');
const tokenSendHistory = ref<TokenHistoryItem[]>([]);
const isLoadingTokenSendHistory = ref(false);
const tokenSendHistoryError = ref('');
const isSendingFunds = ref(false);
const isBurningToken = ref(false);
const tokenListCollapsed = ref(true);
const isMobileView = ref(false);
const showHiddenTokensInModal = ref(false);
const tokenDetailOpen = ref(false);
const tokenDetailAsset = ref<AssetItem | null>(null);
const tokenDetailUrl = ref('');
const tokenDetailIframeSrc = ref('');
const tokenDetailLoading = ref(false);
const tokenDetailError = ref('');
const limitOrders = ref<LimitOrder[]>([]);
const autoSpotGrids = ref<AutoSpotGrid[]>([]);
const limitOrderAsset = ref<AssetItem | null>(null);
// "Orders & grids" shortcut: pick any token listed on Cauldron, not only ones this wallet holds.
const ordersPickerQuery = ref('');
const ordersPickerResults = ref<CauldronListedToken[]>([]);
const isLoadingOrdersPicker = ref(false);
const ordersPickerError = ref('');
const ordersPickerPreparing = ref<string | null>(null);
// Per-token market info shown in the picker (price, 24h change, TVL). Cached briefly so reopening is instant.
const ordersPickerMarket = ref<Record<string, CauldronTokenMarket>>({});
const ordersPickerTvlSats = ref<Record<string, number>>({});
const ordersPickerMarketFetchedAt = new Map<string, number>();
let ordersPickerRequestId = 0;
let ordersPickerAbort: AbortController | null = null;
let ordersPickerTimer: ReturnType<typeof setTimeout> | null = null;
const limitOrderSide = ref<LimitOrderSide>('buy');
const limitOrderAmount = ref('');
const limitOrderPriceBch = ref('');
const autoSpotGridEnabled = ref(false);
const autoSpotGridLowUsd = ref('');
const autoSpotGridHighUsd = ref('');
const autoSpotGridQuantity = ref(String(AUTO_GRID_DEFAULT_INTERVALS));
const autoSpotGridInvestmentUsd = ref('');
const autoSpotGridTakeProfitPercent = ref(AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT);
const autoSpotGridStopLossPercent = ref(AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT);
const autoSpotGridDefaultsApplied = ref(false);
const autoSpotGridSpendableBchSats = ref<bigint | null>(null);
const autoSpotGridAvailableUsdCents = ref<bigint | null>(null);
const autoSpotGridAvailabilityError = ref('');
const isLoadingAutoSpotGridAvailability = ref(false);
const autoSpotGridConsent = ref(false);
const autoSpotGridFormError = ref('');
const autoSpotGridStrategiesSectionEl = ref<HTMLElement | null>(null);
type TradeSheetTab = 'create' | 'running' | 'history';
const tradeSheetTab = ref<TradeSheetTab>('create');
const limitOrderMarketPriceBchScaled = ref<bigint | null>(null);
const limitOrderBchUsdRate = ref<number | null>(null);
// Safety switch: while true no limit order or grid trades (they stay saved and resume when you turn trading back on).
const TRADING_PAUSED_STORAGE_KEY = 'purze.tradingPaused.v1';
const tradingPaused = ref(false);
const limitOrderReferenceError = ref('');
const limitOrderReferenceUpdatedAt = ref<number | null>(null);
const isLoadingLimitOrderReference = ref(false);
const limitOrderConsent = ref(false);
const limitOrderPriceUsd = ref('');
const limitOrderLastCheckedAt = ref<number | null>(null);
const limitOrderClock = ref(Date.now());
const pageVisible = ref(typeof document === 'undefined' || document.visibilityState === 'visible');
const wakeLockEnabled = ref(false);
const wakeLockActive = ref(false);
const WAKE_LOCK_STORAGE_KEY = 'purze.limitOrderWakeLock.v1';
const LIMIT_ORDER_STALE_AFTER_MS = 45_000;
const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
type WakeLockSentinelLike = { release(): Promise<void>; addEventListener(type: 'release', listener: () => void): void };
let wakeLockSentinel: WakeLockSentinelLike | null = null;
let limitOrderClockTimer: ReturnType<typeof setInterval> | null = null;
const limitOrderQuoteText = ref('');
const isQuotingLimitOrder = ref(false);
const limitOrderFormError = ref('');
const isCreatingLimitOrder = ref(false);
const isCreatingAutoSpotGrid = ref(false);
const isCheckingLimitOrders = ref(false);
const walletConnectSectionEl = ref<HTMLElement | null>(null);
const copiedTokenId = ref<string | null>(null);
const failedAssetIcons = ref<Record<string, true>>({});
const failedIconUris = ref<Record<string, true>>({});
let copiedTokenTimer: ReturnType<typeof setTimeout> | null = null;
let limitOrderTimer: ReturnType<typeof setInterval> | null = null;
let limitOrderRecheckTimer: ReturnType<typeof setTimeout> | null = null;
let limitOrderReferenceTimer: ReturnType<typeof setInterval> | null = null;
let limitOrderReferenceRequestId = 0;
let autoSpotGridAvailabilityRequestId = 0;
let limitOrdersStorageAvailable = true;
let autoSpotGridsStorageAvailable = true;
const notificationMenuOpen = ref(false);
const notificationMenuEl = ref<HTMLElement | null>(null);
const notificationsModalEl = ref<HTMLElement | null>(null);
const notificationSettings = ref<Record<NotificationSettingKey, boolean>>({
  sendFunds: true,
  receiveFunds: true,
  walletConnectApproval: true,
  tradingActivity: true,
});
const notificationEvents = ref<NotificationEventItem[]>([]);
const previousBchBalance = ref<bigint | null>(null);
const previousTokenTotals = ref<Record<string, bigint>>({});
const hasNotificationBalanceBaseline = ref(false);
const walletModalView = ref<'wallets' | 'notifications'>('wallets');
const notificationPanelView = ref<'list' | 'settings'>('list');
const notificationListFilter = ref<'unread' | 'all'>('unread');
const notificationPage = ref(1);
const notificationPageSize = ref(8);

const filteredNotificationEvents = computed(() => {
  const byType = notificationEvents.value.filter((item) => notificationSettings.value[item.type]);
  if (notificationListFilter.value === 'unread') {
    return byType.filter((i) => !i.read);
  }
  return byType;
});

const notificationTotalPages = computed(() => Math.max(1, Math.ceil(filteredNotificationEvents.value.length / notificationPageSize.value)));
const displayedNotifications = computed(() => {
  const page = Math.max(1, Math.min(notificationPage.value, notificationTotalPages.value));
  const start = (page - 1) * notificationPageSize.value;
  return filteredNotificationEvents.value.slice(start, start + notificationPageSize.value);
});

watch([notificationListFilter, filteredNotificationEvents], () => {
  notificationPage.value = 1;
});

function readStoredNetworkMode(): NetworkMode {
  try {
    return localStorage.getItem(NETWORK_STORAGE_KEY) === 'chipnet' ? 'chipnet' : 'mainnet';
  } catch {
    return 'mainnet';
  }
}

// The network is chosen once per page load. Switching it saves the choice and reloads the app,
// so balances, caches, WalletConnect and WizardConnect sessions can never mix the two networks.
const networkMode = ref<NetworkMode>(readStoredNetworkMode());
const isChipnet = computed(() => networkMode.value === 'chipnet');
// Chipnet coins are shown as tBCH (the usual testnet ticker) so they are never mistaken for real BCH.
const bchTicker = computed(() => (isChipnet.value ? 'tBCH' : 'BCH'));

type SettingsSectionId = 'derivation' | 'walletconnect';

// Settings has two scopes: what belongs to the selected wallet, and what belongs to the app on this device.
type SettingsScope = 'wallet' | 'app';
const settingsScope = ref<SettingsScope>('wallet');
function setSettingsScope(scope: SettingsScope) {
  settingsScope.value = scope;
}

// Simple / Advanced mode. Simple (default for new installs) runs on the recommended settings and hides every
// option; Advanced unlocks the full settings. Saved Advanced choices are kept while in Simple and come back on switch.
type SettingsMode = 'simple' | 'advanced';
const SETTINGS_MODE_STORAGE_KEY = 'slim.settingsMode.v1';
function readSettingsMode(): SettingsMode {
  try {
    const saved = localStorage.getItem(SETTINGS_MODE_STORAGE_KEY);
    if (saved === 'simple' || saved === 'advanced') return saved;
    // First run of this version: people who already have wallets or saved choices stay on what they had (Advanced).
    const existing = [
      'slim.wallets',
      NETWORK_STORAGE_KEY,
      NOTIFICATION_SETTINGS_STORAGE_KEY,
      SHOW_CAULDRON_TAB_STORAGE_KEY,
      SCAN_DETECT_ONLY_STORAGE_KEY,
      SHOW_NOSTR_BACKUP_STORAGE_KEY,
      EXPLORER_STORAGE_KEY,
      CUSTOM_EXPLORER_STORAGE_KEY,
    ].some((key) => localStorage.getItem(key) !== null);
    const mode: SettingsMode = existing ? 'advanced' : 'simple';
    localStorage.setItem(SETTINGS_MODE_STORAGE_KEY, mode);
    return mode;
  } catch {
    return 'simple';
  }
}
const settingsMode = ref<SettingsMode>(readSettingsMode());
const isAdvancedMode = computed(() => settingsMode.value === 'advanced');

// Block explorer used for "view address" / "view transaction" links on mainnet (chipnet has its own).
const explorerId = ref<ExplorerId>(readSavedExplorerId());
const explorerOptions = [...EXPLORERS.map((explorer) => ({ value: explorer.id, label: explorer.label })), { value: 'custom', label: 'Custom...' }];
const customExplorer = ref<CustomExplorer>(readCustomExplorer());
const customAddressValid = computed(() => isValidExplorerTemplate(customExplorer.value.address, ADDRESS_PLACEHOLDER));
const customTxValid = computed(() => isValidExplorerTemplate(customExplorer.value.tx, TX_PLACEHOLDER));
function onCustomExplorerInput(field: keyof CustomExplorer, event: Event) {
  customExplorer.value = { ...customExplorer.value, [field]: (event.target as HTMLInputElement).value };
  saveCustomExplorer(customExplorer.value);
}
function onExplorerChange(value: string) {
  if (!isExplorerId(value)) return;
  explorerId.value = value;
  saveExplorerId(value);
}

function readSettingsOpen(): Record<string, boolean> {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_OPEN_STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    const out: Record<string, boolean> = {};
    for (const key of ['derivation', 'walletconnect']) out[key] = parsed?.[key] === true;
    return out;
  } catch {
    return {};
  }
}

// Long Settings sections are collapsed by default; what the person opens is remembered.
const settingsOpen = ref<Record<string, boolean>>(readSettingsOpen());
const showNostrBackup = ref(false);
const enableNftMinting = ref(false);
// Derivation scans also look at "detect-only" paths (identity/paycode keys and later address indices).
// Those are extra network lookups, so people on mobile data can switch them off in Settings.
const scanDetectOnly = ref(false);

function isSettingsSectionOpen(id: SettingsSectionId): boolean {
  return settingsOpen.value[id] === true;
}

function setSettingsSectionOpen(id: SettingsSectionId, open: boolean) {
  settingsOpen.value = { ...settingsOpen.value, [id]: open };
  try {
    localStorage.setItem(SETTINGS_OPEN_STORAGE_KEY, JSON.stringify(settingsOpen.value));
  } catch {
    // The open/closed state just won't be remembered.
  }
}

function toggleSettingsSection(id: SettingsSectionId) {
  setSettingsSectionOpen(id, !isSettingsSectionOpen(id));
}

function loadScanDetectOnlyPref() {
  try {
    scanDetectOnly.value = localStorage.getItem(SCAN_DETECT_ONLY_STORAGE_KEY) === 'true';
  } catch {
    scanDetectOnly.value = false;
  }
}

function onScanDetectOnlyToggle(event: Event) {
  const enabled = (event.target as HTMLInputElement).checked;
  scanDetectOnly.value = enabled;
  try {
    localStorage.setItem(SCAN_DETECT_ONLY_STORAGE_KEY, String(enabled));
  } catch {
    // Preference just won't persist.
  }
}

function loadNostrBackupPref() {
  try {
    showNostrBackup.value = localStorage.getItem(SHOW_NOSTR_BACKUP_STORAGE_KEY) === 'true';
  } catch {
    showNostrBackup.value = false;
  }
}

function onNostrBackupToggle(event: Event) {
  const enabled = (event.target as HTMLInputElement).checked;
  showNostrBackup.value = enabled;
  try {
    localStorage.setItem(SHOW_NOSTR_BACKUP_STORAGE_KEY, String(enabled));
  } catch {
    // Preference just won't persist.
  }
}

function onNftMintingToggle(event: Event) {
  const enabled = (event.target as HTMLInputElement).checked;
  try {
    localStorage.setItem(NFT_MINTING_STORAGE_KEY, String(enabled));
    enableNftMinting.value = enabled;
  } catch {
    status.value = 'Could not save the NFT minting preference in this browser';
  }
}

const wcUri = ref('');
const walletKit = ref<IWalletKit | null>(null);
const wcSessions = ref<SessionMap>({});
const pendingWcRequests = ref<PendingWcRequest[]>([]);
const pendingWcConnectionProposals = ref<PendingWcConnectionProposal[]>([]);
const isHandlingWcConnectionProposal = ref(false);
const isHandlingWcApproval = ref(false);

Config.UseIndexedDBCache = true;
BaseWallet.StorageProvider = IndexedDBProvider;
Config.DefaultParentDerivationPath = DERIVATION_PATHS.standard.parent;

// mainnet-js normally talks to a single random Electrum/Fulcrum server (often
// blackie.c3-soft.com). If that one server is down, blocked, or refuses the
// websocket handshake, every wallet call fails with an ERR_CONNECTION_REFUSED
// style error. Giving it a list of known-good public servers instead lets it
// fall back to the next one automatically, the same way Cashonize does.
DefaultProvider.servers.mainnet = [
  'wss://bch.imaginary.cash:50004',
  'wss://blackie.c3-soft.com:50004',
  'wss://fulcrum.jettscythe.xyz:50004',
  'wss://cashnode.bch.ninja:50004',
];
DefaultProvider.servers.testnet = [
  'wss://chipnet.imaginary.cash:50004',
  'wss://chipnet.bch.ninja:50004',
];

/** HD wallet class for the selected network (used for seed scans / consolidation too). */
function hdWalletClass(): typeof HDWallet {
  return (isChipnet.value ? TestNetHDWallet : HDWallet) as unknown as typeof HDWallet;
}

/**
 * Opens a named wallet on the selected network.
 *
 * Every wallet is stored twice under the same name: a mainnet entry and a testnet (chipnet)
 * twin with the same seed. Seed-based wallets already get their twin when created or imported.
 * A WIF wallet has no twin yet, and named() on an unknown name would silently create a brand
 * new random wallet - so the twin is derived from the mainnet entry first, never invented.
 */
async function openNamedWallet(type: WalletKind, name: string): Promise<ActiveWallet> {
  if (!isChipnet.value) {
    return type === 'hd' ? await HDWallet.named(name) : await Wallet.named(name);
  }
  const TestClass = (type === 'hd' ? TestNetHDWallet : TestNetWallet) as unknown as {
    namedExists?: (name: string) => Promise<boolean>;
    replaceNamed(name: string, walletId: string): Promise<unknown>;
    named(name: string): Promise<ActiveWallet>;
  };
  const exists = typeof TestClass.namedExists === 'function' ? await TestClass.namedExists(name) : false;
  if (!exists) {
    const mainnetWallet = type === 'hd' ? await HDWallet.named(name) : await Wallet.named(name);
    await TestClass.replaceNamed(name, mainnetWallet.toDbString().replace(':mainnet:', ':testnet:'));
  }
  return await TestClass.named(name);
}

function setNetworkMode(value: string) {
  const next: NetworkMode = value === 'chipnet' ? 'chipnet' : 'mainnet';
  if (next === networkMode.value) return;
  try {
    localStorage.setItem(NETWORK_STORAGE_KEY, next);
  } catch {
    status.value = 'Could not save the network choice in this browser';
    return;
  }
  networkMode.value = next;
  window.location.reload();
}

const walletNames = computed(() => wallets.value.map((w) => w.name));
const grandTotalSats = computed(() => wallets.value.reduce((sum, w) => sum + (walletBalances.value[w.name]?.sats ?? 0n), 0n));
const grandTotalFiat = computed(() => {
  if (isChipnet.value || bchUsdRate.value === null) return null;
  return (Number(grandTotalSats.value) / 100_000_000) * bchUsdRate.value * usdToFiatRate.value;
});
const isLoadingWalletBalances = computed(() => wallets.value.some((w) => walletBalances.value[w.name]?.loading));
const resolvedDerivation = computed(() => resolveDerivationPaths(derivationPathType.value, customDerivationPath.value));
const otherWalletOptions = computed<SelectOption[]>(() =>
  wallets.value.filter((w) => w.name !== activeWalletName.value).map((w) => ({ value: w.name, label: `${w.name} (${w.type})` }))
);
const hasOtherWallets = computed(() => otherWalletOptions.value.length > 0);
const sendDestinationModeOptions: SelectOption[] = [
  { value: 'external', label: 'External Address' },
  { value: 'wallet', label: 'One of My Wallets' },
];
const receiveAddressTypeOptions: SelectOption[] = [
  { value: 'bch', label: 'BCH Address' },
  { value: 'token', label: 'CashToken Address' },
];
const modeOptions: SelectOption[] = [
  { value: 'create', label: 'Create' },
  { value: 'import', label: 'Import' },
] ;
const walletTypeOptions: SelectOption[] = [
  { value: 'single', label: 'Single Address' },
  { value: 'hd', label: 'HD' },
] ;
const importSourceOptions: SelectOption[] = [
  { value: 'seed', label: 'Seed Phrase' },
  { value: 'wif', label: 'WIF (Private Key)' },
] ;
const derivationOptions = computed<SelectOption[]>(() => {
  const fundedParents = new Set<string>();
  for (const result of activeWalletScanResults.value) {
    if (scanResultHasFunds(result)) {
      fundedParents.add(result.parent);
    }
  }
  const withScanInfo = (parent: string, label: string) => (fundedParents.has(parent) ? `${label} · funds found` : label);

  return [
    { value: 'standard', label: withScanInfo(DERIVATION_PATHS.standard.parent, `${DERIVATION_PATHS.standard.parent} (standard)`) },
    { value: 'bitcoindotcom', label: withScanInfo(DERIVATION_PATHS.bitcoindotcom.parent, `${DERIVATION_PATHS.bitcoindotcom.parent} (bitcoin.com)`) },
    { value: 'zapit', label: withScanInfo(DERIVATION_PATHS.zapit.parent, `${DERIVATION_PATHS.zapit.parent} (zapit)`) },
    { value: 'custom', label: 'Custom' },
  ];
});
const activeDerivationPath = computed(() => {
  const w = activeWallet.value;
  if (!w) return 'Not available';
  if ('derivationPath' in w) return (w as { derivationPath: string }).derivationPath;
  if ('derivation' in w) return (w as { derivation: string }).derivation;
  return 'Not available';
});
const activeSeedPhrase = computed(() => {
  const w = activeWallet.value as (ActiveWallet & { mnemonic?: string }) | null;
  return w?.mnemonic ?? null;
});
const activeWalletScanFundedCount = computed(
  () => activeWalletScanResults.value.filter(scanResultHasFunds).length,
);
const activeWalletScanErrors = computed(() => activeWalletScanResults.value.filter((r) => r.error));
// Every scanned path that actually holds something and isn't the address a
// dApp already sees - i.e. everything a consolidation sweep would move.
const consolidationCandidates = computed(() =>
  activeWalletScanResults.value.filter(
    (r) => !r.error && r.address && r.address !== walletAddress.value && scanResultHasFunds(r),
  ),
);

// Funded paths first; the (usually many) empty ones stay tucked away until asked for.
const sortedActiveScanResults = computed(() => [...activeWalletScanResults.value].sort((a, b) => Number(scanResultHasFunds(b)) - Number(scanResultHasFunds(a))));
const visibleActiveScanResults = computed(() => (showEmptyScanPaths.value ? sortedActiveScanResults.value : sortedActiveScanResults.value.filter(scanResultHasFunds)));
const hiddenEmptyScanPathCount = computed(() => activeWalletScanResults.value.length - activeWalletScanResults.value.filter(scanResultHasFunds).length);
const consolidationHasMintingNfts = computed(() => consolidationCandidates.value.some((c) => nftGroupsHaveMinting(c.nftGroups)));

function isTokenCategoryHidden(category?: string): boolean {
  return !!category && hiddenTokenCategories.value[category] === true;
}

function isTokenCategoryFavorite(category?: string): boolean {
  return !!category && favoriteTokenCategories.value[category] === true;
}

function sortTokensForDisplay(list: TokenSummary[]): TokenSummary[] {
  return [...list].sort((left, right) => {
    const leftFavorite = isTokenCategoryFavorite(left.category);
    const rightFavorite = isTokenCategoryFavorite(right.category);
    if (leftFavorite !== rightFavorite) {
      return leftFavorite ? -1 : 1;
    }
    return left.displayName.localeCompare(right.displayName, undefined, { sensitivity: 'base' });
  });
}

function toTokenAssetItem(token: TokenSummary): AssetItem {
  return {
    key: `asset-token-${token.category}`,
    kind: 'token',
    displayName: token.displayName,
    symbol: token.symbol,
    iconUri: token.iconUri,
    usdValueText: '--',
    cauldronPriceText: '--',
    amountText: formatTokenAmount(token.fungibleAmount, token.decimals),
    canSend: token.fungibleAmount > 0n,
    category: token.category,
    decimals: token.decimals,
    fungibleAmount: token.fungibleAmount,
  };
}

const visibleTokenList = computed(() => sortTokensForDisplay(tokenList.value.filter((token) => !isTokenCategoryHidden(token.category))));
const hiddenTokenList = computed(() => sortTokensForDisplay(tokenList.value.filter((token) => isTokenCategoryHidden(token.category))));
const hiddenAssetItems = computed<AssetItem[]>(() => hiddenTokenList.value
  .filter((token) => token.fungibleAmount > 0n)
  .map((token) => toTokenAssetItem(token)));
const hiddenTokenCount = computed(() => hiddenAssetItems.value.length);
const sendableTokens = computed(() => visibleTokenList.value.filter((token) => token.fungibleAmount > 0n));
const selectedSendToken = computed(() => sendableTokens.value.find((token) => token.category === sendTokenCategory.value) ?? null);
const externalSendAddressResolution = computed<DestinationResolution>(() => {
  if (sendDestinationMode.value !== 'external') return { address: null, isLegacy: false, error: null };
  const isMainnet = !activeWallet.value || activeWallet.value.network === NetworkType.Mainnet;
  return resolveDestinationAddress(sendToAddress.value, isMainnet, sendMode.value === 'token');
});
const selectedReceiveAddress = computed(() => (receiveAddressType.value === 'token' ? tokenWalletAddress.value : walletAddress.value));
const assetItems = computed<AssetItem[]>(() => {
  if (!activeWallet.value) return [];

  const bchAsset: AssetItem = {
    key: 'asset-bch',
    kind: 'bch',
    displayName: 'Bitcoin Cash',
    symbol: bchTicker.value,
    iconUri: BCH_ICON_URI,
    usdValueText: isChipnet.value ? '' : formatCurrency(fiatBalance.value),
    cauldronPriceText: bchUsdRate.value === null ? '--' : formatCurrency(bchUsdRate.value * usdToFiatRate.value),
    amountText: `${formatBchFromSats(bchBalance.value)} ${bchTicker.value}`,
    canSend: bchBalance.value > 0n,
  };

  const tokenAssets = visibleTokenList.value
    .filter((token) => token.fungibleAmount > 0n)
    .map((token) => toTokenAssetItem(token));

  return [bchAsset, ...tokenAssets];
});
// --- Fund allocation chart (active wallet only) ---------------------------
// Built purely from this wallet's own reactive state (bchBalance,
// visibleTokenList) - never touches `wallets`/`walletBalances` for other
// wallets, so switching wallets or hiding a token is reflected automatically
// and nothing here can leak another wallet's holdings into the chart.
type AllocationSourceEntry = {
  key: string;
  label: string;
  amountText: string;
  valueText: string | null;
  /** Decimal-adjusted raw amount, used for slice sizing when not every asset has a fiat value. */
  amountWeight: number;
  /** Fiat value, used for slice sizing only when every included asset has one. */
  valueWeight: number | null;
};

// sats per smallest token unit; null = looked up but the token has no Cauldron pool / price.
const tokenPriceSats = ref<Record<string, number | null>>({});
const tokenPriceFetchedAt = new Map<string, number>();
const isLoadingTokenPrices = ref(false);

/** Bulk portfolio valuation only (balances list, allocation chart): one cheap HTTP call per token. */
async function fetchIndexerTokenPriceText(category: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${CAULDRON_INDEXER_URL}/price/${category}/current`, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { price?: number | string };
    if (typeof data?.price !== 'string' && typeof data?.price !== 'number') return null;
    return String(data.price);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * THE token price for swaps, limit orders and grids: the pools' reserve price, the same pool data trades
 * execute against (see lib/defi/cauldronSpotPrice). Throws when pools cannot be loaded, so nothing triggers
 * on a stale or missing price.
 */
async function fetchTokenPriceText(category: string): Promise<string | null> {
  return fetchPoolSpotPriceText(category);
}

async function fetchTokenPriceSats(category: string): Promise<number | null> {
  const priceText = await fetchIndexerTokenPriceText(category);
  if (priceText === null) return null;
  const price = Number(priceText);
  return Number.isFinite(price) && price > 0 ? price : null;
}

async function loadTokenPrices() {
  if (isChipnet.value || isLoadingTokenPrices.value) return;
  const now = Date.now();
  const pending = visibleTokenList.value
    .filter((t) => t.fungibleAmount > 0n)
    .map((t) => t.category)
    .filter((category) => now - (tokenPriceFetchedAt.get(category) ?? 0) > TOKEN_PRICE_TTL_MS);
  if (pending.length === 0) return;

  isLoadingTokenPrices.value = true;
  try {
    const queue = [...pending];
    const worker = async () => {
      for (let category = queue.shift(); category; category = queue.shift()) {
        try {
          const price = await fetchTokenPriceSats(category);
          tokenPriceFetchedAt.set(category, Date.now());
          tokenPriceSats.value = { ...tokenPriceSats.value, [category]: price };
        } catch {
          // Network hiccup: leave it unpriced for now and retry on the next open.
        }
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
  } finally {
    isLoadingTokenPrices.value = false;
  }
}

/** Fiat value of a token balance: amount x Cauldron price x BCH rate. Null when no price is known. */
function tokenFiatValue(token: TokenSummary): number | null {
  const satsPerUnit = tokenPriceSats.value[token.category];
  if (satsPerUnit === undefined || satsPerUnit === null) return null;
  if (isChipnet.value || bchUsdRate.value === null) return null;
  return (Number(token.fungibleAmount) * satsPerUnit / 100_000_000) * bchUsdRate.value * usdToFiatRate.value;
}

const walletAllocationSourceEntries = computed<AllocationSourceEntry[]>(() => {
  if (!activeWallet.value) return [];
  const entries: AllocationSourceEntry[] = [];

  if (bchBalance.value > 0n) {
    entries.push({
      key: 'alloc-bch',
      label: `Bitcoin Cash (${bchTicker.value})`,
      amountText: `${formatBchFromSats(bchBalance.value)} ${bchTicker.value}`,
      valueText: fiatBalance.value !== null ? formatCurrency(fiatBalance.value) : null,
      amountWeight: Number(bchBalance.value) / 1e8,
      valueWeight: fiatBalance.value,
    });
  }

  for (const token of visibleTokenList.value) {
    if (token.fungibleAmount <= 0n) continue; // NFT-only or empty balance - nothing to size a slice by
    const fiat = tokenFiatValue(token);
    entries.push({
      key: `alloc-${token.category}`,
      label: token.symbol ? `${token.displayName} (${token.symbol})` : token.displayName,
      amountText: formatTokenAmount(token.fungibleAmount, token.decimals),
      valueText: fiat !== null ? formatCurrency(fiat) : null,
      amountWeight: Number(token.fungibleAmount) / 10 ** (token.decimals ?? 0),
      valueWeight: fiat,
    });
  }

  return entries;
});

// Slices are sized by USD value (amount x price) whenever a BCH price is available. Tokens that
// have no market price (no Cauldron pool) get no slice and are listed separately as unpriced -
// a raw unit count is never compared against a dollar value.
const walletAllocationUsesValueWeighting = computed(
  () =>
    !isChipnet.value &&
    bchUsdRate.value !== null &&
    walletAllocationSourceEntries.value.some((entry) => entry.valueWeight !== null && entry.valueWeight > 0),
);

const walletAllocationEntries = computed<AllocationEntry[]>(() =>
  walletAllocationSourceEntries.value.map((entry) => ({
    key: entry.key,
    label: entry.label,
    amountText: entry.amountText,
    valueText: entry.valueText,
    weight: walletAllocationUsesValueWeighting.value ? (entry.valueWeight ?? 0) : entry.amountWeight,
  })),
);

// Price the visible tokens whenever the allocation sheet is open (cached for a few minutes).
watch([() => activeOverlayScreen.value, visibleTokenList], ([screen]) => {
  if (screen === 'allocation-chart') void loadTokenPrices();
});
const currentWalletButtonLabel = computed(() => activeWalletName.value || 'Select Wallet');
const pendingWcApproval = computed(() => pendingWcRequests.value[0] ?? null);
const pendingWcConnectionProposal = computed(() => pendingWcConnectionProposals.value[0] ?? null);
const hasPendingWcConnectionProposal = computed(() => pendingWcConnectionProposals.value.length > 0);
const pendingWcConnectionProposalCount = computed(() => pendingWcConnectionProposals.value.length);
const hasActiveWcSessions = computed(() => Object.keys(wcSessions.value).length > 0);
const wcSessionEntries = computed(() => Object.entries(wcSessions.value));
const wcSessionCount = computed(() => wcSessionEntries.value.length);
const activeSendAssetLabel = computed(() => {
  if (selectedSendNft.value) return selectedSendNft.value.name || 'NFT';
  if (sendMode.value === 'bch') return `Bitcoin Cash (${bchTicker.value})`;
  const token = selectedSendToken.value;
  if (!token) return 'CashToken';
  return `${token.displayName}${token.symbol ? ` (${token.symbol})` : ''}`;
});
const selectedTokenSendHistory = computed<TokenSendHistoryRow[]>(() => {
  const category = sendTokenCategory.value;
  if (!category) return [];

  return tokenSendHistory.value
    .map((item) => {
      const tokenChange = item.tokenAmountChanges.find((change) => change.category === category);
      if (!tokenChange || tokenChange.amount === 0n) return null;
      return {
        hash: item.hash,
        timestamp: item.timestamp,
        blockHeight: item.blockHeight,
        amount: tokenChange.amount,
        direction: tokenChange.amount < 0n ? 'sent' : 'received',
      };
    })
    .filter((item): item is TokenSendHistoryRow => item !== null)
    .slice(0, 10);
});
const selectedBchSendHistory = computed<BchSendHistoryRow[]>(() => tokenSendHistory.value
  .map((item) => {
    const rawValueChange = Math.trunc(item.valueChange ?? 0);
    if (!Number.isFinite(rawValueChange) || rawValueChange === 0) return null;
    const amountSats = BigInt(Math.abs(rawValueChange));
    return {
      hash: item.hash,
      timestamp: item.timestamp,
      blockHeight: item.blockHeight,
      amountSats,
      direction: rawValueChange < 0 ? 'sent' : 'received',
    };
  })
  .filter((item): item is BchSendHistoryRow => item !== null)
  .slice(0, 10));
const allNotificationItems: NotificationItem[] = [
  { id: 'send-funds', label: 'Send funds', icon: 'paper-plane', settingKey: 'sendFunds' },
  { id: 'receive-funds', label: 'Receive funds', icon: 'wallet', settingKey: 'receiveFunds' },
  { id: 'wallet-connect-approval', label: 'Wallet connect approval', icon: 'link', settingKey: 'walletConnectApproval' },
  { id: 'trading-activity', label: 'Limit orders & grid trades', icon: 'chart-line', settingKey: 'tradingActivity' },
];
const hasEnabledNotificationTypes = computed(() => Object.values(notificationSettings.value).some(Boolean));
const notificationItems = computed(() => notificationEvents.value.filter((item) => notificationSettings.value[item.type] && !item.read));
const notificationCount = computed(() => notificationItems.value.length);
const notificationUnreadIds = computed(() => new Set(notificationItems.value.map((item) => item.id)));

function showBrowserNotification(entry: NotificationEventItem) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const notification = new Notification(entry.label, {
      body: entry.message,
      tag: entry.id,
      renotify: false,
      silent: false,
    });
    notification.onclick = () => {
      window.focus();
    };
  } catch {
    // Ignore failures from the browser notification API.
  }
}

function pushNotification(type: NotificationSettingKey, message: string) {
  const definition = allNotificationItems.find((item) => item.settingKey === type);
  if (!definition) return;
  if (!notificationSettings.value[type]) return;

  const entry: NotificationEventItem = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    type,
    label: definition.label,
    icon: definition.icon,
    message,
    createdAt: Date.now(),
    read: false,
  };

  notificationEvents.value = [entry, ...notificationEvents.value].slice(0, 60);
  showBrowserNotification(entry);
}

function persistNotificationEvents() {
  localStorage.setItem(NOTIFICATION_EVENTS_STORAGE_KEY, JSON.stringify(notificationEvents.value));
}

function persistNotificationSettings() {
  localStorage.setItem(NOTIFICATION_SETTINGS_STORAGE_KEY, JSON.stringify(notificationSettings.value));
}

function setNotificationSetting(settingKey: NotificationSettingKey, enabled: boolean) {
  if (!isAdvancedMode.value) return;
  notificationSettings.value = {
    ...notificationSettings.value,
    [settingKey]: enabled,
  };
  persistNotificationSettings();
}

function onNotificationSettingToggle(settingKey: NotificationSettingKey, event: Event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const enabled = target.checked;
  setNotificationSetting(settingKey, enabled);
  if (enabled) {
    void ensureBrowserNotificationPermission();
  }
}

async function ensureBrowserNotificationPermission() {
  if (typeof window === 'undefined') return;
  if (!('Notification' in window)) {
    status.value = 'This browser does not support notifications';
    return;
  }
  if (!window.isSecureContext) {
    status.value = 'Notifications require HTTPS (or localhost)';
    return;
  }

  if (Notification.permission === 'granted') {
    return;
  }

  if (Notification.permission === 'denied') {
    status.value = 'Notifications are blocked. Enable them in browser settings.';
    return;
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      status.value = 'Notifications enabled';
      return;
    }
    if (permission === 'denied') {
      status.value = 'Notification permission denied';
      return;
    }
    status.value = 'Notification permission dismissed';
  } catch {
    status.value = 'Unable to request notification permission';
  }
}

function toggleNotificationMenu() {
  if (notificationMenuOpen.value) {
    notificationMenuOpen.value = false;
    activeOverlayScreen.value = 'none';
  } else {
    notificationMenuOpen.value = true;
    activeOverlayScreen.value = 'notifications';
    if (hasEnabledNotificationTypes.value) {
      void ensureBrowserNotificationPermission();
    }
  }
}

function closeNotificationMenu() {
  notificationMenuOpen.value = false;
  activeOverlayScreen.value = 'none';
}

function handleNotificationClick(item: NotificationEventItem) {
  notificationEvents.value = notificationEvents.value.map((eventItem) =>
    eventItem.id === item.id ? { ...eventItem, read: true } : eventItem,
  );
  status.value = `${item.label}: ${item.message}`;
  closeNotificationMenu();
}

function markAllNotificationsRead() {
  const unreadIds = notificationUnreadIds.value;
  if (unreadIds.size === 0) return;
  notificationEvents.value = notificationEvents.value.map((eventItem) =>
    unreadIds.has(eventItem.id) ? { ...eventItem, read: true } : eventItem,
  );
  status.value = 'All notifications marked as read';
}

function onDocumentClick(event: MouseEvent) {
  if (!notificationMenuOpen.value) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (notificationMenuEl.value?.contains(target)) return;
  if (notificationsModalEl.value?.contains(target)) return;
  closeNotificationMenu();
}

function onReceiveAddressTypeChange(value: string) {
  receiveAddressType.value = value === 'token' ? 'token' : 'bch';
}

function openWalletListModal() {
  walletModalView.value = 'wallets';
  activeOverlayScreen.value = 'wallet-list';
  void refreshWalletListFigures();
}

function setNotificationPanelView(view: 'list' | 'settings') {
  notificationPanelView.value = view;
}

function setSendModalTabView(view: 'send' | 'history') {
  sendModalTabView.value = view;
}

function closeWalletListModal() {
  if (activeOverlayScreen.value === 'wallet-list') {
    activeOverlayScreen.value = 'none';
  }
}

function openTokenListModal() {
  activeOverlayScreen.value = 'token-list';
  if (tokenList.value.length > 0) {
    void hydrateTokenNames(tokenList.value);
  }
}

function openAllocationChartModal() {
  activeOverlayScreen.value = 'allocation-chart';
}

function closeAllocationChartModal() {
  if (activeOverlayScreen.value === 'allocation-chart') {
    activeOverlayScreen.value = 'none';
  }
}

function closeTokenListModal() {
  if (activeOverlayScreen.value === 'token-list') {
    activeOverlayScreen.value = 'none';
    showHiddenTokensInModal.value = false;
  }
  closeTokenDetail();
}

function scrollToSection(el: HTMLElement | null) {
  void nextTick(() => {
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function showDashboard() {
  activeScreen.value = 'dashboard';
  window.scrollTo({ top: 0 });
}

function showSettings() {
  activeScreen.value = 'settings';
  settingsScope.value = 'wallet';
  window.scrollTo({ top: 0 });
}

// WalletConnect lives in Settings now; this jumps straight to its section.
function openWalletConnectModal(options?: { focus?: boolean } | Event) {
  activeOverlayScreen.value = 'none';
  activeScreen.value = 'settings';
  settingsScope.value = 'wallet';
  setSettingsSectionOpen('walletconnect', true);
  // Click handlers pass the MouseEvent; only an explicit { focus: true } deep-links to the input.
  if (options && 'focus' in options && options.focus) {
    void focusConnectInput();
    return;
  }
  scrollToSection(walletConnectSectionEl.value);
}

// Deep link with intent: show the right protocol's pairing field, scroll it to the middle and focus
// it. Only microtasks (nextTick) run between the tap and focus(), so mobile browsers still count it
// as part of the user gesture and open the keyboard. Nothing persists in the URL or store, so a
// refresh never re-triggers it.
const wizardInputRef = ref<{ focusInput?: () => void } | null>(null);
const wizClipboardFilled = ref(false);
async function focusConnectInput(attempt = 0) {
  if (attempt === 0) wizClipboardFilled.value = false;
  await nextTick();
  await nextTick();
  const useWizardField = connectProtocol.value === 'wizardconnect' && wizard.enabled.value;
  const focused = useWizardField
    ? wizardInputRef.value?.focusInput?.()
    : (() => {
        const el = document.getElementById('wc-uri-input') as HTMLInputElement | null;
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus({ preventScroll: true });
        return !!el;
      })();
  if (!focused) {
    // The WizardConnect field is a lazy-loaded component, so give its chunk a moment to arrive.
    if (attempt < 20) setTimeout(() => void focusConnectInput(attempt + 1), 100);
    return;
  }
  if (attempt === 0) void prefillFromClipboard(useWizardField);
}

// Offer a link from the clipboard, never connect with it: the user still reviews and taps Pair.
async function prefillFromClipboard(wizardMode: boolean) {
  try {
    const text = (await navigator.clipboard?.readText?.())?.trim();
    if (!text) return;
    if (wizardMode && looksLikeWizardUri(text) && !wizUri.value) {
      wizUri.value = normalizeWizardUri(text);
      wizClipboardFilled.value = true;
    } else if (!wizardMode && /^wc:/i.test(text) && !wcUri.value) {
      wcUri.value = text;
    }
  } catch {
    // Clipboard permission denied or unavailable: the empty, focused field is the fallback.
  }
}

function openBackupSettings() {
  activeOverlayScreen.value = 'none';
  activeScreen.value = 'settings';
  settingsScope.value = 'wallet';
  scrollToSection(backupSectionEl.value);
}

function openAssetScreen(asset: AssetItem) {
  detailAssetKey.value = asset.key;
  detailTab.value = 'transactions';
  activeOverlayScreen.value = 'none';
  activeScreen.value = 'token';
  window.scrollTo({ top: 0 });
  void loadTokenSendHistory(true);
}

function closeAssetScreen() {
  activeScreen.value = 'dashboard';
  detailAssetKey.value = null;
}

const swapInitialCategory = ref<string | undefined>(undefined);
const swapWallet = computed<Wallet | HDWallet | null>(() => {
  const active = activeWallet.value;
  if ((active instanceof Wallet || active instanceof HDWallet) && active.network === NetworkType.Mainnet) return active;
  return null;
});
const swapTokens = computed<SwapToken[]>(() => tokenList.value
  .filter((token) => token.fungibleAmount > 0n)
  .map((token) => toSwapToken(token)));

function toSwapToken(token: TokenSummary): SwapToken {
  return {
    category: token.category,
    name: token.displayName,
    symbol: token.symbol,
    decimals: token.decimals,
    balanceRaw: token.fungibleAmount,
    iconUri: token.iconUri,
  };
}

function openSwap(tokenId?: string) {
  if (!swapWallet.value) {
    status.value = 'Swaps are available on Mainnet only';
    return;
  }
  swapInitialCategory.value = tokenId;
  activeOverlayScreen.value = 'swap';
}

// The swap sheet asks for a fresh BCH/USD rate on every pool refresh (cached for under a minute) and
// forces one when the person taps its refresh button.
async function refreshSwapRate(force: boolean) {
  if (isChipnet.value) return;
  try {
    bchUsdRate.value = await getBchUsdRateWithCache(force);
  } catch {
    // keep the last known rate
  }
}

function closeSwap() {
  if (activeOverlayScreen.value === 'swap') activeOverlayScreen.value = 'none';
  swapInitialCategory.value = undefined;
}

function canBroadcastSwap(): boolean {
  return document.visibilityState === 'visible' && activeOverlayScreen.value === 'swap' && swapWallet.value !== null;
}

function onSwapDone() {
  void refreshBalancesAndTokens();
  setTimeout(() => void refreshBalancesAndTokens(), 4000);
}

/** Decimals decide every amount in a swap, so a token the wallet does not hold must have them confirmed. */
async function resolveSwapToken(listed: { category: string; name: string; symbol?: string; decimals?: number }): Promise<SwapToken | null> {
  const held = tokenList.value.find((token) => token.category === listed.category);
  if (held) return toSwapToken(held);
  await fetchTokenName(listed.category);
  try {
    persistTokenNameCache();
  } catch {
    // best effort
  }
  const meta = tokenNameCache.value[listed.category];
  if (meta && listed.decimals !== undefined && meta.decimals !== listed.decimals) {
    status.value = `Cannot swap ${listed.name}: its registry and Cauldron disagree on decimals (${meta.decimals} vs ${listed.decimals})`;
    return null;
  }
  const decimals = meta?.decimals ?? listed.decimals;
  if (decimals === undefined) return null;
  return {
    category: listed.category,
    name: meta?.name ?? listed.name,
    symbol: meta?.symbol ?? listed.symbol,
    decimals,
    balanceRaw: 0n,
    iconUri: meta?.iconUri,
  };
}

function isLimitOrderRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isGridLevelIndexArray(value: unknown, gridQuantity: number): value is number[] {
  return Array.isArray(value)
    && value.length > 0
    && value.every((index) =>
      typeof index === 'number'
      && Number.isInteger(index)
      && index >= 1
      && index <= gridQuantity,
    );
}

function parseStoredAutoSpotGridTrade(value: unknown, gridQuantity: number): AutoSpotGridTrade {
  if (!isLimitOrderRecord(value)) throw new Error('Saved Auto Spot Grid trade is not an object');
  const statuses: AutoSpotGridTrade['status'][] = ['pending', 'completed', 'partial', 'failed', 'interrupted', 'cancelled'];
  const id = value.id;
  const side = value.side;
  const kind = value.kind;
  const statusValue = value.status;
  const tradeStatus = statuses.find((status) => status === statusValue);
  const amountRaw = value.amountRaw;
  const transactionIds = value.transactionIds;
  const limitPriceBch = value.limitPriceBch;
  const lotId = value.lotId;
  const createdAt = value.createdAt;
  const updatedAt = value.updatedAt;
  const filledTokenAmountRaw = value.filledTokenAmountRaw;
  const bchAmountSats = value.bchAmountSats;
  const message = value.message;
  const levelIndex = value.levelIndex;
  if (
    typeof id !== 'string'
    || (side !== 'buy' && side !== 'sell')
    || (kind !== 'initial' && kind !== 'grid' && kind !== 'exit')
    || !tradeStatus
    || typeof amountRaw !== 'string'
    || !/^[1-9]\d*$/.test(amountRaw)
    || !isStringArray(transactionIds)
    || (limitPriceBch !== undefined && typeof limitPriceBch !== 'string')
    || (lotId !== undefined && typeof lotId !== 'string')
    || (createdAt !== undefined && (typeof createdAt !== 'number' || !Number.isFinite(createdAt)))
    || (updatedAt !== undefined && (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)))
    || (filledTokenAmountRaw !== undefined && (typeof filledTokenAmountRaw !== 'string' || !/^[1-9]\d*$/.test(filledTokenAmountRaw)))
    || (bchAmountSats !== undefined && (typeof bchAmountSats !== 'string' || !/^\d+$/.test(bchAmountSats)))
    || (message !== undefined && typeof message !== 'string')
    || (levelIndex !== undefined && (
      typeof levelIndex !== 'number'
      || !Number.isInteger(levelIndex)
      || (side === 'buy' && (levelIndex < 0 || levelIndex >= gridQuantity))
      || (side === 'sell' && (levelIndex < 1 || levelIndex > gridQuantity))
    ))
  ) {
    throw new Error('Saved Auto Spot Grid trade has invalid fields');
  }
  if (typeof limitPriceBch === 'string') parseFixedDecimal(limitPriceBch, LIMIT_PRICE_DECIMALS);
  return {
    id,
    side,
    kind,
    status: tradeStatus,
    amountRaw,
    limitPriceBch,
    levelIndex,
    lotId,
    createdAt,
    updatedAt,
    filledTokenAmountRaw,
    bchAmountSats,
    transactionIds,
    message,
  };
}

function parseStoredLimitOrder(value: unknown): LimitOrder {
  if (!isLimitOrderRecord(value)) throw new Error('Saved limit order is not an object');
  const statuses: LimitOrder['status'][] = ['active', 'executing', 'filled', 'failed', 'partial', 'cancelled', 'interrupted'];
  const side = value.side;
  const statusValue = value.status;
  const decimals = value.decimals;
  const amountRaw = value.amountRaw;
  const category = value.category;
  const transactionIds = value.transactionIds;
  if (
    typeof value.id !== 'string'
    || typeof value.walletName !== 'string'
    || typeof category !== 'string'
    || !/^[0-9a-f]{64}$/i.test(category)
    || typeof value.displayName !== 'string'
    || typeof decimals !== 'number'
    || !Number.isInteger(decimals)
    || decimals < 0
    || decimals > 18
    || (side !== 'buy' && side !== 'sell')
    || typeof amountRaw !== 'string'
    || !/^[1-9]\d*$/.test(amountRaw)
    || typeof value.amountText !== 'string'
    || typeof value.limitPriceBch !== 'string'
    || typeof statusValue !== 'string'
    || !statuses.includes(statusValue as LimitOrder['status'])
    || typeof value.createdAt !== 'number'
    || !Number.isFinite(value.createdAt)
    || typeof value.updatedAt !== 'number'
    || !Number.isFinite(value.updatedAt)
    || !isStringArray(transactionIds)
  ) {
    throw new Error('Saved limit order has invalid fields');
  }
  parseFixedDecimal(value.limitPriceBch, LIMIT_PRICE_DECIMALS);
  return {
    id: value.id,
    walletName: value.walletName,
    category,
    displayName: value.displayName,
    symbol: typeof value.symbol === 'string' ? value.symbol : undefined,
    decimals,
    side,
    amountRaw,
    amountText: value.amountText,
    limitPriceBch: value.limitPriceBch,
    status: statusValue === 'executing' ? 'interrupted' : statusValue as LimitOrder['status'],
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    lastPrice: typeof value.lastPrice === 'string' ? value.lastPrice : undefined,
    message: statusValue === 'executing'
      ? 'Purze closed or reloaded while this order was executing. Check wallet activity before resuming.'
      : typeof value.message === 'string' ? value.message : undefined,
    transactionIds,
  };
}

function legacyAutoSpotGridTrades(
  gridId: string,
  lots: AutoSpotGridLot[],
  exitReason?: AutoSpotGridExitReason,
): AutoSpotGridTrade[] {
  const groupedTrades = new Map<string, AutoSpotGridTrade>();
  const addTrade = (trade: AutoSpotGridTrade, groupKey: string) => {
    const existing = groupedTrades.get(groupKey);
    if (!existing) {
      groupedTrades.set(groupKey, trade);
      return;
    }
    existing.amountRaw = (BigInt(existing.amountRaw) + BigInt(trade.amountRaw)).toString();
    existing.filledTokenAmountRaw = (
      BigInt(existing.filledTokenAmountRaw ?? '0') + BigInt(trade.filledTokenAmountRaw ?? '0')
    ).toString();
    existing.bchAmountSats = (
      BigInt(existing.bchAmountSats ?? '0') + BigInt(trade.bchAmountSats ?? '0')
    ).toString();
  };

  lots.forEach((lot) => {
    const buyKind = lot.buyLevelIndex === null ? 'initial' : 'grid';
    const buyIds = [...new Set(lot.buyTransactionIds)];
    addTrade({
      id: `${gridId}-legacy-buy-${lot.id}`,
      side: 'buy',
      kind: buyKind,
      status: 'completed',
      amountRaw: lot.amountRaw,
      levelIndex: lot.buyLevelIndex ?? undefined,
      filledTokenAmountRaw: lot.amountRaw,
      bchAmountSats: lot.costSats,
      transactionIds: buyIds,
      message: 'Older grid history; exact execution time and price were not stored',
    }, `buy:${buyKind}:${lot.buyLevelIndex ?? ''}:${buyIds.join(',') || lot.id}`);

    if (lot.status !== 'sold') return;
    const sellIds = [...new Set(lot.sellTransactionIds ?? [])];
    const sellKind = exitReason ? 'exit' : 'grid';
    addTrade({
      id: `${gridId}-legacy-sell-${lot.id}`,
      side: 'sell',
      kind: sellKind,
      status: 'completed',
      amountRaw: lot.amountRaw,
      levelIndex: sellKind === 'grid' ? lot.sellLevelIndex : undefined,
      lotId: lot.id,
      filledTokenAmountRaw: lot.amountRaw,
      bchAmountSats: lot.proceedsSats ?? '0',
      transactionIds: sellIds,
      message: 'Older grid history; exact execution time and price were not stored',
    }, `sell:${sellKind}:${sellKind === 'grid' ? lot.sellLevelIndex : ''}:${sellIds.join(',') || lot.id}`);
  });
  return [...groupedTrades.values()].map((trade, index) => ({
    ...trade,
    id: `${gridId}-legacy-trade-${index}`,
  }));
}

/** Grids saved with 12-decimal USD prices are rescaled to the current precision on load. */
function upgradeLegacyGridScaled(scaled: string, fromDecimals: number): string {
  if (!Number.isInteger(fromDecimals) || fromDecimals < 0 || fromDecimals > GRID_PRICE_DECIMALS) {
    throw new Error('Saved Auto Spot Grid has an invalid price precision');
  }
  return (BigInt(scaled) * 10n ** BigInt(GRID_PRICE_DECIMALS - fromDecimals)).toString();
}

function parseStoredAutoSpotGrid(value: unknown): AutoSpotGrid {
  if (!isLimitOrderRecord(value)) throw new Error('Saved Auto Spot Grid is not an object');
  const statuses: AutoSpotGrid['status'][] = ['active', 'executing', 'completed', 'failed', 'partial', 'interrupted', 'cancelled'];
  const statusValue = value.status;
  const gridQuantity = value.gridQuantity;
  const decimals = value.decimals;
  const category = value.category;
  const initialSellLevelIndices = value.initialSellLevelIndices;
  const transactionIds = value.transactionIds;
  const lots = value.lots;
  const trades = value.trades;
  if (
    typeof value.id !== 'string'
    || typeof value.walletName !== 'string'
    || typeof category !== 'string'
    || !/^[0-9a-f]{64}$/i.test(category)
    || typeof value.displayName !== 'string'
    || typeof decimals !== 'number'
    || !Number.isInteger(decimals)
    || decimals < 0
    || decimals > 18
    || typeof gridQuantity !== 'number'
    || !Number.isInteger(gridQuantity)
    || gridQuantity < 2
    || gridQuantity > 100
    || typeof value.lowPriceUsd !== 'string'
    || typeof value.highPriceUsd !== 'string'
    || typeof value.investmentUsd !== 'string'
    || typeof value.investmentSats !== 'string'
    || !/^[1-9]\d*$/.test(value.investmentSats)
    || typeof value.takeProfitPercent !== 'string'
    || typeof value.stopLossPercent !== 'string'
    || value.exitSlippagePercent !== '2'
    || typeof value.initialMarketPriceUsdScaled !== 'string'
    || !/^[1-9]\d*$/.test(value.initialMarketPriceUsdScaled)
    || typeof value.initialBuyAmountRaw !== 'string'
    || !/^[1-9]\d*$/.test(value.initialBuyAmountRaw)
    || typeof value.initialBuyLimitPriceBch !== 'string'
    || typeof value.initialBuyPending !== 'boolean'
    || typeof value.cashBalanceSats !== 'string'
    || !/^\d+$/.test(value.cashBalanceSats)
    || !isGridLevelIndexArray(initialSellLevelIndices, gridQuantity)
    || typeof statusValue !== 'string'
    || !statuses.includes(statusValue as AutoSpotGrid['status'])
    || typeof value.createdAt !== 'number'
    || !Number.isFinite(value.createdAt)
    || typeof value.updatedAt !== 'number'
    || !Number.isFinite(value.updatedAt)
    || !isStringArray(transactionIds)
    || !Array.isArray(lots)
    || (trades !== undefined && !Array.isArray(trades))
  ) {
    throw new Error('Saved Auto Spot Grid has invalid fields');
  }

  const legacyScale = value.priceScaleDecimals === undefined ? LEGACY_GRID_PRICE_DECIMALS : Number(value.priceScaleDecimals);
  const lowPriceUsd = parseFixedDecimal(value.lowPriceUsd, GRID_PRICE_DECIMALS);
  const highPriceUsd = parseFixedDecimal(value.highPriceUsd, GRID_PRICE_DECIMALS);
  if (highPriceUsd <= lowPriceUsd) throw new Error('Saved Auto Spot Grid has an invalid price range');
  parseFixedDecimal(value.investmentUsd, 2);
  parseFixedDecimal(value.takeProfitPercent, 2);
  parseFixedDecimal(value.stopLossPercent, 2);
  parseFixedDecimal(value.initialBuyLimitPriceBch, LIMIT_PRICE_DECIMALS);
  const parsedLots: AutoSpotGridLot[] = lots.map((lot) => {
    if (!isLimitOrderRecord(lot)) throw new Error('Saved Auto Spot Grid lot is not an object');
    const buyLevelIndex = lot.buyLevelIndex;
    const sellLevelIndex = lot.sellLevelIndex;
    const lotStatus = lot.status;
    const buyTransactionIds = lot.buyTransactionIds;
    const sellTransactionIds = lot.sellTransactionIds;
    const proceedsSats = lot.proceedsSats;
    if (
      typeof lot.id !== 'string'
      || (buyLevelIndex !== null && (typeof buyLevelIndex !== 'number' || !Number.isInteger(buyLevelIndex) || buyLevelIndex < 0 || buyLevelIndex >= gridQuantity))
      || typeof sellLevelIndex !== 'number'
      || !Number.isInteger(sellLevelIndex)
      || sellLevelIndex < 1
      || sellLevelIndex > gridQuantity
      || typeof lot.amountRaw !== 'string'
      || !/^[1-9]\d*$/.test(lot.amountRaw)
      || typeof lot.costSats !== 'string'
      || !/^[1-9]\d*$/.test(lot.costSats)
      || (lotStatus !== 'holding' && lotStatus !== 'sold')
      || !isStringArray(buyTransactionIds)
      || (sellTransactionIds !== undefined && !isStringArray(sellTransactionIds))
      || (proceedsSats !== undefined && (typeof proceedsSats !== 'string' || !/^\d+$/.test(proceedsSats)))
    ) {
      throw new Error('Saved Auto Spot Grid has an invalid lot');
    }
    return {
      id: lot.id,
      buyLevelIndex,
      sellLevelIndex,
      amountRaw: lot.amountRaw,
      costSats: lot.costSats,
      status: lotStatus,
      buyTransactionIds,
      sellTransactionIds,
      proceedsSats,
    };
  });
  const exitReason = value.exitReason;
  if (exitReason !== undefined && exitReason !== 'take-profit' && exitReason !== 'stop-loss' && exitReason !== 'manual') {
    throw new Error('Saved Auto Spot Grid has an invalid exit reason');
  }
  const parsedTrades = Array.isArray(trades)
    ? trades.map((trade) => parseStoredAutoSpotGridTrade(trade, gridQuantity))
    : legacyAutoSpotGridTrades(value.id, parsedLots, exitReason);

  return {
    id: value.id,
    walletName: value.walletName,
    category,
    displayName: value.displayName,
    symbol: typeof value.symbol === 'string' ? value.symbol : undefined,
    decimals,
    lowPriceUsd: value.lowPriceUsd,
    highPriceUsd: value.highPriceUsd,
    gridQuantity,
    investmentUsd: value.investmentUsd,
    investmentSats: value.investmentSats,
    takeProfitPercent: value.takeProfitPercent,
    stopLossPercent: value.stopLossPercent,
    exitSlippagePercent: '2',
    initialMarketPriceUsdScaled: upgradeLegacyGridScaled(value.initialMarketPriceUsdScaled, legacyScale) as string,
    initialSellLevelIndices,
    initialBuyAmountRaw: value.initialBuyAmountRaw,
    initialBuyLimitPriceBch: value.initialBuyLimitPriceBch,
    initialBuyPending: value.initialBuyPending,
    cashBalanceSats: value.cashBalanceSats,
    lots: parsedLots,
    trades: parsedTrades.map((trade) => statusValue === 'executing' && trade.status === 'pending'
      ? {
        ...trade,
        status: 'interrupted',
        updatedAt: Date.now(),
        message: 'Purze closed or reloaded while this trade was executing. Check wallet activity before resuming.',
      }
      : trade),
    status: statusValue === 'executing' ? 'interrupted' : statusValue as AutoSpotGrid['status'],
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    lastPriceUsdScaled: typeof value.lastPriceUsdScaled === 'string' ? upgradeLegacyGridScaled(value.lastPriceUsdScaled, legacyScale) : undefined,
    priceScaleDecimals: GRID_PRICE_DECIMALS,
    lastPnlSats: typeof value.lastPnlSats === 'string' ? value.lastPnlSats : undefined,
    exitReason,
    pendingAction: typeof value.pendingAction === 'string' ? value.pendingAction : undefined,
    message: statusValue === 'executing'
      ? 'Purze closed or reloaded while this grid was trading. Check wallet activity before resuming.'
      : typeof value.message === 'string' ? value.message : undefined,
    transactionIds,
  };
}

function loadLimitOrders() {
  limitOrdersStorageAvailable = true;
  try {
    const raw = localStorage.getItem(LIMIT_ORDERS_STORAGE_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Saved limit orders are not a list');
    limitOrders.value = parsed.map(parseStoredLimitOrder);
    if (limitOrders.value.some((order) => order.status === 'interrupted')) persistLimitOrders();
  } catch (error) {
    limitOrdersStorageAvailable = false;
    limitOrders.value = [];
    status.value = `Saved limit orders could not be loaded: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function persistLimitOrders() {
  if (!limitOrdersStorageAvailable) throw new Error('Limit-order storage is unavailable');
  try {
    localStorage.setItem(LIMIT_ORDERS_STORAGE_KEY, JSON.stringify(limitOrders.value));
  } catch (error) {
    limitOrdersStorageAvailable = false;
    throw new Error(`Could not save limit orders in this browser: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function loadAutoSpotGrids() {
  autoSpotGridsStorageAvailable = true;
  try {
    const raw = localStorage.getItem(AUTO_SPOT_GRIDS_STORAGE_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Saved Auto Spot Grids are not a list');
    autoSpotGrids.value = parsed.map(parseStoredAutoSpotGrid);
    if (autoSpotGrids.value.some((grid) => grid.status === 'interrupted')) persistAutoSpotGrids();
  } catch (error) {
    autoSpotGridsStorageAvailable = false;
    autoSpotGrids.value = [];
    status.value = `Saved Auto Spot Grids could not be loaded: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function persistAutoSpotGrids() {
  if (!autoSpotGridsStorageAvailable) throw new Error('Auto Spot Grid storage is unavailable');
  try {
    localStorage.setItem(AUTO_SPOT_GRIDS_STORAGE_KEY, JSON.stringify(autoSpotGrids.value));
  } catch (error) {
    autoSpotGridsStorageAvailable = false;
    throw new Error(`Could not save Auto Spot Grids in this browser: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function updateAutoSpotGrid(gridId: string, changes: Partial<AutoSpotGrid>): boolean {
  if (!autoSpotGrids.value.some((grid) => grid.id === gridId)) return false;
  autoSpotGrids.value = autoSpotGrids.value.map((grid) =>
    grid.id === gridId ? { ...grid, ...changes, updatedAt: Date.now() } : grid,
  );
  try {
    persistAutoSpotGrids();
    return true;
  } catch (error) {
    status.value = error instanceof Error ? error.message : String(error);
    return false;
  }
}

function gridReservesBch(grid: AutoSpotGrid): boolean {
  return ['active', 'executing', 'failed', 'partial', 'interrupted'].includes(grid.status);
}

function reservedAutoSpotGridBchSats(walletName: string): bigint {
  return autoSpotGrids.value
    .filter((grid) => grid.walletName === walletName && gridReservesBch(grid))
    .reduce((sum, grid) =>
      sum
      + BigInt(grid.initialBuyPending ? grid.investmentSats : grid.cashBalanceSats)
      + AUTO_GRID_INITIAL_FEE_BUFFER_SATS,
    0n);
}

function reservedLimitOrderBchSatsForAutoGrid(walletName: string): bigint {
  return limitOrders.value
    .filter((order) =>
      order.walletName === walletName
      && order.side === 'buy'
      && ['active', 'executing', 'failed', 'interrupted'].includes(order.status),
    )
    .reduce((sum, order) =>
      sum + maxSpendAtLimitSats(
        BigInt(order.amountRaw),
        parseFixedDecimal(order.limitPriceBch, LIMIT_PRICE_DECIMALS),
        order.decimals,
      ),
    0n);
}

function availableForNewAutoSpotGridSats(totalAvailableBchSats: bigint, walletName: string): bigint {
  const requiredSats = reservedLimitOrderBchSatsForAutoGrid(walletName)
    + reservedAutoSpotGridBchSats(walletName)
    + AUTO_GRID_INITIAL_FEE_BUFFER_SATS;
  return totalAvailableBchSats > requiredSats ? totalAvailableBchSats - requiredSats : 0n;
}

async function refreshAutoSpotGridAvailability(): Promise<{
  spendableBchSats: bigint;
  availableUsdCents: bigint;
  bchUsdRate: number;
} | null> {
  if (isLoadingAutoSpotGridAvailability.value) return null;
  const wallet = activeWallet.value;
  const walletName = activeWalletName.value;
  if (!(wallet instanceof Wallet || wallet instanceof HDWallet) || wallet.network !== NetworkType.Mainnet) {
    autoSpotGridSpendableBchSats.value = null;
    autoSpotGridAvailableUsdCents.value = null;
    autoSpotGridAvailabilityError.value = 'Select an unlocked Mainnet wallet to check available funds';
    return null;
  }

  const requestId = ++autoSpotGridAvailabilityRequestId;
  isLoadingAutoSpotGridAvailability.value = true;
  autoSpotGridAvailabilityError.value = '';
  try {
    const [utxos, bchUsdRate] = await Promise.all([
      wallet.getUtxos(),
      getBchUsdRateWithCache(),
    ]);
    if (
      requestId !== autoSpotGridAvailabilityRequestId
      || activeWallet.value !== wallet
      || activeWalletName.value !== walletName
      || activeOverlayScreen.value !== 'limit-order'
    ) return null;

    const totalAvailableBchSats = utxos.reduce(
      (sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum,
      0n,
    );
    const spendableBchSats = availableForNewAutoSpotGridSats(totalAvailableBchSats, walletName);
    const availableUsdCents = satsToUsdCents(spendableBchSats, bchUsdRate);
    autoSpotGridSpendableBchSats.value = spendableBchSats;
    autoSpotGridAvailableUsdCents.value = availableUsdCents;
    limitOrderBchUsdRate.value = bchUsdRate;
    return { spendableBchSats, availableUsdCents, bchUsdRate };
  } catch (error) {
    if (requestId === autoSpotGridAvailabilityRequestId) {
      autoSpotGridSpendableBchSats.value = null;
      autoSpotGridAvailableUsdCents.value = null;
      autoSpotGridAvailabilityError.value = `Could not check available BCH: ${error instanceof Error ? error.message : String(error)}`;
    }
    return null;
  } finally {
    if (requestId === autoSpotGridAvailabilityRequestId) {
      isLoadingAutoSpotGridAvailability.value = false;
    }
  }
}

async function useAutoSpotGridInvestmentPercent(percentage: number) {
  autoSpotGridFormError.value = '';
  if (![25, 50, 75, 100].includes(percentage)) {
    autoSpotGridFormError.value = 'Select one of the available investment percentages';
    return;
  }
  const availability = await refreshAutoSpotGridAvailability();
  if (!availability) return;

  let investmentUsdCents = (availability.availableUsdCents * BigInt(percentage)) / 100n;
  while (
    investmentUsdCents > 0n
    && usdCentsToSats(investmentUsdCents, availability.bchUsdRate) > availability.spendableBchSats
  ) {
    investmentUsdCents -= 1n;
  }
  if (investmentUsdCents <= 0n) {
    autoSpotGridFormError.value = 'Available BCH is too small for this percentage; choose a higher percentage or enter a larger balance';
    return;
  }
  autoSpotGridInvestmentUsd.value = formatFixedDecimal(investmentUsdCents, 2);
}

function updateLimitOrder(orderId: string, changes: Partial<LimitOrder>): boolean {
  const existing = limitOrders.value.find((order) => order.id === orderId);
  if (!existing) return false;
  limitOrders.value = limitOrders.value.map((order) =>
    order.id === orderId ? { ...order, ...changes, updatedAt: Date.now() } : order,
  );
  try {
    persistLimitOrders();
    return true;
  } catch (error) {
    status.value = error instanceof Error ? error.message : String(error);
    return false;
  }
}

function openLimitOrder(asset: AssetItem, tab: TradeSheetTab = 'create') {
  if (asset.kind !== 'token' || !asset.category) {
    status.value = 'Select a CashToken to create a limit order';
    return;
  }
  if (!activeWallet.value || activeWallet.value.network !== NetworkType.Mainnet) {
    status.value = 'Limit orders are available on Mainnet only';
    return;
  }
  if (!(activeWallet.value instanceof Wallet || activeWallet.value instanceof HDWallet)) {
    status.value = 'This wallet type cannot sign automatic limit orders';
    return;
  }
  if (!limitOrdersStorageAvailable) {
    status.value = 'Limit orders are disabled because browser storage is unavailable';
    return;
  }
  limitOrderAsset.value = asset;
  limitOrderSide.value = 'buy';
  limitOrderAmount.value = '';
  limitOrderPriceBch.value = '';
  limitOrderPriceUsd.value = '';
  limitOrderQuoteText.value = '';
  isQuotingLimitOrder.value = false;
  autoSpotGridEnabled.value = false;
  autoSpotGridLowUsd.value = '';
  autoSpotGridHighUsd.value = '';
  autoSpotGridQuantity.value = String(AUTO_GRID_DEFAULT_INTERVALS);
  autoSpotGridInvestmentUsd.value = '';
  autoSpotGridTakeProfitPercent.value = AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT;
  autoSpotGridStopLossPercent.value = AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT;
  autoSpotGridDefaultsApplied.value = false;
  autoSpotGridAvailabilityRequestId++;
  autoSpotGridSpendableBchSats.value = null;
  autoSpotGridAvailableUsdCents.value = null;
  autoSpotGridAvailabilityError.value = '';
  isLoadingAutoSpotGridAvailability.value = false;
  autoSpotGridConsent.value = false;
  autoSpotGridFormError.value = '';
  limitOrderMarketPriceBchScaled.value = null;
  limitOrderBchUsdRate.value = null;
  limitOrderReferenceError.value = '';
  limitOrderReferenceUpdatedAt.value = null;
  isLoadingLimitOrderReference.value = false;
  limitOrderConsent.value = false;
  limitOrderFormError.value = '';
  tradeSheetTab.value = tab;
  activeOverlayScreen.value = 'limit-order';
  if (limitOrderReferenceTimer) clearInterval(limitOrderReferenceTimer);
  void refreshLimitOrderReferencePrice();
  limitOrderReferenceTimer = setInterval(
    () => {
      void refreshLimitOrderReferencePrice();
      if (autoSpotGridEnabled.value) void refreshAutoSpotGridAvailability();
    },
    LIMIT_ORDER_REFERENCE_REFRESH_INTERVAL_MS,
  );
}

function closeLimitOrder() {
  if (activeOverlayScreen.value === 'limit-order') activeOverlayScreen.value = 'none';
  if (limitOrderReferenceTimer) clearInterval(limitOrderReferenceTimer);
  limitOrderReferenceTimer = null;
  limitOrderReferenceRequestId++;
  autoSpotGridAvailabilityRequestId++;
  isLoadingLimitOrderReference.value = false;
  isLoadingAutoSpotGridAvailability.value = false;
  autoSpotGridSpendableBchSats.value = null;
  autoSpotGridAvailableUsdCents.value = null;
  autoSpotGridAvailabilityError.value = '';
  limitOrderAsset.value = null;
  limitOrderFormError.value = '';
}

// One entry point for limit orders and grids: show what's running if anything is, otherwise start on Create.
function openOrdersAndGrids(asset: AssetItem) {
  const category = asset.category;
  const running = category
    ? autoSpotGrids.value.filter((grid) => grid.category === category && !isAutoSpotGridFinished(grid)).length
      + limitOrders.value.filter((order) => order.category === category && isLimitOrderRunning(order)).length
    : 0;
  openLimitOrder(asset, running > 0 ? 'running' : 'create');
}

// --- Orders & grids token picker ------------------------------------------
const ORDERS_PICKER_SEARCH_DEBOUNCE_MS = 300;
const ORDERS_PICKER_METADATA_CONCURRENCY = 4;

function ordersAndGridsBlocker(): string | null {
  if (!activeWallet.value || activeWallet.value.network !== NetworkType.Mainnet) return 'Limit orders are available on Mainnet only';
  if (!(activeWallet.value instanceof Wallet || activeWallet.value instanceof HDWallet)) return 'This wallet type cannot sign automatic limit orders';
  if (!limitOrdersStorageAvailable) return 'Limit orders are disabled because browser storage is unavailable';
  return null;
}

function openOrdersPicker() {
  const blocker = ordersAndGridsBlocker();
  if (blocker) {
    status.value = blocker;
    return;
  }
  ordersPickerQuery.value = '';
  ordersPickerResults.value = [];
  ordersPickerError.value = '';
  ordersPickerPreparing.value = null;
  activeOverlayScreen.value = 'orders-picker';
  void loadOrdersPickerTokens();
}

function closeOrdersPicker() {
  if (activeOverlayScreen.value === 'orders-picker') activeOverlayScreen.value = 'none';
  if (ordersPickerTimer) clearTimeout(ordersPickerTimer);
  ordersPickerTimer = null;
  ordersPickerAbort?.abort();
  ordersPickerAbort = null;
  ordersPickerRequestId++;
  isLoadingOrdersPicker.value = false;
  ordersPickerPreparing.value = null;
}

function onOrdersPickerInput() {
  if (ordersPickerTimer) clearTimeout(ordersPickerTimer);
  ordersPickerTimer = setTimeout(() => void loadOrdersPickerTokens(), ORDERS_PICKER_SEARCH_DEBOUNCE_MS);
}

async function loadOrdersPickerTokens() {
  const requestId = ++ordersPickerRequestId;
  ordersPickerAbort?.abort();
  const controller = new AbortController();
  ordersPickerAbort = controller;
  const timeout = setTimeout(() => controller.abort(), 10_000);
  isLoadingOrdersPicker.value = true;
  ordersPickerError.value = '';
  try {
    const queryText = ordersPickerQuery.value.trim();
    let results: CauldronListedToken[];
    if (isCauldronTokenId(queryText)) {
      // A pasted token ID: look it up directly instead of searching names.
      const category = queryText.toLowerCase();
      results = await fetchCauldronTokensByIds(CAULDRON_INDEXER_URL, [category], controller.signal);
      if (results.length === 0) {
        // Not in the cached list: it can still be tradable if it has a live Cauldron price.
        const market = await fetchCauldronTokenMarket(CAULDRON_INDEXER_URL, category, Date.now() / 1000, controller.signal);
        if (market.priceSats !== null) results = [{ category, name: fallbackTokenName(category) }];
      }
    } else {
      results = await fetchCauldronTokens(CAULDRON_INDEXER_URL, { query: queryText, limit: queryText ? undefined : CAULDRON_TOKEN_LIST_BROWSE_LIMIT, signal: controller.signal });
    }
    if (requestId !== ordersPickerRequestId) return;
    ordersPickerResults.value = results;
    const tvl = { ...ordersPickerTvlSats.value };
    for (const token of results) if (token.tvlSats !== undefined) tvl[token.category] = token.tvlSats;
    ordersPickerTvlSats.value = tvl;
    void hydrateOrdersPickerMetadata(results, requestId);
    void hydrateOrdersPickerMarket(requestId);
  } catch (error) {
    if (requestId !== ordersPickerRequestId) return;
    ordersPickerResults.value = [];
    ordersPickerError.value = controller.signal.aborted
      ? 'Cauldron took too long to respond. Try again.'
      : `Could not load Cauldron tokens: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    clearTimeout(timeout);
    if (requestId === ordersPickerRequestId) isLoadingOrdersPicker.value = false;
  }
}

// Icons live in the BCMR registry, not the indexer list, so fill them in a few at a time.
async function hydrateOrdersPickerMetadata(tokens: CauldronListedToken[], requestId: number) {
  const queue = tokens.map((token) => token.category).filter((category) => !tokenNameCache.value[category]);
  if (queue.length === 0) return;
  const worker = async () => {
    for (let category = queue.shift(); category; category = queue.shift()) {
      if (requestId !== ordersPickerRequestId) return;
      await fetchTokenName(category);
    }
  };
  await Promise.all(Array.from({ length: ORDERS_PICKER_METADATA_CONCURRENCY }, worker));
  try {
    persistTokenNameCache();
  } catch {
    // Cache persistence is best effort; the icons are already in memory.
  }
}

const ORDERS_PICKER_MARKET_TTL_MS = 60_000;
const ORDERS_PICKER_MARKET_CONCURRENCY = 5;

// Price, 24h change and TVL for everything visible in the picker (listed tokens and tokens in the wallet).
async function hydrateOrdersPickerMarket(requestId: number) {
  const categories = [...new Set([
    ...ordersPickerWalletRows.value.map((asset) => asset.category),
    ...ordersPickerResults.value.map((token) => token.category),
  ])].filter((category): category is string => !!category);

  // Tokens we hold may not be in the current list page, so ask for their TVL directly.
  const needTvl = categories.filter((category) => ordersPickerTvlSats.value[category] === undefined
    && tokenList.value.some((token) => token.category === category));
  if (needTvl.length > 0) {
    void fetchCauldronTokensByIds(CAULDRON_INDEXER_URL, needTvl.slice(0, 50))
      .then((tokens) => {
        if (requestId !== ordersPickerRequestId) return;
        const tvl = { ...ordersPickerTvlSats.value };
        for (const token of tokens) if (token.tvlSats !== undefined) tvl[token.category] = token.tvlSats;
        ordersPickerTvlSats.value = tvl;
      })
      .catch(() => undefined); // TVL is informational; the row just omits it
  }

  const now = Date.now();
  const queue = categories.filter((category) => now - (ordersPickerMarketFetchedAt.get(category) ?? 0) > ORDERS_PICKER_MARKET_TTL_MS);
  const worker = async () => {
    for (let category = queue.shift(); category; category = queue.shift()) {
      if (requestId !== ordersPickerRequestId) return;
      try {
        const market = await fetchCauldronTokenMarket(CAULDRON_INDEXER_URL, category, Date.now() / 1000);
        if (requestId !== ordersPickerRequestId) return;
        ordersPickerMarketFetchedAt.set(category, Date.now());
        ordersPickerMarket.value = { ...ordersPickerMarket.value, [category]: market };
      } catch {
        // Network hiccup: leave this row without a price and retry on the next open.
      }
    }
  };
  await Promise.all(Array.from({ length: ORDERS_PICKER_MARKET_CONCURRENCY }, worker));
}

// Decimals used ONLY for display; never falls back to 0 the way order setup must refuse to.
function ordersPickerDisplayDecimals(category?: string): number | undefined {
  if (!category) return undefined;
  const held = tokenList.value.find((token) => token.category === category);
  if (held) return held.decimals;
  return tokenNameCache.value[category]?.decimals ?? ordersPickerResults.value.find((token) => token.category === category)?.decimals;
}

function formatOrdersPickerCompactUsd(value: number): string {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function ordersPickerPriceText(category?: string): string | null {
  const rate = bchUsdRate.value;
  const market = category ? ordersPickerMarket.value[category] : undefined;
  const decimals = ordersPickerDisplayDecimals(category);
  if (rate === null || !market || market.priceSats === null || decimals === undefined) return null;
  const usd = (market.priceSats * 10 ** decimals / 100_000_000) * rate;
  return Number.isFinite(usd) ? formatLimitOrderUsdPrice(usd) : null;
}

function ordersPickerTvlText(category?: string): string | null {
  const rate = bchUsdRate.value;
  const tvlSats = category ? ordersPickerTvlSats.value[category] : undefined;
  if (rate === null || tvlSats === undefined) return null;
  return `TVL ${formatOrdersPickerCompactUsd((tvlSats / 100_000_000) * rate)}`;
}

function ordersPickerChange(category?: string): { text: string; tone: 'positive' | 'negative' | '' } | null {
  const change = category ? ordersPickerMarket.value[category]?.change24hPercent : null;
  if (change === null || change === undefined || !Number.isFinite(change)) return null;
  const rounded = Math.abs(change) >= 100 ? Math.round(change) : Math.round(change * 10) / 10;
  return {
    text: `${rounded > 0 ? '+' : ''}${rounded}% 24h`,
    tone: rounded > 0 ? 'positive' : rounded < 0 ? 'negative' : '',
  };
}

function ordersPickerAssetItem(token: CauldronListedToken, decimals?: number): AssetItem {
  const held = tokenList.value.find((item) => item.category === token.category);
  if (held) return toTokenAssetItem(held);
  const meta = tokenNameCache.value[token.category];
  const resolvedDecimals = decimals ?? meta?.decimals ?? token.decimals ?? 0;
  return {
    key: `asset-token-${token.category}`,
    kind: 'token',
    displayName: meta?.name ?? token.name,
    symbol: meta?.symbol ?? token.symbol,
    iconUri: meta?.iconUri,
    usdValueText: '--',
    cauldronPriceText: '--',
    amountText: formatTokenAmount(0n, resolvedDecimals),
    canSend: false,
    category: token.category,
    decimals: resolvedDecimals,
    fungibleAmount: 0n,
  };
}

const ordersPickerQueryNormalized = computed(() => ordersPickerQuery.value.trim().toLowerCase());

// Tokens this wallet already holds, filtered locally so they appear instantly and work offline.
const ordersPickerWalletRows = computed<AssetItem[]>(() => {
  const query = ordersPickerQueryNormalized.value;
  return sortTokensForDisplay(tokenList.value.filter((token) => token.fungibleAmount > 0n))
    .filter((token) => !query
      || token.displayName.toLowerCase().includes(query)
      || (token.symbol ?? '').toLowerCase().includes(query)
      || token.category.startsWith(query))
    .map((token) => toTokenAssetItem(token));
});

const ordersPickerMarketRows = computed<AssetItem[]>(() => {
  const held = new Set(ordersPickerWalletRows.value.map((asset) => asset.category));
  return ordersPickerResults.value
    .filter((token) => !held.has(token.category))
    .map((token) => ordersPickerAssetItem(token));
});

// Browse filters shown as chips when the search box is empty.
type OrdersPickerFilter = 'movers' | 'steady' | 'wallet' | 'registered' | 'tvl';
const ORDERS_PICKER_FILTERS: { id: OrdersPickerFilter; label: string; hint: string }[] = [
  { id: 'movers', label: 'Top movers', hint: 'Biggest 24h price moves among tokens with real liquidity. Grids need a token that is moving.' },
  { id: 'steady', label: 'Steady', hint: 'Calm over the last 24h with real liquidity. Tighter ranges suit grids.' },
  { id: 'wallet', label: 'In wallet', hint: 'Tokens you already hold.' },
  { id: 'registered', label: 'Registered', hint: 'Has a name, symbol and icon in the Paytaca BCMR registry. A registry entry is not a safety audit.' },
  { id: 'tvl', label: 'Top TVL', hint: 'Deepest Cauldron pools first. More liquidity means less price impact.' },
];
const ordersPickerFilter = ref<OrdersPickerFilter>('movers');
const ORDERS_PICKER_MIN_TVL_SATS = 100_000_000; // 1 BCH of liquidity, so thin pools are not ranked as movers/steady
const ORDERS_PICKER_STEADY_MAX_CHANGE_PERCENT = 3;
const ORDERS_PICKER_FILTER_ROW_LIMIT = 12;

const ordersPickerActiveFilter = computed(() => ORDERS_PICKER_FILTERS.find((filter) => filter.id === ordersPickerFilter.value) ?? ORDERS_PICKER_FILTERS[0]);

function ordersPickerIsRegistered(category: string): boolean {
  const meta = tokenNameCache.value[category];
  return !!meta?.symbol && !!meta.iconUri;
}

// Listed tokens joined with price, 24h change and TVL (each fills in as the market data arrives).
const ordersPickerRanked = computed(() => ordersPickerResults.value.map((token) => ({
  token,
  change: ordersPickerMarket.value[token.category]?.change24hPercent ?? null,
  price: ordersPickerMarket.value[token.category]?.priceSats ?? null,
  tvl: ordersPickerTvlSats.value[token.category],
})));

const ordersPickerFilterRows = computed<AssetItem[]>(() => {
  switch (ordersPickerFilter.value) {
    case 'wallet':
      return ordersPickerWalletRows.value;
    case 'movers':
      return ordersPickerRanked.value
        .filter((entry) => entry.change !== null && Number.isFinite(entry.change) && entry.price !== null
          && entry.tvl !== undefined && entry.tvl >= ORDERS_PICKER_MIN_TVL_SATS)
        .sort((a, b) => Math.abs(b.change as number) - Math.abs(a.change as number))
        .slice(0, ORDERS_PICKER_FILTER_ROW_LIMIT)
        .map((entry) => ordersPickerAssetItem(entry.token));
    case 'steady':
      return ordersPickerRanked.value
        .filter((entry) => entry.change !== null && Math.abs(entry.change) <= ORDERS_PICKER_STEADY_MAX_CHANGE_PERCENT && entry.price !== null
          && entry.tvl !== undefined && entry.tvl >= ORDERS_PICKER_MIN_TVL_SATS)
        .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0))
        .slice(0, ORDERS_PICKER_FILTER_ROW_LIMIT)
        .map((entry) => ordersPickerAssetItem(entry.token));
    case 'registered':
      return ordersPickerRanked.value
        .filter((entry) => ordersPickerIsRegistered(entry.token.category))
        .map((entry) => ordersPickerAssetItem(entry.token));
    case 'tvl':
    default:
      return ordersPickerResults.value.map((token) => ordersPickerAssetItem(token));
  }
});

// Movers and Steady are grid suggestions, so they open the sheet with Auto Spot Grid already on.
const ordersPickerFilterPrefersGrid = computed(() => ordersPickerFilter.value === 'movers' || ordersPickerFilter.value === 'steady');

function ordersPickerRowSub(asset: AssetItem): string {
  if (ordersPickerPreparing.value === asset.category) return 'Checking token details…';
  if (ordersPickerFilter.value === 'wallet') return `${tokenTicker(asset)} · ${assetAmountLabel(asset)}`;
  return asset.symbol || `${asset.category?.slice(0, 8)}…`;
}

const ordersPickerFilterEmptyText = computed(() => {
  if (ordersPickerFilter.value === 'wallet') return 'You do not hold any tokens yet.';
  if (isLoadingOrdersPicker.value) return 'Loading Cauldron tokens…';
  if (ordersPickerFilter.value === 'registered') return 'No registered tokens found yet. Registry lookups may still be loading.';
  if (ordersPickerFilter.value === 'movers' || ordersPickerFilter.value === 'steady') return 'Waiting for prices… nothing matches yet.';
  return 'No Cauldron tokens found.';
});

function ordersPickerRunningCount(category?: string): number {
  if (!category) return 0;
  return autoSpotGrids.value.filter((grid) => grid.category === category && !isAutoSpotGridFinished(grid)).length
    + limitOrders.value.filter((order) => order.category === category && isLimitOrderRunning(order)).length;
}

async function selectOrdersPickerToken(asset: AssetItem, preferGrid = false) {
  const category = asset.category;
  if (!category || ordersPickerPreparing.value) return;
  const held = tokenList.value.find((item) => item.category === category);
  if (held) {
    closeOrdersPicker();
    openOrdersAndGrids(toTokenAssetItem(held));
    if (preferGrid && tradeSheetTab.value === 'create') autoSpotGridEnabled.value = true;
    return;
  }

  // A token the wallet does not hold has no on-chain decimals we already trust, and a wrong value
  // would mis-size every order. Use the registry value, require the indexer to agree if it has one,
  // and refuse when neither is available.
  const listed = ordersPickerResults.value.find((token) => token.category === category);
  ordersPickerPreparing.value = category;
  try {
    await fetchTokenName(category);
    try {
      persistTokenNameCache();
    } catch {
      // best effort
    }
    const meta = tokenNameCache.value[category];
    const indexerDecimals = listed?.decimals;
    if (meta && indexerDecimals !== undefined && meta.decimals !== indexerDecimals) {
      status.value = `Cannot trade ${asset.displayName}: its registry and Cauldron disagree on decimals (${meta.decimals} vs ${indexerDecimals})`;
      return;
    }
    const decimals = meta?.decimals ?? indexerDecimals;
    if (decimals === undefined) {
      status.value = `Cannot trade ${asset.displayName}: its decimals could not be confirmed. Check your connection and try again.`;
      return;
    }
    if (activeOverlayScreen.value !== 'orders-picker') return; // closed while we were resolving
    const resolved = ordersPickerAssetItem(listed ?? { category, name: asset.displayName, symbol: asset.symbol }, decimals);
    closeOrdersPicker();
    openOrdersAndGrids(resolved);
    if (preferGrid && tradeSheetTab.value === 'create') autoSpotGridEnabled.value = true;
  } finally {
    ordersPickerPreparing.value = null;
  }
}

// Each grid's Activity section is open by default and stays as the user left it across tabs and refreshes.
const gridActivityCollapsed = ref<Record<string, boolean>>({});

function isGridActivityOpen(gridId: string): boolean {
  return !gridActivityCollapsed.value[gridId];
}

function onGridActivityToggle(gridId: string, event: Event) {
  const open = (event.target as HTMLDetailsElement).open;
  if (open === isGridActivityOpen(gridId)) return;
  gridActivityCollapsed.value = { ...gridActivityCollapsed.value, [gridId]: !open };
}

const limitOrderAssetOrders = computed(() => {
  const category = limitOrderAsset.value?.category;
  return category
    ? limitOrders.value.filter((order) => order.category === category)
    : [];
});

const autoSpotGridAssetStrategies = computed(() => {
  const category = limitOrderAsset.value?.category;
  return category
    ? autoSpotGrids.value.filter((grid) => grid.category === category)
    : [];
});

function isLimitOrderRunning(order: LimitOrder): boolean {
  return order.status !== 'filled' && order.status !== 'cancelled';
}

// Running orders are open by default (so Cancel is visible); finished ones are a single line until tapped.
function isLimitOrderExpanded(order: LimitOrder): boolean {
  return expandedActivityRows.value[order.id] ?? isLimitOrderRunning(order);
}

function toggleLimitOrderRow(order: LimitOrder) {
  expandedActivityRows.value = { ...expandedActivityRows.value, [order.id]: !isLimitOrderExpanded(order) };
}

function autoSpotGridRangeLabel(grid: AutoSpotGrid): string {
  return `${formatPriceFromUsd(Number(grid.lowPriceUsd), false)}–${formatPriceFromUsd(Number(grid.highPriceUsd))}`;
}

const tradeRunningGrids = computed(() => autoSpotGridAssetStrategies.value.filter((grid) => !isAutoSpotGridFinished(grid)));
const tradeHistoryGrids = computed(() => autoSpotGridAssetStrategies.value.filter(isAutoSpotGridFinished));
const tradeRunningOrders = computed(() => limitOrderAssetOrders.value.filter(isLimitOrderRunning));
const tradeHistoryOrders = computed(() => limitOrderAssetOrders.value.filter((order) => !isLimitOrderRunning(order)));
const tradeRunningCount = computed(() => tradeRunningGrids.value.length + tradeRunningOrders.value.length);
const tradeHistoryCount = computed(() => tradeHistoryGrids.value.length + tradeHistoryOrders.value.length);

// --- Clearing history (filled / completed / cancelled records) ---------------
// Only terminal records are ever deleted: orders that are filled or cancelled, grids that are completed or
// cancelled. This removes the record from this app's list; trades already made stay on-chain.
function historyOrderMatches(order: LimitOrder, scope: HistoryClearScope): boolean {
  if (isLimitOrderRunning(order)) return false;
  return scope === 'all' || (scope === 'cancelled' ? order.status === 'cancelled' : order.status === 'filled');
}

function historyGridMatches(grid: AutoSpotGrid, scope: HistoryClearScope): boolean {
  if (!isAutoSpotGridFinished(grid)) return false;
  return scope === 'all' || (scope === 'cancelled' ? grid.status === 'cancelled' : grid.status === 'completed');
}

function historyCountsFor(orders: LimitOrder[], grids: AutoSpotGrid[]) {
  return {
    cancelled: orders.filter((o) => historyOrderMatches(o, 'cancelled')).length + grids.filter((g) => historyGridMatches(g, 'cancelled')).length,
    finished: orders.filter((o) => historyOrderMatches(o, 'finished')).length + grids.filter((g) => historyGridMatches(g, 'finished')).length,
  };
}

const tradeHistoryCounts = computed(() => historyCountsFor(tradeHistoryOrders.value, tradeHistoryGrids.value));

function clearTradeHistory(scope: HistoryClearScope, orders: LimitOrder[], grids: AutoSpotGrid[]) {
  const orderIds = new Set(orders.filter((o) => historyOrderMatches(o, scope)).map((o) => o.id));
  const gridIds = new Set(grids.filter((g) => historyGridMatches(g, scope)).map((g) => g.id));
  const total = orderIds.size + gridIds.size;
  if (total === 0) return;
  const what = scope === 'cancelled' ? 'cancelled' : scope === 'finished' ? 'finished' : 'cancelled and finished';
  if (!window.confirm(`Delete ${total} ${what} record${total === 1 ? '' : 's'} from history?\n\nThis only clears the list in this app. Trades that already happened stay on-chain and in your wallet activity. Running orders and grids are not touched.`)) return;

  const previousOrders = limitOrders.value;
  const previousGrids = autoSpotGrids.value;
  // Re-check against the live lists so nothing that is running again can be removed.
  limitOrders.value = previousOrders.filter((o) => !(orderIds.has(o.id) && historyOrderMatches(o, scope)));
  autoSpotGrids.value = previousGrids.filter((g) => !(gridIds.has(g.id) && historyGridMatches(g, scope)));
  try {
    if (orderIds.size > 0) persistLimitOrders();
    if (gridIds.size > 0) persistAutoSpotGrids();
  } catch (error) {
    limitOrders.value = previousOrders;
    autoSpotGrids.value = previousGrids;
    try {
      persistLimitOrders();
      persistAutoSpotGrids();
    } catch {
      // Storage is unavailable; the lists in memory are back to what they were.
    }
    status.value = `Could not clear history: ${error instanceof Error ? error.message : String(error)}`;
    return;
  }
  const removed = (previousOrders.length - limitOrders.value.length) + (previousGrids.length - autoSpotGrids.value.length);
  status.value = `Cleared ${removed} history record${removed === 1 ? '' : 's'}.`;
}

function clearSheetHistory(scope: HistoryClearScope) {
  clearTradeHistory(scope, tradeHistoryOrders.value, tradeHistoryGrids.value);
}
const tradeSheetGrids = computed(() =>
  tradeSheetTab.value === 'running' ? tradeRunningGrids.value : tradeSheetTab.value === 'history' ? tradeHistoryGrids.value : [],
);
const tradeSheetOrders = computed(() =>
  tradeSheetTab.value === 'running' ? tradeRunningOrders.value : tradeSheetTab.value === 'history' ? tradeHistoryOrders.value : [],
);

// --- All orders & grids overview (every token, one place) ------------------
type OrdersOverviewTab = 'running' | 'history';
type OrdersOverviewKind = 'all' | 'orders' | 'grids';
type OrdersOverviewItem =
  | { kind: 'order'; id: string; createdAt: number; updatedAt: number; order: LimitOrder }
  | { kind: 'grid'; id: string; createdAt: number; updatedAt: number; grid: AutoSpotGrid };

const ordersOverviewTab = ref<OrdersOverviewTab>('running');
const ordersOverviewKind = ref<OrdersOverviewKind>('all');

// --- Price display unit (USD or BCH) for limit orders & grids --------------
// Orders are stored in BCH per token and grids in USD per token. This only changes how prices are
// shown (and which price box is primary when creating an order); it never changes what is traded.
type PriceDisplayUnit = 'usd' | 'bch';
const ORDER_PRICE_UNIT_STORAGE_KEY = 'purze.orderPriceUnit.v1';

function loadOrderPriceUnit(): PriceDisplayUnit {
  try {
    return localStorage.getItem(ORDER_PRICE_UNIT_STORAGE_KEY) === 'bch' ? 'bch' : 'usd';
  } catch {
    return 'usd';
  }
}

const orderPriceUnit = ref<PriceDisplayUnit>(loadOrderPriceUnit());

function setOrderPriceUnit(unit: PriceDisplayUnit) {
  orderPriceUnit.value = unit;
  try {
    localStorage.setItem(ORDER_PRICE_UNIT_STORAGE_KEY, unit);
  } catch {
    // best effort
  }
}

// Decimal places for displayed prices: Auto (compact, significant digits) or a fixed 2 / 4 / 8.
const ORDER_PRICE_DECIMALS_STORAGE_KEY = 'purze.orderPriceDecimals.v1';
function loadOrderPriceDecimals(): PriceDecimals {
  try {
    const stored = localStorage.getItem(ORDER_PRICE_DECIMALS_STORAGE_KEY);
    return stored === '2' ? 2 : stored === '4' ? 4 : stored === '8' ? 8 : 'auto';
  } catch {
    return 'auto';
  }
}

const orderPriceDecimals = ref<PriceDecimals>(loadOrderPriceDecimals());

function setOrderPriceDecimals(decimals: PriceDecimals) {
  orderPriceDecimals.value = decimals;
  try {
    localStorage.setItem(ORDER_PRICE_DECIMALS_STORAGE_KEY, String(decimals));
  } catch {
    // best effort
  }
}

/** USD per BCH used only for converting displayed prices. */
const orderPriceRate = computed(() => limitOrderBchUsdRate.value ?? bchUsdRate.value);
/** The unit actually shown: falls back to BCH while no BCH/USD rate is available. */
const orderPriceUnitEffective = computed<PriceDisplayUnit>(() => {
  const rate = orderPriceRate.value;
  return orderPriceUnit.value === 'usd' && rate !== null && rate > 0 ? 'usd' : 'bch';
});

function bchPriceToUsdNumber(bchText: string): number | null {
  const rate = orderPriceRate.value;
  const bch = Number(bchText);
  if (rate === null || !(rate > 0) || !Number.isFinite(bch) || bch < 0) return null;
  return bch * rate;
}

/** A BCH-per-token price in the chosen unit, compact for lists. */
function formatPriceFromBch(bchText: string, withUnit = true): string {
  if (orderPriceUnitEffective.value === 'usd') {
    const usd = bchPriceToUsdNumber(bchText);
    if (usd !== null) return formatCompactUsdPrice(usd, orderPriceDecimals.value);
  }
  return `${formatPriceDecimalText(bchText, orderPriceDecimals.value)}${withUnit ? ' BCH' : ''}`;
}

/** A USD-per-token price in the chosen unit, compact for lists. */
function formatPriceFromUsd(usd: number, withUnit = true): string {
  const rate = orderPriceRate.value;
  if (orderPriceUnitEffective.value === 'usd' || rate === null || !(rate > 0) || !Number.isFinite(usd)) {
    return formatCompactUsdPrice(usd, orderPriceDecimals.value);
  }
  return `${formatPriceDecimalText((usd / rate).toFixed(LIMIT_PRICE_DECIMALS), orderPriceDecimals.value)}${withUnit ? ' BCH' : ''}`;
}

/** Detail rows show the chosen unit first and the other one in brackets. */
function formatLimitPriceDetail(bchText: string): string {
  const usd = bchPriceToUsdNumber(bchText);
  if (usd === null) return `${formatPriceDecimalText(bchText, orderPriceDecimals.value)} BCH / token`;
  const usdText = formatCompactUsdPrice(usd, orderPriceDecimals.value);
  return orderPriceUnitEffective.value === 'usd'
    ? `${usdText} / token (${formatPriceDecimalText(bchText, orderPriceDecimals.value)} BCH)`
    : `${formatPriceDecimalText(bchText, orderPriceDecimals.value)} BCH / token (${usdText})`;
}

function formatTriggerPriceDetail(priceUsdScaled: bigint): string {
  const usd = Number(priceUsdScaled) / 10 ** GRID_PRICE_DECIMALS;
  if (orderPriceUnitEffective.value === 'usd') return `$${formatFixedDecimal(priceUsdScaled, GRID_PRICE_DECIMALS)} / token`;
  return `${formatPriceFromUsd(usd)} / token (${formatCompactUsdPrice(usd, orderPriceDecimals.value)})`;
}

// --- Token icons for orders & grids ----------------------------------------
function orderIconUri(category: string): string | undefined {
  return tokenNameCache.value[category]?.iconUri ?? tokenList.value.find((token) => token.category === category)?.iconUri;
}

function isOrderIconVisible(category: string): boolean {
  const uri = orderIconUri(category);
  return !!uri && !failedIconUris.value[uri] && failedAssetIcons.value[`order-icon-${category}`] !== true;
}

function onOrderIconError(evt: Event, category: string) {
  onAssetIconError(evt, `order-icon-${category}`, orderIconUri(category));
}

// Icons live in the BCMR registry; load the ones we have not seen yet (e.g. tokens no longer held).
async function ensureOrdersTokenMetadata() {
  const categories = new Set<string>();
  for (const order of limitOrders.value) categories.add(order.category);
  for (const grid of autoSpotGrids.value) categories.add(grid.category);
  const missing = [...categories].filter(
    (category) => !tokenNameCache.value[category] && !tokenList.value.some((token) => token.category === category && token.iconUri),
  );
  if (!missing.length) return;
  await Promise.all(missing.slice(0, 20).map((category) => fetchTokenName(category).catch(() => undefined)));
  try {
    persistTokenNameCache();
  } catch {
    // best effort
  }
}

function usdNumberToInputText(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '';
  const trim = (text: string) => (text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text);
  const precise = usd.toPrecision(6);
  if (!precise.includes('e')) return trim(precise);
  const exponent = Math.floor(Math.log10(usd));
  return exponent >= 0 ? String(Math.round(usd)) : trim(usd.toFixed(Math.min(100, 5 - exponent)));
}

const ordersOverviewRunningItems = computed<OrdersOverviewItem[]>(() => [
  ...limitOrders.value.filter(isLimitOrderRunning).map((order): OrdersOverviewItem => ({ kind: 'order', id: order.id, createdAt: order.createdAt, updatedAt: order.updatedAt ?? order.createdAt, order })),
  ...autoSpotGrids.value.filter((grid) => !isAutoSpotGridFinished(grid)).map((grid): OrdersOverviewItem => ({ kind: 'grid', id: grid.id, createdAt: grid.createdAt, updatedAt: grid.updatedAt ?? grid.createdAt, grid })),
]);
const ordersOverviewHistoryItems = computed<OrdersOverviewItem[]>(() => [
  ...limitOrders.value.filter((order) => !isLimitOrderRunning(order)).map((order): OrdersOverviewItem => ({ kind: 'order', id: order.id, createdAt: order.createdAt, updatedAt: order.updatedAt ?? order.createdAt, order })),
  ...autoSpotGrids.value.filter(isAutoSpotGridFinished).map((grid): OrdersOverviewItem => ({ kind: 'grid', id: grid.id, createdAt: grid.createdAt, updatedAt: grid.updatedAt ?? grid.createdAt, grid })),
]);
const ordersOverviewItems = computed(() => {
  const source = ordersOverviewTab.value === 'running' ? ordersOverviewRunningItems.value : ordersOverviewHistoryItems.value;
  return source
    .filter((item) => ordersOverviewKind.value === 'all' || (ordersOverviewKind.value === 'orders' ? item.kind === 'order' : item.kind === 'grid'))
    // Steady order: rows must not jump around while grids keep updating. Running items keep the order they
    // were started in (new ones join at the bottom); finished items no longer change, so newest-finished first.
    .sort((a, b) => (ordersOverviewTab.value === 'running'
      ? a.createdAt - b.createdAt
      : b.updatedAt - a.updatedAt) || a.id.localeCompare(b.id));
});
const ordersOverviewRunningCount = computed(() => ordersOverviewRunningItems.value.length);
const ordersOverviewHistoryCount = computed(() => ordersOverviewHistoryItems.value.length);
// History actions follow the list on screen (including the type filter), so "All" means all that is shown.
const ordersOverviewHistoryCounts = computed(() => historyCountsFor(
  ordersOverviewItems.value.flatMap((item) => (item.kind === 'order' ? [item.order] : [])),
  ordersOverviewItems.value.flatMap((item) => (item.kind === 'grid' ? [item.grid] : [])),
));

function clearOverviewHistory(scope: HistoryClearScope) {
  clearTradeHistory(
    scope,
    ordersOverviewItems.value.flatMap((item) => (item.kind === 'order' ? [item.order] : [])),
    ordersOverviewItems.value.flatMap((item) => (item.kind === 'grid' ? [item.grid] : [])),
  );
}
const ordersOverviewCancellableOrders = computed(() =>
  ordersOverviewItems.value.flatMap((item) => item.kind === 'order' && ['active', 'failed', 'interrupted', 'partial'].includes(item.order.status) ? [item.order] : []),
);

const ordersReturnScreen = ref<'dashboard' | 'token'>('dashboard');

function openOrdersOverview() {
  const blocker = ordersAndGridsBlocker();
  if (blocker) {
    status.value = blocker;
    return;
  }
  ordersReturnScreen.value = activeScreen.value === 'token' ? 'token' : 'dashboard';
  ordersOverviewTab.value = ordersOverviewRunningCount.value > 0 ? 'running' : 'history';
  ordersOverviewKind.value = 'all';
  activeOverlayScreen.value = 'none';
  activeScreen.value = 'orders';
  window.scrollTo({ top: 0 });
  void ensureOrdersTokenMetadata();
}

function closeOrdersOverview() {
  if (activeScreen.value !== 'orders') return;
  activeScreen.value = ordersReturnScreen.value === 'token' && detailAsset.value ? 'token' : 'dashboard';
}

function ordersOverviewTokenLabel(item: OrdersOverviewItem): string {
  const source = item.kind === 'order' ? item.order : item.grid;
  return source.symbol || source.displayName;
}

function ordersOverviewWalletNote(item: OrdersOverviewItem): string {
  const source = item.kind === 'order' ? item.order : item.grid;
  if (source.status !== 'active') return '';
  if (!walletNames.value.includes(source.walletName)) return `Paused: wallet “${source.walletName}” is no longer on this device`;
  return source.walletName !== activeWalletName.value ? `Runs in the background with wallet “${source.walletName}”` : '';
}

// Opens the full token sheet (details, activity, cancel/stop) for one entry.
function overviewCompactUsd(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumSignificantDigits: 3 }).format(value);
}

function ordersOverviewPriceText(item: OrdersOverviewItem): string {
  if (item.kind === 'order') return formatPriceFromBch(item.order.limitPriceBch);
  return formatPriceFromUsd(Number(item.grid.lowPriceUsd));
}

/** Second line of the Price cell: a grid's upper bound, or an order's size. */
function ordersOverviewPriceSub(item: OrdersOverviewItem): string {
  if (item.kind === 'order') return ordersOverviewSubText(item);
  return `to ${formatPriceFromUsd(Number(item.grid.highPriceUsd))}`;
}

function ordersOverviewCategory(item: OrdersOverviewItem): string {
  return item.kind === 'order' ? item.order.category : item.grid.category;
}

function ordersOverviewSubText(item: OrdersOverviewItem): string {
  return item.kind === 'order' ? formatCompactTokenAmount(BigInt(item.order.amountRaw), item.order.decimals) : `${item.grid.gridQuantity} intervals`;
}

function ordersOverviewStatusText(item: OrdersOverviewItem): string {
  return item.kind === 'order' ? item.order.status : autoSpotGridStatusLabel(item.grid);
}

function ordersOverviewStatusSub(item: OrdersOverviewItem): string {
  if (item.kind === 'order') return new Date(item.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const pnl = autoSpotGridPnlSummary(item.grid);
  return pnl === null ? '—' : gridPnlSatsText(pnl.totalSats);
}

function ordersOverviewStatusTone(item: OrdersOverviewItem): string {
  if (item.kind === 'order') return '';
  return gridPnlTone(autoSpotGridPnlSummary(item.grid)?.totalSats);
}

/** Combined P/L of the grids currently listed in the overview. */
const ordersOverviewGridPnl = computed(() => {
  let totalSats = 0n;
  let investedSats = 0n;
  let count = 0;
  for (const item of ordersOverviewItems.value) {
    if (item.kind !== 'grid') continue;
    const pnl = autoSpotGridPnlSummary(item.grid);
    if (pnl === null) continue;
    totalSats += pnl.totalSats;
    investedSats += BigInt(item.grid.investmentSats);
    count += 1;
  }
  if (count === 0) return null;
  const percent = investedSats > 0n ? (Number(totalSats) / Number(investedSats)) * 100 : null;
  return { totalSats, count, percent };
});

/** Capital behind the entry: a grid's investment, or an order's size at its limit price. */
function ordersOverviewInvestedText(item: OrdersOverviewItem): string {
  if (item.kind === 'grid') {
    const usd = Number(item.grid.investmentUsd);
    return Number.isFinite(usd) && usd > 0 ? overviewCompactUsd(usd) : '—';
  }
  const order = item.order;
  const bch = (Number(order.amountRaw) / 10 ** order.decimals) * Number(order.limitPriceBch);
  if (!Number.isFinite(bch) || bch <= 0) return '—';
  const rate = limitOrderBchUsdRate.value;
  return rate === null ? `${compactDecimalText(bch.toFixed(8))} BCH` : `~${overviewCompactUsd(bch * rate)}`;
}

function ordersOverviewInvestedSub(item: OrdersOverviewItem): string {
  if (item.kind === 'order') return item.order.side === 'buy' ? 'to buy' : 'to sell';
  const done = item.grid.trades.filter((trade) => trade.status === 'completed' || trade.status === 'partial').length;
  return `${done} trade${done === 1 ? '' : 's'}`;
}

function ordersOverviewRowTitle(item: OrdersOverviewItem): string {
  const source = item.kind === 'order' ? item.order : item.grid;
  const pnl = item.kind === 'grid' ? autoSpotGridPnlSummary(item.grid) : null;
  const pnlNote = pnl === null ? '' : `P/L ${gridPnlSatsText(pnl.totalSats)} ${gridPnlPercentText(pnl.percent)}`.trim();
  return [ordersOverviewTokenLabel(item), source.walletName, ordersOverviewWalletNote(item), pnlNote, source.message].filter(Boolean).join(' · ');
}

function ordersOverviewCanCancel(item: OrdersOverviewItem): boolean {
  return ['active', 'failed', 'interrupted', 'partial'].includes((item.kind === 'order' ? item.order : item.grid).status);
}

function ordersOverviewCanResume(item: OrdersOverviewItem): boolean {
  return item.kind === 'order'
    ? (item.order.status === 'failed' || item.order.status === 'interrupted') && item.order.transactionIds.length === 0
    : item.grid.status === 'failed' || item.grid.status === 'interrupted';
}

function ordersOverviewCancel(item: OrdersOverviewItem) {
  if (item.kind === 'order') cancelLimitOrder(item.order);
  else requestStopAutoSpotGrid(item.grid);
}

function ordersOverviewResume(item: OrdersOverviewItem) {
  if (item.kind === 'order') resumeLimitOrder(item.order);
  else resumeAutoSpotGrid(item.grid);
}

function openOrdersOverviewDetail(item: OrdersOverviewItem) {
  const source = item.kind === 'order' ? item.order : item.grid;
  const asset = ordersPickerAssetItem({ category: source.category, name: source.displayName, symbol: source.symbol } as CauldronListedToken, source.decimals);
  // The list stays underneath as a page, so closing the details lands back on the same list.
  openLimitOrder(asset, ordersOverviewTab.value === 'running' ? 'running' : 'history');
}

function cancelAllOverviewOrders() {
  const targets = ordersOverviewCancellableOrders.value;
  if (!targets.length) return;
  if (!window.confirm(`Cancel ${targets.length} limit order${targets.length === 1 ? '' : 's'}? Orders that already broadcast a transaction stay on-chain. Grids are not affected.`)) return;
  for (const order of targets) cancelLimitOrder(order);
}

// After creating something, stay in the sheet and show it under Running instead of closing everything.
function showRunningAfterCreate(kind: 'order' | 'grid') {
  if (kind === 'order') {
    limitOrderAmount.value = '';
    limitOrderPriceBch.value = '';
    limitOrderPriceUsd.value = '';
    limitOrderQuoteText.value = '';
    limitOrderConsent.value = false;
    limitOrderFormError.value = '';
  } else {
    autoSpotGridInvestmentUsd.value = '';
    autoSpotGridConsent.value = false;
    autoSpotGridFormError.value = '';
  }
  tradeSheetTab.value = 'running';
}

const limitOrderMaxSpendPreview = computed(() => {
  const asset = limitOrderAsset.value;
  if (!asset || asset.decimals === undefined) return null;
  try {
    const amount = parseFixedDecimal(limitOrderAmount.value, asset.decimals);
    const price = parseFixedDecimal(limitOrderPriceBch.value, LIMIT_PRICE_DECIMALS);
    return maxSpendAtLimitSats(amount, price, asset.decimals);
  } catch {
    return null;
  }
});

const autoSpotGridPlanSummary = computed(() => {
  const rate = limitOrderBchUsdRate.value;
  const marketUsd = limitOrderMarketPriceUsd.value;
  const investmentSats = autoSpotGridInvestmentSatsPreview.value;
  if (!autoSpotGridEnabled.value || rate === null || marketUsd === null || investmentSats === null || !(marketUsd > 0)) return null;
  try {
    const quantityText = String(autoSpotGridQuantity.value).trim();
    if (!/^\d+$/.test(quantityText)) return null;
    const plan = planAutoSpotGrid(
      parseFixedDecimal(autoSpotGridLowUsd.value, GRID_PRICE_DECIMALS),
      parseFixedDecimal(autoSpotGridHighUsd.value, GRID_PRICE_DECIMALS),
      Number(quantityText),
      investmentSats,
      parseFixedDecimal(marketUsd.toFixed(GRID_PRICE_DECIMALS), GRID_PRICE_DECIMALS),
      parseFixedDecimal(autoSpotGridTakeProfitPercent.value, 2),
      parseFixedDecimal(autoSpotGridStopLossPercent.value, 2),
    );
    const usd = (sats: bigint) => formatFixedDecimal(satsToUsdCents(sats, rate), 2);
    return {
      rangeState: plan.rangeState,
      step: formatLimitOrderUsdPrice(Number(plan.stepUsdScaled) / 10 ** GRID_PRICE_DECIMALS),
      initialUsd: usd(plan.initialBuySats),
      initialBch: formatBchFromSats(plan.initialBuySats),
      reserveUsd: usd(plan.reserveSats),
      perLevelUsd: usd(plan.perLevelBuySats),
      buyLevels: plan.buyLevelsBelow,
      sellLevels: plan.sellLevelsAbove,
      takeProfitUsd: usd(plan.takeProfitSats),
      stopLossUsd: usd(plan.stopLossSats),
    };
  } catch {
    return null;
  }
});

function autoSpotGridRangeNote(grid: AutoSpotGrid): string {
  if (grid.status !== 'active' || grid.initialBuyPending || grid.lastPriceUsdScaled === undefined) return '';
  try {
    const low = parseFixedDecimal(grid.lowPriceUsd, GRID_PRICE_DECIMALS);
    const high = parseFixedDecimal(grid.highPriceUsd, GRID_PRICE_DECIMALS);
    const state = autoSpotGridRangeState(BigInt(grid.lastPriceUsdScaled), low, high);
    if (state === 'below') return `Price is below your range ($${grid.lowPriceUsd}). No new buys happen until it returns; stop loss still applies.`;
    if (state === 'above') return `Price is above your range ($${grid.highPriceUsd}). Grid sells are done and nothing more trades until it returns; take profit still applies.`;
  } catch {
    return '';
  }
  return '';
}

const limitOrderVerdict = computed<{ immediate: boolean; text: string } | null>(() => {
  const market = limitOrderMarketPriceBchScaled.value;
  if (market === null || !limitOrderPriceBch.value.trim()) return null;
  try {
    const limit = parseFixedDecimal(limitOrderPriceBch.value, LIMIT_PRICE_DECIMALS);
    const relation = limitOrderMarketRelation(limitOrderSide.value, market, limit);
    const percent = (Math.abs(Number(relation.diffBps)) / 100).toFixed(2);
    const isBuy = limitOrderSide.value === 'buy';
    if (relation.immediate) {
      return {
        immediate: true,
        text: relation.diffBps === 0n
          ? `Your limit equals the market price, so this order will ${isBuy ? 'buy' : 'sell'} immediately after you create it.`
          : `Your limit is ${percent}% ${isBuy ? 'above' : 'below'} the market, so this order will ${isBuy ? 'buy' : 'sell'} immediately after you create it. It still will not trade at a worse average price than your limit.`,
      };
    }
    return {
      immediate: false,
      text: `Waiting order: it will ${isBuy ? 'buy' : 'sell'} automatically once the market ${isBuy ? 'falls' : 'rises'} ${percent}% to your limit.`,
    };
  } catch {
    return null;
  }
});

const limitOrderPrecisionWarning = computed(() => {
  const market = limitOrderMarketPriceBchScaled.value;
  if (market === null || market >= 10_000n) return '';
  return `Limit prices are stored with 12 decimals, so this token's price has only ${market.toString().length} significant digit${market.toString().length === 1 ? '' : 's'}. Limits will be coarse; the wallet will not trade outside the limit you enter.`;
});

function setLimitPriceFromMarketOffset(percent: number) {
  const market = limitOrderMarketPriceBchScaled.value;
  if (market === null) return;
  const offsetBps = BigInt(percent) * 100n * (limitOrderSide.value === 'buy' ? -1n : 1n);
  try {
    limitOrderPriceBch.value = formatFixedDecimal(limitPriceFromMarketOffset(market, offsetBps), LIMIT_PRICE_DECIMALS);
    limitOrderPriceUsd.value = '';
    limitOrderFormError.value = '';
  } catch (error) {
    limitOrderFormError.value = error instanceof Error ? error.message : String(error);
  }
}

/** True when the limit price box takes USD (the person chose USD and a BCH/USD rate is known). */
const limitOrderPriceInUsd = computed(() => orderPriceUnit.value === 'usd' && limitOrderBchUsdRate.value !== null && limitOrderBchUsdRate.value > 0);

/** The same limit price in the other unit, shown under the box. */
const limitOrderPriceEquivalent = computed(() => {
  const bchText = limitOrderPriceBch.value.trim();
  if (!bchText) return '';
  try {
    parseFixedDecimal(bchText, LIMIT_PRICE_DECIMALS);
  } catch {
    return '';
  }
  if (limitOrderPriceInUsd.value) return `≈ ${compactDecimalText(bchText)} BCH per token`;
  const usd = bchPriceToUsdNumber(bchText);
  return usd === null ? '' : `≈ ${formatCompactUsdPrice(usd)} per token`;
});

// Keep the USD box in step when the BCH price is set another way (−5% buttons, market price, switching unit).
watch([limitOrderPriceBch, limitOrderPriceInUsd], () => {
  if (!limitOrderPriceInUsd.value) return;
  const rate = limitOrderBchUsdRate.value;
  if (rate === null) return;
  const bchText = limitOrderPriceBch.value.trim();
  if (!bchText) {
    limitOrderPriceUsd.value = '';
    return;
  }
  const typed = limitOrderPriceUsd.value.trim();
  if (typed) {
    try {
      const back = formatFixedDecimal(gridPriceBchScaledFromUsd(parseFixedDecimal(typed, GRID_PRICE_DECIMALS), rate), LIMIT_PRICE_DECIMALS);
      if (back === bchText) return; // the box already matches
    } catch {
      // fall through and refill
    }
  }
  const usd = bchPriceToUsdNumber(bchText);
  if (usd !== null) limitOrderPriceUsd.value = usdNumberToInputText(usd);
});

// A fresh BCH/USD rate re-derives the BCH limit from the USD the person typed.
watch(limitOrderBchUsdRate, () => {
  if (limitOrderPriceInUsd.value && limitOrderPriceUsd.value.trim()) onLimitOrderUsdInput();
});

function onLimitOrderUsdInput() {
  const rate = limitOrderBchUsdRate.value;
  const text = limitOrderPriceUsd.value.trim();
  if (rate === null || !text) return;
  try {
    const usdScaled = parseFixedDecimal(text, GRID_PRICE_DECIMALS);
    limitOrderPriceBch.value = formatFixedDecimal(gridPriceBchScaledFromUsd(usdScaled, rate), LIMIT_PRICE_DECIMALS);
  } catch {
    // Keep the previous BCH price until the USD text is a valid positive amount.
  }
}

async function previewLimitOrderFill() {
  limitOrderQuoteText.value = '';
  const asset = limitOrderAsset.value;
  if (!asset?.category || asset.decimals === undefined) return;
  let amountRaw: bigint;
  try {
    amountRaw = parseFixedDecimal(limitOrderAmount.value, asset.decimals);
  } catch (error) {
    limitOrderQuoteText.value = `Enter a valid token amount first: ${error instanceof Error ? error.message : String(error)}`;
    return;
  }
  const side = limitOrderSide.value;
  isQuotingLimitOrder.value = true;
  try {
    const quoteModule = await import('./lib/defi/cauldronLimitOrders');
    const quote = await quoteModule.quoteCauldronTrade(asset.category, side, amountRaw, asset.decimals);
    if (limitOrderAsset.value?.category !== asset.category) return;
    if (quote.kind === 'unavailable') {
      limitOrderQuoteText.value = `No full-amount quote right now: ${quote.message}.`;
      return;
    }
    const supply = BigInt(quote.supplyRaw);
    const demand = BigInt(quote.demandRaw);
    const average = BigInt(quote.averagePriceBchScaled);
    const bchSats = side === 'buy' ? supply : demand;
    const market = limitOrderMarketPriceBchScaled.value;
    let impact = '';
    if (market !== null && market > 0n) {
      const impactPercent = Number(((average - market) * 10_000n) / market) / 100;
      impact = ` (${impactPercent >= 0 ? '+' : ''}${impactPercent.toFixed(2)}% vs reference price)`;
    }
    let limitText = '';
    try {
      const limit = parseFixedDecimal(limitOrderPriceBch.value, LIMIT_PRICE_DECIMALS);
      limitText = isTradeWithinLimit(side, supply, demand, limit, asset.decimals)
        ? ' This is within your limit.'
        : ' This is outside your limit, so it would wait.';
    } catch {
      limitText = '';
    }
    limitOrderQuoteText.value = `Right now the full amount would ${side === 'buy' ? 'cost' : 'return'} about ${formatBchFromSats(bchSats)} BCH, an average of ${formatFixedDecimal(average, LIMIT_PRICE_DECIMALS)} BCH per token${impact}, price impact included.${limitText}`;
  } catch (error) {
    limitOrderQuoteText.value = `Could not get a quote: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    isQuotingLimitOrder.value = false;
  }
}

watch([limitOrderSide, limitOrderAmount, limitOrderPriceBch], () => {
  limitOrderQuoteText.value = '';
});

const autoSpotGridInvestmentSatsPreview = computed(() => {
  const rate = limitOrderBchUsdRate.value;
  if (rate === null || !autoSpotGridInvestmentUsd.value.trim()) return null;
  try {
    return usdCentsToSats(parseFixedDecimal(autoSpotGridInvestmentUsd.value, 2), rate);
  } catch {
    return null;
  }
});

const limitOrderCurrentPriceInput = computed(() => {
  const price = limitOrderMarketPriceBchScaled.value;
  return price === null ? '' : formatFixedDecimal(price, LIMIT_PRICE_DECIMALS);
});

const limitOrderMarketPriceUsd = computed(() => {
  const price = limitOrderMarketPriceBchScaled.value;
  const bchUsdRate = limitOrderBchUsdRate.value;
  if (price === null || bchUsdRate === null) return null;
  const value = Number(limitOrderCurrentPriceInput.value) * bchUsdRate;
  return Number.isFinite(value) ? value : null;
});

function loadSuggestedAutoSpotGridSettings(resetOtherSettings = false) {
  const marketPriceUsd = limitOrderMarketPriceUsd.value;
  if (marketPriceUsd === null || marketPriceUsd <= 0) {
    autoSpotGridFormError.value = 'A current USD reference price is required to load suggested settings';
    return;
  }
  try {
    const currentPriceUsdScaled = parseFixedDecimal(marketPriceUsd.toFixed(GRID_PRICE_DECIMALS), GRID_PRICE_DECIMALS);
    const suggestedRange = suggestAutoSpotGridPriceRange(currentPriceUsdScaled);
    autoSpotGridLowUsd.value = formatFixedDecimal(suggestedRange.lowPriceUsdScaled, GRID_PRICE_DECIMALS);
    autoSpotGridHighUsd.value = formatFixedDecimal(suggestedRange.highPriceUsdScaled, GRID_PRICE_DECIMALS);
    if (resetOtherSettings) {
      autoSpotGridQuantity.value = String(AUTO_GRID_DEFAULT_INTERVALS);
      autoSpotGridTakeProfitPercent.value = AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT;
      autoSpotGridStopLossPercent.value = AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT;
    }
    autoSpotGridDefaultsApplied.value = true;
    autoSpotGridFormError.value = '';
  } catch (error) {
    autoSpotGridFormError.value = `Could not load suggested settings: ${error instanceof Error ? error.message : String(error)}`;
  }
}

watch([autoSpotGridEnabled, limitOrderMarketPriceUsd], ([enabled, marketPriceUsd]) => {
  if (!enabled || marketPriceUsd === null || autoSpotGridDefaultsApplied.value) return;
  if (autoSpotGridLowUsd.value.trim() || autoSpotGridHighUsd.value.trim()) {
    autoSpotGridDefaultsApplied.value = true;
    return;
  }
  loadSuggestedAutoSpotGridSettings();
});

watch(autoSpotGridEnabled, (enabled) => {
  if (enabled) void refreshAutoSpotGridAvailability();
});

watch([activeWallet, activeWalletName], () => {
  if (activeOverlayScreen.value !== 'limit-order') return;
  autoSpotGridAvailabilityRequestId++;
  isLoadingAutoSpotGridAvailability.value = false;
  autoSpotGridSpendableBchSats.value = null;
  autoSpotGridAvailableUsdCents.value = null;
  autoSpotGridAvailabilityError.value = '';
  if (autoSpotGridEnabled.value) void refreshAutoSpotGridAvailability();
});

async function refreshLimitOrderReferencePrice() {
  const asset = limitOrderAsset.value;
  if (!asset?.category || asset.decimals === undefined || isLoadingLimitOrderReference.value) return;
  const category = asset.category;
  const decimals = asset.decimals;
  const requestId = ++limitOrderReferenceRequestId;
  isLoadingLimitOrderReference.value = true;
  limitOrderReferenceError.value = '';

  try {
    const [priceResult, rateResult] = await Promise.allSettled([
      fetchTokenPriceText(category).then((priceText) => {
        if (priceText === null) throw new Error('No active Cauldron pool price is available for this token');
        return marketPriceBchScaledFromSatsPerUnit(priceText, decimals);
      }),
      getBchUsdRateWithCache(),
    ]);
    if (requestId !== limitOrderReferenceRequestId || limitOrderAsset.value?.category !== category) return;

    const errors: string[] = [];
    if (priceResult.status === 'fulfilled') {
      limitOrderMarketPriceBchScaled.value = priceResult.value;
      limitOrderReferenceUpdatedAt.value = Date.now();
    } else {
      errors.push(`Token price unavailable: ${priceResult.reason instanceof Error ? priceResult.reason.message : String(priceResult.reason)}`);
    }

    if (rateResult.status === 'fulfilled') {
      limitOrderBchUsdRate.value = rateResult.value;
      bchUsdRate.value = rateResult.value;
    } else {
      errors.push(`BCH/USD conversion unavailable: ${rateResult.reason instanceof Error ? rateResult.reason.message : String(rateResult.reason)}`);
    }
    limitOrderReferenceError.value = errors.join('. ');
  } finally {
    if (requestId === limitOrderReferenceRequestId) isLoadingLimitOrderReference.value = false;
  }
}

function useCurrentLimitOrderPrice() {
  if (limitOrderCurrentPriceInput.value) limitOrderPriceBch.value = limitOrderCurrentPriceInput.value;
}

function makeAutoGridLots(
  tokenAmountRaw: bigint,
  costSats: bigint,
  sellLevelIndices: number[],
  transactionIds: string[],
): AutoSpotGridLot[] {
  const maxLots = BigInt(sellLevelIndices.length);
  const lotCount = Math.min(
    sellLevelIndices.length,
    Number(tokenAmountRaw < maxLots ? tokenAmountRaw : maxLots),
    Number(costSats < maxLots ? costSats : maxLots),
  );
  if (lotCount <= 0) throw new Error('The initial token allocation is too small to distribute across the grid');
  let remainingAmount = tokenAmountRaw;
  let remainingCost = costSats;
  return sellLevelIndices.slice(0, lotCount).map((sellLevelIndex, index) => {
    const remainingSlots = BigInt(lotCount - index);
    const amountRaw = index === lotCount - 1 ? remainingAmount : remainingAmount / remainingSlots;
    const lotCostSats = index === lotCount - 1 ? remainingCost : remainingCost / remainingSlots;
    remainingAmount -= amountRaw;
    remainingCost -= lotCostSats;
    return {
      id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
      buyLevelIndex: null,
      sellLevelIndex,
      amountRaw: amountRaw.toString(),
      costSats: lotCostSats.toString(),
      status: 'holding',
      buyTransactionIds: transactionIds,
    };
  });
}

/** Execution limit for a grid level trade: the level price, relaxed by the trade tolerance in the safe direction. */
function gridTradeLimitBchScaled(side: LimitOrderSide, levelPriceBchScaled: bigint): bigint {
  return side === 'buy'
    ? (levelPriceBchScaled * (10_000n + AUTO_GRID_TRADE_SLIPPAGE_BPS)) / 10_000n
    : (levelPriceBchScaled * (10_000n - AUTO_GRID_TRADE_SLIPPAGE_BPS)) / 10_000n;
}

function autoSpotGridLimitOrder(
  grid: AutoSpotGrid,
  side: LimitOrderSide,
  amountRaw: bigint,
  limitPriceBchScaled: bigint,
): LimitOrder {
  return {
    id: `${grid.id}-${Date.now()}`,
    walletName: grid.walletName,
    category: grid.category,
    displayName: grid.displayName,
    symbol: grid.symbol,
    decimals: grid.decimals,
    side,
    amountRaw: amountRaw.toString(),
    amountText: formatTokenAmount(amountRaw, grid.decimals),
    limitPriceBch: formatFixedDecimal(limitPriceBchScaled, LIMIT_PRICE_DECIMALS),
    status: 'active',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    transactionIds: [],
  };
}

type AutoSpotGridPnlSummary = {
  totalSats: bigint;
  realizedSats: bigint;
  unrealizedSats: bigint;
  percent: number | null;
};

/** Total P/L (as last checked), split into profit already locked in by sold lots and the rest still riding on held tokens. */
function autoSpotGridPnlSummary(grid: AutoSpotGrid): AutoSpotGridPnlSummary | null {
  if (grid.lastPnlSats === undefined) return null;
  let totalSats: bigint;
  try {
    totalSats = BigInt(grid.lastPnlSats);
  } catch {
    return null;
  }
  let realizedSats = 0n;
  for (const lot of grid.lots) {
    if (lot.status !== 'sold' || lot.proceedsSats === undefined) continue;
    realizedSats += BigInt(lot.proceedsSats) - BigInt(lot.costSats);
  }
  const investmentSats = Number(BigInt(grid.investmentSats));
  const percent = investmentSats > 0 ? (Number(totalSats) / investmentSats) * 100 : null;
  return { totalSats, realizedSats, unrealizedSats: totalSats - realizedSats, percent };
}

function gridPnlSatsText(sats: bigint): string {
  const rate = limitOrderBchUsdRate.value;
  if (rate === null) return `${sats < 0n ? '−' : sats > 0n ? '+' : ''}${formatBchFromSats(sats < 0n ? -sats : sats)} BCH`;
  const usd = (Number(sats) / 100_000_000) * rate;
  return `${usd < 0 ? '−' : usd > 0 ? '+' : ''}${overviewCompactUsd(Math.abs(usd))}`;
}

function gridPnlPercentText(percent: number | null): string {
  if (percent === null || !Number.isFinite(percent)) return '';
  return `${percent < 0 ? '−' : percent > 0 ? '+' : ''}${Math.abs(percent).toFixed(2)}%`;
}

function gridPnlTone(sats: bigint | null | undefined): string {
  if (sats === null || sats === undefined || sats === 0n) return '';
  return sats > 0n ? 'pnl-up' : 'pnl-down';
}

function autoSpotGridTradeHistory(grid: AutoSpotGrid): AutoSpotGridTrade[] {
  return [...grid.trades].sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));
}

function autoSpotGridFinishedTradeCount(grid: AutoSpotGrid): number {
  return grid.trades.filter((trade) => trade.status === 'completed').length;
}

function autoSpotGridTradeTitle(trade: AutoSpotGridTrade): string {
  if (trade.kind === 'initial') return `Initial inventory ${trade.side}`;
  if (trade.kind === 'exit') return 'Exit: sell all grid tokens';
  const level = trade.levelIndex === undefined
    ? ''
    : trade.side === 'buy' ? ` at level ${trade.levelIndex + 1}` : ` at level ${trade.levelIndex}`;
  return `Grid ${trade.side}${level}`;
}

function formatAutoSpotGridTradeTime(timestamp?: number): string {
  return timestamp === undefined ? 'Earlier trade (time not recorded)' : new Date(timestamp).toLocaleString();
}

const expandedActivityRows = ref<Record<string, boolean>>({});
const gridActivityTabs = ref<Record<string, 'open' | 'history'>>({});
const activityShowAll = ref<Record<string, boolean>>({});
const ACTIVITY_COLLAPSED_ROWS = 8;

function toggleActivityRow(id: string) {
  expandedActivityRows.value = { ...expandedActivityRows.value, [id]: !expandedActivityRows.value[id] };
}

function gridActivityTab(gridId: string): 'open' | 'history' {
  return gridActivityTabs.value[gridId] ?? 'history';
}

function setGridActivityTab(gridId: string, tab: 'open' | 'history') {
  gridActivityTabs.value = { ...gridActivityTabs.value, [gridId]: tab };
}

function visibleActivityRows<T>(items: T[], key: string): T[] {
  return activityShowAll.value[key] ? items : items.slice(0, ACTIVITY_COLLAPSED_ROWS);
}

function toggleActivityShowAll(key: string) {
  activityShowAll.value = { ...activityShowAll.value, [key]: !activityShowAll.value[key] };
}

function formatCompactTradeTime(timestamp?: number): string {
  if (timestamp === undefined) return '—';
  return new Date(timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

type OpenLadderRow =
  | { kind: 'market'; id: string; priceUsdScaled: bigint }
  | { kind: 'trigger'; id: string; trigger: ReturnType<typeof autoSpotGridPendingTriggers>[number]; dormant: boolean };

/** Open orders as a price ladder: highest price first, the market price as a divider, nearest levels shown by default. */
function autoSpotGridOpenLadder(grid: AutoSpotGrid, showAll: boolean): OpenLadderRow[] {
  const market = BigInt(grid.lastPriceUsdScaled ?? grid.initialMarketPriceUsdScaled);
  const triggers = [...autoSpotGridPendingTriggers(grid)].sort((x, y) => {
    if (x.priceUsdScaled === y.priceUsdScaled) return x.side === y.side ? 0 : x.side === 'sell' ? -1 : 1;
    return x.priceUsdScaled > y.priceUsdScaled ? -1 : 1;
  });
  const above = triggers.filter((trigger) => trigger.priceUsdScaled >= market);
  const below = triggers.filter((trigger) => trigger.priceUsdScaled < market);
  const toRow = (trigger: (typeof triggers)[number]): OpenLadderRow => ({
    kind: 'trigger',
    id: trigger.id,
    trigger,
    dormant: trigger.side === 'buy' && trigger.priceUsdScaled > market,
  });
  return [
    ...(showAll ? above : above.slice(-4)).map(toRow),
    { kind: 'market', id: `${grid.id}-market`, priceUsdScaled: market },
    ...(showAll ? below : below.slice(0, 4)).map(toRow),
  ];
}

/**
 * Grid buys are sized when their level triggers (that level's BCH budget at its trigger price), so the open
 * order has no stored amount. This is the same calculation, shown as an estimate. Null until a BCH/USD rate is known.
 */
function autoSpotGridBuyEstimateRaw(grid: AutoSpotGrid, priceUsdScaled: bigint): bigint | null {
  const rate = limitOrderBchUsdRate.value;
  if (rate === null) return null;
  try {
    const investmentSats = BigInt(grid.investmentSats);
    const budgetPerLevelSats = (investmentSats - investmentSats / 2n) / BigInt(grid.gridQuantity);
    const cashSats = BigInt(grid.cashBalanceSats);
    const budgetSats = cashSats < budgetPerLevelSats ? cashSats : budgetPerLevelSats;
    if (budgetSats <= 0n) return null;
    const limitPriceBchScaled = gridTradeLimitBchScaled('buy', gridPriceBchScaledFromUsd(priceUsdScaled, rate));
    const amountRaw = tokenAmountForBchBudgetSats(budgetSats, limitPriceBchScaled, grid.decimals);
    return amountRaw > 0n ? amountRaw : null;
  } catch {
    return null;
  }
}

/** Amount text for an open-order row: the stored amount, or an estimate (with a leading "≈") for a grid buy. */
function autoSpotGridTriggerAmountText(grid: AutoSpotGrid, trigger: { side: string; kind: string; amountRaw?: string; priceUsdScaled: bigint }): string {
  if (trigger.amountRaw) return formatCompactTokenAmount(BigInt(trigger.amountRaw), grid.decimals);
  if (trigger.side !== 'buy' || trigger.kind !== 'grid') return '';
  const estimate = autoSpotGridBuyEstimateRaw(grid, trigger.priceUsdScaled);
  return estimate === null ? '' : `≈ ${formatCompactTokenAmount(estimate, grid.decimals)}`;
}

function formatTriggerUsd(priceUsdScaled: bigint): string {
  return formatPriceFromUsd(Number(priceUsdScaled) / 10 ** GRID_PRICE_DECIMALS);
}

function autoSpotGridTriggerTitle(trigger: { kind: string; levelIndex?: number; side: string }): string {
  if (trigger.kind === 'initial') return 'Initial inventory buy';
  if (trigger.kind === 'exit') return 'Exit: sell all grid tokens';
  return `Grid ${trigger.side} at level ${(trigger.levelIndex ?? 0) + (trigger.side === 'buy' ? 1 : 0)}`;
}

function createAutoSpotGridTradeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function createLimitOrder() {
  limitOrderFormError.value = '';
  if (tradingPaused.value) {
    limitOrderFormError.value = 'Trading is paused. Resume trading before creating a limit order.';
    return;
  }
  const asset = limitOrderAsset.value;
  const wallet = activeWallet.value;
  if (!asset?.category || asset.decimals === undefined) {
    limitOrderFormError.value = 'Select a token with known decimal precision';
    return;
  }
  if (!(wallet instanceof Wallet || wallet instanceof HDWallet) || wallet.network !== NetworkType.Mainnet) {
    limitOrderFormError.value = 'Select an unlocked Mainnet wallet';
    return;
  }
  if (!limitOrderConsent.value) {
    limitOrderFormError.value = 'Confirm automatic execution before creating this order';
    return;
  }

  isCreatingLimitOrder.value = true;
  try {
    const amountRaw = parseFixedDecimal(limitOrderAmount.value, asset.decimals);
    const limitPrice = parseFixedDecimal(limitOrderPriceBch.value, LIMIT_PRICE_DECIMALS);
    const utxos = await wallet.getUtxos();
    const openOrders = limitOrders.value.filter((order) =>
      order.walletName === activeWalletName.value
      && (order.status === 'active' || order.status === 'executing'),
    );

    if (limitOrderSide.value === 'sell') {
      const availableTokenAmount = utxos.reduce((sum, utxo) => {
        const token = utxo.token;
        return token?.category.toLowerCase() === asset.category!.toLowerCase() && !token.nft
          ? sum + BigInt(token.amount)
          : sum;
      }, 0n);
      const reservedTokenAmount = openOrders
        .filter((order) => order.side === 'sell' && order.category === asset.category)
        .reduce((sum, order) => sum + BigInt(order.amountRaw), 0n);
      const gridHeldTokenAmount = autoSpotGrids.value
        .filter((grid) => grid.walletName === activeWalletName.value && grid.category === asset.category && gridReservesBch(grid))
        .flatMap((grid) => grid.lots)
        .filter((lot) => lot.status === 'holding')
        .reduce((sum, lot) => sum + BigInt(lot.amountRaw), 0n);
      if (amountRaw + reservedTokenAmount + gridHeldTokenAmount > availableTokenAmount) {
        throw new Error('The amount exceeds the available token balance after existing sell orders and tokens held by Auto Spot Grids');
      }
      const pureBchSats = utxos.reduce((sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum, 0n);
      const reservedForBuysSats = openOrders
        .filter((order) => order.side === 'buy')
        .reduce((sum, order) => sum + maxSpendAtLimitSats(BigInt(order.amountRaw), parseFixedDecimal(order.limitPriceBch, LIMIT_PRICE_DECIMALS), order.decimals), 0n)
        + reservedAutoSpotGridBchSats(activeWalletName.value);
      if (pureBchSats < reservedForBuysSats + AUTO_GRID_INITIAL_FEE_BUFFER_SATS) {
        throw new Error(`Selling needs about ${formatBchFromSats(AUTO_GRID_INITIAL_FEE_BUFFER_SATS)} BCH free for miner fees after reserved orders; add BCH or cancel a reserved order`);
      }
    } else {
      const availableBchSats = utxos.reduce((sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum, 0n);
      const reservedBchSats = openOrders
        .filter((order) => order.side === 'buy')
        .reduce((sum, order) => sum + maxSpendAtLimitSats(BigInt(order.amountRaw), parseFixedDecimal(order.limitPriceBch, LIMIT_PRICE_DECIMALS), order.decimals), 0n)
        + reservedAutoSpotGridBchSats(activeWalletName.value);
      const orderSpend = maxSpendAtLimitSats(amountRaw, limitPrice, asset.decimals);
      if (orderSpend + reservedBchSats > availableBchSats) {
        throw new Error(`The order needs up to ${formatBchFromSats(orderSpend)} BCH at its limit; available BCH is reserved or insufficient`);
      }
    }

    try {
      const freshPrice = await fetchTokenPriceText(asset.category);
      if (freshPrice !== null && isLimitPriceTriggered(limitOrderSide.value, freshPrice, limitPrice, asset.decimals)) {
        const verb = limitOrderSide.value === 'buy' ? 'buy' : 'sell';
        const confirmed = window.confirm(
          `Your limit is already reached by the current market price, so this order will ${verb} immediately at the best available price (never worse than your limit).\n\nContinue and ${verb} now?`,
        );
        if (!confirmed) {
          limitOrderFormError.value = limitOrderSide.value === 'buy'
            ? 'Not created. Set the limit below the market price if you want to wait for a drop.'
            : 'Not created. Set the limit above the market price if you want to wait for a rise.';
          return;
        }
      }
    } catch {
      // The price feed is unavailable; the watcher re-checks the order against a fresh quote before trading.
    }

    const order: LimitOrder = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      walletName: activeWalletName.value,
      category: asset.category,
      displayName: asset.displayName,
      symbol: asset.symbol,
      decimals: asset.decimals,
      side: limitOrderSide.value,
      amountRaw: amountRaw.toString(),
      amountText: formatTokenAmount(amountRaw, asset.decimals),
      limitPriceBch: limitOrderPriceBch.value.trim(),
      status: 'active',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      transactionIds: [],
    };
    limitOrders.value = [order, ...limitOrders.value];
    try {
      persistLimitOrders();
    } catch (error) {
      limitOrders.value = limitOrders.value.filter((savedOrder) => savedOrder.id !== order.id);
      throw error;
    }
    status.value = 'Limit order created. Purze will monitor it while this wallet is unlocked and the app is open.';
    showRunningAfterCreate('order');
    void checkLimitOrders();
  } catch (error) {
    limitOrderFormError.value = error instanceof Error ? error.message : String(error);
  } finally {
    isCreatingLimitOrder.value = false;
  }
}

async function createAutoSpotGrid() {
  autoSpotGridFormError.value = '';
  if (tradingPaused.value) {
    autoSpotGridFormError.value = 'Trading is paused. Resume trading before starting a grid.';
    return;
  }
  const asset = limitOrderAsset.value;
  const wallet = activeWallet.value;
  if (!asset?.category || asset.decimals === undefined) {
    autoSpotGridFormError.value = 'Select a token with known decimal precision';
    return;
  }
  if (!(wallet instanceof Wallet || wallet instanceof HDWallet) || wallet.network !== NetworkType.Mainnet) {
    autoSpotGridFormError.value = 'Auto Spot Grid is supported on Mainnet with an unlocked wallet only';
    return;
  }
  if (!autoSpotGridsStorageAvailable) {
    autoSpotGridFormError.value = 'Auto Spot Grid is disabled because browser storage is unavailable';
    return;
  }
  if (!autoSpotGridConsent.value) {
    autoSpotGridFormError.value = 'Confirm automatic grid execution before starting';
    return;
  }

  isCreatingAutoSpotGrid.value = true;
  try {
    const lowPriceUsd = parseFixedDecimal(autoSpotGridLowUsd.value, GRID_PRICE_DECIMALS);
    const highPriceUsd = parseFixedDecimal(autoSpotGridHighUsd.value, GRID_PRICE_DECIMALS);
    const investmentUsdCents = parseFixedDecimal(autoSpotGridInvestmentUsd.value, 2);
    const takeProfitHundredths = parseFixedDecimal(autoSpotGridTakeProfitPercent.value, 2);
    const stopLossHundredths = parseFixedDecimal(autoSpotGridStopLossPercent.value, 2);
    if (takeProfitHundredths > 100_000n || stopLossHundredths > 100_000n) {
      throw new Error('Take profit and stop loss must be 1000% or less');
    }
    if (!/^\d+$/.test(String(autoSpotGridQuantity.value).trim())) {
      throw new Error('Grid quantity must be a whole number from 2 to 100');
    }
    const gridQuantity = Number(String(autoSpotGridQuantity.value).trim());
    const levels = calculateGridLevels(lowPriceUsd, highPriceUsd, gridQuantity);

    const [marketPriceSatsPerUnit, bchUsdRate] = await Promise.all([
      fetchTokenPriceText(asset.category),
      getBchUsdRateWithCache(),
    ]);
    if (marketPriceSatsPerUnit === null) throw new Error('A current Cauldron pool price is required to start the grid');
    const marketPriceUsdScaled = marketPriceUsdScaledFromSatsPerUnit(marketPriceSatsPerUnit, asset.decimals, bchUsdRate);
    if (marketPriceUsdScaled < lowPriceUsd || marketPriceUsdScaled > highPriceUsd) {
      throw new Error('The current token price must be inside your USD grid range when the strategy starts');
    }
    const currentPriceBchScaled = marketPriceBchScaledFromSatsPerUnit(marketPriceSatsPerUnit, asset.decimals);
    const highPriceBchScaled = gridPriceBchScaledFromUsd(highPriceUsd, bchUsdRate);
    const initialBuyLimitPriceBch = [
      (currentPriceBchScaled * (10_000n + AUTO_GRID_ENTRY_SLIPPAGE_BPS) + 9_999n) / 10_000n,
      highPriceBchScaled,
    ].reduce((lowest, price) => price < lowest ? price : lowest);
    const investmentSats = usdCentsToSats(investmentUsdCents, bchUsdRate);
    if (investmentSats <= 0n) throw new Error('Investment amount is too small to convert to BCH');
    const initialBuyBudgetSats = investmentSats / 2n;
    const buyBudgetPerLevelSats = (investmentSats - initialBuyBudgetSats) / BigInt(gridQuantity);
    const initialBuyAmountRaw = tokenAmountForBchBudgetSats(initialBuyBudgetSats, initialBuyLimitPriceBch, asset.decimals);
    const smallestGridBuyAmount = tokenAmountForBchBudgetSats(buyBudgetPerLevelSats, highPriceBchScaled, asset.decimals);
    if (initialBuyAmountRaw <= 0n || smallestGridBuyAmount <= 0n) {
      throw new Error('Investment is too small for this grid quantity; increase the investment or reduce the number of intervals');
    }

    const initialSellLevelIndices = levels
      .map((price, index) => ({ price, index }))
      .filter(({ price, index }) => index > 0 && price > marketPriceUsdScaled)
      .map(({ index }) => index);
    if (initialSellLevelIndices.length === 0) initialSellLevelIndices.push(gridQuantity);

    const utxos = await wallet.getUtxos();
    const availableBchSats = utxos.reduce((sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum, 0n);
    const spendableBchSats = availableForNewAutoSpotGridSats(availableBchSats, activeWalletName.value);
    if (investmentSats > spendableBchSats) {
      throw new Error(`Investment exceeds ${formatBchFromSats(spendableBchSats)} BCH available for a new grid after existing order reserves and the miner-fee buffer`);
    }

    const startConfirmed = window.confirm(
      `Starting this grid buys about $${formatFixedDecimal(satsToUsdCents(initialBuyBudgetSats, bchUsdRate), 2)} (${formatBchFromSats(initialBuyBudgetSats)} BCH) of ${asset.displayName} right away, at up to 2% above the current price. The other half stays as BCH for grid buys.\n\nTake profit or stop loss will sell all grid-held tokens and end the grid for good. When you stop a grid later, you can choose to keep the tokens or sell them to BCH.\n\nStart now?`,
    );
    if (!startConfirmed) throw new Error('Grid not started. Nothing was bought.');

    const grid: AutoSpotGrid = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      walletName: activeWalletName.value,
      category: asset.category,
      displayName: asset.displayName,
      symbol: asset.symbol,
      decimals: asset.decimals,
      lowPriceUsd: formatFixedDecimal(lowPriceUsd, GRID_PRICE_DECIMALS),
      highPriceUsd: formatFixedDecimal(highPriceUsd, GRID_PRICE_DECIMALS),
      gridQuantity,
      investmentUsd: formatFixedDecimal(investmentUsdCents, 2),
      investmentSats: investmentSats.toString(),
      takeProfitPercent: formatFixedDecimal(takeProfitHundredths, 2),
      stopLossPercent: formatFixedDecimal(stopLossHundredths, 2),
      exitSlippagePercent: '2',
      initialMarketPriceUsdScaled: marketPriceUsdScaled.toString(),
      priceScaleDecimals: GRID_PRICE_DECIMALS,
      initialSellLevelIndices,
      initialBuyAmountRaw: initialBuyAmountRaw.toString(),
      initialBuyLimitPriceBch: formatFixedDecimal(initialBuyLimitPriceBch, LIMIT_PRICE_DECIMALS),
      initialBuyPending: true,
      cashBalanceSats: investmentSats.toString(),
      lots: [],
      trades: [],
      status: 'active',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      lastPriceUsdScaled: marketPriceUsdScaled.toString(),
      lastPnlSats: '0',
      message: 'Starting balanced grid; the initial token allocation may execute within the 2% entry limit.',
      transactionIds: [],
    };
    autoSpotGrids.value = [grid, ...autoSpotGrids.value];
    try {
      persistAutoSpotGrids();
    } catch (error) {
      autoSpotGrids.value = autoSpotGrids.value.filter((savedGrid) => savedGrid.id !== grid.id);
      throw error;
    }
    status.value = 'Auto Spot Grid started. Keep Purze open in the foreground with this wallet unlocked.';
    showRunningAfterCreate('grid');
    void checkLimitOrders();
  } catch (error) {
    autoSpotGridFormError.value = error instanceof Error ? error.message : String(error);
  } finally {
    isCreatingAutoSpotGrid.value = false;
  }
}

function cancelLimitOrder(order: LimitOrder) {
  if (!['active', 'failed', 'interrupted', 'partial'].includes(order.status)) return;
  updateLimitOrder(order.id, {
    status: 'cancelled',
    message: order.status === 'partial'
      ? 'Acknowledged by you; any broadcast transactions remain on-chain'
      : 'Cancelled by you',
  });
}

function resumeLimitOrder(order: LimitOrder) {
  if (order.status !== 'failed' && order.status !== 'interrupted') return;
  if (order.transactionIds.length > 0) {
    status.value = 'This order has broadcast transactions and cannot be resumed automatically';
    return;
  }
  if (
    order.status === 'interrupted'
    && !window.confirm('This order may have been submitted before Purze closed. Check wallet activity first. Resume only if you confirmed no trade was broadcast.')
  ) return;
  if (updateLimitOrder(order.id, { status: 'active', message: 'Resumed by you after checking wallet activity' })) {
    void checkLimitOrders();
  }
}

const gridStopDialogId = ref<string | null>(null);
const gridStopSellTokens = ref(false);
const gridStopDialogGrid = computed(() =>
  gridStopDialogId.value === null
    ? null
    : autoSpotGrids.value.find((grid) => grid.id === gridStopDialogId.value) ?? null,
);

// Ended grids (stopped or completed) show as a single tappable line; tapping reveals the full record.
function isAutoSpotGridFinished(grid: AutoSpotGrid): boolean {
  return grid.status === 'cancelled' || grid.status === 'completed';
}

function isAutoSpotGridCollapsed(grid: AutoSpotGrid): boolean {
  return isAutoSpotGridFinished(grid) && !expandedActivityRows.value[grid.id];
}

function autoSpotGridStatusLabel(grid: AutoSpotGrid): string {
  return grid.status === 'active' && grid.exitReason ? 'selling' : grid.status;
}

function requestStopAutoSpotGrid(grid: AutoSpotGrid) {
  if (!['active', 'failed', 'interrupted', 'partial'].includes(grid.status)) return;
  if (autoSpotGridCanStopAndSell(grid)) {
    gridStopSellTokens.value = false;
    gridStopDialogId.value = grid.id;
    return;
  }
  if (!window.confirm('Stop this grid? Any tokens it acquired will remain in your wallet, and no further grid trades will be made.')) return;
  stopAutoSpotGridKeepTokens(grid);
}

function closeGridStopDialog() {
  gridStopDialogId.value = null;
}

function stopAutoSpotGridKeepTokens(grid: AutoSpotGrid) {
  const current = autoSpotGrids.value.find((candidate) => candidate.id === grid.id);
  if (!current || !['active', 'failed', 'interrupted', 'partial'].includes(current.status)) return;
  const wasSelling = current.exitReason !== undefined;
  updateAutoSpotGrid(current.id, {
    status: 'cancelled',
    pendingAction: undefined,
    exitReason: current.exitReason === 'manual' ? undefined : current.exitReason,
    trades: current.trades.map((trade) => trade.status === 'pending'
      ? { ...trade, status: 'cancelled' as const, updatedAt: Date.now(), message: 'Grid stopped before this trade completed' }
      : trade),
    message: wasSelling
      ? 'Grid stopped by you before the sale completed; acquired tokens and BCH remain in the wallet'
      : 'Grid stopped by you; any acquired tokens and BCH remain in the wallet',
  });
  closeGridStopDialog();
}

function stopAutoSpotGridAndSell(grid: AutoSpotGrid) {
  const current = autoSpotGrids.value.find((candidate) => candidate.id === grid.id);
  if (!current || !autoSpotGridCanStopAndSell(current)) {
    closeGridStopDialog();
    return;
  }
  if (
    current.status === 'interrupted'
    && !window.confirm('This grid may have broadcast a trade before Purze closed. Check wallet activity first. Sell only if you confirmed no trade was broadcast.')
  ) return;
  const now = Date.now();
  if (updateAutoSpotGrid(current.id, {
    status: 'active',
    pendingAction: undefined,
    exitReason: current.exitReason ?? 'manual',
    trades: current.trades.map((trade) => trade.status === 'interrupted'
      ? { ...trade, status: 'cancelled' as const, updatedAt: now, message: 'Replaced by stop and sell' }
      : trade),
    message: 'Stopping: selling grid tokens to BCH (limit up to 2% below the current price). Keep Purze open and the wallet unlocked.',
  })) {
    status.value = `Selling ${current.displayName} grid tokens to BCH`;
    closeGridStopDialog();
    void checkLimitOrders();
  }
}

// A grid that fails before any transaction was broadcast (a build, signing or network error) is retried by
// itself every 10 seconds, up to a limit. Nothing was sent, so trying again cannot double-trade. A grid with a
// half-sent trade ('partial'), an unclear one ('interrupted') or a settings problem (bad range, budget too
// small) is never retried automatically. The counter lives in memory: reloading the app clears it.
const GRID_AUTO_RETRY_DELAY_MS = 10_000;
const GRID_AUTO_RETRY_MAX_ATTEMPTS = 6;
const gridAutoRetries = new Map<string, { attempts: number; timer: ReturnType<typeof setTimeout> }>();

function clearGridAutoRetry(gridId: string) {
  const entry = gridAutoRetries.get(gridId);
  if (entry) clearTimeout(entry.timer);
  gridAutoRetries.delete(gridId);
}

function scheduleGridAutoRetry(gridId: string, reason: string) {
  const previous = gridAutoRetries.get(gridId);
  if (previous) clearTimeout(previous.timer);
  const attempts = (previous?.attempts ?? 0) + 1;
  if (attempts > GRID_AUTO_RETRY_MAX_ATTEMPTS) {
    gridAutoRetries.delete(gridId);
    updateAutoSpotGrid(gridId, { message: `${reason}. Stopped retrying after ${GRID_AUTO_RETRY_MAX_ATTEMPTS} automatic attempts; press Resume to try again.` });
    return;
  }
  const timer = setTimeout(() => {
    const grid = autoSpotGrids.value.find((candidate) => candidate.id === gridId);
    if (!grid || grid.status !== 'failed') {
      gridAutoRetries.delete(gridId);
      return;
    }
    resumeAutoSpotGrid(grid, true);
  }, GRID_AUTO_RETRY_DELAY_MS);
  gridAutoRetries.set(gridId, { attempts, timer });
  updateAutoSpotGrid(gridId, {
    message: `${reason}. Retrying automatically in ${GRID_AUTO_RETRY_DELAY_MS / 1000}s (attempt ${attempts} of ${GRID_AUTO_RETRY_MAX_ATTEMPTS}).`,
  });
}

function resumeAutoSpotGrid(grid: AutoSpotGrid, automatic = false) {
  if (grid.status !== 'failed' && grid.status !== 'interrupted') return;
  if (
    !automatic
    && grid.status === 'interrupted'
    && !window.confirm('This grid may have broadcast a trade before Purze closed. Check wallet activity first. Resume only if you confirmed no trade was broadcast.')
  ) return;
  if (!automatic) clearGridAutoRetry(grid.id);
  const resumedAt = Date.now();
  if (updateAutoSpotGrid(grid.id, {
    status: 'active',
    pendingAction: undefined,
    trades: grid.trades.map((trade) => trade.status === 'interrupted'
      ? { ...trade, status: 'pending' as const, updatedAt: resumedAt, message: 'Resumed after you checked wallet activity' }
      : trade),
    message: automatic ? 'Retrying after the last attempt failed' : 'Grid resumed by you after checking wallet activity',
  })) {
    void checkLimitOrders();
  }
}

async function checkAutoSpotGrid(gridSnapshot: AutoSpotGrid, wallet: Wallet | HDWallet, walletAddressAtStart: string): Promise<boolean> {
  let grid = autoSpotGrids.value.find((candidate) => candidate.id === gridSnapshot.id);
  if (!grid || grid.status !== 'active') return false;
  let marketPriceSatsPerUnit: string | null;
  let bchUsdRate: number;
  try {
    [marketPriceSatsPerUnit, bchUsdRate] = await Promise.all([
      fetchTokenPriceText(grid.category),
      getBchUsdRateWithCache(),
    ]);
  } catch (error) {
    updateAutoSpotGrid(grid.id, {
      message: `Grid price check failed; retrying: ${error instanceof Error ? error.message : String(error)}`,
    });
    return false;
  }
  if (marketPriceSatsPerUnit === null) {
    updateAutoSpotGrid(grid.id, { message: 'Current Cauldron price is unavailable; retrying' });
    return false;
  }

  let marketPriceUsdScaled: bigint;
  let marketPriceBchScaled: bigint;
  let pnlSats: bigint;
  try {
    marketPriceUsdScaled = marketPriceUsdScaledFromSatsPerUnit(marketPriceSatsPerUnit, grid.decimals, bchUsdRate);
    marketPriceBchScaled = marketPriceBchScaledFromSatsPerUnit(marketPriceSatsPerUnit, grid.decimals);
    pnlSats = calculateAutoSpotGridPnlSats(grid, marketPriceSatsPerUnit);
  } catch (error) {
    updateAutoSpotGrid(grid.id, {
      message: `Invalid grid price response; retrying: ${error instanceof Error ? error.message : String(error)}`,
    });
    return false;
  }
  limitOrderBchUsdRate.value = bchUsdRate;
  const pnlHundredths = (value: string) => parseFixedDecimal(value, 2);
  let action: {
    kind: 'seed' | 'buy' | 'sell' | 'exit';
    amountRaw: bigint;
    limitPriceBchScaled: bigint;
    lot?: AutoSpotGridLot;
    reason?: AutoSpotGridExitReason;
  } | null = null;

  if (grid.initialBuyPending) {
    action = {
      kind: 'seed',
      amountRaw: BigInt(grid.initialBuyAmountRaw),
      limitPriceBchScaled: parseFixedDecimal(grid.initialBuyLimitPriceBch, LIMIT_PRICE_DECIMALS),
    };
  } else {
    const exitReason = grid.exitReason ?? autoSpotGridExitReason(
      pnlSats,
      BigInt(grid.investmentSats),
      pnlHundredths(grid.takeProfitPercent),
      pnlHundredths(grid.stopLossPercent),
    );
    if (exitReason) {
      const gridIdForExit = grid.id;
      if (!grid.exitReason && !updateAutoSpotGrid(gridIdForExit, { exitReason, lastPnlSats: pnlSats.toString() })) return false;
      grid = autoSpotGrids.value.find((candidate) => candidate.id === gridIdForExit) ?? grid;
      const holdingLots = grid.lots.filter((lot) => lot.status === 'holding');
      const holdingAmount = holdingLots.reduce((sum, lot) => sum + BigInt(lot.amountRaw), 0n);
      if (holdingAmount === 0n) {
        updateAutoSpotGrid(grid.id, {
          status: 'completed',
          exitReason,
          lastPriceUsdScaled: marketPriceUsdScaled.toString(),
          lastPnlSats: pnlSats.toString(),
          message: `${autoSpotGridExitLabel(exitReason)} ${exitReason === 'manual' ? 'requested' : 'reached'}; no grid tokens remained to liquidate`,
        });
        return false;
      }
      const exitLimitPriceBchScaled = (marketPriceBchScaled * (10_000n - AUTO_GRID_EXIT_SLIPPAGE_BPS)) / 10_000n;
      if (exitLimitPriceBchScaled <= 0n) {
        updateAutoSpotGrid(grid.id, { message: 'Could not calculate a safe liquidation limit; retrying' });
        return false;
      }
      action = { kind: 'exit', amountRaw: holdingAmount, limitPriceBchScaled: exitLimitPriceBchScaled, reason: exitReason };
    } else {
      let levels: bigint[];
      try {
        levels = calculateGridLevels(
          parseFixedDecimal(grid.lowPriceUsd, GRID_PRICE_DECIMALS),
          parseFixedDecimal(grid.highPriceUsd, GRID_PRICE_DECIMALS),
          grid.gridQuantity,
        );
      } catch (error) {
        updateAutoSpotGrid(grid.id, { status: 'failed', message: `Invalid saved grid range: ${error instanceof Error ? error.message : String(error)}` });
        return false;
      }
      const previousPriceUsdScaled = BigInt(grid.lastPriceUsdScaled ?? marketPriceUsdScaled.toString());
      const upward = marketPriceUsdScaled > previousPriceUsdScaled;
      const downward = marketPriceUsdScaled < previousPriceUsdScaled;
      if (upward) {
        const lot = grid.lots
          .filter((candidate) =>
            candidate.status === 'holding'
            && levels[candidate.sellLevelIndex] !== undefined
            && previousPriceUsdScaled < levels[candidate.sellLevelIndex]
            && marketPriceUsdScaled >= levels[candidate.sellLevelIndex],
          )
          .sort((a, b) => a.sellLevelIndex - b.sellLevelIndex)[0];
        if (lot) {
          action = {
            kind: 'sell',
            amountRaw: BigInt(lot.amountRaw),
            limitPriceBchScaled: gridTradeLimitBchScaled('sell', gridPriceBchScaledFromUsd(levels[lot.sellLevelIndex], bchUsdRate)),
            lot,
          };
        }
      } else if (downward) {
        const crossedBuyLevel = levels
          .map((price, index) => ({ price, index }))
          .filter(({ price, index }) =>
            index < grid.gridQuantity
            && previousPriceUsdScaled > price
            && marketPriceUsdScaled <= price
            && !grid!.lots.some((lot) => lot.status === 'holding' && lot.buyLevelIndex === index),
          )
          .sort((a, b) => b.index - a.index)[0];
        if (crossedBuyLevel) {
          const startingBuyBudgetSats = BigInt(grid.investmentSats) - BigInt(grid.investmentSats) / 2n;
          const buyBudgetPerLevelSats = startingBuyBudgetSats / BigInt(grid.gridQuantity);
          const availableGridCashSats = BigInt(grid.cashBalanceSats);
          const orderBudgetSats = availableGridCashSats < buyBudgetPerLevelSats ? availableGridCashSats : buyBudgetPerLevelSats;
          const limitPriceBchScaled = gridTradeLimitBchScaled('buy', gridPriceBchScaledFromUsd(crossedBuyLevel.price, bchUsdRate));
          const amountRaw = orderBudgetSats > 0n
            ? tokenAmountForBchBudgetSats(orderBudgetSats, limitPriceBchScaled, grid.decimals)
            : 0n;
          if (amountRaw > 0n && maxSpendAtLimitSats(amountRaw, limitPriceBchScaled, grid.decimals) <= orderBudgetSats) {
            action = { kind: 'buy', amountRaw, limitPriceBchScaled, lot: { id: '', buyLevelIndex: crossedBuyLevel.index, sellLevelIndex: crossedBuyLevel.index + 1, amountRaw: '', costSats: '', status: 'holding', buyTransactionIds: [] } };
          } else {
            updateAutoSpotGrid(grid.id, {
              status: 'failed',
              lastPriceUsdScaled: marketPriceUsdScaled.toString(),
              lastPnlSats: pnlSats.toString(),
              message: 'Available grid investment is too small to place the next buy; adjust the grid configuration',
            });
            return false;
          }
        }
      }
      if (!action) {
        const now = Date.now();
        updateAutoSpotGrid(grid.id, {
          lastPriceUsdScaled: marketPriceUsdScaled.toString(),
          lastPnlSats: pnlSats.toString(),
          trades: grid.trades.map((trade) => trade.status === 'pending'
            ? {
              ...trade,
              status: 'cancelled',
              updatedAt: now,
              message: trade.message
                ? `Price moved back before this grid trade could fill. Last quote: ${trade.message}`
                : 'Price moved back before this grid trade could fill; it re-arms on the next crossing',
            }
            : trade),
          message: undefined,
        });
        return false;
      }
    }
  }

  const transientOrder = autoSpotGridLimitOrder(
    grid,
    action.kind === 'seed' || action.kind === 'buy' ? 'buy' : 'sell',
    action.amountRaw,
    action.limitPriceBchScaled,
  );
  const pendingAction = action.kind === 'seed'
    ? 'initial token purchase'
    : action.kind === 'buy'
      ? `buy at grid level ${action.lot?.buyLevelIndex}`
      : action.kind === 'sell'
        ? `sell at grid level ${action.lot?.sellLevelIndex}`
        : `${action.reason ?? 'profit/loss'} liquidation`;
  const tradeSide = action.kind === 'seed' || action.kind === 'buy' ? 'buy' : 'sell';
  const tradeKind = action.kind === 'seed' ? 'initial' : action.kind === 'exit' ? 'exit' : 'grid';
  const tradeLevelIndex = action.kind === 'buy'
    ? action.lot?.buyLevelIndex
    : action.kind === 'sell' ? action.lot?.sellLevelIndex : undefined;
  const tradeLotId = action.kind === 'sell' ? action.lot?.id : undefined;
  const existingPendingTrade = grid.trades.find((trade) =>
    trade.status === 'pending'
    && trade.side === tradeSide
    && trade.kind === tradeKind
    && trade.levelIndex === tradeLevelIndex
    && trade.lotId === tradeLotId,
  );
  const now = Date.now();
  const pendingTrade: AutoSpotGridTrade = {
    id: existingPendingTrade?.id ?? createAutoSpotGridTradeId(),
    side: tradeSide,
    kind: tradeKind,
    status: 'pending',
    amountRaw: action.amountRaw.toString(),
    limitPriceBch: formatFixedDecimal(action.limitPriceBchScaled, LIMIT_PRICE_DECIMALS),
    levelIndex: tradeLevelIndex,
    lotId: tradeLotId,
    createdAt: existingPendingTrade?.createdAt ?? now,
    updatedAt: now,
    transactionIds: existingPendingTrade?.transactionIds ?? [],
    message: existingPendingTrade?.message,
  };
  const trades = grid.trades.map((trade) => trade.id === pendingTrade.id
      ? pendingTrade
      : trade.status === 'pending'
        ? { ...trade, status: 'cancelled' as const, updatedAt: now, message: 'Superseded by a newer grid trigger' }
        : trade);
  if (!existingPendingTrade) trades.push(pendingTrade);
  const tradeId = pendingTrade.id;
  if (!updateAutoSpotGrid(grid.id, {
    status: 'executing',
    pendingAction,
    trades,
    lastPnlSats: pnlSats.toString(),
    message: `Executing ${pendingAction}`,
  })) return false;

  let executionModule: typeof import('./lib/defi/cauldronLimitOrders') | null = null;
  let broadcastTransactionIds: string[] = [];
  try {
    executionModule = await import('./lib/defi/cauldronLimitOrders');
    const result = await executionModule.executeCauldronLimitOrder(wallet, walletAddressAtStart, transientOrder, () =>
      isTradingWalletCurrent(grid.walletName, wallet),
    );
    if (result.kind === 'waiting') {
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid.id) ?? grid;
      const updatedAt = Date.now();
      updateAutoSpotGrid(grid.id, {
        status: 'active',
        pendingAction: undefined,
        trades: currentGrid.trades.map((trade) => trade.id === tradeId
          ? { ...trade, status: 'pending' as const, updatedAt, message: result.message }
          : trade),
        message: result.message,
      });
      return false;
    }

    broadcastTransactionIds = result.transactionIds;
    grid = autoSpotGrids.value.find((candidate) => candidate.id === grid.id) ?? grid;
    const supplySats = BigInt(result.supplyRaw);
    const demandRaw = BigInt(result.demandRaw);
    const transactionIds = [...grid.transactionIds, ...result.transactionIds];
    let lots = grid.lots;
    let cashBalanceSats = BigInt(grid.cashBalanceSats);
    let initialBuyPending = grid.initialBuyPending;
    let gridStatus: AutoSpotGrid['status'] = 'active';
    let message = `${pendingAction} completed`;
    let completedExitReason: AutoSpotGridExitReason | undefined;

    if (action.kind === 'seed') {
      if (supplySats > cashBalanceSats) throw new Error('Initial trade exceeded the grid BCH budget');
      const seedLots = makeAutoGridLots(
        demandRaw,
        supplySats,
        grid.initialSellLevelIndices,
        result.transactionIds,
      );
      lots = [...lots, ...seedLots];
      cashBalanceSats -= supplySats;
      initialBuyPending = false;
      message = `Initial token inventory bought; ${result.transactionIds.length} transaction${result.transactionIds.length === 1 ? '' : 's'} broadcast`;
    } else if (action.kind === 'buy') {
      if (supplySats > cashBalanceSats || !action.lot) throw new Error('Grid buy exceeded its BCH budget');
      lots = [...lots, {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        buyLevelIndex: action.lot.buyLevelIndex,
        sellLevelIndex: action.lot.sellLevelIndex,
        amountRaw: demandRaw.toString(),
        costSats: supplySats.toString(),
        status: 'holding',
        buyTransactionIds: result.transactionIds,
      }];
      cashBalanceSats -= supplySats;
      message = `Grid buy filled at level ${action.lot.buyLevelIndex}`;
    } else {
      const proceedsSats = demandRaw;
      cashBalanceSats += proceedsSats;
      if (action.kind === 'sell' && action.lot) {
        lots = lots.map((lot) => lot.id === action.lot?.id
          ? { ...lot, status: 'sold' as const, sellTransactionIds: result.transactionIds, proceedsSats: proceedsSats.toString() }
          : lot);
        message = `Grid sell filled at level ${action.lot.sellLevelIndex}`;
      } else {
        const holdingLots = lots.filter((lot) => lot.status === 'holding');
        const totalHolding = holdingLots.reduce((sum, lot) => sum + BigInt(lot.amountRaw), 0n);
        let remainingProceeds = proceedsSats;
        lots = lots.map((lot, index) => {
          if (lot.status !== 'holding') return lot;
          const isLastHolding = !lots.slice(index + 1).some((nextLot) => nextLot.status === 'holding');
          const lotProceeds = isLastHolding
            ? remainingProceeds
            : (proceedsSats * BigInt(lot.amountRaw)) / totalHolding;
          remainingProceeds -= lotProceeds;
          return {
            ...lot,
            status: 'sold' as const,
            sellTransactionIds: result.transactionIds,
            proceedsSats: lotProceeds.toString(),
          };
        });
        gridStatus = 'completed';
        completedExitReason = action.reason;
        message = action.reason === 'manual'
          ? 'Grid stopped; grid tokens sold to BCH within the 2% liquidation limit'
          : `${autoSpotGridExitLabel(action.reason)} reached; grid tokens sold within the 2% liquidation limit`;
      }
    }
    const nextGrid: AutoSpotGrid = {
      ...grid,
      status: gridStatus,
      initialBuyPending,
      cashBalanceSats: cashBalanceSats.toString(),
      lots,
      transactionIds,
      pendingAction: undefined,
      exitReason: completedExitReason,
      trades: grid.trades.map((trade) => {
        if (trade.id !== tradeId) return trade;
        const isBuy = trade.side === 'buy';
        return {
          ...trade,
          status: 'completed' as const,
          filledTokenAmountRaw: (isBuy ? demandRaw : supplySats).toString(),
          bchAmountSats: (isBuy ? supplySats : demandRaw).toString(),
          transactionIds: result.transactionIds,
          updatedAt: Date.now(),
          message: `${pendingAction} completed`,
        };
      }),
      lastPnlSats: pnlSats.toString(),
      message,
      updatedAt: Date.now(),
    };
    const tradedTokenAmountRaw = tradeSide === 'buy' ? demandRaw : supplySats;
    const tradedBchAmountSats = tradeSide === 'buy' ? supplySats : demandRaw;
    pushNotification(
      'tradingActivity',
      `Auto Spot Grid ${grid.displayName}: ${tradeSide === 'buy' ? 'Bought' : 'Sold'} ${formatTokenAmount(tradedTokenAmountRaw, grid.decimals)} ${grid.symbol || grid.displayName} for ${formatBchFromSats(tradedBchAmountSats)} BCH (${grid.walletName}).`,
    );
    if (!updateAutoSpotGrid(grid.id, nextGrid)) {
      status.value = 'A grid transaction was broadcast, but its latest state could not be saved. Check wallet activity before resuming.';
    } else {
      status.value = message;
    }
    clearGridAutoRetry(grid.id);
    return true;
  } catch (error) {
    const partialTransactionIds = executionModule && error instanceof executionModule.LimitOrderBroadcastError
      ? error.transactionIds
      : broadcastTransactionIds;
    if (partialTransactionIds.length > 0) {
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid.id) ?? grid;
      const message = error instanceof Error ? error.message : String(error);
      const updatedAt = Date.now();
      updateAutoSpotGrid(grid.id, {
        status: 'partial',
        pendingAction,
        trades: currentGrid.trades.map((trade) => trade.id === tradeId
          ? {
            ...trade,
            status: 'partial' as const,
            transactionIds: partialTransactionIds,
            updatedAt,
            message: `${message}. Inspect wallet activity; this grid will not retry automatically.`,
          }
          : trade),
        transactionIds: [...currentGrid.transactionIds, ...partialTransactionIds],
        message: `${message}. Inspect wallet activity; this grid will not retry automatically.`,
      });
      pushNotification('tradingActivity', `Auto Spot Grid ${grid.displayName} needs attention: a partial transaction was broadcast. Inspect wallet activity (${grid.walletName}).`);
      status.value = `Auto Spot Grid needs attention for ${grid.displayName}`;
    } else if (executionModule && error instanceof executionModule.CauldronPoolFeedError) {
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid.id) ?? grid;
      const message = `${error.message}; retrying`;
      const updatedAt = Date.now();
      updateAutoSpotGrid(grid.id, {
        status: 'active',
        pendingAction: undefined,
        trades: currentGrid.trades.map((trade) => trade.id === tradeId
          ? { ...trade, status: 'pending' as const, updatedAt, message }
          : trade),
        message,
      });
    } else {
      const message = error instanceof Error ? error.message : String(error);
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid.id) ?? grid;
      const updatedAt = Date.now();
      updateAutoSpotGrid(grid.id, {
        status: 'failed',
        pendingAction: undefined,
        trades: currentGrid.trades.map((trade) => trade.id === tradeId
          ? { ...trade, status: 'failed' as const, updatedAt, message }
          : trade),
        message,
      });
      status.value = `Auto Spot Grid failed: ${message}`;
      scheduleGridAutoRetry(grid.id, message);
    }
    return false;
  }
}

function formatMonitorAgo(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

const limitOrderMonitor = computed<{ tone: 'ok' | 'warn'; text: string } | null>(() => {
  const orders = limitOrders.value.filter((order) => order.status === 'active' || order.status === 'executing');
  const grids = autoSpotGrids.value.filter((grid) => grid.status === 'active' || grid.status === 'executing');
  const total = orders.length + grids.length;
  if (total === 0) return null;
  if (isChipnet.value) {
    return { tone: 'warn', text: `Monitoring paused: orders and grids only run on Mainnet. Switch back to watch your ${total} active order${total === 1 ? '' : 's'}.` };
  }
  // Each order trades with the wallet that created it, even while another wallet is selected.
  const known = new Set(walletNames.value);
  const runnable = [...orders, ...grids].filter((item) => known.has(item.walletName));
  if (runnable.length === 0) {
    return { tone: 'warn', text: `Monitoring paused: the wallet${total === 1 ? '' : 's'} for your ${total} active order${total === 1 ? '' : 's'} ${total === 1 ? 'is' : 'are'} no longer on this device.` };
  }
  const walletCount = new Set(runnable.map((item) => item.walletName)).size;
  const label = `${runnable.length} active order${runnable.length === 1 ? '' : 's'}${walletCount > 1 ? ` across ${walletCount} wallets` : ''}`;
  const checkedAt = limitOrderLastCheckedAt.value;
  if (checkedAt === null) return { tone: 'ok', text: `Monitoring ${label} · first check pending` };
  const stale = limitOrderClock.value - checkedAt > LIMIT_ORDER_STALE_AFTER_MS;
  const ago = formatMonitorAgo(checkedAt, limitOrderClock.value);
  return stale
    ? { tone: 'warn', text: `Monitoring looks delayed · ${label} · last checked ${ago}. Keep Purze open in the foreground.` }
    : { tone: 'ok', text: `Monitoring ${label} · checked ${ago}` };
});

function wakeLockApi(): { request(type: 'screen'): Promise<WakeLockSentinelLike> } | null {
  if (!wakeLockSupported) return null;
  return (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock ?? null;
}

async function releaseWakeLock() {
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  wakeLockActive.value = false;
  if (!sentinel) return;
  try {
    await sentinel.release();
  } catch {
    // The browser may already have released it.
  }
}

async function syncWakeLock() {
  const api = wakeLockApi();
  const wanted = wakeLockEnabled.value && limitOrderMonitor.value !== null && pageVisible.value;
  if (!api || !wanted) {
    await releaseWakeLock();
    return;
  }
  if (wakeLockSentinel) return;
  try {
    const sentinel = await api.request('screen');
    wakeLockSentinel = sentinel;
    wakeLockActive.value = true;
    sentinel.addEventListener('release', () => {
      if (wakeLockSentinel === sentinel) {
        wakeLockSentinel = null;
        wakeLockActive.value = false;
      }
    });
  } catch {
    wakeLockActive.value = false;
  }
}

function setWakeLockEnabled(enabled: boolean) {
  wakeLockEnabled.value = enabled;
  try {
    localStorage.setItem(WAKE_LOCK_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // The preference only lasts for this session if storage is unavailable.
  }
  void syncWakeLock();
}

function loadWakeLockPreference() {
  try {
    wakeLockEnabled.value = localStorage.getItem(WAKE_LOCK_STORAGE_KEY) === '1';
  } catch {
    wakeLockEnabled.value = false;
  }
}

watch(() => limitOrderMonitor.value !== null, () => void syncWakeLock());

function scheduleLimitOrderRecheck(delayMs: number = LIMIT_ORDER_RECHECK_AFTER_FILL_MS) {
  // After a fill, give the wallet a moment to see the new UTXOs, then check remaining orders instead of waiting a full interval.
  if (limitOrderRecheckTimer) clearTimeout(limitOrderRecheckTimer);
  limitOrderRecheckTimer = setTimeout(() => {
    limitOrderRecheckTimer = null;
    void checkLimitOrders();
  }, delayMs);
}

// Orders and grids belong to the wallet that created them and keep running when another wallet is
// selected. The active wallet uses the instance already on screen; any other wallet is opened from
// storage under its own name (the same call the wallet list uses for balances), and its payout
// address is the same primary address a wallet gets when it is made active.
type TradingWalletContext = { wallet: Wallet | HDWallet; address: string };
const tradingWalletCache = new Map<string, TradingWalletContext>();

function forgetTradingWallet(name?: string) {
  if (name === undefined) tradingWalletCache.clear();
  else tradingWalletCache.delete(name);
}

async function resolveTradingWallet(name: string): Promise<TradingWalletContext | null> {
  if (isChipnet.value || !getWalletMeta(name)) return null;
  const active = activeWallet.value;
  if (name === activeWalletName.value) {
    if (!(active instanceof Wallet || active instanceof HDWallet) || active.network !== NetworkType.Mainnet) return null;
    return { wallet: active, address: walletAddress.value };
  }
  const cached = tradingWalletCache.get(name);
  if (cached) return cached;
  const meta = getWalletMeta(name);
  if (!meta) return null;
  const wallet = await openNamedWallet(meta.type, name);
  if (!(wallet instanceof Wallet || wallet instanceof HDWallet) || wallet.network !== NetworkType.Mainnet) return null;
  const context = { wallet, address: getPrimaryAddresses(wallet).address };
  tradingWalletCache.set(name, context);
  return context;
}

/** True while `wallet` is still the instance that should be trading for `name` (not deleted, renamed or swapped). */
function isTradingWalletCurrent(name: string, wallet: Wallet | HDWallet): boolean {
  if (document.visibilityState !== 'visible' || !getWalletMeta(name)) return false;
  if (name === activeWalletName.value) return activeWallet.value === wallet;
  return tradingWalletCache.get(name)?.wallet === wallet;
}

function loadTradingPaused() {
  try {
    tradingPaused.value = localStorage.getItem(TRADING_PAUSED_STORAGE_KEY) === '1';
  } catch {
    tradingPaused.value = false;
  }
}

function setTradingPaused(paused: boolean) {
  try {
    if (paused) localStorage.setItem(TRADING_PAUSED_STORAGE_KEY, '1');
    else localStorage.removeItem(TRADING_PAUSED_STORAGE_KEY);
  } catch {
    status.value = 'Could not save the pause setting in this browser';
    return;
  }
  tradingPaused.value = paused;
  if (paused) {
    status.value = 'Trading paused. No limit orders or grids will trade until you resume. A trade already being sent may still finish.';
  } else {
    status.value = 'Trading resumed';
    void checkLimitOrders();
  }
}

function toggleTradingPaused() {
  if (tradingPaused.value) {
    if (!window.confirm('Resume trading? Running limit orders and grids will start checking prices and trading again right away.')) return;
    setTradingPaused(false);
    return;
  }
  setTradingPaused(true);
}

async function checkLimitOrders() {
  if (
    isCheckingLimitOrders.value
    || tradingPaused.value
    || (!limitOrdersStorageAvailable && !autoSpotGridsStorageAvailable)
    || document.visibilityState !== 'visible'
    || isChipnet.value
  ) return;
  const allOrders = limitOrdersStorageAvailable ? limitOrders.value.filter((order) => order.status === 'active') : [];
  const allGrids = autoSpotGridsStorageAvailable ? autoSpotGrids.value.filter((grid) => grid.status === 'active') : [];
  if (allOrders.length === 0 && allGrids.length === 0) return;

  isCheckingLimitOrders.value = true;
  limitOrderLastCheckedAt.value = Date.now();
  limitOrderClock.value = Date.now();
  try {
    // Active wallet first, then the rest in a stable order; a trade ends this pass and a recheck follows.
    const walletNamesWithWork = [...new Set([...allOrders.map((o) => o.walletName), ...allGrids.map((g) => g.walletName)])]
      .sort((a, b) => Number(b === activeWalletName.value) - Number(a === activeWalletName.value) || a.localeCompare(b));
    for (const walletName of walletNamesWithWork) {
      let context: TradingWalletContext | null = null;
      try {
        context = await resolveTradingWallet(walletName);
      } catch (error) {
        console.error(`Could not open wallet ${walletName} for orders:`, error);
      }
      if (!context) continue;
      const traded = await checkWalletOrdersAndGrids(
        walletName,
        context,
        allOrders.filter((order) => order.walletName === walletName),
        allGrids.filter((grid) => grid.walletName === walletName),
      );
      if (traded) return;
    }
  } finally {
    isCheckingLimitOrders.value = false;
    // A grid trade that is waiting for its quote to clear is retried soon, not after a full interval.
    const hasWaitingGridTrade = autoSpotGrids.value.some((grid) => grid.status === 'active' && grid.trades.some((trade) => trade.status === 'pending'));
    if (hasWaitingGridTrade && !limitOrderRecheckTimer) scheduleLimitOrderRecheck(LIMIT_ORDER_PENDING_RECHECK_MS);
  }
}

/** Runs one pass over a single wallet's active orders and grids. Returns true after a trade so the caller can recheck soon. */
async function checkWalletOrdersAndGrids(
  walletName: string,
  context: TradingWalletContext,
  orders: LimitOrder[],
  grids: AutoSpotGrid[],
): Promise<boolean> {
  const { wallet, address: orderWalletAddress } = context;
  for (const order of orders) {
    if (!isTradingWalletCurrent(walletName, wallet)) return false;
    let marketPrice: string | null;
    try {
      marketPrice = await fetchTokenPriceText(order.category);
    } catch (error) {
      updateLimitOrder(order.id, {
        message: `Price check failed; retrying: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }
    if (marketPrice === null) {
      updateLimitOrder(order.id, { message: 'The current price is unavailable; retrying' });
      continue;
    }
    const limitPrice = parseFixedDecimal(order.limitPriceBch, LIMIT_PRICE_DECIMALS);
    let triggered: boolean;
    try {
      triggered = isLimitPriceTriggered(order.side, marketPrice, limitPrice, order.decimals);
    } catch (error) {
      updateLimitOrder(order.id, { message: `Invalid price-feed response; retrying: ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    if (!triggered) {
      updateLimitOrder(order.id, { lastPrice: marketPrice, message: undefined });
      continue;
    }

    if (limitOrders.value.find((current) => current.id === order.id)?.status !== 'active') continue;
    if (!updateLimitOrder(order.id, { status: 'executing', lastPrice: marketPrice, message: 'Target reached; fetching a fresh executable quote' })) return false;
    let executionModule: typeof import('./lib/defi/cauldronLimitOrders') | null = null;
    try {
      executionModule = await import('./lib/defi/cauldronLimitOrders');
      const result = await executionModule.executeCauldronLimitOrder(wallet, orderWalletAddress, order, () =>
        isTradingWalletCurrent(walletName, wallet),
      );
      if (result.kind === 'waiting') {
        updateLimitOrder(order.id, { status: 'active', message: result.message });
        continue;
      }
      updateLimitOrder(order.id, {
        status: 'filled',
        transactionIds: result.transactionIds,
        message: `Trade broadcast successfully (${result.transactionIds.length} transaction${result.transactionIds.length === 1 ? '' : 's'})`
          + (order.side === 'buy' && BigInt(result.demandRaw) !== BigInt(order.amountRaw)
            ? `; bought ${formatTokenAmount(BigInt(result.demandRaw), order.decimals)} of the requested ${order.amountText} (closest one-satoshi step)`
            : ''),
      });
      const tokenAmount = order.side === 'buy' ? BigInt(result.demandRaw) : BigInt(result.supplyRaw);
      const bchAmount = order.side === 'buy' ? BigInt(result.supplyRaw) : BigInt(result.demandRaw);
      pushNotification(
        'tradingActivity',
        `Limit order filled: ${order.side === 'buy' ? 'Bought' : 'Sold'} ${formatTokenAmount(tokenAmount, order.decimals)} ${order.symbol ?? order.displayName} for ${formatBchFromSats(bchAmount)} BCH (${walletName}).`,
      );
      status.value = `Limit order filled for ${order.displayName}`;
      scheduleLimitOrderRecheck();
      return true;
    } catch (error) {
      if (executionModule && error instanceof executionModule.LimitOrderBroadcastError) {
        updateLimitOrder(order.id, {
          status: 'partial',
          transactionIds: error.transactionIds,
          message: `${error.message}. Inspect wallet activity; this order will not retry automatically.`,
        });
        if (error.transactionIds.length > 0) {
          pushNotification('tradingActivity', `Limit order for ${order.displayName} needs attention: a partial transaction was broadcast. Inspect wallet activity (${walletName}).`);
        }
        status.value = `Limit order broadcast needs attention for ${order.displayName}`;
      } else if (executionModule && error instanceof executionModule.CauldronPoolFeedError) {
        updateLimitOrder(order.id, { status: 'active', message: `${error.message}; retrying` });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        updateLimitOrder(order.id, { status: 'failed', message });
        status.value = `Limit order failed: ${message}`;
      }
    }
  }
  for (const grid of grids) {
    if (!isTradingWalletCurrent(walletName, wallet)) return false;
    const traded = await checkAutoSpotGrid(grid, wallet, orderWalletAddress);
    if (traded) {
      scheduleLimitOrderRecheck();
      return true;
    }
  }
  return false;
}

function startLimitOrderWatcher() {
  if (limitOrderTimer) clearInterval(limitOrderTimer);
  if (limitOrderRecheckTimer) clearTimeout(limitOrderRecheckTimer);
  limitOrderTimer = setInterval(() => void checkLimitOrders(), LIMIT_ORDER_CHECK_INTERVAL_MS);
  if (limitOrderClockTimer) clearInterval(limitOrderClockTimer);
  limitOrderClockTimer = setInterval(() => { limitOrderClock.value = Date.now(); }, 5_000);
  void checkLimitOrders();
}

function onLimitOrderVisibilityChange() {
  pageVisible.value = document.visibilityState === 'visible';
  limitOrderClock.value = Date.now();
  void syncWakeLock();
  if (document.visibilityState === 'visible') void checkLimitOrders();
}

function openActivitySheet() {
  activeOverlayScreen.value = 'activity';
  void loadTokenSendHistory(true);
}

function closeActivitySheet() {
  if (activeOverlayScreen.value === 'activity') {
    activeOverlayScreen.value = 'none';
  }
}

function openAddressInExplorer(address: string) {
  const trimmed = address.trim();
  if (!trimmed) return;
  const url = isChipnet.value
    ? `${CHIPNET_EXPLORER_BASE_URL}/address/${encodeURIComponent(trimmed.replace(/^bchtest:/, ''))}`
    : explorerAddressUrl(explorerId.value, customExplorer.value, trimmed.replace(/^bitcoincash:/, ''));
  window.open(url, '_blank', 'noopener,noreferrer');
}

function openSendAssetModalForBch() {
  isBurningToken.value = false;
  selectedSendNft.value = null;
  sendMode.value = 'bch';
  sendModalTabView.value = 'send';
  sendTokenCategory.value = '';
  sendToAddress.value = '';
  sendBchAmount.value = '';
  sendUsdAmount.value = '';
  sendTokenAmount.value = '';
  sendDestinationMode.value = 'external';
  sendToWalletName.value = '';
  sendToWalletError.value = '';
  tokenSendHistoryError.value = '';
  activeOverlayScreen.value = 'send-asset';
  void loadTokenSendHistory();
}

function openSendAssetModalForToken(category: string) {
  isBurningToken.value = false;
  selectedSendNft.value = null;
  sendMode.value = 'token';
  sendModalTabView.value = 'send';
  sendTokenCategory.value = category;
  sendToAddress.value = '';
  sendBchAmount.value = '';
  sendUsdAmount.value = '';
  sendTokenAmount.value = '';
  sendDestinationMode.value = 'external';
  sendToWalletName.value = '';
  sendToWalletError.value = '';
  tokenSendHistoryError.value = '';
  activeOverlayScreen.value = 'send-asset';
  void loadTokenSendHistory();
}

function openSendNftModal(holding: NftHolding, name: string) {
  if (!activeWallet.value) {
    status.value = 'No active wallet selected';
    return;
  }
  resetSendForm();
  isBurningToken.value = false;
  sendMode.value = 'token';
  sendModalTabView.value = 'send';
  sendTokenCategory.value = holding.category;
  selectedSendNft.value = { holding, name };
  activeOverlayScreen.value = 'send-asset';
}

function openMintNftModal(holding: NftHolding) {
  if (!enableNftMinting.value) {
    status.value = 'NFT minting is disabled in App settings';
    return;
  }
  if (!activeWallet.value) {
    status.value = 'No active wallet selected';
    return;
  }
  if (holding.capability !== 'minting') {
    status.value = 'Only a minting NFT can create new NFTs';
    return;
  }
  selectedMintNft.value = holding;
  mintNftCommitment.value = '';
  mintNftReview.value = null;
  mintNftError.value = '';
  activeOverlayScreen.value = 'mint-nft';
}

function closeMintNftModal() {
  if (activeOverlayScreen.value === 'mint-nft') {
    activeOverlayScreen.value = 'none';
  }
  selectedMintNft.value = null;
  mintNftCommitment.value = '';
  mintNftReview.value = null;
  mintNftError.value = '';
}

function openBurnTokenModal(asset: AssetItem) {
  if (asset.kind !== 'token' || !asset.category) {
    status.value = 'Select a CashToken to burn';
    return;
  }
  if (!asset.canSend) {
    status.value = 'No fungible token balance available to burn';
    return;
  }
  if (activeWallet.value?.network !== NetworkType.Mainnet) {
    status.value = 'Token burning is only available on Mainnet';
    return;
  }

  openSendAssetModalForToken(asset.category);
  sendToAddress.value = CASH_TOKEN_BURN_ADDRESS;
  isBurningToken.value = true;
}

function openSendAssetModal(asset: AssetItem) {
  if (asset.kind === 'bch') {
    openSendAssetModalForBch();
    return;
  }
  if (!asset.category) return;
  openSendAssetModalForToken(asset.category);
}

function closeSendAssetModal() {
  if (activeOverlayScreen.value === 'send-asset') {
    activeOverlayScreen.value = 'none';
  }
  selectedSendNft.value = null;
}

const TEXT_FIELD_SELECTOR = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]), textarea';

// When a text field is focused the keyboard opens. Mark the page so pinned footers get out of the way, and
// bring the field into the middle of what is left of the screen once the keyboard has finished sliding up.
function onTextFieldFocusIn(event: FocusEvent) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches(TEXT_FIELD_SELECTOR)) return;
  document.documentElement.classList.add('is-typing');
  window.setTimeout(() => {
    if (document.activeElement === target) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 320);
}

function onTextFieldFocusOut() {
  window.setTimeout(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !active.matches(TEXT_FIELD_SELECTOR)) {
      document.documentElement.classList.remove('is-typing');
    }
  }, 120);
}

function updateViewportState() {
  isMobileView.value = window.innerWidth < 860;
  const visualViewport = window.visualViewport;
  document.documentElement.style.setProperty(
    '--purze-visual-viewport-height',
    `${visualViewport?.height ?? window.innerHeight}px`,
  );
  document.documentElement.style.setProperty(
    '--purze-visual-viewport-offset-top',
    `${visualViewport?.offsetTop ?? 0}px`,
  );
  if (!isMobileView.value) tokenListCollapsed.value = false;
}

function parseBchToSats(input: string): bigint | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,8})?$/.test(trimmed)) return null;
  const [wholePart, fractionPart = ''] = trimmed.split('.');
  const paddedFraction = (fractionPart + '00000000').slice(0, 8);
  const whole = BigInt(wholePart || '0');
  const fraction = BigInt(paddedFraction || '0');
  return whole * 100_000_000n + fraction;
}

function parseTokenAmount(input: string, decimals: number): bigint | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;

  const [wholePart, fractionPart = ''] = trimmed.split('.');
  if (fractionPart.length > decimals) return null;

  const paddedFraction = (fractionPart + '0'.repeat(decimals)).slice(0, decimals);
  const whole = BigInt(wholePart || '0');
  const fraction = paddedFraction ? BigInt(paddedFraction) : 0n;
  return whole * (10n ** BigInt(decimals)) + fraction;
}

type DestinationResolution = {
  address: string | null;
  isLegacy: boolean;
  error: string | null;
};

// Base58Check version bytes for legacy ("1...", "3...") addresses.
const LEGACY_VERSION_MAINNET_P2PKH = 0x00;
const LEGACY_VERSION_MAINNET_P2SH = 0x05;
const LEGACY_VERSION_TESTNET_P2PKH = 0x6f;
const LEGACY_VERSION_TESTNET_P2SH = 0xc4;

function looksLikeLegacyAddress(input: string): boolean {
  // Legacy BCH/BTC-style Base58Check addresses: no ':' prefix, start with 1/3 (mainnet) or m/n/2 (testnet).
  return /^[123mn][a-km-zA-HJ-NP-Z1-9]{25,39}$/.test(input);
}

// Accepts a raw destination string as typed by the user and, if it's a legacy Base58 address,
// converts it to the equivalent CashAddress. CashAddress-format input (with or without a
// 'bitcoincash:'/'bchtest:' prefix) is passed through unchanged, since mainnet-js already
// validates that format at send time.
function resolveDestinationAddress(rawInput: string, isMainnet: boolean, wantsTokenSupport: boolean): DestinationResolution {
  const trimmed = rawInput.trim();
  if (!trimmed) return { address: null, isLegacy: false, error: null };
  if (!looksLikeLegacyAddress(trimmed)) {
    return { address: trimmed, isLegacy: false, error: null };
  }

  const decoded = base58AddressToLockingBytecode(trimmed);
  if (typeof decoded === 'string') {
    return { address: null, isLegacy: true, error: `Invalid legacy address: ${decoded}` };
  }

  const isTestnetVersion = decoded.version === LEGACY_VERSION_TESTNET_P2PKH || decoded.version === LEGACY_VERSION_TESTNET_P2SH;
  const isMainnetVersion = decoded.version === LEGACY_VERSION_MAINNET_P2PKH || decoded.version === LEGACY_VERSION_MAINNET_P2SH;
  if (!isTestnetVersion && !isMainnetVersion) {
    return { address: null, isLegacy: true, error: 'Unrecognized legacy address format' };
  }
  if (isMainnet && !isMainnetVersion) {
    return { address: null, isLegacy: true, error: 'This is a testnet legacy address, but the active wallet is mainnet' };
  }
  if (!isMainnet && !isTestnetVersion) {
    return { address: null, isLegacy: true, error: 'This is a mainnet legacy address, but the active wallet is testnet' };
  }

  const prefix = isMainnet ? 'bitcoincash' : 'bchtest';
  const encoded = lockingBytecodeToCashAddress({ bytecode: decoded.bytecode, prefix, tokenSupport: wantsTokenSupport });
  if (typeof encoded === 'string') {
    return { address: null, isLegacy: true, error: `Could not convert legacy address: ${encoded}` };
  }

  return { address: encoded.address, isLegacy: true, error: null };
}

function formatBchAmountPlain(bch: number): string {
  if (!Number.isFinite(bch) || bch <= 0) return '';
  const trimmed = bch.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
  return trimmed;
}

let isSyncingSendAmounts = false;

function onSendBchAmountInput(event: Event) {
  const target = event.target as HTMLInputElement;
  sendBchAmount.value = target.value;
  if (isSyncingSendAmounts) return;
  if (bchUsdRate.value === null) return;

  const sats = parseBchToSats(target.value);
  isSyncingSendAmounts = true;
  if (sats === null) {
    sendUsdAmount.value = '';
  } else {
    const usd = (Number(sats) / 100_000_000) * bchUsdRate.value;
    sendUsdAmount.value = usd > 0 ? usd.toFixed(2) : '';
  }
  isSyncingSendAmounts = false;
}

function onSendUsdAmountInput(event: Event) {
  const target = event.target as HTMLInputElement;
  sendUsdAmount.value = target.value;
  if (isSyncingSendAmounts) return;
  if (bchUsdRate.value === null || bchUsdRate.value <= 0) return;

  const trimmed = target.value.trim();
  isSyncingSendAmounts = true;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed) || Number(trimmed) <= 0) {
    sendBchAmount.value = '';
  } else {
    const bch = Number(trimmed) / bchUsdRate.value;
    sendBchAmount.value = formatBchAmountPlain(bch);
  }
  isSyncingSendAmounts = false;
}

function resetSendForm() {
  isBurningToken.value = false;
  selectedSendNft.value = null;
  sendToAddress.value = '';
  sendBchAmount.value = '';
  sendUsdAmount.value = '';
  sendTokenAmount.value = '';
  sendDestinationMode.value = 'external';
  sendToWalletName.value = '';
  sendToWalletError.value = '';
}

function formatHistoryTxHash(hash: string): string {
  if (!hash) return '';
  if (hash.length <= 22) return hash;
  return `${hash.slice(0, 10)}...${hash.slice(-8)}`;
}

function formatHistoryTimestamp(timestamp?: number, blockHeight?: number): string {
  if (!timestamp) {
    return typeof blockHeight === 'number' && blockHeight <= 0 ? 'Pending confirmation' : 'Confirmed';
  }

  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) {
    return typeof blockHeight === 'number' && blockHeight <= 0 ? 'Pending confirmation' : 'Confirmed';
  }
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function formatNotificationTime(createdAt: number): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function openTokenHistoryTransaction(hash: string) {
  if (!hash) return;
  const url = isChipnet.value ? `${CHIPNET_EXPLORER_BASE_URL}/tx/${hash}` : explorerTxUrl(explorerId.value, customExplorer.value, hash);
  window.open(url, '_blank', 'noopener,noreferrer');
}

async function loadTokenSendHistory(force = false) {
  if (!activeWallet.value) {
    tokenSendHistory.value = [];
    tokenSendHistoryError.value = '';
    isLoadingTokenSendHistory.value = false;
    return;
  }

  if (!force && sendMode.value === 'token' && !sendTokenCategory.value) {
    tokenSendHistory.value = [];
    tokenSendHistoryError.value = '';
    isLoadingTokenSendHistory.value = false;
    return;
  }

  isLoadingTokenSendHistory.value = true;
  tokenSendHistoryError.value = '';
  try {
    const history = await activeWallet.value.getHistory({ unit: UnitEnum.SAT, count: 80 });
    tokenSendHistory.value = (history ?? []) as TokenHistoryItem[];
  } catch (error) {
    tokenSendHistory.value = [];
    tokenSendHistoryError.value = error instanceof Error ? error.message : 'Unable to load token transaction history';
  } finally {
    isLoadingTokenSendHistory.value = false;
  }
}

function onSendDestinationModeChange(value: string) {
  sendDestinationMode.value = value === 'wallet' ? 'wallet' : 'external';
  sendToWalletError.value = '';
  if (sendDestinationMode.value === 'external') {
    sendToWalletName.value = '';
    sendToAddress.value = '';
  } else if (!sendToWalletName.value && otherWalletOptions.value.length > 0) {
    sendToWalletName.value = otherWalletOptions.value[0].value;
  }
}

function onSendToWalletChange(value: string) {
  sendToWalletName.value = value;
}

async function resolveSendToWalletAddress() {
  if (sendDestinationMode.value !== 'wallet' || !sendToWalletName.value) return;

  const meta = getWalletMeta(sendToWalletName.value);
  if (!meta) {
    sendToWalletError.value = 'Selected wallet could not be found';
    sendToAddress.value = '';
    return;
  }

  isResolvingWalletAddress.value = true;
  sendToWalletError.value = '';
  try {
    const wallet = await openNamedWallet(meta.type, meta.name);
    const primary = getPrimaryAddresses(wallet);
    sendToAddress.value = sendMode.value === 'token' ? primary.tokenAddress : primary.address;
  } catch (error) {
    sendToAddress.value = '';
    sendToWalletError.value = error instanceof Error ? error.message : 'Failed to load wallet address';
  } finally {
    isResolvingWalletAddress.value = false;
  }
}

watch([sendToWalletName, sendMode, sendDestinationMode], () => {
  if (sendDestinationMode.value === 'wallet') {
    void resolveSendToWalletAddress();
  }
});

async function sendBch() {
  if (!activeWallet.value) {
    status.value = 'No active wallet selected';
    return;
  }

  const isMainnet = activeWallet.value.network === NetworkType.Mainnet;
  const destination = sendDestinationMode.value === 'external'
    ? resolveDestinationAddress(sendToAddress.value, isMainnet, false)
    : { address: sendToAddress.value.trim(), isLegacy: false, error: null };
  const sats = parseBchToSats(sendBchAmount.value);
  if (destination.error) {
    status.value = destination.error;
    return;
  }
  const cashaddr = destination.address;
  if (!cashaddr) {
    status.value = 'Destination address is required';
    return;
  }
  if (sats === null || sats <= 0n) {
    status.value = 'Enter a valid BCH amount';
    return;
  }

  isSendingFunds.value = true;
  try {
    const { txId } = await activeWallet.value.send([{ cashaddr, value: sats }]);
    const destinationSuffix = sendDestinationMode.value === 'wallet' && sendToWalletName.value ? ` to ${sendToWalletName.value}` : '';
    status.value = txId ? `${bchTicker.value} sent${destinationSuffix}. TxId: ${txId}` : `${bchTicker.value} sent${destinationSuffix}`;
    pushNotification('sendFunds', `You sent ${formatBchFromSats(sats)} ${bchTicker.value}${destinationSuffix}.`);
    resetSendForm();
    closeSendAssetModal();
    await refreshBalancesAndTokens();
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to send BCH';
  } finally {
    isSendingFunds.value = false;
  }
}

async function sendCashToken() {
  const wallet = activeWallet.value;
  if (!wallet) {
    status.value = 'No active wallet selected';
    return;
  }

  const isMainnet = wallet.network === NetworkType.Mainnet;
  const destination = sendDestinationMode.value === 'external'
    ? resolveDestinationAddress(sendToAddress.value, isMainnet, true)
    : { address: sendToAddress.value.trim(), isLegacy: false, error: null };
  const category = sendTokenCategory.value;
  const selectedToken = sendableTokens.value.find((token) => token.category === category);
  const nftSelection = selectedSendNft.value;
  const amount = nftSelection ? null : parseTokenAmount(sendTokenAmount.value, selectedToken?.decimals ?? 0);
  if (destination.error) {
    status.value = destination.error;
    return;
  }
  const cashaddr = destination.address;
  if (!cashaddr) {
    status.value = 'Destination token address is required';
    return;
  }
  if (!category) {
    status.value = 'Select a token category';
    return;
  }

  if (nftSelection) {
    if (nftSelection.holding.category !== category) {
      status.value = 'The selected NFT does not match the token category';
      return;
    }

    isSendingFunds.value = true;
    try {
      const currentHolding = nftHoldingsFromUtxos(await wallet.getUtxos())
        .find((holding) => holding.id === nftSelection.holding.id);
      if (!currentHolding) {
        status.value = 'This NFT is no longer available in this wallet. Refresh Collectibles and try again.';
        return;
      }

      const spec = nftSendSpec(currentHolding);
      const { txId } = await wallet.send([
        new TokenSendRequest({
          cashaddr,
          category: spec.category,
          amount: spec.amount,
          nft: spec.nft,
        } as ConstructorParameters<typeof TokenSendRequest>[0]),
      ]);
      const destinationSuffix = sendDestinationMode.value === 'wallet' && sendToWalletName.value ? ` to ${sendToWalletName.value}` : '';
      status.value = txId ? `NFT sent${destinationSuffix}. TxId: ${txId}` : `NFT sent${destinationSuffix}`;
      pushNotification('sendFunds', `You sent ${nftSelection.name}${destinationSuffix}.`);
      resetSendForm();
      closeSendAssetModal();
      await refreshBalancesAndTokens();
    } catch (error) {
      status.value = error instanceof Error ? error.message : 'Failed to send NFT';
    } finally {
      isSendingFunds.value = false;
    }
    return;
  }

  if (amount === null || amount <= 0n) {
    status.value = `Enter a valid token amount (max ${selectedToken?.decimals ?? 0} decimals)`;
    return;
  }

  if (!selectedToken || amount > selectedToken.fungibleAmount) {
    status.value = 'Insufficient token balance';
    return;
  }

  isSendingFunds.value = true;
  try {
    const { txId } = await wallet.send([
      new TokenSendRequest({
        cashaddr,
        category,
        amount,
      }),
    ]);
    const destinationSuffix = sendDestinationMode.value === 'wallet' && sendToWalletName.value ? ` to ${sendToWalletName.value}` : '';
    const actionLabel = isBurningToken.value ? 'CashToken burned' : 'CashToken sent';
    const notificationAction = isBurningToken.value ? 'You burned' : 'You sent';
    status.value = txId ? `${actionLabel}${destinationSuffix}. TxId: ${txId}` : `${actionLabel}${destinationSuffix}`;
    pushNotification('sendFunds', `${notificationAction} ${formatTokenAmount(amount, selectedToken.decimals)} ${selectedToken.symbol ?? selectedToken.displayName}${destinationSuffix}.`);
    resetSendForm();
    closeSendAssetModal();
    await refreshBalancesAndTokens();
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to send CashToken';
  } finally {
    isSendingFunds.value = false;
  }
}

async function buildMintNftDraft(
  wallet: ActiveWallet,
  selection: NftHolding,
  commitmentHex: string,
) {
  const utxos = await wallet.getUtxos();
  const currentHolding = nftHoldingsFromUtxos(utxos)
    .find((holding) => holding.id === selection.id);
  if (!currentHolding || currentHolding.capability !== 'minting') {
    throw new Error('This minting NFT is no longer available. Refresh Collectibles and try again.');
  }

  const { unsignedTransaction, sourceOutputs } = await wallet.tokenMint(
    selection.category,
    new TokenMintRequest({
      cashaddr: tokenWalletAddress.value,
      value: 1000n,
      nft: { capability: 'none', commitment: commitmentHex },
    }),
    false,
    { buildUnsigned: true, utxoIds: utxos },
  );
  if (!unsignedTransaction || !sourceOutputs?.length) {
    throw new Error('Could not prepare the mint transaction for review');
  }
  const transaction = decodeTransaction(hexToBin(unsignedTransaction));
  if (typeof transaction === 'string') {
    throw new Error(`Could not decode the mint transaction: ${transaction}`);
  }
  const inputSats = sourceOutputs.reduce((sum, output) => sum + output.valueSatoshis, 0n);
  const outputSats = transaction.outputs.reduce((sum, output) => sum + output.valueSatoshis, 0n);
  const feeSats = inputSats - outputSats;
  if (feeSats < 0n) {
    throw new Error('The mint transaction outputs exceed its available BCH');
  }
  return { feeSats, utxos };
}

async function prepareMintNft() {
  if (isPreparingMintNft.value || isSendingFunds.value) return;
  if (!enableNftMinting.value) {
    mintNftError.value = 'NFT minting is disabled in App settings';
    return;
  }
  const wallet = activeWallet.value;
  const selection = selectedMintNft.value;
  if (!wallet || !selection) {
    mintNftError.value = 'Select a minting NFT first';
    return;
  }
  if (selection.capability !== 'minting') {
    mintNftError.value = 'Only a minting NFT can create new NFTs';
    return;
  }
  if (!/^[0-9a-f]{64}$/i.test(selection.category)) {
    mintNftError.value = 'The NFT has an invalid collection ID';
    return;
  }
  if (mintNftCommitmentByteLength.value > 40) {
    mintNftError.value = 'NFT commitments are limited to 40 UTF-8 bytes';
    return;
  }
  if (!tokenWalletAddress.value) {
    mintNftError.value = 'Could not derive the wallet CashToken address';
    return;
  }

  isPreparingMintNft.value = true;
  mintNftError.value = '';
  try {
    const commitmentHex = binToHex(new TextEncoder().encode(mintNftCommitment.value));
    const draft = await buildMintNftDraft(wallet, selection, commitmentHex);
    mintNftReview.value = { feeSats: draft.feeSats, commitmentHex };
  } catch (error) {
    mintNftError.value = error instanceof Error ? error.message : 'Could not prepare the mint transaction';
  } finally {
    isPreparingMintNft.value = false;
  }
}

async function mintSelectedNft() {
  if (isSendingFunds.value || isPreparingMintNft.value) return;
  if (!enableNftMinting.value) {
    mintNftError.value = 'NFT minting is disabled in App settings';
    return;
  }
  if (!mintNftReview.value) {
    await prepareMintNft();
    return;
  }

  const wallet = activeWallet.value;
  const selection = selectedMintNft.value;
  if (!wallet || !selection) {
    mintNftError.value = 'Select a minting NFT first';
    return;
  }
  if (mintNftCommitmentByteLength.value > 40) {
    mintNftError.value = 'NFT commitments are limited to 40 UTF-8 bytes';
    return;
  }
  const commitmentHex = binToHex(new TextEncoder().encode(mintNftCommitment.value));
  if (commitmentHex !== mintNftReview.value.commitmentHex) {
    mintNftReview.value = null;
    mintNftError.value = 'The commitment changed. Review the transaction again.';
    return;
  }

  isSendingFunds.value = true;
  mintNftError.value = '';
  let successMessage = '';
  try {
    const draft = await buildMintNftDraft(wallet, selection, commitmentHex);
    if (draft.feeSats !== mintNftReview.value.feeSats) {
      mintNftReview.value = { feeSats: draft.feeSats, commitmentHex };
      mintNftError.value = 'Wallet inputs changed. Review the updated fee and confirm again.';
      return;
    }

    const { txId } = await wallet.tokenMint(
        selection.category,
      new TokenMintRequest({
        cashaddr: tokenWalletAddress.value,
        value: 1000n,
        nft: { capability: 'none', commitment: commitmentHex },
      }),
      false,
      { utxoIds: draft.utxos },
    );
    const collectionId = selection.category;
    successMessage = txId
      ? `Minted one immutable NFT in ${collectionId.slice(0, 8)}…${collectionId.slice(-6)}. TxId: ${txId}`
      : `Minted one immutable NFT in ${collectionId.slice(0, 8)}…${collectionId.slice(-6)}`;
    status.value = successMessage;
    pushNotification('sendFunds', `You minted an immutable NFT in collection ${collectionId.slice(0, 8)}…${collectionId.slice(-6)}.`);
    closeMintNftModal();

    try {
      await refreshBalancesAndTokens();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      status.value = `${successMessage}. Wallet refresh failed: ${detail}`;
    }
  } catch (error) {
    mintNftError.value = error instanceof Error ? error.message : 'Failed to mint NFT';
  } finally {
    isSendingFunds.value = false;
  }
}

async function sendFunds() {
  if (isSendingFunds.value) return;
  if (sendDestinationMode.value === 'wallet' && !sendToWalletName.value) {
    status.value = 'Select a destination wallet';
    return;
  }
  if (sendMode.value === 'token') {
    await sendCashToken();
    return;
  }
  await sendBch();
}

function fallbackTokenName(category: string): string {
  return `Token ${category.slice(0, 8)}`;
}

function persistTokenNameCache() {
  const entries = Object.entries(tokenNameCache.value);
  const boundedEntries = entries.slice(-MAX_TOKEN_NAME_CACHE_ENTRIES);
  tokenNameCache.value = Object.fromEntries(boundedEntries);
  localStorage.setItem(TOKEN_NAME_CACHE_STORAGE_KEY, JSON.stringify(tokenNameCache.value));
}

function persistUsdRateCache() {
  if (!usdRateCache.value) return;
  localStorage.setItem(USD_RATE_CACHE_STORAGE_KEY, JSON.stringify(usdRateCache.value));
}

function persistFiatRateCache() {
  if (!fiatRateCache.value) return;
  localStorage.setItem(FIAT_RATE_CACHE_STORAGE_KEY, JSON.stringify(fiatRateCache.value));
}

// Cauldron shows token prices in USD using the Delphi BCH/USD oracle that Riften's indexer publishes
// (the same indexer Purze already uses for token prices), in whole cents. Using that exact feed makes a
// token's USD price in Purze match Cauldron's. Stable endpoint, no authentication.
const CAULDRON_ORACLE_BASE_URL = 'https://indexer.riften.net/oracle';
const DELPHI_BCH_USD_V2_TOKEN_ID = 'be0d0d8324e8cda41d34b85bd203ce2482256eb337a0ad0fea82c2ddd7306c88';
/** An oracle price older than this is treated as stalled and the exchange median is used instead. */
const CAULDRON_ORACLE_MAX_AGE_SECONDS = 6 * 60 * 60;

async function fetchCauldronOracleBchUsd(): Promise<number | null> {
  try {
    const data = await fetchJsonWithTimeout(`${CAULDRON_ORACLE_BASE_URL}/delphi/closest?token_id=${DELPHI_BCH_USD_V2_TOKEN_ID}`, 6000);
    const cents = Number(data?.oracle_price);
    const timestamp = Number(data?.oracle_timestamp);
    if (!Number.isFinite(cents) || cents <= 0) return null;
    if (Number.isFinite(timestamp) && Date.now() / 1000 - timestamp > CAULDRON_ORACLE_MAX_AGE_SECONDS) return null;
    return cents / 100;
  } catch {
    return null;
  }
}

// Fallback when the oracle is unreachable or stalled: the median of several exchange tickers (plus
// CoinPaprika) tracks the market much more closely than a single slow-updating source.
const BCH_USD_SPOT_SOURCES: Array<{ url: string; parse: (data: any) => number }> = [
  { url: 'https://api.coinbase.com/v2/prices/BCH-USD/spot', parse: (data) => Number(data?.data?.amount) },
  {
    url: 'https://api.kraken.com/0/public/Ticker?pair=BCHUSD',
    parse: (data) => {
      const result = data?.result;
      const key = result ? Object.keys(result)[0] : undefined;
      return Number(key ? result[key]?.c?.[0] : Number.NaN);
    },
  },
  { url: 'https://www.bitstamp.net/api/v2/ticker/bchusd/', parse: (data) => Number(data?.last) },
];

async function fetchJsonWithTimeout(url: string, timeoutMs = 5000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function medianPrice(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median of the live sources; a source more than 2% away from the median is ignored as an outlier. */
async function fetchBchUsdMedian(extra: number | null): Promise<number | null> {
  const results = await Promise.allSettled(
    BCH_USD_SPOT_SOURCES.map(async (source) => source.parse(await fetchJsonWithTimeout(source.url))),
  );
  const prices = results.flatMap((result) => (result.status === 'fulfilled' && Number.isFinite(result.value) && result.value > 0 ? [result.value] : []));
  if (extra !== null && Number.isFinite(extra) && extra > 0) prices.push(extra);
  if (!prices.length) return null;
  const median = medianPrice(prices);
  const close = prices.filter((price) => Math.abs(price - median) / median <= 0.02);
  return close.length ? medianPrice(close) : median;
}

async function getBchUsdRateWithCache(force = false) {
  if (isChipnet.value) {
    bchChange24h.value = null;
    throw new Error('Testnet coins have no market price');
  }
  const now = Date.now();
  const ttl = isMobileView.value ? USD_RATE_CACHE_TTL_MOBILE_MS : USD_RATE_CACHE_TTL_DESKTOP_MS;
  if (!force && usdRateCache.value && now - usdRateCache.value.updatedAt < ttl) {
    bchChange24h.value = usdRateCache.value.change24h ?? null;
    return usdRateCache.value.rate;
  }

  try {
    // CoinPaprika still supplies the 24h change and is one of the median's inputs.
    let paprikaRate: number | null = null;
    let nextChange: number | null = null;
    try {
      const data = await fetchJsonWithTimeout(COINPAPRIKA_BCH_TICKER_URL, 6000);
      paprikaRate = typeof data?.quotes?.USD?.price === 'number' && Number.isFinite(data.quotes.USD.price) ? data.quotes.USD.price : null;
      const rawChange = data?.quotes?.USD?.percent_change_24h;
      nextChange = typeof rawChange === 'number' && Number.isFinite(rawChange) ? rawChange : null;
    } catch {
      // the exchange tickers below can still answer
    }
    const nextRate = (await fetchCauldronOracleBchUsd()) ?? (await fetchBchUsdMedian(paprikaRate));
    if (nextRate === null || Number.isNaN(nextRate)) {
      throw new Error('Invalid BCH/USD rate');
    }

    usdRateCache.value = { rate: nextRate, updatedAt: now, change24h: nextChange };
    bchChange24h.value = nextChange;
    persistUsdRateCache();
    return nextRate;
  } catch {
    const nextRate = await convert(1, 'bch', 'usd');
    usdRateCache.value = { rate: nextRate, updatedAt: now, change24h: null };
    bchChange24h.value = null;
    persistUsdRateCache();
    return nextRate;
  }
}

async function getUsdToFiatRatesWithCache(forceRefresh = false) {
  const now = Date.now();
  const ttl = isMobileView.value ? USD_RATE_CACHE_TTL_MOBILE_MS : USD_RATE_CACHE_TTL_DESKTOP_MS;
  if (!forceRefresh && fiatRateCache.value && now - fiatRateCache.value.updatedAt < ttl) {
    return fiatRateCache.value.rates;
  }

  try {
    const response = await fetch(USD_FIAT_RATE_API_URL);
    const data = await response.json();
    const rates = data?.rates ?? {};
    const filteredRates: Record<string, number> = { USD: 1 };
    for (const currency of SUPPORTED_FIAT_CURRENCIES) {
      if (currency === 'USD') continue;
      const rate = rates[currency];
      if (typeof rate === 'number' && !Number.isNaN(rate)) {
        filteredRates[currency] = rate;
      }
    }
    fiatRateCache.value = { rates: filteredRates, updatedAt: now };
    persistFiatRateCache();
    return filteredRates;
  } catch {
    try {
      const response = await fetch(USD_FIAT_RATE_FALLBACK_URL);
      const data = await response.json();
      const rates = data?.rates ?? { USD: 1 };
      fiatRateCache.value = { rates, updatedAt: now };
      persistFiatRateCache();
      return rates;
    } catch {
      return { USD: 1 };
    }
  }
}

async function updateFiatRate(forceRefresh = false) {
  if (fiatCurrency.value === 'USD') {
    usdToFiatRate.value = 1;
    return;
  }

  try {
    const rates = await getUsdToFiatRatesWithCache(forceRefresh);
    usdToFiatRate.value = rates[fiatCurrency.value] ?? 1;
  } catch {
    usdToFiatRate.value = 1;
  }
}

function formatAddressSingleLine(address: string): string {
  const trimmed = address.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 40) return trimmed;
  return `${trimmed.slice(0, 24)}....${trimmed.slice(-8)}`;
}

function formatAddressCompact(address: string, head = 26, tail = 5): string {
  const trimmed = address.trim();
  if (!trimmed) return '';
  if (trimmed.length <= head + tail + 3) return trimmed;
  return `${trimmed.slice(0, head)}...${trimmed.slice(-tail)}`;
}

/** "bch:bitcoincash:qp..." / "bitcoincash:qp..." / "qp..." all compare equal after this. */
function normalizeCashAddress(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^bch:/, '')
    .replace(/^(bitcoincash|bchtest):/, '');
}

function tokenTicker(asset: { kind: 'bch' | 'token'; symbol?: string; displayName: string }): string {
  if (asset.kind === 'bch') return bchTicker.value;
  const symbol = asset.symbol?.trim();
  return symbol ? `$${symbol.replace(/^\$+/, '')}` : asset.displayName;
}

function assetAmountLabel(asset: AssetItem): string {
  return asset.kind === 'bch' ? asset.amountText : `${asset.amountText} ${tokenTicker(asset)}`;
}

function persistTokenPreferences() {
  const hiddenCategories = Object.keys(hiddenTokenCategories.value);
  const favoriteCategories = Object.keys(favoriteTokenCategories.value);
  localStorage.setItem(HIDDEN_TOKEN_CATEGORIES_STORAGE_KEY, JSON.stringify(hiddenCategories));
  localStorage.setItem(FAVORITE_TOKEN_CATEGORIES_STORAGE_KEY, JSON.stringify(favoriteCategories));
}

function toggleFavoriteToken(category: string) {
  if (!category) return;
  if (favoriteTokenCategories.value[category]) {
    const { [category]: _removed, ...rest } = favoriteTokenCategories.value;
    favoriteTokenCategories.value = rest;
    status.value = 'Token removed from favorites';
  } else {
    favoriteTokenCategories.value = {
      ...favoriteTokenCategories.value,
      [category]: true,
    };
    status.value = 'Token added to favorites';
  }
  persistTokenPreferences();
}

function hideToken(category: string) {
  if (!category || hiddenTokenCategories.value[category]) return;
  hiddenTokenCategories.value = {
    ...hiddenTokenCategories.value,
    [category]: true,
  };
  persistTokenPreferences();
  if (sendTokenCategory.value === category) {
    sendTokenCategory.value = sendableTokens.value[0]?.category ?? '';
  }
  status.value = 'Token hidden from your default list';
}

function unhideToken(category: string) {
  if (!category || !hiddenTokenCategories.value[category]) return;
  const { [category]: _removed, ...rest } = hiddenTokenCategories.value;
  hiddenTokenCategories.value = rest;
  persistTokenPreferences();
  status.value = 'Token restored to your list';
}

function toggleShowHiddenTokensInModal() {
  showHiddenTokensInModal.value = !showHiddenTokensInModal.value;
}

async function copyTokenId(category: string) {
  if (!navigator.clipboard?.writeText) {
    status.value = 'Clipboard is unavailable on this browser';
    return;
  }
  try {
    await navigator.clipboard.writeText(category);
    copiedTokenId.value = category;
    if (copiedTokenTimer) {
      clearTimeout(copiedTokenTimer);
    }
    copiedTokenTimer = setTimeout(() => {
      if (copiedTokenId.value === category) {
        copiedTokenId.value = null;
      }
    }, 900);
    status.value = 'Token ID copied';
  } catch {
    status.value = 'Failed to copy token ID';
  }
}

async function openTokenDetail(asset: AssetItem) {
  if (asset.kind !== 'token' || !asset.category) return;

  tokenDetailAsset.value = asset;
  tokenDetailUrl.value = `${TOKEN_EXPLORER_BASE_URL}${asset.category}`;
  tokenDetailIframeSrc.value = '';
  tokenDetailError.value = '';
  tokenDetailLoading.value = true;
  tokenDetailOpen.value = true;

  try {
    // Best-effort fetch to confirm the detail page is reachable before loading it.
    await fetch(tokenDetailUrl.value, { mode: 'no-cors' });
  } catch {
    // tokenexplorer.cash may not expose CORS headers for a plain fetch; that's
    // fine, the iframe below loads the page directly as a normal navigation.
  } finally {
    tokenDetailIframeSrc.value = tokenDetailUrl.value;
    tokenDetailLoading.value = false;
  }
}

function closeTokenDetail() {
  tokenDetailOpen.value = false;
  tokenDetailAsset.value = null;
  tokenDetailUrl.value = '';
  tokenDetailIframeSrc.value = '';
  tokenDetailError.value = '';
  tokenDetailLoading.value = false;
}

function formatTokenAmount(amount: bigint, decimals: number): string {
  if (decimals <= 0) return amount.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const fraction = amount % scale;
  if (fraction === 0n) return whole.toString();

  const fractionText = fraction.toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${whole.toString()}.${fractionText}`;
}

function resolveMetadataIconUri(candidate?: string): string | undefined {
  if (!candidate) return undefined;
  const value = candidate.trim();
  if (!value) return undefined;
  if (value.startsWith('//')) {
    return `https:${value}`;
  }
  if (value.startsWith('ipfs://')) {
    return `${IPFS_GATEWAY}${value.slice('ipfs://'.length)}`;
  }
  if (value.startsWith('/ipfs/')) {
    return `${IPFS_GATEWAY}${value.slice('/ipfs/'.length)}`;
  }
  if (value.startsWith('http://') || value.startsWith('https://')) {
    return value;
  }
  return undefined;
}

function isAssetIconVisible(asset: AssetItem): boolean {
  if (!asset.iconUri) return false;
  if (failedIconUris.value[asset.iconUri]) return false;
  return failedAssetIcons.value[asset.key] !== true;
}

function onAssetIconError(evt: Event, assetKey: string, assetIconUri?: string) {
  const img = evt?.target as HTMLImageElement | undefined;

  // If the uri looks like an IPFS gateway URL, attempt rotate through fallbacks
  try {
    if (assetIconUri) {
      const matched = IPFS_GATEWAYS_LIST.findIndex((g) => assetIconUri.startsWith(g));
      // If it matched a known gateway, or contains '/ipfs/' path, try alternatives
      if (matched >= 0 || assetIconUri.includes('/ipfs/')) {
        const originalHash = assetIconUri.includes('/ipfs/')
          ? assetIconUri.split('/ipfs/').pop() ?? ''
          : assetIconUri;
        const currentTry = Number(img?.dataset?.gatewayTryIndex ?? 0);
        const nextTry = currentTry + 1;
        if (nextTry < IPFS_GATEWAYS_LIST.length) {
          const nextSrc = `${IPFS_GATEWAYS_LIST[nextTry]}${originalHash}`;
          if (img) {
            img.dataset.gatewayTryIndex = String(nextTry);
            img.src = nextSrc;
            return; // don't mark as failed yet
          }
        }
      }
    }
  } catch {
    // fallthrough to marking failed
  }

  // final failure path: mark failed and optionally set a fallback icon
  failedAssetIcons.value = {
    ...failedAssetIcons.value,
    [assetKey]: true,
  };
  if (assetIconUri) {
    failedIconUris.value = {
      ...failedIconUris.value,
      [assetIconUri]: true,
    };
  }
  if (img) {
    img.src = BCH_ICON_URI;
  }
}

async function fetchTokenName(category: string): Promise<TokenMetadata> {
  const cached = tokenNameCache.value[category];
  if (cached) return cached;

  const fallback = { name: fallbackTokenName(category), decimals: 0 };
  if (isChipnet.value) return fallback;
  try {
    const res = await fetch(`https://bcmr.paytaca.com/api/tokens/${category}/`);
    if (!res.ok) return fallback;

    const data = (await res.json()) as {
      error?: string;
      name?: string;
      uris?: Record<string, string | undefined>;
      identity?: { uris?: Record<string, string | undefined> };
      token?: { symbol?: string; decimals?: number };
    };
    if (data.error) return fallback;

    const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : fallback.name;
    const symbol = typeof data.token?.symbol === 'string' && data.token.symbol.trim() ? data.token.symbol.trim() : '';
    const decimals = typeof data.token?.decimals === 'number' && data.token.decimals >= 0
      ? Math.floor(data.token.decimals)
      : 0;
    const rawIconUri = data.uris?.image
      ?? data.uris?.icon
      ?? data.identity?.uris?.image
      ?? data.identity?.uris?.icon;
    const iconUri = resolveMetadataIconUri(rawIconUri);
    const result = symbol
      ? { name, symbol, decimals, ...(iconUri ? { iconUri } : {}) }
      : { name, decimals, ...(iconUri ? { iconUri } : {}) };
    tokenNameCache.value[category] = result;
    return result;
  } catch {
    return fallback;
  }
}

function hasMissingTokenMetadata(list: TokenSummary[]) {
  return list.some((token) => !tokenNameCache.value[token.category]);
}

async function resolveScanTokenBalances(tokenCounts: Record<string, bigint>): Promise<ScanTokenBalance[]> {
  const entries = Object.entries(tokenCounts).filter(([, amount]) => amount > 0n);
  const resolved = await Promise.all(
    entries.map(async ([category, amount]) => {
      const meta = await fetchTokenName(category);
      return {
        category,
        displayName: meta.name,
        symbol: meta.symbol,
        decimals: meta.decimals,
        amount,
      };
    }),
  );
  if (entries.length > 0) {
    persistTokenNameCache();
  }
  return resolved;
}

function formatScanTokenBalances(tokenBalances: ScanTokenBalance[]): string {
  if (tokenBalances.length === 0) return 'none';
  return tokenBalances.map((t) => `${t.symbol ?? t.displayName}: ${formatTokenAmount(t.amount, t.decimals)}`).join(', ');
}

function scanResultHasFunds(result: Pick<DerivationScanResult, 'balanceSats' | 'tokenBalances' | 'nfts'>): boolean {
  return result.balanceSats > 0n || result.tokenBalances.length > 0 || result.nfts.length > 0;
}

function formatScanNfts(groups: ScanNftGroup[]): string {
  const names = new Map(groups.map((g) => [g.category, g.symbol ?? g.displayName]));
  return formatNftGroups(groups, (category) => names.get(category) ?? `${category.slice(0, 8)}…`);
}

function scanCardTokens(result: DerivationScanResult) {
  return result.tokenBalances.map((t) => ({
    key: t.category,
    name: t.symbol ?? t.displayName,
    amountText: formatCompactTokenAmount(t.amount, t.decimals),
  }));
}

function scanCardNfts(result: DerivationScanResult) {
  return result.nftGroups.map((g) => ({
    key: g.category,
    name: g.symbol ?? g.displayName,
    count: g.count,
    mintingCount: g.mintingCount,
    mutableCount: g.mutableCount,
  }));
}

function scanCardBchText(sats: bigint): string {
  return sats > 0n ? formatBchFromSats(sats) : '0';
}

function emptyScanResult(candidate: { label: string; parent: string; full: string; chain: number; index: number; switchable: boolean }): DerivationScanResult {
  return {
    label: candidate.label,
    parent: candidate.parent,
    full: candidate.full,
    chain: candidate.chain,
    index: candidate.index,
    switchable: candidate.switchable,
    address: '',
    balanceSats: 0n,
    tokenBalances: [],
    nfts: [],
    nftGroups: [],
  };
}

type ScanUtxo = { satoshis: bigint; token?: { category?: string; amount?: bigint; nft?: unknown } };

// Reads one path's UTXOs into plain BCH, fungible balances and NFTs, and fills the result in.
async function applyUtxosToScanResult(scanResult: DerivationScanResult, utxos: ScanUtxo[]) {
  scanResult.balanceSats = utxos.filter((u) => u.token === undefined).reduce((sum, u) => sum + u.satoshis, 0n);
  const tokenCounts = utxos
    .filter((u) => u.token?.category)
    .reduce((acc, utxo) => {
      const category = utxo.token?.category ?? '';
      acc[category] = (acc[category] ?? 0n) + (utxo.token?.amount ?? 0n);
      return acc;
    }, {} as Record<string, bigint>);
  scanResult.tokenBalances = await resolveScanTokenBalances(tokenCounts);
  scanResult.nfts = nftHoldingsFromUtxos(utxos);
  scanResult.nftGroups = await resolveScanNftGroups(scanResult.nfts);
}

async function resolveScanNftGroups(nfts: NftHolding[]): Promise<ScanNftGroup[]> {
  const groups = summarizeNftsByCategory(nfts);
  const named = await Promise.all(groups.map(async (group) => {
    const meta = await fetchTokenName(group.category);
    return { ...group, displayName: meta.name, symbol: meta.symbol };
  }));
  if (named.length > 0) persistTokenNameCache();
  return named;
}

async function hydrateTokenNames(list: TokenSummary[]) {
  const missingCategories = list
    .map((token) => token.category)
    .filter((category) => !tokenNameCache.value[category]);

  if (missingCategories.length > 0) {
    await Promise.all(missingCategories.map((category) => fetchTokenName(category)));
    persistTokenNameCache();
  }

  tokenList.value = list.map((token) => {
    const nextName = tokenNameCache.value[token.category];
    const nextSymbol = nextName?.symbol;
    const nextIconUri = nextName?.iconUri;
    return nextSymbol
      ? { ...token, displayName: nextName.name, symbol: nextSymbol, iconUri: nextIconUri, decimals: nextName.decimals }
      : {
        ...token,
        displayName: nextName?.name ?? token.displayName,
        iconUri: nextIconUri,
        decimals: nextName?.decimals ?? token.decimals,
      };
  });
}

function formatBchFromSats(sats: bigint): string {
  const bch = Number(sats) / 100_000_000;
  return bch.toLocaleString(undefined, { maximumFractionDigits: 8 });
}

function formatCurrency(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '--';
  return value.toLocaleString(undefined, { style: 'currency', currency: fiatCurrency.value, maximumFractionDigits: 2 });
}

function formatUsd(value: number | null): string {
  if (value === null || Number.isNaN(value)) return 'Not available';
  return value.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
}

function formatLimitOrderUsdPrice(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumSignificantDigits: 6,
  }).format(value);
}

function formatLimitOrderReferenceTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString();
}

function applyTheme() {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme.value;
  document.documentElement.dataset.mode = settingsMode.value;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.value === 'dark' ? '#12081f' : '#efe6ff');
}
watch(settingsMode, applyTheme);

function onDarkModeToggle(event: Event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  theme.value = target.checked ? 'dark' : 'light';
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme.value);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies for this session.
  }
  applyTheme();
}

function setFontPreference(preference: 'manrope' | 'system') {
  fontPreference.value = preference;
  try {
    localStorage.setItem(FONT_PREFERENCE_STORAGE_KEY, preference);
  } catch {
    status.value = 'Font choice applies for this session, but could not be saved in this browser';
  }
}

function loadPersistedClientCaches() {
  try {
    theme.value = localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    theme.value = 'dark';
  }
  try {
    fontPreference.value = localStorage.getItem(FONT_PREFERENCE_STORAGE_KEY) === 'system' ? 'system' : 'manrope';
  } catch {
    fontPreference.value = 'manrope';
  }
  applyTheme();

  try {
    const rawTokenCache = localStorage.getItem(TOKEN_NAME_CACHE_STORAGE_KEY);
    if (rawTokenCache) {
      const parsed = JSON.parse(rawTokenCache) as Record<string, TokenMetadata>;
      if (parsed && typeof parsed === 'object') {
        tokenNameCache.value = parsed;
      }
    }
  } catch {
    tokenNameCache.value = {};
  }

  try {
    const rawUsdRateCache = localStorage.getItem(USD_RATE_CACHE_STORAGE_KEY);
    if (rawUsdRateCache) {
      const parsed = JSON.parse(rawUsdRateCache) as UsdRateCache;
      if (typeof parsed?.rate === 'number' && typeof parsed?.updatedAt === 'number') {
        usdRateCache.value = parsed;
        bchChange24h.value = typeof parsed.change24h === 'number' ? parsed.change24h : null;
      }
    }
  } catch {
    usdRateCache.value = null;
  }

  try {
    const rawFiatRateCache = localStorage.getItem(FIAT_RATE_CACHE_STORAGE_KEY);
    if (rawFiatRateCache) {
      const parsed = JSON.parse(rawFiatRateCache) as FiatRateCache;
      if (parsed && typeof parsed === 'object' && typeof parsed.updatedAt === 'number') {
        fiatRateCache.value = parsed;
      }
    }
  } catch {
    fiatRateCache.value = null;
  }

  try {
    const rawFiatCurrency = localStorage.getItem(FIAT_CURRENCY_STORAGE_KEY);
    if (rawFiatCurrency && SUPPORTED_FIAT_CURRENCIES.includes(rawFiatCurrency)) {
      fiatCurrency.value = rawFiatCurrency;
    }
  } catch {
    fiatCurrency.value = DEFAULT_FIAT_CURRENCY;
  }

  try {
    const rawHiddenCategories = localStorage.getItem(HIDDEN_TOKEN_CATEGORIES_STORAGE_KEY);
    if (rawHiddenCategories) {
      const parsed = JSON.parse(rawHiddenCategories) as string[];
      if (Array.isArray(parsed)) {
        hiddenTokenCategories.value = Object.fromEntries(parsed.filter((value) => typeof value === 'string').map((value) => [value, true]));
      }
    }
  } catch {
    hiddenTokenCategories.value = {};
  }

  try {
    const rawFavoriteCategories = localStorage.getItem(FAVORITE_TOKEN_CATEGORIES_STORAGE_KEY);
    if (rawFavoriteCategories) {
      const parsed = JSON.parse(rawFavoriteCategories) as string[];
      if (Array.isArray(parsed)) {
        favoriteTokenCategories.value = Object.fromEntries(parsed.filter((value) => typeof value === 'string').map((value) => [value, true]));
      }
    }
  } catch {
    favoriteTokenCategories.value = {};
  }

  try {
    const rawNotificationSettings = localStorage.getItem(NOTIFICATION_SETTINGS_STORAGE_KEY);
    if (rawNotificationSettings) {
      const parsed = JSON.parse(rawNotificationSettings) as Partial<Record<NotificationSettingKey, boolean>>;
      notificationSettings.value = {
        sendFunds: parsed.sendFunds !== false,
        receiveFunds: parsed.receiveFunds !== false,
        walletConnectApproval: parsed.walletConnectApproval !== false,
        tradingActivity: parsed.tradingActivity !== false,
      };
    }
  } catch {
    notificationSettings.value = {
      sendFunds: true,
      receiveFunds: true,
      walletConnectApproval: true,
      tradingActivity: true,
    };
  }

  try {
    const rawNotificationEvents = localStorage.getItem(NOTIFICATION_EVENTS_STORAGE_KEY);
    if (rawNotificationEvents) {
      const parsed = JSON.parse(rawNotificationEvents) as NotificationEventItem[];
      if (Array.isArray(parsed)) {
        notificationEvents.value = parsed
          .filter((eventItem) =>
            eventItem &&
            typeof eventItem.id === 'string' &&
            (eventItem.type === 'sendFunds' || eventItem.type === 'receiveFunds' || eventItem.type === 'walletConnectApproval' || eventItem.type === 'tradingActivity') &&
            typeof eventItem.label === 'string' &&
            typeof eventItem.message === 'string' &&
            typeof eventItem.icon === 'string' &&
            typeof eventItem.createdAt === 'number' &&
            typeof eventItem.read === 'boolean',
          )
          .slice(0, 60);
      }
    }
  } catch {
    notificationEvents.value = [];
  }
}

function resetNotificationBalanceBaseline() {
  previousBchBalance.value = null;
  previousTokenTotals.value = {};
  hasNotificationBalanceBaseline.value = false;
}

function saveWallets() {
  localStorage.setItem('slim.wallets', JSON.stringify(wallets.value));
  localStorage.setItem('slim.activeWalletName', activeWalletName.value);
}

function loadWallets() {
  const raw = localStorage.getItem('slim.wallets');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as ManagedWallet[];
    if (Array.isArray(parsed)) {
      wallets.value = parsed.filter(
        (w) =>
          typeof w?.name === 'string' &&
          (w.type === 'single' || w.type === 'hd') &&
          (w.source === undefined || w.source === 'created' || w.source === 'imported'),
      );
    }
  } catch {
    wallets.value = [];
  }
  const active = localStorage.getItem('slim.activeWalletName');
  if (active && wallets.value.some((w) => w.name === active)) {
    activeWalletName.value = active;
    activeWalletType.value = wallets.value.find((w) => w.name === active)?.type ?? 'single';
  }
}

function getWalletMeta(name: string) {
  return wallets.value.find((w) => w.name === name) ?? null;
}

// --- Wallet list order -------------------------------------------------------
// The active wallet is always first so it is easy to spot; the rest follow the chosen order.
type WalletSortMode = 'recent' | 'name' | 'balance' | 'added';
const WALLET_SORT_STORAGE_KEY = 'purze.walletSort.v1';
const WALLET_LAST_USED_STORAGE_KEY = 'purze.walletLastUsed.v1';
const WALLET_SORT_OPTIONS: Array<{ id: WalletSortMode; label: string }> = [
  { id: 'recent', label: 'Recent' },
  { id: 'name', label: 'Name' },
  { id: 'balance', label: 'Balance' },
  { id: 'added', label: 'Added' },
];

function loadWalletSortMode(): WalletSortMode {
  try {
    const saved = localStorage.getItem(WALLET_SORT_STORAGE_KEY);
    return saved === 'name' || saved === 'balance' || saved === 'added' ? saved : 'recent';
  } catch {
    return 'recent';
  }
}

function loadWalletLastUsed(): Record<string, number> {
  try {
    const parsed = JSON.parse(localStorage.getItem(WALLET_LAST_USED_STORAGE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'number' && Number.isFinite(value))) as Record<string, number>;
  } catch {
    return {};
  }
}

const walletSortMode = ref<WalletSortMode>(loadWalletSortMode());
const walletLastUsed = ref<Record<string, number>>(loadWalletLastUsed());

function setWalletSortMode(mode: WalletSortMode) {
  walletSortMode.value = mode;
  try {
    localStorage.setItem(WALLET_SORT_STORAGE_KEY, mode);
  } catch {
    // best effort
  }
}

// Remember when each wallet was last selected, whichever way it became active.
watch(activeWalletName, (name) => {
  if (!name) return;
  walletLastUsed.value = { ...walletLastUsed.value, [name]: Date.now() };
  try {
    localStorage.setItem(WALLET_LAST_USED_STORAGE_KEY, JSON.stringify(walletLastUsed.value));
  } catch {
    // best effort
  }
});

const sortedWallets = computed(() => {
  const active = activeWalletName.value;
  const mode = walletSortMode.value;
  const entries = wallets.value.map((wallet, index) => ({ wallet, index }));
  entries.sort((a, b) => {
    if (a.wallet.name === active) return -1;
    if (b.wallet.name === active) return 1;
    let order = 0;
    if (mode === 'recent') {
      order = (walletLastUsed.value[b.wallet.name] ?? 0) - (walletLastUsed.value[a.wallet.name] ?? 0);
    } else if (mode === 'name') {
      order = a.wallet.name.localeCompare(b.wallet.name, undefined, { sensitivity: 'base', numeric: true });
    } else if (mode === 'balance') {
      const diff = getWalletBalanceEntry(b.wallet.name).sats - getWalletBalanceEntry(a.wallet.name).sats;
      order = diff > 0n ? 1 : diff < 0n ? -1 : 0;
    }
    return order || a.index - b.index;
  });
  return entries.map((entry) => entry.wallet);
});

function getWalletBalanceEntry(name: string): WalletBalanceEntry {
  return walletBalances.value[name] ?? { sats: 0n, loading: false };
}

function walletFiatValue(sats: bigint): number | null {
  if (isChipnet.value || bchUsdRate.value === null) return null;
  return (Number(sats) / 100_000_000) * bchUsdRate.value * usdToFiatRate.value;
}

async function loadWalletBalanceEntry(walletName: string) {
  const meta = getWalletMeta(walletName);
  if (!meta) return;

  if (walletName === activeWalletName.value && activeWallet.value) {
    walletBalances.value = {
      ...walletBalances.value,
      [walletName]: { sats: bchBalance.value, loading: false },
    };
    walletNfts.value = {
      ...walletNfts.value,
      [walletName]: nftHoldings.value.length > 0,
    };
    return;
  }

  walletBalances.value = {
    ...walletBalances.value,
    [walletName]: { sats: getWalletBalanceEntry(walletName).sats, loading: true, error: undefined },
  };

  try {
    const wallet = await openNamedWallet(meta.type, walletName);
    const utxos = await wallet.getUtxos();
    const sats = utxos.filter((u) => u.token === undefined).reduce((sum, u) => sum + u.satoshis, 0n);
    walletBalances.value = {
      ...walletBalances.value,
      [walletName]: { sats, loading: false },
    };
    walletNfts.value = {
      ...walletNfts.value,
      [walletName]: nftHoldingsFromUtxos(utxos).length > 0,
    };
  } catch (error) {
    walletBalances.value = {
      ...walletBalances.value,
      [walletName]: {
        sats: getWalletBalanceEntry(walletName).sats,
        loading: false,
        error: error instanceof Error ? error.message : 'Failed to load balance',
      },
    };
  }
}

function walletHasNfts(name: string): boolean {
  return walletNfts.value[name] === true;
}

async function refreshAllWalletBalances() {
  if (bchUsdRate.value === null) {
    try {
      bchUsdRate.value = await getBchUsdRateWithCache();
    } catch {
      // Grand total will still show BCH amounts even if the fiat rate is unavailable.
    }
  }
  await Promise.all(wallets.value.map((w) => loadWalletBalanceEntry(w.name)));
}

// Wallet list: balances first (fast), then the Cauldron scan in the background.
async function refreshWalletListFigures(force = false) {
  void refreshAllWalletCauldron(force);
  await refreshAllWalletBalances();
}

async function onActiveWalletChange(value: string) {
  activeWalletName.value = value;
  await loadActiveWallet(value);
  closeWalletListModal();
  status.value = `Active wallet switched to ${value}. Balances and tokens refreshed.`;
}

function onModeChange(value: string) {
  mode.value = value === 'import' ? 'import' : 'create';
}

function onWalletTypeChange(value: string) {
  importWalletType.value = value === 'hd' ? 'hd' : 'single';
}

function onImportSourceTypeChange(value: string) {
  importSourceType.value = value === 'wif' ? 'wif' : 'seed';
  if (importSourceType.value === 'wif') {
    // A WIF encodes a single private key, so it can only ever produce a
    // single-address wallet - there is no derivation tree to walk.
    importWalletType.value = 'single';
  }
}

function onDerivationPathTypeChange(value: string) {
  if (value === 'bitcoindotcom' || value === 'zapit' || value === 'custom') {
    derivationPathType.value = value;
    return;
  }
  derivationPathType.value = 'standard';
}

function inferDerivationSelection(path: string): { type: DerivationPathType; customPath: string } {
  if (path === DERIVATION_PATHS.standard.parent || path === DERIVATION_PATHS.standard.full) {
    return { type: 'standard', customPath: '' };
  }
  if (path === DERIVATION_PATHS.bitcoindotcom.parent || path === DERIVATION_PATHS.bitcoindotcom.full) {
    return { type: 'bitcoindotcom', customPath: '' };
  }
  if (path === DERIVATION_PATHS.zapit.parent || path === DERIVATION_PATHS.zapit.full) {
    return { type: 'zapit', customPath: '' };
  }
  return { type: 'custom', customPath: path };
}

function syncDerivationEditorFromActiveWallet() {
  const currentPath = activeDerivationPath.value;
  if (!currentPath || currentPath === 'Not available') {
    derivationUpdateType.value = 'standard';
    customDerivationPathUpdate.value = '';
    return;
  }
  const inferred = inferDerivationSelection(currentPath);
  derivationUpdateType.value = inferred.type;
  customDerivationPathUpdate.value = inferred.customPath;
}

function syncDerivationEditorFromPath(path: string) {
  if (!path || path === 'Not available') {
    derivationUpdateType.value = 'standard';
    customDerivationPathUpdate.value = '';
    return;
  }
  const inferred = inferDerivationSelection(path);
  derivationUpdateType.value = inferred.type;
  customDerivationPathUpdate.value = inferred.customPath;
}

function onDerivationUpdateTypeChange(value: string) {
  if (value === 'bitcoindotcom' || value === 'zapit' || value === 'custom') {
    derivationUpdateType.value = value;
    return;
  }
  derivationUpdateType.value = 'standard';
}

async function onDerivationUpdateTypeChangeAndApply(value: string) {
  if (isUpdatingDerivation.value) {
    return;
  }
  // Tapping the path the wallet is already on is a no-op: no reload, no WalletConnect churn.
  const currentPath = activeDerivationPath.value;
  if (value !== 'custom' && currentPath && currentPath !== 'Not available' && inferDerivationSelection(currentPath).type === value) {
    derivationUpdateType.value = value;
    return;
  }
  onDerivationUpdateTypeChange(value);
  if (derivationUpdateType.value === 'custom') {
    return;
  }
  await updateActiveWalletDerivationPath();
}

async function applyCustomDerivationIfValid() {
  if (derivationUpdateType.value !== 'custom' || isUpdatingDerivation.value) {
    return;
  }
  if (!customDerivationPathUpdate.value.trim()) {
    return;
  }
  await updateActiveWalletDerivationPath();
}

function getWalletDerivationString(wallet: ActiveWallet): string {
  if ('derivationPath' in wallet) return (wallet as { derivationPath: string }).derivationPath;
  if ('derivation' in wallet) return (wallet as { derivation: string }).derivation;
  return 'Not available';
}

// Converts a plain CashAddress ("bitcoincash:q...") into its token-aware twin ("bitcoincash:z...").
function toTokenAwareAddress(address: string): string | null {
  const decoded = cashAddressToLockingBytecode(address);
  if (typeof decoded === 'string') return null;
  const prefix = address.includes(':') ? address.split(':')[0] : 'bitcoincash';
  const encoded = lockingBytecodeToCashAddress({ bytecode: decoded.bytecode, prefix, tokenSupport: true });
  return typeof encoded === 'string' ? null : encoded.address;
}

const donationTokenAddress = computed(() => toTokenAwareAddress(PURZE_DONATION_BCH_ADDRESS));
const donationAddress = computed(() => donationAddressType.value === 'token'
  ? donationTokenAddress.value
  : PURZE_DONATION_BCH_ADDRESS);

// The addresses a wallet presents to the outside world: Dashboard, Receive and WalletConnect.
//
// For HD wallets, getDepositAddress() without an index returns the *next available* address
// and keeps moving on. Other wallets restoring the same seed and derivation path show the
// FIRST address (index 0), which is where a dApp such as Cauldron looks for your BCH and
// tokens. Pinning index 0 keeps Purze on that same address. The token-aware address is the
// same key re-encoded, so it is derived from the pinned address instead of asked for again.
function getPrimaryAddresses(wallet: ActiveWallet): { address: string; tokenAddress: string } {
  if (wallet instanceof HDWallet || wallet instanceof TestNetHDWallet) {
    const address = wallet.getDepositAddress(0);
    return { address, tokenAddress: toTokenAwareAddress(address) ?? wallet.getTokenDepositAddress() };
  }
  return { address: wallet.getDepositAddress(), tokenAddress: wallet.getTokenDepositAddress() };
}

async function loadActiveWallet(name: string) {
  const meta = getWalletMeta(name);
  if (!meta) {
    throw new Error('Unknown wallet');
  }

  activeWalletType.value = meta.type;
  activeWalletName.value = name;

  const wallet: ActiveWallet = await openNamedWallet(meta.type, name);

  // The active wallet trades through this instance; drop any background copy opened earlier.
  forgetTradingWallet(name);
  activeWallet.value = wallet;
  const primary = getPrimaryAddresses(wallet);
  walletAddress.value = primary.address;
  tokenWalletAddress.value = primary.tokenAddress;
  showSeedPhrase.value = false;
  managerMode.value = 'none';
  syncDerivationEditorFromActiveWallet();
  resetNotificationBalanceBaseline();

  // Bind every live WalletConnect session to the address that is selected NOW.
  // This runs alongside (not after) the balance refresh so that a slow or failing
  // network call can never leave a dApp pointed at the previous derivation.
  const sessionSync = syncSessionAddresses();
  try {
    await refreshBalancesAndTokens();
  } catch (error) {
    status.value = error instanceof Error ? `Wallet loaded, but balances could not be refreshed: ${error.message}` : 'Wallet loaded, but balances could not be refreshed';
  }
  await sessionSync;
  saveWallets();
  // WizardConnect sessions belong to a wallet: reconnect this wallet's, pause the others.
  void wizard.restoreSessions();

  if (actionSheetWalletName.value) {
    void loadManageWalletDetails(actionSheetWalletName.value);
  }
}

async function loadManageWalletDetails(walletName: string) {
  const meta = getWalletMeta(walletName);
  if (!meta) {
    manageWalletDetails.value = null;
    return;
  }

  const base: ManageWalletDetails = {
    name: walletName,
    type: meta.type,
    source: meta.source,
    isActive: walletName === activeWalletName.value,
  };

  loadingManageWalletDetails.value = true;
  manageWalletDetails.value = base;
  try {
    const wallet = await openNamedWallet(meta.type, walletName);
    const primary = getPrimaryAddresses(wallet);
    manageWalletDetails.value = {
      ...base,
      address: primary.address,
      tokenAddress: primary.tokenAddress,
      derivation: getWalletDerivationString(wallet),
      canConvertToHd: meta.type === 'single' && !!(wallet as { mnemonic?: string }).mnemonic,
    };
    syncDerivationEditorFromPath(manageWalletDetails.value.derivation ?? 'Not available');
  } catch (error) {
    manageWalletDetails.value = {
      ...base,
      error: error instanceof Error ? error.message : 'Failed to load wallet details',
    };
  } finally {
    loadingManageWalletDetails.value = false;
  }
}

function openWalletActionSheet(walletName: string) {
  actionSheetWalletName.value = walletName;
  renameInput.value = walletName;
  renameError.value = '';
  manageModalMode.value = 'overview';
  activeOverlayScreen.value = 'manage-wallet';
  void loadManageWalletDetails(walletName);
}

function closeWalletActionSheet() {
  actionSheetWalletName.value = null;
  manageWalletDetails.value = null;
  loadingManageWalletDetails.value = false;
  manageModalMode.value = 'overview';
  if (activeOverlayScreen.value === 'manage-wallet') {
    activeOverlayScreen.value = 'none';
  }
}

function openCreateImportModal() {
  activeOverlayScreen.value = 'create-import';
}

function closeCreateImportModal() {
  if (activeOverlayScreen.value === 'create-import') {
    activeOverlayScreen.value = 'none';
  }
  importSourceType.value = 'seed';
  importWif.value = '';
  showAdvancedDerivation.value = false;
}

function openAboutModal() {
  activeOverlayScreen.value = 'about';
}

function closeAboutModal() {
  if (activeOverlayScreen.value === 'about') {
    activeOverlayScreen.value = 'none';
  }
}

// Dark modules on a white background: this is the polarity every QR scanner
// supports (inverted light-on-dark codes fail on a number of scanner apps).
async function generateQrDataUrl(text: string, width = 280): Promise<string> {
  const value = text.trim();
  if (!value) return '';
  const qrcode = await import('qrcode');
  return qrcode.toDataURL(value, {
    margin: 1,
    width,
    color: {
      dark: '#0b0616',
      light: '#ffffff',
    },
  });
}

async function renderReceiveQr() {
  const address = selectedReceiveAddress.value.trim();
  if (!address) {
    receiveQrDataUrl.value = '';
    return;
  }

  isGeneratingReceiveQr.value = true;
  try {
    receiveQrDataUrl.value = await generateQrDataUrl(address, 280);
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to generate QR';
    receiveQrDataUrl.value = '';
  } finally {
    isGeneratingReceiveQr.value = false;
  }
}

async function renderDonationQr() {
  const address = donationAddress.value;
  if (!address) {
    donationQrDataUrl.value = '';
    status.value = 'Could not derive the CashToken donation address';
    return;
  }

  isGeneratingDonationQr.value = true;
  try {
    donationQrDataUrl.value = await generateQrDataUrl(address, 280);
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to generate donation QR';
    donationQrDataUrl.value = '';
  } finally {
    isGeneratingDonationQr.value = false;
  }
}

async function copyDonationAddress() {
  const address = donationAddress.value;
  if (!address) {
    status.value = 'Could not derive the CashToken donation address';
    return;
  }
  await copyText(address, donationAddressType.value === 'token' ? 'CashToken donation address' : 'BCH donation address');
}

async function openDonationModal() {
  donationAddressType.value = 'bch';
  donationModalVisible.value = true;
  await renderDonationQr();
}

async function selectDonationAddressType(type: 'bch' | 'token') {
  donationAddressType.value = type;
  await renderDonationQr();
}

function closeDonationModal() {
  donationModalVisible.value = false;
}

async function openReceiveModal() {
  receiveAddressType.value = 'bch';
  activeOverlayScreen.value = 'receive';
  await renderReceiveQr();
}

// "Receive" from an asset screen: BCH receives on the BCH address, CashTokens on the token-aware address.
async function openReceiveForAsset(asset: AssetItem) {
  receiveAddressType.value = asset.kind === 'token' ? 'token' : 'bch';
  activeOverlayScreen.value = 'receive';
  await renderReceiveQr();
}

// Tapping the small dashboard QR opens the Receive sheet on the same address type, with the large QR.
async function openReceiveFromDashboardQr() {
  receiveAddressType.value = dashboardQrType.value === 'token' ? 'token' : 'bch';
  activeOverlayScreen.value = 'receive';
  await renderReceiveQr();
}

function closeReceiveModal() {
  if (activeOverlayScreen.value === 'receive') {
    activeOverlayScreen.value = 'none';
  }
}

async function copyText(text: string, label: string) {
  if (!text) return;
  if (!navigator.clipboard?.writeText) {
    status.value = 'Clipboard is unavailable on this browser';
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    status.value = `${label} copied`;
  } catch {
    status.value = `Failed to copy ${label.toLowerCase()}`;
  }
}

// --- Convert a single-address wallet to an HD wallet -----------------------------------------
// WizardConnect needs an HD wallet. A single-address wallet created or imported from a recovery
// phrase already has everything an HD wallet needs, so this only re-saves the SAME phrase as an
// HD wallet on the account path above the single address. Nothing is sent on-chain. For the
// usual m/44'/145'/0'/0/0 the Dashboard address stays exactly the same (the app pins index 0).
// A WIF import has no recovery phrase, so it cannot be converted.
const isConvertingToHd = ref(false);
const canConvertToHd = computed(() => !!activeWallet.value && activeWalletType.value === 'single' && !!activeSeedPhrase.value);

async function convertWalletToHd(name: string = activeWalletName.value) {
  if (isConvertingToHd.value) return;
  const meta = getWalletMeta(name);
  if (!meta || meta.type !== 'single') return;

  isConvertingToHd.value = true;
  try {
    // Always read the stored MAINNET entry (even in chipnet mode): it is the source of truth and
    // keeps the chipnet twin derived from the same phrase.
    const mainnetWallet = await Wallet.named(name);
    const oldId = mainnetWallet.toDbString();
    const parsed = parseWalletId(oldId);
    if (!parsed || parsed.kind !== 'seed') {
      status.value = 'This wallet was imported from a private key (WIF) and has no recovery phrase, so it cannot be converted to HD.';
      return;
    }
    const split = splitPath(parsed.path);
    if (!split) {
      status.value = 'This wallet uses a derivation path that cannot be converted automatically.';
      return;
    }

    const addressChanges = split.chain !== 0 || split.index !== 0;
    const confirmed = window.confirm(
      addressChanges
        ? `Convert "${name}" to an HD wallet?\n\nThis wallet uses the address at ${split.fullPath}. An HD wallet shows the first address of ${split.accountPath} instead (…/0/0), so the Dashboard address WILL CHANGE. Your funds stay on the old address; use "Scan for missing funds" afterwards to move them.\n\nYour recovery phrase stays the same. Nothing is sent on-chain.`
        : `Convert "${name}" to an HD wallet?\n\nYour recovery phrase and your Dashboard address stay the same, and nothing is sent on-chain. WizardConnect needs an HD wallet.`,
    );
    if (!confirmed) return;

    if (name !== activeWalletName.value) await loadActiveWallet(name);

    const hdId = `hd:mainnet:${parsed.mnemonic}:${split.accountPath}`;
    try {
      await HDWallet.replaceNamed(name, hdId);
      await TestNetHDWallet.replaceNamed(name, hdId.replace(':mainnet:', ':testnet:'));
    } catch (error) {
      // Put the single-address wallet back exactly as it was.
      try {
        await Wallet.replaceNamed(name, oldId);
        await TestNetWallet.replaceNamed(name, oldId.replace(':mainnet:', ':testnet:'));
      } catch {
        // Nothing more can be done here; the recovery phrase is unchanged either way.
      }
      throw error;
    }

    wallets.value = wallets.value.map((w) => (w.name === name ? { ...w, type: 'hd' as WalletKind } : w));
    await loadActiveWallet(name);
    status.value = addressChanges
      ? `${name} is now an HD wallet. Its address changed; scan for funds on the old address.`
      : `${name} is now an HD wallet. Your address is unchanged.`;
  } catch (error) {
    status.value = error instanceof Error ? `Could not convert wallet: ${error.message}` : 'Could not convert wallet';
  } finally {
    isConvertingToHd.value = false;
  }
}

async function ensureManagedWalletActive() {
  const walletName = actionSheetWalletName.value;
  if (!walletName) return false;
  if (activeWalletName.value !== walletName) {
    await loadActiveWallet(walletName);
  }
  return true;
}

async function openManageDerivation() {
  const ok = await ensureManagedWalletActive();
  if (!ok) return;
  syncDerivationEditorFromActiveWallet();
  manageModalMode.value = 'derivation';
}

// Dashboard shortcut: open this wallet's Derivation tab and start the scan, so funds sitting on another
// path can be found and swept ("Sweep here") in two taps.
async function openQuickScanFunds() {
  const name = activeWalletName.value;
  if (!name) return;
  await openWalletManagerAction(name, 'derivation');
  if (isScanningActiveWalletDerivations.value) return;
  if (activeSeedPhrase.value) void scanActiveWalletDerivationPaths();
}

async function openManageBackup() {
  const ok = await ensureManagedWalletActive();
  if (!ok) return;
  showSeedPhrase.value = false;
  manageModalMode.value = 'backup';
}

async function deleteWalletFromDb(name: string, dbName: 'bitcoincash' | 'bchtest') {
  if (!name) throw new Error('Wallet name must be non-empty');

  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(dbName);

    request.onerror = () => reject(new Error(`Failed to open database: ${dbName}`));

    request.onsuccess = () => {
      const db = request.result;
      const storeName = 'wallet';
      if (!db.objectStoreNames.contains(storeName)) {
        db.close();
        resolve();
        return;
      }

      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const delRequest = store.delete(name);

      delRequest.onsuccess = () => {
        db.close();
        resolve();
      };

      delRequest.onerror = () => {
        db.close();
        reject(new Error(`Failed to delete wallet: ${name}`));
      };
    };
  });
}

// --- Rename a wallet ----------------------------------------------------------------------
// A wallet's name is its key in storage (IndexedDB entries for mainnet + chipnet), in the
// wallet list, and on its saved WizardConnect sessions. Rename copies the stored entry under
// the new name, verifies the address is identical, and only then removes the old entry, so a
// failure at any point leaves the original wallet untouched. Keys, phrase and addresses never change.
const renameValidationError = computed(() => {
  const current = actionSheetWalletName.value;
  if (!current) return null;
  if (renameInput.value.trim() === current) return null;
  return validateWalletName(renameInput.value, current, walletNames.value);
});
const canRenameWallet = computed(
  () => !!actionSheetWalletName.value && renameInput.value.trim() !== actionSheetWalletName.value && !renameValidationError.value && !isRenamingWallet.value,
);

async function renameManagedWallet() {
  const oldName = actionSheetWalletName.value;
  if (!oldName || isRenamingWallet.value) return;
  const meta = getWalletMeta(oldName);
  if (!meta) return;

  const newName = renameInput.value.trim();
  const problem = validateWalletName(newName, oldName, walletNames.value);
  if (problem) {
    renameError.value = problem;
    return;
  }

  isRenamingWallet.value = true;
  renameError.value = '';
  let copied = false;
  try {
    copied = true;
    const { firstAddressMatches } = await copyWalletToName(oldName, newName, meta.type);
    if (!firstAddressMatches) throw new Error('Rename check failed: the address did not match. Nothing was changed.');

    // The verified copy now exists, so from here on the rename is committed. Cleaning up the old
    // entries is best effort: a leftover old entry is harmless, but removing the new one would not be.
    copied = false;
    await Promise.allSettled([deleteWalletFromDb(oldName, 'bitcoincash'), deleteWalletFromDb(oldName, 'bchtest')]);

    wallets.value = wallets.value.map((w) => (w.name === oldName ? { ...w, name: newName } : w));
    const { [oldName]: movedBalance, ...otherBalances } = walletBalances.value;
    walletBalances.value = movedBalance ? { ...otherBalances, [newName]: movedBalance } : otherBalances;
    if (activeWalletName.value === oldName) activeWalletName.value = newName;
    if (sendToWalletName.value === oldName) sendToWalletName.value = newName;
    forgetTradingWallet(oldName);
    moveOrdersAndGridsToWalletName(oldName, newName);
    wizard.renameWallet(oldName, newName);
    actionSheetWalletName.value = newName;
    if (manageWalletDetails.value) manageWalletDetails.value = { ...manageWalletDetails.value, name: newName };
    renameInput.value = newName;
    saveWallets();
    status.value = `Wallet renamed to ${newName}`;
  } catch (error) {
    if (copied) {
      // Undo the partial copy; the original entries were never touched.
      await Promise.allSettled([deleteWalletFromDb(newName, 'bitcoincash'), deleteWalletFromDb(newName, 'bchtest')]);
    }
    renameError.value = error instanceof Error ? error.message : 'Could not rename wallet';
  } finally {
    isRenamingWallet.value = false;
  }
}

// Orders and grids are matched to their wallet by name, so a rename must carry them along.
function moveOrdersAndGridsToWalletName(oldName: string, newName: string) {
  if (limitOrders.value.some((order) => order.walletName === oldName)) {
    limitOrders.value = limitOrders.value.map((order) => (order.walletName === oldName ? { ...order, walletName: newName } : order));
    try {
      persistLimitOrders();
    } catch (error) {
      status.value = error instanceof Error ? error.message : String(error);
    }
  }
  if (autoSpotGrids.value.some((grid) => grid.walletName === oldName)) {
    autoSpotGrids.value = autoSpotGrids.value.map((grid) => (grid.walletName === oldName ? { ...grid, walletName: newName } : grid));
    try {
      persistAutoSpotGrids();
    } catch (error) {
      status.value = error instanceof Error ? error.message : String(error);
    }
  }
}

async function deleteManagedWallet() {
  const walletName = actionSheetWalletName.value;
  if (!walletName) return;

  if (walletName === activeWalletName.value) {
    status.value = 'Cannot delete the active wallet. Switch first.';
    return;
  }

  const runningCount = limitOrders.value.filter((order) => order.walletName === walletName && isLimitOrderRunning(order)).length
    + autoSpotGrids.value.filter((grid) => grid.walletName === walletName && !isAutoSpotGridFinished(grid)).length;
  const runningWarning = runningCount > 0
    ? `\n\nThis wallet has ${runningCount} running order${runningCount === 1 ? '' : 's'} or grid${runningCount === 1 ? '' : 's'} that will stop working.`
    : '';
  const confirmed = window.confirm(`Delete wallet "${walletName}" from this device?${runningWarning}`);
  if (!confirmed) return;

  try {
    await Promise.all([
      deleteWalletFromDb(walletName, 'bitcoincash'),
      deleteWalletFromDb(walletName, 'bchtest'),
    ]);

    forgetTradingWallet(walletName);
    wallets.value = wallets.value.filter((wallet) => wallet.name !== walletName);
    const { [walletName]: _removedBalance, ...remainingBalances } = walletBalances.value;
    walletBalances.value = remainingBalances;
    saveWallets();
    closeWalletActionSheet();
    status.value = `Wallet ${walletName} deleted`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to delete wallet';
  }
}

async function openWalletManagerAction(walletName: string, action: 'backup' | 'derivation') {
  closeWalletActionSheet();
  if (activeWalletName.value !== walletName) {
    await loadActiveWallet(walletName);
  }
  actionSheetWalletName.value = walletName;
  activeOverlayScreen.value = 'manage-wallet';
  managerMode.value = action;
  showSeedPhrase.value = action === 'backup';
  manageModalMode.value = action === 'backup' ? 'backup' : 'derivation';
  void loadManageWalletDetails(walletName);
  if (action === 'derivation') {
    syncDerivationEditorFromActiveWallet();
  }
}

function enqueueWcApproval(event: WalletKitTypes.SessionRequest) {
  const topic = event.topic;
  const sessions = walletKit.value?.getActiveSessions();
  const peerName = sessions?.[topic]?.peer?.metadata?.name ?? 'Unknown dApp';
  pendingWcRequests.value.push({
    topic,
    id: event.id,
    method: event.params.request.method,
    peerName,
    event,
  });
  wcReviewOpen.value = true;
}

async function executeWalletConnectRequest(event: WalletKitTypes.SessionRequest) {
  if (!walletKit.value || !activeWallet.value) return;
  const { topic, id, params } = event;
  const method = params.request.method;

  switch (method) {
    case 'bch_getAddresses':
    case 'bch_getAccounts': {
      const result = [walletAddress.value];
      await walletKit.value.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', result } });
      break;
    }
    case 'bch_signMessage':
    case 'personal_sign': {
      const req = params.request.params as WcSignMessageRequest;
      const signingInfo = getSigningInfo(topic);
      const signed = activeWallet.value.sign(req.message, signingInfo.privateKey);
      await walletKit.value.respondSessionRequest({
        topic,
        response: { id, jsonrpc: '2.0', result: signed.signature },
      });
      break;
    }
    case 'bch_signTransaction': {
      const [{ parseExtendedJson }, { createSignedWcTransaction }] = await Promise.all([
        import('./lib/extendedJson'),
        import('./lib/wcSigning'),
      ]);
      const parsed = parseExtendedJson(JSON.stringify(params.request.params)) as WcSignTransactionRequest;
      const signingInfo = getSigningInfo(topic);
      const walletLockingBytecodeHex = binToHex(encodeLockingBytecodeP2pkh(signingInfo.publicKeyHash));
      const encodedTransaction = createSignedWcTransaction(parsed, signingInfo, walletLockingBytecodeHex);
      const txHash = binToHex(sha256.hash(sha256.hash(encodedTransaction)).reverse());
      const result = {
        signedTransaction: binToHex(encodedTransaction),
        signedTransactionHash: txHash,
      };

      if (parsed.broadcast) {
        await activeWallet.value.submitTransaction(encodedTransaction);
      }

      await walletKit.value.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', result } });
      break;
    }
    default: {
      await walletKit.value.respondSessionRequest({
        topic,
        response: {
          id,
          jsonrpc: '2.0',
          error: { code: 1001, message: `Unsupported method ${method}` },
        },
      });
    }
  }
}

async function approvePendingWcRequest() {
  if (!walletKit.value || !pendingWcApproval.value || isHandlingWcApproval.value) return;
  isHandlingWcApproval.value = true;
  const current = pendingWcApproval.value;
  try {
    await executeWalletConnectRequest(current.event);
    pendingWcRequests.value = pendingWcRequests.value.filter((req) => !(req.topic === current.topic && req.id === current.id));
    status.value = `Approved WalletConnect request: ${current.method}`;
  } catch (error) {
    await walletKit.value.respondSessionRequest({
      topic: current.topic,
      response: {
        id: current.id,
        jsonrpc: '2.0',
        error: { code: 7, message: error instanceof Error ? error.message : 'Request failed' },
      },
    });
    pendingWcRequests.value = pendingWcRequests.value.filter((req) => !(req.topic === current.topic && req.id === current.id));
    status.value = `WalletConnect error on ${current.method}`;
  } finally {
    isHandlingWcApproval.value = false;
  }
}

async function rejectPendingWcRequest() {
  if (!walletKit.value || !pendingWcApproval.value || isHandlingWcApproval.value) return;
  isHandlingWcApproval.value = true;
  const current = pendingWcApproval.value;
  try {
    await walletKit.value.respondSessionRequest({
      topic: current.topic,
      response: {
        id: current.id,
        jsonrpc: '2.0',
        error: { code: 4001, message: 'User rejected the request' },
      },
    });
    pendingWcRequests.value = pendingWcRequests.value.filter((req) => !(req.topic === current.topic && req.id === current.id));
    status.value = `Rejected WalletConnect request: ${current.method}`;
  } finally {
    isHandlingWcApproval.value = false;
  }
}

// Keeps the derivation picker honest: if an update didn't happen, show the path the
// wallet is actually on rather than the one that was tapped. A half-typed custom path is
// left alone so the person can keep editing it.
function revertDerivationEditorIfNeeded() {
  if (derivationUpdateType.value === 'custom') return;
  syncDerivationEditorFromActiveWallet();
}

async function updateActiveWalletDerivationPath() {
  if (!activeWallet.value || !activeWalletName.value) {
    status.value = 'No active wallet selected';
    return;
  }
  if (!activeSeedPhrase.value) {
    status.value = 'Seed phrase unavailable for this wallet';
    revertDerivationEditorIfNeeded();
    return;
  }

  const resolved = resolveDerivationPaths(derivationUpdateType.value, customDerivationPathUpdate.value);
  if (!resolved) {
    status.value = 'Invalid derivation path';
    revertDerivationEditorIfNeeded();
    return;
  }

  const name = activeWalletName.value;
  const seed = activeSeedPhrase.value.trim().replace(/\s+/g, ' ');
  status.value = 'Updating derivation and reloading wallet...';
  isUpdatingDerivation.value = true;
  try {
    if (activeWalletType.value === 'hd') {
      // Only the account-level path goes into the walletId - same 4-part
      // shape mainnet-js uses for "seed:" wallets (type:network:seed:path).
      // An HD wallet manages the whole chain/index tree under that account
      // itself (see getDepositAddress(index) elsewhere); appending literal
      // ":0:0" here doesn't select chain 0/index 0, it corrupts the parsed
      // path, which is why a dApp session could end up connected to a
      // different derived account than the one shown as selected.
      const walletId = `hd:mainnet:${seed}:${resolved.parent}`;
      await HDWallet.replaceNamed(name, walletId);
      await TestNetHDWallet.replaceNamed(name, walletId.replace('mainnet', 'testnet'));
    } else {
      const walletId = `seed:mainnet:${seed}:${resolved.full}`;
      await Wallet.replaceNamed(name, walletId);
      await TestNetWallet.replaceNamed(name, walletId.replace('mainnet', 'testnet'));
    }

    // loadActiveWallet() re-derives the addresses, refreshes balances and re-binds
    // every WalletConnect session to the newly selected address.
    await loadActiveWallet(name);
    closeWalletActionSheet();
    status.value = hasActiveWcSessions.value
      ? 'Derivation path updated. WalletConnect now uses the new address.'
      : 'Derivation path updated and wallet reloaded';
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to update derivation path';
    revertDerivationEditorIfNeeded();
  } finally {
    isUpdatingDerivation.value = false;
  }
}

// --- Duplicate wallet prevention -------------------------------------------------------------
// Runs BEFORE anything is persisted. Blocks a wallet that is already on this device (same address
// in any format, or the same recovery phrase at the same account path) and asks before adding the
// same recovery phrase at a different path. Existing wallets are only read, never modified.
async function announce(message: string) {
  // The toast is driven by a watcher on `status`, which ignores an unchanged value: reset first so
  // the same message shows again when the user retries.
  status.value = 'Ready';
  await nextTick();
  status.value = message;
}

async function passesDuplicateCheck(candidate: ImportCandidate): Promise<boolean> {
  const { index: existing, unreadable } = await readExistingFingerprints(wallets.value);
  if (unreadable.length > 0) {
    // Never guess: an unreadable wallet could be the duplicate.
    await announce(`Could not verify against: ${unreadable.join(', ')}. Import stopped.`);
    return false;
  }
  const { verdict, address } = await checkImportCandidate(candidate, existing);
  if (verdict.status === 'duplicate') {
    await announce(duplicateToast(address));
    return false;
  }
  if (verdict.status === 'same-seed-other-path' && !window.confirm(samePathWarning(verdict.match))) {
    await announce('Import cancelled');
    return false;
  }
  return true;
}

async function createOrImportWallet() {
  const name = newWalletName.value.trim();
  if (!name) {
    status.value = 'Wallet name is required';
    return;
  }
  if (walletNames.value.includes(name)) {
    status.value = 'Wallet name already exists';
    return;
  }

  const walletType = importWalletType.value;

  try {
    if (mode.value === 'create') {
      const parent = DERIVATION_PATHS.standard.parent;
      Config.DefaultParentDerivationPath = parent;
      if (walletType === 'hd') {
        const w = await HDWallet.named(name);
        const walletId = w.toDbString().replace('mainnet', 'testnet');
        await TestNetHDWallet.replaceNamed(name, walletId);
      } else {
        const w = await Wallet.named(name);
        const walletId = w.toDbString().replace('mainnet', 'testnet');
        await TestNetWallet.replaceNamed(name, walletId);
      }
    } else if (importSourceType.value === 'wif') {
      const key = normalizePrivateKey(importWif.value);
      const wif = key.value;
      if (!wif) {
        status.value = 'WIF private key is required';
        return;
      }
      if (key.kind !== 'wif') {
        status.value = 'Enter the private key in WIF format (K... or L...)';
        return;
      }
      if (!(await passesDuplicateCheck({ name, source: 'wif', wif }))) return;

      // A WIF encodes exactly one private key, so it can only ever back a
      // single-address wallet - there's no seed to derive an HD tree from.
      const walletId = `wif:mainnet:${wif}`;
      await Wallet.replaceNamed(name, walletId);
    } else {
      const seed = normalizeMnemonic(importSeed.value);
      if (!seed) {
        status.value = 'Seed phrase is required';
        return;
      }

      const resolved = resolvedDerivation.value;
      if (!resolved) {
        status.value = 'Invalid derivation path';
        return;
      }

      const duplicateOk = await passesDuplicateCheck({
        name,
        source: 'seed',
        mnemonic: seed,
        walletType,
        path: walletType === 'hd' ? resolved.parent : resolved.full,
      });
      if (!duplicateOk) return;

      if (walletType === 'hd') {
        // See the matching note in updateActiveWalletDerivationPath(): only
        // the account-level path belongs in the walletId here, mirroring the
        // "seed:" wallet's 4-part type:network:seed:path shape.
        const walletId = `hd:mainnet:${seed}:${resolved.parent}`;
        await HDWallet.replaceNamed(name, walletId);
        await TestNetHDWallet.replaceNamed(name, walletId.replace('mainnet', 'testnet'));
      } else {
        const walletId = `seed:mainnet:${seed}:${resolved.full}`;
        await Wallet.replaceNamed(name, walletId);
        await TestNetWallet.replaceNamed(name, walletId.replace('mainnet', 'testnet'));
      }
    }

    const resolvedType: WalletKind = mode.value === 'import' && importSourceType.value === 'wif' ? 'single' : walletType;
    wallets.value.push({ name, type: resolvedType, source: mode.value === 'create' ? 'created' : 'imported' });
    await loadActiveWallet(name);
    newWalletName.value = '';
    importSeed.value = '';
    importWif.value = '';
    closeCreateImportModal();
    status.value = `Wallet ${name} ready`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to create/import wallet';
  }
}

async function applyScannedDerivationPath(result: DerivationScanResult) {
  if (!result.switchable) {
    derivationScanMessage.value = `${result.label} is a single detection-only key, not a receive chain - it can't be selected as the wallet's derivation path.`;
    return;
  }
  const inferred = inferDerivationSelection(result.parent);
  derivationUpdateType.value = inferred.type;
  customDerivationPathUpdate.value = inferred.customPath;
  derivationPathType.value = inferred.type;
  customDerivationPath.value = inferred.customPath;
  importWalletType.value = 'hd';
  derivationScanMessage.value = `Selected ${result.label}. HD wallet import is enabled to recover full BCH balance across the address chain.`;
}

async function scanImportDerivationPaths() {
  derivationScanResults.value = [];
  derivationScanMessage.value = '';

  const seed = importSeed.value.trim().replace(/\s+/g, ' ');
  if (!seed) {
    derivationScanMessage.value = 'Seed phrase is required to scan paths.';
    return;
  }

  isScanningDerivations.value = true;
  derivationScanMessage.value = 'Scanning common BIP44 derivation paths...';
  try {
    const importCandidates = scanDetectOnly.value ? DERIVATION_SCAN_CANDIDATES : DERIVATION_SCAN_CANDIDATES.filter((c) => c.switchable);
    for (const candidate of importCandidates) {
      const scanResult = emptyScanResult(candidate);
      try {
        const wallet = await hdWalletClass().fromSeed(seed, candidate.parent, candidate.chain, candidate.index);
        const address = wallet.getDepositAddress(0);
        const utxos = await wallet.getUtxos();
        scanResult.address = address;
        await applyUtxosToScanResult(scanResult, utxos);
        await wallet.stop();
      } catch (error) {
        scanResult.error = error instanceof Error ? error.message : String(error);
      }
      derivationScanResults.value.push(scanResult);
    }
    derivationScanMessage.value = 'Scan complete.';
  } catch (error) {
    derivationScanMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    isScanningDerivations.value = false;
  }
}

async function scanActiveWalletDerivationPaths() {
  activeWalletScanResults.value = [];
  activeWalletScanMessage.value = '';

  const seed = activeSeedPhrase.value?.trim().replace(/\s+/g, ' ');
  if (!seed) {
    activeWalletScanMessage.value = 'Seed phrase unavailable for this wallet; scanning requires an HD/seed-based wallet.';
    return;
  }

  isScanningActiveWalletDerivations.value = true;
  activeWalletScanMessage.value = 'Scanning common BIP44 derivation paths and this account\'s address indices for missing funds...';
  try {
    // DERIVATION_SCAN_CANDIDATES only checks index 0 while varying the
    // account/coin-type path. On top of that, walk indices 1..N of the
    // account this wallet is actually using right now, on both the receive
    // and change chains - the classic gap-limit case where the account is
    // completely normal and funds just landed on a later index. Dedup by
    // full path in case an own-account index happens to coincide with one
    // of the fixed CHIP-Paths purpose branches above.
    const ownParent = appliedDerivationParent.value;
    // Own-account index candidates are all detect-only, so they are skipped entirely when that is off.
    const ownIndexCandidates = ownParent && scanDetectOnly.value ? buildOwnAccountIndexScanCandidates(ownParent) : [];
    const seenFullPaths = new Set(DERIVATION_SCAN_CANDIDATES.map((c) => c.full));
    const baseCandidates = scanDetectOnly.value ? DERIVATION_SCAN_CANDIDATES : DERIVATION_SCAN_CANDIDATES.filter((c) => c.switchable);
    const candidates = [...baseCandidates, ...ownIndexCandidates.filter((c) => !seenFullPaths.has(c.full))];

    for (const candidate of candidates) {
      const scanResult = emptyScanResult(candidate);
      try {
        const wallet = await hdWalletClass().fromSeed(seed, candidate.parent, candidate.chain, candidate.index);
        const address = wallet.getDepositAddress(0);
        const utxos = await wallet.getUtxos();
        scanResult.address = address;
        await applyUtxosToScanResult(scanResult, utxos);
        await wallet.stop();
      } catch (error) {
        scanResult.error = error instanceof Error ? error.message : String(error);
      }
      activeWalletScanResults.value.push(scanResult);
    }
    activeWalletScanMessage.value = activeWalletScanFundedCount.value > 0
      ? `Scan complete. Found funds on ${activeWalletScanFundedCount.value} of ${activeWalletScanResults.value.length} paths checked.`
      : 'Scan complete. No funds found on any of the common derivation paths checked.';
  } catch (error) {
    activeWalletScanMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    isScanningActiveWalletDerivations.value = false;
  }
}

async function switchActiveWalletToScannedPath(result: DerivationScanResult) {
  if (isUpdatingDerivation.value) return;
  if (!result.switchable) {
    activeWalletScanMessage.value = `${result.label} is a single detection-only key, not a receive chain - it can't be switched onto.`;
    return;
  }
  const inferred = inferDerivationSelection(result.parent);
  derivationUpdateType.value = inferred.type;
  customDerivationPathUpdate.value = inferred.customPath;
  await updateActiveWalletDerivationPath();
}

// Sweeps a single scanned path into the wallet's current active address:
//   1. a small BCH top-up from the target, only if the path can't pay for its own token transactions
//      (dust locked inside token UTXOs can't pay fees),
//   2. every NFT, one transaction each (any fungible amount riding on an NFT's UTXO moves with it),
//   3. each fungible category, in full, using live amounts re-read after the NFTs moved,
//   4. all remaining BCH via sendMax.
// Minting and mutable NFTs move too, so the confirm dialog calls those out. A failed NFT or token is
// reported in the result and left where it is, never lost; the rest of the sweep carries on.

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function consolidateScannedPath(result: DerivationScanResult): Promise<ConsolidationResult> {
  const target = walletAddress.value;
  const outcome: ConsolidationResult = { label: result.label, address: result.address, movedSats: 0n, movedTokens: [], movedNfts: [] };
  if (!activeSeedPhrase.value) {
    outcome.error = 'Seed phrase unavailable for this wallet';
    return outcome;
  }
  if (!target) {
    outcome.error = 'No active address to consolidate into';
    return outcome;
  }
  if (result.address === target) {
    outcome.skipped = 'Already the active address';
    return outcome;
  }

  const seed = activeSeedPhrase.value.trim().replace(/\s+/g, ' ');
  let source: HDWallet | undefined;
  try {
    source = await hdWalletClass().fromSeed(seed, result.parent, result.chain, result.index);

    const nftsToMove = orderNftsForSweep(result.nfts);
    const fungibleToMove = result.tokenBalances.filter((t) => t.amount > 0n);

    if ((nftsToMove.length > 0 || fungibleToMove.length > 0) && activeWallet.value) {
      // If this path's value is mostly dust locked in token UTXOs, there may not be enough plain BCH
      // left to pay the fee for moving them - top it up from the target address first, then give the
      // funding tx a moment to land before we try to spend it.
      try {
        const currentUtxos = await source.getUtxos();
        const topUp = sweepFeeTopUp(currentUtxos, nftsToMove.length, fungibleToMove.length);
        if (topUp > 0n) {
          await activeWallet.value.send([{ cashaddr: result.address, value: topUp }]);
          await sleep(2000);
        }
      } catch {
        // Non-fatal - if the top-up itself fails, let the token send below
        // fail with its own, more specific error instead of masking it here.
      }
    }

    let movedAnyTokens = false;
    const addError = (detail: string) => {
      outcome.error = outcome.error ? `${outcome.error}; ${detail}` : detail;
    };

    // --- NFTs: one transaction per NFT so a single failure never blocks the others. ---
    const nftNames = new Map(result.nftGroups.map((g) => [g.category, g.symbol ?? g.displayName]));
    let nftFailures = 0;
    let firstNftError = '';
    for (const holding of nftsToMove) {
      const spec = nftSendSpec(holding);
      let sent = false;
      let lastError: unknown;
      for (let attempt = 0; attempt < 3 && !sent; attempt++) {
        try {
          await source.send([new TokenSendRequest({
            cashaddr: target,
            category: spec.category,
            amount: spec.amount,
            nft: spec.nft,
          } as ConstructorParameters<typeof TokenSendRequest>[0])]);
          sent = true;
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : String(error);
          if (isMempoolConflictMessage(message) && attempt < 2) {
            await sleep(2000 * (attempt + 1));
            continue;
          }
          break;
        }
      }
      if (sent) {
        outcome.movedNfts = tallyMovedNft(outcome.movedNfts, holding, nftNames.get(holding.category) ?? `${holding.category.slice(0, 8)}…`);
        movedAnyTokens = true;
        await sleep(1200);
      } else {
        nftFailures += 1;
        if (!firstNftError) firstNftError = lastError instanceof Error ? lastError.message : String(lastError);
      }
    }
    if (nftFailures > 0) {
      addError(`${nftFailures} of ${nftsToMove.length} NFT${nftsToMove.length === 1 ? '' : 's'} not moved (still on this path): ${firstNftError}`);
    }

    // --- Fungible tokens: amounts re-read live, since NFTs may have carried some of them along. ---
    let liveTotals: Record<string, bigint> | null = null;
    if (fungibleToMove.length > 0) {
      if (movedAnyTokens) {
        await sleep(2500);
      }
      try {
        liveTotals = fungibleTotalsFromUtxos(await source.getUtxos());
      } catch {
        liveTotals = null;
      }
    }
    for (const token of fungibleToMove) {
      const remaining = liveTotals ? (liveTotals[token.category] ?? 0n) : token.amount;
      const carriedWithNfts = token.amount > remaining ? token.amount - remaining : 0n;
      if (remaining <= 0n) {
        if (carriedWithNfts > 0n) {
          outcome.movedTokens.push({ category: token.category, amount: carriedWithNfts, symbol: token.symbol, displayName: token.displayName, decimals: token.decimals });
        }
        continue;
      }
      try {
        await source.send([new TokenSendRequest({ cashaddr: target, category: token.category, amount: remaining })]);
        outcome.movedTokens.push({
          category: token.category,
          amount: carriedWithNfts + remaining,
          symbol: token.symbol,
          displayName: token.displayName,
          decimals: token.decimals,
        });
        movedAnyTokens = true;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        addError(`Token ${token.symbol ?? token.category.slice(0, 8)}: ${detail}`);
        if (carriedWithNfts > 0n) {
          outcome.movedTokens.push({ category: token.category, amount: carriedWithNfts, symbol: token.symbol, displayName: token.displayName, decimals: token.decimals });
        }
      }
    }

    try {
      if (movedAnyTokens) {
        // Give the network a moment to reflect the token tx's change output
        // before checking UTXOs again - querying too soon can still show the
        // now-spent input as available, which then collides with that
        // already-broadcast transaction sitting in the mempool.
        await sleep(2500);
      }
      const utxos = await source.getUtxos();
      const remainingBch = utxos.filter((u) => u.token === undefined).reduce((sum, u) => sum + u.satoshis, 0n);
      if (remainingBch > 0n) {
        let lastError: unknown;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const { txId } = await source.sendMax(target);
            if (txId) {
              outcome.movedSats = remainingBch;
              lastError = undefined;
            } else {
              lastError = new Error('sendMax did not return a transaction id');
            }
            break;
          } catch (error) {
            lastError = error;
            const message = error instanceof Error ? error.message : String(error);
            const isMempoolConflict = message.includes('txn-mempool-conflict') || message.includes('code 18');
            if (isMempoolConflict && attempt < 2) {
              await sleep(2000 * (attempt + 1));
              continue;
            }
            break;
          }
        }
        if (lastError) {
          const detail = lastError instanceof Error ? lastError.message : String(lastError);
          outcome.error = outcome.error ? `${outcome.error}; BCH sweep: ${detail}` : `BCH sweep: ${detail}`;
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      outcome.error = outcome.error ? `${outcome.error}; BCH sweep: ${detail}` : `BCH sweep: ${detail}`;
    }
  } catch (error) {
    outcome.error = error instanceof Error ? error.message : String(error);
  } finally {
    await source?.stop();
  }
  return outcome;
}

async function openConsolidateConfirm() {
  if (activeWalletScanResults.value.length === 0 && !isScanningActiveWalletDerivations.value) {
    await scanActiveWalletDerivationPaths();
  }
  if (consolidationCandidates.value.length === 0) {
    consolidationMessage.value = 'No other funded paths to consolidate.';
    return;
  }
  consolidationResults.value = [];
  showConsolidateConfirm.value = true;
}

function cancelConsolidateConfirm() {
  showConsolidateConfirm.value = false;
}

async function consolidateWalletFunds() {
  if (isConsolidating.value) return;
  const candidates = consolidationCandidates.value;
  if (candidates.length === 0) {
    consolidationMessage.value = 'Nothing to consolidate.';
    showConsolidateConfirm.value = false;
    return;
  }

  isConsolidating.value = true;
  showConsolidateConfirm.value = false;
  consolidationResults.value = [];
  consolidationMessage.value = `Consolidating ${candidates.length} path${candidates.length === 1 ? '' : 's'}...`;

  for (const candidate of candidates) {
    const outcome = await consolidateScannedPath(candidate);
    consolidationResults.value = [...consolidationResults.value, outcome];
  }

  const failed = consolidationResults.value.filter((r) => r.error).length;
  const succeeded = consolidationResults.value.length - failed;
  consolidationMessage.value = failed === 0
    ? `Consolidated ${succeeded} of ${candidates.length} path${candidates.length === 1 ? '' : 's'} into the active address.`
    : `Consolidated ${succeeded} of ${candidates.length}; ${failed} failed - see details below.`;

  isConsolidating.value = false;
  await refreshBalancesAndTokens();
  await scanActiveWalletDerivationPaths();
}

// Single-path version of the same sweep, used by the "Sweep here" button on
// an individual scan result rather than the bulk "Consolidate all" action.
async function consolidateSinglePath(result: DerivationScanResult) {
  if (isConsolidating.value || result.address === walletAddress.value) return;
  isConsolidating.value = true;
  consolidationMessage.value = `Sweeping ${result.label}...`;
  const outcome = await consolidateScannedPath(result);
  consolidationResults.value = [outcome, ...consolidationResults.value.filter((r) => r.address !== outcome.address)];
  consolidationMessage.value = outcome.error
    ? `Failed to sweep ${result.label}: ${outcome.error}`
    : `Swept ${result.label} into the active address.`;
  isConsolidating.value = false;
  await refreshBalancesAndTokens();
  await scanActiveWalletDerivationPaths();
}

async function refreshBalancesAndTokens() {
  if (!activeWallet.value) return;
  const shouldEmitReceiveNotifications = hasNotificationBalanceBaseline.value;
  const utxos = await activeWallet.value.getUtxos();
  const nextBchBalance = utxos
    .filter((u) => u.token === undefined)
    .reduce((sum, u) => sum + u.satoshis, 0n);
  bchBalance.value = nextBchBalance;
  if (activeWalletName.value) {
    walletBalances.value = {
      ...walletBalances.value,
      [activeWalletName.value]: { sats: nextBchBalance, loading: false },
    };
  }

  if (shouldEmitReceiveNotifications && previousBchBalance.value !== null && nextBchBalance > previousBchBalance.value) {
    const delta = nextBchBalance - previousBchBalance.value;
    pushNotification('receiveFunds', `You received ${formatBchFromSats(delta)} ${bchTicker.value}.`);
  }
  previousBchBalance.value = nextBchBalance;

  try {
    const oneBchInUsd = await getBchUsdRateWithCache();
    bchUsdRate.value = oneBchInUsd;
    const balanceBch = Number(bchBalance.value) / 100_000_000;
    usdBalance.value = balanceBch * oneBchInUsd;
    await updateFiatRate();
    fiatBalance.value = usdBalance.value !== null ? usdBalance.value * usdToFiatRate.value : null;
  } catch {
    bchUsdRate.value = null;
    usdBalance.value = null;
    fiatBalance.value = null;
  }

  const tokenMap = new Map<string, TokenSummary>();
  for (const utxo of utxos) {
    const category = utxo.token?.category;
    if (!category) continue;
    const existing = tokenMap.get(category) ?? {
      category,
      displayName: fallbackTokenName(category),
      decimals: 0,
      fungibleAmount: 0n,
    };
    if (utxo.token?.amount) {
      existing.fungibleAmount += utxo.token.amount;
    }
    tokenMap.set(category, existing);
  }
  nftHoldings.value = nftHoldingsFromUtxos(utxos);
  const nextTokenList = [...tokenMap.values()];
  const nextTokenTotals: Record<string, bigint> = Object.fromEntries(nextTokenList.map((token) => [token.category, token.fungibleAmount]));
  if (shouldEmitReceiveNotifications) {
    for (const token of nextTokenList) {
      const previousAmount = previousTokenTotals.value[token.category] ?? 0n;
      if (token.fungibleAmount > previousAmount) {
        const delta = token.fungibleAmount - previousAmount;
        const amountText = formatTokenAmount(delta, token.decimals);
        pushNotification('receiveFunds', `You received ${amountText} ${token.symbol ?? token.displayName}.`);
      }
    }
  }
  previousTokenTotals.value = nextTokenTotals;
  hasNotificationBalanceBaseline.value = true;
  tokenList.value = nextTokenList;
  failedAssetIcons.value = {};
  if (!sendableTokens.value.some((token) => token.category === sendTokenCategory.value)) {
    sendTokenCategory.value = sendableTokens.value[0]?.category ?? '';
  }
  void hydrateTokenNames(nextTokenList);

  // Cauldron detection runs in the background and never delays this refresh. A changed UTXO set
  // drops the 60s cache so the check sees the new state; otherwise the cache is reused.
  const utxoSignature = utxos.map((u) => `${u.txid}:${u.vout}`).sort().join(',');
  if (utxoSignature !== lastUtxoSignature) {
    lastUtxoSignature = utxoSignature;
    cauldron.invalidate();
  }
  scheduleCauldronRefresh();
}

function getSessionAddress(topic: string) {
  const sessions = walletKit.value?.getActiveSessions();
  const accounts = sessions?.[topic]?.namespaces?.bch?.accounts;
  if (!accounts || accounts.length === 0) return undefined;
  return accounts[0]?.substring(4);
}

function getSigningInfo(topic: string) {
  if (!activeWallet.value) throw new Error('No active wallet');

  // The address selected on the Dashboard is the single source of truth for
  // WalletConnect. Signing must never fall back to a hardcoded index 0 - that used to
  // pick the wrong key whenever a non-default derivation path was selected.
  const selectedAddress = walletAddress.value;
  if (!selectedAddress) throw new Error('No selected wallet address');

  // A session that is still bound to an older address (e.g. the derivation path was
  // changed while the dApp was connected) would get signatures from a different key
  // than the one it built its transaction for. Re-bind it and ask the dApp to retry.
  const sessionAddress = getSessionAddress(topic);
  if (sessionAddress && normalizeCashAddress(sessionAddress) !== normalizeCashAddress(selectedAddress)) {
    void syncSessionAddresses();
    throw new Error(`This session was bound to ${sessionAddress}, but the selected wallet address is ${selectedAddress}. The session was re-synced - please retry from the dApp.`);
  }

  if (activeWallet.value instanceof HDWallet) {
    // Derive the selected (index 0) address again so its key is guaranteed to be in the wallet cache.
    const derivedAddress = activeWallet.value.getDepositAddress(0);
    const cacheEntry = activeWallet.value.walletCache.get(selectedAddress)
      ?? activeWallet.value.walletCache.get(derivedAddress);
    if (!cacheEntry?.privateKey) {
      throw new Error('Address private key not found in HD wallet cache');
    }
    const pubkeyCompressed = secp256k1.compressPublicKey(cacheEntry.publicKey);
    if (typeof pubkeyCompressed === 'string') {
      throw new Error('Failed to compress pubkey');
    }
    return {
      privateKey: cacheEntry.privateKey,
      pubkeyCompressed,
      publicKeyHash: cacheEntry.publicKeyHash,
    };
  }

  if (!(activeWallet.value instanceof Wallet || activeWallet.value instanceof TestNetWallet)) {
    throw new Error('Unsupported wallet type for single-address signing');
  }

  if (!activeWallet.value.privateKey || !activeWallet.value.publicKeyCompressed) {
    throw new Error('No private key available');
  }

  return {
    privateKey: activeWallet.value.privateKey,
    pubkeyCompressed: activeWallet.value.publicKeyCompressed,
    publicKeyHash: activeWallet.value.publicKeyHash,
  };
}

async function handleSessionRequest(event: WalletKitTypes.SessionRequest) {
  if (!walletKit.value || !activeWallet.value) return;

  const method = event.params.request.method;
  const requiresApproval = method === 'bch_signTransaction' || method === 'bch_signMessage' || method === 'personal_sign';

  if (requiresApproval) {
    enqueueWcApproval(event);
    status.value = `Approval required: ${method}`;
    return;
  }

  try {
    await executeWalletConnectRequest(event);
    status.value = `Handled WalletConnect request: ${method}`;
  } catch (error) {
    const { topic, id } = event;
    await walletKit.value.respondSessionRequest({
      topic,
      response: {
        id,
        jsonrpc: '2.0',
        error: { code: 7, message: error instanceof Error ? error.message : 'Request failed' },
      },
    });
    status.value = `WalletConnect error on ${method}`;
  }
}

function getWalletConnectNamespaces() {
  if (!activeWallet.value || !walletAddress.value) {
    throw new Error('No active wallet selected.');
  }
  const chain = activeWallet.value.network === NetworkType.Mainnet ? 'bch:bitcoincash' : 'bch:bchtest';
  return {
    bch: {
      methods: ['bch_getAddresses', 'bch_signTransaction', 'bch_signMessage', 'bch_cancelPendingRequests'],
      chains: [chain],
      events: ['addressesChanged'],
      accounts: [`bch:${walletAddress.value}`],
    },
  };
}

function dequeueWcConnectionProposal(id: number) {
  pendingWcConnectionProposals.value = pendingWcConnectionProposals.value.filter((item) => item.id !== id);
}

async function approvePendingWcConnectionProposal() {
  if (!walletKit.value || !pendingWcConnectionProposal.value || isHandlingWcConnectionProposal.value) return;
  isHandlingWcConnectionProposal.value = true;
  const proposal = pendingWcConnectionProposal.value;
  try {
    const namespaces = getWalletConnectNamespaces();
    await walletKit.value.approveSession({ id: proposal.id, namespaces });
    dequeueWcConnectionProposal(proposal.id);
    refreshSessionMap();
    status.value = `WalletConnect approved for ${proposal.appName}`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to approve WalletConnect connection';
  } finally {
    isHandlingWcConnectionProposal.value = false;
  }
}

async function rejectPendingWcConnectionProposal() {
  if (!walletKit.value || !pendingWcConnectionProposal.value || isHandlingWcConnectionProposal.value) return;
  isHandlingWcConnectionProposal.value = true;
  const proposal = pendingWcConnectionProposal.value;
  try {
    await walletKit.value.rejectSession({
      id: proposal.id,
      reason: { code: 5000, message: 'User rejected connection.' },
    });
    dequeueWcConnectionProposal(proposal.id);
    status.value = `WalletConnect connection rejected for ${proposal.appName}`;
  } finally {
    isHandlingWcConnectionProposal.value = false;
  }
}

function refreshSessionMap() {
  if (!walletKit.value) {
    wcSessions.value = {};
    return;
  }
  const sessions = walletKit.value.getActiveSessions();
  const result: SessionMap = {};

  for (const [topic, session] of Object.entries(sessions)) {
    const metadata = session.peer?.metadata;
    result[topic] = {
      peerName: metadata?.name || 'Unknown dApp',
      peerUrl: metadata?.url,
      peerIcon: metadata?.icons?.[0],
      accounts: session.namespaces.bch?.accounts ?? [],
    };
  }

  wcSessions.value = result;
}

function getDisplayHost(url?: string): string {
  if (!url) return 'Unknown origin';
  try {
    const parsed = new URL(url);
    return parsed.hostname || url;
  } catch {
    return url;
  }
}

// Re-binds every live WalletConnect session to the address selected on the Dashboard.
// One dead or unreachable session must not stop the others (or the wallet load) - each
// session is handled on its own.
async function syncSessionAddresses(): Promise<{ updated: number; failed: number }> {
  const result = { updated: 0, failed: 0 };
  const kit = walletKit.value;
  if (!kit || !walletAddress.value) return result;

  const sessions = kit.getActiveSessions();
  const chain = activeWallet.value?.network === NetworkType.Mainnet ? 'bch:bitcoincash' : 'bch:bchtest';
  const account = `bch:${walletAddress.value}`;

  for (const [topic, session] of Object.entries(sessions)) {
    const namespaces = {
      ...session.namespaces,
      bch: {
        methods: ['bch_getAddresses', 'bch_signTransaction', 'bch_signMessage', 'bch_cancelPendingRequests'],
        events: ['addressesChanged'],
        chains: [chain],
        accounts: [account],
      },
    };

    try {
      await kit.updateSession({ topic, namespaces });
      result.updated += 1;
    } catch {
      result.failed += 1;
      continue;
    }

    // Tell connected dApps to refresh their displayed account after a wallet or derivation switch.
    try {
      await kit.emitSessionEvent({
        topic,
        chainId: chain,
        event: {
          name: 'addressesChanged',
          data: [account],
        },
      });
    } catch {
      // The dApp may be offline right now; it reads the updated session when it reconnects.
    }
  }

  refreshSessionMap();
  return result;
}

async function resyncWalletConnectSessions() {
  if (isResyncingWc.value) return;
  isResyncingWc.value = true;
  try {
    const { updated, failed } = await syncSessionAddresses();
    if (failed > 0) {
      status.value = `Re-synced ${updated} session${updated === 1 ? '' : 's'}; ${failed} could not be updated`;
    } else if (updated > 0) {
      status.value = 'WalletConnect sessions now use the selected address';
    } else {
      status.value = 'No WalletConnect sessions to sync';
    }
  } finally {
    isResyncingWc.value = false;
  }
}

async function initWalletConnect() {
  if (walletKit.value) return;

  if (walletConnectRuntime.__purzeWalletConnectInitPromise) {
    walletKit.value = await walletConnectRuntime.__purzeWalletConnectInitPromise;
    refreshSessionMap();
    return;
  }

  walletConnectRuntime.__purzeWalletConnectInitPromise = (async () => {
    const [{ Core }, walletKitModule] = await Promise.all([
      import('@walletconnect/core'),
      import('@reown/walletkit'),
    ]);
    const { WalletKit } = walletKitModule;
    const core = (walletConnectRuntime.__purzeWalletConnectCore as InstanceType<typeof Core> | undefined)
      ?? new Core({ projectId: WALLETCONNECT_PROJECT_ID });
    walletConnectRuntime.__purzeWalletConnectCore = core;
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://example.com';
    const instance = await WalletKit.init({
      // @ts-expect-error WalletKit expects a stricter ICore relayUrl typing than Core runtime provides.
      core,
      metadata: {
        name: 'Purze BCH Wallet',
        description: 'Slim BCH wallet',
        url: appOrigin,
        icons: [`${appOrigin}/favicon.svg`],
      },
    });

    instance.on('session_proposal', async (proposal) => {
      const proposer = proposal.params.proposer.metadata;
      const appName = proposer?.name || 'Unknown dApp';
      const appUrl = proposer?.url || 'Unknown origin';
      const appIcon = proposer?.icons?.[0];

      if (!activeWallet.value || !walletAddress.value) {
        await instance.rejectSession({
          id: proposal.id,
          reason: { code: 5000, message: 'No active wallet selected.' },
        });
        status.value = `WalletConnect rejected for ${appName}: no active wallet selected`;
        return;
      }

      // Cap the queue so a burst of proposals (e.g. a malicious/broken dApp) can't be used
      // to spam unbounded pending approvals into memory.
      const MAX_PENDING_WC_PROPOSALS = 5;
      if (pendingWcConnectionProposals.value.length >= MAX_PENDING_WC_PROPOSALS) {
        await instance.rejectSession({
          id: proposal.id,
          reason: { code: 5000, message: 'Too many pending connection approvals.' },
        });
        status.value = `WalletConnect request from ${appName} was rejected: too many pending approvals`;
        return;
      }

      // Multiple dApps can each have their own connection proposal queued for review;
      // approving/pairing one does not affect another dApp's existing sessions or proposals.
      pendingWcConnectionProposals.value = [
        ...pendingWcConnectionProposals.value,
        { id: proposal.id, appName, appUrl, appIcon },
      ];
      pushNotification('walletConnectApproval', `${appName} wants to connect to your wallet.`);
      wcReviewOpen.value = true;
      status.value = `Connection approval required for ${appName}`;
    });

    instance.on('session_request', (event) => {
      void handleSessionRequest(event);
    });

    instance.on('session_delete', () => {
      refreshSessionMap();
    });

    return instance;
  })();

  try {
    walletKit.value = await walletConnectRuntime.__purzeWalletConnectInitPromise;
    refreshSessionMap();
  } finally {
    walletConnectRuntime.__purzeWalletConnectInitPromise = undefined;
  }
}

async function pairWalletConnect() {
  if (!walletKit.value) {
    await initWalletConnect();
  }
  if (!wcUri.value.trim()) {
    status.value = 'WalletConnect URI required';
    return;
  }

  await walletKit.value?.pair({ uri: wcUri.value.trim() });
  wcUri.value = '';
  status.value = 'WalletConnect pairing started';
}

async function disconnectSession(topic: string) {
  if (!walletKit.value) return;
  await walletKit.value.disconnectSession({
    topic,
    reason: { code: 6000, message: 'User disconnected.' },
  });
  refreshSessionMap();
}

// ---------------------------------------------------------------------------
// WizardConnect (BCH, HD-aware). Lives next to WalletConnect; see src/stores/wizardconnectStore.ts.
// ---------------------------------------------------------------------------
const wizard = createWizardConnectStore({
  getWallet: () => {
    const wallet = activeWallet.value;
    if (!wallet || !activeWalletName.value) return null;
    return {
      walletName: activeWalletName.value,
      kind: activeWalletType.value === 'hd' ? 'hd' : 'single',
      network: wallet.network === NetworkType.Mainnet ? 'mainnet' : 'testnet',
      getMnemonic: () => (wallet as { mnemonic?: string }).mnemonic ?? null,
    };
  },
  broadcast: async (bytes) => {
    if (!activeWallet.value) throw new Error('No active wallet');
    await activeWallet.value.submitTransaction(bytes);
  },
  walletIcon: typeof window !== 'undefined' ? `${window.location.origin}/favicon.svg` : '',
  notify: (message) => {
    status.value = message;
    pushNotification('walletConnectApproval', message);
  },
});
const CONNECT_PROTOCOL_STORAGE_KEY = 'slim.connectProtocol.v1';
const connectProtocol = ref<ConnectProtocol>(
  (() => {
    try {
      return localStorage.getItem(CONNECT_PROTOCOL_STORAGE_KEY) === 'wizardconnect' ? 'wizardconnect' : 'walletconnect';
    } catch {
      return 'walletconnect';
    }
  })(),
);
watch(connectProtocol, (value) => {
  if (!isAdvancedMode.value) return; // Simple mode forces WizardConnect without overwriting the saved choice.
  try {
    localStorage.setItem(CONNECT_PROTOCOL_STORAGE_KEY, value);
  } catch {
    // Remembering the last protocol is a convenience only.
  }
});
const wizPairError = ref('');
const wizUri = ref('');
const showWizardHelp = ref(false);
const wizardReviewOpen = ref(false);
const isHandlingWizard = ref(false);
const wizardSignError = ref('');
const wizardLive = computed(() => wizard.liveSessions.value.length > 0);
const wizardReviewVisible = computed(() => wizardReviewOpen.value && wizard.pendingCount.value > 0);
const wizardWalletIsHd = computed(() => !!activeWallet.value && activeWalletType.value === 'hd');

function pairWizardConnect() {
  wizPairError.value = '';
  try {
    wizard.beginPairing(wizUri.value);
    wizUri.value = '';
    wizClipboardFilled.value = false;
    wizardReviewOpen.value = true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not read the WizardConnect link';
    wizPairError.value = message;
    status.value = message;
  }
}
watch(wizUri, () => {
  wizPairError.value = '';
});

async function approveWizardConnect() {
  const pending = wizard.pendingConnect.value;
  if (!pending || isHandlingWizard.value) return;
  isHandlingWizard.value = true;
  try {
    const session = await wizard.approveConnect(pending.id);
    status.value = `Connected to ${session.dappName} via WizardConnect`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'WizardConnect connection failed';
  } finally {
    isHandlingWizard.value = false;
  }
}

function rejectWizardConnect() {
  const pending = wizard.pendingConnect.value;
  if (pending) wizard.rejectConnect(pending.id);
}

async function approveWizardSign() {
  const pending = wizard.pendingSign.value;
  if (!pending || isHandlingWizard.value) return;
  isHandlingWizard.value = true;
  wizardSignError.value = '';
  try {
    await wizard.approveSign(pending.id);
    status.value = 'Signed WizardConnect transaction';
  } catch (error) {
    wizardSignError.value = error instanceof Error ? error.message : 'Signing failed';
    status.value = 'WizardConnect signing failed';
  } finally {
    isHandlingWizard.value = false;
  }
}

async function rejectWizardSign() {
  const pending = wizard.pendingSign.value;
  if (!pending || isHandlingWizard.value) return;
  isHandlingWizard.value = true;
  wizardSignError.value = '';
  try {
    await wizard.rejectSign(pending.id);
    status.value = 'Rejected WizardConnect request';
  } finally {
    isHandlingWizard.value = false;
  }
}

async function onWizardToggle(event: Event) {
  const checked = (event.target as HTMLInputElement).checked;
  await wizard.setEnabled(checked);
  if (!checked && connectProtocol.value === 'wizardconnect') connectProtocol.value = 'walletconnect';
  status.value = checked ? 'WizardConnect enabled' : 'WizardConnect disabled and its sessions were disconnected';
}

watch(() => wizard.pendingCount.value, (count, previous) => {
  if (count > previous) wizardReviewOpen.value = true;
});

// ---------------------------------------------------------------------------
// Redesign: derivation picker, token detail screen, activity, WalletConnect status
// ---------------------------------------------------------------------------

const derivationChoices = computed<DerivationChoice[]>(() => {
  const fundedParents = new Set<string>();
  for (const result of activeWalletScanResults.value) {
    if (scanResultHasFunds(result)) {
      fundedParents.add(result.parent);
    }
  }
  const preset = (value: 'standard' | 'bitcoindotcom' | 'zapit', name: string): DerivationChoice => ({
    value,
    path: DERIVATION_PATHS[value].parent,
    name,
    fundsFound: fundedParents.has(DERIVATION_PATHS[value].parent),
  });
  return [
    preset('standard', 'Bitcoin Cash standard'),
    preset('bitcoindotcom', 'Bitcoin.com wallet'),
    preset('zapit', 'Zapit / SLP-era wallets'),
    { value: 'custom', path: 'Custom path', name: 'Enter your own', fundsFound: false },
  ];
});

// Account-level path the wallet is actually on (m/44'/145'/0'), whatever shape the wallet reports it in.
const appliedDerivationParent = computed(() => {
  const path = activeDerivationPath.value;
  if (!path || path === 'Not available') return '';
  const parsed = parseDerivationPath(path);
  if (!parsed.ok) return path;
  return `m/${parsed.value.purpose}'/${parsed.value.coinType}'/${parsed.value.account}'`;
});

const canChangeDerivation = computed(() => !!activeWallet.value && !!activeSeedPhrase.value);

const dashboardAssets = computed(() => (showAllDashboardAssets.value ? assetItems.value : assetItems.value.slice(0, 4)));
const dashboardHiddenAssetCount = computed(() => Math.max(0, assetItems.value.length - dashboardAssets.value.length));

const bchChange24hText = computed(() => {
  const change = bchChange24h.value;
  if (isChipnet.value || change === null || !Number.isFinite(change)) return '';
  return `${change > 0 ? '+' : ''}${change.toFixed(2)}%`;
});
const bchChange24hTone = computed(() => {
  const change = bchChange24h.value;
  if (change === null || change === 0) return '';
  return change > 0 ? 'positive' : 'negative';
});

const detailAsset = computed<AssetItem | null>(() => {
  const key = detailAssetKey.value;
  if (!key) return null;
  return assetItems.value.find((asset) => asset.key === key) ?? hiddenAssetItems.value.find((asset) => asset.key === key) ?? null;
});

const detailTradeRunningCount = computed(() => {
  const category = detailAsset.value?.category;
  if (!category) return 0;
  return autoSpotGrids.value.filter((grid) => grid.category === category && !isAutoSpotGridFinished(grid)).length
    + limitOrders.value.filter((order) => order.category === category && isLimitOrderRunning(order)).length;
});


type DetailTxRow = {
  hash: string;
  direction: 'sent' | 'received';
  amountText: string;
  timeText: string;
};

const detailTransactions = computed<DetailTxRow[]>(() => {
  const asset = detailAsset.value;
  if (!asset) return [];

  if (asset.kind === 'bch') {
    return selectedBchSendHistory.value.map((row) => ({
      hash: row.hash,
      direction: row.direction,
      amountText: `${row.direction === 'received' ? '+' : '-'}${formatBchFromSats(row.amountSats)} ${bchTicker.value}`,
      timeText: formatHistoryTimestamp(row.timestamp, row.blockHeight),
    }));
  }

  const category = asset.category;
  if (!category) return [];
  const decimals = asset.decimals ?? 0;
  const ticker = tokenTicker(asset);
  const rows: DetailTxRow[] = [];
  for (const item of tokenSendHistory.value) {
    const change = item.tokenAmountChanges?.find((entry) => entry.category === category);
    if (!change || change.amount === 0n) continue;
    const received = change.amount > 0n;
    rows.push({
      hash: item.hash,
      direction: received ? 'received' : 'sent',
      amountText: `${received ? '+' : '-'}${formatTokenAmount(received ? change.amount : -change.amount, decimals)} ${ticker}`,
      timeText: formatHistoryTimestamp(item.timestamp, item.blockHeight),
    });
    if (rows.length >= 20) break;
  }
  return rows;
});

// Everything the wallet has recently sent or received, BCH and CashTokens together.
const activityRows = computed<ActivityRow[]>(() => {
  const rows: ActivityRow[] = [];
  for (const item of tokenSendHistory.value) {
    const timeText = formatHistoryTimestamp(item.timestamp, item.blockHeight);
    const sats = Math.trunc(item.valueChange ?? 0);
    if (Number.isFinite(sats) && sats !== 0) {
      rows.push({
        key: `${item.hash}-bch`,
        hash: item.hash,
        direction: sats < 0 ? 'sent' : 'received',
        amountText: `${sats < 0 ? '-' : '+'}${formatBchFromSats(BigInt(Math.abs(sats)))} ${bchTicker.value}`,
        timeText,
      });
    }
    for (const change of item.tokenAmountChanges ?? []) {
      if (change.amount === 0n) continue;
      const meta = tokenNameCache.value[change.category];
      const ticker = meta?.symbol ? `$${meta.symbol.replace(/^\$+/, '')}` : (meta?.name ?? fallbackTokenName(change.category));
      const received = change.amount > 0n;
      rows.push({
        key: `${item.hash}-${change.category}`,
        hash: item.hash,
        direction: received ? 'received' : 'sent',
        amountText: `${received ? '+' : '-'}${formatTokenAmount(received ? change.amount : -change.amount, meta?.decimals ?? 0)} ${ticker}`,
        timeText,
      });
    }
  }
  return rows.slice(0, 40);
});

const wcSessionViews = computed<WcSessionView[]>(() =>
  wcSessionEntries.value.map(([topic, session]) => {
    const rawAccount = session.accounts[0] ?? '';
    const address = rawAccount.startsWith('bch:') ? rawAccount.slice(4) : rawAccount;
    const host = getDisplayHost(session.peerUrl);
    return {
      topic,
      peerName: session.peerName,
      peerUrl: session.peerUrl,
      peerIcon: session.peerIcon,
      host,
      address,
      inSync: !!address && !!walletAddress.value && normalizeCashAddress(address) === normalizeCashAddress(walletAddress.value),
      isCauldron: host === CAULDRON_HOST,
    };
  }),
);
const cauldronSession = computed(() => wcSessionViews.value.find((session) => session.isCauldron) ?? null);
// ---------------------------------------------------------------------------
// Cauldron tab: read-only detection of the wallet's Cauldron liquidity pools
// ---------------------------------------------------------------------------
// Detection follows Cashonize (src/lib/defi/cauldronPools.ts): a pool lives at a p2sh32 contract
// address derived from its owner's public key hash, so we look up that address on the Electrum
// server the wallet already talks to. Nothing is signed, connected or broadcast from here.
const CAULDRON_ADDRESS_SCAN = 10;
const cauldron = useCauldron();
const showCauldronTab = ref(true);
const cauldronDisclaimerSeen = ref(false);
const cauldronConnectPrompt = ref(false);
const dashTab = ref<'assets' | 'collectibles' | 'cauldron'>('assets');

// Collectibles (CashToken NFTs). Only light records are kept from the UTXO scan; names and pictures are
// fetched lazily, and only once the Collectibles tab is open.
const nftHoldings = shallowRef<NftHolding[]>([]);
const nftMetadataLoader = createNftMetadataLoader({
  resolveUri: resolveMetadataIconUri,
  enabled: () => !isChipnet.value,
});

async function loadNftCollection(category: string): Promise<{ name: string; symbol?: string; decimals?: number; iconUri?: string }> {
  const meta = await fetchTokenName(category);
  return { name: meta.name, symbol: meta.symbol, decimals: meta.decimals, iconUri: meta.iconUri };
}
let lastUtxoSignature = '';

function loadCauldronPrefs() {
  try {
    showCauldronTab.value = localStorage.getItem(SHOW_CAULDRON_TAB_STORAGE_KEY) !== 'false';
    cauldronDisclaimerSeen.value = localStorage.getItem(CAULDRON_DISCLAIMER_STORAGE_KEY) === 'true';
  } catch {
    showCauldronTab.value = true;
  }
}

function makeCauldronLookup(wallet: ActiveWallet | null) {
  return async (address: string): Promise<CauldronUtxo[]> => {
    // Prefer the wallet's own Electrum connection (same server that already sees every address).
    const provider = (wallet as unknown as { provider?: { getUtxos?: (address: string) => Promise<CauldronUtxo[]> } } | null)?.provider;
    if (provider && typeof provider.getUtxos === 'function') {
      return provider.getUtxos(address);
    }
    const watcher = (await Wallet.watchOnly(address)) as unknown as { getUtxos: () => Promise<CauldronUtxo[]>; stop?: () => Promise<unknown> };
    try {
      return await watcher.getUtxos();
    } finally {
      try {
        await watcher.stop?.();
      } catch {
        // Nothing to clean up if the lookup never connected.
      }
    }
  };
}

// Owner hashes of every key that can own a Cauldron pool for this wallet.
function collectCauldronOwnerPkhs(wallet: ActiveWallet, address: string, mnemonic: string | null, parent: string): string[] {
  const pkhs = new Set<string>();
  const add = (value: string | undefined) => {
    const pkh = value ? publicKeyHashFromAddress(value) : undefined;
    if (pkh) pkhs.add(pkh);
  };
  add(address);
  if (wallet instanceof HDWallet || wallet instanceof TestNetHDWallet) {
    for (let index = 0; index < CAULDRON_ADDRESS_SCAN; index++) {
      try {
        add(wallet.getDepositAddress(index));
      } catch {
        break;
      }
    }
    // Pools created by a dApp over WizardConnect are owned by keys on the HD "dapp chain".
    if (mnemonic && parent.startsWith('m/')) {
      try {
        for (const pkh of cauldronChainPublicKeyHashes(mnemonic, parent, CAULDRON_ADDRESS_SCAN)) pkhs.add(pkh);
      } catch (error) {
        console.error('Could not derive Cauldron dapp-chain addresses:', error);
      }
    }
  }
  return [...pkhs];
}

function getCauldronContext(): CauldronContext | null {
  const wallet = activeWallet.value;
  if (!wallet || !showCauldronTab.value || !walletAddress.value) return null;
  const walletKey = `${activeWalletName.value}|${walletAddress.value}|${appliedDerivationParent.value}`;
  const lookup = makeCauldronLookup(wallet);
  const isMainnet = wallet.network === NetworkType.Mainnet;
  if (!isMainnet) return { walletKey, isMainnet, ownerPkhs: [], lookup };
  const ownerPkhs = collectCauldronOwnerPkhs(wallet, walletAddress.value, activeSeedPhrase.value, appliedDerivationParent.value);
  if (ownerPkhs.length === 0) return null;
  return { walletKey, isMainnet, ownerPkhs, lookup };
}

// --- Per-wallet Cauldron liquidity for the wallet list (never part of the grand total) ---
type WalletCauldronEntry = { sats: bigint; poolCount: number; loading: boolean; error?: boolean };
const walletCauldron = ref<Record<string, WalletCauldronEntry>>({});
const walletCauldronCache = new Map<string, { at: number; sats: bigint; poolCount: number }>();

function derivationParentOfWallet(wallet: ActiveWallet): string {
  const raw = wallet as unknown as { derivationPath?: string; derivation?: string };
  const path = raw.derivationPath ?? raw.derivation ?? '';
  const parsed = parseDerivationPath(path);
  if (!parsed.ok) return path;
  return `m/${parsed.value.purpose}'/${parsed.value.coinType}'/${parsed.value.account}'`;
}

async function loadWalletCauldronEntry(walletName: string, force = false) {
  const meta = getWalletMeta(walletName);
  if (!meta || !showCauldronTab.value) return;
  const previous = walletCauldron.value[walletName];
  const setEntry = (entry: WalletCauldronEntry) => {
    walletCauldron.value = { ...walletCauldron.value, [walletName]: entry };
  };
  try {
    const wallet = (walletName === activeWalletName.value && activeWallet.value)
      ? activeWallet.value
      : await openNamedWallet(meta.type, walletName);
    if (wallet.network !== NetworkType.Mainnet) {
      walletCauldron.value = { ...walletCauldron.value, [walletName]: { sats: 0n, poolCount: 0, loading: false } };
      return;
    }
    const address = getPrimaryAddresses(wallet).address;
    const parent = derivationParentOfWallet(wallet);
    const cacheKey = `${walletName}|${address}|${parent}`;
    const cached = walletCauldronCache.get(cacheKey);
    if (!force && cached && Date.now() - cached.at < 60_000) {
      setEntry({ sats: cached.sats, poolCount: cached.poolCount, loading: false });
      return;
    }
    setEntry({ sats: previous?.sats ?? 0n, poolCount: previous?.poolCount ?? 0, loading: true });
    const owners = collectCauldronOwnerPkhs(wallet, address, (wallet as { mnemonic?: string }).mnemonic ?? null, parent);
    const { pools, failedOwners } = await fetchCauldronPools(makeCauldronLookup(wallet), owners, 'bitcoincash');
    if (owners.length > 0 && failedOwners.length === new Set(owners).size) {
      setEntry({ sats: previous?.sats ?? 0n, poolCount: previous?.poolCount ?? 0, loading: false, error: true });
      return;
    }
    const sats = totalValueSats(pools);
    if (failedOwners.length === 0) walletCauldronCache.set(cacheKey, { at: Date.now(), sats, poolCount: pools.length });
    setEntry({ sats, poolCount: pools.length, loading: false });
  } catch (error) {
    console.error(`Cauldron scan failed for ${walletName}:`, error);
    setEntry({ sats: previous?.sats ?? 0n, poolCount: previous?.poolCount ?? 0, loading: false, error: true });
  }
}

async function refreshAllWalletCauldron(force = false) {
  if (!showCauldronTab.value) return;
  // One wallet at a time so a long wallet list never floods the Electrum connection.
  for (const wallet of wallets.value) {
    await loadWalletCauldronEntry(wallet.name, force);
  }
}

function getWalletCauldronEntry(name: string): WalletCauldronEntry | undefined {
  return walletCauldron.value[name];
}
function walletCauldronUsdText(sats: bigint): string {
  return bchUsdRate.value === null ? '' : formatUsd((Number(sats) / 100_000_000) * bchUsdRate.value);
}
// Shown beside (never inside) the wallet-list grand total: this BCH sits in Cauldron pools, not in the wallets.
const cauldronAllWalletsSats = computed(() =>
  wallets.value.reduce((sum, w) => sum + (walletCauldron.value[w.name]?.sats ?? 0n), 0n),
);
const isLoadingWalletCauldron = computed(() => wallets.value.some((w) => walletCauldron.value[w.name]?.loading));

function scheduleCauldronRefresh(options: { force?: boolean; immediate?: boolean } = {}) {
  if (!showCauldronTab.value) return;
  cauldron.refresh(getCauldronContext, options);
}

// Wallet unlock / switch / derivation change: check in the background.
watch([activeWalletName, walletAddress, appliedDerivationParent], () => {
  if (!activeWallet.value) {
    cauldron.clear();
    return;
  }
  scheduleCauldronRefresh();
});

watch(cauldron.positions, (list) => {
  const missing = [...new Set(list.map((p) => p.tokenId))].filter((id) => !tokenNameCache.value[id]);
  if (missing.length === 0) return;
  void Promise.all(missing.map((id) => fetchTokenName(id))).then(() => persistTokenNameCache());
});

// If the user connects Cauldron (through the normal approval flow), the prompt is done.
watch(cauldronSession, (session) => {
  if (session) cauldronConnectPrompt.value = false;
});

const cauldronRows = computed<CauldronRow[]>(() =>
  cauldron.positions.value.map((position) => {
    const meta = tokenNameCache.value[position.tokenId];
    const symbol = meta?.symbol?.trim().replace(/^\$+/, '') || meta?.name || fallbackTokenName(position.tokenId);
    const valueBch = Number(positionValueSats(position)) / 100_000_000;
    return {
      key: `${position.txid}:${position.vout}`,
      tokenId: position.tokenId,
      symbol,
      name: meta?.name ?? fallbackTokenName(position.tokenId),
      iconUri: meta?.iconUri,
      tokenAmountText: `${formatTokenAmount(position.tokenAmount, meta?.decimals ?? 0)} ${symbol}`,
      bchAmountText: formatBchFromSats(position.satoshis),
      valueBchText: valueBch.toLocaleString(undefined, { maximumFractionDigits: 8 }),
      valueUsdText: bchUsdRate.value === null ? '--' : formatUsd(valueBch * bchUsdRate.value),
      poolAddress: position.poolAddress,
      poolAddressShort: formatAddressCompact(position.poolAddress, 18, 5),
      poolTxId: position.txid,
    };
  }),
);
const cauldronTotalBchText = computed(() =>
  (Number(totalValueSats(cauldron.positions.value)) / 100_000_000).toLocaleString(undefined, { maximumFractionDigits: 8 }),
);
const cauldronTotalUsdText = computed(() =>
  bchUsdRate.value === null ? '--' : formatUsd((Number(totalValueSats(cauldron.positions.value)) / 100_000_000) * bchUsdRate.value),
);
// Subtitle under the tab label. Empty when positions exist (the badge says it all).
const cauldronTabSub = computed(() => {
  if (cauldron.positionCount.value > 0) return '';
  switch (cauldron.status.value) {
    case 'loading': return 'Checking Cauldron...';
    case 'unsupported': return 'Not available on this network';
    case 'error': return 'Unable to check';
    case 'ready': return 'No positions found';
    default: return '';
  }
});

function selectCauldronTab() {
  dashTab.value = 'cauldron';
  if (cauldron.status.value === 'idle' || cauldron.status.value === 'disabled') scheduleCauldronRefresh({ immediate: true });
}

function onCauldronTabToggle(event: Event) {
  const enabled = (event.target as HTMLInputElement).checked;
  showCauldronTab.value = enabled;
  try {
    localStorage.setItem(SHOW_CAULDRON_TAB_STORAGE_KEY, String(enabled));
  } catch {
    // Preference just won't persist.
  }
  if (!enabled) {
    dashTab.value = 'assets';
    cauldron.clear('disabled');
    return;
  }
  scheduleCauldronRefresh({ immediate: true });
}

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value !== 'false';
  } catch {
    return fallback;
  }
}

// Puts the live settings in line with the mode. Simple = recommended values (Cauldron tab off, so no pool lookups);
// Advanced = whatever the person saved. Nothing is written to storage here, so Advanced choices are never lost.
function applySettingsMode() {
  const simple = settingsMode.value === 'simple';
  if (simple) {
    // dApps in Simple mode: WizardConnect only (in memory; the saved Advanced choices are untouched).
    wizard.enabled.value = true;
    connectProtocol.value = 'wizardconnect';
  }
  scanDetectOnly.value = simple ? false : readBoolPref(SCAN_DETECT_ONLY_STORAGE_KEY, false);
  showNostrBackup.value = simple ? false : readBoolPref(SHOW_NOSTR_BACKUP_STORAGE_KEY, false);
  enableNftMinting.value = simple ? false : readBoolPref(NFT_MINTING_STORAGE_KEY, false);
  explorerId.value = simple ? DEFAULT_EXPLORER_ID : readSavedExplorerId();

  let nextNotifications = { sendFunds: true, receiveFunds: true, walletConnectApproval: true, tradingActivity: true };
  if (!simple) {
    try {
      const raw = localStorage.getItem(NOTIFICATION_SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<NotificationSettingKey, boolean>>;
        nextNotifications = {
          sendFunds: parsed.sendFunds !== false,
          receiveFunds: parsed.receiveFunds !== false,
          walletConnectApproval: parsed.walletConnectApproval !== false,
          tradingActivity: parsed.tradingActivity !== false,
        };
      }
    } catch {
      // Keep the defaults.
    }
  }
  notificationSettings.value = nextNotifications;

  const cauldronWasOn = showCauldronTab.value;
  const cauldronNext = simple ? false : readBoolPref(SHOW_CAULDRON_TAB_STORAGE_KEY, true);
  showCauldronTab.value = cauldronNext;
  if (cauldronWasOn && !cauldronNext) {
    dashTab.value = 'assets';
    cauldron.clear('disabled');
  } else if (!cauldronWasOn && cauldronNext) {
    scheduleCauldronRefresh({ immediate: true });
  }
}

// Changing mode reloads the app, so it starts up with only what that mode needs (nothing half-switched in memory).
// A one-shot flag brings the person back to Settings afterwards.
const REOPEN_SETTINGS_KEY = 'slim.reopenSettings.v1';
function setSettingsMode(mode: SettingsMode) {
  if (mode === settingsMode.value) return;
  const needsMainnet = mode === 'simple' && isChipnet.value;
  if (mode === 'simple' && !tradingPaused.value && ordersOverviewRunningCount.value > 0) {
    const n = ordersOverviewRunningCount.value;
    const what = `${n} running limit order${n === 1 ? '' : 's'} or grid${n === 1 ? '' : 's'}`;
    if (window.confirm(`You have ${what}. Simple mode hides the order and grid setup screens.\n\nPause all trading before switching? Press OK to pause and switch, or Cancel for more options.`)) {
      setTradingPaused(true);
    } else if (!window.confirm('Switch to Simple mode without pausing? They keep trading while Purze is open with the wallet unlocked. You can still pause or stop them from the orders list.')) {
      return;
    }
  }
  if (needsMainnet && !window.confirm('Simple mode uses Mainnet. The app will reload on Mainnet. Continue?')) return;
  try {
    localStorage.setItem(SETTINGS_MODE_STORAGE_KEY, mode);
    sessionStorage.setItem(REOPEN_SETTINGS_KEY, '1');
  } catch {
    status.value = 'Could not save the mode in this browser';
    return;
  }
  settingsMode.value = mode;
  if (needsMainnet) {
    setNetworkMode('mainnet'); // reloads
    return;
  }
  window.location.reload();
}

function dismissCauldronDisclaimer() {
  cauldronDisclaimerSeen.value = true;
  try {
    localStorage.setItem(CAULDRON_DISCLAIMER_STORAGE_KEY, 'true');
  } catch {
    // Will show again next visit.
  }
}

// "Open in Cauldron" / "Manage on Cauldron". window.open runs first, synchronously inside the
// click, so popup blockers allow it. If Purze has no Cauldron session yet, we also bring up the
// existing WalletConnect pairing field. Nothing is approved here: the user still has to approve
// the session in Purze's normal review sheet.
function openCauldron() {
  window.open(CAULDRON_URL, '_blank', 'noopener,noreferrer');
  // A WizardConnect session for Cauldron wins, then a WalletConnect one.
  if (wizard.enabled.value && wizard.sessionFor(CAULDRON_HOST)) return;
  if (cauldronSession.value) return;
  cauldronConnectPrompt.value = true;
  const preferWizard = wizard.enabled.value && wizardWalletIsHd.value;
  connectProtocol.value = preferWizard ? 'wizardconnect' : 'walletconnect';
  status.value = 'Connect Purze to Cauldron to manage your pools';
  openWalletConnectModal({ focus: true });
}
const wcHasOutOfSyncSession = computed(() => wcSessionViews.value.some((session) => !session.inSync));

const wcNeedsReview = computed(() => hasPendingWcConnectionProposal.value || pendingWcRequests.value.length > 0);
const wcReviewVisible = computed(() => wcReviewOpen.value && wcNeedsReview.value);
const wcPendingTotal = computed(() => pendingWcConnectionProposalCount.value + pendingWcRequests.value.length);

const appIsBusyWithOverlay = computed(() =>
  activeOverlayScreen.value !== 'none'
  || wcReviewVisible.value
  || wizardReviewVisible.value
  || tokenDetailOpen.value
  || nostrOpen.value
  || showWizardHelp.value,
);

// Looks up the UTXOs of ONLY the address that WalletConnect exposes, so it can be compared with the
// wallet total (which, for HD wallets, adds up every address of the wallet).
async function refreshExposedFunds() {
  const address = walletAddress.value;
  if (!address || isCheckingExposedFunds.value) return;
  isCheckingExposedFunds.value = true;
  exposedFundsError.value = '';
  let watcher: { getUtxos: () => Promise<{ satoshis: bigint; token?: { category?: string } }[]>; stop?: () => Promise<unknown> } | null = null;
  try {
    const isMainnet = activeWallet.value?.network === NetworkType.Mainnet;
    watcher = (isMainnet ? await Wallet.watchOnly(address) : await TestNetWallet.watchOnly(address)) as unknown as NonNullable<typeof watcher>;
    const utxos = await watcher.getUtxos();
    let sats = 0n;
    const categories = new Set<string>();
    for (const utxo of utxos) {
      if (utxo.token?.category) categories.add(utxo.token.category);
      else sats += utxo.satoshis;
    }
    if (walletAddress.value === address) {
      exposedFunds.value = { address, sats, tokenCategories: categories.size };
    }
  } catch (error) {
    exposedFunds.value = null;
    exposedFundsError.value = error instanceof Error ? error.message : 'Could not check this address';
  } finally {
    try {
      await watcher?.stop?.();
    } catch {
      // Nothing to clean up if the lookup never connected.
    }
    isCheckingExposedFunds.value = false;
  }
}

const exposedFundsForCurrentAddress = computed(() => (exposedFunds.value && exposedFunds.value.address === walletAddress.value ? exposedFunds.value : null));
const exposedFundsText = computed(() => {
  const funds = exposedFundsForCurrentAddress.value;
  if (!funds) return isCheckingExposedFunds.value ? 'Checking...' : (exposedFundsError.value || 'Not checked yet');
  return `${formatBchFromSats(funds.sats)} ${bchTicker.value} · ${funds.tokenCategories} token${funds.tokenCategories === 1 ? '' : 's'}`;
});
// True when the wallet has funds but the one address a dApp can see is empty.
const exposedFundsGap = computed(() => {
  const funds = exposedFundsForCurrentAddress.value;
  if (!funds) return false;
  return funds.sats === 0n && funds.tokenCategories === 0 && (bchBalance.value > 0n || tokenList.value.length > 0);
});

watch([activeScreen, wcReviewVisible, walletAddress], () => {
  if (!walletAddress.value) return;
  if (activeScreen.value !== 'settings' && !wcReviewVisible.value) return;
  if (exposedFunds.value?.address === walletAddress.value) return;
  void refreshExposedFunds();
});

function closeActiveOverlay() {
  if (nostrOpen.value) {
    closeNostr();
    return;
  }
  if (tokenDetailOpen.value) {
    closeTokenDetail();
    return;
  }
  if (wcReviewVisible.value) {
    wcReviewOpen.value = false;
    return;
  }
  switch (activeOverlayScreen.value) {
    case 'wallet-list': closeWalletListModal(); break;
    case 'token-list': closeTokenListModal(); break;
    case 'orders-picker': closeOrdersPicker(); break;
    case 'send-asset': closeSendAssetModal(); break;
    case 'manage-wallet': closeWalletActionSheet(); break;
    case 'create-import': closeCreateImportModal(); break;
    case 'about': closeAboutModal(); break;
    case 'receive': closeReceiveModal(); break;
    case 'notifications': closeNotificationMenu(); break;
    case 'allocation-chart': closeAllocationChartModal(); break;
    case 'activity': closeActivitySheet(); break;
    default: break;
  }
}

function onGlobalKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && appIsBusyWithOverlay.value) {
    closeActiveOverlay();
  }
}

// The Dashboard's QR follows the address type the person picked (BCH or CashToken).
watch(
  [walletAddress, tokenWalletAddress, dashboardQrType],
  async () => {
    const value = dashboardQrType.value === 'token' ? tokenWalletAddress.value : walletAddress.value;
    try {
      dashboardQrDataUrl.value = await generateQrDataUrl(value, 240);
    } catch {
      dashboardQrDataUrl.value = '';
    }
  },
  { immediate: true },
);

// If the asset on the detail screen disappears (fully sent, wallet switched), fall back to the Dashboard.
watch(detailAsset, (asset) => {
  if (!asset && activeScreen.value === 'token') {
    showDashboard();
    detailAssetKey.value = null;
  }
});

watch([activeWalletName, activeWallet], () => {
  if (document.visibilityState === 'visible') void checkLimitOrders();
});

onMounted(async () => {
  loadPersistedClientCaches();
  loadLimitOrders();
  loadAutoSpotGrids();
  loadTradingPaused();
  loadWakeLockPreference();
  void syncWakeLock();
  loadCauldronPrefs();
  updateViewportState();
  window.addEventListener('resize', updateViewportState);
  window.visualViewport?.addEventListener('resize', updateViewportState);
  window.visualViewport?.addEventListener('scroll', updateViewportState);
  document.addEventListener('visibilitychange', onLimitOrderVisibilityChange);
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onGlobalKeydown);
  document.addEventListener('focusin', onTextFieldFocusIn);
  document.addEventListener('focusout', onTextFieldFocusOut);
  loadNostrBackupPref();
  loadScanDetectOnlyPref();
  applySettingsMode();
  try {
    if (sessionStorage.getItem(REOPEN_SETTINGS_KEY) === '1') {
      sessionStorage.removeItem(REOPEN_SETTINGS_KEY);
      activeScreen.value = 'settings';
    }
  } catch {
    // Opens on the Dashboard instead.
  }
  loadWallets();

  // Show the wallet first. WalletConnect (a large chunk plus a relay connection) starts afterwards
  // in the background, so it never delays the first balance on a slow mobile connection.
  if (activeWalletName.value) {
    try {
      await loadActiveWallet(activeWalletName.value);
    } catch {
      status.value = 'Failed to load previously active wallet';
    }
  }
  startLimitOrderWatcher();

  // Simple mode uses WizardConnect only, so the WalletConnect chunk and relay connection are never loaded.
  if (isAdvancedMode.value) {
    void initWalletConnect()
      .then(() => {
        // Restored sessions are re-bound to the address that is selected now (same as before, just later).
        if (activeWallet.value) return syncSessionAddresses();
      })
      .catch(() => {
        status.value = 'Failed to initialize WalletConnect';
      });
  }
});

watch(status, (value) => {
  if (!value || value === 'Ready') return;
  toastMessage.value = value;
  toastVisible.value = true;
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(() => {
    toastVisible.value = false;
  }, 3200);
});

watch(appIsBusyWithOverlay, (lockScroll) => {
  document.body.style.overflow = lockScroll ? 'hidden' : '';
  document.documentElement.style.overflow = lockScroll ? 'hidden' : '';
});

watch([activeOverlayScreen, receiveAddressType, walletAddress, tokenWalletAddress], ([screen]) => {
  if (screen !== 'receive') return;
  void renderReceiveQr();
});

watch([activeOverlayScreen, sendMode, sendTokenCategory, activeWalletName, selectedSendNft], ([screen, mode]) => {
  if (screen !== 'send-asset') return;
  if (selectedSendNft.value) return;
  if (mode === 'token' && !sendTokenCategory.value) return;
  void loadTokenSendHistory();
});

watch([tokenListCollapsed, isMobileView, tokenList], ([collapsed, isMobile, list]) => {
  if (list.length === 0) return;
  const shouldHydrateNow = !isMobile || !collapsed;
  if (!shouldHydrateNow || !hasMissingTokenMetadata(list)) return;
  void hydrateTokenNames(list);
});

watch([fiatCurrency, usdBalance], async ([currency, usd]) => {
  if (usd === null) {
    fiatBalance.value = null;
    return;
  }

  await updateFiatRate();
  fiatBalance.value = usd * usdToFiatRate.value;
});

watch(notificationEvents, () => {
  persistNotificationEvents();
}, { deep: true });

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewportState);
  window.visualViewport?.removeEventListener('resize', updateViewportState);
  window.visualViewport?.removeEventListener('scroll', updateViewportState);
  document.removeEventListener('visibilitychange', onLimitOrderVisibilityChange);
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onGlobalKeydown);
  for (const gridId of [...gridAutoRetries.keys()]) clearGridAutoRetry(gridId);
  document.removeEventListener('focusin', onTextFieldFocusIn);
  document.removeEventListener('focusout', onTextFieldFocusOut);
  document.documentElement.classList.remove('is-typing');
  document.body.style.overflow = '';
  document.documentElement.style.overflow = '';
  document.documentElement.style.removeProperty('--purze-visual-viewport-height');
  document.documentElement.style.removeProperty('--purze-visual-viewport-offset-top');
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  if (limitOrderTimer) clearInterval(limitOrderTimer);
  if (limitOrderClockTimer) clearInterval(limitOrderClockTimer);
  if (limitOrderRecheckTimer) clearTimeout(limitOrderRecheckTimer);
  void releaseWakeLock();
});
</script>

<template>
  <main class="app-shell" :data-theme="theme" :data-mode="settingsMode" :data-font="fontPreference">
    <!-- ===================================================================
         SCREEN 1 - DASHBOARD
         =================================================================== -->
    <section v-if="activeScreen === 'dashboard'" class="screen" aria-label="Dashboard">
      <header class="app-header">
        <div class="brand">
          <img src="/brand-icon.png" alt="" class="brand-logo" width="30" height="30" />
          <h1 class="brand-title">Purze Wallet</h1>
          <span class="beta-badge" :title="`Beta release v${APP_VERSION}`" :aria-label="`Beta release, version ${APP_VERSION}`">
            <span class="beta-badge-tag">Beta</span>
            <span class="beta-badge-version">v{{ APP_VERSION }}</span>
          </span>
        </div>
        <div class="header-actions">
          <div class="notification-wrap" ref="notificationMenuEl">
            <button
              type="button"
              class="hdr-btn"
              :class="{ 'has-alert': notificationCount > 0 || pendingWcRequests.length > 0 }"
              :aria-label="notificationCount > 0 ? `${notificationCount} unread notifications` : 'Notifications'"
              aria-haspopup="dialog"
              @click="toggleNotificationMenu"
            >
              <FontAwesomeIcon :icon="['fas', 'bell']" />
              <span v-if="notificationCount > 0" class="badge" aria-hidden="true">{{ notificationCount }}</span>
            </button>
          </div>
          <button type="button" class="hdr-btn" aria-label="Settings" @click="showSettings">
            <FontAwesomeIcon :icon="['fas', 'gear']" />
          </button>
        </div>
      </header>

      <div v-if="isChipnet" class="network-banner" role="status">
        <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
        <span class="network-banner-text">Chipnet (testnet): coins have no real value</span>
        <a class="network-banner-link" :href="CHIPNET_FAUCET_URL" target="_blank" rel="noopener noreferrer">Get free tBCH</a>
      </div>

      <!-- Selected wallet -->
      <section v-if="activeWallet" class="card wallet-card" aria-label="Selected wallet">
        <div class="card-head">
          <span class="card-label">Selected Wallet</span>
          <span class="chip">{{ activeWalletType === 'hd' ? 'HD' : 'Single address' }}</span>
        </div>

        <div class="wallet-body">
          <div class="wallet-main">
            <button type="button" class="wallet-name-btn" aria-label="Switch wallet" @click="openWalletListModal">
              <span class="wallet-name">{{ currentWalletButtonLabel }}</span>
              <FontAwesomeIcon :icon="['fas', 'chevron-down']" class="caret" />
            </button>
            <button v-if="isAdvancedMode && !wizardWalletIsHd" type="button" class="path-btn" :aria-label="`Derivation path ${appliedDerivationParent || 'unknown'}`" @click="derivationPanelOpen = !derivationPanelOpen">
              {{ appliedDerivationParent || 'Path unavailable' }}
            </button>
            <p class="wallet-status" :class="{ 'is-live': hasActiveWcSessions || wizardLive }">
              <span class="wallet-status-dot" aria-hidden="true"></span>
              {{ wcSessionCount + wizard.liveSessions.value.length > 0 ? `${wcSessionCount + wizard.liveSessions.value.length} dApp${wcSessionCount + wizard.liveSessions.value.length === 1 ? '' : 's'} connected` : 'No dApps connected' }}
            </p>
            <div v-if="isAdvancedMode" class="chip-row">
              <button
                v-if="!wizardWalletIsHd"
                type="button"
                class="round-chip"
                :class="{ 'is-active': derivationPanelOpen }"
                :aria-expanded="derivationPanelOpen"
                aria-controls="dashboard-derivation-panel"
                aria-label="Change derivation path"
                title="Derivation path"
                @click="derivationPanelOpen = !derivationPanelOpen"
              >
                <FontAwesomeIcon :icon="['fas', 'code-branch']" />
              </button>
              <button
                type="button"
                class="round-chip"
                :class="{ 'is-live': hasActiveWcSessions || wizardLive }"
                :aria-label="hasActiveWcSessions ? `WalletConnect live with ${wcSessionCount} session${wcSessionCount === 1 ? '' : 's'}` : 'WalletConnect not connected'"
                title="Connect a dApp"
                @click="openWalletConnectModal({ focus: true })"
              >
                <FontAwesomeIcon :icon="['fas', 'link']" />
                <span v-if="hasActiveWcSessions || wizardLive" class="live-dot" aria-hidden="true"></span>
              </button>
              <button type="button" class="round-chip" aria-label="Backup and security" title="Backup and security" @click="openBackupSettings">
                <FontAwesomeIcon :icon="['fas', 'lock']" />
              </button>
              <button type="button" class="round-chip" aria-label="Scan other derivation paths for funds" title="Scan other derivation paths for funds" @click="openQuickScanFunds">
                <FontAwesomeIcon :icon="['fas', 'magnifying-glass']" />
              </button>
            </div>

          </div>

          <div class="wallet-qr">
            <button type="button" class="qr-frame qr-frame-btn" :aria-label="`Enlarge ${dashboardQrType === 'token' ? 'CashToken' : 'BCH'} address QR code`" title="Tap to enlarge" :disabled="!dashboardQrDataUrl" @click="openReceiveFromDashboardQr">
              <img v-if="dashboardQrDataUrl" :src="dashboardQrDataUrl" :alt="`${dashboardQrType === 'token' ? 'CashToken' : 'BCH'} address QR code`" />
              <span v-else class="qr-placeholder" aria-hidden="true"></span>
            </button>
            <div class="seg" role="group" aria-label="QR address type">
              <button type="button" class="seg-btn" :class="{ active: dashboardQrType === 'bch' }" :aria-pressed="dashboardQrType === 'bch'" @click="dashboardQrType = 'bch'">{{ bchTicker }}</button>
              <button type="button" class="seg-btn" :class="{ active: dashboardQrType === 'token' }" :aria-pressed="dashboardQrType === 'token'" @click="dashboardQrType = 'token'">Token</button>
            </div>
          </div>
        </div>

        <div class="address-list">
          <div class="address-row">
            <span class="address-tag">{{ bchTicker }}</span>
            <span class="mono address-text" :title="walletAddress">{{ formatAddressCompact(walletAddress, 18, 5) }}</span>
            <button type="button" class="mini-btn" aria-label="Copy BCH address" title="Copy BCH address" @click="copyText(walletAddress, 'BCH address')">
              <FontAwesomeIcon :icon="['fas', 'copy']" />
            </button>
            <button v-if="isAdvancedMode" type="button" class="mini-btn" aria-label="View BCH address in a block explorer" title="View in block explorer" @click="openAddressInExplorer(walletAddress)">
              <FontAwesomeIcon :icon="['fas', 'globe']" />
            </button>
          </div>
          <div class="address-row">
            <span class="address-tag address-tag-token">Token</span>
            <span class="mono address-text" :title="tokenWalletAddress">{{ formatAddressCompact(tokenWalletAddress, 18, 5) }}</span>
            <button type="button" class="mini-btn" aria-label="Copy CashToken address" title="Copy CashToken address" @click="copyText(tokenWalletAddress, 'CashToken address')">
              <FontAwesomeIcon :icon="['fas', 'copy']" />
            </button>
          </div>
        </div>

        <div v-if="derivationPanelOpen && !wizardWalletIsHd" id="dashboard-derivation-panel" class="derivation-panel">
          <div class="derivation-panel-head">
            <span class="derivation-panel-title">Derivation path</span>
            <span class="hint">Applies instantly. WalletConnect follows the new address.</span>
          </div>
          <DerivationPicker
            :model-value="derivationUpdateType"
            :choices="derivationChoices"
            :custom-path="customDerivationPathUpdate"
            :disabled="!canChangeDerivation"
            :busy="isUpdatingDerivation"
            @select="onDerivationUpdateTypeChangeAndApply"
            @update:custom-path="customDerivationPathUpdate = $event"
            @apply-custom="applyCustomDerivationIfValid"
          />
          <p v-if="!canChangeDerivation" class="hint">This wallet has no recovery phrase (for example a WIF import), so its path can't be changed.</p>
        </div>
      </section>

      <section v-else-if="activeWalletName" class="card empty-card" aria-live="polite">
        <FontAwesomeIcon :icon="['fas', 'rotate']" class="empty-icon icon-spin" />
        <strong>Loading {{ activeWalletName }}</strong>
        <p class="hint">Deriving addresses and fetching balances.</p>
      </section>

      <section v-else class="card empty-card">
        <FontAwesomeIcon :icon="['fas', 'wallet']" class="empty-icon" />
        <strong>{{ wallets.length > 0 ? 'Select a wallet' : 'Create your first wallet' }}</strong>
        <p class="hint">{{ wallets.length > 0 ? 'Pick one of your wallets to see its balance.' : 'Create a new wallet or import one with a recovery phrase.' }}</p>
        <button type="button" class="btn btn-primary" @click="wallets.length > 0 ? openWalletListModal() : openCreateImportModal()">
          <FontAwesomeIcon :icon="['fas', wallets.length > 0 ? 'wallet' : 'plus']" />
          {{ wallets.length > 0 ? 'Choose wallet' : 'Create or import' }}
        </button>
        <button v-if="wallets.length === 0 && showNostrBackup" type="button" class="btn btn-ghost" @click="openNostrRestore">
          <FontAwesomeIcon :icon="['fas', 'cloud-arrow-down']" /> Restore from Nostr
        </button>
      </section>

      <!-- Total balance -->
      <section v-if="activeWallet" class="card balance-card" aria-label="Total balance">
        <span class="balance-label">Total Balance</span>
        <div class="balance-amount">
          <span class="balance-value">{{ formatBchFromSats(bchBalance) }}</span>
          <span class="balance-unit">{{ bchTicker }}</span>
        </div>
        <span class="balance-fiat">
          <template v-if="fiatBalance !== null">~{{ formatCurrency(fiatBalance) }} {{ fiatCurrency }}</template>
          <template v-else-if="isChipnet">Test coins have no market value</template>
          <template v-else>Fiat value unavailable</template>
          <span v-if="bchChange24hText && fiatBalance !== null" class="delta" :class="bchChange24hTone">({{ bchChange24hText }} 24h)</span>
        </span>
      </section>

      <p v-if="activeWallet && limitOrderMonitor" class="limit-order-monitor" :class="`monitor-${limitOrderMonitor.tone}`" role="status">{{ limitOrderMonitor.text }}</p>

      <!-- Dashboard tabs: Assets / Collectibles / Cauldron (the Cauldron tab can be switched off in Settings > DeFi) -->
      <div v-if="activeWallet" class="tabs dash-tabs" role="tablist" aria-label="Wallet sections">
        <button type="button" role="tab" class="tab" :class="{ active: dashTab === 'assets' }" :aria-selected="dashTab === 'assets'" @click="dashTab = 'assets'">Assets</button>
        <button type="button" role="tab" class="tab" :class="{ active: dashTab === 'collectibles' }" :aria-selected="dashTab === 'collectibles'" @click="dashTab = 'collectibles'">
          Collectibles<template v-if="nftHoldings.length"> ({{ nftHoldings.length }})</template>
        </button>
        <button
          v-if="showCauldronTab"
          type="button"
          role="tab"
          class="tab cauldron-tab-btn"
          :class="{ active: dashTab === 'cauldron', 'is-muted': cauldron.positionCount.value === 0 }"
          :aria-selected="dashTab === 'cauldron'"
          :title="cauldron.positionCount.value > 0 ? 'You have liquidity on Cauldron' : cauldronTabSub"
          @click="selectCauldronTab"
        >
          <span class="tab-label">
            Cauldron<template v-if="cauldron.positionCount.value > 0"> ({{ cauldron.positionCount.value }})</template>
            <span v-if="cauldron.positionCount.value > 0" class="tab-live-dot" aria-label="You have liquidity on Cauldron"></span>
          </span>
          <span v-if="cauldronTabSub" class="tab-sub">{{ cauldronTabSub }}</span>
        </button>
      </div>

      <CollectiblesTab
        v-if="activeWallet && dashTab === 'collectibles'"
        :holdings="nftHoldings"
        :load-collection="loadNftCollection"
        :load="(holding: NftHolding) => nftMetadataLoader.load(holding)"
        :tx-url="(txid: string) => explorerTxUrl(explorerId, customExplorer, txid)"
        :token-url="(category: string) => `${TOKEN_EXPLORER_BASE_URL}${category}`"
        :copy="(text: string, label: string) => copyText(text, label)"
        :registry-enabled="!isChipnet"
        :bch-ticker="bchTicker"
        :minting-enabled="enableNftMinting"
        @send="openSendNftModal"
        @mint="openMintNftModal"
      />

      <CauldronTab
        v-if="activeWallet && showCauldronTab && dashTab === 'cauldron'"
        :rows="cauldronRows"
        :status="cauldron.status.value"
        :error-message="cauldron.errorMessage.value"
        :total-bch-text="cauldronTotalBchText"
        :total-usd-text="cauldronTotalUsdText"
        :show-disclaimer="!cauldronDisclaimerSeen"
        :is-connected="!!cauldronSession"
        @open="openCauldron"
        @retry="scheduleCauldronRefresh({ force: true, immediate: true })"
        @refresh="scheduleCauldronRefresh({ force: true, immediate: true })"
        @copy="(address: string) => copyText(address, 'Pool address')"
        @dismiss-disclaimer="dismissCauldronDisclaimer"
      />

      <div v-if="tradingPaused" class="trading-paused-banner" role="status">
        <span><FontAwesomeIcon :icon="['fas', 'pause']" aria-hidden="true" /> Trading is paused</span>
        <button type="button" class="mini-btn trading-toggle-btn" aria-label="Resume trading" title="Resume trading" @click="toggleTradingPaused">
          <FontAwesomeIcon :icon="['fas', 'play']" aria-hidden="true" />
        </button>
      </div>

      <!-- Assets -->
      <section v-if="activeWallet && (dashTab === 'assets' || (!showCauldronTab && dashTab !== 'collectibles'))" class="assets" aria-label="Assets">
        <div class="assets-head">
          <h2 class="section-heading">Assets</h2>
          <div class="assets-head-actions">
            <button v-if="(isAdvancedMode || ordersOverviewRunningCount > 0 || tradingPaused) && !isChipnet" type="button" class="mini-btn orders-overview-btn" aria-label="All orders and grids" title="All orders &amp; grids" @click="openOrdersOverview">
              <FontAwesomeIcon :icon="['fas', 'list-ul']" />
              <span v-if="ordersOverviewRunningCount" class="action-badge">{{ ordersOverviewRunningCount }}</span>
            </button>
            <button v-if="isAdvancedMode && !isChipnet" type="button" class="mini-btn" aria-label="Orders and grids for any Cauldron token" title="Orders &amp; grids: pick any token listed on Cauldron" @click="openOrdersPicker">
              <FontAwesomeIcon :icon="['fas', 'chart-line']" />
            </button>
            <button v-if="isAdvancedMode" type="button" class="mini-btn" :disabled="assetItems.length === 0" aria-label="Show fund allocation chart" title="Fund allocation" @click="openAllocationChartModal">
              <FontAwesomeIcon :icon="['fas', 'chart-pie']" />
            </button>
            <button type="button" class="link-btn" :disabled="assetItems.length === 0" @click="openTokenListModal">Manage</button>
          </div>
        </div>

        <div class="card asset-card">
          <p v-if="assetItems.length === 0" class="hint asset-empty">No assets found.</p>
          <button
            v-for="asset in dashboardAssets"
            :key="`dash-${asset.key}`"
            type="button"
            class="asset-row"
            :aria-label="`Open ${asset.displayName} details`"
            @click="openAssetScreen(asset)"
          >
            <AssetIcon
              :uri="asset.iconUri"
              :alt="`${asset.displayName} icon`"
              :visible="isAssetIconVisible(asset)"
              @icon-error="onAssetIconError($event, asset.key, asset.iconUri)"
            />
            <span class="asset-main">
              <span class="asset-name">
                <FontAwesomeIcon v-if="asset.kind === 'token' && asset.category && isTokenCategoryFavorite(asset.category)" :icon="['fas', 'star']" class="asset-star" aria-label="Favorite" />
                {{ asset.displayName }}
              </span>
              <span class="asset-sub">
                <template v-if="asset.kind === 'bch'">{{ asset.usdValueText }}</template>
                <template v-else>{{ tokenTicker(asset) }}</template>
              </span>
            </span>
            <span class="asset-side">
              <span class="asset-amount">{{ assetAmountLabel(asset) }}</span>
              <span v-if="asset.kind === 'bch' && bchChange24hText" class="asset-side-sub delta" :class="bchChange24hTone">{{ bchChange24hText }}</span>
            </span>
          </button>

          <button v-if="assetItems.length > 4" type="button" class="asset-more" :aria-expanded="showAllDashboardAssets" @click="showAllDashboardAssets = !showAllDashboardAssets">
            {{ showAllDashboardAssets ? 'Show fewer' : `Show ${dashboardHiddenAssetCount} more` }}
            <FontAwesomeIcon :icon="['fas', 'chevron-down']" :class="{ 'is-flipped': showAllDashboardAssets }" />
          </button>
        </div>
      </section>
    </section>

    <!-- ===================================================================
         SCREEN 2 - TOKEN DETAIL
         =================================================================== -->
    <section v-else-if="activeScreen === 'token' && detailAsset" class="screen" :aria-label="`${detailAsset.displayName} details`">
      <header class="app-header app-header-center">
        <button type="button" class="hdr-btn hdr-btn-plain" aria-label="Back to dashboard" @click="closeAssetScreen">
          <FontAwesomeIcon :icon="['fas', 'chevron-left']" />
        </button>
        <h1 class="screen-title-center">{{ tokenTicker(detailAsset) }}</h1>
        <span class="hdr-spacer" aria-hidden="true"></span>
      </header>

      <div class="token-hero">
        <AssetIcon
          size="lg"
          :uri="detailAsset.iconUri"
          :alt="`${detailAsset.displayName} icon`"
          :visible="isAssetIconVisible(detailAsset)"
          @icon-error="onAssetIconError($event, detailAsset.key, detailAsset.iconUri)"
        />
        <div class="token-amount">{{ assetAmountLabel(detailAsset) }}</div>
        <div class="token-sub">
          <template v-if="detailAsset.kind === 'bch'">
            <template v-if="fiatBalance !== null">~{{ formatCurrency(fiatBalance) }} {{ fiatCurrency }}</template>
            <template v-else-if="isChipnet">Test coins have no market value</template>
          <template v-else>Fiat value unavailable</template>
            <span v-if="bchChange24hText && fiatBalance !== null" class="delta" :class="bchChange24hTone">({{ bchChange24hText }} 24h)</span>
          </template>
          <template v-else>{{ detailAsset.displayName }}</template>
        </div>
      </div>

      <div
        class="action-pair"
        :class="{
          'action-pair-with-swap': detailAsset.kind === 'token',
          'action-pair-with-burn': detailAsset.kind === 'token' && !isChipnet,
        }"
      >
        <button type="button" class="action-btn" :disabled="!detailAsset.canSend" @click="openSendAssetModal(detailAsset)">
          <FontAwesomeIcon :icon="['fas', 'paper-plane']" /> Send
        </button>
        <button type="button" class="action-btn" @click="openReceiveForAsset(detailAsset)">
          <FontAwesomeIcon :icon="['fas', 'arrow-down']" /> Receive
        </button>
        <button v-if="detailAsset.kind === 'token'" type="button" class="action-btn" @click="openSwap(detailAsset.category)">
          <FontAwesomeIcon :icon="['fas', 'arrow-right-arrow-left']" /> Swap
        </button>
        <button
          v-if="detailAsset.kind === 'token' && isAdvancedMode && !isChipnet"
          type="button"
          class="action-btn"
          title="Limit orders and Auto Spot Grids: monitor this token's price and trade automatically while Purze is open"
          @click="openOrdersAndGrids(detailAsset)"
        >
          <FontAwesomeIcon :icon="['fas', 'chart-line']" /> Orders &amp; grids
          <span v-if="detailTradeRunningCount" class="action-badge" :aria-label="`${detailTradeRunningCount} running`">{{ detailTradeRunningCount }}</span>
        </button>
        <button
          v-if="detailAsset.kind === 'token' && !isChipnet"
          type="button"
          class="action-btn burn-action"
          :disabled="!detailAsset.canSend"
          title="Tokens sent here cannot be recovered"
          @click="openBurnTokenModal(detailAsset)"
        >
          <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" /> Burn
        </button>
      </div>

      <div class="tabs" role="tablist" aria-label="Asset sections">
        <button type="button" role="tab" class="tab" :class="{ active: detailTab === 'transactions' }" :aria-selected="detailTab === 'transactions'" @click="detailTab = 'transactions'">Transactions</button>
        <button type="button" role="tab" class="tab" :class="{ active: detailTab === 'info' }" :aria-selected="detailTab === 'info'" @click="detailTab = 'info'">Info</button>
      </div>

      <section v-if="detailTab === 'transactions'" class="card tx-card" role="tabpanel" aria-label="Transactions">
        <p v-if="isLoadingTokenSendHistory" class="hint tx-empty">Loading transactions...</p>
        <p v-else-if="tokenSendHistoryError" class="hint tx-empty">{{ tokenSendHistoryError }}</p>
        <p v-else-if="detailTransactions.length === 0" class="hint tx-empty">No recent {{ tokenTicker(detailAsset) }} transactions yet.</p>
        <ul v-else class="tx-list">
          <li v-for="tx in detailTransactions" :key="`detail-tx-${tx.hash}-${tx.amountText}`">
            <button type="button" class="tx-row" :aria-label="`Open transaction ${tx.hash} in a block explorer`" @click="openTokenHistoryTransaction(tx.hash)">
              <span class="tx-icon" :class="tx.direction" aria-hidden="true">
                <FontAwesomeIcon :icon="['fas', tx.direction === 'sent' ? 'arrow-up' : 'arrow-down']" />
              </span>
              <span class="tx-main">
                <span class="tx-title">{{ tx.direction === 'sent' ? 'Sent' : 'Received' }}</span>
                <span class="tx-sub mono">{{ formatHistoryTxHash(tx.hash) }}</span>
              </span>
              <span class="tx-side">
                <span class="tx-amount" :class="tx.direction">{{ tx.amountText }}</span>
                <span class="tx-time">{{ tx.timeText }}</span>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <section v-else class="card info-card" role="tabpanel" aria-label="Info">
        <template v-if="detailAsset.kind === 'token'">
          <div class="info-row"><span class="info-label">Name</span><span class="info-value">{{ detailAsset.displayName }}</span></div>
          <div class="info-row"><span class="info-label">Ticker</span><span class="info-value">{{ detailAsset.symbol ? tokenTicker(detailAsset) : 'Not published' }}</span></div>
          <div class="info-row"><span class="info-label">Decimals</span><span class="info-value">{{ detailAsset.decimals ?? 0 }}</span></div>
          <div class="info-row">
            <span class="info-label">Token ID</span>
            <span class="info-value info-value-row">
              <span class="mono" :title="detailAsset.category">{{ formatAddressCompact(detailAsset.category ?? '', 10, 8) }}</span>
              <button v-if="detailAsset.category" type="button" class="mini-btn" aria-label="Copy token ID" @click="copyTokenId(detailAsset.category)">
                <FontAwesomeIcon :icon="['fas', copiedTokenId === detailAsset.category ? 'check' : 'copy']" />
              </button>
            </span>
          </div>
          <div class="info-actions">
            <button type="button" class="btn btn-ghost" @click="openTokenDetail(detailAsset)">
              <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" /> Token explorer
            </button>
            <button
              v-if="detailAsset.category"
              type="button"
              class="btn btn-ghost"
              :class="{ 'is-on': isTokenCategoryFavorite(detailAsset.category) }"
              :aria-pressed="isTokenCategoryFavorite(detailAsset.category)"
              @click="toggleFavoriteToken(detailAsset.category)"
            >
              <FontAwesomeIcon :icon="['fas', 'star']" /> {{ isTokenCategoryFavorite(detailAsset.category) ? 'Favorited' : 'Favorite' }}
            </button>
            <button v-if="detailAsset.category" type="button" class="btn btn-ghost" @click="hideToken(detailAsset.category); closeAssetScreen()">
              <FontAwesomeIcon :icon="['fas', 'eye-slash']" /> Hide
            </button>
          </div>
        </template>
        <template v-else>
          <div class="info-row"><span class="info-label">Name</span><span class="info-value">Bitcoin Cash</span></div>
          <div class="info-row"><span class="info-label">Network</span><span class="info-value">{{ activeWallet?.network === NetworkType.Mainnet ? 'Mainnet' : 'Testnet' }}</span></div>
          <div class="info-row" v-if="!isChipnet"><span class="info-label">Price</span><span class="info-value">{{ bchUsdRate === null ? 'Unavailable' : `1 BCH = ${formatCurrency(bchUsdRate * usdToFiatRate)}` }}</span></div>
          <div class="info-row" v-if="bchChange24hText && !isChipnet"><span class="info-label">24h change</span><span class="info-value delta" :class="bchChange24hTone">{{ bchChange24hText }}</span></div>
          <div class="info-row"><span class="info-label">Balance</span><span class="info-value">{{ bchBalance.toLocaleString() }} sats</span></div>
        </template>
      </section>
    </section>

    <!-- ===================================================================
         SCREEN - MY ORDERS & GRIDS (a page, so the list survives opening an entry)
         =================================================================== -->
    <section v-else-if="activeScreen === 'orders'" class="screen" aria-label="My orders and grids">
      <header class="app-header app-header-center">
        <button type="button" class="hdr-btn hdr-btn-plain" aria-label="Back" @click="closeOrdersOverview">
          <FontAwesomeIcon :icon="['fas', 'chevron-left']" />
        </button>
        <h1 class="screen-title-center">My orders &amp; grids</h1>
        <button type="button" class="hdr-btn hdr-btn-plain" aria-label="New order or grid" title="New order or grid" @click="openOrdersPicker">
          <FontAwesomeIcon :icon="['fas', 'plus']" />
        </button>
      </header>

      <div v-if="ordersOverviewRunningCount > 0 || tradingPaused" class="trading-paused-banner" :class="{ 'is-running': !tradingPaused }" role="status">
        <span v-if="tradingPaused"><FontAwesomeIcon :icon="['fas', 'pause']" aria-hidden="true" /> Trading is paused. Nothing will trade.</span>
        <span v-else>Pause trading; orders and grids stay saved.</span>
        <button
          type="button"
          class="mini-btn trading-toggle-btn"
          :aria-label="tradingPaused ? 'Resume trading' : 'Pause all trading'"
          :title="tradingPaused ? 'Resume trading' : 'Pause all trading'"
          @click="toggleTradingPaused"
        >
          <FontAwesomeIcon :icon="['fas', tradingPaused ? 'play' : 'pause']" aria-hidden="true" />
        </button>
      </div>

      <div class="tabs tabs-compact" role="tablist" aria-label="Orders overview">
        <button type="button" role="tab" class="tab" :class="{ active: ordersOverviewTab === 'running' }" :aria-selected="ordersOverviewTab === 'running'" @click="ordersOverviewTab = 'running'"><FontAwesomeIcon :icon="['fas', 'bolt']" class="tab-icon" />Running<span v-if="ordersOverviewRunningCount" class="tab-count">{{ ordersOverviewRunningCount }}</span></button>
        <button type="button" role="tab" class="tab" :class="{ active: ordersOverviewTab === 'history' }" :aria-selected="ordersOverviewTab === 'history'" @click="ordersOverviewTab = 'history'"><FontAwesomeIcon :icon="['fas', 'clock-rotate-left']" class="tab-icon" />History<span v-if="ordersOverviewHistoryCount" class="tab-count">{{ ordersOverviewHistoryCount }}</span></button>
      </div>

      <div class="cex-tabs" role="tablist" aria-label="Filter by type">
        <button type="button" role="tab" class="cex-tab" :class="{ active: ordersOverviewKind === 'all' }" :aria-selected="ordersOverviewKind === 'all'" @click="ordersOverviewKind = 'all'">All</button>
        <button type="button" role="tab" class="cex-tab" :class="{ active: ordersOverviewKind === 'orders' }" :aria-selected="ordersOverviewKind === 'orders'" @click="ordersOverviewKind = 'orders'">Limit orders</button>
        <button type="button" role="tab" class="cex-tab" :class="{ active: ordersOverviewKind === 'grids' }" :aria-selected="ordersOverviewKind === 'grids'" @click="ordersOverviewKind = 'grids'">Grids</button>
      </div>

      <PriceDisplayBar :unit="orderPriceUnit" :decimals="orderPriceDecimals" @update:unit="setOrderPriceUnit" @update:decimals="setOrderPriceDecimals" />
      <HistoryClearBar v-if="ordersOverviewTab === 'history'" :cancelled="ordersOverviewHistoryCounts.cancelled" :finished="ordersOverviewHistoryCounts.finished" @clear="clearOverviewHistory" />

      <p v-if="!ordersOverviewItems.length" class="trade-empty">
        <span><FontAwesomeIcon :icon="['fas', 'box-open']" /> {{ ordersOverviewTab === 'running' ? 'Nothing is running.' : 'No finished orders or grids yet.' }}</span>
        <button type="button" class="mini-btn" @click="openOrdersPicker">Create one</button>
      </p>

      <div v-if="ordersOverviewTab === 'running' && ordersOverviewCancellableOrders.length > 1" class="limit-order-item-actions">
        <button type="button" class="mini-btn" @click="cancelAllOverviewOrders"><FontAwesomeIcon :icon="['fas', 'xmark']" /> Cancel all {{ ordersOverviewCancellableOrders.length }} limit orders</button>
      </div>

      <p v-if="ordersOverviewGridPnl" class="orders-pnl-summary">
        <span>Grid P/L ({{ ordersOverviewGridPnl.count }} grid{{ ordersOverviewGridPnl.count === 1 ? '' : 's' }})</span>
        <strong :class="gridPnlTone(ordersOverviewGridPnl.totalSats)">{{ gridPnlSatsText(ordersOverviewGridPnl.totalSats) }}<template v-if="gridPnlPercentText(ordersOverviewGridPnl.percent)"> · {{ gridPnlPercentText(ordersOverviewGridPnl.percent) }}</template></strong>
      </p>

      <div v-if="ordersOverviewItems.length" class="orders-table orders-table-4" :class="{ 'has-actions': ordersOverviewTab === 'running' }" role="table" aria-label="Orders and grids">
        <div class="orders-row orders-head" role="row">
          <span class="orders-cols" role="presentation">
            <span role="columnheader">Token</span>
            <span role="columnheader">Price</span>
            <span role="columnheader">Invested</span>
            <span role="columnheader">Status</span>
          </span>
          <span v-if="ordersOverviewTab === 'running'" class="orders-actions" role="presentation"></span>
        </div>
        <div v-for="item in ordersOverviewItems" :key="`${item.kind}-${item.id}`" class="orders-row" role="row" :title="ordersOverviewRowTitle(item)">
          <button type="button" class="orders-cols orders-main" :aria-label="`Open ${ordersOverviewTokenLabel(item)} details`" @click="openOrdersOverviewDetail(item)">
            <span class="orders-cell" role="cell">
              <span class="orders-token">
                <AssetIcon size="sm" :uri="orderIconUri(ordersOverviewCategory(item))" :alt="`${ordersOverviewTokenLabel(item)} icon`" :visible="isOrderIconVisible(ordersOverviewCategory(item))" @icon-error="onOrderIconError($event, ordersOverviewCategory(item))" />
                <span class="orders-token-text">
                  <strong class="orders-l1">{{ ordersOverviewTokenLabel(item) }}</strong>
                  <span class="orders-l2 orders-kind" :class="item.kind === 'order' ? item.order.side : 'grid'">{{ item.kind === 'order' ? (item.order.side === 'buy' ? 'Buy' : 'Sell') : 'Grid' }}</span>
                </span>
              </span>
            </span>
            <span class="orders-cell" role="cell">
              <span class="orders-l1">{{ ordersOverviewPriceText(item) }}</span>
              <span class="orders-l2">{{ ordersOverviewPriceSub(item) }}</span>
            </span>
            <span class="orders-cell" role="cell">
              <span class="orders-l1">{{ ordersOverviewInvestedText(item) }}</span>
              <span class="orders-l2">{{ ordersOverviewInvestedSub(item) }}</span>
            </span>
            <span class="orders-cell" role="cell">
              <span class="orders-l1"><em class="cex-flag orders-flag" :class="`status-${item.kind === 'order' ? item.order.status : item.grid.status}`">{{ ordersOverviewStatusText(item) }}</em></span>
              <span class="orders-l2" :class="ordersOverviewStatusTone(item)">{{ ordersOverviewStatusSub(item) }}</span>
            </span>
          </button>
          <span v-if="ordersOverviewTab === 'running'" class="orders-actions" role="cell">
            <button v-if="ordersOverviewCanResume(item)" type="button" class="orders-icon-btn" :aria-label="`Resume ${ordersOverviewTokenLabel(item)}`" title="Resume" @click="ordersOverviewResume(item)"><FontAwesomeIcon :icon="['fas', 'play']" /></button>
            <button v-if="ordersOverviewCanCancel(item)" type="button" class="orders-icon-btn" :aria-label="`${item.kind === 'order' ? 'Cancel' : 'Stop'} ${ordersOverviewTokenLabel(item)}`" :title="item.kind === 'order' ? 'Cancel order' : 'Stop grid'" @click="ordersOverviewCancel(item)"><FontAwesomeIcon :icon="['fas', item.kind === 'order' ? 'xmark' : 'stop']" /></button>
          </span>
        </div>
      </div>
      <p class="hint">Tap a row for details and activity, then go back to return here. Hover or long-press for notes. Orders only run while Purze is open with the wallet unlocked.</p>
    </section>

    <!-- ===================================================================
         SCREEN 3 - SETTINGS
         =================================================================== -->
    <section v-else-if="activeScreen === 'settings'" class="screen" aria-label="Settings">
      <header class="app-header">
        <h1 class="screen-title">Settings</h1>
        <div class="header-actions">
          <button type="button" class="hdr-btn is-active" aria-label="Close settings" @click="showDashboard">
            <FontAwesomeIcon :icon="['fas', 'gear']" />
          </button>
        </div>
      </header>

      <!-- Mode switch: Simple (recommended settings) vs Advanced (everything) -->
      <div class="seg seg-wide settings-mode" role="group" aria-label="Settings mode">
        <button type="button" class="seg-btn" :class="{ active: !isAdvancedMode }" :aria-pressed="!isAdvancedMode" @click="setSettingsMode('simple')">Simple</button>
        <button type="button" class="seg-btn" :class="{ active: isAdvancedMode }" :aria-pressed="isAdvancedMode" @click="setSettingsMode('advanced')">Advanced</button>
      </div>
      <InfoHint class="settings-note" :title="isAdvancedMode ? 'About Advanced mode' : 'About Simple mode'">{{ isAdvancedMode ? 'All options unlocked. Your own choices are used.' : 'Recommended settings, nothing to configure: Mainnet, SalemKode explorer, all notifications on, WizardConnect for dApps, and extras like the Cauldron tab off. Swap is included; limit orders, Auto Spot Grids and the orders list are in Advanced mode. Switch to Advanced to customize.' }}</InfoHint>

      <!-- Scope switch: wallet-level vs app-level settings -->
      <div class="settings-scope" role="tablist" aria-label="Settings scope">
        <button type="button" role="tab" class="settings-scope-btn" :class="{ active: settingsScope === 'wallet' }" :aria-selected="settingsScope === 'wallet'" @click="setSettingsScope('wallet')">
          <FontAwesomeIcon :icon="['fas', 'wallet']" />
          <span class="settings-scope-text">
            <span class="settings-scope-title">This wallet</span>
            <span class="settings-scope-sub">{{ activeWalletName || 'None selected' }}</span>
          </span>
        </button>
        <button type="button" role="tab" class="settings-scope-btn" :class="{ active: settingsScope === 'app' }" :aria-selected="settingsScope === 'app'" @click="setSettingsScope('app')">
          <FontAwesomeIcon :icon="['fas', 'gear']" />
          <span class="settings-scope-text">
            <span class="settings-scope-title">App</span>
            <span class="settings-scope-sub">All wallets</span>
          </span>
        </button>
      </div>

      <template v-if="settingsScope === 'wallet'">
      <InfoHint class="settings-note" title="About these settings">These apply only to the selected wallet.</InfoHint>
      <!-- Wallet -->
      <section class="card group-card" aria-label="Active wallet">
                <button type="button" class="setting-row" @click="openWalletListModal">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'wallet']" /></span>
          <span class="setting-main">
            <span class="setting-title">{{ activeWalletName || 'No wallet selected' }}</span>
            <span v-if="!wizardWalletIsHd" class="setting-sub mono">{{ appliedDerivationParent || 'No derivation path' }}</span>
          </span>
          <span class="setting-value">Manage</span>
          <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" />
        </button>
      </section>

      <section ref="backupSectionEl" class="card group-card" aria-label="Recovery phrase">
        <button
          type="button"
          class="setting-row"
          :aria-expanded="showSeedPhrase"
          :disabled="!activeWallet"
          @click="showSeedPhrase = !showSeedPhrase"
        >
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'key']" /></span>
          <span class="setting-main">
            <span class="setting-title">Recovery phrase</span>
            <span class="setting-sub">{{ showSeedPhrase ? 'Tap to hide' : 'Tap to reveal and back up' }}</span>
          </span>
          <FontAwesomeIcon :icon="['fas', showSeedPhrase ? 'eye-slash' : 'eye']" class="setting-chevron" />
        </button>
        <div v-if="showSeedPhrase" class="seed-box">
          <template v-if="activeSeedPhrase">
            <p class="seed-warning"><FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" /> Anyone with these words controls your funds. Write them down offline.</p>
            <p class="seed-phrase mono">{{ activeSeedPhrase }}</p>
          </template>
          <p v-else class="hint">A recovery phrase isn't available for this wallet.</p>
        </div>

      </section>

      <!-- Derivation paths -->
      <button
        v-if="isAdvancedMode && !wizardWalletIsHd"
        ref="derivationSectionEl"
        type="button"
        class="card section-toggle"
        :aria-expanded="isSettingsSectionOpen('derivation')"
        aria-controls="settings-section-derivation"
        @click="toggleSettingsSection('derivation')"
      >
        <span class="section-toggle-title">Derivation paths</span>
        <span class="section-toggle-meta"><span class="mono">{{ appliedDerivationParent || '' }}</span></span>
        <FontAwesomeIcon :icon="['fas', 'chevron-down']" class="section-toggle-chevron" :class="{ 'is-open': isSettingsSectionOpen('derivation') }" />
      </button>
      <section v-if="isAdvancedMode && !wizardWalletIsHd" v-show="isSettingsSectionOpen('derivation')" id="settings-section-derivation" class="card group-card pad" aria-label="Derivation paths">
        <p class="hint">Choose which path this wallet derives its addresses from. Your Dashboard address and WalletConnect always follow this choice.</p>
        <DerivationPicker
          :model-value="derivationUpdateType"
          :choices="derivationChoices"
          :custom-path="customDerivationPathUpdate"
          :disabled="!canChangeDerivation"
          :busy="isUpdatingDerivation"
          @select="onDerivationUpdateTypeChangeAndApply"
          @update:custom-path="customDerivationPathUpdate = $event"
          @apply-custom="applyCustomDerivationIfValid"
        />
        <p v-if="!activeWallet" class="hint">Select a wallet to change its derivation path.</p>
        <p v-else-if="!canChangeDerivation" class="hint">This wallet has no recovery phrase (for example a WIF import), so its path can't be changed.</p>
        <button
          v-else
          type="button"
          class="btn btn-ghost btn-block"
          @click="openWalletManagerAction(activeWalletName, 'derivation')"
        >
          <FontAwesomeIcon :icon="['fas', 'magnifying-glass']" /> Scan paths for missing funds
        </button>
      </section>

      <!-- WalletConnect -->
      <button
        ref="walletConnectSectionEl"
        type="button"
        class="card section-toggle"
        :aria-expanded="isSettingsSectionOpen('walletconnect')"
        aria-controls="settings-section-walletconnect"
        @click="toggleSettingsSection('walletconnect')"
      >
        <span class="section-toggle-title">dApp connections</span>
        <span class="section-toggle-meta">{{ wcSessionCount + wizard.sessions.value.length > 0 ? `${wcSessionCount + wizard.sessions.value.length} session${wcSessionCount + wizard.sessions.value.length === 1 ? '' : 's'}` : '' }}</span>
        <FontAwesomeIcon :icon="['fas', 'chevron-down']" class="section-toggle-chevron" :class="{ 'is-open': isSettingsSectionOpen('walletconnect') }" />
      </button>
      <section v-show="isSettingsSectionOpen('walletconnect')" id="settings-section-walletconnect" class="card group-card" aria-label="dApp connections">
        <div v-if="cauldronSession" class="setting-row is-static">
          <span class="setting-icon" :class="{ 'is-live': !!cauldronSession }"><FontAwesomeIcon :icon="['fas', 'plug']" /></span>
          <span class="setting-main">
            <span class="setting-title">{{ CAULDRON_HOST }}</span>
            <span class="setting-sub">{{ cauldronSession ? (cauldronSession.inSync ? `Connected with ${activeWalletName} (${appliedDerivationParent || 'path unavailable'})` : 'Connected, but bound to a different address') : 'Not connected' }}</span>
          </span>
          <span class="status-pill" :class="cauldronSession ? (cauldronSession.inSync ? 'ok' : 'warn') : 'off'">
            {{ cauldronSession ? (cauldronSession.inSync ? 'In sync' : 'Out of sync') : 'Offline' }}
          </span>
        </div>

        <div class="wc-address-block" :class="{ 'has-icon-row': !!cauldronSession }">
          <h3 class="wc-section-title">Wallet address</h3>
          <p v-if="cauldronSession" class="wc-summary">
            Connected to <strong>{{ CAULDRON_HOST }}</strong> with <strong>{{ activeWalletName }}</strong>
            ({{ appliedDerivationParent || 'path unavailable' }}) · <span class="mono">{{ formatAddressCompact(cauldronSession.address, 22, 5) }}</span>
          </p>
          <div class="wc-address-line">
            <span class="wc-address-label">Active address</span>
            <span class="mono wc-address-value" :title="walletAddress">{{ walletAddress ? formatAddressCompact(walletAddress, 24, 6) : 'No wallet selected' }}</span>
            <button v-if="walletAddress" type="button" class="mini-btn" aria-label="Copy active address" @click="copyText(walletAddress, 'BCH address')">
              <FontAwesomeIcon :icon="['fas', 'copy']" />
            </button>
          </div>
          <div v-if="!wizardWalletIsHd" class="wc-address-line">
            <span class="wc-address-label">Derivation</span>
            <span class="mono wc-address-value">{{ appliedDerivationParent || 'Not available' }}</span>
          </div>
          <div v-if="cauldronSession" class="wc-address-line">
            <span class="wc-address-label">Session address</span>
            <span class="mono wc-address-value" :class="{ 'is-mismatch': !cauldronSession.inSync }" :title="cauldronSession.address">{{ formatAddressCompact(cauldronSession.address, 24, 6) }}</span>
          </div>
          <div class="wc-address-line">
            <span class="wc-address-label">Funds here</span>
            <span class="wc-address-value" :class="{ 'is-mismatch': exposedFundsGap }">{{ exposedFundsText }}</span>
            <button type="button" class="mini-btn" :disabled="isCheckingExposedFunds || !walletAddress" aria-label="Check funds at this address" title="Check funds at this address" @click="refreshExposedFunds">
              <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isCheckingExposedFunds }" />
            </button>
          </div>
          <InfoHint v-if="activeWalletType === 'hd'" class="hint" title="Why this address?">This is the first address (index 0) of this path, the same one other wallets show for your recovery phrase. dApps only see this address.</InfoHint>
        </div>

        <div v-if="exposedFundsGap" class="notice notice-warn" role="alert">
          <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
          <span>This address holds no funds, but your wallet ({{ formatBchFromSats(bchBalance) }} {{ bchTicker }}) does. dApps like Cauldron only see this one address; the rest sits on other addresses of this wallet. Send your BCH and tokens to the address above from Purze, or import the seed as a Single address wallet.</span>
          <button type="button" class="btn btn-small" :disabled="isConsolidating || isScanningActiveWalletDerivations" @click="openConsolidateConfirm">
            {{ isConsolidating || isScanningActiveWalletDerivations ? 'Working...' : 'Consolidate now' }}
          </button>
        </div>

        <div v-if="showConsolidateConfirm" class="consolidate-confirm">
          <p class="hint">
            This moves BCH, fungible tokens and NFTs from the paths below into the active address
            (<span class="mono">{{ formatAddressSingleLine(walletAddress) }}</span>). BCH and each token category go in one
            transaction per path; each NFT is sent in its own transaction. This broadcasts real transactions and can't be undone.
          </p>
          <p class="hint" v-if="consolidationHasMintingNfts">
            Heads-up: this includes minting NFTs, which control the supply of their collection. Check the destination address above before confirming.
          </p>
          <ul class="scan-list">
            <li v-for="candidate in consolidationCandidates" :key="`wc-confirm-${candidate.full}`">
              <ScanFundsCard
                :label="candidate.label"
                :address="formatAddressSingleLine(candidate.address)"
                :has-funds="true"
                :bch-text="scanCardBchText(candidate.balanceSats)"
                :bch-ticker="bchTicker"
                :tokens="scanCardTokens(candidate)"
                :nfts="scanCardNfts(candidate)"
              />
            </li>
          </ul>
          <div class="button-pair">
            <button type="button" class="btn btn-ghost" @click="cancelConsolidateConfirm">Cancel</button>
            <button type="button" class="btn btn-primary" @click="consolidateWalletFunds">Confirm &amp; Consolidate</button>
          </div>
        </div>
        <p class="hint" v-if="consolidationMessage && !showConsolidateConfirm">{{ consolidationMessage }}</p>

        <div v-if="wcHasOutOfSyncSession" class="notice notice-warn" role="alert">
          <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
          <span>A connected dApp is not using the address shown on your Dashboard.</span>
          <button type="button" class="btn btn-small" :disabled="isResyncingWc" @click="resyncWalletConnectSessions">
            {{ isResyncingWc ? 'Syncing...' : 'Sync now' }}
          </button>
        </div>

        <div v-if="wcNeedsReview" class="notice">
          <FontAwesomeIcon :icon="['fas', 'circle-info']" />
          <span>{{ wcPendingTotal }} request{{ wcPendingTotal === 1 ? '' : 's' }} waiting for your approval.</span>
          <button type="button" class="btn btn-small" @click="wcReviewOpen = true">Review</button>
        </div>

        <WizardConnectConnect
          ref="wizardInputRef"
          v-model="connectProtocol"
          :hide-protocol-selector="!isAdvancedMode"
          v-model:uri="wizUri"
          :wizard-enabled="wizard.enabled.value"
          :cauldron-hint="cauldronConnectPrompt && !cauldronSession"
          :disabled="!wizardWalletIsHd"
          :error="wizPairError"
          :clipboard-filled="wizClipboardFilled"
          @pair="pairWizardConnect"
          @help="showWizardHelp = true"
        />
        <p v-if="wizard.enabled.value && connectProtocol === 'wizardconnect' && activeWallet && !wizardWalletIsHd" class="notice notice-warn" role="alert">
          <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
          <span>WizardConnect requires an HD wallet. Use WalletConnect for this wallet, or switch to an HD wallet.</span>
        </p>
        <button v-if="wizard.enabled.value && connectProtocol === 'wizardconnect' && canConvertToHd" type="button" class="btn btn-ghost btn-block" :disabled="isConvertingToHd" @click="convertWalletToHd()">
          <FontAwesomeIcon :icon="['fas', isConvertingToHd ? 'rotate' : 'code-branch']" :class="{ 'icon-spin': isConvertingToHd }" />
          {{ isConvertingToHd ? 'Converting...' : 'Convert this wallet to HD' }}
        </button>

        <template v-if="connectProtocol === 'walletconnect' || !wizard.enabled.value">
        <div class="wc-pair wc-pair-walletconnect">
          <h3 class="wc-section-title">Pair with WalletConnect</h3>
          <p class="wc-connect-instruction">
            <FontAwesomeIcon :icon="['fas', 'plug']" aria-hidden="true" />
            <span>{{ cauldronConnectPrompt && !wizard.enabled.value ? 'In Cauldron, choose WalletConnect, copy the URI, then paste it here.' : 'Open the dApp, choose WalletConnect, and paste its connection URI here.' }}</span>
          </p>
          <label for="wc-uri-input" class="field-label">WalletConnect URI</label>
          <div class="wc-pair-row">
            <input id="wc-uri-input" v-model="wcUri" placeholder="wc:..." autocomplete="off" spellcheck="false" @keydown.enter.prevent="pairWalletConnect" />
            <button type="button" class="btn btn-primary" :disabled="!activeWallet || !wcUri.trim()" @click="pairWalletConnect">Pair</button>
          </div>
          <p v-if="!activeWallet" class="hint">Select a wallet before pairing.</p>
          <p v-else class="wc-approval-note"><FontAwesomeIcon :icon="['fas', 'circle-info']" aria-hidden="true" /> Review and approve the connection request in Purze.</p>
        </div>

        </template>

        <div class="wc-sessions" v-if="wcSessionViews.length > 0 || wizard.sessions.value.length > 0 || (connectProtocol === 'wizardconnect' && wizard.activity.value.length > 0)">
          <div v-if="wcSessionCount + wizard.sessions.value.length > 0" class="wc-sessions-head">
            <span class="wc-sessions-title">Sessions</span>
            <span class="chip">{{ wcSessionCount + wizard.sessions.value.length }}</span>
          </div>
          <WizardConnectSessions :sessions="wizard.sessions.value" :activity="wizard.activity.value" :show-activity-log="connectProtocol === 'wizardconnect'" @disconnect="wizard.disconnect" />
          <ul class="session-list" v-if="wcSessionViews.length > 0">
            <li v-for="session in wcSessionViews" :key="`session-${session.topic}`" class="session-row">
              <span class="dapp-avatar" aria-hidden="true">
                <img v-if="session.peerIcon" :src="session.peerIcon" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                <span v-else>{{ (session.peerName || '?').charAt(0).toUpperCase() }}</span>
              </span>
              <span class="session-main">
                <span class="session-name">{{ session.peerName }} <span class="chip chip-line" title="WalletConnect" aria-label="WalletConnect session">WC</span></span>
                <span class="session-host">{{ session.host }}</span>
              </span>
              <span class="status-pill" :class="session.inSync ? 'ok' : 'warn'">{{ session.inSync ? 'In sync' : 'Out of sync' }}</span>
              <button type="button" class="mini-btn" :aria-label="`Disconnect ${session.peerName}`" title="Disconnect" @click="disconnectSession(session.topic)">
                <FontAwesomeIcon :icon="['fas', 'xmark']" />
              </button>
            </li>
          </ul>
          <button v-if="!wcHasOutOfSyncSession && wcSessionViews.length > 0" type="button" class="btn btn-ghost btn-block" :disabled="isResyncingWc" @click="resyncWalletConnectSessions">
            <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isResyncingWc }" /> Re-sync sessions with this address
          </button>
        </div>
      </section>

      </template>

      <template v-else>
      <InfoHint class="settings-note" title="About these settings">These apply to the whole app on this device, whichever wallet is open.</InfoHint>
      <h2 class="section-title">Appearance</h2>
      <section class="card group-card" aria-label="Appearance">
        <div class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', theme === 'dark' ? 'moon' : 'sun']" /></span>
          <span class="setting-main"><span class="setting-title">Dark mode</span></span>
          <label class="toggle" for="dark-mode-toggle">
            <input id="dark-mode-toggle" class="toggle-input" type="checkbox" role="switch" :checked="theme === 'dark'" @change="onDarkModeToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Dark mode</span>
          </label>
        </div>
        <div class="setting-row is-static setting-row-stack">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'circle-info']" /></span>
          <span class="setting-main"><span class="setting-title">Interface font</span></span>
          <div class="seg seg-wide setting-seg" role="group" aria-label="Interface font">
            <button type="button" class="seg-btn" :class="{ active: fontPreference === 'manrope' }" :aria-pressed="fontPreference === 'manrope'" @click="setFontPreference('manrope')">Manrope</button>
            <button type="button" class="seg-btn" :class="{ active: fontPreference === 'system' }" :aria-pressed="fontPreference === 'system'" @click="setFontPreference('system')">System UI</button>
          </div>
          <p class="setting-sub setting-note">Addresses and transaction identifiers keep their monospaced font.</p>
        </div>
      </section>

      <template v-if="isAdvancedMode">
      <h2 class="section-title">Network</h2>
      <section class="card group-card" aria-label="Network">
        <div class="setting-row is-static setting-row-stack">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'globe']" /></span>
          <span class="setting-main"><span class="setting-title">Network</span></span>
          <span class="setting-value">{{ isChipnet ? 'Chipnet' : 'Mainnet' }}</span>
          <div class="seg seg-wide setting-seg" role="group" aria-label="Network">
            <button type="button" class="seg-btn" :class="{ active: !isChipnet }" :aria-pressed="!isChipnet" @click="setNetworkMode('mainnet')">Mainnet</button>
            <button type="button" class="seg-btn" :class="{ active: isChipnet }" :aria-pressed="isChipnet" @click="setNetworkMode('chipnet')">Chipnet</button>
          </div>
          <p class="setting-sub setting-note">{{ isChipnet ? 'Test network: coins have no real value. The app reloads when you switch.' : 'Switch to Chipnet to try the wallet with free test coins.' }}</p>
        </div>
        <a v-if="isChipnet" class="setting-row" :href="CHIPNET_FAUCET_URL" target="_blank" rel="noopener noreferrer">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'coins']" /></span>
          <span class="setting-main"><span class="setting-title">Chipnet faucet</span><span class="setting-sub">Get free tBCH for testing</span></span>
          <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" class="setting-chevron" />
        </a>
              </section>

      <h2 class="section-title">Block explorer</h2>
      <section class="card group-card has-menu" aria-label="Block explorer">
        <div class="setting-row is-static setting-row-stack">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'globe']" /></span>
          <span class="setting-main"><span class="setting-title">Open addresses and transactions in</span></span>
          <UiSelect class="compact-select setting-seg" id="explorer-select" :model-value="explorerId" :options="explorerOptions" @update:modelValue="onExplorerChange" />
          <p class="setting-sub setting-note">{{ isChipnet ? 'Chipnet always uses its own explorer. This choice applies on Mainnet.' : 'Used for the "view in block explorer" links.' }}</p>
        </div>
        <div v-if="explorerId === 'custom'" class="explorer-custom">
          <div class="field">
            <label for="explorer-custom-address">Address link</label>
            <input id="explorer-custom-address" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://explorer.example.com/address/{address}" :value="customExplorer.address" @input="onCustomExplorerInput('address', $event)" />
            <p v-if="!customAddressValid" class="hint hint-warn">Use an https:// link that contains {address}.</p>
          </div>
          <div class="field">
            <label for="explorer-custom-tx">Transaction link</label>
            <input id="explorer-custom-tx" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://explorer.example.com/tx/{txid}" :value="customExplorer.tx" @input="onCustomExplorerInput('tx', $event)" />
            <p v-if="!customTxValid" class="hint hint-warn">Use an https:// link that contains {txid}.</p>
          </div>
          <p class="hint">{address} and {txid} are replaced when you open a link. A link that isn't valid falls back to SalemKode Explorer.</p>
        </div>
      </section>

      <h2 class="section-title">Notifications</h2>
      <section class="card group-card" aria-label="Notifications">
        <div v-for="item in allNotificationItems" :key="`settings-notif-${item.id}`" class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', item.icon]" /></span>
          <span class="setting-main"><span class="setting-title">{{ item.label }}</span></span>
          <label class="toggle" :for="`settings-notif-toggle-${item.id}`">
            <input
              :id="`settings-notif-toggle-${item.id}`"
              class="toggle-input"
              type="checkbox"
              role="switch"
              :checked="notificationSettings[item.settingKey]"
              @change="onNotificationSettingToggle(item.settingKey, $event)"
            />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">{{ item.label }}</span>
          </label>
        </div>
              </section>

      <!-- Features -->
      <h2 class="section-title">Features</h2>
      <section class="card group-card" aria-label="Features">
        <div class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'plug']" /></span>
          <span class="setting-main">
            <span class="setting-title">Enable WizardConnect</span>
            <span class="setting-sub">BCH-native, HD-aware dApp connections. Turning it off disconnects WizardConnect sessions.</span>
          </span>
          <label class="toggle" for="wizardconnect-toggle">
            <input id="wizardconnect-toggle" class="toggle-input" type="checkbox" role="switch" :checked="wizard.enabled.value" @change="onWizardToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Enable WizardConnect</span>
          </label>
        </div>
        <div class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'coins']" /></span>
          <span class="setting-main">
            <span class="setting-title">Show Cauldron Tab</span>
            <span class="setting-sub">Detects your Cauldron liquidity pools. Read-only.</span>
          </span>
          <label class="toggle" for="cauldron-tab-toggle">
            <input id="cauldron-tab-toggle" class="toggle-input" type="checkbox" role="switch" :checked="showCauldronTab" @change="onCauldronTabToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Show Cauldron Tab</span>
          </label>
        </div>
        <div class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'plus']" /></span>
          <span class="setting-main">
            <span class="setting-title">Enable NFT minting</span>
            <span class="setting-sub">Show mint controls for minting-capability NFTs. Each mint creates an immutable NFT and costs a network fee.</span>
          </span>
          <label class="toggle" for="nft-minting-toggle">
            <input id="nft-minting-toggle" class="toggle-input" type="checkbox" role="switch" :checked="enableNftMinting" @change="onNftMintingToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Enable NFT minting</span>
          </label>
        </div>
      </section>


      </template>
      <template v-if="isAdvancedMode">
      <h2 class="section-title">Backup &amp; restore</h2>
      <section class="card group-card" aria-label="Backup and restore">
        <div class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'cloud-arrow-up']" /></span>
          <span class="setting-main">
            <span class="setting-title">Nostr backup</span>
            <span class="setting-sub">Optional encrypted backup of all wallets on this device</span>
          </span>
          <label class="toggle" for="nostr-backup-toggle">
            <input id="nostr-backup-toggle" class="toggle-input" type="checkbox" role="switch" :checked="showNostrBackup" @change="onNostrBackupToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Show Nostr backup options</span>
          </label>
        </div>
        <button v-if="showNostrBackup" type="button" class="setting-row" :disabled="wallets.length === 0" @click="openNostrBackup">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'cloud-arrow-up']" /></span>
          <span class="setting-main">
            <span class="setting-title">Backup to Nostr</span>
            <span class="setting-sub">Encrypted on this device before it is published</span>
          </span>
          <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" />
        </button>
        <button v-if="showNostrBackup" type="button" class="setting-row" @click="openNostrRestore">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'cloud-arrow-down']" /></span>
          <span class="setting-main">
            <span class="setting-title">Restore from Nostr</span>
            <span class="setting-sub">Recover wallets from your encrypted backup</span>
          </span>
          <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" />
        </button>
      </section>
      </template>

      <template v-if="isAdvancedMode">
      <h2 class="section-title">Advanced</h2>
      <section class="card group-card" aria-label="Advanced">
<div class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'magnifying-glass']" /></span>
          <span class="setting-main">
            <span class="setting-title">Scan detect-only paths</span>
            <span class="setting-sub">Also check identity/paycode keys and later address indices when scanning for funds. Turn off to scan faster with less data; funds on those paths won't be found.</span>
          </span>
          <label class="toggle" for="scan-detect-only-toggle">
            <input id="scan-detect-only-toggle" class="toggle-input" type="checkbox" role="switch" :checked="scanDetectOnly" @change="onScanDetectOnlyToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Scan detect-only derivation paths</span>
          </label>
        </div>
              </section>

      </template>
      <h2 class="section-title">About</h2>
      <section class="card group-card" aria-label="About">
        <button type="button" class="setting-row" @click="openAboutModal">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'circle-info']" /></span>
          <span class="setting-main"><span class="setting-title">About Purze Wallet</span></span>
          <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" />
        </button>
        <a class="setting-row" href="https://github.com/purzewallet/purzewallet.github.io" target="_blank" rel="noopener noreferrer">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'cube']" /></span>
          <span class="setting-main"><span class="setting-title">Source code</span></span>
          <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" class="setting-chevron" />
        </a>
        <button
          type="button"
          class="setting-row"
          aria-label="Open BCH and CashToken donation options"
          @click="openDonationModal"
        >
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'coins']" /></span>
          <span class="setting-main">
            <span class="setting-title">Support Purze</span>
            <span class="setting-sub">Help support continued development and maintenance.</span>
          </span>
          <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" aria-hidden="true" />
        </button>
      </section>

      </template>
    </section>

    <!-- Approval banner: shown whenever WalletConnect is waiting on you and the review sheet is closed -->
    <button v-if="wcNeedsReview && !wcReviewVisible" type="button" class="approval-banner" @click="wcReviewOpen = true">
      <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
      <span>{{ wcPendingTotal }} WalletConnect request{{ wcPendingTotal === 1 ? '' : 's' }} waiting</span>
      <span class="approval-banner-cta">Review</span>
    </button>

    <button v-if="wizard.pendingCount.value > 0 && !wizardReviewVisible" type="button" class="approval-banner" @click="wizardReviewOpen = true">
      <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
      <span>{{ wizard.pendingCount.value }} WizardConnect request{{ wizard.pendingCount.value === 1 ? '' : 's' }} waiting</span>
      <span class="approval-banner-cta">Review</span>
    </button>

    <!-- ===================================================================
         BOTTOM NAV
         =================================================================== -->
    <nav class="bottom-nav" aria-label="Primary">
      <button type="button" class="nav-item" :class="{ active: activeScreen !== 'settings' }" :aria-current="activeScreen !== 'settings' ? 'page' : undefined" @click="showDashboard">
        <FontAwesomeIcon :icon="['fas', 'table-cells-large']" />
        <span>Dashboard</span>
      </button>
      <button type="button" class="nav-item" @click="openSwap()">
        <FontAwesomeIcon :icon="['fas', 'arrow-right-arrow-left']" />
        <span>Swap</span>
      </button>
      <button type="button" class="nav-item" :disabled="!activeWallet" @click="activeScreen === 'token' && detailAsset ? openSendAssetModal(detailAsset) : openSendAssetModalForBch()">
        <FontAwesomeIcon :icon="['fas', 'paper-plane']" />
        <span>Send</span>
      </button>
      <button type="button" class="nav-item" :disabled="!activeWallet" @click="activeScreen === 'token' && detailAsset ? openReceiveForAsset(detailAsset) : openReceiveModal()">
        <FontAwesomeIcon :icon="['fas', 'arrow-down']" />
        <span>Receive</span>
      </button>
      <button type="button" class="nav-item" :disabled="!activeWallet" @click="openActivitySheet">
        <FontAwesomeIcon :icon="['fas', 'list-ul']" />
        <span>Activity</span>
      </button>
    </nav>

    <!-- ===================================================================
         SHEETS
         =================================================================== -->

    <!-- Wallet list -->
    <div v-if="activeOverlayScreen === 'wallet-list'" class="sheet-overlay" @click.self="closeWalletListModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Wallets">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Wallets</h2>
            <p class="sheet-sub">Select the active wallet or manage one</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close wallet list" @click="closeWalletListModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body">
          <p v-if="wallets.length === 0" class="hint">No wallets yet.</p>

          <div v-if="wallets.length > 0" class="total-strip">
            <div class="total-strip-copy">
              <span class="total-strip-label">Total across {{ wallets.length }} wallet{{ wallets.length === 1 ? '' : 's' }}</span>
              <span class="total-strip-amount">
                {{ formatBchFromSats(grandTotalSats) }} {{ bchTicker }}
                <span v-if="grandTotalFiat !== null" class="total-strip-fiat">~{{ formatCurrency(grandTotalFiat) }}</span>
              </span>
            </div>
            <button type="button" class="mini-btn" :disabled="isLoadingWalletBalances" aria-label="Refresh wallet balances" title="Refresh wallet balances" @click="refreshWalletListFigures(true)">
              <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isLoadingWalletBalances || isLoadingWalletCauldron }" />
            </button>
          </div>

          <div v-if="wallets.length > 0 && showCauldronTab && (cauldronAllWalletsSats > 0n || isLoadingWalletCauldron)" class="cauldron-strip">
            <span class="cauldron-strip-label">
              <FontAwesomeIcon :icon="['fas', 'coins']" /> In Cauldron pools
              <span class="cauldron-strip-note">not included in the total</span>
            </span>
            <span class="cauldron-strip-amount">
              <template v-if="isLoadingWalletCauldron && cauldronAllWalletsSats === 0n">Checking...</template>
              <template v-else>
                {{ formatBchFromSats(cauldronAllWalletsSats) }} {{ bchTicker }}
                <span v-if="walletCauldronUsdText(cauldronAllWalletsSats)" class="cauldron-strip-fiat">~{{ walletCauldronUsdText(cauldronAllWalletsSats) }}</span>
              </template>
            </span>
          </div>

          <div v-if="wallets.length > 1" class="price-unit-row wallet-sort-row">
            <span class="price-unit-label">Sort by</span>
            <div class="seg" role="group" aria-label="Sort wallets">
              <button v-for="option in WALLET_SORT_OPTIONS" :key="option.id" type="button" class="seg-btn" :class="{ active: walletSortMode === option.id }" :aria-pressed="walletSortMode === option.id" @click="setWalletSortMode(option.id)">{{ option.label }}</button>
            </div>
          </div>

          <ul v-if="wallets.length > 0" class="wallet-list">
            <li v-for="wallet in sortedWallets" :key="`modal-${wallet.name}`" class="wallet-item" :class="{ 'is-active': wallet.name === activeWalletName }">
              <button type="button" class="wallet-item-main" :aria-label="`Switch to ${wallet.name}`" @click="onActiveWalletChange(wallet.name)">
                <span class="wallet-item-name">
                  {{ wallet.name }}
                  <span v-if="wallet.name === activeWalletName" class="chip chip-accent">Active</span>
                  <span class="chip">{{ wallet.type === 'hd' ? 'HD' : 'Single' }}</span>
                  <span v-if="walletHasNfts(wallet.name)" class="chip" title="This wallet has one or more NFTs">Has NFTs</span>
                </span>
                <span class="wallet-item-balance">
                  <template v-if="getWalletBalanceEntry(wallet.name).loading">Loading balance...</template>
                  <template v-else-if="getWalletBalanceEntry(wallet.name).error">Balance unavailable</template>
                  <template v-else>
                    {{ formatBchFromSats(getWalletBalanceEntry(wallet.name).sats) }} {{ bchTicker }}
                    <template v-if="walletFiatValue(getWalletBalanceEntry(wallet.name).sats) !== null">
                      · {{ formatCurrency(walletFiatValue(getWalletBalanceEntry(wallet.name).sats)) }}
                    </template>
                  </template>
                </span>
                <span v-if="showCauldronTab && getWalletCauldronEntry(wallet.name)" class="wallet-item-cauldron" :class="{ 'is-empty': !getWalletCauldronEntry(wallet.name)!.loading && getWalletCauldronEntry(wallet.name)!.sats === 0n }">
                  <FontAwesomeIcon :icon="['fas', 'coins']" />
                  <template v-if="getWalletCauldronEntry(wallet.name)!.loading && getWalletCauldronEntry(wallet.name)!.sats === 0n">Checking Cauldron...</template>
                  <template v-else-if="getWalletCauldronEntry(wallet.name)!.error && getWalletCauldronEntry(wallet.name)!.sats === 0n">Cauldron unavailable</template>
                  <template v-else-if="getWalletCauldronEntry(wallet.name)!.sats === 0n">No Cauldron liquidity</template>
                  <template v-else>
                    In Cauldron: {{ formatBchFromSats(getWalletCauldronEntry(wallet.name)!.sats) }} {{ bchTicker }}
                    <template v-if="walletCauldronUsdText(getWalletCauldronEntry(wallet.name)!.sats)"> · ~{{ walletCauldronUsdText(getWalletCauldronEntry(wallet.name)!.sats) }}</template>
                    <template v-if="getWalletCauldronEntry(wallet.name)!.poolCount > 0"> · {{ getWalletCauldronEntry(wallet.name)!.poolCount }} pool{{ getWalletCauldronEntry(wallet.name)!.poolCount === 1 ? '' : 's' }}</template>
                  </template>
                </span>
              </button>
              <button type="button" class="mini-btn" :aria-label="`Manage ${wallet.name}`" title="Manage wallet" @click="closeWalletListModal(); openWalletActionSheet(wallet.name)">
                <FontAwesomeIcon :icon="['fas', 'bars']" />
              </button>
            </li>
          </ul>
        </div>

        <button type="button" class="btn btn-primary btn-block" @click="closeWalletListModal(); openCreateImportModal()">
          <FontAwesomeIcon :icon="['fas', 'plus']" /> Add or import wallet
        </button>
      </div>
    </div>

    <!-- Notifications -->
    <div v-if="activeOverlayScreen === 'notifications'" class="sheet-overlay" @click.self="closeNotificationMenu">
      <div class="sheet" ref="notificationsModalEl" role="dialog" aria-modal="true" aria-label="Notifications">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Notifications</h2>
            <p class="sheet-sub">Recent alerts and settings</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close notifications" @click="closeNotificationMenu">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body">
          <div class="tabs tabs-inline" role="tablist" aria-label="Notification sections">
            <button type="button" role="tab" class="tab" :class="{ active: notificationPanelView === 'list' }" :aria-selected="notificationPanelView === 'list'" @click="setNotificationPanelView('list')">List</button>
            <button v-if="isAdvancedMode" type="button" role="tab" class="tab" :class="{ active: notificationPanelView === 'settings' }" :aria-selected="notificationPanelView === 'settings'" @click="setNotificationPanelView('settings')">Settings</button>
          </div>

          <template v-if="notificationPanelView === 'list'">
            <div class="notif-controls">
              <div class="seg notif-filter" role="group" aria-label="Filter notifications">
                <button type="button" class="seg-btn notif-filter-btn" :class="{ active: notificationListFilter === 'unread' }" :aria-pressed="notificationListFilter === 'unread'" aria-label="Show unread notifications" title="Show unread notifications" @click="notificationListFilter = 'unread'">
                  <FontAwesomeIcon :icon="['fas', 'bell']" aria-hidden="true" /> Unread
                </button>
                <button type="button" class="seg-btn notif-filter-btn" :class="{ active: notificationListFilter === 'all' }" :aria-pressed="notificationListFilter === 'all'" aria-label="Show all notifications" title="Show all notifications" @click="notificationListFilter = 'all'">
                  <FontAwesomeIcon :icon="['fas', 'list-ul']" aria-hidden="true" /> All
                </button>
              </div>
              <button v-if="notificationCount > 0" type="button" class="link-btn" @click="markAllNotificationsRead">Mark all as read</button>
            </div>

            <p v-if="filteredNotificationEvents.length === 0" class="hint notif-empty">
              {{ hasEnabledNotificationTypes ? 'No notifications.' : 'All notification types are turned off.' }}
            </p>

            <ul v-else class="notif-list">
              <li v-for="item in displayedNotifications" :key="item.id">
                <button type="button" class="notif-item" :class="{ 'is-unread': !item.read }" :title="item.message" @click="handleNotificationClick(item)">
                  <span class="notif-avatar" aria-hidden="true"><FontAwesomeIcon :icon="['fas', item.icon]" /></span>
                  <span class="notif-content">
                    <span class="notif-heading">
                      <span class="notif-title">{{ item.label }}</span>
                      <span class="notif-meta">{{ formatNotificationTime(item.createdAt) }}</span>
                    </span>
                    <span class="notif-message">{{ item.message }}</span>
                  </span>
                  <span class="notif-dot" :class="{ 'is-read': item.read }" aria-hidden="true"></span>
                </button>
              </li>
            </ul>

            <div class="pager">
              <button type="button" class="btn btn-small btn-ghost" :disabled="notificationPage <= 1" @click="notificationPage = Math.max(1, notificationPage - 1)">Prev</button>
              <span class="hint">{{ displayedNotifications.length }} of {{ filteredNotificationEvents.length }} · page {{ notificationPage }}/{{ notificationTotalPages }}</span>
              <button type="button" class="btn btn-small btn-ghost" :disabled="notificationPage >= notificationTotalPages" @click="notificationPage = Math.min(notificationTotalPages, notificationPage + 1)">Next</button>
            </div>
          </template>

          <template v-else>
            <p class="hint">Choose which alerts appear in the bell list.</p>
            <div v-for="item in allNotificationItems" :key="`notif-setting-${item.id}`" class="setting-row is-static">
              <span class="setting-icon"><FontAwesomeIcon :icon="['fas', item.icon]" /></span>
              <span class="setting-main"><span class="setting-title">{{ item.label }}</span></span>
              <label class="toggle" :for="`notif-toggle-${item.id}`">
                <input :id="`notif-toggle-${item.id}`" class="toggle-input" type="checkbox" role="switch" :checked="notificationSettings[item.settingKey]" @change="onNotificationSettingToggle(item.settingKey, $event)" />
                <span class="toggle-track" aria-hidden="true"></span>
                <span class="sr-only">{{ item.label }}</span>
              </label>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- Orders & grids: pick any Cauldron token -->
    <SwapSheet
      v-if="activeOverlayScreen === 'swap' && swapWallet"
      :key="`swap-${activeWalletName}`"
      :wallet="swapWallet"
      :wallet-address="walletAddress"
      :bch-balance-sats="bchBalance"
      :bch-usd-rate="bchUsdRate"
      :tokens="swapTokens"
      :initial-category="swapInitialCategory"
      :indexer-url="CAULDRON_INDEXER_URL"
      :resolve-token="resolveSwapToken"
      :tx-url="(txid: string) => explorerTxUrl(explorerId, customExplorer, txid)"
      :can-broadcast="canBroadcastSwap"
      @close="closeSwap"
      @refresh-rate="refreshSwapRate"
      @done="onSwapDone"
    />

    <div v-if="activeOverlayScreen === 'orders-picker'" class="sheet-overlay" @click.self="closeOrdersPicker">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Choose a token for orders and grids">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Orders &amp; grids</h2>
            <p class="sheet-sub">Pick any token listed on Cauldron</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close token picker" @click="closeOrdersPicker">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body">
          <div class="field">
            <label for="orders-picker-search">Search tokens</label>
            <input id="orders-picker-search" v-model="ordersPickerQuery" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Name, symbol or token ID" @input="onOrdersPickerInput" />
          </div>

          <template v-if="!ordersPickerQueryNormalized">
            <div class="picker-chips" role="tablist" aria-label="Filter tokens">
              <button v-for="filter in ORDERS_PICKER_FILTERS" :key="filter.id" type="button" role="tab" class="picker-chip" :class="{ active: ordersPickerFilter === filter.id }" :aria-selected="ordersPickerFilter === filter.id" @click="ordersPickerFilter = filter.id">{{ filter.label }}</button>
            </div>
            <p class="picker-chip-hint">{{ ordersPickerActiveFilter.hint }}</p>
            <p v-if="ordersPickerError" class="hint" role="alert">
              {{ ordersPickerError }}
              <button type="button" class="link-btn" @click="loadOrdersPickerTokens">Retry</button>
            </p>
            <p v-else-if="ordersPickerFilterRows.length === 0" class="hint" role="status">{{ ordersPickerFilterEmptyText }}</p>
            <ul v-else class="manage-list">
              <li v-for="asset in ordersPickerFilterRows" :key="`picker-${ordersPickerFilter}-${asset.key}`" class="manage-row">
                <button type="button" class="manage-row-main" :disabled="!!ordersPickerPreparing" :aria-label="`${ordersPickerFilterPrefersGrid ? 'Start a grid for' : 'Orders and grids for'} ${asset.displayName}`" @click="selectOrdersPickerToken(asset, ordersPickerFilterPrefersGrid)">
                  <AssetIcon :uri="asset.iconUri" :alt="`${asset.displayName} icon`" :visible="isAssetIconVisible(asset)" @icon-error="onAssetIconError($event, asset.key, asset.iconUri)" />
                  <span class="asset-main">
                    <span class="asset-name">{{ asset.displayName }}</span>
                    <span class="asset-sub">{{ ordersPickerRowSub(asset) }}</span>
                    <span v-if="ordersPickerTvlText(asset.category)" class="asset-sub">{{ ordersPickerTvlText(asset.category) }}</span>
                  </span>
                  <span v-if="ordersPickerPriceText(asset.category)" class="asset-side">
                    <span class="asset-amount">{{ ordersPickerPriceText(asset.category) }}</span>
                    <span v-if="ordersPickerChange(asset.category)" class="asset-side-sub delta" :class="ordersPickerChange(asset.category)?.tone">{{ ordersPickerChange(asset.category)?.text }}</span>
                  </span>
                  <span v-if="ordersPickerRunningCount(asset.category)" class="action-badge" :aria-label="`${ordersPickerRunningCount(asset.category)} running`">{{ ordersPickerRunningCount(asset.category) }}</span>
                </button>
              </li>
            </ul>
            <p v-if="ordersPickerFilterPrefersGrid && ordersPickerFilterRows.length" class="hint">Tap a token to start an Auto Spot Grid. Rankings are not advice: big moves can reverse, and grids can lose money in a strong trend.</p>
          </template>

          <template v-else>
          <template v-if="ordersPickerWalletRows.length">
            <h3 class="section-heading">In your wallet</h3>
            <ul class="manage-list">
              <li v-for="asset in ordersPickerWalletRows" :key="`picker-held-${asset.key}`" class="manage-row">
                <button type="button" class="manage-row-main" :disabled="!!ordersPickerPreparing" :aria-label="`Orders and grids for ${asset.displayName}`" @click="selectOrdersPickerToken(asset)">
                  <AssetIcon :uri="asset.iconUri" :alt="`${asset.displayName} icon`" :visible="isAssetIconVisible(asset)" @icon-error="onAssetIconError($event, asset.key, asset.iconUri)" />
                  <span class="asset-main">
                    <span class="asset-name">{{ asset.displayName }}</span>
                    <span class="asset-sub">{{ tokenTicker(asset) }} · {{ assetAmountLabel(asset) }}</span>
                    <span v-if="ordersPickerTvlText(asset.category)" class="asset-sub">{{ ordersPickerTvlText(asset.category) }}</span>
                  </span>
                  <span v-if="ordersPickerPriceText(asset.category)" class="asset-side">
                    <span class="asset-amount">{{ ordersPickerPriceText(asset.category) }}</span>
                    <span v-if="ordersPickerChange(asset.category)" class="asset-side-sub delta" :class="ordersPickerChange(asset.category)?.tone">{{ ordersPickerChange(asset.category)?.text }}</span>
                  </span>
                  <span v-if="ordersPickerRunningCount(asset.category)" class="action-badge" :aria-label="`${ordersPickerRunningCount(asset.category)} running`">{{ ordersPickerRunningCount(asset.category) }}</span>
                </button>
              </li>
            </ul>
          </template>

          <h3 class="section-heading">On Cauldron</h3>
          <p v-if="isLoadingOrdersPicker && ordersPickerMarketRows.length === 0" class="hint" role="status">Loading Cauldron tokens…</p>
          <p v-else-if="ordersPickerError" class="hint" role="alert">
            {{ ordersPickerError }}
            <button type="button" class="link-btn" @click="loadOrdersPickerTokens">Retry</button>
          </p>
          <p v-else-if="ordersPickerMarketRows.length === 0" class="hint">{{ isCauldronTokenId(ordersPickerQuery) ? 'No Cauldron market found for this token ID.' : ordersPickerWalletRows.length ? 'No other Cauldron tokens match.' : 'No Cauldron tokens match.' }}</p>
          <ul v-else class="manage-list">
            <li v-for="asset in ordersPickerMarketRows" :key="`picker-market-${asset.key}`" class="manage-row">
              <button type="button" class="manage-row-main" :disabled="!!ordersPickerPreparing" :aria-label="`Orders and grids for ${asset.displayName}`" @click="selectOrdersPickerToken(asset)">
                <AssetIcon :uri="asset.iconUri" :alt="`${asset.displayName} icon`" :visible="isAssetIconVisible(asset)" @icon-error="onAssetIconError($event, asset.key, asset.iconUri)" />
                <span class="asset-main">
                  <span class="asset-name">{{ asset.displayName }}</span>
                  <span class="asset-sub">{{ ordersPickerPreparing === asset.category ? 'Checking token details…' : (asset.symbol || `${asset.category?.slice(0, 8)}…`) }}</span>
                  <span v-if="ordersPickerTvlText(asset.category)" class="asset-sub">{{ ordersPickerTvlText(asset.category) }}</span>
                </span>
                <span v-if="ordersPickerPriceText(asset.category)" class="asset-side">
                  <span class="asset-amount">{{ ordersPickerPriceText(asset.category) }}</span>
                  <span v-if="ordersPickerChange(asset.category)" class="asset-side-sub delta" :class="ordersPickerChange(asset.category)?.tone">{{ ordersPickerChange(asset.category)?.text }}</span>
                </span>
                <span v-if="ordersPickerRunningCount(asset.category)" class="action-badge" :aria-label="`${ordersPickerRunningCount(asset.category)} running`">{{ ordersPickerRunningCount(asset.category) }}</span>
              </button>
            </li>
          </ul>
          </template>

          <p class="hint">Paste a token ID above to find any token with a Cauldron market. Listed tokens are not vetted by Purze. Check the token ID on Cauldron before trading anything unfamiliar.</p>
        </div>
      </div>
    </div>

    <!-- All assets (favorite / hide / send) -->
    <div v-if="activeOverlayScreen === 'token-list'" class="sheet-overlay" @click.self="closeTokenListModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="All assets">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">All assets</h2>
            <p class="sheet-sub">Favorite, hide or send from here</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close asset list" @click="closeTokenListModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body">
          <p v-if="assetItems.length === 0" class="hint">No assets found.</p>

          <ul v-else class="manage-list">
            <li v-for="asset in assetItems" :key="`all-${asset.key}`" class="manage-row">
              <button type="button" class="manage-row-main" :aria-label="`Open ${asset.displayName} details`" @click="openAssetScreen(asset)">
                <AssetIcon :uri="asset.iconUri" :alt="`${asset.displayName} icon`" :visible="isAssetIconVisible(asset)" @icon-error="onAssetIconError($event, asset.key, asset.iconUri)" />
                <span class="asset-main">
                  <span class="asset-name">
                    <FontAwesomeIcon v-if="asset.kind === 'token' && asset.category && isTokenCategoryFavorite(asset.category)" :icon="['fas', 'star']" class="asset-star" aria-label="Favorite" />
                    {{ asset.displayName }}
                  </span>
                  <span class="asset-sub">{{ assetAmountLabel(asset) }}</span>
                </span>
              </button>
              <div class="manage-row-actions">
                <button
                  v-if="asset.kind === 'token' && asset.category"
                  type="button"
                  class="mini-btn"
                  :class="{ 'is-on': isTokenCategoryFavorite(asset.category) }"
                  :aria-pressed="isTokenCategoryFavorite(asset.category)"
                  :aria-label="isTokenCategoryFavorite(asset.category) ? `Remove ${asset.displayName} from favorites` : `Add ${asset.displayName} to favorites`"
                  @click="toggleFavoriteToken(asset.category)"
                >
                  <FontAwesomeIcon :icon="['fas', 'star']" />
                </button>
                <button v-if="asset.kind === 'token' && asset.category" type="button" class="mini-btn" :aria-label="`Copy token ID for ${asset.displayName}`" @click="copyTokenId(asset.category)">
                  <FontAwesomeIcon :icon="['fas', copiedTokenId === asset.category ? 'check' : 'copy']" />
                </button>
                <button v-if="asset.kind === 'token' && asset.category" type="button" class="mini-btn" :aria-label="`Hide ${asset.displayName}`" @click="hideToken(asset.category)">
                  <FontAwesomeIcon :icon="['fas', 'eye-slash']" />
                </button>
                <button type="button" class="mini-btn" :disabled="!asset.canSend" :aria-label="`Send ${asset.displayName}`" @click="openSendAssetModal(asset)">
                  <FontAwesomeIcon :icon="['fas', 'paper-plane']" />
                </button>
              </div>
            </li>
          </ul>

          <div v-if="hiddenTokenCount > 0" class="hidden-panel">
            <div class="hidden-panel-head">
              <strong><FontAwesomeIcon :icon="['fas', 'eye-slash']" /> Hidden tokens ({{ hiddenTokenCount }})</strong>
              <button type="button" class="link-btn" :aria-expanded="showHiddenTokensInModal" @click="toggleShowHiddenTokensInModal">
                {{ showHiddenTokensInModal ? 'Hide list' : 'Show list' }}
              </button>
            </div>
            <ul v-if="showHiddenTokensInModal" class="manage-list">
              <li v-for="asset in hiddenAssetItems" :key="`hidden-${asset.key}`" class="manage-row">
                <button type="button" class="manage-row-main" :aria-label="`Open ${asset.displayName} details`" @click="openAssetScreen(asset)">
                  <AssetIcon :uri="asset.iconUri" :alt="`${asset.displayName} icon`" :visible="isAssetIconVisible(asset)" @icon-error="onAssetIconError($event, asset.key, asset.iconUri)" />
                  <span class="asset-main">
                    <span class="asset-name">{{ asset.displayName }}</span>
                    <span class="asset-sub">{{ assetAmountLabel(asset) }}</span>
                  </span>
                </button>
                <div class="manage-row-actions">
                  <button v-if="asset.category" type="button" class="mini-btn" :aria-label="`Show ${asset.displayName} again`" @click="unhideToken(asset.category)">
                    <FontAwesomeIcon :icon="['fas', 'eye']" />
                  </button>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>

    <!-- Fund allocation -->
    <div v-if="activeOverlayScreen === 'allocation-chart'" class="sheet-overlay" @click.self="closeAllocationChartModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Fund allocation">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Fund allocation</h2>
            <p class="sheet-sub">{{ activeWalletName || 'Active wallet' }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close fund allocation" @click="closeAllocationChartModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body">
          <p v-if="!activeWallet" class="hint">Select a wallet to see its fund allocation.</p>
          <WalletAllocationChart v-else :wallet-name="activeWalletName || 'this wallet'" :entries="walletAllocationEntries" :value-weighted="walletAllocationUsesValueWeighting" />
        </div>
      </div>
    </div>

    <!-- Token explorer (embedded) -->
    <div v-if="tokenDetailOpen" class="sheet-overlay sheet-overlay-high" @click.self="closeTokenDetail">
      <div class="sheet sheet-tall" role="dialog" aria-modal="true" aria-label="Token explorer">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">{{ tokenDetailAsset?.displayName || 'Token explorer' }}</h2>
            <p class="sheet-sub">From tokenexplorer.cash</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close token explorer" @click="closeTokenDetail">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body sheet-body-flush">
          <p v-if="tokenDetailLoading" class="hint">Loading token detail...</p>
          <p v-else-if="tokenDetailError" class="hint">{{ tokenDetailError }}</p>
          <iframe
            v-if="tokenDetailIframeSrc"
            :src="tokenDetailIframeSrc"
            class="explorer-frame"
            title="Token explorer detail"
            referrerpolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-popups"
          ></iframe>
          <p v-if="tokenDetailUrl" class="hint">
            If the detail doesn't load,
            <a :href="tokenDetailUrl" target="_blank" rel="noopener noreferrer">open it in a new tab</a>.
          </p>
        </div>
      </div>
    </div>

    <!-- Limit orders -->
    <div v-if="activeOverlayScreen === 'limit-order'" class="sheet-overlay sheet-overlay-high">
      <div class="sheet sheet-fixed" role="dialog" aria-modal="true" aria-label="Limit orders and Auto Spot Grids">
        <div class="sheet-head">
          <div class="sheet-head-main">
            <AssetIcon v-if="limitOrderAsset" size="sm" :uri="limitOrderAsset.iconUri" :alt="`${limitOrderAsset.displayName} icon`" :visible="isAssetIconVisible(limitOrderAsset)" @icon-error="onAssetIconError($event, limitOrderAsset.key, limitOrderAsset.iconUri)" />
            <div>
              <h2 class="sheet-title">Limit orders &amp; grids</h2>
              <p class="sheet-sub">{{ limitOrderAsset?.symbol ? `${limitOrderAsset.symbol} · ` : '' }}{{ limitOrderAsset?.displayName || 'CashToken' }} · {{ activeWalletName || 'Active wallet' }}</p>
            </div>
          </div>
          <button type="button" class="sheet-close" aria-label="Close limit orders and grids" @click="closeLimitOrder">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="trade-status-strip" title="Purze checks every 15 seconds while this tab is open in the foreground.">
          <span class="trade-status-text" :class="{ 'limit-order-error': limitOrderMonitor?.tone === 'warn' }" aria-live="polite"><FontAwesomeIcon :icon="['fas', 'tower-broadcast']" class="trade-status-icon" /> {{ limitOrderMonitor ? limitOrderMonitor.text : 'Nothing is being monitored' }}</span>
          <label v-if="wakeLockSupported" class="trade-awake" title="Stops the phone from sleeping so orders keep being checked. Uses more battery.">
            <span><FontAwesomeIcon :icon="['fas', 'mobile-screen']" /> Keep awake{{ wakeLockActive ? ' · on' : '' }}</span>
            <span class="toggle">
              <input class="toggle-input" type="checkbox" role="switch" aria-label="Keep the screen awake while orders are monitored" :checked="wakeLockEnabled" @change="setWakeLockEnabled(($event.target as HTMLInputElement).checked)" />
              <span class="toggle-track" aria-hidden="true"></span>
            </span>
          </label>
          <span v-else class="trade-status-text">Keep Purze open and the phone unlocked.</span>
        </div>

        <div class="tabs tabs-inline tabs-compact" role="tablist" aria-label="Limit orders and grids">
          <button type="button" role="tab" class="tab" :class="{ active: tradeSheetTab === 'create' }" :aria-selected="tradeSheetTab === 'create'" @click="tradeSheetTab = 'create'"><FontAwesomeIcon :icon="['fas', 'plus']" class="tab-icon" />Create</button>
          <button type="button" role="tab" class="tab" :class="{ active: tradeSheetTab === 'running' }" :aria-selected="tradeSheetTab === 'running'" @click="tradeSheetTab = 'running'"><FontAwesomeIcon :icon="['fas', 'bolt']" class="tab-icon" />Running<span v-if="tradeRunningCount" class="tab-count">{{ tradeRunningCount }}</span></button>
          <button type="button" role="tab" class="tab" :class="{ active: tradeSheetTab === 'history' }" :aria-selected="tradeSheetTab === 'history'" @click="tradeSheetTab = 'history'"><FontAwesomeIcon :icon="['fas', 'clock-rotate-left']" class="tab-icon" />History<span v-if="tradeHistoryCount" class="tab-count">{{ tradeHistoryCount }}</span></button>
        </div>

        <div class="sheet-body">
          <PriceDisplayBar v-if="tradeSheetTab !== 'create'" :unit="orderPriceUnit" :decimals="orderPriceDecimals" @update:unit="setOrderPriceUnit" @update:decimals="setOrderPriceDecimals" />
          <HistoryClearBar v-if="tradeSheetTab === 'history'" :cancelled="tradeHistoryCounts.cancelled" :finished="tradeHistoryCounts.finished" @clear="clearSheetHistory" />
          <template v-if="tradeSheetTab === 'create'">
          <button v-if="tradeRunningCount" type="button" class="trade-running-banner" @click="tradeSheetTab = 'running'">
            <span><FontAwesomeIcon :icon="['fas', 'bolt']" /> {{ tradeRunningCount }} running on this token</span>
            <span>View <FontAwesomeIcon :icon="['fas', 'chevron-right']" /></span>
          </button>

          <div class="limit-order-side-picker" role="group" aria-label="What to create">
            <button type="button" class="limit-order-side-btn" :class="{ active: !autoSpotGridEnabled }" @click="autoSpotGridEnabled = false"><FontAwesomeIcon :icon="['fas', 'bullseye']" />Limit order</button>
            <button type="button" class="limit-order-side-btn" :class="{ active: autoSpotGridEnabled }" @click="autoSpotGridEnabled = true"><FontAwesomeIcon :icon="['fas', 'table-cells-large']" />Auto Spot Grid</button>
          </div>
          <p v-if="autoSpotGridEnabled" class="hint">Trades a linear USD price grid with balanced starting inventory: buys on dips, sells on rises.</p>
          <p v-else class="hint">Buys when the price falls to your limit, or sells when it rises to it. Executes immediately if the market is already past your limit.</p>

          <div class="limit-order-market-reference" aria-live="polite">
            <div class="limit-order-market-reference-head">
              <span class="field-label"><FontAwesomeIcon :icon="['fas', 'tag']" /> Cauldron spot price</span>
              <button
                type="button"
                class="mini-btn limit-order-reference-refresh"
                :disabled="isLoadingLimitOrderReference"
                :aria-label="isLoadingLimitOrderReference ? 'Refreshing token reference price' : 'Refresh token reference price'"
                :title="isLoadingLimitOrderReference ? 'Refreshing token reference price' : 'Refresh token reference price'"
                :aria-busy="isLoadingLimitOrderReference ? 'true' : 'false'"
                @click="refreshLimitOrderReferencePrice"
              >
                <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isLoadingLimitOrderReference }" />
              </button>
            </div>
            <template v-if="limitOrderMarketPriceBchScaled !== null">
              <p class="limit-order-market-reference-price">
                <template v-if="limitOrderMarketPriceUsd !== null">{{ formatLimitOrderUsdPrice(limitOrderMarketPriceUsd) }} · </template>{{ compactDecimalText(limitOrderCurrentPriceInput) }} BCH per {{ limitOrderAsset?.symbol || limitOrderAsset?.displayName || 'token' }}
              </p>
              <p class="limit-order-reference-updated">
                <template v-if="limitOrderBchUsdRate !== null">1 BCH ≈ {{ formatLimitOrderUsdPrice(limitOrderBchUsdRate) }} · </template><template v-else>BCH/USD unavailable · </template><template v-if="limitOrderReferenceUpdatedAt !== null">updated {{ formatLimitOrderReferenceTime(limitOrderReferenceUpdatedAt) }}</template>
              </p>
            </template>
            <p v-else-if="isLoadingLimitOrderReference" class="hint">Loading current token and BCH/USD prices...</p>
            <p v-else class="hint">Current token price is unavailable.</p>
            <p v-if="limitOrderReferenceError" class="hint">{{ limitOrderReferenceError }}</p>
          </div>

          <template v-if="autoSpotGridEnabled">
              <div class="limit-order-grid-defaults">
                <p class="hint">Examples, not advice: ±15% range, 10 intervals, 10% take profit, 5% stop loss.</p>
                <button
                  type="button"
                  class="mini-btn"
                  :disabled="limitOrderMarketPriceUsd === null"
                  title="Reload suggested grid settings from the current reference price"
                  @click="loadSuggestedAutoSpotGridSettings(true)"
                >
                  Load suggested
                </button>
              </div>
              <div class="limit-order-grid-range">
                <div class="field">
                  <label for="auto-grid-low-price">Lowest price (USD per token)</label>
                  <input id="auto-grid-low-price" v-model="autoSpotGridLowUsd" inputmode="decimal" autocomplete="off" placeholder="USD per token" />
                </div>
                <div class="field">
                  <label for="auto-grid-high-price">Highest price (USD per token)</label>
                  <input id="auto-grid-high-price" v-model="autoSpotGridHighUsd" inputmode="decimal" autocomplete="off" placeholder="USD per token" />
                </div>
              </div>

              <div class="field">
                <label for="auto-grid-quantity">Grid quantity (price intervals, 2-100)</label>
                <input id="auto-grid-quantity" v-model="autoSpotGridQuantity" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="2-100" />
              </div>

              <div class="field">
                <label for="auto-grid-investment">Investment amount (USD)</label>
                <input
                  id="auto-grid-investment"
                  v-model="autoSpotGridInvestmentUsd"
                  inputmode="decimal"
                  autocomplete="off"
                  :placeholder="autoSpotGridAvailableUsdCents === null ? 'Your amount' : `Max $${formatFixedDecimal(autoSpotGridAvailableUsdCents, 2)}`"
                />
                <div class="auto-grid-availability" aria-live="polite">
                  <p v-if="isLoadingAutoSpotGridAvailability" class="hint">Checking spendable BCH…</p>
                  <p v-else-if="autoSpotGridAvailabilityError" class="hint limit-order-error">{{ autoSpotGridAvailabilityError }}</p>
                  <p v-else-if="autoSpotGridSpendableBchSats !== null" class="hint">
                    Available after existing order reserves and a {{ formatBchFromSats(AUTO_GRID_INITIAL_FEE_BUFFER_SATS) }} BCH miner-fee buffer:
                    {{ formatBchFromSats(autoSpotGridSpendableBchSats) }} BCH (≈ ${{ formatFixedDecimal(autoSpotGridAvailableUsdCents ?? 0n, 2) }}).
                  </p>
                  <div class="auto-grid-investment-percentages" aria-label="Investment percentages of available BCH">
                    <span class="hint">Use available:</span>
                    <button
                      v-for="percentage in [25, 50, 75, 100]"
                      :key="percentage"
                      type="button"
                      class="mini-btn"
                      :disabled="isLoadingAutoSpotGridAvailability"
                      @click="useAutoSpotGridInvestmentPercent(percentage)"
                    >{{ percentage === 100 ? 'Max' : `${percentage}%` }}</button>
                  </div>
                </div>
                <p v-if="autoSpotGridInvestmentSatsPreview !== null" class="hint">
                  ≈ {{ formatBchFromSats(autoSpotGridInvestmentSatsPreview) }} BCH total. Half buys initial token inventory; half funds grid buys.
                </p>
              </div>

              <div class="limit-order-grid-range">
                <div class="field">
                  <label for="auto-grid-take-profit">Take profit (% strategy P&amp;L)</label>
                  <input id="auto-grid-take-profit" v-model="autoSpotGridTakeProfitPercent" inputmode="decimal" autocomplete="off" placeholder="10" />
                </div>
                <div class="field">
                  <label for="auto-grid-stop-loss">Stop loss (% strategy P&amp;L)</label>
                  <input id="auto-grid-stop-loss" v-model="autoSpotGridStopLossPercent" inputmode="decimal" autocomplete="off" placeholder="5" />
                </div>
            </div>

              <p class="hint">Levels are evenly spaced in USD. The initial token buy is limited to 2% above the current Cauldron reference; grid sells and profit/loss liquidation use strategy-acquired tokens only. P&amp;L excludes miner fees, which are paid separately. Funds are not locked.</p>

              <div v-if="autoSpotGridPlanSummary" class="limit-order-market-reference" aria-live="polite">
                <span class="field-label">What happens when you start</span>
                <p v-if="autoSpotGridPlanSummary.rangeState !== 'inside'" class="hint limit-order-error">
                  The current price is {{ autoSpotGridPlanSummary.rangeState === 'below' ? 'below' : 'above' }} your range. The grid can only start with the price inside it.
                </p>
                <p class="hint">Grid: {{ autoSpotGridQuantity }} intervals about {{ autoSpotGridPlanSummary.step }} apart. {{ autoSpotGridPlanSummary.buyLevels }} buy level{{ autoSpotGridPlanSummary.buyLevels === 1 ? '' : 's' }} below the current price, {{ autoSpotGridPlanSummary.sellLevels }} sell level{{ autoSpotGridPlanSummary.sellLevels === 1 ? '' : 's' }} above it.</p>
                <p class="hint"><strong>Right away:</strong> about ${{ autoSpotGridPlanSummary.initialUsd }} ({{ autoSpotGridPlanSummary.initialBch }} BCH) buys tokens at up to 2% above the current price.</p>
                <p class="hint"><strong>Held as BCH:</strong> ${{ autoSpotGridPlanSummary.reserveUsd }}, used for grid buys of about ${{ autoSpotGridPlanSummary.perLevelUsd }} each when the price falls to a buy level.</p>
                <p class="hint"><strong>Exit:</strong> at about +${{ autoSpotGridPlanSummary.takeProfitUsd }} profit or −${{ autoSpotGridPlanSummary.stopLossUsd }} loss, the grid sells all grid-held tokens and ends permanently.</p>
              </div>

              <details class="consent-details">
                <summary><FontAwesomeIcon :icon="['fas', 'shield-halved']" /> Authorization details</summary>
                <p class="hint">I authorize automatic token buys and sells, including selling grid-held tokens when take profit or stop loss triggers, or when I choose to sell on stopping a running grid. The initial buy may be priced up to 2% above the current Cauldron reference (capped by the grid's high price); liquidation quotes may be up to 2% below the current reference. Miner fees are separate. The wallet must remain unlocked and Purze must stay open in the foreground.</p>
              </details>

              <div class="trade-sticky-footer">
                <label class="limit-order-consent">
                  <input v-model="autoSpotGridConsent" type="checkbox" />
                  <span>I authorize Purze to buy and sell automatically for this grid, including exit sells.</span>
                </label>
                <p v-if="autoSpotGridFormError" class="hint limit-order-error">{{ autoSpotGridFormError }}</p>
                <button type="button" class="btn btn-primary btn-block" :disabled="isCreatingAutoSpotGrid || !autoSpotGridConsent" @click="createAutoSpotGrid">
                  {{ isCreatingAutoSpotGrid ? 'Checking price and balance...' : 'Start Auto Spot Grid' }}
                </button>
              </div>
          </template>

          <template v-else>
              <div class="field">
                <span class="field-label">Direction</span>
                <div class="limit-order-side-picker" role="group" aria-label="Order direction">
                  <button type="button" class="limit-order-side-btn" :class="{ active: limitOrderSide === 'buy' }" @click="limitOrderSide = 'buy'"><FontAwesomeIcon :icon="['fas', 'arrow-trend-down']" />Buy token</button>
                  <button type="button" class="limit-order-side-btn" :class="{ active: limitOrderSide === 'sell' }" @click="limitOrderSide = 'sell'"><FontAwesomeIcon :icon="['fas', 'arrow-trend-up']" />Sell token</button>
                </div>
              </div>

              <div class="field">
                <label for="limit-order-token-amount">Token amount{{ limitOrderAsset ? ` (${limitOrderAsset.decimals ?? 0} decimals)` : '' }}</label>
                <input id="limit-order-token-amount" v-model="limitOrderAmount" inputmode="decimal" autocomplete="off" placeholder="1.0" />
                <p v-if="limitOrderSide === 'sell' && limitOrderAsset" class="hint">
                  Current balance: {{ formatTokenAmount(limitOrderAsset.fungibleAmount ?? 0n, limitOrderAsset.decimals ?? 0) }}{{ limitOrderAsset.symbol ? ` ${limitOrderAsset.symbol}` : '' }}
                </p>
              </div>

              <div class="field">
                <div class="price-unit-row price-unit-row-field">
                  <label :for="limitOrderPriceInUsd ? 'limit-order-price-usd' : 'limit-order-price'">Limit price ({{ limitOrderPriceInUsd ? 'USD' : 'BCH' }} per whole token)</label>
                  <div class="seg price-unit-seg" role="group" aria-label="Enter price in">
                    <button type="button" class="seg-btn" :class="{ active: orderPriceUnit === 'usd' }" :aria-pressed="orderPriceUnit === 'usd'" :disabled="limitOrderBchUsdRate === null" @click="setOrderPriceUnit('usd')">USD</button>
                    <button type="button" class="seg-btn" :class="{ active: orderPriceUnit === 'bch' }" :aria-pressed="orderPriceUnit === 'bch'" @click="setOrderPriceUnit('bch')">BCH</button>
                  </div>
                </div>
                <input v-if="limitOrderPriceInUsd" id="limit-order-price-usd" v-model="limitOrderPriceUsd" inputmode="decimal" autocomplete="off" :placeholder="limitOrderMarketPriceUsd !== null ? formatCompactUsdPrice(limitOrderMarketPriceUsd).slice(1) : 'USD per token'" @input="onLimitOrderUsdInput" />
                <input v-else id="limit-order-price" v-model="limitOrderPriceBch" inputmode="decimal" autocomplete="off" :placeholder="limitOrderCurrentPriceInput || '0.0001'" @input="limitOrderPriceUsd = ''" />
                <p v-if="limitOrderPriceEquivalent" class="hint">{{ limitOrderPriceEquivalent }}</p>
                <div v-if="limitOrderMarketPriceBchScaled !== null" class="auto-grid-investment-percentages" aria-label="Set limit relative to market price">
                  <span class="hint">{{ limitOrderSide === 'buy' ? 'Wait for a drop:' : 'Wait for a rise:' }}</span>
                  <button v-for="percent in [1, 5, 10]" :key="percent" type="button" class="mini-btn" @click="setLimitPriceFromMarketOffset(percent)">
                    {{ limitOrderSide === 'buy' ? '−' : '+' }}{{ percent }}%
                  </button>
                </div>
                <p v-if="limitOrderVerdict" class="hint" :class="{ 'limit-order-error': limitOrderVerdict.immediate }" aria-live="polite">{{ limitOrderVerdict.text }}</p>
                <p v-if="limitOrderPrecisionWarning" class="hint">{{ limitOrderPrecisionWarning }}</p>
                <p v-if="limitOrderSide === 'buy' && limitOrderMaxSpendPreview !== null" class="hint">
                  Maximum Cauldron spend at this limit: {{ formatBchFromSats(limitOrderMaxSpendPreview) }} BCH
                </p>
                <div class="limit-order-item-actions">
                  <button v-if="limitOrderCurrentPriceInput" type="button" class="mini-btn limit-order-use-market-price" @click="useCurrentLimitOrderPrice">
                    Set to market price (executes now)
                  </button>
                  <button type="button" class="mini-btn" :disabled="isQuotingLimitOrder || !limitOrderAmount.trim()" @click="previewLimitOrderFill">
                    {{ isQuotingLimitOrder ? 'Getting quote…' : 'Check expected fill price' }}
                  </button>
                </div>
                <p v-if="limitOrderQuoteText" class="hint" aria-live="polite">{{ limitOrderQuoteText }}</p>
              </div>

              <p class="hint">The full amount must be available at or better than your limit; partial fills are not submitted. Miner fees are paid separately in BCH. Funds are not locked, so keep them in this wallet.</p>

              <details class="consent-details">
                <summary><FontAwesomeIcon :icon="['fas', 'shield-halved']" /> Authorization details</summary>
                <p class="hint">I authorize Purze to automatically build and broadcast this trade without another confirmation when the limit is reached. The wallet must remain unlocked and Purze must stay open in the foreground.</p>
              </details>

              <div class="trade-sticky-footer">
                <label class="limit-order-consent">
                  <input v-model="limitOrderConsent" type="checkbox" />
                  <span>I authorize Purze to broadcast this trade automatically when the limit is reached.</span>
                </label>
                <p v-if="limitOrderFormError" class="hint limit-order-error">{{ limitOrderFormError }}</p>
                <button type="button" class="btn btn-primary btn-block" :disabled="isCreatingLimitOrder || !limitOrderConsent" @click="createLimitOrder">
                  {{ isCreatingLimitOrder ? 'Checking balance...' : 'Create auto-executing order' }}
                </button>
              </div>
          </template>
          </template>

          <p v-if="tradeSheetTab !== 'create' && !tradeSheetGrids.length && !tradeSheetOrders.length" class="trade-empty">
            <span><FontAwesomeIcon :icon="['fas', 'box-open']" /> {{ tradeSheetTab === 'running' ? 'Nothing is running for this token.' : 'No finished orders or grids yet.' }}</span>
            <button v-if="tradeSheetTab === 'running'" type="button" class="mini-btn" @click="tradeSheetTab = 'create'">Create one</button>
          </p>

          <section v-if="tradeSheetTab !== 'create' && tradeSheetGrids.length" ref="autoSpotGridStrategiesSectionEl" class="limit-order-list" aria-label="Auto Spot Grid strategies for this token">
              <h3 v-if="tradeSheetOrders.length">Auto Spot Grids</h3>
              <article v-for="grid in tradeSheetGrids" :key="grid.id" class="limit-order-item" :class="{ 'limit-order-item-collapsed': isAutoSpotGridCollapsed(grid) }">
                <button v-if="isAutoSpotGridFinished(grid)" type="button" class="cex-row cex-row-grid" :aria-expanded="!isAutoSpotGridCollapsed(grid)" @click="toggleActivityRow(grid.id)">
                  <span class="cex-side">Grid</span>
                  <span class="cex-main"><span class="cex-text">{{ autoSpotGridRangeLabel(grid) }} · {{ grid.gridQuantity }}</span><em class="cex-flag" :class="`status-${grid.status}`">{{ grid.status }}</em></span>
                  <span class="cex-time">{{ formatCompactTradeTime(grid.updatedAt ?? grid.createdAt) }}</span>
                </button>
                <div v-else class="limit-order-item-head">
                  <strong class="limit-order-range" :title="`${grid.lowPriceUsd} – ${grid.highPriceUsd} USD`">{{ autoSpotGridRangeLabel(grid) }}</strong>
                  <span class="limit-order-head-actions">
                    <span class="limit-order-status" :class="`status-${grid.status}`">{{ autoSpotGridStatusLabel(grid) }}</span>
                    <button v-if="grid.status === 'active' || grid.status === 'failed' || grid.status === 'interrupted' || grid.status === 'partial'" type="button" class="mini-btn" @click="requestStopAutoSpotGrid(grid)"><FontAwesomeIcon :icon="['fas', 'stop']" /> Stop</button>
                  </span>
                </div>
                <template v-if="!isAutoSpotGridCollapsed(grid)">
                <p class="hint">{{ grid.gridQuantity }} intervals · ${{ grid.investmentUsd }} invested</p>
                <p v-if="autoSpotGridPnlSummary(grid)" class="grid-pnl-line">
                  <span>P/L</span>
                  <strong :class="gridPnlTone(autoSpotGridPnlSummary(grid)?.totalSats)">{{ gridPnlSatsText(autoSpotGridPnlSummary(grid)!.totalSats) }}<template v-if="gridPnlPercentText(autoSpotGridPnlSummary(grid)!.percent)"> ({{ gridPnlPercentText(autoSpotGridPnlSummary(grid)!.percent) }})</template></strong>
                  <small>Realized <span :class="gridPnlTone(autoSpotGridPnlSummary(grid)?.realizedSats)">{{ gridPnlSatsText(autoSpotGridPnlSummary(grid)!.realizedSats) }}</span> · Unrealized <span :class="gridPnlTone(autoSpotGridPnlSummary(grid)?.unrealizedSats)">{{ gridPnlSatsText(autoSpotGridPnlSummary(grid)!.unrealizedSats) }}</span></small>
                </p>
                <p v-else class="hint">P&amp;L pending</p>
                <p v-if="grid.status === 'active' && !walletNames.includes(grid.walletName)" class="hint">Paused: wallet “{{ grid.walletName }}” is no longer on this device.</p>
                <p v-else-if="grid.status === 'active' && grid.walletName !== activeWalletName" class="hint">Runs in the background with wallet “{{ grid.walletName }}” while Purze is open.</p>
                <p v-if="autoSpotGridRangeNote(grid)" class="hint limit-order-error">{{ autoSpotGridRangeNote(grid) }}</p>
                <p v-if="grid.message" class="hint">{{ grid.message }}</p>
                <p class="hint">TP {{ grid.takeProfitPercent }}% · SL {{ grid.stopLossPercent }}% · {{ grid.walletName }}</p>
                <details class="auto-grid-trade-details" :open="isGridActivityOpen(grid.id)" @toggle="onGridActivityToggle(grid.id, $event)">
                  <summary>
                    <strong>Activity</strong>
                    <span>{{ autoSpotGridPendingTriggers(grid).length }} open · {{ autoSpotGridFinishedTradeCount(grid) }} filled</span>
                  </summary>
                  <div class="cex-tabs" role="tablist" aria-label="Grid activity">
                    <button type="button" role="tab" class="cex-tab" :class="{ active: gridActivityTab(grid.id) === 'history' }" :aria-selected="gridActivityTab(grid.id) === 'history'" @click="setGridActivityTab(grid.id, 'history')">Trade history</button>
                    <button type="button" role="tab" class="cex-tab" :class="{ active: gridActivityTab(grid.id) === 'open' }" :aria-selected="gridActivityTab(grid.id) === 'open'" @click="setGridActivityTab(grid.id, 'open')">Open orders ({{ autoSpotGridPendingTriggers(grid).length }})</button>
                  </div>

                  <div v-if="gridActivityTab(grid.id) === 'history'" class="cex-list">
                    <p v-if="!autoSpotGridTradeHistory(grid).length" class="hint">No trades yet.</p>
                    <div v-for="trade in visibleActivityRows(autoSpotGridTradeHistory(grid), `${grid.id}-history`)" :key="trade.id" class="cex-item">
                      <button type="button" class="cex-row" :aria-expanded="!!expandedActivityRows[trade.id]" @click="toggleActivityRow(trade.id)">
                        <span class="cex-side" :class="trade.side">{{ trade.side === 'buy' ? 'Buy' : 'Sell' }}</span>
                        <span class="cex-main"><span class="cex-text">{{ formatCompactTokenAmount(BigInt(trade.filledTokenAmountRaw ?? trade.amountRaw), grid.decimals) }} {{ grid.symbol || grid.displayName }}</span><em v-if="trade.status !== 'completed'" class="cex-flag" :class="`status-${trade.status}`">{{ trade.status }}</em></span>
                        <span class="cex-time">{{ formatCompactTradeTime(trade.updatedAt ?? trade.createdAt) }}</span>
                      </button>
                      <dl v-if="expandedActivityRows[trade.id]" class="cex-detail">
                        <dt>Type</dt><dd>{{ autoSpotGridTradeTitle(trade) }}</dd>
                        <dt>Status</dt><dd>{{ trade.status }}</dd>
                        <template v-if="trade.bchAmountSats">
                          <dt>{{ trade.side === 'buy' ? 'Spent' : 'Received' }}</dt><dd>{{ formatBchFromSats(BigInt(trade.bchAmountSats)) }} BCH</dd>
                        </template>
                        <template v-if="trade.limitPriceBch">
                          <dt>Limit price</dt><dd>{{ formatLimitPriceDetail(trade.limitPriceBch) }}</dd>
                        </template>
                        <dt>Time</dt><dd>{{ formatAutoSpotGridTradeTime(trade.updatedAt ?? trade.createdAt) }}</dd>
                        <template v-if="trade.message">
                          <dt>Note</dt><dd>{{ trade.message }}</dd>
                        </template>
                        <template v-if="trade.transactionIds.length">
                          <dt>Transaction</dt>
                          <dd>
                            <a v-for="txid in trade.transactionIds" :key="txid" class="cex-link" :href="explorerTxUrl(explorerId, customExplorer, txid)" target="_blank" rel="noopener noreferrer">{{ txid.slice(0, 8) }}…{{ txid.slice(-6) }}</a>
                          </dd>
                        </template>
                      </dl>
                    </div>
                    <button v-if="autoSpotGridTradeHistory(grid).length > ACTIVITY_COLLAPSED_ROWS" type="button" class="cex-more" @click="toggleActivityShowAll(`${grid.id}-history`)">
                      {{ activityShowAll[`${grid.id}-history`] ? 'Show less' : `Show all ${autoSpotGridTradeHistory(grid).length}` }}
                    </button>
                  </div>

                  <div v-else class="cex-list">
                    <p class="hint">Price triggers kept in this app, not posted to Cauldron. Sells wait above the market, buys below it. Faded buys only arm after the price rises past them and falls back.</p>
                    <p v-if="!autoSpotGridPendingTriggers(grid).length" class="hint">No open orders.</p>
                    <template v-for="row in autoSpotGridOpenLadder(grid, !!activityShowAll[`${grid.id}-open`])" :key="row.id">
                      <div v-if="row.kind === 'market'" class="cex-market">
                        <span>Market</span><strong>{{ formatTriggerUsd(row.priceUsdScaled) }}</strong>
                      </div>
                      <div v-else class="cex-item" :class="{ 'cex-dormant': row.dormant }">
                        <button type="button" class="cex-row" :aria-expanded="!!expandedActivityRows[row.trigger.id]" @click="toggleActivityRow(row.trigger.id)">
                          <span class="cex-side" :class="row.trigger.side">{{ row.trigger.side === 'buy' ? 'Buy' : 'Sell' }}</span>
                          <span class="cex-main">
                            <span class="cex-text">
                              <template v-if="autoSpotGridTriggerAmountText(grid, row.trigger)">{{ autoSpotGridTriggerAmountText(grid, row.trigger) }} {{ grid.symbol || grid.displayName }}</template>
                              <template v-else>{{ grid.symbol || grid.displayName }}</template>
                            </span>
                            <em v-if="row.trigger.status !== 'waiting'" class="cex-flag" :class="`status-${row.trigger.status}`">{{ row.trigger.status }}</em>
                          </span>
                          <span class="cex-time">{{ row.trigger.kind === 'exit' ? 'Market' : formatTriggerUsd(row.trigger.priceUsdScaled) }}</span>
                        </button>
                        <dl v-if="expandedActivityRows[row.trigger.id]" class="cex-detail">
                          <dt>Type</dt><dd>{{ autoSpotGridTriggerTitle(row.trigger) }}</dd>
                          <dt>Status</dt><dd>{{ row.trigger.status === 'waiting' ? 'Waiting for price' : row.trigger.status }}</dd>
                          <template v-if="row.trigger.kind !== 'exit'">
                            <dt>Trigger price</dt><dd>{{ formatTriggerPriceDetail(row.trigger.priceUsdScaled) }}</dd>
                          </template>
                          <template v-if="!row.trigger.amountRaw && autoSpotGridTriggerAmountText(grid, row.trigger)">
                            <dt>Size</dt><dd>{{ autoSpotGridTriggerAmountText(grid, row.trigger) }} {{ grid.symbol || grid.displayName }}. Buys are sized when they trigger, from this level's share of the grid's BCH budget.</dd>
                          </template>
                          <template v-if="row.dormant">
                            <dt>Note</dt><dd>Arms after the price rises above this level, then triggers when it falls back to it.</dd>
                          </template>
                        </dl>
                      </div>
                    </template>
                    <button v-if="autoSpotGridPendingTriggers(grid).length > 8" type="button" class="cex-more" @click="toggleActivityShowAll(`${grid.id}-open`)">
                      {{ activityShowAll[`${grid.id}-open`] ? 'Show nearest only' : `Show all ${autoSpotGridPendingTriggers(grid).length}` }}
                    </button>
                  </div>
                </details>
                <div class="limit-order-item-actions">
                  <button v-if="grid.status === 'failed' || grid.status === 'interrupted'" type="button" class="mini-btn" @click="resumeAutoSpotGrid(grid)"><FontAwesomeIcon :icon="['fas', 'play']" /> Resume</button>
                  <a v-for="txid in grid.transactionIds" :key="txid" class="mini-btn" :href="explorerTxUrl(explorerId, customExplorer, txid)" target="_blank" rel="noopener noreferrer">View {{ txid.slice(0, 8) }}</a>
                </div>
                </template>
              </article>
          </section>

          <section v-if="tradeSheetTab !== 'create' && tradeSheetOrders.length" class="limit-order-list" aria-label="Orders for this token">
            <h3 v-if="tradeSheetGrids.length">Limit orders</h3>
            <div class="cex-list">
              <div v-for="order in tradeSheetOrders" :key="order.id" class="cex-item">
                <button type="button" class="cex-row" :aria-expanded="isLimitOrderExpanded(order)" @click="toggleLimitOrderRow(order)">
                  <span class="cex-side" :class="order.side">{{ order.side === 'buy' ? 'Buy' : 'Sell' }}</span>
                  <span class="cex-main"><span class="cex-text">{{ formatCompactTokenAmount(BigInt(order.amountRaw), order.decimals) }}{{ order.symbol ? ` ${order.symbol}` : '' }}</span><em v-if="order.status !== 'filled'" class="cex-flag" :class="`status-${order.status}`">{{ order.status }}</em></span>
                  <span class="cex-time">{{ formatCompactTradeTime(order.updatedAt ?? order.createdAt) }}</span>
                </button>
                <div v-if="isLimitOrderExpanded(order)" class="cex-detail-wrap">
                  <dl class="cex-detail">
                    <dt>Limit price</dt><dd>{{ formatLimitPriceDetail(order.limitPriceBch) }}</dd>
                    <dt>Status</dt><dd>{{ order.status }}</dd>
                    <dt>Wallet</dt><dd>{{ order.walletName }}</dd>
                    <dt>Created</dt><dd>{{ formatAutoSpotGridTradeTime(order.createdAt) }}</dd>
                    <template v-if="order.status === 'active' && !walletNames.includes(order.walletName)">
                      <dt>Note</dt><dd>Paused: wallet “{{ order.walletName }}” is no longer on this device.</dd>
                    </template>
                    <template v-else-if="order.status === 'active' && order.walletName !== activeWalletName">
                      <dt>Note</dt><dd>Runs in the background with wallet “{{ order.walletName }}” while Purze is open.</dd>
                    </template>
                    <template v-if="order.message">
                      <dt>Note</dt><dd>{{ order.message }}</dd>
                    </template>
                    <template v-if="order.transactionIds.length">
                      <dt>Transaction</dt>
                      <dd>
                        <a v-for="txid in order.transactionIds" :key="txid" class="cex-link" :href="explorerTxUrl(explorerId, customExplorer, txid)" target="_blank" rel="noopener noreferrer">{{ txid.slice(0, 8) }}…{{ txid.slice(-6) }}</a>
                      </dd>
                    </template>
                  </dl>
                  <div class="limit-order-item-actions">
                    <button v-if="order.status === 'active' || order.status === 'failed' || order.status === 'interrupted' || order.status === 'partial'" type="button" class="mini-btn" @click="cancelLimitOrder(order)"><FontAwesomeIcon :icon="['fas', 'xmark']" /> Cancel</button>
                    <button v-if="(order.status === 'failed' || order.status === 'interrupted') && order.transactionIds.length === 0" type="button" class="mini-btn" @click="resumeLimitOrder(order)"><FontAwesomeIcon :icon="['fas', 'play']" /> Resume</button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>

    <!-- Send -->
    <div v-if="gridStopDialogGrid" class="sheet-overlay sheet-overlay-top" @click.self="closeGridStopDialog">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Stop Auto Spot Grid">
        <div class="sheet-head">
          <h2 class="sheet-title">Stop this grid?</h2>
          <button type="button" class="sheet-close" aria-label="Close stop grid dialog" @click="closeGridStopDialog">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <p class="hint">
          The grid holds
          <strong>{{ formatTokenAmount(autoSpotGridHoldingAmountRaw(gridStopDialogGrid), gridStopDialogGrid.decimals) }} {{ gridStopDialogGrid.symbol || gridStopDialogGrid.displayName }}</strong>.
          No further grid trades will be made after stopping.
        </p>
        <p v-if="gridStopDialogGrid.status === 'interrupted'" class="hint limit-order-error">This grid may have broadcast a trade before Purze closed. Check wallet activity before selling.</p>
        <p v-if="gridStopDialogGrid.exitReason" class="hint">A sale is already in progress for this grid.</p>
        <div v-else class="setting-row is-static">
          <span class="setting-main">
            <span class="setting-title">Sell tokens to BCH</span>
            <span class="setting-sub">{{ gridStopSellTokens ? 'Sells all grid tokens at up to 2% below the current price, then ends the grid. Miner fees apply. Keep Purze open with the wallet unlocked until it finishes; it retries if the price can’t be met.' : 'Off: the tokens stay in your wallet.' }}</span>
          </span>
          <label class="toggle" for="grid-stop-sell-toggle">
            <input id="grid-stop-sell-toggle" v-model="gridStopSellTokens" class="toggle-input" type="checkbox" role="switch" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Sell tokens to BCH</span>
          </label>
        </div>
        <button
          type="button"
          class="btn btn-primary btn-block"
          @click="gridStopDialogGrid.exitReason || !gridStopSellTokens ? stopAutoSpotGridKeepTokens(gridStopDialogGrid) : stopAutoSpotGridAndSell(gridStopDialogGrid)"
        >{{ gridStopDialogGrid.exitReason ? 'Cancel sale and keep tokens' : gridStopSellTokens ? 'Stop grid and sell' : 'Stop grid' }}</button>
        <button type="button" class="btn btn-block" @click="closeGridStopDialog">Keep grid running</button>
      </div>
    </div>

    <div v-if="activeOverlayScreen === 'send-asset'" class="sheet-overlay" @click.self="closeSendAssetModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Send asset">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">{{ isBurningToken ? `Burn ${activeSendAssetLabel}` : `Send ${activeSendAssetLabel}` }}</h2>
            <p class="sheet-sub">{{ isBurningToken ? 'This transfer is irreversible. Tokens sent to the burn address cannot be recovered.' : `Transfer from ${activeWalletName || 'the current wallet'}` }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close send screen" @click="closeSendAssetModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div v-if="!selectedSendNft" class="tabs tabs-inline" role="tablist" aria-label="Send sections">
          <button type="button" role="tab" class="tab" :class="{ active: sendModalTabView === 'send' }" :aria-selected="sendModalTabView === 'send'" @click="setSendModalTabView('send')">Send</button>
          <button type="button" role="tab" class="tab" :class="{ active: sendModalTabView === 'history' }" :aria-selected="sendModalTabView === 'history'" @click="setSendModalTabView('history')">Recent transactions</button>
        </div>

        <div class="sheet-body" v-if="selectedSendNft || sendModalTabView === 'send'">
          <p v-if="selectedSendNft" class="hint">Sending {{ selectedSendNft.name }}. Any tokens attached to this NFT move with it; network fees are paid in BCH.</p>
          <div class="field" v-if="hasOtherWallets && !isBurningToken">
            <label for="send-modal-destination-mode-select">Send to</label>
            <UiSelect class="compact-select" id="send-modal-destination-mode-select" :model-value="sendDestinationMode" :options="sendDestinationModeOptions" @update:modelValue="onSendDestinationModeChange" />
          </div>

          <div class="field" v-if="sendDestinationMode === 'wallet' && hasOtherWallets">
            <label for="send-modal-to-wallet-select">Destination wallet</label>
            <UiSelect class="compact-select" id="send-modal-to-wallet-select" :model-value="sendToWalletName" :options="otherWalletOptions" @update:modelValue="onSendToWalletChange" />
            <p class="hint" v-if="isResolvingWalletAddress">Looking up wallet address...</p>
            <p class="hint" v-else-if="sendToWalletError">{{ sendToWalletError }}</p>
            <p class="hint mono-hint" v-else-if="sendToAddress">Sending to: {{ sendToAddress }}</p>
          </div>

          <div class="field" v-if="sendDestinationMode === 'external'">
            <label for="send-modal-to-address-input">{{ isBurningToken ? 'Burn address' : (sendMode === 'token' ? 'To token address' : 'To BCH address') }}</label>
            <input
              id="send-modal-to-address-input"
              v-model="sendToAddress"
              autocomplete="off"
              spellcheck="false"
              :readonly="isBurningToken"
              :placeholder="sendMode === 'token' ? (isChipnet ? 'bchtest:z... token address (legacy m.../n... also accepted)' : 'bitcoincash:z... token address (legacy 1.../3... also accepted)') : (isChipnet ? 'bchtest:q... tBCH address (legacy m.../n... also accepted)' : 'bitcoincash:q... BCH address (legacy 1.../3... also accepted)')"
            />
            <p class="hint" v-if="externalSendAddressResolution.error">{{ externalSendAddressResolution.error }}</p>
            <p class="hint mono-hint" v-else-if="externalSendAddressResolution.isLegacy && externalSendAddressResolution.address">Legacy address converted to: {{ externalSendAddressResolution.address }}</p>
            <p class="hint" v-if="isBurningToken">The selected CashToken amount will be sent to this address.</p>
          </div>

          <div class="field" v-if="sendMode === 'bch'">
            <label for="send-modal-bch-amount-input">Amount ({{ bchTicker }})</label>
            <input id="send-modal-bch-amount-input" :value="sendBchAmount" placeholder="0.00001" inputmode="decimal" @input="onSendBchAmountInput" />
            <p class="hint">Available: {{ formatBchFromSats(bchBalance) }} {{ bchTicker }}</p>
          </div>

          <div class="field" v-if="sendMode === 'bch'">
            <label for="send-modal-usd-amount-input">Amount (USD equivalent)</label>
            <input
              id="send-modal-usd-amount-input"
              :value="sendUsdAmount"
              :placeholder="bchUsdRate === null ? 'Rate unavailable' : '0.00'"
              :disabled="bchUsdRate === null"
              inputmode="decimal"
              @input="onSendUsdAmountInput"
            />
            <p class="hint" v-if="bchUsdRate !== null">1 {{ bchTicker }} &asymp; {{ formatUsd(bchUsdRate) }}</p>
            <p class="hint" v-else>USD rate is unavailable right now, so this field is disabled.</p>
          </div>

          <div class="field" v-else-if="!selectedSendNft">
            <label for="send-modal-token-amount-input">Amount{{ selectedSendToken ? ` (${selectedSendToken.decimals} decimals)` : '' }}</label>
            <input id="send-modal-token-amount-input" v-model="sendTokenAmount" inputmode="decimal" :placeholder="selectedSendToken?.decimals ? '1.0' : '1'" />
            <p class="hint" v-if="selectedSendToken">
              Available: {{ formatTokenAmount(selectedSendToken.fungibleAmount, selectedSendToken.decimals) }}{{ selectedSendToken.symbol ? ` ${selectedSendToken.symbol}` : '' }}
            </p>
          </div>

          <button
            type="button"
            class="btn btn-primary btn-block"
            :class="{ 'btn-danger': isBurningToken }"
            :disabled="isSendingFunds || (sendMode === 'token' && !selectedSendNft && sendableTokens.length === 0) || (sendDestinationMode === 'wallet' && (isResolvingWalletAddress || !sendToAddress || !!sendToWalletError)) || (sendDestinationMode === 'external' && (!sendToAddress.trim() || !!externalSendAddressResolution.error))"
            @click="sendFunds"
          >
            <FontAwesomeIcon :icon="['fas', isSendingFunds ? 'rotate' : 'paper-plane']" :class="{ 'icon-spin': isSendingFunds }" />
            {{ isSendingFunds ? (isBurningToken ? 'Burning...' : 'Sending...') : (isBurningToken ? 'Burn CashToken' : (selectedSendNft ? 'Send NFT' : (sendMode === 'token' ? 'Send CashToken' : `Send ${bchTicker}`))) }}
          </button>
        </div>

        <div class="sheet-body" v-if="!selectedSendNft && sendModalTabView === 'history'">
          <div class="history-head">
            <strong>Recent {{ sendMode === 'token' ? 'token' : bchTicker }} transactions</strong>
            <button type="button" class="mini-btn" :disabled="isLoadingTokenSendHistory" aria-label="Refresh transaction history" title="Refresh transaction history" @click="loadTokenSendHistory()">
              <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isLoadingTokenSendHistory }" />
            </button>
          </div>
          <p class="hint" v-if="isLoadingTokenSendHistory">Loading transaction history...</p>
          <p class="hint" v-else-if="tokenSendHistoryError">{{ tokenSendHistoryError }}</p>
          <p class="hint" v-else-if="sendMode === 'token' && selectedTokenSendHistory.length === 0">No recent transactions for this token yet.</p>
          <p class="hint" v-else-if="sendMode === 'bch' && selectedBchSendHistory.length === 0">No recent BCH transactions yet.</p>
          <ul v-else-if="sendMode === 'token'" class="tx-list">
            <li v-for="entry in selectedTokenSendHistory" :key="`send-history-${entry.hash}`">
              <button type="button" class="tx-row" :aria-label="`Open transaction ${entry.hash} in a block explorer`" @click="openTokenHistoryTransaction(entry.hash)">
                <span class="tx-icon" :class="entry.direction" aria-hidden="true"><FontAwesomeIcon :icon="['fas', entry.direction === 'sent' ? 'arrow-up' : 'arrow-down']" /></span>
                <span class="tx-main">
                  <span class="tx-title">{{ entry.direction === 'sent' ? 'Sent' : 'Received' }}</span>
                  <span class="tx-sub mono">{{ formatHistoryTxHash(entry.hash) }}</span>
                </span>
                <span class="tx-side">
                  <span class="tx-amount" :class="entry.direction">
                    {{ formatTokenAmount(entry.amount < 0n ? -entry.amount : entry.amount, selectedSendToken?.decimals ?? 0) }}<template v-if="selectedSendToken?.symbol"> {{ selectedSendToken.symbol }}</template>
                  </span>
                  <span class="tx-time">{{ formatHistoryTimestamp(entry.timestamp, entry.blockHeight) }}</span>
                </span>
              </button>
            </li>
          </ul>
          <ul v-else class="tx-list">
            <li v-for="entry in selectedBchSendHistory" :key="`send-history-bch-${entry.hash}`">
              <button type="button" class="tx-row" :aria-label="`Open transaction ${entry.hash} in a block explorer`" @click="openTokenHistoryTransaction(entry.hash)">
                <span class="tx-icon" :class="entry.direction" aria-hidden="true"><FontAwesomeIcon :icon="['fas', entry.direction === 'sent' ? 'arrow-up' : 'arrow-down']" /></span>
                <span class="tx-main">
                  <span class="tx-title">{{ entry.direction === 'sent' ? 'Sent' : 'Received' }}</span>
                  <span class="tx-sub mono">{{ formatHistoryTxHash(entry.hash) }}</span>
                </span>
                <span class="tx-side">
                  <span class="tx-amount" :class="entry.direction">{{ formatBchFromSats(entry.amountSats) }} {{ bchTicker }}</span>
                  <span class="tx-time">{{ formatHistoryTimestamp(entry.timestamp, entry.blockHeight) }}</span>
                </span>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div v-if="activeOverlayScreen === 'mint-nft' && selectedMintNft" class="sheet-overlay" @click.self="closeMintNftModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Mint an NFT">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Mint an NFT</h2>
            <p class="sheet-sub">Create one immutable NFT in this collection</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close mint NFT screen" :disabled="isSendingFunds || isPreparingMintNft" @click="closeMintNftModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body">
          <p class="hint">Purze will use a minting authority for this collection and return it to your wallet after the transaction.</p>
          <div class="info-row">
            <span class="info-label">Collection ID</span>
            <code class="info-value mono">{{ selectedMintNft.category.slice(0, 8) }}…{{ selectedMintNft.category.slice(-6) }}</code>
          </div>
          <div class="info-row">
            <span class="info-label">New NFT</span>
            <span class="info-value">Immutable</span>
          </div>
          <div v-if="mintNftReview" class="info-row">
            <span class="info-label">Network fee</span>
            <span class="info-value">{{ formatBchFromSats(mintNftReview.feeSats) }} {{ bchTicker }}</span>
          </div>
          <p v-if="mintNftReview" class="hint">Fee preview is based on current wallet inputs. Purze checks it again before signing.</p>
          <div class="field">
            <label for="mint-nft-commitment">Commitment text (optional)</label>
            <input id="mint-nft-commitment" v-model="mintNftCommitment" type="text" maxlength="40" :aria-invalid="mintNftCommitmentByteLength > 40" aria-describedby="mint-nft-commitment-hint" placeholder="For example, Series #2" />
            <p id="mint-nft-commitment-hint" class="hint">Stored on-chain as UTF-8 data, up to 40 bytes. This does not add registry image or name metadata. {{ mintNftCommitmentByteLength }}/40 bytes.</p>
            <p v-if="mintNftCommitmentByteLength > 40" class="nostr-error" role="alert">Commitment text must be 40 UTF-8 bytes or less.</p>
          </div>
          <p v-if="mintNftError" class="nostr-error" role="alert">{{ mintNftError }}</p>
          <p class="hint">The new NFT output locks 0.00001 {{ bchTicker }} (1,000 satoshis). Miner fees are extra and paid from your wallet.</p>
          <div class="button-pair">
            <button type="button" class="btn btn-ghost" :disabled="isSendingFunds || isPreparingMintNft" @click="closeMintNftModal">Cancel</button>
            <button type="button" class="btn btn-primary" :aria-label="mintNftReview ? 'Confirm and mint one immutable NFT' : 'Review NFT mint transaction'" :disabled="isSendingFunds || isPreparingMintNft || mintNftCommitmentByteLength > 40" @click="mintSelectedNft">
              <FontAwesomeIcon :icon="['fas', isSendingFunds || isPreparingMintNft ? 'rotate' : 'plus']" :class="{ 'icon-spin': isSendingFunds || isPreparingMintNft }" />
              {{ isPreparingMintNft ? 'Preparing...' : isSendingFunds ? 'Minting...' : mintNftReview ? 'Confirm & Mint' : 'Review mint' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Activity -->
    <div v-if="activeOverlayScreen === 'activity'" class="sheet-overlay" @click.self="closeActivitySheet">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Activity">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Activity</h2>
            <p class="sheet-sub">Recent BCH and CashToken transfers</p>
          </div>
          <button type="button" class="mini-btn" :disabled="isLoadingTokenSendHistory" aria-label="Refresh activity" @click="loadTokenSendHistory(true)">
            <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isLoadingTokenSendHistory }" />
          </button>
          <button type="button" class="sheet-close" aria-label="Close activity" @click="closeActivitySheet">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body">
          <p v-if="isLoadingTokenSendHistory && activityRows.length === 0" class="hint">Loading activity...</p>
          <p v-else-if="tokenSendHistoryError" class="hint">{{ tokenSendHistoryError }}</p>
          <p v-else-if="activityRows.length === 0" class="hint">No recent activity yet.</p>
          <ul v-else class="tx-list">
            <li v-for="row in activityRows" :key="`activity-${row.key}`">
              <button type="button" class="tx-row" :aria-label="`Open transaction ${row.hash} in a block explorer`" @click="openTokenHistoryTransaction(row.hash)">
                <span class="tx-icon" :class="row.direction" aria-hidden="true"><FontAwesomeIcon :icon="['fas', row.direction === 'sent' ? 'arrow-up' : 'arrow-down']" /></span>
                <span class="tx-main">
                  <span class="tx-title">{{ row.direction === 'sent' ? 'Sent' : 'Received' }}</span>
                  <span class="tx-sub mono">{{ formatHistoryTxHash(row.hash) }}</span>
                </span>
                <span class="tx-side">
                  <span class="tx-amount" :class="row.direction">{{ row.amountText }}</span>
                  <span class="tx-time">{{ row.timeText }}</span>
                </span>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- Donate -->
    <div v-if="donationModalVisible" class="sheet-overlay" @click.self="closeDonationModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Donate BCH or CashTokens">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Support Purze</h2>
            <p class="sheet-sub">If you enjoy using Purze, a donation helps me continue building and maintaining the app. Thank you for your support.</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close donation options" @click="closeDonationModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body receive-sheet">
          <div class="seg seg-wide" role="group" aria-label="Donation address type">
            <button type="button" class="seg-btn" :class="{ active: donationAddressType === 'bch' }" :aria-pressed="donationAddressType === 'bch'" @click="selectDonationAddressType('bch')">BCH address</button>
            <button type="button" class="seg-btn" :class="{ active: donationAddressType === 'token' }" :aria-pressed="donationAddressType === 'token'" @click="selectDonationAddressType('token')">CashToken address</button>
          </div>

          <div class="qr-frame qr-frame-xl">
            <p v-if="isGeneratingDonationQr" class="hint">Generating QR...</p>
            <img v-else-if="donationQrDataUrl" :src="donationQrDataUrl" :alt="`${donationAddressType} donation QR`" />
            <p v-else class="hint">QR unavailable</p>
          </div>

          <p v-if="!donationAddress" class="hint hint-warn" role="alert">Could not derive the CashToken donation address.</p>
          <p class="mono receive-full-address">{{ donationAddress }}</p>
          <button
            type="button"
            class="btn btn-primary btn-block"
            :disabled="!donationAddress"
            @click="copyDonationAddress"
          >
            <FontAwesomeIcon :icon="['fas', 'copy']" /> Copy {{ donationAddressType === 'token' ? 'CashToken' : 'BCH' }} address
          </button>
          <p v-if="isChipnet" class="hint hint-warn">This is a Mainnet donation address. Switch to Mainnet before sending.</p>
          <p class="hint">Both addresses point to the same Purze donation wallet. Use the CashToken address when sending CashTokens.</p>
        </div>
      </div>
    </div>

    <!-- Receive -->
    <div v-if="activeOverlayScreen === 'receive'" class="sheet-overlay" @click.self="closeReceiveModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Receive BCH or CashToken">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Receive</h2>
            <p class="sheet-sub">Share an address or QR code</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close receive" @click="closeReceiveModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body receive-sheet">
          <div class="seg seg-wide" role="group" aria-label="Address type">
            <button type="button" class="seg-btn" :class="{ active: receiveAddressType === 'bch' }" :aria-pressed="receiveAddressType === 'bch'" @click="onReceiveAddressTypeChange('bch')">{{ bchTicker }} address</button>
            <button type="button" class="seg-btn" :class="{ active: receiveAddressType === 'token' }" :aria-pressed="receiveAddressType === 'token'" @click="onReceiveAddressTypeChange('token')">CashToken address</button>
          </div>

          <div class="qr-frame qr-frame-xl">
            <p v-if="isGeneratingReceiveQr" class="hint">Generating QR...</p>
            <img v-else-if="receiveQrDataUrl" :src="receiveQrDataUrl" :alt="`${receiveAddressType} receive QR`" />
            <p v-else class="hint">QR unavailable</p>
          </div>

          <p class="mono receive-full-address">{{ selectedReceiveAddress }}</p>
          <button
            type="button"
            class="btn btn-primary btn-block"
            @click="copyText(selectedReceiveAddress, receiveAddressType === 'token' ? 'CashToken address' : 'BCH address')"
          >
            <FontAwesomeIcon :icon="['fas', 'copy']" /> Copy {{ receiveAddressType === 'token' ? 'CashToken' : bchTicker }} address
          </button>
          <a v-if="isChipnet" class="btn btn-ghost btn-block" :href="CHIPNET_FAUCET_URL" target="_blank" rel="noopener noreferrer">
            <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" /> Get free tBCH from the faucet
          </a>
          <p class="hint">{{ wizardWalletIsHd ? activeWalletName : `Derivation ${appliedDerivationParent || 'unavailable'} · ${activeWalletName}` }}</p>
        </div>
      </div>
    </div>

    <!-- Manage wallet (info / derivation scan / backup / delete) -->
    <div v-if="activeOverlayScreen === 'manage-wallet' && actionSheetWalletName" class="sheet-overlay" @click.self="closeWalletActionSheet">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Manage wallet">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Manage wallet</h2>
            <p class="sheet-sub">{{ actionSheetWalletName }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close wallet actions" @click="closeWalletActionSheet">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="tabs tabs-inline" role="tablist" aria-label="Wallet sections">
          <button type="button" role="tab" class="tab" :class="{ active: manageModalMode === 'overview' }" :aria-selected="manageModalMode === 'overview'" @click="manageModalMode = 'overview'">Info</button>
          <button type="button" role="tab" class="tab" :class="{ active: manageModalMode === 'derivation' }" :aria-selected="manageModalMode === 'derivation'" @click="openManageDerivation">Derivation</button>
          <button type="button" role="tab" class="tab" :class="{ active: manageModalMode === 'backup' }" :aria-selected="manageModalMode === 'backup'" @click="openManageBackup">Backup</button>
        </div>

        <div class="sheet-body" v-if="manageModalMode === 'overview'">
          <template v-if="manageWalletDetails">
            <p class="hint" v-if="loadingManageWalletDetails">Loading wallet details...</p>
            <template v-else>
              <div class="chip-line">
                <span class="chip">{{ manageWalletDetails.type === 'hd' ? 'HD' : 'Single address' }}</span>
                <span class="chip">{{ manageWalletDetails.source ?? 'unknown source' }}</span>
                <span class="chip" :class="{ 'chip-accent': manageWalletDetails.isActive }">{{ manageWalletDetails.isActive ? 'Active' : 'Inactive' }}</span>
              </div>
              <div class="info-row"><span class="info-label">Name</span><span class="info-value">{{ manageWalletDetails.name }}</span></div>
              <div class="field rename-wallet">
                <label for="rename-wallet-input">Rename wallet</label>
                <input
                  id="rename-wallet-input"
                  v-model="renameInput"
                  :maxlength="MAX_WALLET_NAME_LENGTH"
                  placeholder="New wallet name"
                  autocomplete="off"
                  :disabled="isRenamingWallet"
                  @input="renameError = ''"
                  @keydown.enter.prevent="renameManagedWallet"
                />
                <p class="hint" v-if="renameError || renameValidationError" role="alert">{{ renameError || renameValidationError }}</p>
                <p class="hint" v-else>Only the label changes. Your keys, recovery phrase and addresses stay the same.</p>
                <button type="button" class="btn btn-ghost btn-block" :disabled="!canRenameWallet" @click="renameManagedWallet">
                  {{ isRenamingWallet ? 'Renaming...' : 'Rename' }}
                </button>
              </div>
              <div class="info-row"><span class="info-label">BCH address</span><span class="info-value mono wrap">{{ manageWalletDetails.address ?? 'Not available' }}</span></div>
              <div class="info-row"><span class="info-label">Token address</span><span class="info-value mono wrap">{{ manageWalletDetails.tokenAddress ?? 'Not available' }}</span></div>
              <div v-if="manageWalletDetails.type !== 'hd'" class="info-row"><span class="info-label">Derivation</span><span class="info-value mono wrap">{{ manageWalletDetails.derivation ?? 'Not available' }}</span></div>
              <p class="hint" v-if="manageWalletDetails.error">{{ manageWalletDetails.error }}</p>
              <div v-if="manageWalletDetails.type === 'single' && !manageWalletDetails.error" class="convert-hd">
                <p class="hint">
                  {{ manageWalletDetails.canConvertToHd
                    ? 'Convert to an HD wallet to use WizardConnect. Same recovery phrase, same address, nothing is sent on-chain.'
                    : 'This wallet was imported from a private key (WIF), so it has no recovery phrase and cannot be converted to HD.' }}
                </p>
                <button
                  v-if="manageWalletDetails.canConvertToHd"
                  type="button"
                  class="btn btn-ghost btn-block"
                  :disabled="isConvertingToHd"
                  @click="convertWalletToHd(manageWalletDetails.name)"
                >
                  <FontAwesomeIcon :icon="['fas', isConvertingToHd ? 'rotate' : 'code-branch']" :class="{ 'icon-spin': isConvertingToHd }" />
                  {{ isConvertingToHd ? 'Converting...' : 'Convert to HD wallet' }}
                </button>
              </div>
            </template>
          </template>

          <div class="danger-zone">
            <div class="danger-title"><FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" /> Danger zone</div>
            <p class="hint">Deleting removes this wallet from this device. Make sure your recovery phrase is backed up first.</p>
            <button type="button" class="btn btn-danger btn-block" :disabled="manageWalletDetails?.isActive" @click="deleteManagedWallet">
              <FontAwesomeIcon :icon="['fas', 'xmark']" /> Delete wallet
            </button>
            <p class="hint" v-if="manageWalletDetails?.isActive">Switch to another wallet before deleting this one.</p>
          </div>
        </div>

        <div class="sheet-body" v-else-if="manageModalMode === 'derivation'">
          <div class="info-row"><span class="info-label">{{ manageWalletDetails?.type === 'hd' ? 'Account path' : 'Current derivation' }}</span><span class="info-value mono wrap">{{ manageWalletDetails?.derivation ?? activeDerivationPath }}</span></div>
          <p class="hint" v-if="manageWalletDetails?.type === 'hd'">Most wallets never need this. Only change it if you restored a recovery phrase from another wallet and your balance shows empty.</p>
          <p class="hint">Picking a path applies instantly and reloads this wallet. Paths marked "Funds found" were detected by the scan below.</p>
          <DerivationPicker
            :model-value="derivationUpdateType"
            :choices="derivationChoices"
            :custom-path="customDerivationPathUpdate"
            :disabled="!canChangeDerivation"
            :busy="isUpdatingDerivation"
            @select="onDerivationUpdateTypeChangeAndApply"
            @update:custom-path="customDerivationPathUpdate = $event"
            @apply-custom="applyCustomDerivationIfValid"
          />

          <div class="scan-section" v-if="manageWalletDetails?.isActive">
            <button type="button" class="btn btn-ghost btn-block" :disabled="isScanningActiveWalletDerivations || !activeSeedPhrase" @click="scanActiveWalletDerivationPaths">
              <FontAwesomeIcon :icon="['fas', isScanningActiveWalletDerivations ? 'rotate' : 'magnifying-glass']" :class="{ 'icon-spin': isScanningActiveWalletDerivations }" />
              {{ isScanningActiveWalletDerivations ? 'Scanning paths...' : 'Scan for missing funds' }}
            </button>
            <p class="hint" v-if="!activeSeedPhrase">Seed phrase unavailable for this wallet; scanning requires an HD or seed-based wallet.</p>
            <p class="hint">Checks other common account paths, plus addresses 1-{{ OWN_ACCOUNT_INDEX_GAP_LIMIT }} of this account's receive and change chains - can take a little while.</p>
            <p class="hint" v-if="activeWalletScanMessage">{{ activeWalletScanMessage }}</p>

            <div v-if="activeWalletScanResults.length > 0" class="scan-results">
              <div class="scan-summary">{{ activeWalletScanFundedCount }} of {{ activeWalletScanResults.length }} paths with funds</div>
              <div class="scan-filter" v-if="hiddenEmptyScanPathCount > 0">
                <span class="hint">{{ showEmptyScanPaths ? 'Showing all paths' : `${hiddenEmptyScanPathCount} empty path${hiddenEmptyScanPathCount === 1 ? '' : 's'} hidden` }}</span>
                <button type="button" class="btn btn-small btn-ghost" @click="showEmptyScanPaths = !showEmptyScanPaths">{{ showEmptyScanPaths ? 'Hide empty' : 'Show all' }}</button>
              </div>
              <ul class="scan-list">
                <li v-for="result in visibleActiveScanResults" :key="result.full">
                  <ScanFundsCard
                    :label="result.label"
                    :address="result.address ? formatAddressSingleLine(result.address) : ''"
                    :has-funds="scanResultHasFunds(result)"
                    :bch-text="scanCardBchText(result.balanceSats)"
                    :bch-ticker="bchTicker"
                    :tokens="scanCardTokens(result)"
                    :nfts="scanCardNfts(result)"
                    :detect-only="!result.switchable"
                    :is-active-address="!!result.address && result.address === walletAddress"
                  >
                    <template #actions>
                      <button v-if="result.switchable" type="button" class="btn btn-small" :disabled="isUpdatingDerivation" @click="switchActiveWalletToScannedPath(result)">Switch</button>
                      <button
                        v-if="result.address && result.address !== walletAddress && scanResultHasFunds(result)"
                        type="button"
                        class="btn btn-small btn-primary"
                        :disabled="isConsolidating"
                        title="Move this path's BCH, tokens and NFTs into the active address"
                        @click="consolidateSinglePath(result)"
                      >
                        Sweep here
                      </button>
                    </template>
                  </ScanFundsCard>
                </li>
              </ul>
              <div v-if="activeWalletScanErrors.length > 0" class="scan-errors">
                <p class="hint">Some paths could not be scanned:</p>
                <p class="hint" v-for="result in activeWalletScanErrors" :key="`err-${result.parent}`">{{ result.label }}: {{ result.error }}</p>
              </div>

              <div class="consolidate-section" v-if="consolidationCandidates.length > 0">
                <button type="button" class="btn btn-primary btn-block" :disabled="isConsolidating" @click="openConsolidateConfirm">
                  <FontAwesomeIcon :icon="['fas', isConsolidating ? 'rotate' : 'compress']" :class="{ 'icon-spin': isConsolidating }" />
                  {{ isConsolidating ? 'Consolidating...' : `Consolidate ${consolidationCandidates.length} funded path${consolidationCandidates.length === 1 ? '' : 's'} here` }}
                </button>

                <div v-if="showConsolidateConfirm" class="consolidate-confirm">
                  <p class="hint">
                    This moves BCH, fungible tokens and NFTs from the paths below into the active address
                    (<span class="mono">{{ formatAddressSingleLine(walletAddress) }}</span>). BCH and each token category go in one
                    transaction per path; each NFT is sent in its own transaction. This broadcasts real transactions and can't be undone.
                  </p>
                  <p class="hint" v-if="consolidationHasMintingNfts">
                    Heads-up: this includes minting NFTs, which control the supply of their collection. Check the destination address above before confirming.
                  </p>
                  <ul class="scan-list">
                    <li v-for="candidate in consolidationCandidates" :key="`confirm-${candidate.full}`">
                      <ScanFundsCard
                        :label="candidate.label"
                        :address="formatAddressSingleLine(candidate.address)"
                        :has-funds="true"
                        :bch-text="scanCardBchText(candidate.balanceSats)"
                        :bch-ticker="bchTicker"
                        :tokens="scanCardTokens(candidate)"
                        :nfts="scanCardNfts(candidate)"
                      />
                    </li>
                  </ul>
                  <div class="button-pair">
                    <button type="button" class="btn btn-ghost" @click="cancelConsolidateConfirm">Cancel</button>
                    <button type="button" class="btn btn-primary" @click="consolidateWalletFunds">Confirm &amp; Consolidate</button>
                  </div>
                </div>
              </div>

              <p class="hint" v-if="consolidationMessage">{{ consolidationMessage }}</p>

              <div v-if="consolidationResults.length > 0" class="scan-results">
                <ul class="scan-list">
                  <li
                    v-for="(res, i) in consolidationResults"
                    :key="`consolidate-result-${i}-${res.address}`"
                    class="scan-item"
                    :class="{ 'has-funds': !res.error }"
                  >
                    <div class="scan-item-line">{{ res.label }}</div>
                    <div class="scan-item-line" v-if="res.error">Error: {{ res.error }}</div>
                    <div class="chip-line" v-if="res.movedSats > 0n || res.movedTokens.length > 0 || res.movedNfts.length > 0">
                      <span v-if="res.movedSats > 0n" class="chip">{{ formatBchFromSats(res.movedSats) }} {{ bchTicker }} moved</span>
                      <span v-if="res.movedTokens.length > 0" class="chip chip-accent" :title="res.movedTokens.map((t) => `${formatCompactTokenAmount(t.amount, t.decimals)} ${t.symbol ?? t.displayName}`).join(', ')">{{ res.movedTokens.length }} token{{ res.movedTokens.length === 1 ? '' : 's' }} moved</span>
                      <span v-if="res.movedNfts.length > 0" class="chip chip-accent" :title="formatNftGroups(res.movedNfts, (category) => res.movedNfts.find((g) => g.category === category)?.displayName ?? category.slice(0, 8))">{{ totalNftCount(res.movedNfts) }} collectible{{ totalNftCount(res.movedNfts) === 1 ? '' : 's' }} moved</span>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div class="sheet-body" v-else>
          <p class="hint">Reveal and save this recovery phrase securely offline.</p>
          <button type="button" class="btn btn-ghost btn-block" @click="showSeedPhrase = !showSeedPhrase">
            <FontAwesomeIcon :icon="['fas', showSeedPhrase ? 'eye-slash' : 'eye']" /> {{ showSeedPhrase ? 'Hide recovery phrase' : 'Show recovery phrase' }}
          </button>
          <p v-if="showSeedPhrase && activeSeedPhrase" class="seed-phrase mono">{{ activeSeedPhrase }}</p>
          <p v-if="showSeedPhrase && !activeSeedPhrase" class="hint">A recovery phrase isn't available for this wallet.</p>
        </div>
      </div>
    </div>

    <!-- Create / import wallet -->
    <div v-if="activeOverlayScreen === 'create-import'" class="sheet-overlay" @click.self="closeCreateImportModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Create or import wallet">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Create or import</h2>
            <p class="sheet-sub">Wallet setup</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close create or import" @click="closeCreateImportModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body">
          <div class="field">
            <label for="wallet-name-input">Wallet name</label>
            <input id="wallet-name-input" v-model="newWalletName" placeholder="mywallet" autocomplete="off" />
          </div>
          <div class="field">
            <label for="wallet-mode-select">Mode</label>
            <UiSelect class="compact-select" id="wallet-mode-select" :model-value="mode" :options="modeOptions" @update:modelValue="onModeChange" />
          </div>
          <div class="field" v-if="mode === 'create' || importSourceType === 'seed'">
            <label for="wallet-type-select">Type</label>
            <UiSelect class="compact-select" id="wallet-type-select" :model-value="importWalletType" :options="walletTypeOptions" @update:modelValue="onWalletTypeChange" />
          </div>

          <template v-if="mode === 'import'">
            <div class="field">
              <label for="wallet-import-source-select">Import from</label>
              <UiSelect class="compact-select" id="wallet-import-source-select" :model-value="importSourceType" :options="importSourceOptions" @update:modelValue="onImportSourceTypeChange" />
            </div>

            <div class="field" v-if="importSourceType === 'wif'">
              <label for="wallet-wif-input">WIF private key</label>
              <input id="wallet-wif-input" v-model="importWif" type="password" autocomplete="off" spellcheck="false" placeholder="K... or L..." />
              <p class="hint">Imports a single-address wallet from a mainnet WIF private key.</p>
            </div>

            <template v-else>
              <div class="field">
                <label for="wallet-seed-input">Recovery phrase</label>
                <textarea id="wallet-seed-input" v-model="importSeed" rows="3" placeholder="abandon ..." autocomplete="off" spellcheck="false"></textarea>
              </div>
              <button
                type="button"
                class="btn btn-ghost btn-block"
                :aria-expanded="showAdvancedDerivation"
                aria-controls="import-advanced-derivation"
                @click="showAdvancedDerivation = !showAdvancedDerivation"
              >
                <FontAwesomeIcon :icon="['fas', 'code-branch']" />
                {{ showAdvancedDerivation ? 'Hide advanced options' : 'Advanced: derivation path' }}
              </button>
              <div v-if="showAdvancedDerivation" id="import-advanced-derivation" class="import-advanced">
                <p class="hint">Leave this alone unless the balance comes up empty after import. {{ importWalletType === 'hd' ? 'This sets the account path your addresses come from.' : 'This sets the exact address path.' }}</p>
                <div class="field">
                  <label for="wallet-derivation-select">Derivation path</label>
                  <UiSelect class="compact-select" id="wallet-derivation-select" :model-value="derivationPathType" :options="derivationOptions" @update:modelValue="onDerivationPathTypeChange" />
                </div>
                <div class="field" v-if="derivationPathType === 'custom'">
                  <label for="wallet-custom-derivation-input">Custom path</label>
                  <input id="wallet-custom-derivation-input" v-model="customDerivationPath" placeholder="m/44'/145'/0' or m/44'/145'/0'/0/0" autocomplete="off" spellcheck="false" />
                </div>
                <button type="button" class="btn btn-ghost btn-block" :disabled="isScanningDerivations" @click="scanImportDerivationPaths">
                  <FontAwesomeIcon :icon="['fas', isScanningDerivations ? 'rotate' : 'magnifying-glass']" :class="{ 'icon-spin': isScanningDerivations }" />
                  {{ isScanningDerivations ? 'Scanning paths...' : 'Scan BIP44 derivation paths' }}
                </button>
                <p class="hint" v-if="derivationScanMessage">{{ derivationScanMessage }}</p>
                <ul v-if="derivationScanResults.length > 0" class="scan-list">
                  <li v-for="result in derivationScanResults" :key="result.full">
                    <ScanFundsCard
                      :label="result.label"
                      :address="result.address"
                      :has-funds="scanResultHasFunds(result)"
                      :bch-text="scanCardBchText(result.balanceSats)"
                      :bch-ticker="bchTicker"
                      :tokens="scanCardTokens(result)"
                      :nfts="scanCardNfts(result)"
                      :detect-only="!result.switchable"
                      :error="result.error"
                    >
                      <template v-if="result.switchable" #actions>
                        <button type="button" class="btn btn-small" @click="applyScannedDerivationPath(result)">Select</button>
                      </template>
                    </ScanFundsCard>
                  </li>
                </ul>
              </div>
            </template>
          </template>
        </div>

        <button type="button" class="btn btn-primary btn-block" @click="createOrImportWallet">
          <FontAwesomeIcon :icon="['fas', 'plus']" /> {{ mode === 'create' ? 'Create wallet' : 'Import wallet' }}
        </button>
      </div>
    </div>

    <!-- About -->
    <div v-if="activeOverlayScreen === 'about'" class="sheet-overlay" @click.self="closeAboutModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="About Purze Wallet">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">About Purze Wallet</h2>
            <p class="sheet-sub">Lightweight BCH and CashToken wallet</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close about" @click="closeAboutModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body">
          <p>Purze is a streamlined wallet focused on fast day-to-day BCH and CashToken use.</p>
          <div class="info-row"><span class="info-label">Version</span><span class="info-value">v{{ APP_VERSION }} (Beta)</span></div>
          <div class="info-row"><span class="info-label">Capabilities</span><span class="info-value">Multiple wallets, custom derivation paths, BCH and CashToken sending, token metadata, WalletConnect and WizardConnect.</span></div>
          <div class="info-row"><span class="info-label">Why WizardConnect?</span><span class="info-value">Purze recommends WizardConnect for compatible BCH dApps, especially DeFi. Its HD-aware connection lets dApps work with dedicated receive, change and DeFi paths instead of only one address. Private keys stay in Purze and transactions still need your approval. WalletConnect remains available for compatibility and message signing.</span></div>
          <div class="info-row"><span class="info-label">Swaps &amp; limit orders</span><span class="info-value">Swap on Cauldron and place limit orders for any token listed there, including very low-priced tokens that show full-precision prices.</span></div>
          <div class="info-row"><span class="info-label">Auto Spot Grid</span><span class="info-value">Set a price range, number of intervals, take profit and stop loss. The grid buys on dips and sells on rises, and when you stop it you choose to keep the tokens or sell them to BCH.</span></div>
          <div class="info-row"><span class="info-label">Orders &amp; grids overview</span><span class="info-value">One screen for every running and finished limit order and grid, with filters, USD or BCH prices, adjustable decimals and quick stop or cancel.</span></div>
          <div class="info-row"><span class="info-label">Grid profit &amp; loss</span><span class="info-value">Each grid shows its profit or loss and percent return, split into realized (sold) and unrealized (still held), plus a combined total in the overview.</span></div>
          <p class="hint">Limit orders and grids are set up in Advanced mode. You can pause all trading at any time from the orders list. Orders and grids only run while Purze is open with the wallet unlocked. Profit and loss figures are estimates from the last price check.</p>
          <div class="info-row"><span class="info-label">Local control</span><span class="info-value">Wallet records stay in this device's storage. Back up your recovery phrase and check every recipient address before sending.</span></div>
        </div>
      </div>
    </div>

    <!-- WalletConnect review: connection proposals and signing requests -->
    <div v-if="wcReviewVisible" class="sheet-overlay sheet-overlay-high" @click.self="wcReviewOpen = false">
      <div class="sheet" role="alertdialog" aria-modal="true" :aria-label="pendingWcConnectionProposal ? 'WalletConnect connection request' : 'WalletConnect approval'">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">{{ pendingWcConnectionProposal ? 'Connection request' : 'Approval required' }}</h2>
            <p class="sheet-sub">{{ wcPendingTotal > 1 ? `${wcPendingTotal} requests waiting` : 'Review before continuing' }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close for now" @click="wcReviewOpen = false">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body" v-if="pendingWcConnectionProposal">
          <div class="dapp-card">
            <span class="dapp-avatar dapp-avatar-lg" aria-hidden="true">
              <img v-if="pendingWcConnectionProposal.appIcon" :src="pendingWcConnectionProposal.appIcon" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
              <span v-else>{{ (pendingWcConnectionProposal.appName || '?').charAt(0).toUpperCase() }}</span>
            </span>
            <span class="session-main">
              <span class="session-name">{{ pendingWcConnectionProposal.appName }}</span>
              <span class="session-host">{{ getDisplayHost(pendingWcConnectionProposal.appUrl) }}</span>
            </span>
          </div>
          <div class="info-row"><span class="info-label">Website</span><span class="info-value wrap">{{ pendingWcConnectionProposal.appUrl || 'Unknown origin' }}</span></div>
          <div class="info-row"><span class="info-label">Wallet</span><span class="info-value">{{ activeWalletName }}</span></div>
          <div v-if="!wizardWalletIsHd" class="info-row"><span class="info-label">Derivation</span><span class="info-value mono">{{ appliedDerivationParent || 'Not available' }}</span></div>
          <div class="info-row"><span class="info-label">BCH address shared</span><span class="info-value mono wrap">{{ walletAddress }}</span></div>
          <div class="info-row"><span class="info-label">Token address</span><span class="info-value mono wrap">{{ tokenWalletAddress }}</span></div>
          <div class="info-row"><span class="info-label">Funds at this address</span><span class="info-value" :class="{ 'is-warn': exposedFundsGap }">{{ exposedFundsText }}</span></div>
          <p v-if="exposedFundsGap" class="hint hint-warn">This address is empty but your wallet has funds elsewhere, so the dApp will show a zero balance. See Settings &gt; dApp connections.</p>
          <div class="button-pair">
            <button type="button" class="btn btn-danger" :disabled="isHandlingWcConnectionProposal" @click="rejectPendingWcConnectionProposal">
              {{ isHandlingWcConnectionProposal ? 'Working...' : 'Reject' }}
            </button>
            <button type="button" class="btn btn-primary" :disabled="isHandlingWcConnectionProposal" @click="approvePendingWcConnectionProposal">
              <FontAwesomeIcon :icon="['fas', 'plug']" /> {{ isHandlingWcConnectionProposal ? 'Approving...' : 'Approve' }}
            </button>
          </div>
        </div>

        <div class="sheet-body" v-else-if="pendingWcApproval">
          <div class="info-row"><span class="info-label">dApp</span><span class="info-value">{{ pendingWcApproval.peerName }}</span></div>
          <div class="info-row"><span class="info-label">Request</span><span class="info-value"><span class="method-pill">{{ pendingWcApproval.method }}</span></span></div>
          <div class="info-row"><span class="info-label">Wallet</span><span class="info-value">{{ activeWalletName }}</span></div>
          <div class="info-row"><span class="info-label">Signs with</span><span class="info-value mono wrap">{{ walletAddress }}</span></div>
          <div v-if="!wizardWalletIsHd" class="info-row"><span class="info-label">Derivation</span><span class="info-value mono">{{ appliedDerivationParent || 'Not available' }}</span></div>
          <div class="info-row"><span class="info-label">Session</span><span class="info-value mono wrap">{{ pendingWcApproval.topic }}</span></div>
          <div class="button-pair">
            <button type="button" class="btn btn-danger" :disabled="isHandlingWcApproval" @click="rejectPendingWcRequest">
              {{ isHandlingWcApproval ? 'Working...' : 'Reject' }}
            </button>
            <button type="button" class="btn btn-primary" :disabled="isHandlingWcApproval" @click="approvePendingWcRequest">
              <FontAwesomeIcon :icon="['fas', 'plug']" /> {{ isHandlingWcApproval ? 'Approving...' : 'Approve' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- WizardConnect review: connection approval and signing requests -->
    <div v-if="wizardReviewVisible" class="sheet-overlay sheet-overlay-high" @click.self="wizardReviewOpen = false">
      <div class="sheet" role="alertdialog" aria-modal="true" :aria-label="wizard.pendingConnect.value ? 'WizardConnect connection request' : 'WizardConnect signing request'">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">{{ wizard.pendingConnect.value ? 'Connect via WizardConnect' : 'Sign transaction' }}</h2>
            <p class="sheet-sub">{{ wizard.pendingCount.value > 1 ? `${wizard.pendingCount.value} requests waiting` : 'Review before continuing' }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close for now" @click="wizardReviewOpen = false">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <WizardConnectConnectDialog
          v-if="wizard.pendingConnect.value"
          :pending="wizard.pendingConnect.value"
          :busy="isHandlingWizard"
          :wallet-account-path="appliedDerivationParent"
          :wallet-name="activeWalletName"
          @approve="approveWizardConnect"
          @reject="rejectWizardConnect"
        />
        <WizardConnectSessionRequestDialog
          v-else-if="wizard.pendingSign.value"
          :pending="wizard.pendingSign.value"
          :busy="isHandlingWizard"
          :error="wizardSignError"
          :token-label="(category: string) => tokenNameCache[category]?.symbol || tokenNameCache[category]?.name || ''"
          @approve="approveWizardSign"
          @reject="rejectWizardSign"
        />
      </div>
    </div>
    <WizardConnectHelp v-if="showWizardHelp" @close="showWizardHelp = false" />

    <!-- Nostr encrypted backup / restore -->
    <div v-if="nostrOpen" class="sheet-overlay sheet-overlay-high" @click.self="closeNostr">
      <div class="sheet" role="dialog" aria-modal="true" :aria-label="nostrFlow === 'backup' ? 'Backup wallet to Nostr' : 'Restore wallet from Nostr'" :aria-busy="nostrBusy ? 'true' : 'false'">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">
              <template v-if="nostrStep === 'credentials'">{{ nostrFlow === 'backup' ? 'Backup Wallet to Nostr' : 'Restore from Nostr' }}</template>
              <template v-else-if="nostrStep === 'no-vault'">No Backup Found</template>
              <template v-else-if="nostrStep === 'vault-found'">Existing Backup Found</template>
              <template v-else-if="nostrStep === 'confirm-replace-backup'">Replace Nostr Backup?</template>
              <template v-else-if="nostrStep === 'select'">Nostr Wallet Backup</template>
              <template v-else-if="nostrStep === 'local-conflict'">Local Wallets Detected</template>
              <template v-else-if="nostrStep === 'confirm-replace-local'">Replace Local Wallets?</template>
              <template v-else>{{ nostrResult.title }}</template>
            </h2>
            <p v-if="nostrIdentity && nostrStep !== 'credentials' && nostrStep !== 'done'" class="sheet-sub">Nostr identity {{ nostrIdentity }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close" :disabled="!!nostrBusy" @click="closeNostr">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body">
          <p v-if="nostrBusy" class="nostr-busy" role="status">
            <FontAwesomeIcon :icon="['fas', 'rotate']" class="icon-spin" /> {{ nostrBusy }}
          </p>

          <!-- 1. Nostr key + vault passphrase -->
          <template v-else-if="nostrStep === 'credentials'">
            <p class="hint">
              {{ nostrFlow === 'backup'
                ? 'Your wallet backup will be encrypted locally before being published to Nostr relays. Your seed phrases will not be published as plaintext.'
                : 'Your encrypted backup is fetched from Nostr relays and decrypted only on this device.' }}
            </p>
            <div class="notice notice-warn nostr-warning" role="note">
              <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
              <span><strong>Only enter your nsec into software you trust.</strong> Anyone who has it controls your Nostr identity. It is used only in this tab to {{ nostrFlow === 'backup' ? 'sign the backup' : 'find your backup' }} and is never saved or sent to any server.</span>
            </div>

            <div class="field">
              <label for="nostr-nsec-input">Nostr private key</label>
              <div class="nostr-field">
                <input
                  id="nostr-nsec-input"
                  v-model="nostrNsecInput"
                  :type="nostrShowNsec ? 'text' : 'password'"
                  placeholder="nsec1..."
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  @keydown.enter.prevent="submitNostrCredentials"
                />
                <button type="button" class="mini-btn" :aria-label="nostrShowNsec ? 'Hide private key' : 'Show private key'" :aria-pressed="nostrShowNsec" @click="nostrShowNsec = !nostrShowNsec">
                  <FontAwesomeIcon :icon="['fas', nostrShowNsec ? 'eye-slash' : 'eye']" />
                </button>
              </div>
            </div>

            <div class="field">
              <label for="nostr-passphrase-input">Vault passphrase</label>
              <div class="nostr-field">
                <input
                  id="nostr-passphrase-input"
                  v-model="nostrPassphraseInput"
                  :type="nostrShowPassphrase ? 'text' : 'password'"
                  :placeholder="nostrFlow === 'backup' ? `At least ${nostrMinPassphraseLength} characters` : 'The passphrase you chose for this backup'"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  @keydown.enter.prevent="submitNostrCredentials"
                />
                <button type="button" class="mini-btn" :aria-label="nostrShowPassphrase ? 'Hide passphrase' : 'Show passphrase'" :aria-pressed="nostrShowPassphrase" @click="nostrShowPassphrase = !nostrShowPassphrase">
                  <FontAwesomeIcon :icon="['fas', nostrShowPassphrase ? 'eye-slash' : 'eye']" />
                </button>
              </div>
              <p class="hint">
                {{ nostrFlow === 'backup'
                  ? 'A separate passphrase protects the backup on top of your Nostr key, so a leaked nsec alone cannot open your wallets. There is no reset: if you forget it, this backup cannot be recovered.'
                  : 'Restoring needs both your Nostr key and the vault passphrase.' }}
              </p>
            </div>

            <p v-if="nostrError" class="nostr-error" role="alert">{{ nostrError }}</p>
            <p v-if="nostrError && nostrRelayNote" class="hint">{{ nostrRelayNote }}</p>

            <div class="button-pair">
              <button type="button" class="btn btn-ghost" @click="closeNostr">Cancel</button>
              <button type="button" class="btn btn-primary" :disabled="!nostrNsecInput.trim() || !nostrPassphraseInput" @click="submitNostrCredentials">
                <FontAwesomeIcon :icon="['fas', nostrFlow === 'backup' ? 'cloud-arrow-up' : 'cloud-arrow-down']" /> Continue
              </button>
            </div>
          </template>

          <!-- Backup: nothing on the relays yet -->
          <template v-else-if="nostrStep === 'no-vault'">
            <p class="nostr-headline">No Nostr wallet backup found.</p>
            <p class="hint">You can create a new encrypted backup using the {{ wallets.length }} wallet{{ wallets.length === 1 ? '' : 's' }} currently stored in this browser.</p>
            <p v-if="nostrRelayNote" class="hint hint-warn">{{ nostrRelayNote }} A backup may exist on a relay that could not be reached; publishing will replace it once that relay is back.</p>
            <div class="field">
              <label for="nostr-passphrase-confirm">Confirm vault passphrase</label>
              <div class="nostr-field">
                <input id="nostr-passphrase-confirm" v-model="nostrPassphraseConfirm" :type="nostrShowPassphrase ? 'text' : 'password'" autocomplete="off" autocapitalize="off" spellcheck="false" @keydown.enter.prevent="createNostrBackup" />
                <button type="button" class="mini-btn" :aria-label="nostrShowPassphrase ? 'Hide passphrase' : 'Show passphrase'" :aria-pressed="nostrShowPassphrase" @click="nostrShowPassphrase = !nostrShowPassphrase">
                  <FontAwesomeIcon :icon="['fas', nostrShowPassphrase ? 'eye-slash' : 'eye']" />
                </button>
              </div>
            </div>
            <p v-if="nostrError" class="nostr-error" role="alert">{{ nostrError }}</p>
            <div class="button-pair">
              <button type="button" class="btn btn-ghost" @click="closeNostr">Cancel</button>
              <button type="button" class="btn btn-primary" :disabled="!nostrPassphraseConfirm" @click="createNostrBackup">Create Backup</button>
            </div>
          </template>

          <!-- Backup: a vault already exists -->
          <template v-else-if="nostrStep === 'vault-found' && nostrExisting">
            <p class="nostr-headline">Existing Nostr Wallet Backup Found</p>
            <div class="card info-card">
              <div class="info-row"><span class="info-label">Backup date</span><span class="info-value">{{ formatNostrDate(nostrExisting.createdAt) }}</span></div>
              <div class="info-row"><span class="info-label">Wallets</span><span class="info-value">{{ nostrExisting.walletCount ?? 'Not readable with this passphrase' }}</span></div>
            </div>
            <p v-if="!nostrExisting.canRead" class="nostr-error" role="alert">Unable to decrypt the existing backup with this passphrase. You can still replace it, but the old backup will be gone for good.</p>
            <p v-if="nostrRelayNote" class="hint">{{ nostrRelayNote }}</p>
            <p class="hint">What would you like to do?</p>
            <div class="nostr-stack">
              <button v-if="nostrExisting.canRead" type="button" class="btn btn-primary" @click="chooseNostrRestoreExisting">
                <FontAwesomeIcon :icon="['fas', 'cloud-arrow-down']" /> Restore Existing Backup
              </button>
              <button type="button" class="btn btn-danger" @click="chooseNostrReplaceBackup">Replace Backup With This Browser's Wallets</button>
              <button type="button" class="btn btn-ghost" @click="closeNostr">Cancel</button>
            </div>
          </template>

          <!-- Backup: confirm replacing the vault -->
          <template v-else-if="nostrStep === 'confirm-replace-backup'">
            <div class="notice notice-warn" role="alert">
              <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
              <span>The existing Nostr backup will be replaced by the {{ wallets.length }} wallet{{ wallets.length === 1 ? '' : 's' }} in this browser. Wallets that only exist in the old backup will no longer be stored on Nostr.</span>
            </div>
            <div v-if="nostrNeedsPassphraseConfirm" class="field">
              <label for="nostr-passphrase-confirm-2">Confirm vault passphrase for the new backup</label>
              <div class="nostr-field">
                <input id="nostr-passphrase-confirm-2" v-model="nostrPassphraseConfirm" :type="nostrShowPassphrase ? 'text' : 'password'" autocomplete="off" autocapitalize="off" spellcheck="false" />
                <button type="button" class="mini-btn" :aria-label="nostrShowPassphrase ? 'Hide passphrase' : 'Show passphrase'" :aria-pressed="nostrShowPassphrase" @click="nostrShowPassphrase = !nostrShowPassphrase">
                  <FontAwesomeIcon :icon="['fas', nostrShowPassphrase ? 'eye-slash' : 'eye']" />
                </button>
              </div>
            </div>
            <label class="nostr-check">
              <input v-model="nostrConfirmChecked" type="checkbox" />
              <span>I understand the existing backup will be replaced.</span>
            </label>
            <p v-if="nostrError" class="nostr-error" role="alert">{{ nostrError }}</p>
            <div class="button-pair">
              <button type="button" class="btn btn-ghost" @click="closeNostr">Cancel</button>
              <button type="button" class="btn btn-danger" :disabled="!nostrConfirmChecked" @click="createNostrBackup">Encrypt &amp; Replace</button>
            </div>
          </template>

          <!-- Restore: choose wallets -->
          <template v-else-if="nostrStep === 'select'">
            <p class="nostr-headline">{{ nostrRestoreItems.length }} wallet{{ nostrRestoreItems.length === 1 ? '' : 's' }} found</p>
            <p class="hint">Decrypted on this device. Nothing is restored until you confirm below.</p>
            <button type="button" class="link-btn nostr-select-all" @click="toggleNostrAll">{{ nostrAllSelected ? 'Select none' : 'Select all' }}</button>
            <ul class="nostr-checklist">
              <li v-for="item in nostrRestoreItems" :key="`nostr-item-${item.index}`">
                <label class="nostr-check">
                  <input type="checkbox" :checked="item.selected" @change="toggleNostrItem(item.index)" />
                  <span class="nostr-check-main">
                    <span class="asset-name">{{ item.name }}</span>
                    <span class="asset-sub">
                      {{ item.type === 'hd' ? 'HD wallet' : 'Single address' }}<template v-if="item.source"> · {{ item.source }}</template><template v-if="item.address"> · {{ formatAddressCompact(item.address, 16, 5) }}</template>
                    </span>
                  </span>
                </label>
              </li>
            </ul>
            <p v-if="nostrError" class="nostr-error" role="alert">{{ nostrError }}</p>
            <div class="button-pair">
              <button type="button" class="btn btn-ghost" @click="closeNostr">Cancel</button>
              <button type="button" class="btn btn-primary" :disabled="nostrSelectedCount === 0" @click="confirmNostrSelection">Restore Selected Wallets</button>
            </div>
          </template>

          <!-- Restore: wallets already exist here -->
          <template v-else-if="nostrStep === 'local-conflict' && nostrConflict">
            <p class="hint">This browser already contains:</p>
            <div class="card info-card">
              <div class="info-row"><span class="info-label">Local wallets</span><span class="info-value">{{ nostrConflict.localNames.length }}</span></div>
              <div class="info-row"><span class="info-label">Nostr backup</span><span class="info-value">{{ nostrConflict.backupCount }} wallets ({{ nostrConflict.selectedCount }} selected)</span></div>
            </div>
            <p class="hint">What would you like to do?</p>
            <div class="nostr-stack">
              <button type="button" class="btn btn-primary" @click="chooseNostrMerge">Merge Wallets</button>
              <button type="button" class="btn btn-danger" @click="chooseNostrReplaceLocal">Replace Local Wallets</button>
              <button type="button" class="btn btn-ghost" @click="backNostrToSelection">Cancel</button>
            </div>
            <p class="hint">Merge keeps every local wallet and adds the selected ones. Wallets that are already here are skipped, and a wallet with a name that already exists is added as "name (restored)".</p>
          </template>

          <!-- Restore: confirm replacing local wallets -->
          <template v-else-if="nostrStep === 'confirm-replace-local' && nostrConflict">
            <div class="notice notice-warn" role="alert">
              <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
              <span>Your local wallet list ({{ nostrConflict.localNames.join(', ') }}) will be replaced by the {{ nostrConflict.selectedCount }} selected wallet{{ nostrConflict.selectedCount === 1 ? '' : 's' }}. A local wallet with the same name as a restored one is overwritten. Make sure you have your recovery phrases saved elsewhere.</span>
            </div>
            <label class="nostr-check">
              <input v-model="nostrConfirmChecked" type="checkbox" />
              <span>I have my current recovery phrases backed up.</span>
            </label>
            <div class="field">
              <label for="nostr-replace-confirm">Type REPLACE to continue</label>
              <input id="nostr-replace-confirm" v-model="nostrConfirmText" autocomplete="off" autocapitalize="characters" spellcheck="false" @keydown.enter.prevent="confirmNostrReplaceLocal" />
            </div>
            <p v-if="nostrError" class="nostr-error" role="alert">{{ nostrError }}</p>
            <div class="button-pair">
              <button type="button" class="btn btn-ghost" @click="backNostrToSelection">Back</button>
              <button type="button" class="btn btn-danger" :disabled="!nostrReplaceLocalConfirmed" @click="confirmNostrReplaceLocal">Replace Local Wallets</button>
            </div>
          </template>

          <!-- Finished -->
          <template v-else>
            <p class="nostr-success"><FontAwesomeIcon :icon="['fas', 'circle-check']" /> {{ nostrResult.title }}</p>
            <ul class="nostr-lines">
              <li v-for="line in nostrResult.lines" :key="line">{{ line }}</li>
            </ul>
            <p v-if="nostrFlow === 'backup'" class="hint">Keep your vault passphrase somewhere safe. It cannot be reset, and the backup needs both it and your Nostr key.</p>
            <button type="button" class="btn btn-primary btn-block" @click="closeNostr">Done</button>
          </template>
        </div>
      </div>
    </div>

    <output v-if="toastVisible" class="toast" aria-live="polite">{{ toastMessage }}</output>
  </main>
</template>

<style src="./styles/app.css"></style>
