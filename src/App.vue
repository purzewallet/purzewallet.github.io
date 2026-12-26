<script setup lang="ts">
import DappBrowser from './components/DappBrowser.vue';
import type { Dapp } from './types/dapp';
import { refDebounced, useLocalStorage, watchDebounced } from '@vueuse/core';
import { fuzzyIncludes } from './lib/fuzzyMatch';
import { useWindowedList } from './composables/useWindowedList';
import { useListAnimation } from './composables/useListAnimation';
import { addTokenLock, describeLockSources, emptyLockBreakdown, lockSources, splitBalance, type LockBreakdown, type LockSource } from './lib/defi/lockBreakdown';
import { installSheetBehavior } from './lib/sheetBehavior';
import { consolidateTx, type ActivityKind } from './lib/activity';
import NumberFlow from '@number-flow/vue';
import { provide, computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from 'vue';
import { BaseWallet, Config, DefaultProvider, HDWallet, NetworkType, TestNetHDWallet, TestNetWallet, TokenMintRequest, TokenSendRequest, UnitEnum, Wallet, WatchWallet, convert } from 'mainnet-js';
import { IndexedDBProvider } from '@mainnet-cash/indexeddb-storage';
import type { IWalletKit, WalletKitTypes } from '@reown/walletkit';
import { base58AddressToLockingBytecode, binToHex, cashAddressToLockingBytecode, decodeTransaction, encodeLockingBytecodeP2pkh, hexToBin, lockingBytecodeToCashAddress, secp256k1, sha256 } from '@bitauth/libauth';
import type { WcSignMessageRequest, WcSignTransactionRequest } from '@bch-wc2/interfaces';
import { buildOwnAccountIndexScanCandidates, DERIVATION_PATHS, DERIVATION_SCAN_CANDIDATES, type DerivationPathType, OWN_ACCOUNT_INDEX_GAP_LIMIT, parseDerivationPath, resolveDerivationPaths } from './lib/derivation';
import UiSelect from './components/UiSelect.vue';
import InstallApp from './components/InstallApp.vue';
import InfoHint from './components/InfoHint.vue';
import AutopilotLogo from './components/AutopilotLogo.vue';
import AutopilotMarketPanel from './components/AutopilotMarketPanel.vue';
import PriceDisplayBar from './components/PriceDisplayBar.vue';
import HistoryClearBar, { type HistoryClearScope } from './components/HistoryClearBar.vue';
import { buildWalletList, forEachWithLimit, isWalletEmpty, parseWalletFigures, serializeWalletFigures, type SavedWalletFigures, type WalletListFilter, type WalletListRow } from './lib/walletList';
import { GRID_MONITOR_GAP_MS, GRID_TRADE_SPACING_MS, gridBelowFloor, gridDropGuard, type GridDropGuard } from './lib/defi/gridSafety';
import { assistFindings, applyAssistPatch, AUTOPILOT_FUND_SHARE_CHIPS, fundFromSharePercent, fundSharePercent, projectAutopilotPlan, spendableBreakdown, type AssistFinding } from './lib/defi/autopilotAssist';
import { tuningSuggestions, type TuningSuggestion } from './lib/autopilotHistory';
import { autopilotHoldBlocksOrder, observeAutopilot, observeTrading, rebaseGridReference, type AutopilotWatch, type TradingWatch } from './lib/defi/autopilotResume';
import { deleteReport, notePick, recordAutopilot, recordGrid, recordLimit, runReports, saveReports } from './lib/runRecorder';
import { ADDRESS_PLACEHOLDER, CUSTOM_EXPLORER_STORAGE_KEY, DEFAULT_EXPLORER_ID, EXPLORER_STORAGE_KEY, EXPLORERS, TX_PLACEHOLDER, explorerAddressUrl, explorerTxUrl, isExplorerId, isValidExplorerTemplate, readCustomExplorer, readSavedExplorerId, saveCustomExplorer, saveExplorerId, type CustomExplorer, type ExplorerId } from './lib/explorers';
import DerivationPicker, { type DerivationChoice } from './components/DerivationPicker.vue';
import AssetIcon from './components/AssetIcon.vue';
import OrderRowSparkline from './components/OrderRowSparkline.vue';
import ScanFundsCard from './components/ScanFundsCard.vue';
import type { SwapToken } from './components/SwapSheet.vue';
import type { FundPreview } from './components/FundAdjustSheet.vue';
import type { TransferHoldings, TransferRequest } from './components/WalletTransferSheet.vue';
import { findDustCandidates, summariseDustSelection, type DustCandidate } from './lib/dustCleanup';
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
import { fetchPoolSpotPriceText, getLivePoolSnapshot, subscribePoolSpotPrice } from './lib/defi/cauldronSpotPrice';
import { compactDecimalText, formatCompactTokenAmount, formatCompactUsdPrice, formatPriceDecimalText, groupThousands, type PriceDecimals } from './lib/format/compactNumber';
import type { CauldronGroup } from './components/CauldronTab.vue';
import type { CauldronFeesView, CauldronWithdrawPreview } from './components/CauldronWithdrawSheet.vue';
import type { DepositInput, DepositTokenOption, DepositView } from './components/CauldronDepositSheet.vue';
import { useCauldron, type CauldronContext } from './composables/useCauldron';
import { cauldronChainPublicKeyHashes, fetchCauldronPools, mapConcurrent, positionValueSats, publicKeyHashFromAddress, totalValueSats, type CauldronPosition, type CauldronUtxo } from './lib/defi/cauldronPools';
import { formatFixedDecimal, isLimitPriceTriggered, isTradeWithinLimit, MAX_PRICE_IMPACT_BPS, LIMIT_PRICE_DECIMALS, LIMIT_PRICE_SCALE, limitOrderMarketRelation, limitPriceFromMarketOffset, marketPriceBchScaledFromSatsPerUnit, maxSpendAtLimitSats, parseFixedDecimal, type LimitOrder, type LimitOrderSide } from './lib/defi/limitOrderMath';
import { CAULDRON_TOKEN_LIST_BROWSE_LIMIT, fetchCauldronPriceHistory, fetchCauldronTokenMarket, fetchCauldronTokens, fetchCauldronTokensByIds, isCauldronTokenId, type CauldronListedToken, type CauldronTokenMarket } from './lib/defi/cauldronTokenList';
import { autoSpotGridCanStopAndSell, autoSpotGridExitLabel, autoSpotGridHoldingAmountRaw, autoSpotGridExitReason, autoSpotGridPendingTradeExpired, autoSpotGridPendingTriggers, autoSpotGridRangeState, sellFromAutoSpotGridLots, autoSpotGridTradeLimitPrice, autoSpotGridTradeToleranceBps, justSoldGridLine, AUTO_GRID_ROUND_FEE_SATS, autoSpotGridRoundGainSats, balancedAutoSpotGridIntervals, planAutoSpotGrid, AUTO_GRID_ARMED_RETRY_WINDOW_MS, AUTO_GRID_DEFAULT_INTERVALS, AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT, AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT, AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS, AUTO_GRID_PRESETS, AUTO_GRID_TRADE_TOLERANCE_OPTIONS, autoSpotGridPreset, type AutoSpotGridPresetId, calculateAutoSpotGridPnlSats, calculateGridLevels, GRID_PRICE_DECIMALS, maxAutoSpotGridIntervalsForInvestment, minAutoSpotGridInvestmentSats, LEGACY_GRID_PRICE_DECIMALS, gridPriceBchScaledFromUsd, marketPriceUsdScaledFromSatsPerUnit, satsToUsdCents, suggestAutoSpotGridPriceRange, tokenAmountForBchBudgetSats, usdCentsToSats, type AutoSpotGrid, type AutoSpotGridExitReason, type AutoSpotGridLot, type AutoSpotGridPendingTrigger, type AutoSpotGridTrade } from './lib/defi/autoSpotGrid';
import { fetchPoolTokenReserveRaw, clearPoolTokenReserveCache } from './lib/defi/cauldronPoolDepth';
import { recommendationCandidates, scoreRecommendation, topRecommendations, type RecommendationResult } from './lib/defi/pickerRecommendation';
import { AUTOPILOT_BLOCK_AFTER_EXIT_MS, AUTOPILOT_BLOCK_AFTER_NO_FILL_MS, AUTOPILOT_DEFAULT_BUY_TIMEOUT_MINUTES, AUTOPILOT_DEFAULT_MAX_LOSS_PERCENT, AUTOPILOT_DEFAULT_MIN_TVL_BCH, AUTOPILOT_DEFAULT_PATIENCE_HOURS, AUTOPILOT_DEFAULT_ROUND_GAIN_PERCENT, AUTOPILOT_DEFAULT_ROUND_STOP_PERCENT, AUTOPILOT_DEFAULT_TARGET_PERCENT, AUTOPILOT_ENTRY_PREMIUM_BPS, AUTOPILOT_HISTORY_HOURS_AGO, AUTOPILOT_HISTORY_LIMIT, AUTOPILOT_LOW_TVL_WARNING_SATS, AUTOPILOT_MIN_24H_MOVE_PERCENT, AUTOPILOT_MIN_POOL_SUPPLY_SHARE_PERCENT, AUTOPILOT_ROUND_FEE_SATS, autopilotBuyAccounting, autopilotBuyLimitPriceScaled, autopilotOrderNeedsRecovery, autopilotSellAccounting, canAllowBelowMinTvl, autopilotConfigFromSettings, autopilotInputFromConfig, autopilotExitLimitPriceScaled, canEditAutopilotRun, parseAutopilotEdit, autopilotSellLimitPriceScaled, autopilotSettingsFromConfig, averagePriceScaled, decideAutopilotSell, evaluateAutopilotCandidate, formatSharePercent, hasBuyTimedOut, holdingValueSats, isAutopilotGoalReached, isQuietCandidate, isAutopilotTokenBlocked, lossCapFloorSats, matchAutopilotPreset, parseAutopilotSettings, parseStoredAutopilotRun, poolSupplySharePercent, pruneAutopilotBlocked, rankAutopilotCandidates, scoreAutopilotHistory, sortByMovement, suggestAutopilotPresets, targetGainSats, topMoverCategories, type AutopilotCandidate, type AutopilotPreset, type AutopilotPresetId, type AutopilotRoundOutcome, type AutopilotRoundRecord, type AutopilotRun, type AutopilotSettings, type AutopilotSettingsInput } from './lib/defi/autopilot';
import { planAutopilotFundChange, planGridFundChange } from './lib/defi/fundEdit';
import { useNostrVault } from './composables/useNostrVault';
import { checkImportCandidate, duplicateToast, readExistingFingerprints, samePathWarning, type ImportCandidate } from './lib/duplicateWallet';
import { normalizeMnemonic, normalizePrivateKey, parseWalletId, splitPath } from './lib/walletIdentity';
import type { AllocationEntry } from './components/WalletAllocationChart.vue';
import type { ConnectProtocol } from './components/wizardconnect/WizardConnectConnect.vue';

// Loaded on demand: each of these only renders after the person opens that tab, chart or dialog,
// so their code stays out of the first download (important on mobile data).
// Sheets that open on demand load on first use, so the first screen has less code to download.
const RunReportSheet = defineAsyncComponent(() => import('./components/RunReportSheet.vue'));
const AutopilotHistorySheet = defineAsyncComponent(() => import('./components/AutopilotHistorySheet.vue'));
const SwapSheet = defineAsyncComponent(() => import('./components/SwapSheet.vue'));
const FundAdjustSheet = defineAsyncComponent(() => import('./components/FundAdjustSheet.vue'));
const WalletTransferSheet = defineAsyncComponent(() => import('./components/WalletTransferSheet.vue'));
const RecipientQrScanner = defineAsyncComponent(() => import('./components/RecipientQrScanner.vue'));
const CauldronTab = defineAsyncComponent(() => import('./components/CauldronTab.vue'));
const CauldronWithdrawSheet = defineAsyncComponent(() => import('./components/CauldronWithdrawSheet.vue'));
const CauldronDepositSheet = defineAsyncComponent(() => import('./components/CauldronDepositSheet.vue'));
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
import { parseRecipientQrPayload } from './lib/recipientQr';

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
  /** `sats` is a real figure (fetched now or saved earlier), not a placeholder. */
  known?: boolean;
  hasTokens?: boolean;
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
type OverlayScreen = 'none' | 'wallet-tools' | 'wallet-list' | 'token-list' | 'send-asset' | 'mint-nft' | 'swap' | 'wallet-transfer' | 'limit-order' | 'orders-picker' | 'autopilot' | 'manage-wallet' | 'create-import' | 'about' | 'receive' | 'notifications' | 'allocation-chart' | 'activity' | 'dust-cleanup';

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

type ActivityChip = {
  key: string;
  category: string;
  direction: 'sent' | 'received';
  text: string;
};

type ActivityRow = {
  hash: string;
  kind: ActivityKind;
  title: string;
  icon: string;
  pending: boolean;
  timeText: string;
  bchText: string;
  bchDirection: 'sent' | 'received';
  chips: ActivityChip[];
  visibleChips: number;
};

// Room on the chip line, counted in characters (each chip also costs some for its icon and padding).
const ACTIVITY_CHIP_BUDGET = 33;
const ACTIVITY_CHIP_OVERHEAD = 4;

const WALLETCONNECT_PROJECT_ID = '3fd234b8e2cd0e1da4bc08a0011bbf64';
const TOKEN_NAME_CACHE_STORAGE_KEY = 'slim.tokenNameCache.v2';
const TOKEN_METADATA_RETRY_MS = 60_000;
const USD_RATE_CACHE_STORAGE_KEY = 'slim.usdRateCache.v1';
const FIAT_RATE_CACHE_STORAGE_KEY = 'slim.fiatRateCache.v1';
const FIAT_CURRENCY_STORAGE_KEY = 'slim.fiatCurrency.v1';
const HIDDEN_TOKEN_CATEGORIES_STORAGE_KEY = 'slim.hiddenTokenCategories.v1';
const COINPAPRIKA_BCH_TICKER_URL = 'https://api.coinpaprika.com/v1/tickers/bch-bitcoin-cash';
const FAVORITE_TOKEN_CATEGORIES_STORAGE_KEY = 'slim.favoriteTokenCategories.v1';
const DASHBOARD_ASSET_SORT_STORAGE_KEY = 'purze.dashboardAssetSort.v1';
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
import VerifiedBadge from './components/VerifiedBadge.vue';
import ExplorerLink from './components/ExplorerLink.vue';
import TxList from './components/TxList.vue';
import { groupTradeHistory, type HistoryEntry } from './lib/tradeHistoryGroups';
import { readRejectedTxLog } from './lib/rejectedTxLog';
import OrdersSummaryCard from './components/OrdersSummaryCard.vue';
import { parseSwapLink, toknCapEmbedUrl, toknCapTokenUrl } from './lib/tokncap';
const LIMIT_ORDERS_STORAGE_KEY = 'purze.limitOrders.v1';
const AUTO_SPOT_GRIDS_STORAGE_KEY = 'purze.autoSpotGrids.v1';
const LIMIT_ORDER_CHECK_INTERVAL_MS = 15_000;
const MAX_TRADING_WALLETS_IN_FLIGHT = 3;
const LIMIT_ORDER_RECHECK_AFTER_FILL_MS = 5_000;
const LIMIT_ORDER_REFERENCE_REFRESH_INTERVAL_MS = 60_000;
const AUTO_GRID_ENTRY_SLIPPAGE_BPS = 200n;
// While a grid trade is waiting for the quote to clear its limit, look again soon instead of after a full interval.
const LIMIT_ORDER_PENDING_RECHECK_MS = 5_000;
const AUTO_GRID_EXIT_SLIPPAGE_BPS = 500n;
// How long the rest of a split initial buy may stay priced out before the grid starts with what it has.
const AUTO_GRID_SEED_STALL_MS = 60_000;
// Autopilot skips a token whose pool can only take less than this share of the round's budget.
const AUTOPILOT_MIN_FIT_PERCENT = 20n;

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
const activeWallet = ref<ActiveWallet | null>(null) as Ref<ActiveWallet | null>; // keep the wallet classes’ own types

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
const manageShortcutView = ref<'all' | 'paths' | 'scan' | 'backup'>('all');
const APP_VERSION = __APP_VERSION__;
// Split "1.7.0-beta.1" into the core version and an optional pre-release label.
const APP_VERSION_PARTS = (() => {
  const m = /^(\d+\.\d+\.\d+)(?:-([A-Za-z]+)(?:\.(\d+))?)?/.exec(APP_VERSION);
  if (!m) return { core: APP_VERSION, label: '' };
  return { core: m[1], label: m[2] ? (m[3] ? `${m[2]} ${m[3]}` : m[2]) : '' };
})();
const APP_VERSION_CORE = APP_VERSION_PARTS.core;
const APP_PRERELEASE_LABEL = APP_VERSION_PARTS.label;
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
const walletToolsOpen = ref(false);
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
  walletNfts.value = {};
  walletCauldron.value = {};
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
const recipientQrScannerOpen = ref(false);
const recipientQrError = ref('');
const tokenSendHistory = ref<TokenHistoryItem[]>([]);
const isLoadingTokenSendHistory = ref(false);
const tokenSendHistoryError = ref('');
const isSendingFunds = ref(false);
/** Persistent error shown inside the send/burn sheet (the toast alone disappears after 5s and is skipped when the text repeats). */
const sendFormError = ref('');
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
const limitOrderExpiry = ref<'none' | '24h' | '7d'>('none');
const autoSpotGridEnabled = ref(false);
const autoSpotGridLowUsd = ref('');
const autoSpotGridHighUsd = ref('');
const autoSpotGridQuantity = ref(String(AUTO_GRID_DEFAULT_INTERVALS));
const autoSpotGridInvestmentUsd = ref('');
const autoSpotGridTakeProfitPercent = ref(AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT);
const autoSpotGridStopLossPercent = ref(AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT);
const autoSpotGridTradeToleranceBpsValue = ref(AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS);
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
const tokenMetadataAttempts = new Map<string, number>();
const tokenMetadataInFlight = new Map<string, Promise<TokenMetadata>>();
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
const notificationVisibleCount = ref(8);
const notificationPageSize = ref(8);

const filteredNotificationEvents = computed(() => {
  const byType = notificationEvents.value.filter((item) => notificationSettings.value[item.type]);
  if (notificationListFilter.value === 'unread') {
    return byType.filter((i) => !i.read);
  }
  return byType;
});

const displayedNotifications = computed(() => filteredNotificationEvents.value.slice(0, notificationVisibleCount.value));
const notificationGroups = computed(() => {
  const groups: Array<{ key: string; label: string; items: NotificationEventItem[] }> = [];
  for (const item of displayedNotifications.value) {
    const date = new Date(item.createdAt);
    const key = Number.isNaN(date.getTime()) ? 'unknown' : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    const label = formatNotificationDay(item.createdAt);
    const current = groups[groups.length - 1];
    if (current?.key === key) current.items.push(item);
    else groups.push({ key, label, items: [item] });
  }
  return groups;
});

watch([notificationListFilter, filteredNotificationEvents], () => {
  notificationVisibleCount.value = notificationPageSize.value;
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
type DashboardAssetSort = 'name' | 'value' | 'amount';

function readDashboardAssetSort(): DashboardAssetSort {
  try {
    const value = localStorage.getItem(DASHBOARD_ASSET_SORT_STORAGE_KEY);
    return value === 'value' || value === 'amount' ? value : 'name';
  } catch {
    return 'name';
  }
}

const dashboardAssetSort = ref<DashboardAssetSort>(readDashboardAssetSort());
const dashToolsExpanded = ref(false);

function setDashboardAssetSort(value: DashboardAssetSort) {
  dashboardAssetSort.value = value;
  try {
    localStorage.setItem(DASHBOARD_ASSET_SORT_STORAGE_KEY, value);
  } catch {
    // Applies for this session when storage is unavailable.
  }
}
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

function enableNftMintingFromViewer() {
  try {
    localStorage.setItem(NFT_MINTING_STORAGE_KEY, 'true');
    enableNftMinting.value = true;
    status.value = 'NFT minter enabled. The NFT transaction still requires review and confirmation.';
  } catch {
    enableNftMinting.value = true;
    status.value = 'NFT minter enabled for this session. Browser storage is unavailable.';
  }
}

const wcUri = ref('');
const wizUri = ref('');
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

/** Single-address wallet for an exact BIP44 candidate path, including change-chain addresses. */
function walletAtDerivationPath(seed: string, fullPath: string): Promise<Wallet | TestNetWallet> {
  const WalletClass = (isChipnet.value ? TestNetWallet : Wallet) as unknown as typeof Wallet;
  const network = isChipnet.value ? 'testnet' : 'mainnet';
  return WalletClass.fromId(`seed:${network}:${seed}:${fullPath}`);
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
  const value = tokenFiatValue(token);
  return {
    key: `asset-token-${token.category}`,
    kind: 'token',
    displayName: token.displayName,
    symbol: token.symbol,
    iconUri: token.iconUri,
    usdValueText: value === null ? 'Unpriced' : formatMarketPrice(value),
    cauldronPriceText: tokenPriceSats.value[token.category] === null || tokenPriceSats.value[token.category] === undefined
      ? 'Unpriced'
      : bchUsdRate.value === null
        ? '--'
        // The stored price is BCH sats per smallest unit; one whole token is 10^decimals of those units.
        : formatMarketPrice((tokenPriceSats.value[token.category] ?? 0) * 10 ** (token.decimals ?? 0) / 100_000_000 * bchUsdRate.value * usdToFiatRate.value),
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
const burnSendsToAddress = computed(() => isBurningToken.value && categoryHoldsNft(sendTokenCategory.value));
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

  const tokens = [...tokenAssets].sort((a, b) => {
    const aFavorite = isTokenCategoryFavorite(a.category);
    const bFavorite = isTokenCategoryFavorite(b.category);
    if (aFavorite !== bFavorite) return aFavorite ? -1 : 1;
    if (dashboardAssetSort.value === 'value') {
      const av = a.category ? tokenFiatValue(tokenList.value.find((token) => token.category === a.category)!) : null;
      const bv = b.category ? tokenFiatValue(tokenList.value.find((token) => token.category === b.category)!) : null;
      return (bv ?? -1) - (av ?? -1);
    }
    if (dashboardAssetSort.value === 'amount') return (b.fungibleAmount ?? 0n) > (a.fungibleAmount ?? 0n) ? 1 : -1;
    return a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' });
  });
  return [bchAsset, ...tokens];
});

// --- All assets sheet: search, favorites filter, compact rows ---------------
type AssetListFilter = 'all' | 'favorites';
const assetListQuery = ref('');
const assetListQueryDebounced = refDebounced(assetListQuery, 150);
const assetListFilter = ref<AssetListFilter>('all');
const expandedAssetKey = ref<string | null>(null);
const assetSortSelectOptions: SelectOption[] = [
  { value: 'value', label: 'Value' },
  { value: 'name', label: 'Name' },
  { value: 'amount', label: 'Amount' },
];

function onAssetSortChange(value: string) {
  setDashboardAssetSort(value === 'name' || value === 'amount' ? value : 'value');
}

const filteredAssetItems = computed<AssetItem[]>(() => {
  const query = assetListQueryDebounced.value.trim().toLocaleLowerCase();
  return assetItems.value.filter((asset) => {
    if (assetListFilter.value === 'favorites' && !(asset.kind === 'token' && isTokenCategoryFavorite(asset.category))) return false;
    if (!query) return true;
    // Names forgive typos; the token id must match exactly as typed.
    return fuzzyIncludes(asset.displayName, query) || fuzzyIncludes(asset.symbol ?? '', query) || (asset.category ?? '').toLocaleLowerCase().includes(query);
  });
});

const assetScrollEl = ref<HTMLElement | null>(null);
const assetListEl = ref<HTMLElement | null>(null);
const assetWindow = useWindowedList({ count: computed(() => filteredAssetItems.value.length), scrollEl: assetScrollEl, listEl: assetListEl, estimateSize: 62, gap: 8, threshold: 30 });
const windowedAssetRows = computed(() => assetWindow.windowed(filteredAssetItems.value));
useListAnimation(assetListEl, assetWindow.enabled);

const favoriteAssetCount = computed(() => assetItems.value.filter((asset) => asset.kind === 'token' && isTokenCategoryFavorite(asset.category)).length);

function toggleAssetRowMenu(key: string) {
  expandedAssetKey.value = expandedAssetKey.value === key ? null : key;
}

const pricedTokenValues = computed(() =>
  visibleTokenList.value.flatMap((token) => {
    const value = tokenFiatValue(token);
    return value === null ? [] : [value];
  }),
);
const dashboardPortfolioFiat = computed<number | null>(() => {
  if (isChipnet.value || fiatBalance.value === null) return null;
  const valuedTokens = visibleTokenList.value.filter((token) => token.fungibleAmount > 0n);
  if (pricedTokenValues.value.length !== valuedTokens.length) return null;
  return fiatBalance.value + pricedTokenValues.value.reduce((sum, value) => sum + value, 0);
});
const dashboardAvailableBchSats = computed(() => unlockedBchSats.value);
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
    .map((item): TokenSendHistoryRow | null => {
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
  .map((item): BchSendHistoryRow | null => {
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
    } as NotificationOptions & { renotify?: boolean });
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

function notificationTone(item: NotificationEventItem): 'neutral' | 'success' | 'warn' {
  if (/(failed|failure|error|interrupted|attention|required|cancelled)/i.test(`${item.label} ${item.message}`)) return 'warn';
  if (/(received|sent|filled|completed|sold|bought|minted)/i.test(`${item.label} ${item.message}`)) return 'success';
  return 'neutral';
}

function notificationDescription(item: NotificationItem): string {
  if (item.settingKey === 'sendFunds') return 'Outgoing BCH and token transfers';
  if (item.settingKey === 'receiveFunds') return 'Incoming BCH and token transfers';
  if (item.settingKey === 'walletConnectApproval') return 'Connection and signing requests';
  return 'Limit orders, grids and Autopilot';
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
  closeNotificationMenu();
  if (item.type === 'tradingActivity') {
    openOrdersOverview();
  } else if (item.type === 'walletConnectApproval' && wcNeedsReview.value) {
    wcReviewOpen.value = true;
  } else {
    openActivitySheet();
  }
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
  // Use the path captured when the click happened. Buttons like "Show more" disappear from the page
  // as soon as the list re-renders, and a removed element is no longer "inside" anything, so a
  // contains() check made afterwards would wrongly count that click as an outside click.
  const path = event.composedPath();
  if (notificationMenuEl.value && (path.includes(notificationMenuEl.value) || notificationMenuEl.value.contains(target))) return;
  if (notificationsModalEl.value && (path.includes(notificationsModalEl.value) || notificationsModalEl.value.contains(target))) return;
  closeNotificationMenu();
}

function onReceiveAddressTypeChange(value: string) {
  receiveAddressType.value = value === 'token' ? 'token' : 'bch';
}

function openWalletListModal() {
  walletModalView.value = 'wallets';
  walletListQuery.value = '';
  walletListFilter.value = 'all';
  showEmptyWallets.value = false;
  activeOverlayScreen.value = 'wallet-list';
  void refreshWalletListFigures();
}

function openWalletTools() {
  activeOverlayScreen.value = 'wallet-tools';
}

function closeWalletTools() {
  if (activeOverlayScreen.value === 'wallet-tools') activeOverlayScreen.value = 'none';
}

function openDappConnections() {
  closeWalletTools();
  connectProtocol.value = wizard.enabled.value && wizardWalletIsHd.value ? 'wizardconnect' : 'walletconnect';
  openWalletConnectModal({ focus: true });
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
  assetListQuery.value = '';
  assetListFilter.value = 'all';
  expandedAssetKey.value = null;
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
const wizardInputRef = ref<{ focusInput?: () => void; openManual?: () => void } | null>(null);
const wizClipboardFilled = ref(false);
const dappConnectionCount = computed(() => wcSessionCount.value + wizard.liveSessions.value.length);
const dappConnectionTitle = computed(() => {
  if (wcNeedsReview.value) return 'Approval required';
  if (wcHasOutOfSyncSession.value) return 'Connection needs attention';
  if (dappConnectionCount.value > 0) return `${dappConnectionCount.value} dApp${dappConnectionCount.value === 1 ? '' : 's'} connected`;
  return 'Not connected';
});

async function pasteDappUri(protocol: ConnectProtocol) {
  try {
    const text = (await navigator.clipboard?.readText?.())?.trim() ?? '';
    if (!text) {
      status.value = 'No connection link found on the clipboard';
      return;
    }
    if (protocol === 'wizardconnect') {
      wizUri.value = text;
    } else {
      wcUri.value = text;
    }
  } catch {
    status.value = 'Clipboard access was not available. Paste the link into the field manually.';
  }
}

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
const swapLockedBchSats = computed<bigint>(() => (lockedBchSats.value < bchBalance.value ? lockedBchSats.value : bchBalance.value));

function toSwapToken(token: TokenSummary): SwapToken {
  return {
    category: token.category,
    name: token.displayName,
    symbol: token.symbol,
    decimals: token.decimals,
    balanceRaw: unlockedTokenAmount(token.fungibleAmount, token.category),
    lockedRaw: lockedTokenAmountFor(token.category),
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
    expiresAt: typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt) && value.expiresAt > 0
      ? value.expiresAt
      : undefined,
    lastPrice: typeof value.lastPrice === 'string' ? value.lastPrice : undefined,
    message: statusValue === 'executing'
      ? 'Purze closed or reloaded while this order was executing. Check wallet activity before resuming.'
      : typeof value.message === 'string' ? value.message : undefined,
    transactionIds,
    ...(typeof value.filledTokenRaw === 'string' && /^\d+$/.test(value.filledTokenRaw) ? { filledTokenRaw: value.filledTokenRaw } : {}),
    ...(typeof value.filledBchSats === 'string' && /^\d+$/.test(value.filledBchSats) ? { filledBchSats: value.filledBchSats } : {}),
    ...(typeof value.feeSats === 'string' && /^\d+$/.test(value.feeSats) ? { feeSats: value.feeSats } : {}),
    ...(typeof value.autopilotRunId === 'string' ? { autopilotRunId: value.autopilotRunId } : {}),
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
    || (value.tradeToleranceBps !== undefined && (
      typeof value.tradeToleranceBps !== 'number'
      || !Number.isInteger(value.tradeToleranceBps)
      || value.tradeToleranceBps < 0
      || value.tradeToleranceBps > 500
    ))
    || (value.levelPricesBch !== undefined && (
      !Array.isArray(value.levelPricesBch)
      || value.levelPricesBch.length !== gridQuantity + 1
      || !value.levelPricesBch.every((price) => typeof price === 'string' && /^[1-9]\d*$/.test(price))
    ))
    || (value.lastPriceBchScaled !== undefined && (
      typeof value.lastPriceBchScaled !== 'string'
      || !/^[1-9]\d*$/.test(value.lastPriceBchScaled)
    ))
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
    tradeToleranceBps: typeof value.tradeToleranceBps === 'number' ? value.tradeToleranceBps : undefined,
    initialMarketPriceUsdScaled: upgradeLegacyGridScaled(value.initialMarketPriceUsdScaled, legacyScale) as string,
    levelPricesBch: Array.isArray(value.levelPricesBch) ? value.levelPricesBch as string[] : undefined,
    lastPriceBchScaled: typeof value.lastPriceBchScaled === 'string' ? value.lastPriceBchScaled : undefined,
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

function autopilotReservedBchSats(walletName: string): bigint {
  const run = autopilotRun.value;
  if (!run || run.walletName !== walletName || !autopilotIsLive(run)) return 0n;
  const activeBuyReservation = limitOrders.value
    .filter((order) =>
      order.autopilotRunId === run.id
      && order.walletName === walletName
      && order.side === 'buy'
      && limitOrderLocksFunds(order),
    )
    .reduce((sum, order) => sum + safeMaxSpendAtLimitSats(order), 0n);
  const cash = BigInt(run.cashSats);
  return cash > activeBuyReservation ? cash - activeBuyReservation : 0n;
}

function autopilotReservedTokenAmounts(walletName: string): Record<string, bigint> {
  const run = autopilotRun.value;
  const round = run?.round;
  if (!run || run.walletName !== walletName || !autopilotIsLive(run) || !round?.tokenAmountRaw) return {};
  const alreadyLockedBySell = limitOrders.value
    .filter((order) =>
      order.autopilotRunId === run.id
      && order.walletName === walletName
      && order.category === round.category
      && order.side === 'sell'
      && limitOrderLocksFunds(order),
    )
    .reduce((sum, order) => sum + BigInt(order.amountRaw), 0n);
  const held = BigInt(round.tokenAmountRaw);
  return alreadyLockedBySell >= held ? {} : { [round.category.toLowerCase()]: held - alreadyLockedBySell };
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
    + autopilotReservedBchSats(walletName)
    + AUTO_GRID_INITIAL_FEE_BUFFER_SATS;
  return totalAvailableBchSats > requiredSats ? totalAvailableBchSats - requiredSats : 0n;
}

// --- Funds locked by open limit orders and Auto Spot Grids ---------------------------------------
// Orders and grids spend straight from the wallet's own coins when they trigger, so nothing is escrowed.
// To stop a manual send or swap from taking those funds away, the app treats them as locked: user-started
// sends and swaps may only use what is left over. The order and grid engines themselves are not limited.
function limitOrderLocksFunds(order: LimitOrder): boolean {
  return ['active', 'executing', 'failed', 'interrupted'].includes(order.status);
}

function safeMaxSpendAtLimitSats(order: LimitOrder): bigint {
  try {
    return maxSpendAtLimitSats(BigInt(order.amountRaw), parseFixedDecimal(order.limitPriceBch, LIMIT_PRICE_DECIMALS), order.decimals);
  } catch {
    return 0n;
  }
}

/** What the open limit orders and Auto Spot Grids of ONE wallet have locked, whichever wallet is active. */
function lockedFundsForWallet(walletName: string): { bchSats: bigint; tokens: Record<string, bigint> } {
  const tokens: Record<string, bigint> = {};
  if (isChipnet.value || !walletName) return { bchSats: 0n, tokens };
  const orders = limitOrders.value.filter((order) => order.walletName === walletName && limitOrderLocksFunds(order));
  const buyOrdersSats = orders
    .filter((order) => order.side === 'buy')
    .reduce((sum, order) => sum + safeMaxSpendAtLimitSats(order), 0n);
  const gridSats = reservedAutoSpotGridBchSats(walletName);
  // Sell orders need a little BCH for miner fees; grids already include their own buffer.
  const sellFeeSats = gridSats === 0n && orders.some((order) => order.side === 'sell') ? AUTO_GRID_INITIAL_FEE_BUFFER_SATS : 0n;
  const add = (category: string, amount: bigint) => {
    const key = category.toLowerCase();
    tokens[key] = (tokens[key] ?? 0n) + amount;
  };
  for (const order of orders) {
    if (order.side === 'sell') add(order.category, BigInt(order.amountRaw));
  }
  for (const grid of autoSpotGrids.value) {
    if (grid.walletName !== walletName || !gridReservesBch(grid)) continue;
    for (const lot of grid.lots) {
      if (lot.status === 'holding') add(grid.category, BigInt(lot.amountRaw));
    }
  }
  for (const [category, amount] of Object.entries(autopilotReservedTokenAmounts(walletName))) {
    add(category, amount);
  }
  return { bchSats: buyOrdersSats + gridSats + sellFeeSats + autopilotReservedBchSats(walletName), tokens };
}

/**
 * The same locked funds as lockedFundsForWallet, split by what holds them (limit orders, Spot Grids, Autopilot).
 * Display only: nothing that decides what can be spent reads this.
 */
function lockBreakdownForWallet(walletName: string): LockBreakdown {
  const result = emptyLockBreakdown();
  if (isChipnet.value || !walletName) return result;
  const orders = limitOrders.value.filter((order) => order.walletName === walletName && limitOrderLocksFunds(order));
  const gridSats = reservedAutoSpotGridBchSats(walletName);
  result.bch.limit = orders.filter((order) => order.side === 'buy').reduce((sum, order) => sum + safeMaxSpendAtLimitSats(order), 0n)
    + (gridSats === 0n && orders.some((order) => order.side === 'sell') ? AUTO_GRID_INITIAL_FEE_BUFFER_SATS : 0n);
  result.bch.grid = gridSats;
  result.bch.autopilot = autopilotReservedBchSats(walletName);
  for (const order of orders) {
    if (order.side === 'sell') addTokenLock(result, order.category, 'limit', BigInt(order.amountRaw));
  }
  for (const grid of autoSpotGrids.value) {
    if (grid.walletName !== walletName || !gridReservesBch(grid)) continue;
    for (const lot of grid.lots) {
      if (lot.status === 'holding') addTokenLock(result, grid.category, 'grid', BigInt(lot.amountRaw));
    }
  }
  for (const [category, amount] of Object.entries(autopilotReservedTokenAmounts(walletName))) {
    addTokenLock(result, category, 'autopilot', amount);
  }
  return result;
}

const activeLockBreakdown = computed(() => lockBreakdownForWallet(activeWalletName.value ?? ''));

const activeLockedFunds = computed(() => lockedFundsForWallet(activeWalletName.value ?? ''));
const lockedBchSats = computed<bigint>(() => activeLockedFunds.value.bchSats);
const lockedTokenAmounts = computed<Record<string, bigint>>(() => activeLockedFunds.value.tokens);

function lockedTokenAmountFor(category: string | undefined): bigint {
  if (!category) return 0n;
  return lockedTokenAmounts.value[category.toLowerCase()] ?? 0n;
}

function unlockedTokenAmount(total: bigint, category: string | undefined): bigint {
  const free = total - lockedTokenAmountFor(category);
  return free > 0n ? free : 0n;
}

const unlockedBchSats = computed<bigint>(() => {
  const free = bchBalance.value - lockedBchSats.value;
  return free > 0n ? free : 0n;
});

// --- Transfer between saved wallets (the active wallet is not switched) -------------------------
const walletTransferFrom = ref('');

function openWalletTransfer(fromName?: string) {
  if (wallets.value.length < 2) {
    status.value = 'Add a second wallet to transfer between wallets';
    return;
  }
  walletTransferFrom.value = fromName && getWalletMeta(fromName) ? fromName : activeWalletName.value ?? wallets.value[0].name;
  activeOverlayScreen.value = 'wallet-transfer';
}

function closeWalletTransfer() {
  if (activeOverlayScreen.value === 'wallet-transfer') activeOverlayScreen.value = 'none';
}

// The active wallet's own instance is reused so its coin state never disagrees with itself.
async function walletInstanceFor(name: string): Promise<ActiveWallet> {
  if (name === activeWalletName.value && activeWallet.value) return activeWallet.value;
  const meta = getWalletMeta(name);
  if (!meta) throw new Error(`Wallet ${name} could not be found`);
  return await openNamedWallet(meta.type, name);
}

function walletHasExecutingTrade(name: string): boolean {
  return limitOrders.value.some((order) => order.walletName === name && order.status === 'executing')
    || autoSpotGrids.value.some((grid) => grid.walletName === name && grid.status === 'executing');
}

async function transferLoadHoldings(name: string): Promise<TransferHoldings> {
  const wallet = await walletInstanceFor(name);
  const utxos = await wallet.getUtxos();
  let pureBchSats = 0n;
  let pureUtxoCount = 0;
  const totals = new Map<string, bigint>();
  for (const utxo of utxos) {
    if (!utxo.token) {
      pureBchSats += utxo.satoshis;
      pureUtxoCount += 1;
    } else if (utxo.token.amount > 0n) {
      totals.set(utxo.token.category, (totals.get(utxo.token.category) ?? 0n) + utxo.token.amount);
    }
  }
  const missing = [...totals.keys()].filter((category) => !tokenNameCache.value[category]);
  if (missing.length > 0) {
    await Promise.all(missing.map((category) => fetchTokenName(category)));
    persistTokenNameCache();
  }
  const locked = lockedFundsForWallet(name);
  return {
    pureBchSats,
    lockedBchSats: locked.bchSats,
    pureUtxoCount,
    busy: walletHasExecutingTrade(name),
    tokens: [...totals.entries()].map(([category, balanceRaw]) => {
      const meta = tokenNameCache.value[category];
      return {
        category,
        name: meta?.name ?? fallbackTokenName(category),
        symbol: meta?.symbol,
        decimals: meta?.decimals ?? 0,
        iconUri: meta?.iconUri,
        balanceRaw,
        lockedRaw: locked.tokens[category.toLowerCase()] ?? 0n,
      };
    }),
  };
}

async function transferResolveAddress(name: string, tokenAware: boolean): Promise<string> {
  const wallet = await walletInstanceFor(name);
  const primary = getPrimaryAddresses(wallet);
  return tokenAware ? primary.tokenAddress : primary.address;
}

async function transferExecute(request: TransferRequest): Promise<{ txId?: string }> {
  if (request.from === request.to) throw new Error('Choose two different wallets');
  if (walletHasExecutingTrade(request.from)) throw new Error(`${request.from} has an order or grid trading right now. Try again in a moment.`);
  const wallet = await walletInstanceFor(request.from);
  // Check against fresh coins and the current locks, not what the sheet showed a minute ago.
  const utxos = await wallet.getUtxos();
  const locked = lockedFundsForWallet(request.from);
  const pureBchSats = utxos.reduce((sum, utxo) => (!utxo.token ? sum + utxo.satoshis : sum), 0n);

  if (request.kind === 'bch') {
    if (request.sats + locked.bchSats > pureBchSats) {
      const free = pureBchSats > locked.bchSats ? pureBchSats - locked.bchSats : 0n;
      throw new Error(locked.bchSats > 0n
        ? `${formatBchFromSats(locked.bchSats)} ${bchTicker.value} is locked by open orders and grids in ${request.from}. You can move up to ${formatBchFromSats(free)} ${bchTicker.value}.`
        : `${request.from} does not have enough ${bchTicker.value}.`);
    }
    // sendMax empties every plain coin, so it is only safe when nothing is locked.
    const { txId } = request.max && locked.bchSats === 0n
      ? await wallet.sendMax(request.toAddress)
      : await wallet.send([{ cashaddr: request.toAddress, value: request.sats }]);
    pushNotification('sendFunds', `You moved ${formatBchFromSats(request.sats)} ${bchTicker.value} from ${request.from} to ${request.to}.`);
    return { txId };
  }

  const held = utxos.reduce((sum, utxo) => (utxo.token?.category === request.category ? sum + utxo.token.amount : sum), 0n);
  const lockedTokens = locked.tokens[request.category.toLowerCase()] ?? 0n;
  const meta = tokenNameCache.value[request.category];
  const decimals = meta?.decimals ?? 0;
  const symbol = meta?.symbol ?? meta?.name ?? fallbackTokenName(request.category);
  if (request.amount + lockedTokens > held) {
    const free = held > lockedTokens ? held - lockedTokens : 0n;
    throw new Error(lockedTokens > 0n
      ? `${formatTokenAmount(lockedTokens, decimals)} ${symbol} is locked by open orders and grids in ${request.from}. You can move up to ${formatTokenAmount(free, decimals)} ${symbol}.`
      : `${request.from} does not have enough ${symbol}.`);
  }
  const { txId } = await wallet.send([
    new TokenSendRequest({ cashaddr: request.toAddress, category: request.category, amount: request.amount }),
  ]);
  pushNotification('sendFunds', `You moved ${formatTokenAmount(request.amount, decimals)} ${symbol} from ${request.from} to ${request.to}.`);
  return { txId };
}

function onWalletTransferDone(payload: { from: string; to: string }) {
  const refresh = async () => {
    if (payload.from === activeWalletName.value || payload.to === activeWalletName.value) {
      await refreshBalancesAndTokens();
    }
    await Promise.all([loadWalletBalanceEntry(payload.from), loadWalletBalanceEntry(payload.to)]);
  };
  void refresh();
  setTimeout(() => void refresh(), 4000);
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
  limitOrderExpiry.value = 'none';
  limitOrderQuoteText.value = '';
  isQuotingLimitOrder.value = false;
  autoSpotGridEnabled.value = false;
  autoSpotGridLowUsd.value = '';
  autoSpotGridHighUsd.value = '';
  autoSpotGridQuantity.value = String(AUTO_GRID_DEFAULT_INTERVALS);
  autoSpotGridInvestmentUsd.value = '';
  autoSpotGridTakeProfitPercent.value = AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT;
  autoSpotGridStopLossPercent.value = AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT;
  autoSpotGridTradeToleranceBpsValue.value = AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS;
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
  focusedTradeId.value = null;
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
      const inAutopilot = activeOverlayScreen.value === 'autopilot';
      // Autopilot looks at every pool that could meet the user's minimum liquidity, not just the biggest few.
      const limit = queryText ? (inAutopilot ? AUTOPILOT_SEARCH_LIMIT : undefined) : (inAutopilot ? AUTOPILOT_SCAN_LIMIT : CAULDRON_TOKEN_LIST_BROWSE_LIMIT);
      results = await fetchCauldronTokens(CAULDRON_INDEXER_URL, { query: queryText, limit, signal: controller.signal });
    }
    if (requestId !== ordersPickerRequestId) return;
    ordersPickerResults.value = results;
    const tvl = { ...ordersPickerTvlSats.value };
    for (const token of results) if (token.tvlSats !== undefined) tvl[token.category] = token.tvlSats;
    ordersPickerTvlSats.value = tvl;
    void hydrateOrdersPickerMetadata(results, requestId);
    void hydrateOrdersPickerMarket(requestId);
    // The list may arrive after the chip was already tapped, so run its checks now that there is data.
    if (ordersPickerFilter.value === 'reco') void hydrateOrdersPickerReco();
    else if (ordersPickerFilter.value === 'movers7d') void hydrateOrdersPickerWeek();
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
  // In Autopilot, pools under the user's minimum liquidity can never be picked, so skip their price lookups.
  const autopilotFloor = activeOverlayScreen.value === 'autopilot' ? Number(autopilotMinTvlSats.value) : null;
  const needsLookup = (category: string) => now - (ordersPickerMarketFetchedAt.get(category) ?? 0) > ORDERS_PICKER_MARKET_TTL_MS;
  const aboveFloor = categories
    .filter((category) => autopilotFloor === null || (ordersPickerTvlSats.value[category] ?? Infinity) >= autopilotFloor)
    .filter(needsLookup);
  // Pools under the minimum are listed as "Not usable" cards the user may still tick, so price the deepest few.
  const belowFloor = autopilotFloor === null ? [] : categories
    .filter((category) => (ordersPickerTvlSats.value[category] ?? Infinity) < autopilotFloor)
    .sort((a, b) => (ordersPickerTvlSats.value[b] ?? 0) - (ordersPickerTvlSats.value[a] ?? 0))
    .slice(0, AUTOPILOT_BELOW_MIN_LOOKUPS)
    .filter(needsLookup);
  const queue = [...aboveFloor, ...belowFloor];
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
  const weekly = ordersPickerFilter.value === 'movers7d';
  const change = category ? (weekly ? ordersPickerWeek.value[category] : ordersPickerMarket.value[category]?.change24hPercent) : null;
  if (change === null || change === undefined || !Number.isFinite(change)) return null;
  const rounded = Math.abs(change) >= 100 ? Math.round(change) : Math.round(change * 10) / 10;
  return {
    text: `${rounded > 0 ? '+' : ''}${rounded}% ${weekly ? '7d' : '24h'}`,
    tone: rounded > 0 ? 'positive' : rounded < 0 ? 'negative' : '',
  };
}

// 24h price change for the tokens the wallet holds, shown beside each token on the dashboard like BCH's.
// It shares the price cache of the orders picker (same indexer, same 60 second freshness), so a token that was
// just looked up there is not fetched twice. Refreshes when the held tokens change and every few minutes.
const HELD_TOKEN_MARKET_MAX = 40;
const HELD_TOKEN_MARKET_REFRESH_MS = 5 * 60_000;
let heldTokenMarketRun = 0;

async function refreshHeldTokenMarkets(): Promise<void> {
  if (isChipnet.value || document.hidden) return;
  const run = ++heldTokenMarketRun;
  const now = Date.now();
  const queue = tokenList.value
    .map((token) => token.category)
    .slice(0, HELD_TOKEN_MARKET_MAX)
    .filter((category) => now - (ordersPickerMarketFetchedAt.get(category) ?? 0) > ORDERS_PICKER_MARKET_TTL_MS);
  const worker = async () => {
    for (let category = queue.shift(); category; category = queue.shift()) {
      if (run !== heldTokenMarketRun) return;
      try {
        const market = await fetchCauldronTokenMarket(CAULDRON_INDEXER_URL, category, Date.now() / 1000);
        if (run !== heldTokenMarketRun) return;
        ordersPickerMarketFetchedAt.set(category, Date.now());
        ordersPickerMarket.value = { ...ordersPickerMarket.value, [category]: market };
      } catch {
        // Network hiccup: this token just shows no percentage until the next refresh.
      }
    }
  };
  await Promise.all(Array.from({ length: ORDERS_PICKER_MARKET_CONCURRENCY }, worker));
}

const HELD_TOKEN_PUMP_THRESHOLD_PERCENT = 10;

function heldTokenChange(asset: AssetItem): { text: string; tone: 'positive' | 'negative' | '' } | null {
  if (asset.kind !== 'token' || !asset.category || isChipnet.value) return null;
  const change = ordersPickerMarket.value[asset.category]?.change24hPercent;
  if (change === null || change === undefined || !Number.isFinite(change)) return null;
  const fixed = change.toFixed(2);
  const value = Number(fixed);
  if (value === 0) return null;
  return {
    text: `${value > 0 ? '+' : ''}${groupThousands(value === 0 ? '0.00' : fixed)}%`,
    tone: value > 0 ? 'positive' : value < 0 ? 'negative' : '',
  };
}

function isHeldTokenPumping(asset: AssetItem): boolean {
  if (asset.kind !== 'token' || !asset.category || isChipnet.value) return false;
  const change = ordersPickerMarket.value[asset.category]?.change24hPercent;
  return typeof change === 'number' && Number.isFinite(change) && change >= HELD_TOKEN_PUMP_THRESHOLD_PERCENT;
}

watch(() => tokenList.value.map((token) => token.category).join(','), () => void refreshHeldTokenMarkets());
const heldTokenMarketTimer = window.setInterval(() => void refreshHeldTokenMarkets(), HELD_TOKEN_MARKET_REFRESH_MS);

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
type OrdersPickerFilter = 'reco' | 'movers' | 'movers7d' | 'steady' | 'wallet' | 'registered' | 'tvl';
const ORDERS_PICKER_FILTERS: { id: OrdersPickerFilter; label: string; hint: string }[] = [
  { id: 'reco', label: 'Purze picks', hint: 'A plain checklist, not AI and not advice. Ranks tokens by pool depth, 24h swing, moving up and down rather than one way, and steady trading.' },
  { id: 'movers', label: 'Top movers', hint: 'Biggest 24h price moves among tokens with real liquidity. Grids need a token that is moving.' },
  { id: 'movers7d', label: '7d movers', hint: 'Biggest moves over the last 7 days among the deepest pools. Checked from each token\'s price history, so it takes a few seconds.' },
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

// Price samples for one token, oldest first. Autopilot passes this function a list of "hours ago" points
// (AUTOPILOT_HISTORY_HOURS_AGO), so a list is tried first; a plain number of hours is the fallback in case
// that is what the indexer wrapper expects. Entries may be numbers or objects with a price; anything that is
// not a positive number is dropped. Returns [] when neither form gives usable data.
async function fetchPickerPriceSeries(category: string, hoursAgoOldestFirst: number[]): Promise<number[]> {
  const nowSeconds = Date.now() / 1000;
  const attempts: Array<() => Promise<unknown>> = [
    () => fetchCauldronPriceHistory(CAULDRON_INDEXER_URL, category, nowSeconds, hoursAgoOldestFirst as never),
    () => fetchCauldronPriceHistory(CAULDRON_INDEXER_URL, category, nowSeconds, Math.max(...hoursAgoOldestFirst) as never),
  ];
  for (const attempt of attempts) {
    try {
      const raw = await attempt();
      if (!Array.isArray(raw)) continue;
      const prices = raw
        .map((entry: unknown) => {
          if (typeof entry === 'number') return entry;
          if (entry && typeof entry === 'object') {
            const record = entry as Record<string, unknown>;
            const value = record.priceSats ?? record.price ?? record.value;
            return typeof value === 'number' ? value : Number(value);
          }
          return NaN;
        })
        .filter((value) => Number.isFinite(value) && value > 0);
      if (prices.length >= 2) return prices;
    } catch (error) {
      console.warn('Picker price history failed for', category, error);
    }
  }
  return [];
}

// 7-day change per token, worked out from price history (the list only has 24h). Only the deepest pools
// are checked, a few at a time, and each answer is kept for ten minutes.
const ordersPickerWeek = ref<Record<string, number | null>>({});
const isLoadingOrdersPickerWeek = ref(false);
const ordersPickerWeekFetchedAt = new Map<string, number>();
const ORDERS_PICKER_WEEK_CANDIDATES = 24;
const ORDERS_PICKER_WEEK_CONCURRENCY = 4;
const ORDERS_PICKER_WEEK_TTL_MS = 10 * 60_000;
const ORDERS_PICKER_WEEK_HOURS = 168;
const ordersPickerWeekChecked = ref(0);
const ordersPickerWeekFailed = ref(0);

async function hydrateOrdersPickerWeek() {
  const requestId = ordersPickerRequestId;
  const now = Date.now();
  const queue = ordersPickerRanked.value
    .filter((entry) => entry.tvl !== undefined && entry.tvl >= ORDERS_PICKER_MIN_TVL_SATS)
    .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0))
    .slice(0, ORDERS_PICKER_WEEK_CANDIDATES)
    .map((entry) => entry.token.category)
    .filter((category) => now - (ordersPickerWeekFetchedAt.get(category) ?? 0) > ORDERS_PICKER_WEEK_TTL_MS);
  if (queue.length === 0) return;
  ordersPickerWeekChecked.value = 0;
  ordersPickerWeekFailed.value = 0;
  isLoadingOrdersPickerWeek.value = true;
  const worker = async () => {
    for (let category = queue.shift(); category; category = queue.shift()) {
      if (requestId !== ordersPickerRequestId || ordersPickerFilter.value !== 'movers7d') return;
      try {
        const prices = await fetchPickerPriceSeries(category, [ORDERS_PICKER_WEEK_HOURS, 120, 72, 48, 24, 12, 6, 1]);
        ordersPickerWeekChecked.value += 1;
        if (prices.length === 0) {
          ordersPickerWeekFailed.value += 1;
          continue;
        }
        const start = prices[0];
        const latest = ordersPickerMarket.value[category]?.priceSats ?? prices[prices.length - 1];
        const change = start && latest ? ((latest - start) / start) * 100 : null;
        ordersPickerWeekFetchedAt.set(category, Date.now());
        ordersPickerWeek.value = { ...ordersPickerWeek.value, [category]: change };
      } catch {
        // One token failing is fine: it just does not appear in the list.
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: ORDERS_PICKER_WEEK_CONCURRENCY }, worker));
  } finally {
    if (requestId === ordersPickerRequestId) isLoadingOrdersPickerWeek.value = false;
  }
}

// Purze picks: candidates are the deepest pools plus the biggest 24h movers; each gets its last 24h of
// prices and is scored by the plain rules in lib/defi/pickerRecommendation.ts. Kept for ten minutes.
const ordersPickerReco = ref<Record<string, RecommendationResult | null>>({});
const isLoadingOrdersPickerReco = ref(false);
const ordersPickerRecoFetchedAt = new Map<string, number>();
const ORDERS_PICKER_RECO_CONCURRENCY = 4;
const ORDERS_PICKER_RECO_TTL_MS = 10 * 60_000;
const ordersPickerRecoChecked = ref(0);
const ordersPickerRecoFailed = ref(0);

async function hydrateOrdersPickerReco() {
  const requestId = ordersPickerRequestId;
  const now = Date.now();
  const queue = recommendationCandidates(
    ordersPickerRanked.value.map((entry) => ({ category: entry.token.category, tvlSats: entry.tvl, change24hPercent: entry.change })),
  ).filter((category) => now - (ordersPickerRecoFetchedAt.get(category) ?? 0) > ORDERS_PICKER_RECO_TTL_MS);
  if (queue.length === 0) return;
  ordersPickerRecoChecked.value = 0;
  ordersPickerRecoFailed.value = 0;
  isLoadingOrdersPickerReco.value = true;
  const worker = async () => {
    for (let category = queue.shift(); category; category = queue.shift()) {
      if (requestId !== ordersPickerRequestId || ordersPickerFilter.value !== 'reco') return;
      try {
        const prices = await fetchPickerPriceSeries(category, [24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 3, 2, 1]);
        ordersPickerRecoChecked.value += 1;
        if (prices.length === 0) {
          ordersPickerRecoFailed.value += 1;
          continue;
        }
        const latest = ordersPickerMarket.value[category]?.priceSats;
        if (typeof latest === 'number' && latest > 0) prices.push(latest);
        const result = scoreRecommendation({ category, tvlSats: ordersPickerTvlSats.value[category] ?? 0, prices });
        ordersPickerRecoFetchedAt.set(category, Date.now());
        ordersPickerReco.value = { ...ordersPickerReco.value, [category]: result };
      } catch {
        // One token failing just leaves it out of the list.
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: ORDERS_PICKER_RECO_CONCURRENCY }, worker));
  } finally {
    if (requestId === ordersPickerRequestId) isLoadingOrdersPickerReco.value = false;
  }
}

function ordersPickerRecoTone(score: number): 'good' | 'ok' | 'low' {
  return score >= 70 ? 'good' : score >= 50 ? 'ok' : 'low';
}

function ordersPickerRecoFor(category?: string): RecommendationResult | null {
  return category ? ordersPickerReco.value[category] ?? null : null;
}

watch(ordersPickerFilter, (filter) => {
  if (filter === 'movers7d') void hydrateOrdersPickerWeek();
  if (filter === 'reco') void hydrateOrdersPickerReco();
});

// Forget what was fetched for the chip that is showing and look again.
function refreshOrdersPickerFilter() {
  if (ordersPickerFilter.value === 'reco') {
    ordersPickerRecoFetchedAt.clear();
    ordersPickerReco.value = {};
    void hydrateOrdersPickerReco();
  } else if (ordersPickerFilter.value === 'movers7d') {
    ordersPickerWeekFetchedAt.clear();
    ordersPickerWeek.value = {};
    void hydrateOrdersPickerWeek();
  } else {
    void loadOrdersPickerTokens();
  }
}

const ordersPickerFilterRows = computed<AssetItem[]>(() => {
  switch (ordersPickerFilter.value) {
    case 'wallet':
      return ordersPickerWalletRows.value;
    case 'reco': {
      const listed = new Set(ordersPickerResults.value.map((token) => token.category));
      const scored = Object.values(ordersPickerReco.value).filter((result): result is RecommendationResult => result !== null && listed.has(result.category));
      return topRecommendations(scored)
        .map((result) => ordersPickerResults.value.find((token) => token.category === result.category))
        .filter((token): token is CauldronListedToken => !!token)
        .map((token) => ordersPickerAssetItem(token));
    }
    case 'movers7d':
      return ordersPickerRanked.value
        .filter((entry) => {
          const week = ordersPickerWeek.value[entry.token.category];
          return week !== null && week !== undefined && Number.isFinite(week) && entry.tvl !== undefined && entry.tvl >= ORDERS_PICKER_MIN_TVL_SATS;
        })
        .sort((a, b) => Math.abs(ordersPickerWeek.value[b.token.category] as number) - Math.abs(ordersPickerWeek.value[a.token.category] as number))
        .slice(0, ORDERS_PICKER_FILTER_ROW_LIMIT)
        .map((entry) => ordersPickerAssetItem(entry.token));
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
const ordersPickerFilterPrefersGrid = computed(() => ordersPickerFilter.value === 'movers' || ordersPickerFilter.value === 'movers7d' || ordersPickerFilter.value === 'steady');

function ordersPickerRowSub(asset: AssetItem): string {
  if (ordersPickerPreparing.value === asset.category) return 'Checking token details…';
  if (ordersPickerFilter.value === 'reco') {
    const reco = ordersPickerRecoFor(asset.category);
    if (reco) return reco.reasons.length ? reco.reasons.join(' · ') : 'Passes the checks';
  }
  if (ordersPickerFilter.value === 'wallet') return `${tokenTicker(asset)} · ${assetAmountLabel(asset)}`;
  return asset.symbol || `${asset.category?.slice(0, 8)}…`;
}

const ordersPickerFilterEmptyText = computed(() => {
  if (ordersPickerFilter.value === 'wallet') return 'You do not hold any tokens yet.';
  if (isLoadingOrdersPicker.value) return 'Loading Cauldron tokens…';
  if (ordersPickerFilter.value === 'registered') return 'No registered tokens found yet. Registry lookups may still be loading.';
  if (ordersPickerFilter.value === 'reco') {
    if (isLoadingOrdersPickerReco.value) return 'Checking pool depth and the last 24 hours of prices…';
    if (ordersPickerRecoChecked.value > 0 && ordersPickerRecoFailed.value === ordersPickerRecoChecked.value) return 'Could not read price history from Cauldron. Tap Refresh to try again.';
    return 'No token passes the checks right now: none has both deep liquidity and a clear 24h swing. Tap Refresh to check again.';
  }
  if (ordersPickerFilter.value === 'movers7d') {
    if (isLoadingOrdersPickerWeek.value) return 'Checking 7-day price history…';
    if (ordersPickerWeekChecked.value > 0 && ordersPickerWeekFailed.value === ordersPickerWeekChecked.value) return 'Could not read price history from Cauldron. Tap Refresh to try again.';
    return 'Nothing to show yet. Tap Refresh to check again.';
  }
  if (ordersPickerFilter.value === 'movers' || ordersPickerFilter.value === 'steady') return 'Waiting for prices… nothing matches yet.';
  return 'No Cauldron tokens found.';
});

// Which wallets have something running for this token, e.g. "LimitOrder_Tester · Savings ×2".
function ordersPickerRunningWalletsText(category?: string): string {
  if (!category) return '';
  const counts = new Map<string, number>();
  const add = (walletName: string) => counts.set(walletName, (counts.get(walletName) ?? 0) + 1);
  for (const grid of autoSpotGrids.value) {
    if (grid.category === category && !isAutoSpotGridFinished(grid)) add(grid.walletName);
  }
  for (const order of limitOrders.value) {
    if (order.category === category && isLimitOrderRunning(order)) add(order.walletName);
  }
  return [...counts.entries()].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(' · ');
}

function ordersPickerRunningCount(category?: string): number {
  if (!category) return 0;
  return autoSpotGrids.value.filter((grid) => grid.category === category && !isAutoSpotGridFinished(grid)).length
    + limitOrders.value.filter((order) => order.category === category && isLimitOrderRunning(order)).length;
}

// --- Autopilot (experimental) ---------------------------------------------
// Autopilot (experimental): repeats buy / sell rounds on limit orders until the fund has grown by the
// user's target gain. See lib/defi/autopilot.ts for the rules and the run section below for the runner.
const AUTOPILOT_SETTINGS_STORAGE_KEY = 'purze.autopilot.settings.v1';

function loadAutopilotSettingsInput(): AutopilotSettingsInput {
  const defaults: AutopilotSettingsInput = {
    fundBch: '',
    targetKind: 'percent',
    targetValue: AUTOPILOT_DEFAULT_TARGET_PERCENT,
    maxLossPercent: AUTOPILOT_DEFAULT_MAX_LOSS_PERCENT,
    minTvlBch: AUTOPILOT_DEFAULT_MIN_TVL_BCH,
    roundGainPercent: AUTOPILOT_DEFAULT_ROUND_GAIN_PERCENT,
    roundStopPercent: AUTOPILOT_DEFAULT_ROUND_STOP_PERCENT,
    patienceHours: AUTOPILOT_DEFAULT_PATIENCE_HOURS,
    buyTimeoutMinutes: AUTOPILOT_DEFAULT_BUY_TIMEOUT_MINUTES,
  };
  try {
    const raw = localStorage.getItem(AUTOPILOT_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const value = JSON.parse(raw) as Record<string, unknown>;
    const text = (field: unknown, fallback: string) => typeof field === 'string' && field.length <= 40 ? field : fallback;
    return {
      fundBch: text(value.fundBch, defaults.fundBch),
      targetKind: value.targetKind === 'bch' ? 'bch' : 'percent',
      targetValue: text(value.targetValue, defaults.targetValue),
      maxLossPercent: text(value.maxLossPercent, defaults.maxLossPercent),
      minTvlBch: text(value.minTvlBch, defaults.minTvlBch),
      roundGainPercent: text(value.roundGainPercent, defaults.roundGainPercent),
      roundStopPercent: text(value.roundStopPercent, defaults.roundStopPercent),
      patienceHours: text(value.patienceHours, defaults.patienceHours),
      buyTimeoutMinutes: text(value.buyTimeoutMinutes, defaults.buyTimeoutMinutes),
    };
  } catch {
    return defaults;
  }
}

const autopilotInput = ref<AutopilotSettingsInput>(loadAutopilotSettingsInput());
const autopilotError = ref('');

// Tap the (i) next to a setting to read what it does. One shared note keeps the form short on a phone,
// where hover tooltips do not exist.
type AutopilotHelpKey = 'fund' | 'minTvl' | 'target' | 'roundGain' | 'roundStop' | 'patience' | 'buyTimeout' | 'maxLoss';
const AUTOPILOT_HELP: Record<AutopilotHelpKey, string> = {
  fund: 'The BCH Autopilot may trade with. It never spends more than this, whatever else the wallet holds. Keep a little extra BCH in the wallet for miner fees.',
  minTvl: 'Only tokens with at least this much BCH in their pool are used. Thinner pools are riskier: your own trades move the price more.',
  target: 'Autopilot stops, with everything back in BCH, once the fund has grown by this much. Choose % of the fund or a BCH amount.',
  roundGain: 'Each round sells this far above what it paid. The sell target also covers estimated miner fees.',
  roundStop: 'If a token falls this far below the price paid, the round is closed at market and Autopilot moves on. A sale at market can fill below the current price on a thin pool.',
  patience: 'If a sell has not filled after this many hours, the round is closed at market so money is never stuck in one token.',
  buyTimeout: `A buy that has not filled after this many minutes is cancelled and another token is picked. Buys are placed at most ${formatFixedDecimal(AUTOPILOT_ENTRY_PREMIUM_BPS, 2)}% above the market so they fill right away; if the price runs away first, the buy waits until it comes back or times out.`,
  maxLoss: 'If the fund (BCH plus tokens at market) falls this far, Autopilot sells everything back to BCH and stops for good. The sale can slip on thin pools, so the real loss can be somewhat larger.',
};
const autopilotHelpKey = ref<AutopilotHelpKey | null>(null);

function toggleAutopilotHelp(key: AutopilotHelpKey) {
  autopilotHelpKey.value = autopilotHelpKey.value === key ? null : key;
}

watch(autopilotInput, (value) => {
  try {
    localStorage.setItem(AUTOPILOT_SETTINGS_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Settings persistence is best effort.
  }
}, { deep: true });

const autopilotParsed = computed<{ ok: true; settings: AutopilotSettings; warnings: string[] } | { ok: false; error: string }>(() => {
  try {
    const result = parseAutopilotSettings(autopilotInput.value);
    return { ok: true, settings: result.settings, warnings: result.warnings };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
});

// A blank fund is just "not filled in yet", so only show an error once the user has typed something.
const autopilotSettingsError = computed(() =>
  !autopilotParsed.value.ok && autopilotInput.value.fundBch.trim() !== '' ? autopilotParsed.value.error : '',
);

// Wallet-aware presets: size a low / moderate / high risk setup from the BCH this wallet can really use
// (balance minus open-order and grid reserves and a fee buffer, the same number startAutopilot checks).
const autopilotUsableSats = computed<bigint>(() =>
  activeWalletName.value ? availableForNewAutoSpotGridSats(bchBalance.value, activeWalletName.value) : 0n,
);
const autopilotSuggestion = computed(() => suggestAutopilotPresets(autopilotUsableSats.value));
const autopilotActivePresetId = computed<AutopilotPresetId | null>(() =>
  matchAutopilotPreset(autopilotInput.value, autopilotSuggestion.value.presets),
);

function applyAutopilotPreset(preset: AutopilotPreset) {
  autopilotInput.value = { ...preset.input };
  autopilotConsent.value = false; // a new setup always needs a fresh authorization
  autopilotError.value = '';
}

// --- Setup assistant: spendable allowance, fund quick-picks, plan preview, one-tap fixes, tuning from history ---
// Everything here only reads numbers and fills form text. The form is still validated by parseAutopilotSettings
// and the consent box is still needed before anything runs.
const autopilotSpendOpen = ref(false);
const autopilotSpendable = computed(() => {
  const name = activeWalletName.value;
  if (!name) return null;
  return spendableBreakdown({
    balanceSats: bchBalance.value,
    ordersSats: reservedLimitOrderBchSatsForAutoGrid(name),
    gridsSats: reservedAutoSpotGridBchSats(name),
    autopilotSats: autopilotReservedBchSats(name),
    feeBufferSats: AUTO_GRID_INITIAL_FEE_BUFFER_SATS,
  });
});
const autopilotFundChips = computed(() =>
  [...AUTOPILOT_FUND_SHARE_CHIPS.map((percent) => ({ label: `${percent}%`, percent })), { label: 'Max', percent: 100 }]
    .map((chip) => ({ ...chip, sats: fundFromSharePercent(autopilotUsableSats.value, chip.percent) }))
    .filter((chip): chip is { label: string; percent: number; sats: bigint } => chip.sats !== null),
);
const autopilotFundShareText = computed(() => {
  if (!autopilotParsed.value.ok || autopilotUsableSats.value <= 0n) return '';
  return `${Math.round(fundSharePercent(autopilotParsed.value.settings.fundSats, autopilotUsableSats.value))}% of what this wallet can use`;
});
function setAutopilotFundFromChip(sats: bigint) {
  autopilotInput.value = { ...autopilotInput.value, fundBch: formatFixedDecimal(sats, 8) };
  autopilotConsent.value = false;
}
const autopilotPlan = computed(() => (autopilotParsed.value.ok ? projectAutopilotPlan(autopilotParsed.value.settings) : null));
const autopilotAssist = computed(() => assistFindings(autopilotInput.value, {
  usableSats: autopilotUsableSats.value,
  qualifyingTokens: isLoadingOrdersPicker.value ? undefined : autopilotRows.value.length,
}));
function autopilotMoneyText(sats: bigint): string {
  const usd = bchUsdRate.value === null || isChipnet.value ? '' : ` (${formatCurrency((Number(sats) / 100_000_000) * bchUsdRate.value * usdToFiatRate.value)})`;
  return `${formatBchFromSats(sats)} BCH${usd}`;
}
function applyAutopilotFix(finding: AssistFinding | TuningSuggestion) {
  autopilotInput.value = applyAssistPatch(autopilotInput.value, finding.patch);
  autopilotConsent.value = false; // changed settings need a fresh authorization
  autopilotError.value = '';
}
const autopilotTuning = computed<TuningSuggestion[]>(() => {
  try {
    return tuningSuggestions(runReports.value, autopilotInput.value);
  } catch {
    return [];
  }
});
const showAutopilotHistory = ref(false);
const autopilotFinishedCount = computed(() => runReports.value.filter((report) => report.kind === 'autopilot' && report.endedAt).length);
function applyAutopilotAiSettings(input: AutopilotSettingsInput) {
  if (autopilotRun.value) return;
  autopilotInput.value = { ...input };
  autopilotConsent.value = false;
  autopilotError.value = '';
  showAutopilotHistory.value = false;
  status.value = 'Settings from the AI answer are filled in. Read them, then engage Autopilot if you agree.';
}

const autopilotMinTvlSats = computed(() => {
  try {
    return parseFixedDecimal(autopilotInput.value.minTvlBch, 8);
  } catch {
    return parseFixedDecimal(AUTOPILOT_DEFAULT_MIN_TVL_BCH, 8);
  }
});

// Wide scan: the indexer returns pools deepest first, so this covers everything above a sensible minimum.
const AUTOPILOT_SCAN_LIMIT = 150;
const AUTOPILOT_SEARCH_LIMIT = 60;

// Share of each token's total supply that sits in its pool, in percent (null = could not be worked out).
// Only filled for tokens that already meet the user's minimum liquidity, and only when the indexer sent a supply.
const autopilotPoolShare = ref<Record<string, number | null>>({});
const autopilotShareChecking = ref(0);
let autopilotShareRun = 0;

function autopilotSupplyRaw(category: string): bigint | null {
  const text = ordersPickerResults.value.find((token) => token.category === category)?.totalSupplyRaw;
  return text ? BigInt(text) : null;
}

async function resolveAutopilotPoolShare(category: string, run: number) {
  const supply = autopilotSupplyRaw(category);
  let share: number | null = null;
  if (supply !== null) {
    try {
      const reserve = await fetchPoolTokenReserveRaw(category);
      share = reserve === null ? null : poolSupplySharePercent(reserve, supply);
    } catch {
      share = null; // pools did not load: unknown, not "low"
    }
  }
  if (run !== autopilotShareRun) return;
  autopilotPoolShare.value = { ...autopilotPoolShare.value, [category]: share };
}

let autopilotShareRunning = false;
async function runAutopilotShareQueue() {
  if (autopilotShareRunning) return;
  autopilotShareRunning = true;
  const run = autopilotShareRun;
  autopilotShareChecking.value = 1;
  try {
    for (;;) {
      if (run !== autopilotShareRun || activeOverlayScreen.value !== 'autopilot') return;
      const todo = autopilotShareTodo.value.slice(0, 3);
      if (todo.length === 0) return;
      await Promise.all(todo.map((category) => resolveAutopilotPoolShare(category, run)));
    }
  } finally {
    autopilotShareRunning = false;
    autopilotShareChecking.value = 0;
  }
}

// Candidates that have a price, meet the user's TVL, have a known supply and no share worked out yet.
const autopilotShareTodo = computed(() => ordersPickerRanked.value
  .filter((entry) => {
    const category = entry.token.category;
    if (!entry.token.totalSupplyRaw || entry.price === null || entry.tvl === undefined) return false;
    if (BigInt(Math.floor(entry.tvl)) < autopilotMinTvlSats.value) return false;
    return !(category in autopilotPoolShare.value);
  })
  .map((entry) => entry.token.category));

watch(() => autopilotShareTodo.value.join(','), (list) => {
  if (list && activeOverlayScreen.value === 'autopilot') void runAutopilotShareQueue();
});

// Lowering the minimum liquidity brings more pools into range: fetch their prices (cached ones are skipped).
let autopilotMinTvlTimer: ReturnType<typeof setTimeout> | null = null;
watch(autopilotMinTvlSats, () => {
  if (activeOverlayScreen.value !== 'autopilot') return;
  if (autopilotMinTvlTimer) clearTimeout(autopilotMinTvlTimer);
  autopilotMinTvlTimer = setTimeout(() => void hydrateOrdersPickerMarket(ordersPickerRequestId), 500);
});

const autopilotCandidates = computed<AutopilotCandidate[]>(() => ordersPickerRanked.value.map((entry) => {
  const category = entry.token.category;
  const meta = tokenNameCache.value[category];
  const indexerDecimals = entry.token.decimals;
  const decimals = meta?.decimals ?? indexerDecimals;
  return {
    category,
    name: entry.token.name,
    symbol: entry.token.symbol,
    tvlSats: entry.tvl,
    registered: ordersPickerIsRegistered(category),
    // Same rule as the token picker: known decimals, and the registry and Cauldron must not disagree.
    decimalsConfirmed: decimals !== undefined
      && (meta === undefined || indexerDecimals === undefined || meta.decimals === indexerDecimals),
    priceSats: entry.price,
    change24hPercent: entry.change,
    poolSupplySharePercent: autopilotPoolShare.value[category],
  };
}));

// Warning-list tokens the user chose to allow. Deliberately NOT saved: a thin-supply token must be
// allowed again each time Autopilot is opened.
const autopilotAllowedAnyway = ref<Record<string, true>>({});

function toggleAutopilotAllowAnyway(category: string) {
  const next = { ...autopilotAllowedAnyway.value };
  if (next[category]) delete next[category];
  else next[category] = true;
  autopilotAllowedAnyway.value = next;
}

const autopilotEligible = computed(() => rankAutopilotCandidates(
  autopilotCandidates.value,
  { minTvlSats: autopilotMinTvlSats.value },
  new Set(Object.keys(autopilotAllowedAnyway.value)),
));

// A token that a grid or manual order also trades is still selectable: Autopilot only ever sells the exact
// amount it bought itself, and the sell step checks that the wallet holds that amount ON TOP of what the grids
// and orders have reserved (see autopilotPlaceOrder).
const autopilotSelectable = computed(() =>
  autopilotEligible.value.filter((candidate) => !autopilotExcluded.value[candidate.category]),
);

// Informational only: true when a grid or manual order also trades this token. It no longer blocks Autopilot.
function autopilotCategoryHasConflict(category: string, runId?: string): boolean {
  const normalized = category.toLowerCase();
  const orderConflict = limitOrders.value.some((order) =>
    order.category.toLowerCase() === normalized
    && limitOrderLocksFunds(order)
    && order.autopilotRunId !== runId,
  );
  const gridConflict = autoSpotGrids.value.some((grid) =>
    grid.category.toLowerCase() === normalized && gridReservesBch(grid),
  );
  return orderConflict || gridConflict;
}

// Tokens the user unchecked. They stay visible but Autopilot never picks them. Kept across sessions.
const AUTOPILOT_EXCLUDED_STORAGE_KEY = 'purze.autopilot.excluded.v1';

function loadAutopilotExcluded(): Record<string, true> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(AUTOPILOT_EXCLUDED_STORAGE_KEY) ?? '[]');
    const result: Record<string, true> = {};
    if (Array.isArray(parsed)) {
      for (const item of parsed) if (typeof item === 'string' && /^[0-9a-f]{64}$/.test(item)) result[item] = true;
    }
    return result;
  } catch {
    return {};
  }
}

const autopilotExcluded = ref<Record<string, true>>(loadAutopilotExcluded());

watch(autopilotExcluded, (value) => {
  try {
    localStorage.setItem(AUTOPILOT_EXCLUDED_STORAGE_KEY, JSON.stringify(Object.keys(value)));
  } catch {
    // Best effort.
  }
});

function toggleAutopilotToken(category: string) {
  const next = { ...autopilotExcluded.value };
  if (next[category]) delete next[category];
  else next[category] = true;
  autopilotExcluded.value = next;
}

// The token the live run's last scan chose. The preview marks only this, so it matches what Autopilot buys.
const autopilotScanPick = ref<{ runId: string; category: string } | null>(null);
const autopilotNextCategory = computed(() => {
  const run = autopilotRun.value;
  const pick = autopilotScanPick.value;
  return autopilotIsLive(run) && pick && pick.runId === run.id ? pick.category : undefined;
});

// Tokens that meet the user's minimum liquidity but whose pool holds under 10% of the total supply.
const autopilotWarnings = computed(() => autopilotCandidates.value
  .map((candidate) => ({
    category: candidate.category,
    name: candidate.symbol || candidate.name,
    tvlText: ordersPickerTvlText(candidate.category)?.replace(/^TVL /, '') ?? null,
    tvlSats: candidate.tvlSats ?? 0,
    ...evaluateAutopilotCandidate(candidate, { minTvlSats: autopilotMinTvlSats.value }),
  }))
  .filter((entry) => entry.warning)
  .sort((a, b) => b.tvlSats - a.tvlSats));

function candidateTvl(category: string): number {
  return autopilotCandidates.value.find((candidate) => candidate.category === category)?.tvlSats ?? 0;
}

// Tokens that fail a blocking check (below the minimum liquidity, no price, unconfirmed decimals).
const autopilotRejected = computed(() => autopilotCandidates.value
  .map((candidate) => ({
    category: candidate.category,
    name: candidate.symbol || candidate.name,
    ...evaluateAutopilotCandidate(candidate, { minTvlSats: autopilotMinTvlSats.value }),
  }))
  // A token whose price lookup has not finished is not "without a price" yet.
  .filter((entry) => entry.reasons.length > 0 && ordersPickerMarket.value[entry.category] !== undefined)
  .sort((a, b) => (candidateTvl(b.category)) - (candidateTvl(a.category)))
  .slice(0, 60));

// How many tokens still have a market lookup running, so "0 tokens" is not mistaken for a final answer.
const autopilotPendingMarket = computed(() => autopilotCandidates.value
  .filter((candidate) => candidate.priceSats === null
    && candidate.tvlSats !== undefined && BigInt(Math.floor(candidate.tvlSats)) >= autopilotMinTvlSats.value
    && ordersPickerMarket.value[candidate.category] === undefined).length);

// Liquidity depth measured against the user's OWN minimum (not against the deepest pool in the list):
// 1x to 3x the minimum is thin, 3x to 10x fair, 10x to 50x good, 50x or more deep. Presentation only.
function autopilotDepthTier(tvlSats: number | undefined, minTvlSats: bigint): { depthLevel: number; depthLabel: string } {
  const min = Number(minTvlSats);
  if (tvlSats === undefined || !Number.isFinite(tvlSats) || min <= 0) return { depthLevel: 0, depthLabel: '' };
  const ratio = tvlSats / min;
  if (ratio < 1) return { depthLevel: 0, depthLabel: 'Below min' };
  if (ratio < 3) return { depthLevel: 1, depthLabel: 'Thin' };
  if (ratio < 10) return { depthLevel: 2, depthLabel: 'Fair' };
  if (ratio < 50) return { depthLevel: 3, depthLabel: 'Good' };
  return { depthLevel: 4, depthLabel: 'Deep' };
}

function buildAutopilotRow(candidate: AutopilotCandidate, _maxTvlSats: number, nextCategory: string | undefined, topMovers: ReadonlySet<string>) {
  const listedByCategory = new Map(ordersPickerResults.value.map((token) => [token.category, token]));
  const listed = listedByCategory.get(candidate.category)
    ?? { category: candidate.category, name: candidate.name, symbol: candidate.symbol };
  const change = candidate.change24hPercent;
  const rounded = change === null || !Number.isFinite(change)
    ? null
    : Math.abs(change) >= 100 ? Math.round(change) : Math.round(change * 10) / 10;
  const evaluation = evaluateAutopilotCandidate(candidate, { minTvlSats: autopilotMinTvlSats.value });
  const share = candidate.poolSupplySharePercent;
  const belowMin = canAllowBelowMinTvl(candidate, { minTvlSats: autopilotMinTvlSats.value });
  const conflict = autopilotCategoryHasConflict(candidate.category);
  return {
    category: candidate.category,
    asset: ordersPickerAssetItem(listed),
    // A quiet token (no recent trading) is never selected by default and cannot be ticked: Autopilot would skip it.
    included: !autopilotExcluded.value[candidate.category] && !isQuietCandidate(candidate),
    shared: conflict,
    isNext: nextCategory === candidate.category,
    allowedAnyway: !!autopilotAllowedAnyway.value[candidate.category] && !belowMin,
    unverified: evaluation.notes.includes('unregistered'),
    volatile: evaluation.notes.includes('volatile'),
    topMover: topMovers.has(candidate.category),
    quiet: isQuietCandidate(candidate),
    // Below the minimum liquidity: the user can still tick it. Any other blocking reason cannot be overridden.
    belowMin,
    locked: evaluation.reasons.length > 0 && !belowMin,
    reasonText: evaluation.reasons.join('; '),
    shareText: share === undefined || share === null ? null : `${formatSharePercent(share)}% of supply in pool`,
    priceText: ordersPickerPriceText(candidate.category),
    tvlText: ordersPickerTvlText(candidate.category)?.replace(/^TVL /, '') ?? null,
    ...autopilotDepthTier(candidate.tvlSats, autopilotMinTvlSats.value),
    changeText: rounded === null ? null : `${rounded > 0 ? '+' : ''}${rounded}%`,
    changeTone: rounded === null ? '' : rounded > 0 ? 'positive' : rounded < 0 ? 'negative' : '',
  };
}

// One compact row per eligible token: icon and name from the registry, price, 24h move and a liquidity bar
// scaled to the deepest pool in the list, so tokens can be compared at a glance.
const autopilotMaxTvlSats = computed(() => Math.max(0, ...autopilotCandidates.value.map((candidate) => candidate.tvlSats ?? 0)));

// Tokens the user ticked below the minimum liquidity are listed with the "Not usable" cards, not here.
const autopilotRows = computed(() => {
  const nextCategory = autopilotNextCategory.value;
  const maxTvlSats = Math.max(0, ...autopilotEligible.value.map((candidate) => candidate.tvlSats ?? 0));
  const topMovers = topMoverCategories(autopilotEligible.value);
  // Biggest movers first, quiet tokens last.
  const byMovement = sortByMovement(autopilotEligible.value);
  const ordered = [...byMovement.filter((candidate) => !isQuietCandidate(candidate)), ...byMovement.filter((candidate) => isQuietCandidate(candidate))];
  return ordered
    .map((candidate) => buildAutopilotRow(candidate, maxTvlSats, nextCategory, topMovers))
    .filter((row) => !row.belowMin);
});

// The same cards for tokens that fail a check. Only a pool below the minimum liquidity can be ticked.
const autopilotBelowRows = computed(() => {
  const rejected = new Set(autopilotRejected.value.map((entry) => entry.category));
  const nextCategory = autopilotNextCategory.value;
  const belowMinTicked = autopilotCandidates.value.filter((candidate) => autopilotAllowedAnyway.value[candidate.category]
    && canAllowBelowMinTvl(candidate, { minTvlSats: autopilotMinTvlSats.value }));
  const candidates = [
    ...belowMinTicked,
    ...autopilotCandidates.value.filter((candidate) => rejected.has(candidate.category) && !autopilotAllowedAnyway.value[candidate.category]),
  ];
  const maxTvlSats = autopilotMaxTvlSats.value;
  return candidates
    .map((candidate) => buildAutopilotRow(candidate, maxTvlSats, nextCategory, new Set()))
    .sort((a, b) => Number(a.locked) - Number(b.locked) || (candidateTvl(b.category) - candidateTvl(a.category)));
});

// Ticking a token below the minimum liquidity allows it for this session only (like the thin-supply list).
function toggleAutopilotBelowMin(category: string) {
  const turningOn = !autopilotAllowedAnyway.value[category];
  toggleAutopilotAllowAnyway(category);
  if (turningOn && autopilotExcluded.value[category]) toggleAutopilotToken(category); // a ticked token must not stay excluded
}

const autopilotRowGroups = computed(() => [
  { id: 'usable' as const, rows: autopilotRows.value },
  { id: 'below' as const, rows: isLoadingOrdersPicker.value ? [] : autopilotBelowRows.value },
]);

function openAutopilot() {
  const blocker = ordersAndGridsBlocker();
  if (blocker) {
    status.value = blocker;
    return;
  }
  autopilotError.value = '';
  autopilotAllowedAnyway.value = {};
  resetAutopilotPoolShares();
  ordersPickerQuery.value = '';
  ordersPickerResults.value = [];
  ordersPickerError.value = '';
  ordersPickerPreparing.value = null;
  activeOverlayScreen.value = 'autopilot';
  // While a run exists the screen shows its status, so the token preview is not needed.
  if (!autopilotRun.value) void loadOrdersPickerTokens();
}

function resetAutopilotPoolShares() {
  autopilotShareRun++;
  autopilotPoolShare.value = {};
  clearPoolTokenReserveCache();
}

function rescanAutopilot() {
  resetAutopilotPoolShares();
  ordersPickerMarketFetchedAt.clear();
  void loadOrdersPickerTokens();
}

function closeAutopilot() {
  if (activeOverlayScreen.value === 'autopilot') activeOverlayScreen.value = 'none';
  autopilotShareRun++; // stop any pool-share lookups still running
  closeOrdersPicker(); // also stops the token-list loading this screen shares with the picker
}

// --- Autopilot run: automatic buy / sell rounds on limit orders -------------------------------------
// The run lives in the browser (survives a reload) and is advanced by a timer while Purze is open and the
// wallet is unlocked. It places ordinary limit orders (visible in the Orders list, tagged Autopilot) and
// reads their fills; the existing order engine does the trading. Autopilot keeps its own BCH ledger
// (`cashSats`) so it never spends more than the fund, whatever else the wallet holds.
const AUTOPILOT_RUN_STORAGE_KEY = 'purze.autopilot.run.v1';
const AUTOPILOT_TICK_MS = 5_000;
const AUTOPILOT_RESCAN_AFTER_EMPTY_MS = 30_000;
const AUTOPILOT_MARKET_LOOKUPS = 25;
const AUTOPILOT_BELOW_MIN_LOOKUPS = 25;
const AUTOPILOT_HISTORY_LOOKUPS = 8;

const autopilotRun = ref<AutopilotRun | null>(null);
const autopilotStarting = ref(false);
const autopilotConsent = ref(false);
const autopilotMarketScaled = ref<bigint | null>(null);
const autopilotMarketUpdatedAt = ref<number | null>(null);
let autopilotTickBusy = false;
let autopilotTimer: ReturnType<typeof setInterval> | null = null;
let autopilotNextScanAt = 0;
// What Autopilot is doing between rounds, shown on its screen. Display only; the runner does not read it.
const autopilotScanView = ref({ scanning: false, nextAt: null as number | null, finishedAt: null as number | null, note: '', pool: 0, usable: 0, active: 0, suited: 0 });
function setAutopilotScanView(changes: Partial<typeof autopilotScanView.value>) {
  autopilotScanView.value = { ...autopilotScanView.value, ...changes };
}

function loadAutopilotRun() {
  try {
    const raw = localStorage.getItem(AUTOPILOT_RUN_STORAGE_KEY);
    if (!raw) return;
    const run = parseStoredAutopilotRun(JSON.parse(raw));
    if (!run) {
      status.value = 'A saved Autopilot run could not be read and was dropped. Check your Orders list for any open orders.';
      return;
    }
    autopilotRun.value = run;
  } catch {
    autopilotRun.value = null;
  }
}

function persistAutopilotRun() {
  try {
    if (autopilotRun.value) localStorage.setItem(AUTOPILOT_RUN_STORAGE_KEY, JSON.stringify(autopilotRun.value));
    else localStorage.removeItem(AUTOPILOT_RUN_STORAGE_KEY);
  } catch {
    status.value = 'Autopilot could not save its state in this browser. Use Emergency stop if it keeps failing.';
  }
}

function updateAutopilotRun(changes: Partial<AutopilotRun>) {
  const run = autopilotRun.value;
  if (!run) return;
  autopilotRun.value = { ...run, ...changes, updatedAt: Date.now() };
  persistAutopilotRun();
}

function setAutopilotMessage(message: string) {
  if (autopilotRun.value && autopilotRun.value.message !== message) updateAutopilotRun({ message });
}

function formatSignedBch(sats: bigint): string {
  return `${sats > 0n ? '+' : sats < 0n ? '-' : ''}${formatBchFromSats(sats < 0n ? -sats : sats)}`;
}

// --- Ask before trading again after a break ----------------------------------------------------------
const AUTOPILOT_WATCH_STORAGE_KEY = 'purze.autopilotWatch.v1';
const autopilotWatch = ref<AutopilotWatch | null>(loadAutopilotWatch());

function loadAutopilotWatch(): AutopilotWatch | null {
  try {
    const value = JSON.parse(localStorage.getItem('purze.autopilotWatch.v1') ?? 'null');
    return value && typeof value.runId === 'string' && Number.isFinite(value.seenAt)
      ? { runId: value.runId, seenAt: value.seenAt, heldSince: Number.isFinite(value.heldSince) ? value.heldSince : null }
      : null;
  } catch {
    return null;
  }
}

function saveAutopilotWatch(watch: AutopilotWatch | null) {
  autopilotWatch.value = watch;
  try {
    if (watch) localStorage.setItem(AUTOPILOT_WATCH_STORAGE_KEY, JSON.stringify(watch));
    else localStorage.removeItem(AUTOPILOT_WATCH_STORAGE_KEY);
  } catch {
    // Kept in memory; a reload then judges the break from the round's own start time.
  }
}

/** Call before any Autopilot decision or trade. True while it must wait for the person. */
function autopilotIsHeld(): boolean {
  const run = autopilotRun.value;
  // Between rounds there is nothing priced in the past: the next scan reads fresh prices.
  // An Emergency stop is the person's own instruction, so it is never held.
  if (!run || run.status !== 'running' || !run.round) {
    if (autopilotWatch.value) saveAutopilotWatch(null);
    return false;
  }
  if (run.paused || tradingPaused.value) return false; // judged when resumed
  if (document.visibilityState !== 'visible') return !!autopilotWatch.value?.heldSince;
  const watch = observeAutopilot(autopilotWatch.value, run.id, run.round.phaseStartedAt, Date.now());
  saveAutopilotWatch(watch);
  return watch.heldSince !== null;
}

/** The held round, with what would happen at the current price. Null when nothing is waiting. */
const autopilotHoldPrompt = computed(() => {
  const run = autopilotRun.value;
  const watch = autopilotWatch.value;
  const round = run?.round;
  if (!run || run.status !== 'running' || run.paused || !round || watch?.runId !== run.id || watch.heldSince === null) return null;
  const name = round.symbol ?? round.name;
  const away = formatAutopilotDuration(Date.now() - watch.heldSince);
  if (round.phase === 'buying') {
    return { buying: true, ready: true, text: `Autopilot was away ${away}. The ${name} buy was priced before that.` };
  }
  const price = autopilotMarketUpdatedAt.value! > watch.heldSince ? autopilotMarketScaled.value : null;
  if (price === null || !round.entryPriceBch || !round.tokenAmountRaw) {
    return { buying: false, ready: false, text: `Autopilot was away ${away}. Getting the current ${name} price…` };
  }
  const settings = autopilotSettingsFromConfig(run.config);
  const entry = parseFixedDecimal(round.entryPriceBch, LIMIT_PRICE_DECIMALS);
  const position = autopilotOpenPosition(round);
  const change = Number(((price - entry) * 10_000n) / entry) / 100;
  // now = sellStartedAt leaves patience out: the time away never counts against the round.
  const decision = decideAutopilotSell({
    now: round.phaseStartedAt, sellStartedAt: round.phaseStartedAt, patienceMs: settings.patienceMs,
    entryPriceScaled: entry, roundStopBps: settings.roundStopBps, marketPriceScaled: price,
    tokenAmountRaw: position.tokensRaw, tokenDecimals: round.decimals,
    cashSats: BigInt(run.cashSats) + position.soldSats,
    fundSats: settings.fundSats, maxLossHundredths: settings.maxLossHundredths,
  });
  const next = round.phase === 'exiting'
    ? 'Continuing sells at the current market price.'
    : decision.kind === 'exit'
      ? `Continuing sells at market now: ${decision.text}. To keep the tokens, use Emergency stop.`
      : 'Continuing keeps your sell target and restarts the patience timer.';
  return { buying: false, ready: true, text: `Autopilot was away ${away}. ${name} is ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(2)}% from your buy. ${next}` };
});

function continueAutopilotAfterBreak() {
  const run = autopilotRun.value;
  if (!run?.round) return;
  const now = Date.now();
  updateAutopilotRun({ round: { ...run.round, phaseStartedAt: now }, message: 'Continuing with current prices…' });
  saveAutopilotWatch({ runId: run.id, seenAt: now, heldSince: null });
  void checkLimitOrders();
  void autopilotTick();
}

function rescanAutopilotAfterBreak() {
  const run = autopilotRun.value;
  const round = run?.round;
  if (!run || !round || round.phase !== 'buying') return;
  let order = limitOrders.value.find((candidate) => candidate.id === round.buyOrderId);
  if (order?.status === 'executing') return;
  // Anything already bought is kept and gets its sell target as usual.
  if (order) order = autopilotCloseSplitBuy(order);
  if (order?.status === 'filled') {
    continueAutopilotAfterBreak();
    return;
  }
  if (order?.transactionIds.length) return; // something was broadcast: leave it to the recovery checks
  if (order?.status === 'active' && !updateLimitOrder(order.id, { status: 'cancelled', message: 'Autopilot: outdated buy cancelled by you' })) return;
  updateAutopilotRun({ round: null, message: `Round ${round.n}: outdated buy cancelled, scanning again` });
  saveAutopilotWatch(null);
  autopilotNextScanAt = 0;
  void autopilotTick();
}

function autopilotIsLive(run: AutopilotRun | null): run is AutopilotRun {
  return !!run && (run.status === 'running' || run.status === 'stopping' || run.status === 'attention');
}

/** True for orders owned by a live Autopilot run. They are managed only from the Autopilot screen, so the regular
 *  order lists, Stop all and Clear history never touch them. Once the run has ended they are ordinary records again. */
function isAutopilotManagedOrder(order: LimitOrder): boolean {
  const run = autopilotRun.value;
  return !!order.autopilotRunId && !!run && run.id === order.autopilotRunId && autopilotIsLive(run);
}

function autopilotFinish(status: 'completed' | 'stopped', reason: string, retained = false) {
  const run = autopilotRun.value;
  if (!run) return;
  updateAutopilotRun({
    status,
    round: null,
    stopMode: undefined,
    stopAfterExit: undefined,
    stopAfterRound: false,
    paused: false,
    endedReason: reason,
    message: reason,
    ...(!retained ? { retainedPosition: undefined, recoveryRequired: false } : {}),
  });
  pushNotification('tradingActivity', `Autopilot ${status === 'completed' ? 'finished' : 'stopped'}: ${reason}`);
}

function autopilotAttention(message: string, recoveryRequired = false) {
  updateAutopilotRun({ status: 'attention', message, recoveryRequired });
  pushNotification('tradingActivity', `Autopilot needs attention: ${message}`);
}

function autopilotBlockToken(category: string, forMs: number) {
  const run = autopilotRun.value;
  if (!run) return;
  updateAutopilotRun({ blocked: { ...pruneAutopilotBlocked(run.blocked, Date.now()), [category]: Date.now() + forMs } });
}

type AutopilotPick = { category: string; name: string; symbol?: string; decimals: number; score: number };

// Finds the best token for the next round: meets the user's liquidity, has a price and confirmed decimals,
// is not skipped, has a history that suits short rounds, and (unless allowed) a healthy share of supply in its pool.
async function autopilotScan(run: AutopilotRun): Promise<{ pick: AutopilotPick | null; note: string }> {
  setAutopilotScanView({ scanning: true, nextAt: null, note: '', pool: 0, usable: 0, active: 0, suited: 0 });
  const settings = autopilotSettingsFromConfig(run.config);
  const now = Date.now();
  const allowed = new Set((run.allowedAnyway ?? []).filter((category) => /^[0-9a-f]{64}$/.test(category)));
  const listed = await fetchCauldronTokens(CAULDRON_INDEXER_URL, { limit: AUTOPILOT_SCAN_LIMIT });
  const pool = listed
    .filter((token) => token.tvlSats !== undefined && (BigInt(Math.floor(token.tvlSats)) >= settings.minTvlSats || allowed.has(token.category)))
    .filter((token) =>
      !autopilotExcluded.value[token.category]
      && !isAutopilotTokenBlocked(run.blocked, token.category, now),
    )
    .sort((a, b) => (b.tvlSats ?? 0) - (a.tvlSats ?? 0))
    .slice(0, AUTOPILOT_MARKET_LOOKUPS);
  setAutopilotScanView({ pool: pool.length });
  if (pool.length === 0) return { pick: null, note: 'No token meets your minimum liquidity right now' };

  type Survivor = { token: CauldronListedToken; decimals: number; priceSats: number; candidate: AutopilotCandidate };
  const survivors: Survivor[] = [];
  const queue = [...pool];
  const worker = async () => {
    for (let token = queue.shift(); token; token = queue.shift()) {
      try {
        const [market] = await Promise.all([
          fetchCauldronTokenMarket(CAULDRON_INDEXER_URL, token.category, Date.now() / 1000),
          fetchTokenName(token.category), // fills the registry cache; a failed lookup is never cached
        ]);
        // Decimals come only from the registry cache or the Cauldron list. fetchTokenName's fallback of 0 is NOT
        // trusted: sizing an order with wrong decimals would trade the wrong amount.
        const cached = tokenNameCache.value[token.category];
        const decimals = cached?.decimals ?? token.decimals;
        const candidate: AutopilotCandidate = {
          category: token.category,
          name: token.name,
          symbol: token.symbol,
          tvlSats: token.tvlSats,
          registered: !!cached?.symbol && !!cached.iconUri,
          decimalsConfirmed: decimals !== undefined && (cached === undefined || token.decimals === undefined || cached.decimals === token.decimals),
          priceSats: market.priceSats,
          change24hPercent: market.change24hPercent,
        };
        const result = evaluateAutopilotCandidate(candidate, { minTvlSats: settings.minTvlSats }, { allowBelowMinTvl: allowed.has(token.category) });
        if (result.reasons.length === 0 && market.priceSats !== null && decimals !== undefined) {
          survivors.push({ token, decimals, priceSats: market.priceSats, candidate });
        }
      } catch {
        // A token whose lookups fail is simply not a candidate this round.
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  setAutopilotScanView({ usable: survivors.length });
  if (survivors.length === 0) return { pick: null, note: 'No liquid token has a usable price right now' };

  // Activity: a token whose price has not moved in 24 h has no recent buyers or sellers, so a buy may never
  // fill and a sell may never be reached. Skip those and look at the biggest movers first.
  const active = survivors.filter((survivor) => !isQuietCandidate(survivor.candidate));
  setAutopilotScanView({ active: active.length });
  if (active.length === 0) return { pick: null, note: `No liquid token has moved more than ${AUTOPILOT_MIN_24H_MOVE_PERCENT}% in the last 24 hours (no recent trading)` };

  // Price history for the top movers, then rank by how well the history suits short rounds.
  const movers = sortByMovement(active.map((survivor) => ({ ...survivor, change24hPercent: survivor.candidate.change24hPercent, tvlSats: survivor.token.tvlSats })));
  const deepest = movers.slice(0, AUTOPILOT_HISTORY_LOOKUPS);
  const historyResults = await mapConcurrent(deepest, 4, async (survivor) => {
    const past = await fetchCauldronPriceHistory(CAULDRON_INDEXER_URL, survivor.token.category, Date.now() / 1000, AUTOPILOT_HISTORY_HOURS_AGO);
    return { survivor, history: scoreAutopilotHistory([...past, survivor.priceSats], settings.roundGainBps) };
  });
  const scored: (Survivor & { score: number; rangePct: number; trendPct: number })[] = [];
  for (const { survivor, history } of historyResults) {
    if (history.ok) scored.push({ ...survivor, score: history.score, rangePct: history.rangePercent, trendPct: history.trendPercent });
  }
  setAutopilotScanView({ suited: scored.length });
  if (scored.length === 0) return { pick: null, note: 'No token has a price history that suits short rounds right now' };
  scored.sort((a, b) => b.score - a.score || (b.token.tvlSats ?? 0) - (a.token.tvlSats ?? 0));

  // Supply check last, one token at a time, because it opens a pool connection each.
  for (const survivor of scored) {
    const supplyText = survivor.token.totalSupplyRaw;
    if (supplyText) {
      let share: number | null = null;
      try {
        const reserve = await fetchPoolTokenReserveRaw(survivor.token.category);
        share = reserve === null ? null : poolSupplySharePercent(reserve, BigInt(supplyText));
      } catch {
        share = null;
      }
      const result = evaluateAutopilotCandidate({ ...survivor.candidate, poolSupplySharePercent: share }, { minTvlSats: settings.minTvlSats }, { allowBelowMinTvl: allowed.has(survivor.token.category) });
      if (!result.eligible && !(result.warning && allowed.has(survivor.token.category))) continue;
    }
    notePick(run.id, {
      category: survivor.token.category, name: survivor.token.name, symbol: survivor.token.symbol, score: survivor.score,
      change24h: survivor.candidate.change24hPercent ?? undefined, rangePct: survivor.rangePct, trendPct: survivor.trendPct,
      tvlSats: survivor.token.tvlSats,
    });
    return {
      pick: {
        category: survivor.token.category,
        name: tokenNameCache.value[survivor.token.category]?.name ?? survivor.token.name,
        symbol: tokenNameCache.value[survivor.token.category]?.symbol ?? survivor.token.symbol,
        decimals: survivor.decimals,
        score: survivor.score,
      },
      note: '',
    };
  }
  return { pick: null, note: 'Every well-suited token has too little of its supply in its pool (warning list)' };
}

type AutopilotOrderInput = {
  category: string;
  name: string;
  symbol?: string;
  decimals: number;
  side: LimitOrderSide;
  amountRaw: bigint;
  limitPriceScaled: bigint;
};

// Creates a normal limit order for the run, with the same funds checks as a manually created order.
async function autopilotPlaceOrder(run: AutopilotRun, wallet: Wallet | HDWallet, input: AutopilotOrderInput): Promise<LimitOrder> {
  if (input.amountRaw <= 0n) throw new Error('The order amount is too small');
  const utxos = await wallet.getUtxos();
  const pureBchSats = utxos.reduce((sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum, 0n);
  const reservedBuysSats = reservedLimitOrderBchSatsForAutoGrid(run.walletName) + reservedAutoSpotGridBchSats(run.walletName);
  if (input.side === 'buy') {
    const spend = maxSpendAtLimitSats(input.amountRaw, input.limitPriceScaled, input.decimals);
    if (spend + reservedBuysSats + AUTO_GRID_INITIAL_FEE_BUFFER_SATS > pureBchSats) {
      throw new Error(`Autopilot needs about ${formatBchFromSats(spend + AUTO_GRID_INITIAL_FEE_BUFFER_SATS)} BCH free in this wallet; the rest is reserved or missing`);
    }
  } else {
    const heldTokens = utxos.reduce((sum, utxo) => {
      const token = utxo.token;
      return token?.category.toLowerCase() === input.category.toLowerCase() && !token.nft ? sum + BigInt(token.amount) : sum;
    }, 0n);
    const reservedTokens = limitOrders.value
      .filter((order) => order.walletName === run.walletName && order.category === input.category && order.side === 'sell' && limitOrderLocksFunds(order))
      .reduce((sum, order) => sum + BigInt(order.amountRaw), 0n);
    // Tokens a grid is holding in its lots are not Autopilot's to sell, even though they sit in the same wallet.
    const gridHeldTokens = autoSpotGrids.value
      .filter((grid) => grid.walletName === run.walletName && grid.category.toLowerCase() === input.category.toLowerCase() && gridReservesBch(grid))
      .reduce((sum, grid) => sum + grid.lots.reduce((lotSum, lot) => lot.status === 'holding' ? lotSum + BigInt(lot.amountRaw) : lotSum, 0n), 0n);
    if (input.amountRaw + reservedTokens + gridHeldTokens > heldTokens) throw new Error('The wallet does not hold enough of this token beyond what your grids and orders have reserved');
    if (pureBchSats < reservedBuysSats + AUTO_GRID_INITIAL_FEE_BUFFER_SATS) {
      throw new Error(`Selling needs about ${formatBchFromSats(AUTO_GRID_INITIAL_FEE_BUFFER_SATS)} BCH free for miner fees. Add BCH to this wallet`);
    }
  }
  const order: LimitOrder = {
    id: createAutoSpotGridTradeId(),
    walletName: run.walletName,
    category: input.category,
    displayName: input.name,
    symbol: input.symbol,
    decimals: input.decimals,
    side: input.side,
    amountRaw: input.amountRaw.toString(),
    amountText: formatTokenAmount(input.amountRaw, input.decimals),
    limitPriceBch: formatFixedDecimal(input.limitPriceScaled, LIMIT_PRICE_DECIMALS),
    status: 'active',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    transactionIds: [],
    autopilotRunId: run.id,
  };
  limitOrders.value = [order, ...limitOrders.value];
  try {
    persistLimitOrders();
  } catch (error) {
    limitOrders.value = limitOrders.value.filter((saved) => saved.id !== order.id);
    throw error;
  }
  void checkLimitOrders();
  return order;
}

async function autopilotMarketPriceScaled(category: string, decimals: number): Promise<bigint | null> {
  try {
    const text = await fetchTokenPriceText(category);
    if (text === null) return null;
    const scaled = marketPriceBchScaledFromSatsPerUnit(text, decimals);
    autopilotMarketScaled.value = scaled;
    autopilotMarketUpdatedAt.value = Date.now();
    return scaled;
  } catch {
    return null;
  }
}

function autopilotRoundOrderFailed(order: LimitOrder | undefined): string | null {
  if (!order) return 'An Autopilot order was removed from the Orders list';
  if (order.status === 'cancelled') return 'An Autopilot order was cancelled from the Orders list';
  if (order.status === 'partial') return 'A trade was only partly broadcast. Check wallet activity';
  if (order.status === 'interrupted') return 'Purze was closed or reloaded while a trade was being sent. Check wallet activity';
  if (order.status === 'failed') return `An order failed${order.message ? `: ${order.message}` : ''}`;
  return null;
}

function retainStoppedAutopilotRound(run: AutopilotRun): boolean {
  const round = run.round;
  if (!round?.tokenAmountRaw || !round.costSats) return false;
  const sell = round.sellOrderId ? limitOrders.value.find((order) => order.id === round.sellOrderId) : undefined;
  let tokenAmountRaw = round.tokenAmountRaw;
  let costSats = round.costSats;
  let cashSats = run.cashSats;
  // Book the parts already sold: their BCH goes to the fund and only the rest is kept.
  if (sell?.filledTokenRaw && sell.status !== 'filled') {
    const left = BigInt(sell.amountRaw);
    const cost = (BigInt(round.costSats) * left) / (left + BigInt(sell.filledTokenRaw));
    tokenAmountRaw = sell.amountRaw;
    costSats = (cost > 0n ? cost : 1n).toString();
    cashSats = (BigInt(run.cashSats) + BigInt(sell.filledBchSats ?? '0') - BigInt(sell.feeSats ?? '0')).toString();
  }
  updateAutopilotRun({
    cashSats,
    round: { ...round, tokenAmountRaw, costSats, sellOrderId: undefined },
    retainedPosition: {
      category: round.category,
      name: round.name,
      symbol: round.symbol,
      decimals: round.decimals,
      tokenAmountRaw,
      costSats,
      buyFeeSats: round.buyFeeSats ?? (AUTOPILOT_ROUND_FEE_SATS / 2n).toString(),
      stoppedAt: Date.now(),
    },
  });
  return true;
}

async function autopilotStartRound(run: AutopilotRun, wallet: Wallet | HDWallet) {
  const settings = autopilotSettingsFromConfig(run.config);
  const cash = BigInt(run.cashSats);
  if (isAutopilotGoalReached(cash, settings.fundSats, settings.targetHundredths)) {
    const gain = cash - settings.fundSats;
    autopilotFinish('completed', `Goal reached: the fund grew by ${formatBchFromSats(gain)} BCH`);
    return;
  }
  if (cash <= lossCapFloorSats(settings.fundSats, settings.maxLossHundredths)) {
    autopilotFinish('stopped', `Total loss cap reached: the fund is down ${formatBchFromSats(settings.fundSats - cash)} BCH`);
    return;
  }
  if (Date.now() < autopilotNextScanAt) return;

  setAutopilotMessage('Scanning for the best token…');
  const { pick, note } = await autopilotScan(run);
  if (autopilotRun.value?.id !== run.id || autopilotRun.value.status !== 'running') return;
  setAutopilotScanView({ scanning: false, finishedAt: Date.now(), note, nextAt: null });
  autopilotScanPick.value = pick ? { runId: run.id, category: pick.category } : null;
  if (!pick) {
    autopilotNextScanAt = Date.now() + AUTOPILOT_RESCAN_AFTER_EMPTY_MS;
    setAutopilotScanView({ nextAt: autopilotNextScanAt });
    setAutopilotMessage(`${note}. Scanning again in a minute.`);
    return;
  }

  const marketScaled = await autopilotMarketPriceScaled(pick.category, pick.decimals);
  if (marketScaled === null) {
    setAutopilotMessage(`No live price for ${pick.name}; trying again shortly.`);
    return;
  }
  const buyLimit = autopilotBuyLimitPriceScaled(marketScaled);
  const budget = cash - AUTOPILOT_ROUND_FEE_SATS;
  if (budget <= 0n) {
    autopilotFinish('stopped', 'The fund is too small to continue after miner fees');
    return;
  }
  const wantedRaw = tokenAmountForBchBudgetSats(budget, buyLimit, pick.decimals);
  let amountRaw: bigint;
  try {
    const sizing = await import('./lib/defi/cauldronLimitOrders');
    const fit = await sizing.previewSafeTradeSize(pick.category, 'buy', wantedRaw, buyLimit, pick.decimals);
    if (autopilotRun.value?.id !== run.id || autopilotRun.value.status !== 'running' || autopilotRun.value.round) return;
    if (fit.tokenRaw * 100n < wantedRaw * AUTOPILOT_MIN_FIT_PERCENT) {
      autopilotBlockToken(pick.category, AUTOPILOT_BLOCK_AFTER_NO_FILL_MS);
      autopilotNextScanAt = Date.now() + AUTOPILOT_RESCAN_AFTER_EMPTY_MS;
      setAutopilotScanView({ nextAt: autopilotNextScanAt });
      setAutopilotMessage(`${pick.symbol ?? pick.name}: the pool is too thin for this fund. Trying another token.`);
      return;
    }
    // A small margin below the boundary, so a slight price move does not leave the buy half filled.
    amountRaw = fit.tokenRaw >= wantedRaw ? wantedRaw : (fit.tokenRaw * 95n) / 100n || fit.tokenRaw;
  } catch (error) {
    setAutopilotMessage(`Could not check pool depth; trying again shortly: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const order = await autopilotPlaceOrder(run, wallet, {
    category: pick.category,
    name: pick.name,
    symbol: pick.symbol,
    decimals: pick.decimals,
    side: 'buy',
    amountRaw,
    limitPriceScaled: buyLimit,
  });
  const n = run.roundsDone + 1;
  updateAutopilotRun({
    round: {
      n,
      phase: 'buying',
      category: pick.category,
      name: pick.name,
      symbol: pick.symbol,
      decimals: pick.decimals,
      startedAt: Date.now(),
      phaseStartedAt: Date.now(),
      buyOrderId: order.id,
    },
    message: `Round ${n}: buying ${pick.symbol ?? pick.name} at no more than ${formatFixedDecimal(AUTOPILOT_ENTRY_PREMIUM_BPS, 2)}% above the market`,
  });
}

// The buy filled: record what was paid and place the sell order (or, when stopping, sell at market / keep).
async function autopilotOnBuyFilled(run: AutopilotRun, wallet: Wallet | HDWallet, order: LimitOrder) {
  const round = run.round;
  if (!round) return;
  if (!order.filledTokenRaw || !order.filledBchSats) {
    autopilotAttention('A buy filled but its amounts were not recorded. Check wallet activity', true);
    return;
  }
  const tokens = BigInt(order.filledTokenRaw);
  const cost = BigInt(order.filledBchSats);
  const settings = autopilotSettingsFromConfig(run.config);
  const buyFee = BigInt(order.feeSats ?? (AUTOPILOT_ROUND_FEE_SATS / 2n).toString());
  const { cashSats: cash } = autopilotBuyAccounting(BigInt(run.cashSats), cost, buyFee);
  const entry = averagePriceScaled(cost, tokens, round.decimals);
  const base = {
    cashSats: cash.toString(),
    round: {
      ...round,
      tokenAmountRaw: tokens.toString(),
      costSats: cost.toString(),
      buyFeeSats: buyFee.toString(),
      entryPriceBch: formatFixedDecimal(entry, LIMIT_PRICE_DECIMALS),
    },
  };
  if (run.status === 'stopping') {
    updateAutopilotRun(base);
    return; // the stopping handler decides what to do with the tokens
  }
  const sellLimit = autopilotSellLimitPriceScaled(cost, tokens, round.decimals, settings.roundGainBps);
  const sell = await autopilotPlaceOrder(run, wallet, {
    category: round.category, name: round.name, symbol: round.symbol, decimals: round.decimals,
    side: 'sell', amountRaw: tokens, limitPriceScaled: sellLimit,
  });
  updateAutopilotRun({
    ...base,
    round: { ...base.round, phase: 'selling', phaseStartedAt: Date.now(), sellOrderId: sell.id, sellTargetBch: formatFixedDecimal(sellLimit, LIMIT_PRICE_DECIMALS) },
    message: `Round ${round.n}: bought ${round.symbol ?? round.name}, waiting to sell ${formatFixedDecimal(settings.roundGainBps, 2)}% higher`,
  });
}

// Closes the round at market: cancels the waiting sell order and places a sell that fills right away.
async function autopilotBeginExit(run: AutopilotRun, wallet: Wallet | HDWallet, reason: AutopilotRoundOutcome, text: string): Promise<boolean> {
  const round = run.round;
  if (!round?.tokenAmountRaw) return false;
  const waiting = round.sellOrderId ? limitOrders.value.find((order) => order.id === round.sellOrderId) : undefined;
  if (waiting?.status === 'executing') return false; // let the trade in flight finish first
  const marketScaled = await autopilotMarketPriceScaled(round.category, round.decimals);
  if (marketScaled === null) return false; // no price to exit against yet; retried next tick
  if (autopilotRun.value?.id !== run.id) return false;
  // A partly filled sell is re-priced, not replaced, so the BCH it already received stays counted.
  if (waiting?.filledTokenRaw && (waiting.status === 'active' || waiting.status === 'cancelled' || waiting.status === 'failed')) {
    if (!updateLimitOrder(waiting.id, { status: 'active', limitPriceBch: formatFixedDecimal(autopilotExitLimitPriceScaled(marketScaled), LIMIT_PRICE_DECIMALS) })) return false;
    updateAutopilotRun({
      round: { ...round, phase: 'exiting', phaseStartedAt: Date.now(), exitReason: reason },
      ...(reason === 'loss-cap' ? { stopAfterExit: 'loss-cap' as const } : {}),
      message: `Round ${round.n}: selling the rest of ${round.symbol ?? round.name} at market. ${text}`,
    });
    void checkLimitOrders();
    return true;
  }
  if (waiting?.status === 'active') {
    // Remember why before cancelling: if placing the exit fails, the next tick retries it with this reason.
    updateAutopilotRun({ round: { ...round, exitReason: reason } });
    updateLimitOrder(waiting.id, { status: 'cancelled', message: `Autopilot: closing this round at market (${text})` });
  }
  const exit = await autopilotPlaceOrder(run, wallet, {
    category: round.category, name: round.name, symbol: round.symbol, decimals: round.decimals,
    side: 'sell', amountRaw: BigInt(round.tokenAmountRaw), limitPriceScaled: autopilotExitLimitPriceScaled(marketScaled),
  });
  updateAutopilotRun({
    round: { ...round, phase: 'exiting', phaseStartedAt: Date.now(), sellOrderId: exit.id, exitReason: reason },
    ...(reason === 'loss-cap' ? { stopAfterExit: 'loss-cap' as const } : {}),
    message: `Round ${round.n}: selling ${round.symbol ?? round.name} at market. ${text}`,
  });
  return true;
}

// Keeps a waiting exit sell at 5% under the current price, so the later parts of a split exit can still fill.
async function autopilotRepriceExit(order: LimitOrder) {
  const marketScaled = await autopilotMarketPriceScaled(order.category, order.decimals);
  if (marketScaled === null || limitOrders.value.find((current) => current.id === order.id)?.status !== 'active') return;
  updateLimitOrder(order.id, { limitPriceBch: formatFixedDecimal(autopilotExitLimitPriceScaled(marketScaled), LIMIT_PRICE_DECIMALS) });
}

// A split buy that timed out or was stopped keeps what it bought: close it as filled with that amount.
function autopilotCloseSplitBuy(order: LimitOrder): LimitOrder {
  if (!order.filledTokenRaw || !['active', 'cancelled', 'failed'].includes(order.status)) return order;
  updateLimitOrder(order.id, { status: 'filled', amountRaw: order.filledTokenRaw, message: 'Autopilot: continuing with the part that was bought' });
  return limitOrders.value.find((current) => current.id === order.id) ?? order;
}

/** What the open round still holds, and the BCH its split sell has already received. */
function autopilotOpenPosition(round: NonNullable<AutopilotRun['round']>): { tokensRaw: bigint; soldSats: bigint } {
  const sell = round.sellOrderId ? limitOrders.value.find((order) => order.id === round.sellOrderId) : undefined;
  return sell?.filledTokenRaw && sell.status !== 'filled'
    ? { tokensRaw: BigInt(sell.amountRaw), soldSats: BigInt(sell.filledBchSats ?? '0') }
    : { tokensRaw: BigInt(round.tokenAmountRaw ?? '0'), soldSats: 0n };
}

// A sell (target or exit) filled: settle the round into the ledger and decide what comes next.
function autopilotOnSellFilled(run: AutopilotRun, order: LimitOrder) {
  const round = run.round;
  if (!round?.costSats) return;
  if (!order.filledBchSats) {
    autopilotAttention('A sell filled but its amounts were not recorded. Check wallet activity', true);
    return;
  }
  const settings = autopilotSettingsFromConfig(run.config);
  const cost = BigInt(round.costSats);
  const proceeds = BigInt(order.filledBchSats);
  const sellFee = BigInt(order.feeSats ?? (AUTOPILOT_ROUND_FEE_SATS / 2n).toString());
  const buyFee = BigInt(round.buyFeeSats ?? (AUTOPILOT_ROUND_FEE_SATS / 2n).toString());
  const { cashSats: cash, profitSats: profit } = autopilotSellAccounting(
    BigInt(run.cashSats),
    cost,
    proceeds,
    buyFee,
    sellFee,
  );
  const outcome: AutopilotRoundOutcome = round.phase === 'exiting' ? (round.exitReason ?? 'patience') : 'target';
  const record: AutopilotRoundRecord = {
    n: round.n, category: round.category, name: round.name, symbol: round.symbol,
    costSats: cost.toString(), proceedsSats: proceeds.toString(), profitSats: profit.toString(), outcome, endedAt: Date.now(),
  };
  const blocked = outcome === 'target'
    ? run.blocked
    : { ...pruneAutopilotBlocked(run.blocked, Date.now()), [round.category]: Date.now() + AUTOPILOT_BLOCK_AFTER_EXIT_MS };
  updateAutopilotRun({
    cashSats: cash.toString(),
    round: null,
    roundsDone: run.roundsDone + 1,
    history: [record, ...run.history].slice(0, AUTOPILOT_HISTORY_LIMIT),
    blocked,
    message: `Round ${round.n} done: ${formatSignedBch(profit)} BCH after actual recorded miner fees`,
  });
  pushNotification('tradingActivity', `Autopilot round ${round.n} (${round.symbol ?? round.name}): ${formatSignedBch(profit)} BCH${outcome === 'target' ? '' : ` (closed at market: ${outcome.replace('-', ' ')})`}.`);
  if (run.stopAfterExit || run.stopAfterRound) {
    autopilotFinish('stopped', run.stopAfterExit === 'loss-cap'
      ? `Total loss cap reached. Everything was sold back to BCH; the fund is down ${formatBchFromSats(settings.fundSats - cash > 0n ? settings.fundSats - cash : 0n)} BCH`
      : run.stopAfterRound
        ? 'Stopped after the current round completed'
        : 'Stopped by you. Open orders were cancelled and tokens sold back to BCH');
  } else {
    autopilotNextScanAt = 0;
    scheduleAutopilotTick(1_500);
  }
}

async function autopilotTickRound(run: AutopilotRun, wallet: Wallet | HDWallet) {
  const round = run.round;
  if (!round) return;
  const settings = autopilotSettingsFromConfig(run.config);

  if (round.phase === 'buying') {
    let order = limitOrders.value.find((candidate) => candidate.id === round.buyOrderId);
    if (order?.status === 'executing') return;
    if (order?.status === 'active' && autopilotIsHeld()) return;
    if (order && (order.status !== 'active' || hasBuyTimedOut(Date.now(), round.phaseStartedAt, settings.buyTimeoutMs))) {
      order = autopilotCloseSplitBuy(order);
    }
    if (order?.status === 'filled') {
      await autopilotOnBuyFilled(run, wallet, order);
      return;
    }
    if (order?.status === 'active') {
      if (hasBuyTimedOut(Date.now(), round.phaseStartedAt, settings.buyTimeoutMs)) {
        updateLimitOrder(order.id, { status: 'cancelled', message: 'Autopilot: the buy did not fill in time' });
        autopilotBlockToken(round.category, AUTOPILOT_BLOCK_AFTER_NO_FILL_MS);
        updateAutopilotRun({ round: null, message: `Round ${round.n}: the buy did not fill in time, picking another token` });
        autopilotNextScanAt = 0;
        scheduleAutopilotTick(1_500);
      }
      return;
    }
    if (order?.status === 'failed' && order.transactionIds.length === 0) {
      autopilotBlockToken(round.category, AUTOPILOT_BLOCK_AFTER_NO_FILL_MS);
      updateAutopilotRun({ round: null, message: `Round ${round.n}: the buy failed (${order.message ?? 'no reason given'}), picking another token` });
      autopilotNextScanAt = 0;
      return;
    }
    autopilotAttention(
      autopilotRoundOrderFailed(order) ?? 'An Autopilot order is in an unexpected state',
      autopilotOrderNeedsRecovery(order?.status),
    );
    return;
  }

  // selling or exiting
  const order = round.sellOrderId ? limitOrders.value.find((candidate) => candidate.id === round.sellOrderId) : undefined;
  if (order?.status === 'filled') {
    autopilotOnSellFilled(run, order);
    return;
  }
  if (order?.status === 'executing') return;
  if (order?.status === 'cancelled' && order.message?.startsWith('Autopilot:') && round.phase === 'selling') {
    if (autopilotIsHeld()) return;
    // Autopilot cancelled this sell to exit at market but could not place the exit yet: try again.
    await autopilotBeginExit(autopilotRun.value ?? run, wallet, round.exitReason ?? 'patience', 'retrying the exit');
    return;
  }
  if (order?.status !== 'active') {
    autopilotAttention(
      `${autopilotRoundOrderFailed(order) ?? 'An Autopilot order is in an unexpected state'}. You still hold ${round.symbol ?? round.name}; Emergency stop sells it back to BCH`,
      autopilotOrderNeedsRecovery(order?.status),
    );
    return;
  }
  if (round.phase === 'exiting') {
    if (autopilotIsHeld()) {
      await autopilotMarketPriceScaled(round.category, round.decimals); // for the prompt
      return;
    }
    await autopilotRepriceExit(order);
    return; // waiting for the market exit to fill
  }

  const marketScaled = await autopilotMarketPriceScaled(round.category, round.decimals);
  if (autopilotRun.value?.id !== run.id) return;
  if (!round.entryPriceBch || !round.tokenAmountRaw) {
    autopilotAttention('The round is missing its entry price. Check wallet activity');
    return;
  }
  if (autopilotIsHeld()) return; // the price above feeds the prompt
  const position = autopilotOpenPosition(round);
  const decision = decideAutopilotSell({
    now: Date.now(),
    sellStartedAt: round.phaseStartedAt,
    patienceMs: settings.patienceMs,
    entryPriceScaled: parseFixedDecimal(round.entryPriceBch, LIMIT_PRICE_DECIMALS),
    roundStopBps: settings.roundStopBps,
    marketPriceScaled: marketScaled,
    tokenAmountRaw: position.tokensRaw,
    tokenDecimals: round.decimals,
    cashSats: BigInt(run.cashSats) + position.soldSats,
    fundSats: settings.fundSats,
    maxLossHundredths: settings.maxLossHundredths,
  });
  if (decision.kind === 'exit') await autopilotBeginExit(run, wallet, decision.reason, decision.text);
}

// Emergency stop in progress: cancel what is waiting, then sell back to BCH (or keep the tokens).
async function autopilotTickStopping(run: AutopilotRun, wallet: Wallet | HDWallet) {
  const round = run.round;
  if (!round) {
    autopilotFinish('stopped', 'Stopped by you. Nothing was left open');
    return;
  }
  const keep = run.stopMode === 'keep';

  if (round.phase === 'buying') {
    let order = limitOrders.value.find((candidate) => candidate.id === round.buyOrderId);
    if (order?.status === 'executing') return;
    if (order) order = autopilotCloseSplitBuy(order);
    if (order?.status === 'active') {
      updateLimitOrder(order.id, { status: 'cancelled', message: 'Autopilot: cancelled by your Emergency stop' });
      autopilotFinish('stopped', 'Stopped by you. The waiting buy order was cancelled and nothing was bought');
      return;
    }
    if (order?.status === 'filled') {
      if (!round.tokenAmountRaw) {
        await autopilotOnBuyFilled(run, wallet, order);
        return;
      }
      if (keep) {
        retainStoppedAutopilotRound(autopilotRun.value ?? run);
        autopilotFinish('stopped', `Stopped by you. You keep ${formatTokenAmount(BigInt(round.tokenAmountRaw), round.decimals)} ${round.symbol ?? round.name}. Final P/L is pending until those tokens are sold.`, true);
        return;
      }
      await autopilotBeginExit(run, wallet, 'user-stop', 'Stopped by you');
      return;
    }
    autopilotFinish('stopped', 'Stopped by you. Check the Orders list to confirm nothing is still open');
    return;
  }

  const order = round.sellOrderId ? limitOrders.value.find((candidate) => candidate.id === round.sellOrderId) : undefined;
  if (order?.status === 'filled') {
    autopilotOnSellFilled(run, order);
    return;
  }
  if (order?.status === 'executing') return;
  if (round.phase === 'exiting') {
    if (order?.status === 'active') await autopilotRepriceExit(order);
    else {
      updateAutopilotRun({
        status: 'attention',
        recoveryRequired: autopilotOrderNeedsRecovery(order?.status),
        message: `${autopilotRoundOrderFailed(order) ?? 'The exit order is in an unexpected state'}. You still hold ${round.symbol ?? round.name}; sell it from the token screen`,
      });
    }
    return;
  }
  // selling: cancel the waiting sell, then exit at market or keep the tokens
  if (keep) {
    if (order?.status === 'active') updateLimitOrder(order.id, { status: 'cancelled', message: 'Autopilot: cancelled by your Emergency stop' });
    retainStoppedAutopilotRound(autopilotRun.value ?? run);
    autopilotFinish('stopped', `Stopped by you. The sell order was cancelled and you keep ${round.symbol ?? round.name}. Final P/L is pending until those tokens are sold.`, true);
    return;
  }
  await autopilotBeginExit(run, wallet, 'user-stop', 'Stopped by you');
}

async function autopilotTick() {
  const first = autopilotRun.value;
  if (autopilotTickBusy || !first || (first.status !== 'running' && first.status !== 'stopping')) return;
  if (document.visibilityState !== 'visible' || isChipnet.value) return;
  if (first.paused && first.status === 'running') {
    setAutopilotMessage('Autopilot is paused. No new strategy decisions or orders will be made.');
    return;
  }
  if (tradingPaused.value && first.status === 'running') {
    setAutopilotMessage('Trading is paused. Autopilot waits until you resume trading.');
    return;
  }
  autopilotIsHeld(); // notice a break before anything else runs
  autopilotTickBusy = true;
  try {
    const context = await resolveTradingWallet(first.walletName);
    const run = autopilotRun.value;
    if (!run || run.id !== first.id) return;
    if (!context) {
      setAutopilotMessage('Waiting for the wallet to be available (it must be unlocked on this device).');
      return;
    }
    if (!isTradingWalletCurrent(run.walletName, context.wallet)) return;
    if (run.status === 'stopping') await autopilotTickStopping(run, context.wallet);
    else if (run.round) await autopilotTickRound(run, context.wallet);
    else await autopilotStartRound(run, context.wallet);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const run = autopilotRun.value;
    if (run && run.id === first.id && (run.status === 'running' || run.status === 'stopping')) {
      if (!run.round) {
        autopilotNextScanAt = Date.now() + 30_000; // do not rescan every tick after a failure
        setAutopilotScanView({ scanning: false, nextAt: autopilotNextScanAt, note: `Last check failed: ${message}` });
      }
      setAutopilotMessage(`Last check failed, retrying: ${message}`);
    }
  } finally {
    autopilotTickBusy = false;
  }
}

function scheduleAutopilotTick(delayMs: number) {
  setTimeout(() => void autopilotTick(), delayMs);
}

function startAutopilotTimer() {
  if (autopilotTimer) clearInterval(autopilotTimer);
  autopilotTimer = setInterval(() => void autopilotTick(), AUTOPILOT_TICK_MS);
  void autopilotTick();
}

async function startAutopilot() {
  if (autopilotStarting.value) return;
  autopilotError.value = '';
  const blocker = ordersAndGridsBlocker();
  if (blocker) {
    autopilotError.value = blocker;
    return;
  }
  if (tradingPaused.value) {
    autopilotError.value = 'Trading is paused. Resume trading before starting Autopilot.';
    return;
  }
  if (autopilotRun.value && (autopilotIsLive(autopilotRun.value))) {
    autopilotError.value = 'Autopilot is already running.';
    return;
  }
  const parsed = autopilotParsed.value;
  if (!parsed.ok) {
    autopilotError.value = parsed.error;
    return;
  }
  if (!autopilotConsent.value) {
    autopilotError.value = 'Tick the box to authorize Autopilot before starting.';
    return;
  }
  if (autopilotSelectable.value.length === 0) {
    autopilotError.value = 'No eligible token is currently available. Tick at least one token or wait for a usable market.';
    return;
  }
  const wallet = activeWallet.value;
  if (!(wallet instanceof Wallet || wallet instanceof HDWallet) || !activeWalletName.value) {
    autopilotError.value = 'Select an unlocked Mainnet wallet';
    return;
  }

  autopilotStarting.value = true;
  try {
    const settings = parsed.settings;
    const utxos = await wallet.getUtxos();
    const availableSats = utxos.reduce((sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum, 0n);
    const spendable = availableForNewAutoSpotGridSats(availableSats, activeWalletName.value);
    if (settings.fundSats > spendable) {
      throw new Error(`The fund is more than the ${formatBchFromSats(spendable)} BCH this wallet can use after existing order reserves and a miner-fee buffer`);
    }
    const goal = targetGainSats(settings.fundSats, settings.targetHundredths);
    const floor = lossCapFloorSats(settings.fundSats, settings.maxLossHundredths);
    const confirmed = window.confirm(
      `Start Autopilot with ${formatBchFromSats(settings.fundSats)} BCH?\n\n`
      + `It will trade automatically, without asking again, until the fund has grown by ${formatBchFromSats(goal)} BCH.\n\n`
      + `Safety limits:\n`
      + `- Each round sells ${formatFixedDecimal(settings.roundGainBps, 2)}% above its buy.\n`
      + `- A round is closed at market if the price falls ${formatFixedDecimal(settings.roundStopBps, 2)}% below its entry, or if it has not sold after ${Math.round(settings.patienceMs / 3_600_000)} h.\n`
      + `- A buy that has not filled after ${Math.round(settings.buyTimeoutMs / 60_000)} min is cancelled.\n`
      + `- If the fund falls to ${formatBchFromSats(floor)} BCH (${formatFixedDecimal(settings.maxLossHundredths, 2)}% lost), everything is sold back to BCH and Autopilot stops.\n`
      + `- It only trades while Purze is open and this wallet is unlocked. After a break of more than 3 minutes, it asks before an open buy or a sale at market goes ahead.\n`
      + `- Emergency stop is always available.\n\n`
      + `Losses are possible. Start now?`,
    );
    if (!confirmed) throw new Error('Autopilot was not started. Nothing was bought.');

    autopilotNextScanAt = 0;
    autopilotRun.value = {
      id: createAutoSpotGridTradeId(),
      walletName: activeWalletName.value,
      config: autopilotConfigFromSettings(settings),
      status: 'running',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      cashSats: settings.fundSats.toString(),
      round: null,
      roundsDone: 0,
      history: [],
      blocked: {},
      message: 'Started. Scanning for the best token…',
      allowedAnyway: Object.keys(autopilotAllowedAnyway.value),
      paused: false,
      stopAfterRound: false,
    };
    persistAutopilotRun();
    autopilotConsent.value = false;
    status.value = 'Autopilot started. Keep Purze open with this wallet unlocked.';
    void autopilotTick();
  } catch (error) {
    autopilotError.value = error instanceof Error ? error.message : String(error);
  } finally {
    autopilotStarting.value = false;
  }
}

function autopilotEmergencyStop(mode: 'sell' | 'keep') {
  const run = autopilotRun.value;
  if (!run || run.status === 'completed' || run.status === 'stopped') return;
  const holding = run.round?.tokenAmountRaw ? `${run.round.symbol ?? run.round.name}` : null;
  const text = mode === 'sell'
    ? `Emergency stop: cancel Autopilot's waiting orders${holding ? ` and sell your ${holding} back to BCH at market (it can fill below the current price on a thin pool)` : ''}, then stop Autopilot?`
    : `Stop Autopilot, cancel its waiting orders and KEEP any tokens it holds${holding ? ` (${holding})` : ''}?`;
  if (!window.confirm(text)) return;
  updateAutopilotRun({
    status: 'stopping',
    stopMode: mode,
    stopAfterExit: 'user',
    message: mode === 'sell' ? 'Emergency stop: cancelling orders and selling back to BCH…' : 'Stopping: cancelling orders…',
  });
  void autopilotTick();
}

// --- Take the wheel ----------------------------------------------------------------------------------
// Skip Autopilot's waiting once, without stopping it. Each action goes through the same checks as the
// automatic path: it reuses the runner's own buy / exit code, and Autopilot carries on afterwards.
const autopilotWheelBusy = ref(false);
const autopilotWheel = computed(() => {
  const run = autopilotRun.value;
  if (!run || run.status !== 'running' || isChipnet.value) return null;
  const round = run.round;
  if (!round) return { kind: 'scan' as const, symbol: '' };
  const symbol = round.symbol ?? round.name;
  if (round.phase === 'buying') return { kind: 'buy' as const, symbol };
  if (round.phase === 'selling' && round.tokenAmountRaw) return { kind: 'sell' as const, symbol };
  return null;
});

function autopilotWheelBlocked(run: AutopilotRun | null): string {
  if (!run || run.status !== 'running') return 'Autopilot is not running.';
  if (run.paused) return 'Autopilot is paused. Resume it first.';
  if (tradingPaused.value) return 'Trading is paused. Resume trading first.';
  if (autopilotWheelBusy.value || autopilotTickBusy) return 'Autopilot is busy. Try again in a moment.';
  return '';
}

function autopilotScanNow() {
  const run = autopilotRun.value;
  const blocked = autopilotWheelBlocked(run);
  if (blocked) {
    status.value = blocked;
    return;
  }
  if (!run || run.round) return;
  autopilotNextScanAt = 0;
  setAutopilotScanView({ nextAt: null });
  setAutopilotMessage('Scanning now…');
  void autopilotTick();
}

// Moves the waiting buy to the current market price (still capped at the usual small premium above it).
async function autopilotBuyNow() {
  const run = autopilotRun.value;
  const blocked = autopilotWheelBlocked(run);
  if (blocked) {
    status.value = blocked;
    return;
  }
  const round = run?.round;
  if (!run || !round || round.phase !== 'buying') return;
  const symbol = round.symbol ?? round.name;
  autopilotWheelBusy.value = true;
  try {
    const order = limitOrders.value.find((candidate) => candidate.id === round.buyOrderId);
    if (!order || order.status !== 'active') {
      status.value = 'The buy is not waiting right now.';
      return;
    }
    const marketScaled = await autopilotMarketPriceScaled(round.category, round.decimals);
    if (marketScaled === null) {
      status.value = 'No live price yet. Try again in a moment.';
      return;
    }
    const premium = formatFixedDecimal(AUTOPILOT_ENTRY_PREMIUM_BPS, 2);
    if (!window.confirm(`Buy ${symbol} now?\n\nThe waiting buy is moved to the current market price and may pay up to ${premium}% above it. It fills right away if the pool allows. Autopilot keeps running afterwards.`)) return;
    const current = limitOrders.value.find((candidate) => candidate.id === order.id);
    if (autopilotRun.value?.id !== run.id || !current || current.status !== 'active') {
      status.value = 'The buy changed while you were deciding. Nothing was changed.';
      return;
    }
    updateLimitOrder(order.id, { limitPriceBch: formatFixedDecimal(autopilotBuyLimitPriceScaled(marketScaled), LIMIT_PRICE_DECIMALS) });
    updateAutopilotRun({ message: `Round ${round.n}: buying ${symbol} now at the current market price` });
    void checkLimitOrders();
  } finally {
    autopilotWheelBusy.value = false;
  }
}

// Sells what the round holds right now, at market, and lets Autopilot carry on with the next round.
async function autopilotSellNow() {
  const run = autopilotRun.value;
  const blocked = autopilotWheelBlocked(run);
  if (blocked) {
    status.value = blocked;
    return;
  }
  const round = run?.round;
  if (!run || !round || round.phase !== 'selling' || !round.tokenAmountRaw) return;
  const symbol = round.symbol ?? round.name;
  if (!window.confirm(`Sell your ${symbol} now?\n\nIt is sold back to BCH at market, which can fill a little below the current price on a thin pool. This round ends and Autopilot keeps running.`)) return;
  autopilotWheelBusy.value = true;
  autopilotTickBusy = true; // hold the runner off while this goes through
  try {
    const context = await resolveTradingWallet(run.walletName);
    const latest = autopilotRun.value;
    if (!context || !latest || latest.id !== run.id || !isTradingWalletCurrent(latest.walletName, context.wallet)) {
      status.value = 'The wallet is not available (it must be unlocked on this device). Nothing was sold.';
      return;
    }
    if (latest.round?.phase !== 'selling') {
      status.value = 'The round changed while you were deciding. Nothing was changed.';
      return;
    }
    const started = await autopilotBeginExit(latest, context.wallet, 'user-stop', 'You chose to sell now.');
    status.value = started ? `Selling ${symbol} at market…` : 'Could not start the sale right now (no live price yet). Try again in a moment.';
  } catch (error) {
    status.value = `Could not sell now: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    autopilotTickBusy = false;
    autopilotWheelBusy.value = false;
  }
  void autopilotTick();
}

function pauseAutopilot() {
  const run = autopilotRun.value;
  if (!run || run.status !== 'running' || run.paused) return;
  updateAutopilotRun({
    paused: true,
    message: run.round ? 'Paused. The current Autopilot order will not trade until resumed.' : 'Paused between rounds. No token will be selected or bought.',
  });
}

function resumeAutopilot() {
  const run = autopilotRun.value;
  if (!run || run.status !== 'running' || !run.paused) return;
  updateAutopilotRun({ paused: false, message: 'Resumed. Checking the current strategy state…' });
  void autopilotTick();
}

function stopAutopilotAfterRound() {
  const run = autopilotRun.value;
  if (!run || run.status !== 'running' || run.stopAfterRound) return;
  if (!run.round) {
    autopilotFinish('stopped', 'Stopped before starting another round');
    return;
  }
  if (!window.confirm('Finish the current round normally, then stop Autopilot? The round may still buy, sell, hit stop loss, or close by its patience limit.')) return;
  updateAutopilotRun({
    stopAfterRound: true,
    message: 'The current round will finish normally, then Autopilot will stop.',
  });
}

function dismissAutopilotRun() {
  const run = autopilotRun.value;
  if (!run || autopilotIsLive(run)) return;
  autopilotRun.value = null;
  persistAutopilotRun();
  autopilotMarketScaled.value = null;
  void loadOrdersPickerTokens();
}

// --- Edit a run that is already going --------------------------------------------------------------
// The runner reads run.config on every tick, so a saved edit takes effect without restarting. A run that
// finished because it reached its goal can be extended the same way: raise the target and it continues.
const autopilotEdit = ref<AutopilotSettingsInput | null>(null);
const autopilotEditError = ref('');

/** What the fund is worth now (cash plus any held token at the last market price), or null when not known yet. */
function autopilotCurrentValueSats(run: AutopilotRun): bigint | null {
  const round = run.round;
  const cash = BigInt(run.cashSats);
  if (!round?.tokenAmountRaw || round.phase === 'buying') return cash;
  if (autopilotMarketScaled.value === null) return null;
  return cash + holdingValueSats(BigInt(round.tokenAmountRaw), autopilotMarketScaled.value, round.decimals);
}

const autopilotEditParsed = computed(() => {
  const run = autopilotRun.value;
  const input = autopilotEdit.value;
  if (!run || !input) return null;
  try {
    return { ok: true as const, ...parseAutopilotEdit(run.config, input, autopilotCurrentValueSats(run)) };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});

function openAutopilotEdit() {
  const run = autopilotRun.value;
  if (!run || !canEditAutopilotRun(run.status)) return;
  autopilotEdit.value = autopilotInputFromConfig(run.config);
  autopilotEditError.value = '';
  autopilotOpen.value = { ...autopilotOpen.value, limits: true };
}

function cancelAutopilotEdit() {
  autopilotEdit.value = null;
  autopilotEditError.value = '';
}

function saveAutopilotEdit() {
  const run = autopilotRun.value;
  const parsed = autopilotEditParsed.value;
  if (!run || !parsed || !canEditAutopilotRun(run.status)) return;
  if (!parsed.ok) {
    autopilotEditError.value = parsed.error;
    return;
  }
  if (parsed.changes.length === 0) {
    autopilotEditError.value = 'Nothing was changed.';
    return;
  }
  const settings = parsed.settings;
  const cash = BigInt(run.cashSats);
  const extending = run.status === 'completed';
  if (extending && isAutopilotGoalReached(cash, settings.fundSats, settings.targetHundredths)) {
    autopilotEditError.value = `The fund has already grown by ${formatBchFromSats(cash - settings.fundSats)} BCH. Set a target above that to continue.`;
    return;
  }
  const confirmed = window.confirm(
    `${extending ? 'Extend this Autopilot run and start trading again' : 'Apply these changes to the running Autopilot'}?\n\n`
    + `${parsed.changes.map((line) => `- ${line}`).join('\n')}\n\n`
    + 'Exit loss, patience and buy timeout apply to the open round right away. Profit per round applies from the next sell order. Losses are possible.',
  );
  if (!confirmed) return;

  const latest = autopilotRun.value;
  if (!latest || latest.id !== run.id || !canEditAutopilotRun(latest.status)) {
    autopilotEditError.value = 'Autopilot changed while you were editing. Open the editor again.';
    return;
  }
  const summary = `Settings updated (${parsed.changes.map((line) => line.split(':')[0]).join(', ')}).`;
  updateAutopilotRun({
    config: autopilotConfigFromSettings(settings),
    ...(extending
      ? { status: 'running' as const, endedReason: undefined, message: `Extended: ${summary} Scanning for the best token…` }
      : { message: summary }),
  });
  if (extending) autopilotNextScanAt = 0;
  pushNotification('tradingActivity', `Autopilot ${extending ? 'extended' : 'settings changed'}: ${parsed.changes.join('; ')}`);
  cancelAutopilotEdit();
  status.value = extending ? 'Autopilot is running again with the new target.' : 'Autopilot settings updated. They apply right away.';
  void autopilotTick();
}

function formatAutopilotDuration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}

function formatAutopilotPrice(scaledText: string | undefined): string | null {
  if (!scaledText) return null;
  const rate = bchUsdRate.value;
  const bch = Number(scaledText);
  if (rate === null || !Number.isFinite(bch)) return null;
  return formatLimitOrderUsdPrice(bch * rate);
}

// What the status panel shows, worked out from the saved run plus the last price Autopilot looked up.
const autopilotView = computed(() => {
  const run = autopilotRun.value;
  if (!run) return null;
  const settings = autopilotSettingsFromConfig(run.config);
  const cash = BigInt(run.cashSats);
  const round = run.round;
  const retained = run.retainedPosition;
  const heldValue = round?.tokenAmountRaw && autopilotMarketScaled.value !== null && round.phase !== 'buying'
    ? holdingValueSats(autopilotOpenPosition(round).tokensRaw, autopilotMarketScaled.value, round.decimals) + autopilotOpenPosition(round).soldSats
    : null;
  const equity = retained
    ? null
    : round?.tokenAmountRaw
      ? (heldValue === null ? null : cash + heldValue)
      : cash;
  const goal = targetGainSats(settings.fundSats, settings.targetHundredths);
  const now = limitOrderClock.value;
  const marketAge = autopilotMarketUpdatedAt.value === null ? null : Math.max(0, now - autopilotMarketUpdatedAt.value);
  const gain = (equity ?? cash) - settings.fundSats;
  const progress = retained ? 0 : goal > 0n ? Math.max(0, Math.min(100, Number((gain * 10_000n) / goal) / 100)) : 0;
  let roundLines: string[] = [];
  if (round) {
    const name = round.symbol ?? round.name;
    if (round.phase === 'buying') {
      roundLines = [`Waiting to buy ${name}. The buy is cancelled if it has not filled in ${formatAutopilotDuration(round.phaseStartedAt + settings.buyTimeoutMs - now)}.`];
    } else {
      const entry = formatAutopilotPrice(round.entryPriceBch);
      const target = formatAutopilotPrice(round.sellTargetBch);
      roundLines = [
        `Holding ${round.tokenAmountRaw ? formatTokenAmount(BigInt(round.tokenAmountRaw), round.decimals) : ''} ${name}${round.costSats ? ` bought for ${formatBchFromSats(BigInt(round.costSats))} BCH` : ''}.`,
        ...(round.phase === 'selling'
          ? [
            `${target ? `Sell target ${target} per token${entry ? ` (bought at ${entry})` : ''}. ` : ''}Closed at market if the price falls ${formatFixedDecimal(settings.roundStopBps, 2)}% below the entry, or in ${formatAutopilotDuration(round.phaseStartedAt + settings.patienceMs - now)} if it has not sold.`,
          ]
          : ['Selling at market now to close the round.']),
      ];
    }
  }
  // Read-only facts about the open round, for the "Current round" card.
  const roundDetail: { label: string; value: string; tone?: string }[] = [];
  if (round) {
    const phaseText = round.phase === 'buying' ? 'Waiting for the buy to fill'
      : round.phase === 'selling' ? 'Holding, waiting for the sell target'
        : 'Selling at market to close the round';
    roundDetail.push({ label: 'Token', value: round.symbol ?? round.name });
    roundDetail.push({ label: 'Stage', value: phaseText });
    if (round.tokenAmountRaw) roundDetail.push({ label: 'Holding', value: `${formatTokenAmount(BigInt(round.tokenAmountRaw), round.decimals)} ${round.symbol ?? ''}`.trim() });
    if (round.costSats) roundDetail.push({ label: 'Paid', value: `${formatBchFromSats(BigInt(round.costSats))} BCH` });
    const entry = formatAutopilotPrice(round.entryPriceBch);
    if (entry) roundDetail.push({ label: 'Bought at', value: entry });
    const target = formatAutopilotPrice(round.sellTargetBch);
    if (target) roundDetail.push({ label: 'Sell target', value: target });
    if (round.entryPriceBch) {
      const entryNumber = Number(round.entryPriceBch);
      const stop = Number.isFinite(entryNumber)
        ? formatAutopilotPrice((entryNumber * (1 - Number(settings.roundStopBps) / 10_000)).toFixed(LIMIT_PRICE_DECIMALS))
        : null;
      if (stop) roundDetail.push({ label: 'Market exit if below', value: stop });
    }
    if (autopilotMarketScaled.value !== null) {
      const market = formatAutopilotPrice(formatFixedDecimal(autopilotMarketScaled.value, LIMIT_PRICE_DECIMALS));
      if (market) roundDetail.push({ label: 'Market now', value: market });
    }
    if (heldValue !== null && round.costSats) {
      const unrealized = heldValue - BigInt(round.costSats);
      roundDetail.push({ label: 'Unrealized (before fees)', value: `${formatSignedBch(unrealized)} BCH`, tone: unrealized > 0n ? 'positive' : unrealized < 0n ? 'negative' : '' });
    }
    roundDetail.push({ label: 'Round started', value: formatAutoSpotGridTradeTime(round.startedAt) });
    roundDetail.push({ label: 'Stage started', value: formatAutoSpotGridTradeTime(round.phaseStartedAt) });
  }
  // Between rounds: what Autopilot is doing right now, what it last decided, and which tokens it is skipping.
  let ongoing: { stage: string; seconds: number | null; scanning: boolean; funnel: { icon: string; value: number; label: string }[]; lines: string[]; skipped: { key: string; label: string; iconUri?: string; left: string }[]; last: string | null } | null = null;
  if (!round && run.status === 'running') {
    const scan = autopilotScanView.value;
    const seconds = scan.nextAt === null ? null : Math.max(0, Math.ceil((scan.nextAt - now) / 1000));
    const stage = scan.scanning ? 'Scanning tokens for the best candidate…'
      : seconds !== null ? `Next scan in ${seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`}`
        : 'Starting the next round…';
    const lines: string[] = [];
    const funnel = scan.pool > 0
      ? [
        { icon: 'coins', value: scan.pool, label: 'Tokens checked' },
        { icon: 'chart-line', value: scan.active, label: 'Actively trading' },
        { icon: 'bullseye', value: scan.suited, label: 'Good fit' },
      ]
      : [];
    if (!scan.scanning && scan.note) lines.push(`Last scan: ${scan.note}${scan.finishedAt ? ` (${formatMonitorAgo(scan.finishedAt, now)})` : ''}`);
    const skipped = Object.entries(run.blocked)
      .filter(([, until]) => until > now)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([category, until]) => {
        const cached = tokenNameCache.value[category];
        return { key: category, label: cached?.symbol ?? cached?.name ?? `${category.slice(0, 8)}…`, iconUri: orderIconUri(category), left: formatAutopilotDuration(until - now) };
      });
    const lastOrder = limitOrders.value
      .filter((order) => order.autopilotRunId === run.id)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    const last = lastOrder
      ? `Last order: ${lastOrder.side === 'buy' ? 'buy' : 'sell'} ${formatCompactTokenAmount(BigInt(lastOrder.amountRaw), lastOrder.decimals)} ${lastOrder.symbol ?? lastOrder.displayName} · ${lastOrder.status}${lastOrder.message ? ` (${lastOrder.message.replace(/^Autopilot:\s*/, '')})` : ''}`
      : null;
    ongoing = { stage, seconds, scanning: scan.scanning, funnel, lines, skipped, last };
  }
  // Picture of the open round: where the market sits between the exit price, the entry and the sell target.
  let roundCard: {
    symbol: string; name: string; category: string; iconUri?: string; phase: string; phaseText: string;
    ladder: { entryPct: number; marketPct: number | null; fillLeftPct: number; fillWidthPct: number; stopText: string; entryText: string; targetText: string; marketText: string; entryNum: number; targetNum: number; stopNum: number; marketNum: number } | null;
    invested: string; holding: string; unrealizedText: string; unrealizedTone: string; unrealizedPercent: string;
    timeLabel: string; timeLeft: string; timePct: number;
  } | null = null;
  if (round) {
    const entryNum = round.entryPriceBch ? Number(round.entryPriceBch) : NaN;
    const targetNum = round.sellTargetBch ? Number(round.sellTargetBch) : NaN;
    const stopNum = entryNum * (1 - Number(settings.roundStopBps) / 10_000);
    const marketNum = autopilotMarketScaled.value !== null ? Number(formatFixedDecimal(autopilotMarketScaled.value, LIMIT_PRICE_DECIMALS)) : NaN;
    const spanOk = Number.isFinite(entryNum) && Number.isFinite(targetNum) && Number.isFinite(stopNum) && targetNum > stopNum;
    const pct = (value: number) => Math.max(0, Math.min(100, ((value - stopNum) / (targetNum - stopNum)) * 100));
    const priceText = (value: number) => formatAutopilotPrice(value.toFixed(LIMIT_PRICE_DECIMALS)) ?? '--';
    const unrealized = heldValue !== null && round.costSats ? heldValue - BigInt(round.costSats) : null;
    const buying = round.phase === 'buying';
    const windowMs = buying ? settings.buyTimeoutMs : settings.patienceMs;
    const elapsed = now - round.phaseStartedAt;
    roundCard = {
      symbol: round.symbol ?? round.name,
      name: round.name,
      category: round.category,
      iconUri: orderIconUri(round.category),
      phase: round.phase,
      phaseText: buying ? 'Buying' : round.phase === 'selling' ? 'Holding for target' : 'Selling now',
      ladder: spanOk
        ? {
          entryPct: pct(entryNum),
          marketPct: Number.isFinite(marketNum) ? pct(marketNum) : null,
          fillLeftPct: Math.min(pct(entryNum), Number.isFinite(marketNum) ? pct(marketNum) : pct(entryNum)),
          fillWidthPct: Number.isFinite(marketNum) ? Math.abs(pct(marketNum) - pct(entryNum)) : 0,
          stopText: priceText(stopNum),
          entryText: priceText(entryNum),
          targetText: priceText(targetNum),
          marketText: Number.isFinite(marketNum) ? priceText(marketNum) : '--',
          entryNum,
          targetNum,
          stopNum,
          marketNum,
        }
        : null,
      invested: round.costSats ? `${formatBchFromSats(BigInt(round.costSats))} BCH` : '--',
      holding: round.tokenAmountRaw ? `${formatCompactTokenAmount(BigInt(round.tokenAmountRaw), round.decimals)} ${round.symbol ?? ''}`.trim() : '--',
      unrealizedText: unrealized === null ? '--' : `${formatSignedBch(unrealized)} BCH`,
      unrealizedTone: unrealized === null ? '' : unrealized > 0n ? 'positive' : unrealized < 0n ? 'negative' : '',
      unrealizedPercent: Number.isFinite(entryNum) && Number.isFinite(marketNum) && entryNum > 0
        ? `${marketNum >= entryNum ? '+' : ''}${(((marketNum / entryNum) - 1) * 100).toFixed(2)}%`
        : '',
      timeLabel: buying ? 'Buy cancels in' : 'Time limit',
      timeLeft: formatAutopilotDuration(windowMs - elapsed),
      timePct: windowMs > 0 ? Math.max(0, Math.min(100, (elapsed / windowMs) * 100)) : 0,
    };
  }
  const wins = run.history.filter((record) => BigInt(record.profitSats) > 0n).length;
  const gainUsdText = retained || isChipnet.value || bchUsdRate.value === null
    ? ''
    : formatCurrency((Number(gain) / 100_000_000) * bchUsdRate.value * usdToFiatRate.value);
  const live = autopilotIsLive(run);
  return {
    live,
    paused: run.paused === true,
    stopAfterRound: run.stopAfterRound === true,
    marketFreshness: marketAge === null
      ? 'No live market value yet'
      : marketAge > 30_000
        ? `Market stale · ${formatMonitorAgo(autopilotMarketUpdatedAt.value!, now)}`
        : `Market fresh · ${formatMonitorAgo(autopilotMarketUpdatedAt.value!, now)}`,
    reservedCashText: formatBchFromSats(autopilotReservedBchSats(run.walletName)),
    walletFreeBchText: formatBchFromSats(
      (bchBalance.value > lockedBchSats.value ? bchBalance.value - lockedBchSats.value : 0n),
    ),
    canEdit: canEditAutopilotRun(run.status),
    roundCard,
    step: round ? (round.phase === 'buying' ? 1 : 2) : 0,
    gainUsdText,
    progressText: `${Math.round(progress)}%`,
    winsText: run.history.length ? `${wins}/${run.history.length}` : '--',
    runningFor: formatAutopilotDuration(now - run.startedAt).replace(/ h\b/, 'h').replace(/ min\b/, 'm'),
    ongoing,
    roundDetail,
    startedText: formatAutoSpotGridTradeTime(run.startedAt),
    walletName: run.walletName,
    status: run.status,
    tone: run.status === 'attention' ? 'warn' : run.status === 'stopping' ? 'warn' : run.status === 'running' ? 'ok' : 'done',
    label: run.status === 'running' ? 'Running'
      : run.status === 'stopping' ? 'Stopping'
        : run.status === 'attention' ? 'Needs attention'
          : run.status === 'completed' ? 'Goal reached' : 'Stopped',
    message: run.message,
    fundText: formatBchFromSats(settings.fundSats),
    cashText: formatBchFromSats(cash),
    gainText: retained ? '--' : formatSignedBch(gain),
    gainApproximate: equity === null,
    retained: retained ? {
      amountText: formatTokenAmount(BigInt(retained.tokenAmountRaw), retained.decimals),
      symbol: retained.symbol ?? retained.name,
      costText: formatBchFromSats(BigInt(retained.costSats)),
      feeText: formatBchFromSats(BigInt(retained.buyFeeSats)),
      stoppedAt: formatAutoSpotGridTradeTime(retained.stoppedAt),
    } : null,
    recoveryRequired: run.recoveryRequired === true,
    goalText: formatBchFromSats(goal),
    progress,
    rounds: run.roundsDone,
    roundLines,
    roundNumber: round?.n ?? null,
    limits: [
      `Reserved strategy funds: ${formatBchFromSats(cash)} BCH not currently committed to a buy${round?.tokenAmountRaw ? ', plus the round token position' : ''}`,
      `Total loss cap: ${formatFixedDecimal(settings.maxLossHundredths, 2)}% (stops and sells everything if the fund falls to ${formatBchFromSats(lossCapFloorSats(settings.fundSats, settings.maxLossHundredths))} BCH)`,
      `Each round: sells ${formatFixedDecimal(settings.roundGainBps, 2)}% above its buy; closed at market at -${formatFixedDecimal(settings.roundStopBps, 2)}% or after ${Math.round(settings.patienceMs / 3_600_000)} h`,
      `Unfilled buys are cancelled after ${Math.round(settings.buyTimeoutMs / 60_000)} min. Runs only while Purze is open and this wallet is unlocked. After a break of more than 3 minutes, it asks first.`,
    ],
    recent: run.history.map((record) => ({
      cost: `${formatBchFromSats(BigInt(record.costSats))} → ${formatBchFromSats(BigInt(record.proceedsSats))} BCH`,
      endedText: formatAutoSpotGridTradeTime(record.endedAt),
      key: `${record.n}-${record.endedAt}`,
      round: record.n,
      symbol: record.symbol ?? record.name,
      iconUri: orderIconUri(record.category),
      outcomeIcon: record.outcome === 'target' ? 'bullseye' : record.outcome === 'user-stop' ? 'hand' : record.outcome === 'patience' ? 'hourglass-half' : 'arrow-trend-down',
      text: `Round ${record.n} · ${record.symbol ?? record.name}`,
      profit: formatSignedBch(BigInt(record.profitSats)),
      tone: BigInt(record.profitSats) > 0n ? 'positive' : BigInt(record.profitSats) < 0n ? 'negative' : '',
      outcome: record.outcome === 'target' ? 'target hit' : record.outcome === 'user-stop' ? 'stopped by you' : record.outcome.replace('-', ' '),
    })),
  };
});

const autopilotShowAllRounds = ref(false);
const autopilotOpen = ref({ round: true, ongoing: true, orders: false, rounds: false, limits: false });
type AutopilotSection = keyof typeof autopilotOpen.value;
function toggleAutopilotSection(section: AutopilotSection) {
  autopilotOpen.value = { ...autopilotOpen.value, [section]: !autopilotOpen.value[section] };
}
const autopilotAllOpen = computed(() => Object.values(autopilotOpen.value).every(Boolean));
function setAllAutopilotSections(open: boolean) {
  autopilotOpen.value = { round: open, ongoing: open, orders: open, rounds: open, limits: open };
}
const autopilotFailedIcons = ref<Record<string, boolean>>({});
function autopilotIconVisible(uri?: string): boolean {
  return !!uri && !autopilotFailedIcons.value[uri];
}
function onAutopilotIconError(uri?: string) {
  if (uri) autopilotFailedIcons.value = { ...autopilotFailedIcons.value, [uri]: true };
}

// A short text summary for sharing. It leaves the wallet name out on purpose.
async function shareAutopilotSummary() {
  const view = autopilotView.value;
  if (!view) return;
  const text = `Purze Autopilot: ${view.gainText} BCH${view.gainUsdText ? ` (${view.gainUsdText})` : ''} · ${view.progressText} of my +${view.goalText} BCH goal · ${view.rounds} round${view.rounds === 1 ? '' : 's'} done`;
  try {
    if (navigator.share) {
      await navigator.share({ text });
      return;
    }
    await navigator.clipboard.writeText(text);
    status.value = 'Summary copied. Paste it anywhere to share.';
  } catch {
    // sharing was cancelled or is unavailable
  }
}
// Every order this run placed, newest first. Read-only: cancelling happens only through Emergency stop.
const autopilotOrders = computed(() => {
  const run = autopilotRun.value;
  return run
    ? limitOrders.value.filter((order) => order.autopilotRunId === run.id).sort((a, b) => b.createdAt - a.createdAt)
    : [];
});

// Price text for the round market panel (same formatting as the round card).
function formatAutopilotChartPrice(value: number): string {
  return formatAutopilotPrice(value.toFixed(LIMIT_PRICE_DECIMALS)) ?? '--';
}

// Small live summary for the dashboard's Autopilot tool tile.
const dashAutopilot = computed(() => {
  const view = autopilotView.value;
  if (!view || !view.live) return null;
  return {
    gain: view.gainText,
    positive: !view.gainText.startsWith('-'),
    progress: view.progress,
    warn: view.tone !== 'ok',
    title: `Autopilot ${view.label.toLowerCase()} · ${view.gainText} of +${view.goalText} BCH goal · round ${view.roundNumber ?? view.rounds + 1}`,
  };
});
const showDashTools = computed(() =>
  !!activeWallet.value
  && !isChipnet.value
  && (ordersOverviewRunningCount.value > 0 || tradingPaused.value || isAutopilotLive.value),
);
const isAutopilotLive = computed(() => autopilotRun.value !== null && autopilotIsLive(autopilotRun.value));

const autopilotBanner = computed(() => {
  const run = autopilotRun.value;
  const view = autopilotView.value;
  if (!run || !view || !view.live) return null;
  return {
    tone: view.tone === 'ok' ? 'ok' : 'warn',
    text: `Autopilot ${view.label.toLowerCase()} · round ${view.roundNumber ?? view.rounds + 1} · ${view.gainText} of +${view.goalText} BCH`,
    title: `Autopilot ${view.label.toLowerCase()} · ${view.gainText} of +${view.goalText} BCH goal · round ${view.roundNumber ?? view.rounds + 1}. Tap to open.`,
  };
});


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
    ? limitOrders.value.filter((order) => order.category === category && !isAutopilotManagedOrder(order))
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
// Set when one row is opened from "My orders & grids": the sheet then shows only that order or grid.
const focusedTradeId = ref<string | null>(null);
const focusedTrade = computed(() => focusedTradeId.value === null ? null
  : autoSpotGrids.value.find((grid) => grid.id === focusedTradeId.value)
    ?? limitOrders.value.find((order) => order.id === focusedTradeId.value)
    ?? null);
const onlyFocused = <T extends { id: string }>(items: T[]) => focusedTrade.value ? items.filter((item) => item.id === focusedTradeId.value) : items;

const tradeSheetGrids = computed(() => onlyFocused(
  tradeSheetTab.value === 'running' ? tradeRunningGrids.value : tradeSheetTab.value === 'history' ? tradeHistoryGrids.value : [],
));
const tradeSheetOrders = computed(() => onlyFocused(
  tradeSheetTab.value === 'running' ? tradeRunningOrders.value : tradeSheetTab.value === 'history' ? tradeHistoryOrders.value : [],
));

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
  ...limitOrders.value.filter((order) => isLimitOrderRunning(order) && !isAutopilotManagedOrder(order)).map((order): OrdersOverviewItem => ({ kind: 'order', id: order.id, createdAt: order.createdAt, updatedAt: order.updatedAt ?? order.createdAt, order })),
  ...autoSpotGrids.value.filter((grid) => !isAutoSpotGridFinished(grid)).map((grid): OrdersOverviewItem => ({ kind: 'grid', id: grid.id, createdAt: grid.createdAt, updatedAt: grid.updatedAt ?? grid.createdAt, grid })),
]);
const ordersOverviewHistoryItems = computed<OrdersOverviewItem[]>(() => [
  ...limitOrders.value.filter((order) => !isLimitOrderRunning(order) && !isAutopilotManagedOrder(order)).map((order): OrdersOverviewItem => ({ kind: 'order', id: order.id, createdAt: order.createdAt, updatedAt: order.updatedAt ?? order.createdAt, order })),
  ...autoSpotGrids.value.filter(isAutoSpotGridFinished).map((grid): OrdersOverviewItem => ({ kind: 'grid', id: grid.id, createdAt: grid.createdAt, updatedAt: grid.updatedAt ?? grid.createdAt, grid })),
]);
// One read-only line for the live Autopilot run, so its locked funds stay visible without exposing its orders.
const ordersOverviewAutopilot = computed(() => {
  const run = autopilotRun.value;
  if (!run || !autopilotIsLive(run)) return null;
  const round = run.round;
  const name = round ? (round.symbol ?? round.name) : null;
  const phase = !round ? 'scanning'
    : round.phase === 'buying' ? `buying ${name}`
      : round.phase === 'exiting' ? `exiting ${name}`
        : `selling ${name}`;
  return {
    title: `Autopilot · round ${round?.n ?? run.roundsDone + 1}`,
    detail: run.status === 'attention' ? 'needs attention' : run.status === 'stopping' ? 'stopping' : phase,
    attention: run.status === 'attention',
  };
});
// Multi-wallet view: every row says which wallet runs it, and when more than one wallet has items the list can
// be narrowed to one wallet (Stop all then only stops that wallet's items).
const ordersOverviewWalletFilter = ref('all');
function ordersOverviewItemWallet(item: OrdersOverviewItem): string {
  return (item.kind === 'order' ? item.order : item.grid).walletName;
}
const ordersOverviewWalletChips = computed(() => {
  const source = ordersOverviewTab.value === 'running' ? ordersOverviewRunningItems.value : ordersOverviewHistoryItems.value;
  const counts = new Map<string, number>();
  for (const item of source) {
    const name = ordersOverviewItemWallet(item);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  if (counts.size < 2) return [];
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => Number(b.name === activeWalletName.value) - Number(a.name === activeWalletName.value) || a.name.localeCompare(b.name));
});
const ordersOverviewWalletSelected = computed(() =>
  ordersOverviewWalletChips.value.some((chip) => chip.name === ordersOverviewWalletFilter.value) ? ordersOverviewWalletFilter.value : 'all',
);
const ordersOverviewShowWallet = computed(() => walletNames.value.length > 1 || ordersOverviewWalletChips.value.length > 0);
function ordersOverviewRunsInBackground(item: OrdersOverviewItem): boolean {
  const source = item.kind === 'order' ? item.order : item.grid;
  return source.status === 'active' && source.walletName !== activeWalletName.value;
}

const ordersOverviewItems = computed(() => {
  const source = ordersOverviewTab.value === 'running' ? ordersOverviewRunningItems.value : ordersOverviewHistoryItems.value;
  return source
    .filter((item) => ordersOverviewWalletSelected.value === 'all' || ordersOverviewItemWallet(item) === ordersOverviewWalletSelected.value)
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
// "Stop all" covers every running limit order and grid in the overview, whatever the type filter shows
// (when a wallet is picked in the wallet filter, only that wallet's items).
// An item that is executing a trade right now cannot be stopped mid-trade, so it is counted and left alone.
const ordersOverviewStopAll = computed(() => {
  const orders: LimitOrder[] = [];
  const grids: AutoSpotGrid[] = [];
  let busy = 0;
  for (const item of ordersOverviewRunningItems.value) {
    if (ordersOverviewWalletSelected.value !== 'all' && ordersOverviewItemWallet(item) !== ordersOverviewWalletSelected.value) continue;
    const source = item.kind === 'order' ? item.order : item.grid;
    if (source.status === 'executing') {
      busy += 1;
    } else if (ordersOverviewCanCancel(item)) {
      if (item.kind === 'order') orders.push(item.order);
      else grids.push(item.grid);
    }
  }
  return { orders, grids, busy, total: orders.length + grids.length };
});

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
  ordersOverviewWalletFilter.value = 'all';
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

function ordersOverviewStatusSub(item: OrdersOverviewItem): string[] {
  if (item.kind === 'order') return [new Date(item.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })];
  const pnl = autoSpotGridPnlSummary(item.grid);
  if (pnl === null) return ['—'];
  const percent = gridPnlPercentText(ordersOverviewGridPercent(item.grid));
  return percent ? [gridPnlSatsText(pnl.totalSats), `(${percent})`] : [gridPnlSatsText(pnl.totalSats)];
}

function ordersOverviewStatusTone(item: OrdersOverviewItem): string {
  if (item.kind === 'order') return '';
  return gridPnlTone(autoSpotGridPnlSummary(item.grid)?.totalSats);
}

/** Combined P/L of the grids currently listed in the overview. */
function ordersOverviewGridPercent(grid: Parameters<typeof autoSpotGridPnlSummary>[0]): number | null {
  const pnl = autoSpotGridPnlSummary(grid);
  const invested = Number(grid.investmentSats);
  return pnl === null || !(invested > 0) ? null : (Number(pnl.totalSats) / invested) * 100;
}
// Built from the rows on screen, so it follows the wallet and type filters.
const ordersOverviewSummary = computed(() => {
  let invested = 0, orders = 0, active = 0, winning = 0, losing = 0;
  const ranked: { label: string; percent: number }[] = [];
  for (const item of ordersOverviewItems.value) {
    const isActive = !ordersOverviewCanResume(item);
    if (isActive) active += 1;
    if (item.kind !== 'grid') { orders += 1; continue; }
    invested += Number(item.grid.investmentUsd) || 0;
    const percent = ordersOverviewGridPercent(item.grid);
    if (percent === null) continue;
    if (isActive && percent > 0) winning += 1;
    if (isActive && percent < 0) losing += 1;
    ranked.push({ label: ordersOverviewTokenLabel(item), percent });
  }
  ranked.sort((a, b) => b.percent - a.percent);
  const show = (r?: { label: string; percent: number }) => (r ? `${r.label} ${gridPnlPercentText(r.percent)}` : '');
  return {
    invested: invested > 0 ? overviewCompactUsd(invested) : '—',
    openOrders: orders ? String(orders) : '',
    active, winning, losing, breakeven: active - winning - losing,
    best: show(ranked[0]),
    worst: show(ranked[ranked.length - 1]),
  };
});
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
  focusedTradeId.value = item.id;
  expandedActivityRows.value = { ...expandedActivityRows.value, [item.id]: true };
}

// Stop all opens a sheet (not a bare confirm) so the user can choose what happens to tokens the grids hold.
const stopAllDialogOpen = ref(false);
const stopAllSellTokens = ref(false);

// Grids that can be stopped with an automatic market sell: they hold tokens, are not mid-trade, are not already
// selling, and are not 'interrupted' (a trade may have been broadcast, which needs a manual check first).
const stopAllSellPlan = computed(() => {
  const sellable: AutoSpotGrid[] = [];
  let alreadySelling = 0;
  let needsCheck = 0;
  for (const grid of ordersOverviewStopAll.value.grids) {
    if (!autoSpotGridCanStopAndSell(grid)) continue;
    if (grid.exitReason) alreadySelling += 1;
    else if (grid.status === 'interrupted') needsCheck += 1;
    else sellable.push(grid);
  }
  return { sellable, alreadySelling, needsCheck };
});

const stopAllSellToggleHint = computed(() => {
  if (!stopAllSellTokens.value) return 'Off: tokens the grids bought stay in your wallet.';
  const { sellable, alreadySelling } = stopAllSellPlan.value;
  const count = sellable.length + alreadySelling;
  return `Sells the tokens held by ${count} grid${count === 1 ? '' : 's'} at market price (a limit up to 5% below the current price), in parts if needed, then ends ${count === 1 ? 'it' : 'them'}. If a sale would move the price more than 5%, it is split into smaller parts that go out one after another right away. Miner fees apply. Keep Purze open with the wallet unlocked until it finishes.`;
});

function closeStopAllDialog() {
  stopAllDialogOpen.value = false;
}

function stopAllOrdersAndGrids() {
  if (!ordersOverviewStopAll.value.total) return;
  stopAllSellTokens.value = false;
  stopAllDialogOpen.value = true;
}

function confirmStopAllOrdersAndGrids() {
  const { orders, grids, busy, total } = ordersOverviewStopAll.value;
  const wantsSell = stopAllSellTokens.value;
  stopAllDialogOpen.value = false;
  if (!total) return;
  const sellIds = new Set(wantsSell ? stopAllSellPlan.value.sellable.map((grid) => grid.id) : []);
  // Grids already selling keep selling when the user chose to sell; otherwise stopping cancels the sale.
  const keepSellingIds = new Set(
    wantsSell ? grids.filter((grid) => autoSpotGridCanStopAndSell(grid) && grid.exitReason).map((grid) => grid.id) : [],
  );
  for (const order of orders) cancelLimitOrder(order);
  let selling = 0;
  let stopped = orders.length;
  for (const grid of grids) {
    if (keepSellingIds.has(grid.id)) {
      selling += 1;
    } else if (sellIds.has(grid.id)) {
      if (stopAutoSpotGridAndSell(grid, { bulk: true })) selling += 1;
      else {
        stopAutoSpotGridKeepTokens(grid);
        stopped += 1;
      }
    } else {
      stopAutoSpotGridKeepTokens(grid);
      stopped += 1;
    }
  }
  if (selling > 0) void checkLimitOrders();
  const sellNote = selling > 0
    ? `${selling} grid${selling === 1 ? ' is' : 's are'} selling tokens to BCH; keep Purze open with the wallet unlocked until they finish.`
    : '';
  const skippedNote = wantsSell && stopAllSellPlan.value.needsCheck > 0
    ? ` ${stopAllSellPlan.value.needsCheck} interrupted grid${stopAllSellPlan.value.needsCheck === 1 ? ' was' : 's were'} stopped without selling; check wallet activity first.`
    : '';
  const busyNote = busy ? ` ${busy} item${busy === 1 ? ' is' : 's are'} still finishing a trade. Stop again when it completes.` : '';
  status.value = [
    stopped > 0 ? `Stopped ${stopped} item${stopped === 1 ? '' : 's'}.` : '',
    sellNote,
  ].filter(Boolean).join(' ') + skippedNote + busyNote;
}

// After creating something, stay in the sheet and show it under Running instead of closing everything.
function showRunningAfterCreate(kind: 'order' | 'grid') {
  if (kind === 'order') {
    limitOrderAmount.value = '';
    limitOrderPriceBch.value = '';
    limitOrderPriceUsd.value = '';
    limitOrderExpiry.value = 'none';
    limitOrderQuoteText.value = '';
    limitOrderConsent.value = false;
    limitOrderFormError.value = '';
  } else {
    autoSpotGridInvestmentUsd.value = '';
    autoSpotGridConsent.value = false;
    autoSpotGridFormError.value = '';
  }
  focusedTradeId.value = null;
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

const limitOrderSellLockedRaw = computed(() =>
  lockedTokenAmountFor(limitOrderAsset.value?.category),
);

const limitOrderSellAvailableRaw = computed(() => {
  const asset = limitOrderAsset.value;
  if (!asset?.category) return 0n;
  return unlockedTokenAmount(asset.fungibleAmount ?? 0n, asset.category);
});

const limitOrderBuyAvailableSats = computed(() => {
  const spendable = unlockedBchSats.value;
  return spendable > AUTO_GRID_INITIAL_FEE_BUFFER_SATS
    ? spendable - AUTO_GRID_INITIAL_FEE_BUFFER_SATS
    : 0n;
});

const limitOrderPreview = computed(() => {
  const asset = limitOrderAsset.value;
  if (!asset || asset.decimals === undefined || !limitOrderAmount.value.trim() || !limitOrderPriceBch.value.trim()) return null;
  try {
    const amountRaw = parseFixedDecimal(limitOrderAmount.value, asset.decimals);
    const price = parseFixedDecimal(limitOrderPriceBch.value, LIMIT_PRICE_DECIMALS);
    const bchAtLimit = maxSpendAtLimitSats(amountRaw, price, asset.decimals);
    return {
      amount: `${formatTokenAmount(amountRaw, asset.decimals)} ${asset.symbol ?? asset.displayName}`,
      price: `${compactDecimalText(limitOrderPriceBch.value.trim())} BCH`,
      bch: formatBchFromSats(bchAtLimit),
      side: limitOrderSide.value,
    };
  } catch {
    return null;
  }
});

function useLimitOrderAmountPercent(percentage: 25 | 50 | 75 | 100) {
  const asset = limitOrderAsset.value;
  if (!asset || asset.decimals === undefined) return;
  let raw: bigint;
  if (limitOrderSide.value === 'sell') {
    raw = (limitOrderSellAvailableRaw.value * BigInt(percentage)) / 100n;
  } else {
    try {
      const price = parseFixedDecimal(limitOrderPriceBch.value, LIMIT_PRICE_DECIMALS);
      const budgetSats = (limitOrderBuyAvailableSats.value * BigInt(percentage)) / 100n;
      raw = (budgetSats * (10n ** BigInt(asset.decimals)) * LIMIT_PRICE_SCALE)
        / (price * 100_000_000n);
    } catch {
      limitOrderFormError.value = 'Enter a valid limit price before using a BCH percentage.';
      return;
    }
  }
  limitOrderAmount.value = raw > 0n ? formatFixedDecimal(raw, asset.decimals) : '';
  limitOrderFormError.value = raw > 0n
    ? ''
    : limitOrderSide.value === 'sell'
      ? 'No tokens are available after existing reservations.'
      : `Not enough BCH to buy one unit of ${asset.symbol ?? asset.displayName} at this limit.`;
  limitOrderQuoteText.value = '';
}

// What it takes to start a grid on the selected token: every interval must buy at least one token unit, so a
// token that costs a lot per unit needs a bigger investment (or fewer intervals).
const AUTO_GRID_SUGGESTED_MARGIN_PERCENT = 20n;

const autoSpotGridMinimum = computed(() => {
  const asset = limitOrderAsset.value;
  const rate = limitOrderBchUsdRate.value;
  const market = limitOrderMarketPriceBchScaled.value;
  if (!autoSpotGridEnabled.value || !asset || asset.decimals === undefined || rate === null || market === null) return null;
  try {
    const quantityText = String(autoSpotGridQuantity.value).trim();
    if (!/^\d+$/.test(quantityText)) return null;
    const quantity = Number(quantityText);
    if (quantity < 2 || quantity > 100) return null;
    const highBch = gridPriceBchScaledFromUsd(parseFixedDecimal(autoSpotGridHighUsd.value, GRID_PRICE_DECIMALS), rate);
    const minimumSats = minAutoSpotGridInvestmentSats({
      marketPriceBchScaled: market,
      highPriceBchScaled: highBch,
      gridQuantity: quantity,
      tokenDecimals: asset.decimals,
      entrySlippageBps: AUTO_GRID_ENTRY_SLIPPAGE_BPS,
    });
    // A margin covers the price and the BCH rate moving a little before the grid actually starts.
    const suggestedSats = (minimumSats * (100n + AUTO_GRID_SUGGESTED_MARGIN_PERCENT) + 99n) / 100n;
    const centsUp = (sats: bigint) => satsToUsdCents(sats, rate) + 1n;
    const investmentSats = autoSpotGridInvestmentSatsPreview.value;
    const spendable = autoSpotGridSpendableBchSats.value;
    const suggestedCents = centsUp(suggestedSats);
    return {
      quantity,
      symbol: asset.symbol ?? asset.displayName,
      highUsd: formatLimitOrderUsdPrice(Number(autoSpotGridHighUsd.value)),
      minimumUsd: formatFixedDecimal(centsUp(minimumSats), 2),
      minimumBch: formatBchFromSats(minimumSats),
      suggestedUsd: formatFixedDecimal(suggestedCents, 2),
      suggestedCents,
      belowMinimum: investmentSats !== null && investmentSats < minimumSats,
      maxIntervals: investmentSats !== null ? maxAutoSpotGridIntervalsForInvestment(investmentSats, highBch, asset.decimals) : 0,
      shortSats: spendable !== null && minimumSats > spendable ? minimumSats - spendable : 0n,
      shortUsd: spendable !== null && minimumSats > spendable ? formatFixedDecimal(centsUp(minimumSats - spendable), 2) : '',
    };
  } catch {
    return null;
  }
});

function useSuggestedAutoSpotGridInvestment() {
  const minimum = autoSpotGridMinimum.value;
  if (!minimum) return;
  autoSpotGridFormError.value = '';
  autoSpotGridInvestmentUsd.value = formatFixedDecimal(minimum.suggestedCents, 2);
}

function useMaxAutoSpotGridIntervals() {
  const minimum = autoSpotGridMinimum.value;
  if (!minimum || minimum.maxIntervals < 2) return;
  autoSpotGridFormError.value = '';
  autoSpotGridQuantity.value = String(minimum.maxIntervals);
}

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
    const poolImpact = BigInt(quote.impactBps);
    if (poolImpact > MAX_PRICE_IMPACT_BPS) {
      limitText += ` Price impact is ${formatFixedDecimal(poolImpact, 2)}%, above the 5% safe maximum, so it would be filled in smaller parts.`;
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
      autoSpotGridQuantity.value = String(autoSpotGridPresetIntervals(autoSpotGridPreset('balanced')));
      autoSpotGridTakeProfitPercent.value = AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT;
      autoSpotGridStopLossPercent.value = AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT;
      autoSpotGridTradeToleranceBpsValue.value = AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS;
    }
    autoSpotGridDefaultsApplied.value = true;
    autoSpotGridFormError.value = '';
  } catch (error) {
    autoSpotGridFormError.value = `Could not load suggested settings: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Balanced picks its level count from the amount; the other presets are fixed. */
function autoSpotGridPresetIntervals(preset: (typeof AUTO_GRID_PRESETS)[number]): number {
  return preset.id === 'balanced'
    ? balancedAutoSpotGridIntervals(autoSpotGridInvestmentSatsPreview.value, preset.rangePercent, preset.toleranceBps)
    : preset.intervals;
}

// Keep Balanced in step with the amount, unless the level count was changed by hand.
watch(() => autoSpotGridPresetIntervals(autoSpotGridPreset('balanced')), (next, previous) => {
  const balanced = autoSpotGridPreset('balanced');
  if (String(autoSpotGridQuantity.value).trim() === String(previous)
    && autoSpotGridTradeToleranceBpsValue.value === balanced.toleranceBps) {
    autoSpotGridQuantity.value = String(next);
  }
});

/** Says so when the chosen amount and spacing would lose to miner fees. */
const autoSpotGridFeeWarning = computed(() => {
  const investmentSats = autoSpotGridInvestmentSatsPreview.value;
  const marketUsd = limitOrderMarketPriceUsd.value;
  const intervals = Number(autoSpotGridQuantity.value);
  const low = Number(autoSpotGridLowUsd.value);
  const high = Number(autoSpotGridHighUsd.value);
  if (investmentSats === null || !marketUsd || !Number.isInteger(intervals) || intervals < 2 || !(high > low)) return '';
  const stepBps = ((high - low) / intervals / marketUsd) * 10_000;
  const gain = autoSpotGridRoundGainSats(investmentSats, intervals, stepBps, autoSpotGridTradeToleranceBpsValue.value);
  if (gain >= AUTO_GRID_ROUND_FEE_SATS * 2n) return '';
  const earns = gain > 0n ? `may earn only about ${gain.toLocaleString('en-US')} sats` : 'may earn nothing';
  return `Each buy and sell ${earns}, against about ${AUTO_GRID_ROUND_FEE_SATS.toLocaleString('en-US')} sats of miner fees. Invest more, use fewer levels or widen the range.`;
});

function applyAutoSpotGridPreset(id: AutoSpotGridPresetId) {
  const preset = autoSpotGridPreset(id);
  const marketPriceUsd = limitOrderMarketPriceUsd.value;
  if (marketPriceUsd === null || marketPriceUsd <= 0) {
    autoSpotGridFormError.value = 'A current USD reference price is required to apply a preset';
    return;
  }
  try {
    const currentPriceUsdScaled = parseFixedDecimal(marketPriceUsd.toFixed(GRID_PRICE_DECIMALS), GRID_PRICE_DECIMALS);
    const range = suggestAutoSpotGridPriceRange(currentPriceUsdScaled, preset.rangePercent);
    autoSpotGridLowUsd.value = formatFixedDecimal(range.lowPriceUsdScaled, GRID_PRICE_DECIMALS);
    autoSpotGridHighUsd.value = formatFixedDecimal(range.highPriceUsdScaled, GRID_PRICE_DECIMALS);
    autoSpotGridQuantity.value = String(autoSpotGridPresetIntervals(preset));
    autoSpotGridTakeProfitPercent.value = preset.takeProfitPercent;
    autoSpotGridStopLossPercent.value = preset.stopLossPercent;
    autoSpotGridTradeToleranceBpsValue.value = preset.toleranceBps;
    autoSpotGridDefaultsApplied.value = true;
    autoSpotGridFormError.value = '';
  } catch (error) {
    autoSpotGridFormError.value = `Could not apply preset: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Highlights a preset while the non-price settings still match it; editing any field un-highlights it. */
const activeAutoSpotGridPresetId = computed<AutoSpotGridPresetId | null>(() => {
  const match = AUTO_GRID_PRESETS.find((preset) =>
    String(autoSpotGridQuantity.value).trim() === String(autoSpotGridPresetIntervals(preset))
    && String(autoSpotGridTakeProfitPercent.value).trim() === preset.takeProfitPercent
    && String(autoSpotGridStopLossPercent.value).trim() === preset.stopLossPercent
    && autoSpotGridTradeToleranceBpsValue.value === preset.toleranceBps);
  return match?.id ?? null;
});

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

// --- Add or withdraw funds on a running Grid or Autopilot ---------------------------------------------
// Opens FundAdjustSheet instead of the browser prompt. The wallet that owns the grid or run is read in the
// background (resolveTradingWallet), so the active wallet never has to be switched just to move a budget.
type FundSheetState = {
  kind: 'grid' | 'autopilot';
  id: string;
  direction: 1 | -1;
  walletName: string;
  title: string;
  subtitle: string;
  loading: boolean;
  loadError: string;
  availableSats: bigint;
  priceText: string | null;
  applying: boolean;
  applyError: string;
};
const fundSheet = ref<FundSheetState | null>(null);
let fundSheetRequestId = 0;

async function freeWalletBchSats(walletName: string): Promise<bigint> {
  const context = await resolveTradingWallet(walletName);
  if (!context) {
    throw new Error(`Wallet "${walletName}" could not be opened. Check that it still exists and that Purze is on Mainnet.`);
  }
  const utxos = await context.wallet.getUtxos();
  const total = utxos.reduce((sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum, 0n);
  return availableForNewAutoSpotGridSats(total, walletName);
}

function closeFundSheet() {
  fundSheetRequestId++;
  fundSheet.value = null;
}

async function loadFundSheet(requestId: number) {
  const state = fundSheet.value;
  if (!state) return;
  state.loading = true;
  state.loadError = '';
  try {
    if (state.kind === 'grid') {
      const grid = autoSpotGrids.value.find((candidate) => candidate.id === state.id);
      if (!grid) throw new Error('This grid is no longer available');
      const price = await fetchTokenPriceText(grid.category);
      if (price === null) throw new Error('Current price is unavailable. Try again shortly.');
      const available = state.direction > 0 ? await freeWalletBchSats(grid.walletName) : BigInt(grid.cashBalanceSats);
      if (requestId !== fundSheetRequestId || !fundSheet.value) return;
      fundSheet.value.priceText = price;
      fundSheet.value.availableSats = available;
    } else {
      const run = autopilotRun.value;
      if (!run || run.id !== state.id) throw new Error('Autopilot is no longer running');
      const free = state.direction > 0 ? await freeWalletBchSats(run.walletName) : 0n;
      if (requestId !== fundSheetRequestId || !fundSheet.value) return;
      fundSheet.value.availableSats = state.direction > 0 ? free : autopilotReservedBchSats(run.walletName);
    }
    if (bchUsdRate.value === null) {
      void getBchUsdRateWithCache().then((rate) => { bchUsdRate.value = rate; }).catch(() => undefined);
    }
  } catch (error) {
    if (requestId === fundSheetRequestId && fundSheet.value) {
      fundSheet.value.loadError = error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (requestId === fundSheetRequestId && fundSheet.value) fundSheet.value.loading = false;
  }
}

function openFundSheet(state: Omit<FundSheetState, 'loading' | 'loadError' | 'availableSats' | 'priceText' | 'applying' | 'applyError'>) {
  const requestId = ++fundSheetRequestId;
  fundSheet.value = { ...state, loading: true, loadError: '', availableSats: 0n, priceText: null, applying: false, applyError: '' };
  void loadFundSheet(requestId);
}

function retryFundSheet() {
  void loadFundSheet(++fundSheetRequestId);
}

function editAutoSpotGridFunds(gridId: string, direction: 1 | -1) {
  const grid = autoSpotGrids.value.find((candidate) => candidate.id === gridId);
  if (!grid) return;
  openFundSheet({
    kind: 'grid',
    id: gridId,
    direction,
    walletName: grid.walletName,
    title: direction > 0 ? 'Add funds' : 'Withdraw unused',
    subtitle: `${grid.displayName} grid`,
  });
}

function editAutopilotFunds(direction: 1 | -1) {
  const run = autopilotRun.value;
  if (!run) return;
  openFundSheet({
    kind: 'autopilot',
    id: run.id,
    direction,
    walletName: run.walletName,
    title: direction > 0 ? 'Add funds' : 'Withdraw unused',
    subtitle: 'Autopilot',
  });
}

/** Live "what happens if" for the amount typed in the sheet. Never changes anything. */
function previewFundSheet(amountSats: bigint): FundPreview {
  const state = fundSheet.value;
  if (!state) return { error: '', lines: [] };
  const fmt = (sats: bigint) => `${formatBchFromSats(sats)} ${bchTicker.value}`;
  const signed = amountSats * BigInt(state.direction);
  try {
    if (state.kind === 'grid') {
      const grid = autoSpotGrids.value.find((candidate) => candidate.id === state.id);
      if (!grid) throw new Error('This grid is no longer available');
      if (state.priceText === null) throw new Error('Current price is unavailable. Try again shortly.');
      const changes = planGridFundChange(grid, signed, state.priceText);
      return {
        error: '',
        lines: [
          { label: 'Grid fund', from: fmt(BigInt(grid.investmentSats)), to: fmt(BigInt(changes.investmentSats)) },
          { label: 'Unused in grid', from: fmt(BigInt(grid.cashBalanceSats)), to: fmt(BigInt(changes.cashBalanceSats)) },
        ],
      };
    }
    const run = autopilotRun.value;
    if (!run || run.id !== state.id) throw new Error('Autopilot is no longer running');
    const idle = autopilotReservedBchSats(run.walletName);
    const changes = planAutopilotFundChange(run, signed, idle, autopilotCurrentValueSats(run));
    return {
      error: '',
      lines: [
        { label: 'Autopilot fund', from: fmt(BigInt(run.config.fundSats)), to: fmt(BigInt(changes.config.fundSats)) },
        { label: 'Idle cash', from: fmt(BigInt(run.cashSats)), to: fmt(BigInt(changes.cashSats)) },
      ],
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), lines: [] };
  }
}

const fundSheetNote = computed(() => {
  const state = fundSheet.value;
  if (!state) return '';
  if (state.kind === 'grid') {
    return state.direction > 0
      ? 'Your BCH stays in the wallet and is only reserved for this grid. Future buys are resized; tokens already held keep their sell levels.'
      : 'Only BCH the grid is not using can be withdrawn. Future buys are resized; tokens already held keep their sell levels.';
  }
  return 'Your BCH stays in the wallet and is only reserved. Target and loss cap now use the new fund. An open round keeps its size.';
});

async function submitFundSheet(amountSats: bigint) {
  const state = fundSheet.value;
  if (!state || state.applying) return;
  const requestId = fundSheetRequestId;
  state.applying = true;
  state.applyError = '';
  try {
    const signed = amountSats * BigInt(state.direction);
    if (state.kind === 'grid') {
      const before = autoSpotGrids.value.find((candidate) => candidate.id === state.id);
      if (!before) throw new Error('This grid is no longer available');
      const price = await fetchTokenPriceText(before.category);
      if (price === null) throw new Error('Current price is unavailable. Try again shortly.');
      // Nothing below awaits, so the trading engine cannot change the grid half way through.
      const grid = autoSpotGrids.value.find((candidate) => candidate.id === state.id);
      if (!grid) throw new Error('This grid is no longer available');
      if (isCheckingLimitOrders.value) throw new Error('Purze is checking trades. Try again in a few seconds.');
      const changes = planGridFundChange(grid, signed, price);
      const summary = `Grid fund: ${formatBchFromSats(BigInt(grid.investmentSats))} → ${formatBchFromSats(BigInt(changes.investmentSats))} BCH`;
      if (!updateAutoSpotGrid(state.id, { ...changes, message: summary })) throw new Error('The grid changed. Close this and try again.');
      pushNotification('tradingActivity', `${grid.displayName}. ${summary}`);
      status.value = grid.status === 'failed' ? `${summary}. Tap Resume to restart the grid.` : summary;
    } else {
      const run = autopilotRun.value;
      if (!run || run.id !== state.id) throw new Error('Autopilot is no longer running');
      if (autopilotTickBusy || isCheckingLimitOrders.value) throw new Error('Autopilot is busy. Try again in a few seconds.');
      const idle = autopilotReservedBchSats(run.walletName);
      const changes = planAutopilotFundChange(run, signed, idle, autopilotCurrentValueSats(run));
      const summary = `Autopilot fund: ${formatBchFromSats(BigInt(run.config.fundSats))} → ${formatBchFromSats(BigInt(changes.config.fundSats))} BCH`;
      updateAutopilotRun({ ...changes, message: summary });
      pushNotification('tradingActivity', summary);
      status.value = summary;
    }
    if (requestId === fundSheetRequestId) fundSheet.value = null;
  } catch (error) {
    if (fundSheet.value && requestId === fundSheetRequestId) {
      fundSheet.value.applyError = error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (fundSheet.value && requestId === fundSheetRequestId) fundSheet.value.applying = false;
  }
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

function addToGridLot(lot: AutoSpotGridLot, added: AutoSpotGridLot): AutoSpotGridLot {
  return {
    ...lot,
    amountRaw: (BigInt(lot.amountRaw) + BigInt(added.amountRaw)).toString(),
    costSats: (BigInt(lot.costSats) + BigInt(added.costSats)).toString(),
    buyTransactionIds: [...lot.buyTransactionIds, ...added.buyTransactionIds],
  };
}

/** A split buy is complete once no more than 5% of it is left, the same tolerance as a full buy. */
function needsAnotherPart(requestedRaw: bigint, boughtRaw: bigint): boolean {
  return (requestedRaw - boughtRaw) * 20n > requestedRaw;
}

/** Execution limit for a grid level trade: the level price, relaxed by the trade tolerance in the safe direction. */
function gridTradeLimitBchScaled(side: LimitOrderSide, levelPriceBchScaled: bigint, toleranceBps: number): bigint {
  return autoSpotGridTradeLimitPrice(side, levelPriceBchScaled, toleranceBps);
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

// Cancelled trades are hidden from a grid's Trade history unless the user turns them on.
const showCancelledTrades = ref(false);

function autoSpotGridCancelledCount(grid: AutoSpotGrid): number {
  return grid.trades.filter((trade) => trade.status === 'cancelled').length;
}

function autoSpotGridVisibleHistory(grid: AutoSpotGrid): AutoSpotGridTrade[] {
  const all = autoSpotGridTradeHistory(grid);
  return showCancelledTrades.value ? all : all.filter((trade) => trade.status !== 'cancelled');
}

// Failed attempts stay in the data. These only decide what the Trade history list draws.
const HIDE_FAILED_KEY = 'purze_hide_failed_attempts';
function readHideFailed(): boolean {
  try { return localStorage.getItem(HIDE_FAILED_KEY) !== 'false'; } catch { return true; }
}
const hideFailedAttempts = ref(readHideFailed());
function toggleHideFailed() {
  hideFailedAttempts.value = !hideFailedAttempts.value;
  revealedFailed.value = {};
  try { localStorage.setItem(HIDE_FAILED_KEY, String(hideFailedAttempts.value)); } catch { /* keeps for this visit */ }
}

type HistoryFilter = 'all' | 'filled' | 'open' | 'failed';
const historyFilters = ref<Record<string, HistoryFilter>>({});
const revealedFailed = ref<Record<string, boolean>>({});

function historyFilter(gridId: string): HistoryFilter {
  return historyFilters.value[gridId] ?? 'all';
}

function setHistoryFilter(gridId: string, filter: HistoryFilter) {
  historyFilters.value = { ...historyFilters.value, [gridId]: filter };
}

function autoSpotGridFailedCount(grid: AutoSpotGrid): number {
  return grid.trades.filter((trade) => trade.status === 'failed').length;
}

function autoSpotGridHistoryEntries(grid: AutoSpotGrid): HistoryEntry[] {
  const filter = historyFilter(grid.id);
  const trades = autoSpotGridVisibleHistory(grid).filter((trade) => {
    if (filter === 'filled') return trade.status === 'completed' || trade.status === 'partial';
    if (filter === 'open') return trade.status === 'pending';
    if (filter === 'failed') return trade.status === 'failed';
    return !hideFailedAttempts.value || trade.status !== 'failed';
  });
  const entries = groupTradeHistory(trades);
  // The "hidden" line was tapped: list the failed groups right under it, at the top.
  if (filter === 'all' && hideFailedAttempts.value && revealedFailed.value[grid.id]) {
    return [...groupTradeHistory(grid.trades.filter((trade) => trade.status === 'failed')), ...entries];
  }
  return entries;
}

provide('notifyCopy', (message: string) => { status.value = message; });

type FailedAttempt = { message?: string; createdAt: number; updatedAt?: number };
function groupFailedAttempts(attempts: FailedAttempt[]): { message: string; times: number[] }[] {
  const groups = new Map<string, number[]>();
  for (const attempt of attempts) {
    const message = attempt.message || 'Retry - no fill';
    const times = groups.get(message) ?? [];
    times.push(attempt.updatedAt ?? attempt.createdAt);
    groups.set(message, times);
  }
  return Array.from(groups, ([message, times]) => ({ message, times }));
}

const copiedFailedId = ref('');
const copyFailedError = ref('');
let copiedFailedTimer: ReturnType<typeof setTimeout> | undefined;
async function copyFailedLog(entryId: string, attempts: FailedAttempt[]) {
  const lines = attempts.map((a) => `${formatAutoSpotGridTradeTime(a.updatedAt ?? a.createdAt)}  ${a.message || 'Retry - no fill'}`);
  const inputs = readRejectedTxLog();
  if (inputs.length) lines.push('', 'Rejected inputs (this device):', JSON.stringify(inputs, null, 2));
  copyFailedError.value = '';
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
  } catch {
    copyFailedError.value = 'Could not copy. Your browser blocked the clipboard.';
    return;
  }
  status.value = 'Input log copied';
  copiedFailedId.value = entryId;
  clearTimeout(copiedFailedTimer);
  copiedFailedTimer = setTimeout(() => { copiedFailedId.value = ''; }, 2000);
}

function failedRangeText(from: number, to: number): string {
  const start = formatCompactTradeTime(from || undefined);
  if (start === formatCompactTradeTime(to || undefined)) return start;
  return `${start} – ${new Date(to).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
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
    const limitPriceBchScaled = gridTradeLimitBchScaled(
      'buy',
      gridPriceBchScaledFromUsd(priceUsdScaled, rate),
      autoSpotGridTradeToleranceBps(grid),
    );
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

function autoSpotGridTriggerStatusText(trigger: AutoSpotGridPendingTrigger): string {
  if (trigger.status === 'waiting') return 'Waiting for price';
  if (trigger.status === 'executing') return 'Building or broadcasting';
  if (trigger.armedAt === undefined) return 'Armed';
  const remainingMs = Math.max(0, trigger.armedAt + AUTO_GRID_ARMED_RETRY_WINDOW_MS - limitOrderClock.value);
  const seconds = Math.ceil(remainingMs / 1000);
  return remainingMs > 0 ? `Armed · ${seconds}s retry window` : 'Armed · retry window ending';
}

function autoSpotGridTriggerReason(trigger: AutoSpotGridPendingTrigger): string | null {
  const message = trigger.message;
  if (!message) return null;
  if (/above.*limit|below.*limit|outside.*limit/i.test(message)) return 'Latest quote is outside the execution limit, including pool fee and price impact.';
  if (/no active .*pool|liquidity|cannot fill|fill .*amount/i.test(message)) return 'Not enough executable Cauldron liquidity for the full amount.';
  if (/timed out|connecting|connection|pool data|pool check/i.test(message)) return 'Cauldron pool connection was temporarily unavailable.';
  if (/paused|no longer active/i.test(message)) return 'Execution was paused because the wallet or tab changed.';
  return message;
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
      const reservedTokenAmount = lockedTokenAmountFor(asset.category);
      const spendableTokenAmount = availableTokenAmount > reservedTokenAmount
        ? availableTokenAmount - reservedTokenAmount
        : 0n;
      if (amountRaw > spendableTokenAmount) {
        throw new Error(
          `Only ${formatTokenAmount(spendableTokenAmount, asset.decimals)}${asset.symbol ? ` ${asset.symbol}` : ''} is available. ${formatTokenAmount(reservedTokenAmount, asset.decimals)} is reserved by existing orders, grids or Autopilot.`,
        );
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
        + reservedAutoSpotGridBchSats(activeWalletName.value)
        + autopilotReservedBchSats(activeWalletName.value);
      const orderSpend = maxSpendAtLimitSats(amountRaw, limitPrice, asset.decimals);
      if (orderSpend + reservedBchSats + AUTO_GRID_INITIAL_FEE_BUFFER_SATS > availableBchSats) {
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
      ...(limitOrderExpiry.value === 'none'
        ? {}
        : { expiresAt: Date.now() + (limitOrderExpiry.value === '24h' ? 24 : 7 * 24) * 60 * 60 * 1000 }),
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

// "Pump ladder": sells three quarters in steps above the current price and keeps the last quarter.
const PUMP_LADDER_MULTIPLIERS_PERCENT = [150n, 200n, 300n] as const;

async function createPumpLadder() {
  limitOrderFormError.value = '';
  const asset = limitOrderAsset.value;
  const wallet = activeWallet.value;
  const walletName = activeWalletName.value;
  if (tradingPaused.value) { limitOrderFormError.value = 'Trading is paused. Resume trading first.'; return; }
  if (!asset?.category || asset.decimals === undefined) { limitOrderFormError.value = 'Select a token with known decimal precision'; return; }
  if (!(wallet instanceof Wallet || wallet instanceof HDWallet) || wallet.network !== NetworkType.Mainnet) { limitOrderFormError.value = 'Select an unlocked Mainnet wallet'; return; }
  if (!limitOrderConsent.value) { limitOrderFormError.value = 'Confirm automatic execution before creating the ladder'; return; }

  isCreatingLimitOrder.value = true;
  try {
    const decimals = asset.decimals;
    const utxos = await wallet.getUtxos();
    const held = utxos.reduce((sum, utxo) => utxo.token && !utxo.token.nft && utxo.token.category.toLowerCase() === asset.category!.toLowerCase()
      ? sum + BigInt(utxo.token.amount) : sum, 0n);
    const reserved = lockedTokenAmountFor(asset.category);
    const spendable = held > reserved ? held - reserved : 0n;
    // An empty amount means everything that is free.
    const total = limitOrderAmount.value.trim() ? parseFixedDecimal(limitOrderAmount.value, decimals) : spendable;
    if (total > spendable) throw new Error(`Only ${formatTokenAmount(spendable, decimals)} is free to sell`);
    const part = total / 4n;
    if (part <= 0n) throw new Error('Buy some of this token first: the ladder needs at least 4 of its smallest units');
    const freeBch = utxos.reduce((sum, utxo) => !utxo.token ? sum + BigInt(utxo.satoshis) : sum, 0n);
    if (freeBch < reservedAutoSpotGridBchSats(walletName) + AUTO_GRID_INITIAL_FEE_BUFFER_SATS) {
      throw new Error(`Keep about ${formatBchFromSats(AUTO_GRID_INITIAL_FEE_BUFFER_SATS)} BCH free for miner fees`);
    }
    const price = await fetchTokenPriceText(asset.category);
    if (price === null) throw new Error('A current price is needed to set the ladder');
    const market = marketPriceBchScaledFromSatsPerUnit(price, decimals);
    const targets = PUMP_LADDER_MULTIPLIERS_PERCENT.map((percent) => formatFixedDecimal((market * percent) / 100n, LIMIT_PRICE_DECIMALS));
    const size = formatTokenAmount(part, decimals);
    if (!window.confirm(`Create 3 sell orders of ${size} ${asset.symbol || asset.displayName} each?\n\n1.5x: ${targets[0]} BCH\n2x: ${targets[1]} BCH\n3x: ${targets[2]} BCH\n\nThe rest stays in your wallet. There is no stop loss.`)) return;
    if (activeWalletName.value !== walletName) throw new Error('Wallet changed; nothing was created');

    const now = Date.now();
    const orders: LimitOrder[] = targets.map((target, index) => ({
      id: `${now}-ladder-${index}-${Math.random().toString(36).slice(2)}`,
      walletName,
      category: asset.category!,
      displayName: asset.displayName,
      symbol: asset.symbol,
      decimals,
      side: 'sell',
      amountRaw: part.toString(),
      amountText: size,
      limitPriceBch: target,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      transactionIds: [],
    }));
    const previous = limitOrders.value;
    limitOrders.value = [...orders, ...previous];
    try {
      persistLimitOrders();
    } catch (error) {
      limitOrders.value = previous;
      throw error;
    }
    status.value = 'Pump ladder created. Purze monitors it while this wallet is unlocked and the app is open.';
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
    if (!AUTO_GRID_TRADE_TOLERANCE_OPTIONS.some((value) => value === autoSpotGridTradeToleranceBpsValue.value)) {
      throw new Error('Choose a valid grid fill tolerance');
    }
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
      const minimumSats = minAutoSpotGridInvestmentSats({
        marketPriceBchScaled: currentPriceBchScaled,
        highPriceBchScaled,
        gridQuantity,
        tokenDecimals: asset.decimals,
        entrySlippageBps: AUTO_GRID_ENTRY_SLIPPAGE_BPS,
      });
      const fitIntervals = maxAutoSpotGridIntervalsForInvestment(investmentSats, highPriceBchScaled, asset.decimals);
      const minimumUsd = formatFixedDecimal(satsToUsdCents(minimumSats, bchUsdRate) + 1n, 2);
      throw new Error(
        `Investment is too small for ${gridQuantity} intervals on this token. You need at least about $${minimumUsd} (${formatBchFromSats(minimumSats)} BCH)`
        + (fitIntervals >= 2 ? `, or use up to ${fitIntervals} intervals with your current amount.` : ', or choose fewer intervals.'),
      );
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

    const sizing = await import('./lib/defi/cauldronLimitOrders');
    const initialFit = await sizing.previewSafeTradeSize(asset.category, 'buy', initialBuyAmountRaw, initialBuyLimitPriceBch, asset.decimals);
    if (initialFit.tokenRaw === 0n) {
      throw new Error(`The initial buy cannot execute right now. ${initialFit.message ?? ''}`);
    }
    let depthNote = '';
    if (needsAnotherPart(initialBuyAmountRaw, initialFit.tokenRaw)) {
      depthNote += `\n\nTHIN POOL: only about ${formatTokenAmount(initialFit.tokenRaw, asset.decimals)} of ${formatTokenAmount(initialBuyAmountRaw, asset.decimals)} (${formatBchFromSats(initialFit.bchSats)} BCH) fits now. The grid will likely start with just that part and keep the rest as BCH.`;
    }
    const levelQuote = await sizing.quoteCauldronTrade(asset.category, 'buy', smallestGridBuyAmount, asset.decimals);
    if (levelQuote.kind === 'ok' && BigInt(levelQuote.impactBps) > BigInt(autoSpotGridTradeToleranceBpsValue.value)) {
      depthNote += `\n\nEach grid buy would have about ${formatFixedDecimal(BigInt(levelQuote.impactBps), 2)}% price impact, more than your fill tolerance, so level buys may fill only partly. A smaller investment, more intervals or a deeper pool helps.`;
    }

    const startConfirmed = window.confirm(
      `Starting this grid buys up to about $${formatFixedDecimal(satsToUsdCents(initialBuyBudgetSats, bchUsdRate), 2)} (${formatBchFromSats(initialBuyBudgetSats)} BCH) of ${asset.displayName} right away, at up to 2% above the current price.${depthNote}\n\nThe other half stays as BCH for grid buys.\n\nLevel trades may fill up to ${autoSpotGridTradeToleranceBpsValue.value / 100}% beyond the trigger in the safe direction. Take profit or stop loss will sell all grid-held tokens and end the grid for good. When you stop a grid later, you can choose to keep the tokens or sell them to BCH.\n\nStart now?`,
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
      tradeToleranceBps: autoSpotGridTradeToleranceBpsValue.value,
      initialMarketPriceUsdScaled: marketPriceUsdScaled.toString(),
      levelPricesBch: levels.map((level) => gridPriceBchScaledFromUsd(level, bchUsdRate).toString()),
      lastPriceBchScaled: currentPriceBchScaled.toString(),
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
  if (isAutopilotManagedOrder(order)) {
    status.value = 'This order belongs to Autopilot. Open Autopilot and use Emergency stop to cancel it.';
    return;
  }
  updateLimitOrder(order.id, {
    status: 'cancelled',
    message: order.status === 'partial'
      ? 'Acknowledged by you; any broadcast transactions remain on-chain'
      : 'Cancelled by you',
  });
}

function resumeLimitOrder(order: LimitOrder) {
  if (order.status !== 'failed' && order.status !== 'interrupted') return;
  if (isAutopilotManagedOrder(order)) {
    status.value = 'This order belongs to Autopilot. Open Autopilot to manage it.';
    return;
  }
  if (order.transactionIds.length > 0) {
    status.value = 'This order has broadcast transactions and cannot be resumed automatically';
    return;
  }
  if (
    order.status === 'interrupted'
    && !window.confirm('This order may have been submitted before Purze closed. Check wallet activity first. Resume only if you confirmed no trade was broadcast.')
  ) return;
  holdTrading(order.id);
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
  clearGridExitRecheck(current.id);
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

// While a stop-and-sell is still selling its remaining parts (the 5% price impact limit forces a split), look
// again every couple of seconds instead of waiting for the next 15s check, so the rest goes out as soon as the
// pools show the previous part. After GRID_EXIT_RECHECK_MAX_ATTEMPTS quiet tries the normal timer takes over.
const GRID_EXIT_RECHECK_DELAY_MS = 2_500;
const GRID_EXIT_RECHECK_MAX_ATTEMPTS = 24;
const gridExitRechecks = new Map<string, { attempts: number; timer: ReturnType<typeof setTimeout> }>();

function clearGridExitRecheck(gridId: string) {
  const entry = gridExitRechecks.get(gridId);
  if (entry) clearTimeout(entry.timer);
  gridExitRechecks.delete(gridId);
}

function scheduleGridExitRecheck(gridId: string) {
  const previous = gridExitRechecks.get(gridId);
  if (previous) clearTimeout(previous.timer);
  const attempts = (previous?.attempts ?? 0) + 1;
  if (attempts > GRID_EXIT_RECHECK_MAX_ATTEMPTS) {
    gridExitRechecks.delete(gridId);
    return;
  }
  const timer = setTimeout(() => {
    const grid = autoSpotGrids.value.find((candidate) => candidate.id === gridId);
    if (!grid || grid.status !== 'active' || !grid.exitReason) {
      gridExitRechecks.delete(gridId);
      return;
    }
    void checkLimitOrders();
  }, GRID_EXIT_RECHECK_DELAY_MS);
  gridExitRechecks.set(gridId, { attempts, timer });
}

function stopAutoSpotGridAndSell(grid: AutoSpotGrid, options: { bulk?: boolean } = {}): boolean {
  const current = autoSpotGrids.value.find((candidate) => candidate.id === grid.id);
  if (!current || !autoSpotGridCanStopAndSell(current)) {
    closeGridStopDialog();
    return false;
  }
  if (
    !options.bulk
    && current.status === 'interrupted'
    && !window.confirm('This grid may have broadcast a trade before Purze closed. Check wallet activity first. Sell only if you confirmed no trade was broadcast.')
  ) return false;
  const now = Date.now();
  if (updateAutoSpotGrid(current.id, {
    status: 'active',
    pendingAction: undefined,
    exitReason: current.exitReason ?? 'manual',
    trades: current.trades.map((trade) => trade.status === 'interrupted'
      ? { ...trade, status: 'cancelled' as const, updatedAt: now, message: 'Replaced by stop and sell' }
      : trade),
    message: 'Stopping: selling grid tokens to BCH (limit up to 5% below the current price). Keep Purze open and the wallet unlocked.',
  })) {
    clearGridExitRecheck(current.id);
    if (!options.bulk) {
      status.value = `Selling ${current.displayName} grid tokens to BCH`;
      closeGridStopDialog();
      void checkLimitOrders();
    }
    return true;
  }
  return false;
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
  if (!automatic) {
    clearGridAutoRetry(grid.id);
    holdTrading(grid.id);
  }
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

// --- Orders and grids: ask before trading on a plan made before a break -------------------------------
const tradingWatch = ref<TradingWatch>(loadTradingWatch());
/** Held items that would trade right now, waiting for the person. */
const tradingAsks = ref<Record<string, { kind: 'order' | 'grid'; text: string }>>({});

function loadTradingWatch(): TradingWatch {
  try {
    const value = JSON.parse(localStorage.getItem('purze.tradingWatch.v1') ?? 'null');
    if (value && Number.isFinite(value.seenAt) && Array.isArray(value.held)) {
      return { seenAt: value.seenAt, held: value.held.filter((id: unknown) => typeof id === 'string') };
    }
  } catch {
    // Unreadable: treated like a long break, which only asks.
  }
  return { seenAt: 0, held: [] };
}

function saveTradingWatch(watch: TradingWatch) {
  tradingWatch.value = watch;
  try {
    localStorage.setItem('purze.tradingWatch.v1', JSON.stringify(watch));
  } catch {
    // Kept in memory; a reload then counts as a break.
  }
}

/** Call before orders or grids trade. A pause or a hidden app is judged when trading carries on. */
function noticeTradingBreak() {
  if (tradingPaused.value || isChipnet.value || document.visibilityState !== 'visible') return;
  const activeIds = [
    ...limitOrders.value.filter((order) => order.status === 'active' && !isAutopilotManagedOrder(order)),
    ...autoSpotGrids.value.filter((grid) => grid.status === 'active'),
  ].map((item) => item.id);
  saveTradingWatch(observeTrading(tradingWatch.value, activeIds, Date.now()));
}

function isTradingHeld(id: string): boolean {
  return tradingWatch.value.held.includes(id);
}

function holdTrading(id: string) {
  if (!isTradingHeld(id)) saveTradingWatch({ ...tradingWatch.value, held: [...tradingWatch.value.held, id] });
}

function releaseTrading(id: string) {
  delete tradingAsks.value[id];
  if (isTradingHeld(id)) saveTradingWatch({ ...tradingWatch.value, held: tradingWatch.value.held.filter((held) => held !== id) });
}

const tradingPrompts = computed(() => Object.entries(tradingAsks.value)
  .filter(([id, ask]) => (ask.kind === 'order'
    ? limitOrders.value.some((order) => order.id === id && order.status === 'active')
    : autoSpotGrids.value.some((grid) => grid.id === id && grid.status === 'active')))
  .map(([id, ask]) => ({ id, ...ask })));

function continueTradingAfterBreak(id: string) {
  releaseTrading(id);
  void checkLimitOrders();
}

function cancelOrderAfterBreak(id: string) {
  if (updateLimitOrder(id, { status: 'cancelled', message: 'Cancelled by you after a break' })) releaseTrading(id);
}

/** Start the grid again from today's price: levels passed during the break are not traded. */
async function recalculateGridAfterBreak(id: string) {
  const grid = autoSpotGrids.value.find((candidate) => candidate.id === id);
  if (!grid || grid.status !== 'active') return;
  try {
    const [price, bchUsdRate] = await Promise.all([fetchTokenPriceText(grid.category), getBchUsdRateWithCache()]);
    if (price === null) throw new Error('No current price');
    const frozen = grid.levelPricesBch;
    const market = frozen
      ? marketPriceBchScaledFromSatsPerUnit(price, grid.decimals)
      : marketPriceUsdScaledFromSatsPerUnit(price, grid.decimals, bchUsdRate);
    const levels = frozen
      ? frozen.map(BigInt)
      : calculateGridLevels(parseFixedDecimal(grid.lowPriceUsd, GRID_PRICE_DECIMALS), parseFixedDecimal(grid.highPriceUsd, GRID_PRICE_DECIMALS), grid.gridQuantity);
    const current = autoSpotGrids.value.find((candidate) => candidate.id === id);
    if (!current || current.status !== 'active') return;
    const reference = rebaseGridReference(market, current.lots
      .filter((lot) => lot.status === 'holding' && levels[lot.sellLevelIndex] !== undefined)
      .map((lot) => levels[lot.sellLevelIndex]));
    const now = Date.now();
    gridDropGuards.delete(id);
    if (!updateAutoSpotGrid(id, {
      lastPriceBchScaled: frozen ? reference.toString() : marketPriceBchScaledFromSatsPerUnit(price, grid.decimals).toString(),
      lastPriceUsdScaled: frozen ? marketPriceUsdScaledFromSatsPerUnit(price, grid.decimals, bchUsdRate).toString() : reference.toString(),
      // A take profit or stop loss is judged again at today's price.
      exitReason: current.exitReason === 'manual' ? current.exitReason : undefined,
      trades: current.trades.map((trade) => trade.status === 'pending'
        ? { ...trade, status: 'cancelled' as const, updatedAt: now, message: 'Dropped by you when recalculating' }
        : trade),
      message: 'Recalculated from the current price',
    })) return;
    releaseTrading(id);
    void checkLimitOrders();
  } catch (error) {
    status.value = `Could not recalculate: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const gridDropGuards = new Map<string, GridDropGuard>();
/** Last grid broadcast per wallet: the next trade waits so it does not spend the same coins. */
const gridLastBroadcastAt = new Map<string, number>();

async function checkAutoSpotGrid(gridSnapshot: AutoSpotGrid, wallet: Wallet | HDWallet, walletAddressAtStart: string): Promise<boolean> {
  let grid = autoSpotGrids.value.find((candidate) => candidate.id === gridSnapshot.id);
  if (!grid || grid.status !== 'active') return false;
  const unchecked = Date.now() - grid.updatedAt;
  if (unchecked > GRID_MONITOR_GAP_MS) {
    const warning = `${grid.displayName} grid was not checked for ${Math.round(unchecked / 60_000)} min. Stop loss cannot act while Purze is asleep or closed`;
    status.value = warning;
    pushNotification('tradingActivity', warning);
  }
  let holdNote: string | undefined;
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

  // Take profit, stop loss and manual stop also apply while a split initial buy is still filling.
  const seedExit = grid.initialBuyPending && autoSpotGridHoldingAmountRaw(grid) > 0n
    ? grid.exitReason ?? autoSpotGridExitReason(pnlSats, BigInt(grid.investmentSats), pnlHundredths(grid.takeProfitPercent), pnlHundredths(grid.stopLossPercent))
    : null;
  noticeTradingBreak();
  if (seedExit && !isTradingHeld(grid.id)) {
    if (!updateAutoSpotGrid(grid.id, { exitReason: seedExit, initialBuyPending: false })) return false;
    grid = { ...grid, exitReason: seedExit, initialBuyPending: false };
  }

  if (grid.initialBuyPending) {
    action = {
      kind: 'seed',
      amountRaw: BigInt(grid.initialBuyAmountRaw),
      limitPriceBchScaled: parseFixedDecimal(grid.initialBuyLimitPriceBch, LIMIT_PRICE_DECIMALS),
    };
  } else {
    const lowestLevel = grid.levelPricesBch?.[0];
    const belowFloor = lowestLevel !== undefined
      && autoSpotGridHoldingAmountRaw(grid) > 0n
      && gridBelowFloor(marketPriceBchScaled, lowestLevel, pnlHundredths(grid.stopLossPercent));
    const exitReason = grid.exitReason ?? autoSpotGridExitReason(
      pnlSats,
      BigInt(grid.investmentSats),
      pnlHundredths(grid.takeProfitPercent),
      pnlHundredths(grid.stopLossPercent),
    ) ?? (belowFloor ? 'stop-loss' : null);
    if (exitReason) {
      const gridIdForExit = grid.id;
      if (!grid.exitReason && !isTradingHeld(gridIdForExit) && !updateAutoSpotGrid(gridIdForExit, { exitReason, lastPnlSats: pnlSats.toString() })) return false;
      grid = autoSpotGrids.value.find((candidate) => candidate.id === gridIdForExit) ?? grid;
      const holdingLots = grid.lots.filter((lot) => lot.status === 'holding');
      const holdingAmount = holdingLots.reduce((sum, lot) => sum + BigInt(lot.amountRaw), 0n);
      if (holdingAmount === 0n) {
        updateAutoSpotGrid(grid.id, {
          status: 'completed',
          exitReason,
          lastPriceUsdScaled: marketPriceUsdScaled.toString(),
          lastPriceBchScaled: marketPriceBchScaled.toString(),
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
      let levelPricesBch: bigint[];
      let marketTriggerPrice: bigint;
      let previousTriggerPrice: bigint;
      try {
        levels = calculateGridLevels(
          parseFixedDecimal(grid.lowPriceUsd, GRID_PRICE_DECIMALS),
          parseFixedDecimal(grid.highPriceUsd, GRID_PRICE_DECIMALS),
          grid.gridQuantity,
        );
        levelPricesBch = grid.levelPricesBch
          ? grid.levelPricesBch.map(BigInt)
          : levels.map((level) => gridPriceBchScaledFromUsd(level, bchUsdRate));
        marketTriggerPrice = grid.levelPricesBch ? marketPriceBchScaled : marketPriceUsdScaled;
        previousTriggerPrice = grid.levelPricesBch
          ? BigInt(grid.lastPriceBchScaled ?? marketPriceBchScaled.toString())
          : BigInt(grid.lastPriceUsdScaled ?? marketPriceUsdScaled.toString());
      } catch (error) {
        updateAutoSpotGrid(grid.id, { status: 'failed', message: `Invalid saved grid range: ${error instanceof Error ? error.message : String(error)}` });
        return false;
      }
      const pendingTrade = grid.trades.find((trade) => trade.status === 'pending' && trade.kind === 'grid');
      if (pendingTrade) {
        const now = Date.now();
        if (autoSpotGridPendingTradeExpired(pendingTrade, now)) {
          updateAutoSpotGrid(grid.id, {
            lastPriceUsdScaled: marketPriceUsdScaled.toString(),
            lastPriceBchScaled: marketPriceBchScaled.toString(),
            lastPnlSats: pnlSats.toString(),
            trades: grid.trades.map((trade) => trade.id === pendingTrade.id
              ? {
                ...trade,
                status: 'cancelled',
                updatedAt: now,
                message: `Armed attempt expired after ${AUTO_GRID_ARMED_RETRY_WINDOW_MS / 1000}s; it will re-arm on a new level crossing`,
              }
              : trade),
            message: 'Grid trigger expired without an executable quote; monitoring for the next crossing',
          });
          return false;
        }
        const levelIndex = pendingTrade.levelIndex;
        if (levelIndex !== undefined && levelPricesBch[levelIndex] !== undefined) {
          const lot = pendingTrade.side === 'sell'
            ? grid.lots.find((candidate) => candidate.id === pendingTrade.lotId && candidate.status === 'holding')
            : undefined;
          if (pendingTrade.side === 'buy' || lot) {
            action = {
              kind: pendingTrade.side,
              amountRaw: BigInt(pendingTrade.amountRaw),
              limitPriceBchScaled: gridTradeLimitBchScaled(
                pendingTrade.side,
                levelPricesBch[levelIndex],
                autoSpotGridTradeToleranceBps(grid),
              ),
              ...(pendingTrade.side === 'buy'
                ? {
                  lot: {
                    id: '',
                    buyLevelIndex: levelIndex,
                    sellLevelIndex: levelIndex + 1,
                    amountRaw: '',
                    costSats: '',
                    status: 'holding' as const,
                    buyTransactionIds: [],
                  },
                }
                : { lot }),
            };
          }
        }
      }

      const upward = marketTriggerPrice > previousTriggerPrice;
      const storedGuard = gridDropGuards.get(grid.id);
      const guard = gridDropGuard(
        storedGuard,
        previousTriggerPrice,
        marketTriggerPrice,
        levelPricesBch.filter((_, index) => index < grid!.gridQuantity && !grid!.lots.some((lot) => lot.status === 'holding' && lot.buyLevelIndex === index)),
        Date.now(),
      );
      if (guard) gridDropGuards.set(grid.id, guard);
      else gridDropGuards.delete(grid.id);
      if (guard && !guard.released) holdNote = 'Price is falling through several levels; grid buys wait until it steadies';
      const buyReference = guard ? guard.from : previousTriggerPrice;
      if (!action && upward) {
        const lot = grid.lots
          .filter((candidate) =>
            candidate.status === 'holding'
            && levelPricesBch[candidate.sellLevelIndex] !== undefined
            && previousTriggerPrice < levelPricesBch[candidate.sellLevelIndex]
            && marketTriggerPrice >= levelPricesBch[candidate.sellLevelIndex],
          )
          .sort((a, b) => a.sellLevelIndex - b.sellLevelIndex)[0];
        if (lot) {
          action = {
            kind: 'sell',
            amountRaw: BigInt(lot.amountRaw),
            limitPriceBchScaled: gridTradeLimitBchScaled(
              'sell',
              levelPricesBch[lot.sellLevelIndex],
              autoSpotGridTradeToleranceBps(grid),
            ),
            lot,
          };
        }
      }
      if (!action && !holdNote && marketTriggerPrice < buyReference) {
        const soldLine = justSoldGridLine(grid.trades);
        const crossedBuyLevel = levelPricesBch
          .map((price, index) => ({ price, index }))
          .filter(({ price, index }) =>
            index < grid!.gridQuantity
            && index !== soldLine
            && buyReference > price
            && marketTriggerPrice <= price
            && !grid!.lots.some((lot) => lot.status === 'holding' && lot.buyLevelIndex === index),
          )
          .sort((a, b) => b.index - a.index)[0];
        if (crossedBuyLevel) {
          const startingBuyBudgetSats = BigInt(grid.investmentSats) - BigInt(grid.investmentSats) / 2n;
          const buyBudgetPerLevelSats = startingBuyBudgetSats / BigInt(grid.gridQuantity);
          const availableGridCashSats = BigInt(grid.cashBalanceSats);
          const orderBudgetSats = availableGridCashSats < buyBudgetPerLevelSats ? availableGridCashSats : buyBudgetPerLevelSats;
          const limitPriceBchScaled = gridTradeLimitBchScaled(
            'buy',
            crossedBuyLevel.price,
            autoSpotGridTradeToleranceBps(grid),
          );
          const amountRaw = orderBudgetSats > 0n
            ? tokenAmountForBchBudgetSats(orderBudgetSats, limitPriceBchScaled, grid.decimals)
            : 0n;
          if (amountRaw > 0n && maxSpendAtLimitSats(amountRaw, limitPriceBchScaled, grid.decimals) <= orderBudgetSats) {
            action = { kind: 'buy', amountRaw, limitPriceBchScaled, lot: { id: '', buyLevelIndex: crossedBuyLevel.index, sellLevelIndex: crossedBuyLevel.index + 1, amountRaw: '', costSats: '', status: 'holding', buyTransactionIds: [] } };
          } else {
            updateAutoSpotGrid(grid.id, {
              status: 'failed',
              lastPriceUsdScaled: marketPriceUsdScaled.toString(),
              lastPriceBchScaled: marketPriceBchScaled.toString(),
              lastPnlSats: pnlSats.toString(),
              message: 'Available grid investment is too small to place the next buy; adjust the grid configuration',
            });
            return false;
          }
        }
      }
      if (!action) {
        if (!holdNote) releaseTrading(grid.id);
        const now = Date.now();
        if (pendingTrade && !autoSpotGridPendingTradeExpired(pendingTrade, now)) {
          updateAutoSpotGrid(grid.id, {
            lastPriceUsdScaled: marketPriceUsdScaled.toString(),
            lastPriceBchScaled: marketPriceBchScaled.toString(),
            lastPnlSats: pnlSats.toString(),
            message: pendingTrade.message
              ? `${pendingTrade.message}; keeping this grid level armed`
              : `Grid level is armed; retrying for up to ${AUTO_GRID_ARMED_RETRY_WINDOW_MS / 1000}s`,
          });
        } else {
          updateAutoSpotGrid(grid.id, {
            lastPriceUsdScaled: marketPriceUsdScaled.toString(),
            lastPriceBchScaled: marketPriceBchScaled.toString(),
            lastPnlSats: pnlSats.toString(),
            message: holdNote,
          });
        }
        return false;
      }
    }
  }

  noticeTradingBreak();
  // "Stop and sell" is the person's own instruction, so it is never held.
  if (isTradingHeld(grid.id) && !(action.kind === 'exit' && action.reason === 'manual')) {
    const last = BigInt(grid.lastPriceBchScaled ?? '0');
    const change = last > 0n ? Number(((marketPriceBchScaled - last) * 10_000n) / last) / 100 : 0;
    const moved = `Price is ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(2)}% since it last checked.`;
    const next = action.kind === 'exit'
      ? `It would sell all its tokens at market (${action.reason}). To keep them, use Stop on the grid.`
      : action.kind === 'seed'
        ? 'Its initial buy is still waiting, capped at its original limit.'
        : `It would ${action.kind} at a grid level.`;
    tradingAsks.value[grid.id] = { kind: 'grid', text: `${grid.displayName} grid: ${moved} ${next}` };
    // The last price is left as it was, so Continue still sees the same crossing.
    updateAutoSpotGrid(grid.id, { message: 'Waiting for your answer before trading' });
    return false;
  }
  releaseTrading(grid.id);

  if (Date.now() - (gridLastBroadcastAt.get(grid.walletName) ?? 0) < GRID_TRADE_SPACING_MS) {
    // The last price is left as it was, so the same crossing is picked up by the next check.
    if (action.kind === 'exit') scheduleGridExitRecheck(grid.id);
    else updateAutoSpotGrid(grid.id, { message: 'Waiting for the last trade to register before the next one' });
    return false;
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
      ? `buy at grid level ${(action.lot?.buyLevelIndex ?? 0) + 1}`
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
    levelIndex: tradeLevelIndex as number | undefined,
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
    const result = await executionModule.executeCauldronLimitOrder(
      wallet,
      walletAddressAtStart,
      transientOrder,
      () => isTradingWalletCurrent(grid!.walletName, wallet),
      { poolSnapshot: getLivePoolSnapshot(grid.category) ?? undefined, continueSplit: action.kind === 'exit' },
    );
    if (result.kind === 'waiting') {
      if (action.kind === 'exit') scheduleGridExitRecheck(grid.id);
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid!.id) ?? grid;
      const updatedAt = Date.now();
      // Our own first part pushed the price past the entry limit. Don't retry for ever: run the grid with what was bought.
      if (
        action.kind === 'seed'
        && result.reason === 'price'
        && autoSpotGridHoldingAmountRaw(currentGrid) > 0n
        && updatedAt - pendingTrade.createdAt! >= AUTO_GRID_SEED_STALL_MS
      ) {
        const message = 'Grid started with the part of the initial buy that fit the pool; the unspent BCH stays in the grid';
        updateAutoSpotGrid(grid.id, {
          status: 'active',
          initialBuyPending: false,
          pendingAction: undefined,
          lastPriceUsdScaled: marketPriceUsdScaled.toString(),
          lastPriceBchScaled: marketPriceBchScaled.toString(),
          trades: currentGrid.trades.map((trade) => trade.id === tradeId
            ? { ...trade, status: 'cancelled' as const, updatedAt, message }
            : trade),
          message,
        });
        return false;
      }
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
    gridLastBroadcastAt.set(grid.walletName, Date.now());
    grid = autoSpotGrids.value.find((candidate) => candidate.id === grid!.id) ?? grid;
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
      for (const seed of seedLots) {
        // Parts of a split buy are added to the same lot per sell level.
        const held = lots.find((lot) => lot.status === 'holding' && lot.buyLevelIndex === null && lot.sellLevelIndex === seed.sellLevelIndex);
        lots = held
          ? lots.map((lot) => lot === held ? addToGridLot(lot, seed) : lot)
          : [...lots, seed];
      }
      cashBalanceSats -= supplySats;
      initialBuyPending = result.partial && needsAnotherPart(action.amountRaw, demandRaw);
      message = `Initial token inventory bought; ${result.transactionIds.length} transaction${result.transactionIds.length === 1 ? '' : 's'} broadcast`;
    } else if (action.kind === 'buy') {
      if (supplySats > cashBalanceSats || !action.lot) throw new Error('Grid buy exceeded its BCH budget');
      const bought: AutoSpotGridLot = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        buyLevelIndex: action.lot.buyLevelIndex,
        sellLevelIndex: action.lot.sellLevelIndex,
        amountRaw: demandRaw.toString(),
        costSats: supplySats.toString(),
        status: 'holding',
        buyTransactionIds: result.transactionIds,
      };
      const held = lots.find((lot) => lot.status === 'holding' && lot.buyLevelIndex === bought.buyLevelIndex);
      lots = held ? lots.map((lot) => lot === held ? addToGridLot(lot, bought) : lot) : [...lots, bought];
      cashBalanceSats -= supplySats;
      message = `Grid buy filled at level ${action.lot.buyLevelIndex! + 1}`;
    } else {
      const proceedsSats = demandRaw;
      cashBalanceSats += proceedsSats;
      if (result.partial) {
        lots = sellFromAutoSpotGridLots(lots, supplySats, proceedsSats, result.transactionIds, action.lot?.id);
        if (action.kind === 'exit') scheduleGridExitRecheck(grid.id);
        message = `Sold ${formatTokenAmount(supplySats, grid.decimals)} of ${formatTokenAmount(action.amountRaw, grid.decimals)} to limit price impact; the rest follows`;
      } else if (action.kind === 'sell' && action.lot) {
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
          ? 'Grid stopped; grid tokens sold to BCH within the 5% liquidation limit'
          : `${autoSpotGridExitLabel(action.reason)} reached; grid tokens sold within the 5% liquidation limit`;
      }
    }
    const nextGrid: AutoSpotGrid = {
      ...grid,
      status: gridStatus,
      initialBuyPending,
      initialBuyAmountRaw: initialBuyPending ? (action.amountRaw - demandRaw).toString() : grid.initialBuyAmountRaw,
      cashBalanceSats: cashBalanceSats.toString(),
      lots,
      transactionIds,
      pendingAction: undefined,
      exitReason: completedExitReason ?? grid.exitReason,
      trades: grid.trades.map((trade) => {
        if (trade.id !== tradeId) return trade;
        const isBuy = trade.side === 'buy';
        return {
          ...trade,
          status: 'completed' as const,
          amountRaw: result.partial ? supplySats.toString() : trade.amountRaw,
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
    if (result.partial && action.kind === 'sell' && action.lot) {
      const armedAt = Date.now();
      nextGrid.trades.push({
        id: createAutoSpotGridTradeId(),
        side: 'sell',
        kind: 'grid',
        status: 'pending',
        amountRaw: (action.amountRaw - supplySats).toString(),
        limitPriceBch: formatFixedDecimal(action.limitPriceBchScaled, LIMIT_PRICE_DECIMALS),
        levelIndex: action.lot.sellLevelIndex,
        lotId: action.lot.id,
        createdAt: armedAt,
        updatedAt: armedAt,
        transactionIds: [],
        message: 'Remaining part of a split sell',
      });
    }
    if (result.partial && action.kind === 'buy' && action.lot && needsAnotherPart(action.amountRaw, demandRaw)) {
      const armedAt = Date.now();
      nextGrid.trades.push({
        id: createAutoSpotGridTradeId(),
        side: 'buy',
        kind: 'grid',
        status: 'pending',
        amountRaw: (action.amountRaw - demandRaw).toString(),
        limitPriceBch: formatFixedDecimal(action.limitPriceBchScaled, LIMIT_PRICE_DECIMALS),
        levelIndex: action.lot.buyLevelIndex ?? undefined,
        createdAt: armedAt,
        updatedAt: armedAt,
        transactionIds: [],
        message: 'Remaining part of a split buy',
      });
    }
    const tradedTokenAmountRaw = tradeSide === 'buy' ? demandRaw : supplySats;
    const tradedBchAmountSats = tradeSide === 'buy' ? supplySats : demandRaw;
    pushNotification(
      'tradingActivity',
      `Auto Spot Grid ${grid.displayName}: ${tradeSide === 'buy' ? 'Bought' : 'Sold'} ${formatTokenAmount(tradedTokenAmountRaw, grid.decimals)} ${grid.symbol || grid.displayName} for ${formatBchFromSats(tradedBchAmountSats)} BCH (${grid.walletName}).`,
    );
    if (!updateAutoSpotGrid(grid.id, nextGrid)) {
      status.value = `${grid.displayName} grid ${tradeSide} was broadcast, but could not be saved. Check activity in ${grid.walletName} before resuming.`;
    } else {
      status.value = `Grid ${tradeSide === 'buy' ? 'bought' : 'sold'} ${formatTokenAmount(tradedTokenAmountRaw, grid.decimals)} ${grid.symbol || grid.displayName} for ${formatBchFromSats(tradedBchAmountSats)} BCH${result.partial ? ' (partial)' : ''} · ${grid.walletName}`;
    }
    clearGridAutoRetry(grid.id);
    if (!(action.kind === 'exit' && result.partial)) clearGridExitRecheck(grid.id);
    return true;
  } catch (error) {
    const partialTransactionIds = executionModule && error instanceof executionModule.LimitOrderBroadcastError
      ? error.transactionIds
      : broadcastTransactionIds;
    if (partialTransactionIds.length > 0) {
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid!.id) ?? grid;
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
      status.value = `Auto Spot Grid needs attention: ${grid.displayName} · ${grid.walletName}`;
    } else if (executionModule && error instanceof executionModule.CauldronPoolFeedError) {
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid!.id) ?? grid;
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
      const currentGrid = autoSpotGrids.value.find((candidate) => candidate.id === grid!.id) ?? grid;
      const updatedAt = Date.now();
      updateAutoSpotGrid(grid.id, {
        status: 'failed',
        pendingAction: undefined,
        trades: currentGrid.trades.map((trade) => trade.id === tradeId
          ? { ...trade, status: 'failed' as const, updatedAt, message }
          : trade),
        message,
      });
      status.value = `Auto Spot Grid failed: ${grid.displayName} · ${grid.walletName}: ${message}`;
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
  const autopilotCount = runnable.filter((item) => 'side' in item && isAutopilotManagedOrder(item)).length;
  const manualCount = runnable.length - autopilotCount;
  const parts = [
    manualCount > 0 ? `${manualCount} active order${manualCount === 1 ? '' : 's'}` : '',
    autopilotCount > 0 ? 'Autopilot' : '',
  ].filter(Boolean).join(' + ');
  const label = `${parts}${walletCount > 1 ? ` across ${walletCount} wallets` : ''}`;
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
    if (!window.confirm('Resume trading? Limit orders and grids will check prices again. After more than 3 minutes, Purze asks before an outdated trade goes ahead.')) return;
    setTradingPaused(false);
    return;
  }
  setTradingPaused(true);
}

async function checkLimitOrders() {
  if (isCheckingLimitOrders.value) {
    limitOrderPoolWakePending = true;
    return;
  }
  const now = Date.now();
  let expiredAny = false;
  limitOrders.value = limitOrders.value.map((order) => {
    if (order.status !== 'active' || !order.expiresAt || order.expiresAt > now) return order;
    expiredAny = true;
    return { ...order, status: 'cancelled' as const, updatedAt: now, message: 'Cancelled automatically when the order expired' };
  });
  if (expiredAny && limitOrdersStorageAvailable) {
    try {
      persistLimitOrders();
    } catch (error) {
      status.value = error instanceof Error ? error.message : 'Could not save expired-order state';
    }
  }
  if (
    tradingPaused.value
    || (!limitOrdersStorageAvailable && !autoSpotGridsStorageAvailable)
    || document.visibilityState !== 'visible'
    || isChipnet.value
  ) return;
  noticeTradingBreak();
  const held = autopilotIsHeld();
  const allOrders = limitOrdersStorageAvailable
    ? limitOrders.value.filter((order) =>
      order.status === 'active'
      && !(held && order.autopilotRunId === autopilotRun.value?.id && autopilotHoldBlocksOrder(order.side, autopilotRun.value?.round?.phase))
      && (!order.autopilotRunId || !autopilotRun.value?.paused || order.autopilotRunId !== autopilotRun.value.id),
    )
    : [];
  const allGrids = autoSpotGridsStorageAvailable ? autoSpotGrids.value.filter((grid) => grid.status === 'active') : [];
  if (allOrders.length === 0 && allGrids.length === 0) return;

  isCheckingLimitOrders.value = true;
  limitOrderLastCheckedAt.value = Date.now();
  limitOrderClock.value = Date.now();
  try {
    // Keep each wallet serialized to avoid its UTXOs competing with themselves, but let independent
    // wallets progress together so a slow pool lookup cannot block every order.
    const walletNamesWithWork = [...new Set([...allOrders.map((o) => o.walletName), ...allGrids.map((g) => g.walletName)])]
      .sort((a, b) => Number(b === activeWalletName.value) - Number(a === activeWalletName.value) || a.localeCompare(b));
    const traded = await mapConcurrent(walletNamesWithWork, MAX_TRADING_WALLETS_IN_FLIGHT, async (walletName) => {
      let context: TradingWalletContext | null = null;
      try {
        context = await resolveTradingWallet(walletName);
      } catch (error) {
        console.error(`Could not open wallet ${walletName} for orders:`, error);
      }
      if (!context) return false;
      return checkWalletOrdersAndGrids(
        walletName,
        context,
        allOrders.filter((order) => order.walletName === walletName),
        allGrids.filter((grid) => grid.walletName === walletName),
      );
    });
    if (traded.some(Boolean)) {
      scheduleLimitOrderRecheck();
      // A trade may have been an Autopilot buy or sell: let Autopilot act on it without waiting for its next tick.
      if (autopilotIsLive(autopilotRun.value)) scheduleAutopilotTick(1_500);
    }
  } finally {
    isCheckingLimitOrders.value = false;
    // A grid trade that is waiting for its quote to clear is retried soon, not after a full interval.
    const hasWaitingGridTrade = autoSpotGrids.value.some((grid) => grid.status === 'active' && grid.trades.some((trade) => trade.status === 'pending'));
    if (hasWaitingGridTrade && !limitOrderRecheckTimer) scheduleLimitOrderRecheck(LIMIT_ORDER_PENDING_RECHECK_MS);
    if (limitOrderPoolWakePending) {
      limitOrderPoolWakePending = false;
      requestLimitOrderPoolCheck();
    }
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
    noticeTradingBreak(); // the app may have slept during the price request
    if (!triggered) {
      releaseTrading(order.id); // nothing outdated would trade: carry on as normal
      updateLimitOrder(order.id, { lastPrice: marketPrice, message: undefined });
      continue;
    }
    if (!order.autopilotRunId && isTradingHeld(order.id)) {
      tradingAsks.value[order.id] = {
        kind: 'order',
        text: `${order.symbol ?? order.displayName}: your limit ${order.side} was reached after a break. Continue to ${order.side} at your limit or better, or cancel it.`,
      };
      updateLimitOrder(order.id, { lastPrice: marketPrice, message: 'Waiting for your answer before trading' });
      continue;
    }

    if (limitOrders.value.find((current) => current.id === order.id)?.status !== 'active') continue;
    if (order.autopilotRunId && order.autopilotRunId === autopilotRun.value?.id && autopilotIsHeld()
      && autopilotHoldBlocksOrder(order.side, autopilotRun.value?.round?.phase)) continue;
    if (!updateLimitOrder(order.id, { status: 'executing', lastPrice: marketPrice, message: 'Target reached; fetching a fresh executable quote' })) return false;
    let executionModule: typeof import('./lib/defi/cauldronLimitOrders') | null = null;
    try {
      executionModule = await import('./lib/defi/cauldronLimitOrders');
      const result = await executionModule.executeCauldronLimitOrder(
        wallet,
        orderWalletAddress,
        order,
        () => isTradingWalletCurrent(walletName, wallet),
        { poolSnapshot: getLivePoolSnapshot(order.category) ?? undefined },
      );
      if (result.kind === 'waiting') {
        updateLimitOrder(order.id, { status: 'active', message: result.message });
        continue;
      }
      const traded = BigInt(order.side === 'buy' ? result.demandRaw : result.supplyRaw);
      const paid = BigInt(order.side === 'buy' ? result.supplyRaw : result.demandRaw);
      const filledToken = BigInt(order.filledTokenRaw ?? '0') + traded;
      const left = BigInt(order.amountRaw) > traded ? BigInt(order.amountRaw) - traded : 0n;
      const total = filledToken + left;
      // A full buy may land slightly under (one-satoshi step); a split sell continues until nothing is left.
      const more = result.partial && (order.side === 'sell' ? left > 0n : needsAnotherPart(total, filledToken));
      const progress = `${formatTokenAmount(filledToken, order.decimals)} of ${formatTokenAmount(total, order.decimals)}`;
      updateLimitOrder(order.id, {
        status: more ? 'active' : 'filled',
        amountRaw: (more ? left : total).toString(),
        transactionIds: [...order.transactionIds, ...result.transactionIds],
        filledTokenRaw: filledToken.toString(),
        filledBchSats: (BigInt(order.filledBchSats ?? '0') + paid).toString(),
        feeSats: (BigInt(order.feeSats ?? '0') + BigInt(result.feeSats)).toString(),
        message: more
          ? `${progress} ${order.side === 'buy' ? 'bought' : 'sold'} to stay within 5% price impact; the rest follows`
          : `Trade broadcast successfully; ${progress} ${order.side === 'buy' ? 'bought' : 'sold'}`,
      });
      const tokenAmount = order.side === 'buy' ? BigInt(result.demandRaw) : BigInt(result.supplyRaw);
      const bchAmount = order.side === 'buy' ? BigInt(result.supplyRaw) : BigInt(result.demandRaw);
      pushNotification(
        'tradingActivity',
        `Limit order ${more ? 'partly filled' : 'filled'}: ${order.side === 'buy' ? 'Bought' : 'Sold'} ${formatTokenAmount(tokenAmount, order.decimals)} ${order.symbol ?? order.displayName} for ${formatBchFromSats(bchAmount)} BCH (${walletName}).`,
      );
      status.value = `${isAutopilotManagedOrder(order) ? 'Autopilot' : 'Limit order'} ${order.side === 'buy' ? 'bought' : 'sold'} ${formatTokenAmount(tokenAmount, order.decimals)} ${order.symbol || order.displayName} for ${formatBchFromSats(bchAmount)} BCH${more ? ' (partial)' : ''} · ${walletName}`;
      scheduleLimitOrderRecheck();
      return true;
    } catch (error) {
      if (executionModule && error instanceof executionModule.LimitOrderBroadcastError) {
        updateLimitOrder(order.id, {
          status: 'partial',
          transactionIds: [...order.transactionIds, ...error.transactionIds],
          message: `${error.message}. Inspect wallet activity; this order will not retry automatically.`,
        });
        if (error.transactionIds.length > 0) {
          pushNotification('tradingActivity', `Limit order for ${order.displayName} needs attention: a partial transaction was broadcast. Inspect wallet activity (${walletName}).`);
        }
        status.value = `Limit ${order.side} needs attention: ${order.displayName} · ${walletName}`;
      } else if (executionModule && error instanceof executionModule.CauldronPoolFeedError) {
        updateLimitOrder(order.id, { status: 'active', message: `${error.message}; retrying` });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        updateLimitOrder(order.id, { status: 'failed', message });
        status.value = `Limit ${order.side} failed: ${order.displayName} · ${walletName}: ${message}`;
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

const limitOrderPoolSubscriptions = new Map<string, () => void>();
let limitOrderPoolWakeTimer: ReturnType<typeof setTimeout> | null = null;
let limitOrderPoolWakePending = false;

const limitOrderPoolCategorySignature = computed(() => {
  if (tradingPaused.value || isChipnet.value) return '';
  const categories = new Set<string>();
  if (limitOrdersStorageAvailable) {
    for (const order of limitOrders.value) {
      if (order.status === 'active' || order.status === 'executing') categories.add(order.category.toLowerCase());
    }
  }
  if (autoSpotGridsStorageAvailable) {
    for (const grid of autoSpotGrids.value) {
      if (grid.status === 'active' || grid.status === 'executing') categories.add(grid.category.toLowerCase());
    }
  }
  return [...categories].sort().join(',');
});

function requestLimitOrderPoolCheck() {
  if (
    tradingPaused.value
    || isChipnet.value
    || document.visibilityState !== 'visible'
  ) return;
  if (isCheckingLimitOrders.value) {
    limitOrderPoolWakePending = true;
    return;
  }
  if (limitOrderPoolWakeTimer) clearTimeout(limitOrderPoolWakeTimer);
  limitOrderPoolWakeTimer = setTimeout(() => {
    limitOrderPoolWakeTimer = null;
    void checkLimitOrders();
  }, 250);
}

function syncLimitOrderPoolSubscriptions() {
  const categories = new Set(
    limitOrderPoolCategorySignature.value
      .split(',')
      .filter(Boolean),
  );
  for (const [category, unsubscribe] of limitOrderPoolSubscriptions) {
    if (categories.has(category)) continue;
    unsubscribe();
    limitOrderPoolSubscriptions.delete(category);
  }
  for (const category of categories) {
    if (limitOrderPoolSubscriptions.has(category)) continue;
    try {
      limitOrderPoolSubscriptions.set(
        category,
        subscribePoolSpotPrice(category, () => requestLimitOrderPoolCheck()),
      );
    } catch (error) {
      console.error(`Could not monitor Cauldron pools for ${category}:`, error);
    }
  }
}

function clearLimitOrderPoolSubscriptions() {
  for (const unsubscribe of limitOrderPoolSubscriptions.values()) unsubscribe();
  limitOrderPoolSubscriptions.clear();
  if (limitOrderPoolWakeTimer) clearTimeout(limitOrderPoolWakeTimer);
  limitOrderPoolWakeTimer = null;
  limitOrderPoolWakePending = false;
}

watch(limitOrderPoolCategorySignature, syncLimitOrderPoolSubscriptions);

function startLimitOrderWatcher() {
  if (limitOrderTimer) clearInterval(limitOrderTimer);
  if (limitOrderRecheckTimer) clearTimeout(limitOrderRecheckTimer);
  limitOrderTimer = setInterval(() => void checkLimitOrders(), LIMIT_ORDER_CHECK_INTERVAL_MS);
  if (limitOrderClockTimer) clearInterval(limitOrderClockTimer);
  limitOrderClockTimer = setInterval(() => { limitOrderClock.value = Date.now(); }, 5_000);
  syncLimitOrderPoolSubscriptions();
  void checkLimitOrders();
}

function onLimitOrderVisibilityChange() {
  pageVisible.value = document.visibilityState === 'visible';
  limitOrderClock.value = Date.now();
  void syncWakeLock();
  if (document.visibilityState === 'visible') {
    void checkLimitOrders();
    autoRefreshAssets();
  }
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
  sendFormError.value = '';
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

/**
 * Real burn: spend the token UTXOs with no token output, so the tokens are destroyed and the BCH that was
 * locked inside those UTXOs comes back to the wallet as plain BCH (minus the miner fee). Sending tokens to a
 * burn address does NOT do this: the locked BCH travels to the burn address with the tokens.
 */
type TokenBurner = { tokenBurn(request: { category: string; tokenId: string; amount: bigint }, message?: string): Promise<{ txId?: string }> };
async function burnTokenReturningBch(wallet: ActiveWallet, category: string, amount: bigint): Promise<{ txId?: string }> {
  const burner = wallet as unknown as Partial<TokenBurner>;
  if (typeof burner.tokenBurn !== 'function') throw new Error('This wallet cannot burn tokens directly');
  try {
    return await burner.tokenBurn({ category, tokenId: category, amount }, 'burn'); // mainnet-js 3.x reads `category`; `tokenId` is kept for older builds
  } catch (error) {
    console.error('tokenBurn failed', error);
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Burn failed: ${detail || 'unknown error'}`);
  }
}

function categoryHoldsNft(category: string): boolean {
  return nftHoldings.value.some((holding) => holding.category === category);
}

// ---- Clean up dust (batch burn / sell) ----
const dustCandidates = ref<DustCandidate[]>([]);
const dustSelected = ref<Set<string>>(new Set());
const isScanningDust = ref(false);
const isBurningDust = ref(false);
const dustProgress = ref('');
const dustResult = ref('');
const dustSelection = computed(() => summariseDustSelection(dustCandidates.value, dustSelected.value));
const dustTokenLabel = (category: string): string => {
  const token = tokenList.value.find((entry) => entry.category === category);
  return token?.symbol || token?.displayName || `${category.slice(0, 8)}…`;
};
const dustAmountText = (candidate: DustCandidate): string => {
  const token = tokenList.value.find((entry) => entry.category === candidate.category);
  return formatCompactTokenAmount(candidate.burnAmount, token?.decimals ?? 0);
};

async function openDustCleanup() {
  const wallet = activeWallet.value;
  if (!wallet) return;
  if (wallet.network !== NetworkType.Mainnet) {
    status.value = 'Dust cleanup is only available on Mainnet';
    return;
  }
  closeWalletTools();
  dustResult.value = '';
  dustProgress.value = '';
  dustCandidates.value = [];
  dustSelected.value = new Set();
  activeOverlayScreen.value = 'dust-cleanup';
  await scanDust();
}

function closeDustCleanup() {
  if (isBurningDust.value) return; // never close mid-batch
  if (activeOverlayScreen.value === 'dust-cleanup') activeOverlayScreen.value = 'none';
}

async function scanDust() {
  const wallet = activeWallet.value;
  if (!wallet || isScanningDust.value) return;
  isScanningDust.value = true;
  try {
    const utxos = await wallet.getUtxos();
    await loadTokenPrices();
    dustCandidates.value = findDustCandidates({
      utxos: utxos.map((utxo) => ({
        satoshis: BigInt(utxo.satoshis),
        token: utxo.token ? { category: utxo.token.category, amount: utxo.token.amount ?? 0n, nft: utxo.token.nft } : undefined,
      })),
      priceSatsPerUnit: tokenPriceSats.value,
      lockedAmounts: lockedTokenAmounts.value,
    });
    // Preselect only tokens that have a market price of (almost) nothing; unpriced ones stay opt-in.
    dustSelected.value = new Set(dustCandidates.value
      .filter((candidate) => candidate.advice === 'burn' && candidate.valueSats !== null)
      .map((candidate) => candidate.category));
  } catch (error) {
    dustResult.value = error instanceof Error ? error.message : 'Could not scan the wallet for dust';
  } finally {
    isScanningDust.value = false;
  }
}

function toggleDustSelected(candidate: DustCandidate) {
  if (candidate.advice === 'skip' || candidate.advice === 'keep' || isBurningDust.value) return;
  const next = new Set(dustSelected.value);
  if (next.has(candidate.category)) next.delete(candidate.category);
  else next.add(candidate.category);
  dustSelected.value = next;
}

function sellDustToken(category: string) {
  if (isBurningDust.value) return;
  closeDustCleanup();
  openSwap(category);
}

async function burnSelectedDust() {
  const wallet = activeWallet.value;
  if (!wallet || isBurningDust.value) return;
  const chosen = dustCandidates.value.filter((candidate) => dustSelected.value.has(candidate.category) && (candidate.advice === 'burn' || candidate.advice === 'sell'));
  if (chosen.length === 0) return;
  isBurningDust.value = true;
  dustResult.value = '';
  const sizeBefore = (await wallet.getUtxos()).filter((utxo) => !utxo.token).reduce((sum, utxo) => sum + BigInt(utxo.satoshis), 0n);
  let burned = 0;
  const failures: string[] = [];
  try {
    for (const [index, candidate] of chosen.entries()) {
      dustProgress.value = `Burning ${index + 1} of ${chosen.length}: ${dustTokenLabel(candidate.category)}`;
      try {
        // Re-check against the live wallet, so a grid/order created meanwhile is never burned.
        if (unlockedTokenAmount(candidate.burnAmount, candidate.category) < candidate.burnAmount) throw new Error('reserved by an open order or grid');
        await burnTokenReturningBch(wallet, candidate.category, candidate.burnAmount);
        burned++;
      } catch (error) {
        failures.push(`${dustTokenLabel(candidate.category)}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  } finally {
    dustProgress.value = '';
    try { await refreshBalancesAndTokens(); } catch { /* shown balances refresh on the next poll */ }
    const sizeAfter = (await wallet.getUtxos().catch(() => [])).filter((utxo) => !utxo.token).reduce((sum, utxo) => sum + BigInt(utxo.satoshis), 0n);
    const delta = sizeAfter - sizeBefore;
    dustResult.value = `Burned ${burned} of ${chosen.length} token${chosen.length === 1 ? '' : 's'}. Your BCH changed by ${delta >= 0n ? '+' : '-'}${formatBchFromSats(delta >= 0n ? delta : -delta)} ${bchTicker.value} after fees.${failures.length ? ` Failed: ${failures.join('; ')}` : ''}`;
    isBurningDust.value = false;
    await scanDust();
  }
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
  sendToAddress.value = CASH_TOKEN_BURN_ADDRESS; // only used for collections that also hold NFTs; see sendCashToken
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
  recipientQrScannerOpen.value = false;
  recipientQrError.value = '';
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

function setMaxBurnAmount() {
  if (!selectedSendToken.value) return;
  const token = selectedSendToken.value;
  const maxAmount = unlockedTokenAmount(token.fungibleAmount, token.category);
  const scale = 10n ** BigInt(token.decimals);
  const whole = maxAmount / scale;
  const fraction = maxAmount % scale;
  sendTokenAmount.value = token.decimals <= 0 || fraction === 0n
    ? whole.toString()
    : `${whole}.${fraction.toString().padStart(token.decimals, '0').replace(/0+$/, '')}`;
}

function resetSendForm() {
  sendFormError.value = '';
  recipientQrScannerOpen.value = false;
  recipientQrError.value = '';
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

function handleRecipientQrScan(rawValue: string) {
  recipientQrScannerOpen.value = false;
  recipientQrError.value = '';
  const payload = parseRecipientQrPayload(rawValue);
  if (!payload) {
    recipientQrError.value = 'That QR code is not a supported BCH or CashToken address.';
    return;
  }
  const isMainnet = activeWallet.value?.network === NetworkType.Mainnet;
  const resolved = resolveDestinationAddress(payload.address, isMainnet, sendMode.value === 'token');
  if (resolved.error || !resolved.address) {
    recipientQrError.value = resolved.error ?? 'That QR code does not contain a usable recipient address.';
    return;
  }
  const decoded = cashAddressToLockingBytecode(resolved.address);
  if (typeof decoded === 'string') {
    recipientQrError.value = 'The scanned address is invalid.';
    return;
  }
  const expectedPrefix = isMainnet ? 'bitcoincash:' : 'bchtest:';
  if (!resolved.address.toLowerCase().startsWith(expectedPrefix)) {
    recipientQrError.value = `This recipient is not on ${isMainnet ? 'Mainnet' : 'Chipnet'}.`;
    return;
  }
  const addressPayload = resolved.address.slice(resolved.address.indexOf(':') + 1);
  if (sendMode.value === 'token' && !/^[zr]/i.test(addressPayload)) {
    recipientQrError.value = 'This address does not support CashTokens. Scan the recipient’s token-aware address.';
    return;
  }
  sendDestinationMode.value = 'external';
  sendToAddress.value = resolved.address;
  if (sendMode.value === 'bch' && payload.amountBch && !sendBchAmount.value) {
    sendBchAmount.value = payload.amountBch;
    onSendBchAmountInput({ target: { value: payload.amountBch } } as unknown as Event);
  }
  status.value = 'Recipient QR scanned';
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

function formatNotificationDay(createdAt: number): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return 'Earlier';
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDifference = Math.round((startOfToday.getTime() - startOfDate.getTime()) / 86_400_000);
  if (dayDifference === 0) return 'Today';
  if (dayDifference === 1) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function explorerTx(txid: string): string {
  return explorerTxUrl(explorerId.value, customExplorer.value, txid);
}

function historyTxUrl(hash: string): string {
  return isChipnet.value ? `${CHIPNET_EXPLORER_BASE_URL}/tx/${hash}` : explorerTx(hash);
}

function openTokenHistoryTransaction(hash: string) {
  if (!hash) return;
  const url = historyTxUrl(hash);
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
    const merged = new Map<string, TokenHistoryItem>();
    for (const item of (history ?? []) as TokenHistoryItem[]) {
      merged.set(item.hash, item);
    }

    const hdWallet = activeWallet.value instanceof HDWallet
      ? activeWallet.value
      : activeWallet.value instanceof TestNetHDWallet
        ? activeWallet.value
        : null;
    if (hdWallet) {
      for (let index = 0; index < 6; index++) {
        try {
          const address = hdWallet.getChangeAddress(index);
          const watcher = await WatchWallet.fromCashaddr(address);
          const addressHistory = await watcher.getHistory({ unit: UnitEnum.SAT, count: 80 });
          await watcher.stop();
          for (const item of addressHistory as TokenHistoryItem[]) {
            // The wallet's own entry is the net of the whole transaction. A single change address
            // only sees what came back to it, so it must never replace that entry.
            if (!merged.has(item.hash)) merged.set(item.hash, item);
          }
        } catch {
          // Change-address history is supplementary; the normal wallet history remains usable.
        }
      }
    }

    tokenSendHistory.value = [...merged.values()].sort((a, b) => {
      if (a.blockHeight !== b.blockHeight) return b.blockHeight - a.blockHeight;
      return (b.timestamp ?? 0) - (a.timestamp ?? 0);
    }).slice(0, 80);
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
    const lockedBch = lockedBchSats.value;
    if (lockedBch > 0n) {
      const pureBchSats = (await activeWallet.value.getUtxos()).reduce((sum, utxo) => (!utxo.token ? sum + BigInt(utxo.satoshis) : sum), 0n);
      const freeBchSats = pureBchSats > lockedBch ? pureBchSats - lockedBch : 0n;
      if (sats > freeBchSats) {
        status.value = `${formatBchFromSats(lockedBch)} ${bchTicker.value} is locked by open limit orders and Auto Spot Grids. You can send up to ${formatBchFromSats(freeBchSats)} ${bchTicker.value}. Cancel or stop the order or grid to unlock it.`;
        return;
      }
    }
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
    sendFormError.value = status.value = 'No active wallet selected';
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
    sendFormError.value = status.value = destination.error;
    return;
  }
  const cashaddr = destination.address;
  if (!cashaddr) {
    sendFormError.value = status.value = 'Destination token address is required';
    return;
  }
  if (!category) {
    sendFormError.value = status.value = 'Select a token category';
    return;
  }

  if (nftSelection) {
    if (nftSelection.holding.category !== category) {
      sendFormError.value = status.value = 'The selected NFT does not match the token category';
      return;
    }

    isSendingFunds.value = true;
    try {
      const currentHolding = nftHoldingsFromUtxos(await wallet.getUtxos())
        .find((holding) => holding.id === nftSelection.holding.id);
      if (!currentHolding) {
        sendFormError.value = status.value = 'This NFT is no longer available in this wallet. Refresh Collectibles and try again.';
        return;
      }

      const spec = nftSendSpec(currentHolding);
      const lockedForCategory = lockedTokenAmountFor(spec.category);
      if (spec.amount > 0n && lockedForCategory > 0n) {
        const totalForCategory = tokenList.value.find((token) => token.category === spec.category)?.fungibleAmount ?? 0n;
        if (totalForCategory - spec.amount < lockedForCategory) {
          sendFormError.value = status.value = 'This NFT carries tokens that are locked by an open limit order or Auto Spot Grid. Cancel or stop it first.';
          return;
        }
      }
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
    sendFormError.value = status.value = `Enter a valid token amount (max ${selectedToken?.decimals ?? 0} decimals)`;
    return;
  }

  if (!selectedToken || amount > selectedToken.fungibleAmount) {
    sendFormError.value = status.value = 'Insufficient token balance';
    return;
  }
  const lockedTokens = lockedTokenAmountFor(category);
  if (lockedTokens > 0n && amount + lockedTokens > selectedToken.fungibleAmount) {
    const symbol = selectedToken.symbol ?? selectedToken.displayName;
    sendFormError.value = status.value = `${formatTokenAmount(lockedTokens, selectedToken.decimals)} ${symbol} is locked by open limit orders and Auto Spot Grids. You can ${isBurningToken.value ? 'burn' : 'send'} up to ${formatTokenAmount(unlockedTokenAmount(selectedToken.fungibleAmount, category), selectedToken.decimals)} ${symbol}. Cancel or stop the order or grid to unlock it.`;
    return;
  }

  isSendingFunds.value = true;
  sendFormError.value = '';
  try {
    const useRealBurn = isBurningToken.value && !categoryHoldsNft(category);
    const { txId } = useRealBurn
      ? await burnTokenReturningBch(wallet, category, amount)
      : await wallet.send([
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
    const message = error instanceof Error ? error.message : 'Failed to send CashToken';
    sendFormError.value = message;
    status.value = message;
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

interface AssetLockInfo {
  freeText: string;
  lockedText: string;
  sources: LockSource[];
  title: string;
}

/** Spendable and locked amounts for an asset that has something locked; absent otherwise. */
const assetLockInfoByKey = computed<Record<string, AssetLockInfo>>(() => {
  const infos: Record<string, AssetLockInfo> = {};
  for (const asset of assetItems.value) {
    const isBch = asset.kind === 'bch';
    const held = isBch ? bchBalance.value : asset.fungibleAmount;
    const decimals = isBch ? 8 : asset.decimals;
    const parts = isBch ? activeLockBreakdown.value.bch : asset.category ? activeLockBreakdown.value.tokens[asset.category.toLowerCase()] : undefined;
    if (held === undefined || decimals === undefined || !parts) continue;
    const locked = isBch ? lockedBchSats.value : lockedTokenAmountFor(asset.category);
    const split = splitBalance(held, locked);
    if (split.locked <= 0n) continue;
    infos[asset.key] = {
      freeText: formatCompactTokenAmount(split.free, decimals),
      lockedText: formatCompactTokenAmount(split.locked, decimals),
      sources: lockSources(parts).map((entry) => entry.source),
      title: `${formatCompactTokenAmount(split.locked, decimals)} locked in ${describeLockSources(parts)}; ${formatCompactTokenAmount(split.free, decimals)} spendable`,
    };
  }
  return infos;
});

// Experimental Guanaco swaps: off by default, only in Advanced mode, and switched on after a one-time notice.
const guanacoEnabled = useLocalStorage<boolean>('purze.experimental.guanaco.v1', false, {
  serializer: { read: (raw) => raw === '1', write: (value) => (value ? '1' : '0') },
});
const guanacoNoticeSeen = useLocalStorage<boolean>('purze.experimental.guanaco.notice.v1', false, {
  serializer: { read: (raw) => raw === '1', write: (value) => (value ? '1' : '0') },
});
const guanacoNoticeOpen = ref(false);
const guanacoSwapsEnabled = computed(() => isAdvancedMode.value && guanacoEnabled.value);

function onGuanacoToggle(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.checked && !guanacoNoticeSeen.value) {
    input.checked = false;
    guanacoNoticeOpen.value = true;
    return;
  }
  guanacoEnabled.value = input.checked;
}

function confirmGuanacoNotice() {
  guanacoNoticeSeen.value = true;
  guanacoEnabled.value = true;
  guanacoNoticeOpen.value = false;
}

function dashboardAssetAmountLabel(asset: AssetItem): string {
  if (asset.kind === 'bch') return asset.amountText;
  if (asset.fungibleAmount === undefined || asset.decimals === undefined) return asset.amountText;
  return formatCompactTokenAmount(asset.fungibleAmount, asset.decimals);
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
  // ToknCap is mainnet only; chipnet keeps the old explorer.
  tokenDetailUrl.value = isChipnet.value ? `${TOKEN_EXPLORER_BASE_URL}${asset.category}` : toknCapTokenUrl(asset.category);
  tokenDetailIframeSrc.value = '';
  tokenDetailError.value = '';
  tokenDetailLoading.value = true;
  tokenDetailOpen.value = true;

  try {
    // Best-effort fetch to confirm the detail page is reachable before loading it.
    await fetch(tokenDetailUrl.value, { mode: 'no-cors' });
  } catch {
    // The site may not expose CORS headers for a plain fetch; that's
    // fine, the iframe below loads the page directly as a normal navigation.
  } finally {
    tokenDetailIframeSrc.value = isChipnet.value ? tokenDetailUrl.value : toknCapEmbedUrl(asset.category, theme.value);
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

// Display only, with comma thousands separators (282,223,004). Never use this to fill an input or parse an amount.
function formatTokenAmount(amount: bigint, decimals: number): string {
  if (decimals <= 0) return groupThousands(amount.toString());
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const fraction = amount % scale;
  if (fraction === 0n) return groupThousands(whole.toString());

  const fractionText = fraction.toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${groupThousands(whole.toString())}.${fractionText}`;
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
  const pending = tokenMetadataInFlight.get(category);
  if (pending) return pending;
  const now = Date.now();
  const lastAttempt = tokenMetadataAttempts.get(category) ?? 0;
  if (now - lastAttempt < TOKEN_METADATA_RETRY_MS) return fallback;
  tokenMetadataAttempts.set(category, now);
  const request = (async () => {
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
  })().finally(() => tokenMetadataInFlight.delete(category));
  tokenMetadataInFlight.set(category, request);
  return request;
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
  return tokenList.value;
}

function formatBchFromSats(sats: bigint): string {
  const bch = Number(sats) / 100_000_000;
  return bch.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

function formatCurrency(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '--';
  return value.toLocaleString(undefined, { style: 'currency', currency: fiatCurrency.value, maximumFractionDigits: 2 });
}

function formatMarketPrice(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '--';
  if (value <= 0) return formatCurrency(value);
  // 0.01 and up: normal currency, with up to 4 decimals so stablecoin prices such as 0.9973 are not rounded to 1.00.
  if (value >= 0.01) {
    return value.toLocaleString(undefined, { style: 'currency', currency: fiatCurrency.value, minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  // Small but readable: keep 4 significant digits instead of rounding to 0.00.
  if (value >= 0.0001) {
    return value.toLocaleString(undefined, { style: 'currency', currency: fiatCurrency.value, minimumFractionDigits: 2, maximumFractionDigits: 8 });
  }
  // Very small: exponential, e.g. $1.234e-9.
  const symbol = fiatCurrency.value === 'EUR' ? 'EUR ' : fiatCurrency.value === 'GBP' ? 'GBP ' : fiatCurrency.value === 'USD' ? '$' : `${fiatCurrency.value} `;
  return `${symbol}${value.toExponential(3).replace('e+', 'e')}`;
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
// 'wallet' = BCH in the wallet itself, 'cauldron' = BCH value in Cauldron pools, 'balance' = both together.
type WalletSortMode = 'recent' | 'name' | 'wallet' | 'cauldron' | 'balance' | 'added';
const WALLET_SORT_STORAGE_KEY = 'purze.walletSort.v1';
const WALLET_LAST_USED_STORAGE_KEY = 'purze.walletLastUsed.v1';
const WALLET_SORT_OPTIONS: Array<{ id: WalletSortMode; label: string }> = [
  { id: 'recent', label: 'Recent' },
  { id: 'name', label: 'Name' },
  { id: 'wallet', label: 'Wallet balance' },
  { id: 'cauldron', label: 'Cauldron LP' },
  { id: 'balance', label: 'Total (both)' },
  { id: 'added', label: 'Added' },
];
// "Cauldron LP" only makes sense while the Cauldron tab is on.
const walletSortSelectOptions = computed<SelectOption[]>(() =>
  WALLET_SORT_OPTIONS.filter(({ id }) => id !== 'cauldron' || showCauldronTab.value).map(({ id, label }) => ({ value: id, label })),
);

const walletSortMode = useLocalStorage<WalletSortMode>(WALLET_SORT_STORAGE_KEY, 'recent', {
  serializer: {
    read: (raw) => (raw === 'name' || raw === 'wallet' || raw === 'cauldron' || raw === 'balance' || raw === 'added' ? raw : 'recent'),
    write: (value) => value,
  },
});
const walletLastUsed = useLocalStorage<Record<string, number>>(WALLET_LAST_USED_STORAGE_KEY, {}, {
  serializer: {
    read: (raw) => {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'number' && Number.isFinite(value))) as Record<string, number>;
      } catch {
        return {};
      }
    },
    write: (value) => JSON.stringify(value),
  },
});

function setWalletSortMode(mode: WalletSortMode) {
  walletSortMode.value = mode;
}

function onWalletSortModeChange(value: string) {
  if (value === 'name' || value === 'wallet' || value === 'cauldron' || value === 'balance' || value === 'added') {
    setWalletSortMode(value);
    return;
  }
  setWalletSortMode('recent');
}

// Remember when each wallet was last selected, whichever way it became active.
watch(activeWalletName, (name) => {
  if (!name) return;
  walletLastUsed.value = { ...walletLastUsed.value, [name]: Date.now() };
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
      [walletName]: { sats: bchBalance.value, loading: false, known: true, hasTokens: tokenList.value.length > 0 || nftHoldings.value.length > 0 },
    };
    walletNfts.value = {
      ...walletNfts.value,
      [walletName]: nftHoldings.value.length > 0,
    };
    return;
  }

  walletBalances.value = {
    ...walletBalances.value,
    [walletName]: { ...getWalletBalanceEntry(walletName), loading: true, error: undefined },
  };

  try {
    const wallet = await openNamedWallet(meta.type, walletName);
    const utxos = await wallet.getUtxos();
    const sats = utxos.filter((u) => u.token === undefined).reduce((sum, u) => sum + u.satoshis, 0n);
    walletBalances.value = {
      ...walletBalances.value,
      [walletName]: { sats, loading: false, known: true, hasTokens: utxos.some((u) => u.token !== undefined) },
    };
    walletNfts.value = {
      ...walletNfts.value,
      [walletName]: nftHoldingsFromUtxos(utxos).length > 0,
    };
  } catch (error) {
    walletBalances.value = {
      ...walletBalances.value,
      [walletName]: {
        ...getWalletBalanceEntry(walletName),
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
  await forEachWithLimit(wallets.value, 4, (w) => loadWalletBalanceEntry(w.name));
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
  const encoded = lockingBytecodeToCashAddress({ bytecode: decoded.bytecode, prefix: prefix as 'bitcoincash' | 'bchtest' | 'bchreg', tokenSupport: true });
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
  // dApp connections must not wait for the balance refresh, which can be slow on mobile.
  // WizardConnect sessions belong to a wallet: reconnect this wallet's, pause the others.
  void wizard.restoreSessions();
  // People who use dApps get WalletConnect right away; everyone else after the first balance.
  if (isAdvancedMode.value && Object.keys(wcDappHistory.value).length > 0) {
    if (walletKit.value) recoverPendingWcRequests();
    else startWalletConnect();
  }
  try {
    await refreshBalancesAndTokens();
  } catch (error) {
    status.value = error instanceof Error ? `Wallet loaded, but balances could not be refreshed: ${error.message}` : 'Wallet loaded, but balances could not be refreshed';
  }
  await sessionSync;
  saveWallets();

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
  manageShortcutView.value = 'all';
  activeOverlayScreen.value = 'manage-wallet';
  void loadManageWalletDetails(walletName);
}

async function activateManagedWallet() {
  const walletName = actionSheetWalletName.value;
  if (!walletName || walletName === activeWalletName.value) return;
  try {
    await loadActiveWallet(walletName);
    await loadManageWalletDetails(walletName);
    status.value = `Active wallet switched to ${walletName}.`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : `Failed to switch to ${walletName}`;
  }
}

function closeWalletActionSheet() {
  actionSheetWalletName.value = null;
  manageWalletDetails.value = null;
  loadingManageWalletDetails.value = false;
  manageModalMode.value = 'overview';
  manageShortcutView.value = 'all';
  if (activeOverlayScreen.value === 'manage-wallet') {
    activeOverlayScreen.value = 'none';
  }
}

function openCreateImportModal(initialMode: 'create' | 'import' = 'create') {
  mode.value = initialMode;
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
  manageShortcutView.value = 'all';
  manageModalMode.value = 'derivation';
}

// Dashboard shortcut: open this wallet's Derivation tab and start the scan, so funds sitting on another
// path can be found and swept ("Sweep here") in two taps.
async function openQuickScanFunds() {
  const name = activeWalletName.value;
  if (!name) return;
  await openWalletManagerAction(name, 'derivation', 'scan');
  if (isScanningActiveWalletDerivations.value) return;
  if (activeSeedPhrase.value) void scanActiveWalletDerivationPaths();
}

async function openManageBackup() {
  const ok = await ensureManagedWalletActive();
  if (!ok) return;
  showSeedPhrase.value = false;
  manageShortcutView.value = 'all';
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
    moveWalletListState(oldName, newName);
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
  // Autopilot keeps its wallet by name too. Without this, a rename leaves the run pointing at a wallet
  // that no longer exists, and it waits for that wallet forever.
  if (autopilotRun.value?.walletName === oldName) {
    autopilotRun.value = { ...autopilotRun.value, walletName: newName };
    persistAutopilotRun();
  }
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
    moveWalletListState(walletName, null);
    saveWallets();
    closeWalletActionSheet();
    status.value = `Wallet ${walletName} deleted`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Failed to delete wallet';
  }
}

async function openWalletManagerAction(walletName: string, action: 'backup' | 'derivation', shortcut: 'all' | 'paths' | 'scan' = 'all') {
  closeWalletActionSheet();
  if (activeWalletName.value !== walletName) {
    await loadActiveWallet(walletName);
  }
  actionSheetWalletName.value = walletName;
  activeOverlayScreen.value = 'manage-wallet';
  managerMode.value = action;
  manageShortcutView.value = action === 'backup' ? 'backup' : shortcut;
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
        const wallet = await walletAtDerivationPath(seed, candidate.full);
        const address = wallet.getDepositAddress();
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
        const wallet = await walletAtDerivationPath(seed, candidate.full);
        const address = wallet.getDepositAddress();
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
  let source: Wallet | TestNetWallet | undefined;
  try {
    source = await walletAtDerivationPath(seed, result.full);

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

const isRefreshingAssets = ref(false);
const ASSET_AUTO_REFRESH_MS = 30_000;
const lastAssetRefreshAt = ref(0);
let assetRefreshTimer: ReturnType<typeof setInterval> | null = null;

// Reloads balances and tokens. Used by the Refresh button and the background refresh, so tokens received
// from outside Purze appear without reloading the page.
async function refreshAssetsNow(manual: boolean) {
  if (!activeWallet.value || isRefreshingAssets.value) return;
  isRefreshingAssets.value = true;
  try {
    await refreshBalancesAndTokens();
    lastAssetRefreshAt.value = Date.now();
  } catch {
    if (manual) status.value = 'Could not refresh your assets. Check your connection and try again.';
  } finally {
    isRefreshingAssets.value = false;
  }
}

function autoRefreshAssets() {
  if (document.visibilityState !== 'visible') return;
  if (Date.now() - lastAssetRefreshAt.value < 10_000) return;
  void refreshAssetsNow(false);
}

const assetRefreshAgeText = computed(() => {
  if (lastAssetRefreshAt.value === 0) return 'Not refreshed yet';
  const ageMs = limitOrderClock.value - lastAssetRefreshAt.value;
  if (ageMs < 10_000) return 'Updated just now';
  if (ageMs < 60_000) return `Updated ${Math.floor(ageMs / 1000)}s ago`;
  return `Updated ${Math.floor(ageMs / 60_000)}m ago`;
});
const assetDataIsStale = computed(() =>
  lastAssetRefreshAt.value > 0 && limitOrderClock.value - lastAssetRefreshAt.value > 90_000,
);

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
      [activeWalletName.value]: { sats: nextBchBalance, loading: false, known: true, hasTokens: utxos.some((u) => u.token !== undefined) },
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
  const previousTotals = previousTokenTotals.value;
  previousTokenTotals.value = nextTokenTotals;
  hasNotificationBalanceBaseline.value = true;
  tokenList.value = nextTokenList;
  void loadTokenPrices();
  failedAssetIcons.value = {};
  if (!sendableTokens.value.some((token) => token.category === sendTokenCategory.value)) {
    sendTokenCategory.value = sendableTokens.value[0]?.category ?? '';
  }
  void hydrateTokenNames(nextTokenList).then((tokens) => {
    if (!shouldEmitReceiveNotifications) return;
    for (const token of tokens) {
      const previousAmount = previousTotals[token.category] ?? 0n;
      if (token.fungibleAmount > previousAmount) {
        const delta = token.fungibleAmount - previousAmount;
        const amountText = formatTokenAmount(delta, token.decimals);
        pushNotification('receiveFunds', `You received ${amountText} ${token.symbol ?? token.displayName}.`);
      }
    }
  });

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

  // TestNetWallet extends Wallet, so this one check covers both.
  if (!(activeWallet.value instanceof Wallet)) {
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

// A request can reach us twice (live event and recovery sweep), so each is handled once.
const handledWcRequests = new Set<string>();

async function handleSessionRequest(event: WalletKitTypes.SessionRequest) {
  // Not ready yet: leave it unmarked so recoverPendingWcRequests() picks it up later.
  if (!walletKit.value || !activeWallet.value || !walletAddress.value) return;
  const requestKey = `${event.topic}:${event.id}`;
  if (handledWcRequests.has(requestKey)) return;
  handledWcRequests.add(requestKey);

  const method = event.params.request.method;
  const requiresApproval = method === 'bch_signTransaction' || method === 'bch_signMessage' || method === 'personal_sign';

  // Remember which wallet this dApp works with, and say so if a different wallet is active right now.
  const peer = wcSessions.value[event.topic];
  const lastWallet = lastWalletForDapp(peer?.peerUrl);
  const walletHint = lastWallet && lastWallet !== activeWalletName.value ? ` (this dApp last used ${lastWallet})` : '';
  if (peer) recordWcDapp({ name: peer.peerName, url: peer.peerUrl, icon: peer.peerIcon }, activeWalletName.value);

  if (requiresApproval) {
    enqueueWcApproval(event);
    status.value = `Approval required: ${method}${walletHint}`;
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

// Requests the relay already delivered but that no handler saw (they arrived while WalletConnect or
// the wallet was still loading, or before a reload).
function recoverPendingWcRequests() {
  const kit = walletKit.value;
  if (!kit || !activeWallet.value) return;
  const nowSeconds = Math.floor(Date.now() / 1000);
  for (const pending of kit.getPendingSessionRequests()) {
    const event = pending as unknown as WalletKitTypes.SessionRequest;
    const expiry = event.params.request.expiryTimestamp;
    if (expiry && expiry <= nowSeconds) continue;
    void handleSessionRequest(event);
  }
}

// Mobile browsers freeze background tabs, leaving the relay socket dead while it still looks open.
// Reconnecting on return delivers waiting requests now instead of after the heartbeat times out.
let pageHiddenAt = 0;
let isWakingDapps = false;

async function wakeDappConnections() {
  if (isWakingDapps) return;
  isWakingDapps = true;
  try {
    void wizard.restoreSessions();
    if (!walletKit.value || isHandlingWcApproval.value) return;
    const core = walletConnectRuntime.__purzeWalletConnectCore as { relayer?: { restartTransport?: () => Promise<void> } } | undefined;
    if (Object.keys(walletKit.value.getActiveSessions()).length > 0) {
      await core?.relayer?.restartTransport?.();
    }
    recoverPendingWcRequests();
  } catch {
    // Still offline: the relay keeps retrying on its own.
  } finally {
    isWakingDapps = false;
  }
}

function onDappVisibilityChange() {
  if (document.visibilityState !== 'visible') {
    pageHiddenAt = Date.now();
    return;
  }
  // A quick app switch does not kill the socket.
  if (pageHiddenAt && Date.now() - pageHiddenAt >= 3_000) void wakeDappConnections();
  else recoverPendingWcRequests();
  pageHiddenAt = 0;
}

function onDappNetworkOnline() {
  void wakeDappConnections();
}

function startWalletConnect() {
  void initWalletConnect()
    .then(async () => {
      // Restored sessions are re-bound to the address that is selected now.
      if (activeWallet.value) await syncSessionAddresses();
      recoverPendingWcRequests();
    })
    .catch(() => {
      status.value = 'Failed to initialize WalletConnect';
    });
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
    recordWcDapp({ name: proposal.appName, url: proposal.appUrl, icon: proposal.appIcon }, activeWalletName.value);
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

// --- Recent dApps -------------------------------------------------------------------------------
// WalletConnect sessions stay alive while idle, but they follow whichever wallet is active. Purze keeps a
// small history of the dApps you use, with the wallet each one last worked with, so you can see them,
// jump back to the right wallet, and open the dApp again. A dApp can only be (re)connected from its own
// side: switching here rebinds the live session; if the dApp dropped it, connect again from the dApp.
type WcDappHistoryEntry = { name: string; url: string; icon?: string; wallet: string; lastUsed: number };
const WC_DAPP_HISTORY_STORAGE_KEY = 'purze.wcDappHistory.v1';
const WC_DAPP_HISTORY_MAX = 20;

function safeHttpUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

const wcDappHistory = useLocalStorage<Record<string, WcDappHistoryEntry>>(WC_DAPP_HISTORY_STORAGE_KEY, {}, {
  serializer: {
    read: (raw) => {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const result: Record<string, WcDappHistoryEntry> = {};
        for (const [host, entry] of Object.entries(parsed as Record<string, Partial<WcDappHistoryEntry>>)) {
          const url = safeHttpUrl(entry?.url);
          if (!url || typeof entry.name !== 'string' || typeof entry.wallet !== 'string' || typeof entry.lastUsed !== 'number') continue;
          result[host] = { name: entry.name.slice(0, 80), url, icon: safeHttpUrl(entry.icon) || undefined, wallet: entry.wallet, lastUsed: entry.lastUsed };
        }
        return result;
      } catch {
        return {};
      }
    },
    write: (value) => JSON.stringify(value),
  },
});

function recordWcDapp(info: { name?: string; url?: string; icon?: string }, wallet: string) {
  const url = safeHttpUrl(info.url);
  if (!url || !wallet) return;
  const host = getDisplayHost(url);
  const next = { ...wcDappHistory.value, [host]: { name: (info.name || host).slice(0, 80), url, icon: safeHttpUrl(info.icon) || wcDappHistory.value[host]?.icon, wallet, lastUsed: Date.now() } };
  const kept = Object.entries(next).sort((a, b) => b[1].lastUsed - a[1].lastUsed).slice(0, WC_DAPP_HISTORY_MAX);
  wcDappHistory.value = Object.fromEntries(kept);
}

function lastWalletForDapp(peerUrl?: string): string {
  const entry = wcDappHistory.value[getDisplayHost(peerUrl)];
  return entry && walletNames.value.includes(entry.wallet) ? entry.wallet : '';
}

/** A wallet was renamed (newName) or removed (null): keep the history pointing at real wallets. */
function moveWcDappHistoryWallet(oldName: string, newName: string | null) {
  const entries = Object.entries(wcDappHistory.value);
  if (!entries.some(([, entry]) => entry.wallet === oldName)) return;
  wcDappHistory.value = Object.fromEntries(entries.map(([host, entry]) => [host, entry.wallet === oldName ? { ...entry, wallet: newName ?? '' } : entry]));
}

const wcRecentDapps = computed(() =>
  Object.entries(wcDappHistory.value)
    .map(([host, entry]) => ({
      host,
      name: entry.name,
      url: entry.url,
      icon: entry.icon,
      wallet: walletNames.value.includes(entry.wallet) ? entry.wallet : '',
      lastUsed: entry.lastUsed,
      connected: wcSessionViews.value.some((session) => session.host === host),
    }))
    .sort((a, b) => b.lastUsed - a.lastUsed),
);

function wcRecentWhenText(timestamp: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

async function useWalletForDapp(host: string, walletName: string) {
  if (!walletNames.value.includes(walletName)) return;
  if (walletName !== activeWalletName.value) {
    try {
      await onActiveWalletChange(walletName);
    } catch (error) {
      status.value = error instanceof Error ? error.message : 'Could not switch wallet';
      return;
    }
  }
  const entry = wcDappHistory.value[host];
  if (entry) wcDappHistory.value = { ...wcDappHistory.value, [host]: { ...entry, wallet: walletName } };
  const live = wcSessionViews.value.some((session) => session.host === host);
  status.value = live
    ? `${entry?.name ?? host} now uses ${walletName}. If it still shows the old address, refresh the dApp.`
    : `Switched to ${walletName}. ${entry?.name ?? host} is not connected, so connect again from the dApp.`;
}

// Sessions expire after about a week unless extended. Do it whenever the app opens so idle connections last.
async function extendWalletConnectSessions() {
  const kit = walletKit.value;
  if (!kit) return;
  for (const topic of Object.keys(kit.getActiveSessions())) {
    try {
      await kit.extendSession({ topic });
    } catch {
      // A dead or already-extended session is not a problem.
    }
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
    void extendWalletConnectSessions();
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
const showWizardHelp = ref(false);
const wizardReviewOpen = ref(false);
const isHandlingWizard = ref(false);

watch(wizUri, (value) => {
  const text = value.trim();
  if (/^wc:/i.test(text)) {
    wcUri.value = text;
    connectProtocol.value = 'walletconnect';
  }
});

watch(wcUri, (value) => {
  const text = value.trim();
  if (/^wiz/i.test(text) && wizard.enabled.value && wizardWalletIsHd.value) {
    wizUri.value = text;
    connectProtocol.value = 'wizardconnect';
  }
});
const wizardSignError = ref('');
const wizardLive = computed(() => wizard.liveSessions.value.length > 0);
const wizardReviewVisible = computed(() => wizardReviewOpen.value && wizard.pendingCount.value > 0);
const wizardWalletIsHd = computed(() => !!activeWallet.value && activeWalletType.value === 'hd');

const wcManualEl = ref<HTMLDetailsElement | null>(null);
async function onBrowseConnect(dapp: Dapp) {
  connectProtocol.value = dapp.connectType === 'WizardConnect' ? 'wizardconnect' : 'walletconnect';
  await nextTick();
  wizardInputRef.value?.openManual();
  if (wcManualEl.value) wcManualEl.value.open = true;
}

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
const dashboardTradingSummary = computed(() => {
  const runningGrids = autoSpotGrids.value.filter((grid) => !isAutoSpotGridFinished(grid));
  const runningOrders = limitOrders.value.filter((order) => isLimitOrderRunning(order) && !isAutopilotManagedOrder(order));
  const parts = [
    runningOrders.length ? `${runningOrders.length} order${runningOrders.length === 1 ? '' : 's'}` : '',
    runningGrids.length ? `${runningGrids.length} grid${runningGrids.length === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  if (parts.length === 0) return tradingPaused.value ? 'Paused' : 'No active trades';
  return tradingPaused.value ? `Paused · ${parts.join(' · ')}` : parts.join(' · ');
});
const dashboardTradingTone = computed(() => {
  if (tradingPaused.value) return 'warn';
  if (limitOrderMonitor.value?.tone === 'warn') return 'warn';
  return ordersOverviewRunningCount.value > 0 ? 'live' : '';
});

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

// While a token's detail page is open, show its live pool price (the same price swaps, orders and grids use)
// instead of the slower indexer price from the balance list.
let detailPriceUnsubscribe: (() => void) | null = null;
function applyDetailTokenPrice(category: string, priceText: string | null) {
  const price = priceText === null ? null : Number(priceText);
  if (price === null || !Number.isFinite(price) || price <= 0) return;
  tokenPriceFetchedAt.set(category, Date.now());
  tokenPriceSats.value = { ...tokenPriceSats.value, [category]: price };
}
watch(
  () => (activeScreen.value === 'token' && !isChipnet.value ? detailAsset.value?.category ?? null : null),
  (category) => {
    detailPriceUnsubscribe?.();
    detailPriceUnsubscribe = null;
    if (!category) return;
    void fetchPoolSpotPriceText(category)
      .then((priceText) => applyDetailTokenPrice(category, priceText))
      .catch(() => { /* keep the indexer price */ });
    detailPriceUnsubscribe = subscribePoolSpotPrice(category, (update) => applyDetailTokenPrice(category, update.price));
  },
  { immediate: true },
);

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

// Everything the wallet has recently sent or received: one row per transaction.
const ACTIVITY_KINDS: Record<ActivityKind, { title: string; icon: string }> = {
  sent: { title: 'Sent', icon: 'arrow-up' },
  received: { title: 'Received', icon: 'arrow-down' },
  swapped: { title: 'Swapped', icon: 'rotate' },
  combined: { title: 'Combined', icon: 'rotate' },
};

function formatActivityTime(timestamp: number | undefined, pending: boolean): string {
  if (pending) return 'Pending';
  if (!timestamp) return 'Confirmed';
  // Today shows the time, older entries the day; the full date is one tap away in the explorer.
  const day = formatNotificationDay(timestamp * 1000);
  return day === 'Today' ? formatNotificationTime(timestamp * 1000) : day;
}

const activityRows = computed<ActivityRow[]>(() => {
  const rows: ActivityRow[] = [];
  for (const item of tokenSendHistory.value) {
    const tx = consolidateTx(item);
    if (!tx) continue;
    const pending = item.blockHeight <= 0;
    const chips: ActivityChip[] = [];
    for (const change of tx.tokens) {
      const meta = tokenNameCache.value[change.category];
      // No "$" here: the icon already says it is a token, and the line is short.
      const ticker = meta?.symbol ? meta.symbol.replace(/^\$+/, '') : (meta?.name ?? fallbackTokenName(change.category));
      for (const [amount, isNft] of [[change.amount, false], [change.nftAmount, true]] as const) {
        if (amount === 0n) continue;
        const received = amount > 0n;
        const absolute = received ? amount : -amount;
        chips.push({
          key: `${change.category}-${isNft ? 'nft' : 'ft'}`,
          category: change.category,
          direction: received ? 'received' : 'sent',
          text: `${received ? '+' : '-'}${isNft ? `${absolute} NFT` : formatTokenAmount(absolute, meta?.decimals ?? 0)} ${ticker}`,
        });
      }
    }
    let used = 0;
    let visibleChips = 0;
    for (const chip of chips) {
      used += chip.text.length + ACTIVITY_CHIP_OVERHEAD;
      if (visibleChips > 0 && used > ACTIVITY_CHIP_BUDGET) break;
      visibleChips += 1;
    }
    const absoluteSats = tx.sats < 0n ? -tx.sats : tx.sats;
    rows.push({
      hash: item.hash,
      kind: tx.kind,
      ...ACTIVITY_KINDS[tx.kind],
      pending,
      timeText: formatActivityTime(item.timestamp, pending),
      bchText: tx.sats === 0n ? '' : `${tx.sats < 0n ? '-' : '+'}${formatBchFromSats(absoluteSats)} ${bchTicker.value}`,
      bchDirection: tx.sats < 0n ? 'sent' : 'received',
      chips,
      visibleChips,
    });
  }
  return rows;
});

const expandedActivityTx = ref('');
function toggleActivityTx(hash: string) {
  expandedActivityTx.value = expandedActivityTx.value === hash ? '' : hash;
}

// Names, decimals and icons for tokens seen in history, including ones no longer held.
watch([activeOverlayScreen, tokenSendHistory], async ([screen]) => {
  if (screen !== 'activity') return;
  const missing = [...new Set(tokenSendHistory.value.flatMap((item) => (item.tokenAmountChanges ?? []).map((change) => change.category)))]
    .filter((category) => !tokenNameCache.value[category]);
  if (!missing.length) return;
  await Promise.all(missing.slice(0, 30).map((category) => fetchTokenName(category).catch(() => undefined)));
  try {
    persistTokenNameCache();
  } catch {
    // best effort
  }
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

// --- Wallet list: saved figures, search, filters, pins, privacy ---------------
const WALLET_FIGURES_STORAGE_KEY = `purze.walletFigures.v1.${networkMode.value}`;
const WALLET_PINS_STORAGE_KEY = 'purze.walletPins.v1';
const WALLET_HIDE_STORAGE_KEY = 'purze.walletListHidden.v1';

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // best effort
  }
}

// Show the last known figures straight away; a refresh replaces them.
for (const [name, saved] of Object.entries(parseWalletFigures(readStored(WALLET_FIGURES_STORAGE_KEY)))) {
  if (saved.sats !== undefined) walletBalances.value[name] = { sats: saved.sats, hasTokens: saved.hasTokens, known: true, loading: false };
  if (saved.nfts !== undefined) walletNfts.value[name] = saved.nfts;
  if (saved.cauldronSats !== undefined) walletCauldron.value[name] = { sats: saved.cauldronSats, poolCount: saved.poolCount ?? 0, loading: false };
}

watchDebounced([walletBalances, walletNfts, walletCauldron], () => {
  const figures: Record<string, SavedWalletFigures> = {};
  for (const { name } of wallets.value) {
    const balance = walletBalances.value[name];
    const pools = walletCauldron.value[name];
    figures[name] = {
      sats: balance?.known ? balance.sats : undefined,
      hasTokens: balance?.hasTokens,
      nfts: walletNfts.value[name],
      cauldronSats: pools && !pools.error && !(pools.loading && pools.sats === 0n) ? pools.sats : undefined,
      poolCount: pools?.poolCount,
    };
  }
  writeStored(WALLET_FIGURES_STORAGE_KEY, serializeWalletFigures(figures));
}, { debounce: 500, maxWait: 3000 });

const pinnedWallets = useLocalStorage<string[]>(WALLET_PINS_STORAGE_KEY, [], {
  serializer: {
    read: (raw) => {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === 'string') : [];
      } catch {
        return [];
      }
    },
    write: (value) => JSON.stringify(value),
  },
});
const walletListQuery = ref('');
const walletListQueryDebounced = refDebounced(walletListQuery, 150);
const walletListFilter = ref<WalletListFilter>('all');
const showEmptyWallets = ref(false);
const walletFiguresHidden = useLocalStorage<boolean>(WALLET_HIDE_STORAGE_KEY, false, {
  serializer: { read: (raw) => raw === '1', write: (value) => (value ? '1' : '0') },
});
const WALLET_LIST_FILTERS: Array<{ id: WalletListFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'cauldron', label: 'In Cauldron' },
  { id: 'trading', label: 'Trading' },
  { id: 'nfts', label: 'NFTs' },
];
const walletListFilters = computed(() => WALLET_LIST_FILTERS.filter((f) => f.id !== 'cauldron' || showCauldronTab.value));

function setPinnedWallets(next: string[]) {
  pinnedWallets.value = next;
}

function toggleWalletPin(name: string) {
  setPinnedWallets(pinnedWallets.value.includes(name) ? pinnedWallets.value.filter((n) => n !== name) : [...pinnedWallets.value, name]);
}

/** Privacy mode: drop the " · " parts of a status line that carry an amount. */
function maskDecimals(text: string): string {
  if (!walletFiguresHidden.value) return text;
  return text.split(' · ').filter((part) => !/\d\.[\d₀-₉]/.test(part)).join(' · ') || 'Running';
}

function toggleWalletFiguresHidden() {
  walletFiguresHidden.value = !walletFiguresHidden.value;
}

/** Rename (newName) or delete (null): pins and saved figures follow the wallet. */
function moveWalletListState(oldName: string, newName: string | null) {
  moveWcDappHistoryWallet(oldName, newName);
  if (pinnedWallets.value.includes(oldName)) {
    setPinnedWallets(pinnedWallets.value.flatMap((n) => (n !== oldName ? [n] : newName ? [newName] : [])));
  }
  const { [oldName]: pools, ...otherPools } = walletCauldron.value;
  walletCauldron.value = newName && pools ? { ...otherPools, [newName]: pools } : otherPools;
  const { [oldName]: nfts, ...otherNfts } = walletNfts.value;
  walletNfts.value = newName && nfts !== undefined ? { ...otherNfts, [newName]: nfts } : otherNfts;
}

const walletListView = computed(() => {
  const rows = wallets.value.map((wallet, index): WalletListRow & { wallet: ManagedWallet } => {
    const { name } = wallet;
    const balance = getWalletBalanceEntry(name);
    const pools = showCauldronTab.value ? walletCauldron.value[name] : undefined;
    const poolSats = pools?.sats ?? 0n;
    const trading = Boolean(walletTradingHints.value[name]);
    return {
      wallet,
      name,
      index,
      lastUsed: walletLastUsed.value[name] ?? 0,
      // The list sorts "by balance" on this number, so it is whichever amount the chosen order is about.
      totalSats: walletSortMode.value === 'wallet' ? balance.sats : walletSortMode.value === 'cauldron' ? poolSats : balance.sats + poolSats,
      inCauldron: poolSats > 0n,
      trading,
      nfts: walletHasNfts(name),
      empty: isWalletEmpty({
        balanceKnown: Boolean(balance.known) && !balance.error,
        sats: balance.sats,
        hasTokens: balance.hasTokens,
        cauldronChecked: !showCauldronTab.value || Boolean(pools && !pools.error && !pools.loading),
        cauldronSats: poolSats,
        trading,
      }),
    };
  });
  return buildWalletList(rows, {
    active: activeWalletName.value,
    pinned: new Set(pinnedWallets.value),
    sort: walletSortMode.value === 'wallet' || walletSortMode.value === 'cauldron' ? 'balance' : walletSortMode.value,
    filter: walletListFilter.value,
    query: walletListQueryDebounced.value,
    match: fuzzyIncludes,
  });
});

const visibleWalletRows = computed(() => {
  const { shown, empty } = walletListView.value;
  return (showEmptyWallets.value ? [...shown, ...empty] : shown) as Array<WalletListRow & { wallet: ManagedWallet }>;
});

const walletScrollEl = ref<HTMLElement | null>(null);
const walletListEl = ref<HTMLElement | null>(null);
const walletWindow = useWindowedList({ count: computed(() => visibleWalletRows.value.length), scrollEl: walletScrollEl, listEl: walletListEl, estimateSize: 60, gap: 8, threshold: 30 });
const windowedWalletRows = computed(() => walletWindow.windowed(visibleWalletRows.value));
useListAnimation(walletListEl, walletWindow.enabled);
const fiatNumberFormat = computed(() => ({ style: 'currency' as const, currency: fiatCurrency.value, maximumFractionDigits: 2 }));

const walletsCombinedSats = computed(() => grandTotalSats.value + (showCauldronTab.value ? cauldronAllWalletsSats.value : 0n));

const walletTotalsWarning = computed(() => {
  const count = (n: number) => `${n} wallet${n === 1 ? '' : 's'}`;
  const failed = wallets.value.filter((w) => getWalletBalanceEntry(w.name).error || (showCauldronTab.value && walletCauldron.value[w.name]?.error)).length;
  if (failed) return `${count(failed)} couldn't refresh. Totals may be out of date or incomplete.`;
  const pending = wallets.value.filter((w) => !getWalletBalanceEntry(w.name).known).length;
  return pending ? `${count(pending)} not loaded yet. Totals are incomplete.` : '';
});

function walletBchText(sats: bigint): string {
  return walletFiguresHidden.value ? '••••' : `${formatBchFromSats(sats)} ${bchTicker.value}`;
}

function walletFiatText(sats: bigint): string {
  const fiat = walletFiatValue(sats);
  return walletFiguresHidden.value || fiat === null ? '' : `~${formatCurrency(fiat)}`;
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
// Which wallet Autopilot is running in. It is one run for the whole app, so it is easy to lose among many wallets.
const autopilotWalletInfo = computed(() => {
  const run = autopilotRun.value;
  if (isChipnet.value || !run || !autopilotIsLive(run) || !run.walletName) return null;
  return {
    name: run.walletName,
    exists: walletNames.value.includes(run.walletName),
    isActive: run.walletName === activeWalletName.value,
    attention: run.status === 'attention',
    paused: run.paused === true,
  };
});
const isSwitchingToAutopilotWallet = ref(false);

// A run started before renames were handled can still point at the old name. The wallet it really uses is
// the one its own orders sit in, so offer that one (only when there is exactly one such wallet).
const autopilotWalletMissing = computed(() => {
  const run = autopilotRun.value;
  return !!run && autopilotIsLive(run) && !!run.walletName && !walletNames.value.includes(run.walletName);
});
const autopilotWalletSuggestion = computed(() => {
  const run = autopilotRun.value;
  if (!run || !autopilotWalletMissing.value) return '';
  const names = new Set(
    limitOrders.value.filter((order) => order.autopilotRunId === run.id && walletNames.value.includes(order.walletName)).map((order) => order.walletName),
  );
  return names.size === 1 ? [...names][0] : '';
});

function repointAutopilotWallet(name: string) {
  const run = autopilotRun.value;
  if (!run || !autopilotWalletMissing.value || !walletNames.value.includes(name)) return;
  const confirmed = window.confirm(
    `Run Autopilot in "${name}" from now on?\n\nOnly do this if "${name}" is the wallet Autopilot was started in (for example, it was renamed). Autopilot trades with that wallet's funds.`,
  );
  if (!confirmed) return;
  autopilotRun.value = { ...run, walletName: name };
  persistAutopilotRun();
  status.value = `Autopilot now runs in ${name}`;
}

async function switchToAutopilotWallet() {
  const info = autopilotWalletInfo.value;
  if (!info || !info.exists || info.isActive || isSwitchingToAutopilotWallet.value) return;
  isSwitchingToAutopilotWallet.value = true;
  try {
    await onActiveWalletChange(info.name);
  } catch (error) {
    status.value = error instanceof Error ? error.message : 'Could not switch wallet';
  } finally {
    isSwitchingToAutopilotWallet.value = false;
  }
}

// Small wallet-list hint: what is still running for each wallet.
const walletTradingHints = computed<Record<string, string>>(() => {
  const hints: Record<string, string> = {};
  if (isChipnet.value) return hints;
  const run = autopilotRun.value;
  const live = (status: string) => status === 'active' || status === 'executing';
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  for (const { name } of wallets.value) {
    // Autopilot's own orders are covered by its label, not counted again.
    const orders = limitOrders.value.filter((order) => order.walletName === name && live(order.status) && !isAutopilotManagedOrder(order)).length;
    const grids = autoSpotGrids.value.filter((grid) => grid.walletName === name && live(grid.status)).length;
    const parts: string[] = [];
    if (orders) parts.push(plural(orders, 'limit order'));
    if (grids) parts.push(plural(grids, 'grid'));
    if (run && run.walletName === name && autopilotIsLive(run)) {
      parts.push(run.status === 'attention' ? 'Autopilot needs attention' : run.paused ? 'Autopilot paused' : 'Autopilot');
    }
    if (parts.length) hints[name] = `${parts.join(' · ')}${tradingPaused.value ? ' (trading paused)' : ''}`;
  }
  return hints;
});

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

const cauldronGroups = computed<CauldronGroup[]>(() => {
  const groups = new Map<string, CauldronGroup>();
  for (const position of cauldron.positions.value) {
    const meta = tokenNameCache.value[position.tokenId];
    const symbol = meta?.symbol?.trim().replace(/^\$+/, '') || meta?.name || fallbackTokenName(position.tokenId);
    const valueSats = positionValueSats(position);
    const row = {
      key: `${position.txid}:${position.vout}`,
      tokenId: position.tokenId,
      symbol,
      name: meta?.name ?? fallbackTokenName(position.tokenId),
      iconUri: meta?.iconUri,
      tokenAmountText: `${formatTokenAmount(position.tokenAmount, meta?.decimals ?? 0)} ${symbol}`,
      bchAmountText: formatBchFromSats(position.satoshis),
      valueBchText: (Number(valueSats) / 100_000_000).toLocaleString(undefined, { maximumFractionDigits: 8 }),
      valueUsdText: bchUsdRate.value === null ? '--' : formatUsd((Number(valueSats) / 100_000_000) * bchUsdRate.value),
      poolAddress: position.poolAddress,
      poolAddressShort: formatAddressCompact(position.poolAddress, 18, 5),
      poolTxId: position.txid,
    };
    const existing = groups.get(position.tokenId);
    if (existing) {
      existing.tokenAmountRaw += position.tokenAmount;
      existing.bchSatsRaw += position.satoshis;
      existing.valueSatsRaw += valueSats;
      existing.rows.push(row);
    } else {
      groups.set(position.tokenId, {
        tokenId: position.tokenId,
        symbol,
        name: meta?.name ?? fallbackTokenName(position.tokenId),
        iconUri: meta?.iconUri,
        tokenAmountRaw: position.tokenAmount,
        bchSatsRaw: position.satoshis,
        valueSatsRaw: valueSats,
        tokenAmountText: '',
        bchAmountText: '',
        valueBchText: '',
        valueUsdText: '',
        rows: [row],
      });
    }
  }
  return [...groups.values()]
    .map((group) => {
      const decimals = tokenNameCache.value[group.tokenId]?.decimals ?? 0;
      const valueBch = Number(group.valueSatsRaw) / 100_000_000;
      return {
        ...group,
        tokenAmountText: `${formatTokenAmount(group.tokenAmountRaw, decimals)} ${group.symbol}`,
        bchAmountText: formatBchFromSats(group.bchSatsRaw),
        valueBchText: valueBch.toLocaleString(undefined, { maximumFractionDigits: 8 }),
        valueUsdText: bchUsdRate.value === null ? '--' : formatUsd(valueBch * bchUsdRate.value),
      };
    })
    .sort((a, b) => a.valueSatsRaw === b.valueSatsRaw ? a.symbol.localeCompare(b.symbol) : a.valueSatsRaw > b.valueSatsRaw ? -1 : 1);
});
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
    case 'ready': return '';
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
// --- Withdraw liquidity from one Cauldron pool ---
// The transaction is built, signed and checked in lib/defi/cauldronWithdraw.ts (loaded on demand). This
// is the only place Purze spends from a Cauldron contract, so every step fails closed: if anything is
// unclear, nothing is sent.
type CauldronWithdrawLib = typeof import('./lib/defi/cauldronWithdraw');
type CauldronWithdrawState = {
  /** The position as it was when the sheet opened. Stays put even after the pool list refreshes. */
  position: CauldronPosition;
  title: string;
  subtitle: string;
  symbol: string;
  decimals: number;
  applying: boolean;
  error: string;
  txId: string;
  resultText: string;
  /** Fees the pool has earned, from replaying its history. Loaded after the sheet opens. */
  fees: import('./lib/defi/cauldronFees').PoolFees | null;
  feesStatus: 'loading' | 'error' | 'ready';
  feesError: string;
};
const cauldronWithdraw = ref<CauldronWithdrawState | null>(null);
let cauldronWithdrawLib: CauldronWithdrawLib | null = null;
let cauldronFeesLib: typeof import('./lib/defi/cauldronFees') | null = null;

function cauldronTokenLabel(tokenId: string): { symbol: string; decimals: number } {
  const meta = tokenNameCache.value[tokenId];
  return {
    symbol: meta?.symbol?.trim().replace(/^\$+/, '') || meta?.name || fallbackTokenName(tokenId),
    decimals: meta?.decimals ?? 0,
  };
}

async function openCauldronWithdraw(rowKey: string) {
  const position = cauldron.positions.value.find((p) => `${p.txid}:${p.vout}` === rowKey);
  if (!position || cauldronWithdraw.value) return;
  const wallet = activeWallet.value;
  if (!wallet || wallet.network !== NetworkType.Mainnet) {
    status.value = 'Cauldron withdrawals are available on Mainnet only';
    return;
  }
  try {
    cauldronWithdrawLib = cauldronWithdrawLib ?? (await import('./lib/defi/cauldronWithdraw'));
  } catch (error) {
    console.error('Could not load the Cauldron withdrawal module:', error);
    status.value = 'Could not open the withdrawal screen. Check your connection and try again.';
    return;
  }
  const { symbol, decimals } = cauldronTokenLabel(position.tokenId);
  const samePair = cauldron.positions.value.filter((p) => p.tokenId === position.tokenId);
  cauldronWithdraw.value = {
    position,
    title: `${symbol} / BCH`,
    subtitle: samePair.length > 1 ? `Pool ${samePair.indexOf(position) + 1} of ${samePair.length}` : 'Your liquidity pool',
    symbol,
    decimals,
    applying: false,
    error: '',
    txId: '',
    resultText: '',
    fees: null,
    feesStatus: 'loading',
    feesError: '',
  };
  const opened = cauldronWithdraw.value;
  if (opened) void loadCauldronFees(opened);
}

// Electrum access for the fee replay: the wallet's own provider, so no extra server is contacted.
function makeCauldronFeesSource(wallet: ActiveWallet): import('./lib/defi/cauldronFees').CauldronFeesSource {
  type Provider = {
    getHistory?: (address: string) => Promise<Array<{ tx_hash?: string; txid?: string; height: number }>>;
    getRawTransaction?: (txid: string, verbose?: boolean) => Promise<unknown>;
    performRequest?: (method: string, ...params: unknown[]) => Promise<unknown>;
  };
  const provider = (wallet as unknown as { provider?: Provider }).provider;
  return {
    async getHistory(address) {
      if (!provider || typeof provider.getHistory !== 'function') throw new Error('unsupported');
      const items = await provider.getHistory(address);
      return items.map((item) => ({ txid: String(item.tx_hash ?? item.txid ?? ''), height: Number(item.height) })).filter((item) => /^[0-9a-f]{64}$/i.test(item.txid));
    },
    async getRawTransaction(txid) {
      if (!provider || typeof provider.getRawTransaction !== 'function') throw new Error('unsupported');
      const raw = await provider.getRawTransaction(txid, false);
      if (typeof raw !== 'string' || !/^([0-9a-f]{2})+$/i.test(raw)) throw new Error('Unreadable transaction');
      const bytes = new Uint8Array(raw.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
      return bytes;
    },
    async getBlockTime(height) {
      if (!provider || typeof provider.performRequest !== 'function') return undefined;
      const header = await provider.performRequest('blockchain.block.header', height);
      if (typeof header !== 'string' || header.length < 160) return undefined;
      // Block header: the timestamp is 4 bytes, little endian, at byte offset 68.
      const hex = header.slice(136, 144);
      const bytes = hex.match(/../g);
      return bytes ? parseInt(bytes.reverse().join(''), 16) : undefined;
    },
  };
}

async function loadCauldronFees(state: CauldronWithdrawState) {
  try {
    cauldronFeesLib = cauldronFeesLib ?? (await import('./lib/defi/cauldronFees'));
    const wallet = activeWallet.value;
    if (!wallet) throw new Error('No wallet');
    const fees = await cauldronFeesLib.loadPoolFees(makeCauldronFeesSource(wallet), state.position);
    if (cauldronWithdraw.value !== state) return;
    state.fees = fees;
    state.feesStatus = 'ready';
  } catch (error) {
    console.error('Could not read the Cauldron pool history:', error);
    if (cauldronWithdraw.value !== state) return;
    state.feesStatus = 'error';
    state.feesError = 'Could not read this pool’s trading history right now, so the fees can’t be shown. Check your connection and reopen this screen. You can still withdraw liquidity.';
  }
}

function closeCauldronWithdraw() {
  if (cauldronWithdraw.value?.applying) return;
  cauldronWithdraw.value = null;
}

function previewCauldronWithdraw(bps: bigint): CauldronWithdrawPreview {
  const state = cauldronWithdraw.value;
  const lib = cauldronWithdrawLib;
  const empty = { toYouTokenText: '', toYouBchText: '', toYouUsdText: '', staysTokenText: '', staysBchText: '', staysUsdText: '', feeText: '' };
  if (!state || !lib) return { error: 'Loading…', closesPool: false, ...empty };
  const share = lib.previewWithdraw(state.position, bps);
  const fee = lib.WITHDRAW_FEE_ESTIMATE_SATS;
  const error = lib.withdrawShareProblem(share, fee);
  const usd = (sats: bigint) => (bchUsdRate.value === null ? '--' : formatUsd((Number(sats) / 100_000_000) * bchUsdRate.value));
  const netSats = share.withdrawSats > fee ? share.withdrawSats - fee : 0n;
  const belowMin = !error && !share.closesPool && share.remainSats < lib.CAULDRON_MIN_POOL_SATS;
  return {
    error,
    warning: belowMin
      ? 'What stays would be under 0.05 BCH, which Cauldron does not list, so traders will not find this pool. You keep it and can still withdraw it. Choose Withdraw all to close it instead.'
      : '',
    closesPool: share.closesPool,
    toYouTokenText: `${formatTokenAmount(share.withdrawTokens, state.decimals)} ${state.symbol}`,
    toYouBchText: formatBchFromSats(netSats),
    // Both sides of a constant-product pool are worth the same at its own price.
    toYouUsdText: usd(positionValueSats({ satoshis: netSats })),
    staysTokenText: `${formatTokenAmount(share.remainTokens, state.decimals)} ${state.symbol}`,
    staysBchText: formatBchFromSats(share.remainSats),
    staysUsdText: usd(positionValueSats({ satoshis: share.remainSats })),
    feeText: `about ${fee} sats`,
  };
}

function cauldronFeesView(): CauldronFeesView {
  const state = cauldronWithdraw.value;
  const lib = cauldronWithdrawLib;
  const feesLib = cauldronFeesLib;
  const blank: CauldronFeesView = {
    status: 'loading', error: '', openedText: '', partial: false, noFees: false, problem: '',
    feesUsdText: '', toYouBchText: '', toYouTokenText: '', staysUsdText: '', staysBchText: '', staysTokenText: '',
    earnedBchText: '', earnedTokenText: '', feeText: '', barPercent: 0,
  };
  if (!state || !lib || state.feesStatus === 'loading') return blank;
  if (state.feesStatus === 'error') return { ...blank, status: 'error', error: state.feesError };
  const fees = state.fees;
  if (!fees || !feesLib) return blank;

  const opened = fees.openedAt
    ? `Fees since the pool opened on ${new Date(fees.openedAt * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}.`
    : 'Fees since the pool opened.';
  const base = { ...blank, status: 'ready' as const, openedText: opened, partial: !fees.complete };
  const share = feesLib.feeShareOfPool(fees, state.position);
  if (!share) return { ...base, noFees: true };

  const preview = lib.previewWithdrawShare(state.position, share);
  const fee = lib.WITHDRAW_FEE_ESTIMATE_SATS;
  const usd = (sats: bigint) => (bchUsdRate.value === null ? '--' : formatUsd((Number(sats) / 100_000_000) * bchUsdRate.value));
  // Fees are often a fraction of a cent, so show four decimals below a dollar.
  const usdFine = (sats: bigint) => {
    if (bchUsdRate.value === null) return '--';
    const value = (Number(sats) / 100_000_000) * bchUsdRate.value;
    return value > 0 && value < 1 ? value.toLocaleString(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }) : formatUsd(value);
  };
  const worthSats = feesLib.feeValueSats(fees.feeSats, fees.feeTokens, state.position.satoshis, state.position.tokenAmount);
  const netSats = preview.withdrawSats > fee ? preview.withdrawSats - fee : 0n;
  const problem = lib.withdrawShareProblem(preview, fee)
    ? 'The fees earned so far are too small to withdraw: they would not cover the network fee. They keep building as people trade.'
    : '';
  return {
    ...base,
    problem,
    feesUsdText: usdFine(worthSats),
    toYouBchText: formatBchFromSats(netSats),
    toYouTokenText: `${formatTokenAmount(preview.withdrawTokens, state.decimals)} ${state.symbol}`,
    staysUsdText: usd(positionValueSats({ satoshis: preview.remainSats })),
    staysBchText: formatBchFromSats(preview.remainSats),
    staysTokenText: `${formatTokenAmount(preview.remainTokens, state.decimals)} ${state.symbol}`,
    earnedBchText: `${formatBchFromSats(fees.feeSats)} BCH`,
    earnedTokenText: `${formatTokenAmount(fees.feeTokens, state.decimals)} ${state.symbol}`,
    feeText: `about ${fee} sats`,
    barPercent: Number((preview.withdrawSats * 100n) / (state.position.satoshis || 1n)),
  };
}

function findCauldronOwnerKeyFor(wallet: ActiveWallet, lib: CauldronWithdrawLib, ownerPkh: string) {
  if (wallet instanceof HDWallet || wallet instanceof TestNetHDWallet) {
    const mnemonic = activeSeedPhrase.value;
    const parent = appliedDerivationParent.value;
    return mnemonic && parent ? lib.findCauldronOwnerKey(mnemonic, parent, ownerPkh, CAULDRON_ADDRESS_SCAN) : undefined;
  }
  const privateKey = (wallet as unknown as { privateKey?: Uint8Array }).privateKey;
  return privateKey ? lib.ownerKeyFromPrivateKey(privateKey, ownerPkh) : undefined;
}

async function submitCauldronWithdraw(bps: bigint, kind: 'liquidity' | 'fees' = 'liquidity') {
  const state = cauldronWithdraw.value;
  const lib = cauldronWithdrawLib;
  const walletAtStart = activeWallet.value;
  if (!state || !lib || !walletAtStart || state.applying || state.txId) return;
  state.applying = true;
  state.error = '';
  let broadcastStarted = false;
  try {
    if (walletAtStart.network !== NetworkType.Mainnet) throw new Error('Cauldron withdrawals are available on Mainnet only');
    const payoutAddress = walletAddress.value;
    if (!payoutAddress) throw new Error('No wallet address to send the withdrawal to');

    // 1. Look the pool up again. It must still be the same unspent output; a trade or another withdrawal moves it.
    const fresh = await fetchCauldronPools(makeCauldronLookup(walletAtStart), [state.position.ownerPkh], 'bitcoincash');
    if (fresh.failedOwners.length > 0) throw new Error('Could not check the pool right now. Check your connection and try again.');
    const pool = fresh.pools.find((p) => p.txid === state.position.txid && p.vout === state.position.vout);
    if (!pool) {
      scheduleCauldronRefresh({ force: true, immediate: true });
      throw new Error('This pool changed since it was loaded (it was traded or already withdrawn). The list is refreshing. Nothing was sent.');
    }

    // 2. The key. Only a key this wallet really holds can spend the pool.
    const ownerKey = findCauldronOwnerKeyFor(walletAtStart, lib, pool.ownerPkh);
    if (!ownerKey) throw new Error('This wallet does not hold the key that owns this pool. Manage it on Cauldron. Nothing was sent.');

    // 2b. Fees only: the slice of the pool that is worth the fees earned, in the pool's own ratio.
    let share: import('./lib/defi/cauldronWithdraw').WithdrawShare | undefined;
    if (kind === 'fees') {
      share = state.fees && cauldronFeesLib ? cauldronFeesLib.feeShareOfPool(state.fees, pool) : undefined;
      if (!share) throw new Error('There are no fees to withdraw yet. Nothing was sent.');
    }

    // 3. Build, sign and run the transaction through the script VM.
    const built = lib.buildCauldronWithdrawTx({
      pool,
      bps,
      share,
      ownerKey,
      payoutLockingBytecode: lib.payoutLockingBytecodeFromAddress(payoutAddress),
      feePerByte: lib.WITHDRAW_FEE_PER_BYTE,
    });

    if (activeWallet.value !== walletAtStart || cauldronWithdraw.value !== state) {
      throw new Error('The wallet changed before sending. Nothing was sent.');
    }

    // 4. Broadcast. From here an error may still mean the transaction went out.
    broadcastStarted = true;
    const sent = await walletAtStart.submitTransaction(built.txbin);
    state.txId = typeof sent === 'string' && /^[0-9a-f]{64}$/i.test(sent) ? sent : built.txid;
    const tokenText = `${formatTokenAmount(built.payoutTokens, state.decimals)} ${state.symbol}`;
    state.resultText = built.closesPool
      ? `Pool closed. ${tokenText} and ${formatBchFromSats(built.payoutSats)} BCH sent to your wallet`
      : kind === 'fees'
        ? `Withdrew fees: ${tokenText} and ${formatBchFromSats(built.payoutSats)} BCH`
        : `Withdrew ${tokenText} and ${formatBchFromSats(built.payoutSats)} BCH`;
    status.value = state.resultText;
    cauldron.invalidate();
    scheduleCauldronRefresh({ force: true, immediate: true });
    void refreshBalancesAndTokens().catch(() => undefined);
  } catch (error) {
    console.error('Cauldron withdrawal failed:', error);
    const message = error instanceof Error ? error.message : String(error);
    state.error = broadcastStarted
      ? `Could not confirm the broadcast: ${message}. Check Activity before trying again.`
      : message;
  } finally {
    state.applying = false;
  }
}

// --- Add liquidity / open a new pool -------------------------------------------------------------
// "Add" tops up a pool the wallet owns (two steps: wallet funds -> owner key, then the owner spends the
// pool and those funds together). "Create" pays BCH + tokens straight to a pool contract address that
// belongs to one of this wallet's own keys, after checking this wallet can later withdraw from it.
type CauldronDepositLib = typeof import('./lib/defi/cauldronDeposit');
type CauldronDepositState = {
  mode: 'add' | 'create';
  /** The pool being topped up (add mode only), as it was when the sheet opened. */
  position: CauldronPosition | null;
  title: string;
  subtitle: string;
  applying: boolean;
  error: string;
  progress: string;
  txId: string;
  resultText: string;
  /** Market price of the chosen token in sats per smallest unit (create mode), when known. */
  marketCategory: string;
  marketSatsPerUnit: number | null;
  /** Step 1 of an add went through but step 2 did not: finishing reuses these funds instead of paying again. */
  pendingFunding: { funding: import('./lib/defi/cauldronDeposit').FundingUtxo; addSats: bigint; addTokens: bigint; address: string } | null;
};
const cauldronDeposit = ref<CauldronDepositState | null>(null);
let cauldronDepositLib: CauldronDepositLib | null = null;

function plainUnits(amount: bigint, decimals: number): string {
  if (decimals <= 0) return amount.toString();
  const scale = 10n ** BigInt(decimals);
  const fraction = (amount % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${amount / scale}.${fraction}` : (amount / scale).toString();
}

const cauldronDepositTokens = computed<DepositTokenOption[]>(() =>
  visibleTokenList.value
    .map((token) => ({ token, free: unlockedTokenAmount(token.fungibleAmount, token.category) }))
    .filter(({ free }) => free > 0n)
    .map(({ token, free }) => ({
      category: token.category,
      label: (token.symbol?.trim().replace(/^\$+/, '') || token.displayName),
      balanceText: formatTokenAmount(free, token.decimals),
    })),
);

async function openCauldronDeposit(mode: 'add' | 'create', rowKey?: string) {
  if (cauldronDeposit.value || cauldronWithdraw.value) return;
  const wallet = activeWallet.value;
  if (!wallet || wallet.network !== NetworkType.Mainnet) {
    status.value = 'Cauldron liquidity is available on Mainnet only';
    return;
  }
  let position: CauldronPosition | null = null;
  if (mode === 'add') {
    position = cauldron.positions.value.find((p) => `${p.txid}:${p.vout}` === rowKey) ?? null;
    if (!position) return;
  }
  try {
    cauldronWithdrawLib = cauldronWithdrawLib ?? (await import('./lib/defi/cauldronWithdraw'));
    cauldronDepositLib = cauldronDepositLib ?? (await import('./lib/defi/cauldronDeposit'));
  } catch (error) {
    console.error('Could not load the Cauldron liquidity module:', error);
    status.value = 'Could not open this screen. Check your connection and try again.';
    return;
  }
  const label = position ? cauldronTokenLabel(position.tokenId) : null;
  cauldronDeposit.value = {
    mode,
    position,
    title: position && label ? `Add to ${label.symbol} / BCH` : 'Open a new pool',
    subtitle: position ? 'Your liquidity pool' : 'Provide liquidity for a token',
    applying: false,
    error: '',
    progress: '',
    txId: '',
    resultText: '',
    marketCategory: '',
    marketSatsPerUnit: null,
    pendingFunding: null,
  };
  if (position) void loadCauldronDepositMarket(position.tokenId);
}

function closeCauldronDeposit() {
  if (cauldronDeposit.value?.applying) return;
  cauldronDeposit.value = null;
}

async function loadCauldronDepositMarket(category: string) {
  const state = cauldronDeposit.value;
  if (!state) return;
  state.marketCategory = category;
  state.marketSatsPerUnit = null;
  let price: number | null = null;
  try {
    const text = await fetchTokenPriceText(category);
    const value = text === null ? NaN : Number(text);
    if (Number.isFinite(value) && value > 0) price = value;
  } catch {
    price = null; // No market price: a new pool then needs an explicit confirmation.
  }
  if (cauldronDeposit.value !== state || state.marketCategory !== category) return;
  state.marketSatsPerUnit = price;
}

function withdrawLibForMin() {
  return cauldronWithdrawLib ?? { CAULDRON_MIN_POOL_SATS: 5_000_000n };
}

function cauldronDepositView(input: DepositInput): DepositView {
  const state = cauldronDeposit.value;
  const lib = cauldronDepositLib;
  const blank: DepositView = {
    autoBchText: '', autoTokenText: '', error: '', warn: '', needsConfirm: false, afterText: '', priceText: '', marketText: '',
    marketTokenText: '', availableBchText: '0', availableTokenText: '0', chips: [], canSubmit: false, symbol: '',
  };
  if (!state || !lib) return blank;
  const tokenId = state.mode === 'add' ? state.position?.tokenId ?? '' : input.tokenId;
  if (!tokenId) return blank;
  const token = tokenList.value.find((t) => t.category === tokenId);
  const label = cauldronTokenLabel(tokenId);
  const decimals = token?.decimals ?? label.decimals;
  const symbol = token?.symbol?.trim().replace(/^\$+/, '') || label.symbol;
  const tokenFree = unlockedTokenAmount(token?.fungibleAmount ?? 0n, tokenId);
  // Keep BCH back for the miner fees of the steps below.
  const reserve = lib.DEPOSIT_FUNDING_BUFFER_SATS + 1_000n;
  const bchUsable = unlockedBchSats.value > reserve ? unlockedBchSats.value - reserve : 0n;
  const plainBch = (sats: bigint) => plainUnits(sats, 8);
  const base: DepositView = { ...blank, symbol, availableBchText: formatBchFromSats(bchUsable), availableTokenText: formatTokenAmount(tokenFree, decimals) };
  const parsedSats = parseBchToSats(input.bchText);
  const parsedTokens = parseTokenAmount(input.tokenText, decimals);
  const lockedNote = lockedTokenAmountFor(tokenId) > 0n ? ' Some are locked by an open order.' : '';
  const percents = [25, 50, 75, 100];

  if (state.mode === 'add' && state.position) {
    const pos = state.position;
    const maxByTokens = (tokenFree * pos.satoshis) / (pos.tokenAmount || 1n);
    const maxSats = bchUsable < maxByTokens ? bchUsable : maxByTokens;
    const chips = percents.map((pct) => ({ label: pct === 100 ? 'Max' : `${pct}%`, edited: 'bch' as const, text: plainBch((maxSats * BigInt(pct)) / 100n) }));
    let sats: bigint | null = null;
    let tokens: bigint | null = null;
    let autoBchText = '';
    let autoTokenText = '';
    if (input.edited === 'bch') {
      sats = parsedSats;
      if (sats && sats > 0n) {
        tokens = lib.matchingTokensForSats(pos, sats);
        autoTokenText = plainUnits(tokens, decimals);
      }
    } else {
      tokens = parsedTokens;
      if (tokens && tokens > 0n) {
        sats = lib.matchingSatsForTokens(pos, tokens);
        autoBchText = plainBch(sats);
      }
    }
    const withText = { ...base, chips, autoBchText, autoTokenText };
    if (!sats || !tokens || sats <= 0n || tokens <= 0n) return withText;
    let error = lib.addLiquidityProblem(pos, sats, tokens);
    if (!error && sats > bchUsable) error = 'Not enough BCH. Some is kept back for network fees.';
    if (!error && tokens > tokenFree) error = `Not enough ${symbol}.${lockedNote}`;
    const preview = lib.previewAddLiquidity(pos, sats, tokens);
    const stillSmall = !error && preview.newSats < withdrawLibForMin().CAULDRON_MIN_POOL_SATS;
    return {
      ...withText,
      error,
      warn: stillSmall ? 'Even after this, the pool holds under 0.05 BCH, which Cauldron does not list. Add more BCH if you want traders to find it.' : '',
      afterText: error ? '' : `${formatBchFromSats(preview.newSats)} BCH + ${formatTokenAmount(preview.newTokens, decimals)} ${symbol}`,
      priceText: preview.priceMoveBps === 0n ? 'The pool price does not change.' : `The pool price moves about ${(Number(preview.priceMoveBps) / 100).toFixed(2)}% from rounding.`,
      canSubmit: !error,
    };
  }

  // Create: both amounts are the person's, and together they set the price.
  const market = state.marketCategory === tokenId ? state.marketSatsPerUnit : null;
  const chips = percents.map((pct) => ({ label: pct === 100 ? 'Max' : `${pct}%`, edited: 'token' as const, text: plainUnits((tokenFree * BigInt(pct)) / 100n, decimals) }));
  const perToken = (sats: bigint, tokens: bigint) => ((Number(sats) / Number(tokens)) * 10 ** decimals) / 100_000_000;
  const marketText = market ? `Market price: 1 ${symbol} = ${(((market) * 10 ** decimals) / 100_000_000).toPrecision(4)} BCH` : '';
  const marketTokenText = market && parsedSats && parsedSats > 0n ? plainUnits(BigInt(Math.round(Number(parsedSats) / market)), decimals) : '';
  const withText = { ...base, chips, marketText, marketTokenText };
  if (!parsedSats || !parsedTokens || parsedSats <= 0n || parsedTokens <= 0n) return withText;
  let error = lib.newPoolProblem(parsedSats, parsedTokens);
  if (!error && parsedSats > bchUsable) error = 'Not enough BCH. Some is kept back for network fees.';
  if (!error && parsedTokens > tokenFree) error = `Not enough ${symbol}.${lockedNote}`;
  if (error) return { ...withText, error };
  const gap = lib.newPoolPriceGapBps(parsedSats, parsedTokens, market);
  let warn = '';
  let needsConfirm = false;
  if (gap === undefined) {
    warn = 'No market price was found for this token. The ratio you enter sets its starting price.';
    needsConfirm = true;
  } else if (gap > lib.NEW_POOL_PRICE_WARN_BPS) {
    warn = `This starting price is ${(Number(gap) / 100).toFixed(1)}% away from the market price. Traders will trade against you until it matches.`;
    needsConfirm = true;
  }
  return {
    ...withText,
    warn,
    needsConfirm,
    afterText: `${formatBchFromSats(parsedSats)} BCH + ${formatTokenAmount(parsedTokens, decimals)} ${symbol}`,
    priceText: `Starting price: 1 ${symbol} = ${perToken(parsedSats, parsedTokens).toPrecision(4)} BCH`,
    canSubmit: !needsConfirm || input.confirmed,
  };
}

async function submitCauldronDeposit(input: DepositInput) {
  const state = cauldronDeposit.value;
  const lib = cauldronDepositLib;
  const withdrawLib = cauldronWithdrawLib;
  const walletAtStart = activeWallet.value;
  if (!state || !lib || !withdrawLib || !walletAtStart || state.applying || state.txId) return;
  state.applying = true;
  state.error = '';
  state.progress = '';
  let sentSomething = false;
  try {
    if (walletAtStart.network !== NetworkType.Mainnet) throw new Error('Cauldron liquidity is available on Mainnet only');
    const walletAddressNow = walletAddress.value;
    if (!walletAddressNow) throw new Error('No wallet address found');
    const view = cauldronDepositView(input);
    if (!state.pendingFunding && !view.canSubmit) throw new Error(view.error || 'Check the amounts and try again.');

    const tokenId = state.mode === 'add' ? state.position?.tokenId ?? '' : input.tokenId;
    const token = tokenList.value.find((t) => t.category === tokenId);
    const label = cauldronTokenLabel(tokenId);
    const decimals = token?.decimals ?? label.decimals;
    const symbol = token?.symbol?.trim().replace(/^\$+/, '') || label.symbol;
    const sats = parseBchToSats(input.bchText);
    const tokens = parseTokenAmount(input.tokenText, decimals);
    const sendAsTokenRequest = (cashaddr: string, addSats: bigint, addTokens: bigint) =>
      new TokenSendRequest({ cashaddr, category: tokenId, amount: addTokens, value: addSats, unit: UnitEnum.SAT } as ConstructorParameters<typeof TokenSendRequest>[0]);

    if (state.mode === 'create') {
      if (!sats || !tokens) throw new Error('Check the amounts and try again.');
      // Only open a pool this wallet can also withdraw from.
      const ownerPkh = publicKeyHashFromAddress(walletAddressNow);
      if (!ownerPkh || !findCauldronOwnerKeyFor(walletAtStart, withdrawLib, ownerPkh)) {
        throw new Error('This wallet cannot manage a pool with its current address, so no pool was opened. Nothing was sent.');
      }
      state.progress = 'Opening the pool…';
      if (activeWallet.value !== walletAtStart || cauldronDeposit.value !== state) throw new Error('The wallet changed before sending. Nothing was sent.');
      sentSomething = true;
      const { txId } = await walletAtStart.send([sendAsTokenRequest(lib.cauldronPoolTokenAddress(ownerPkh), sats, tokens)]);
      state.txId = txId && /^[0-9a-f]{64}$/i.test(txId) ? txId : 'sent';
      state.resultText = `Opened a pool with ${formatTokenAmount(tokens, decimals)} ${symbol} and ${formatBchFromSats(sats)} BCH`;
    } else {
      const position = state.position;
      if (!position) throw new Error('This pool is not available. Nothing was sent.');
      const lookup = makeCauldronLookup(walletAtStart);
      const loadPool = async () => {
        const fresh = await fetchCauldronPools(lookup, [position.ownerPkh], 'bitcoincash');
        if (fresh.failedOwners.length > 0) throw new Error('Could not check the pool right now. Check your connection and try again.');
        const found = fresh.pools.find((p) => p.txid === position.txid && p.vout === position.vout);
        if (!found) {
          scheduleCauldronRefresh({ force: true, immediate: true });
          throw new Error('This pool changed since it was loaded (it was traded or withdrawn). The list is refreshing.');
        }
        return found;
      };
      let pool = await loadPool();
      const ownerKey = findCauldronOwnerKeyFor(walletAtStart, withdrawLib, pool.ownerPkh);
      if (!ownerKey) throw new Error('This wallet does not hold the key that owns this pool. Manage it on Cauldron. Nothing was sent.');

      let pending = state.pendingFunding;
      if (!pending) {
        if (!sats || !tokens) throw new Error('Check the amounts and try again.');
        const problem = lib.addLiquidityProblem(pool, sats, tokens);
        if (problem) throw new Error(problem);
        const address = lib.ownerFundingAddress(ownerKey);
        // Step 1: pay exactly what is being added (plus a small fee buffer) to the pool owner's own key.
        state.progress = 'Step 1 of 2: moving your funds…';
        if (activeWallet.value !== walletAtStart || cauldronDeposit.value !== state) throw new Error('The wallet changed before sending. Nothing was sent.');
        sentSomething = true;
        const { txId } = await walletAtStart.send([sendAsTokenRequest(address, sats + lib.DEPOSIT_FUNDING_BUFFER_SATS, tokens)]);
        if (!txId || !/^[0-9a-f]{64}$/i.test(txId)) throw new Error('The funding payment did not return a transaction id. Check Activity before trying again.');
        let funding: import('./lib/defi/cauldronDeposit').FundingUtxo | undefined;
        for (let attempt = 0; attempt < 10 && !funding; attempt++) {
          if (attempt > 0) await sleep(1500);
          funding = lib.findFundingUtxo(await lookup(address), { txid: txId, tokenId, tokenAmount: tokens, minSats: sats + 1n });
        }
        if (!funding) {
          throw new Error(`Your funds were sent to this pool's own key (${address.slice(0, 22)}…, tx ${txId}) but have not shown up yet. They are safe. Wait a moment and tap Add liquidity again.`);
        }
        pending = { funding, addSats: sats, addTokens: tokens, address };
        state.pendingFunding = pending;
      }

      // Step 2: the owner spends the pool and the funding together. Look the pool up again first, since
      // it may have been traded while step 1 was going through.
      state.progress = 'Step 2 of 2: adding to the pool…';
      pool = await loadPool();
      const built = lib.buildAddLiquidityTx({
        pool,
        ownerKey,
        funding: pending.funding,
        addSats: pending.addSats,
        addTokens: pending.addTokens,
        changeLockingBytecode: withdrawLib.payoutLockingBytecodeFromAddress(walletAddressNow),
      });
      if (activeWallet.value !== walletAtStart || cauldronDeposit.value !== state) throw new Error('The wallet changed before sending. Your funds are safe at the pool key.');
      const sent = await walletAtStart.submitTransaction(built.txbin);
      state.txId = typeof sent === 'string' && /^[0-9a-f]{64}$/i.test(sent) ? sent : built.txid;
      state.resultText = `Added ${formatTokenAmount(pending.addTokens, decimals)} ${symbol} and ${formatBchFromSats(pending.addSats)} BCH to the pool`;
      state.pendingFunding = null;
    }
    status.value = state.resultText;
    cauldron.invalidate();
    scheduleCauldronRefresh({ force: true, immediate: true });
    void refreshBalancesAndTokens().catch(() => undefined);
  } catch (error) {
    console.error('Cauldron deposit failed:', error);
    const message = error instanceof Error ? error.message : String(error);
    if (state.pendingFunding) {
      state.error = `${message} Your funds are safe at the pool's own key. Tap Add liquidity to finish.`;
    } else {
      state.error = sentSomething ? `${message} Check Activity before trying again.` : message;
    }
  } finally {
    state.applying = false;
    state.progress = '';
  }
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
  type Watcher = { getUtxos: () => Promise<{ satoshis: bigint; token?: { category?: string } }[]>; stop?: () => Promise<unknown> };
  let watcher: Watcher | null = null;
  try {
    const isMainnet = activeWallet.value?.network === NetworkType.Mainnet;
    watcher = (isMainnet ? await Wallet.watchOnly(address) : await TestNetWallet.watchOnly(address)) as unknown as Watcher;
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
    case 'wallet-tools': closeWalletTools(); break;
    case 'dust-cleanup': closeDustCleanup(); break;
    case 'wallet-list': closeWalletListModal(); break;
    case 'wallet-transfer': closeWalletTransfer(); break;
    case 'token-list': closeTokenListModal(); break;
    case 'orders-picker': closeOrdersPicker(); break;
    case 'autopilot': closeAutopilot(); break;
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
  if (event.key === 'Escape' && !fundSheet.value && appIsBusyWithOverlay.value) {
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

// End-of-run reports. Observing only: a failure here must never interrupt trading.
const showRunReports = ref(false);
watch([autopilotRun, autopilotMarketScaled, autopilotScanView, autoSpotGrids, limitOrders], () => {
  try {
    if (autopilotRun.value) recordAutopilot(autopilotRun.value, autopilotMarketScaled.value, autopilotScanView.value);
    autoSpotGrids.value.forEach(recordGrid);
    limitOrders.value.forEach(recordLimit);
    saveReports();
  } catch (error) {
    console.warn('Run report could not be updated', error);
  }
}, { deep: true });

let disposeSheetBehavior: (() => void) | null = null;

onMounted(async () => {
  // Read ?swap= once, then drop it so a reload does not reopen the swap.
  const linkedSwap = parseSwapLink(window.location.search);
  if (linkedSwap) {
    const url = new URL(window.location.href);
    url.searchParams.delete('swap');
    window.history.replaceState(null, '', url);
  }
  disposeSheetBehavior = installSheetBehavior();
  loadPersistedClientCaches();
  loadLimitOrders();
  loadAutoSpotGrids();
  loadAutopilotRun();
  loadTradingPaused();
  loadWakeLockPreference();
  void syncWakeLock();
  loadCauldronPrefs();
  updateViewportState();
  window.addEventListener('resize', updateViewportState);
  window.visualViewport?.addEventListener('resize', updateViewportState);
  window.visualViewport?.addEventListener('scroll', updateViewportState);
  document.addEventListener('visibilitychange', onLimitOrderVisibilityChange);
  document.addEventListener('visibilitychange', onDappVisibilityChange);
  window.addEventListener('online', onDappNetworkOnline);
  assetRefreshTimer = setInterval(autoRefreshAssets, ASSET_AUTO_REFRESH_MS);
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
  startAutopilotTimer();
  if (linkedSwap) {
    if (swapWallet.value) openSwap(linkedSwap);
    else status.value = 'Open a Mainnet wallet, then tap the swap link again';
  }

  // Simple mode uses WizardConnect only, so the WalletConnect chunk and relay connection are never loaded.
  if (isAdvancedMode.value) startWalletConnect();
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
  }, 5000);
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
  disposeSheetBehavior?.();
  disposeSheetBehavior = null;
  detailPriceUnsubscribe?.();
  detailPriceUnsubscribe = null;
  clearLimitOrderPoolSubscriptions();
  window.clearInterval(heldTokenMarketTimer);
  if (assetRefreshTimer) clearInterval(assetRefreshTimer);
  if (autopilotTimer) clearInterval(autopilotTimer);
  window.removeEventListener('resize', updateViewportState);
  window.visualViewport?.removeEventListener('resize', updateViewportState);
  window.visualViewport?.removeEventListener('scroll', updateViewportState);
  document.removeEventListener('visibilitychange', onLimitOrderVisibilityChange);
  document.removeEventListener('visibilitychange', onDappVisibilityChange);
  window.removeEventListener('online', onDappNetworkOnline);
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
  <main class="app-shell" :data-theme="theme" :data-mode="settingsMode" :data-font="fontPreference" :class="{ 'amounts-hidden': walletFiguresHidden }">
    <!-- ===================================================================
         SCREEN 1 - DASHBOARD
         =================================================================== -->
    <section v-if="activeScreen === 'dashboard'" class="screen" aria-label="Dashboard">
      <header class="app-header">
        <div class="brand">
          <img src="/brand-icon.png" alt="" class="brand-logo" width="30" height="30" />
          <h1 class="brand-title">Purze Wallet</h1>
          <span class="beta-badge" :title="`Version v${APP_VERSION}`" :aria-label="APP_PRERELEASE_LABEL ? `${APP_PRERELEASE_LABEL} release, version ${APP_VERSION}` : `Version ${APP_VERSION}`">
            <span v-if="APP_PRERELEASE_LABEL" class="beta-badge-tag">{{ APP_PRERELEASE_LABEL }}</span>
            <span class="beta-badge-version">v{{ APP_VERSION_CORE }}</span>
          </span>
        </div>
        <div class="header-actions">
          <button type="button" class="hdr-btn" :aria-pressed="walletFiguresHidden" :aria-label="walletFiguresHidden ? 'Show amounts' : 'Hide amounts'" :title="walletFiguresHidden ? 'Show amounts' : 'Hide amounts'" @click="toggleWalletFiguresHidden">
            <FontAwesomeIcon :icon="['fas', walletFiguresHidden ? 'eye-slash' : 'eye']" />
          </button>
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
      <InstallApp variant="banner" />

      <div v-if="isChipnet" class="network-banner" role="status">
        <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
        <span class="network-banner-text">Chipnet (testnet): coins have no real value</span>
        <a class="network-banner-link" :href="CHIPNET_FAUCET_URL" target="_blank" rel="noopener noreferrer">Get free tBCH</a>
      </div>

      <!-- Selected wallet -->
      <section v-if="activeWallet" class="card wallet-card" aria-label="Selected wallet">
        <div class="wallet-body">
          <div class="wallet-main">
            <span class="wallet-eyebrow">{{ isChipnet ? 'Chipnet' : 'Mainnet' }} · {{ activeWalletType === 'hd' ? 'HD wallet' : 'Single address' }}</span>
            <button type="button" class="wallet-name-btn" aria-label="Switch wallet" @click="openWalletListModal">
              <span class="wallet-name">{{ currentWalletButtonLabel }}</span>
              <FontAwesomeIcon :icon="['fas', 'chevron-down']" class="caret" />
            </button>
            <p v-if="hasActiveWcSessions || wizardLive" class="wallet-status is-live">
              <span class="wallet-status-dot" aria-hidden="true"></span>
              {{ wcSessionCount + wizard.liveSessions.value.length }} dApp{{ wcSessionCount + wizard.liveSessions.value.length === 1 ? '' : 's' }} connected
            </p>
            <div class="wallet-quick-actions">
              <button type="button" class="wallet-tools-toggle" @click="openDappConnections">
                <FontAwesomeIcon :icon="['fas', 'plug']" />
                {{ hasActiveWcSessions || wizardLive ? 'dApps' : 'Connect dApp' }}
              </button>
              <button type="button" class="wallet-tools-toggle" aria-haspopup="dialog" @click="openWalletTools">
                <FontAwesomeIcon :icon="['fas', 'bars']" />
                Wallet tools
              </button>
            </div>
          </div>

          <div class="wallet-qr">
            <button type="button" class="qr-frame qr-frame-btn" :aria-label="`Enlarge ${dashboardQrType === 'token' ? 'CashToken' : 'BCH'} address QR code`" title="Tap to enlarge" :disabled="!dashboardQrDataUrl" @click="openReceiveFromDashboardQr">
              <img v-if="dashboardQrDataUrl" :src="dashboardQrDataUrl" :alt="`${dashboardQrType === 'token' ? 'CashToken' : 'BCH'} address QR code`" />
              <span v-else class="qr-placeholder" aria-hidden="true"></span>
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
      <section v-if="activeWallet" class="card balance-card" aria-label="BCH balance and availability">
        <span class="balance-label">BCH Balance</span>
        <div class="balance-amount">
          <span class="balance-value">{{ formatBchFromSats(bchBalance) }}</span>
          <span class="balance-unit">{{ bchTicker }}</span>
        </div>
        <span class="balance-fiat">
          <template v-if="fiatBalance !== null">~<NumberFlow :value="fiatBalance" :format="fiatNumberFormat" /> {{ fiatCurrency }}</template>
          <template v-else-if="isChipnet">Test coins have no market value</template>
          <template v-else>Fiat value unavailable</template>
          <span v-if="bchChange24hText && fiatBalance !== null" class="delta" :class="bchChange24hTone">({{ bchChange24hText }} 24h)</span>
        </span>
        <span v-if="dashboardPortfolioFiat !== null && Math.abs(dashboardPortfolioFiat - (fiatBalance ?? 0)) >= 0.01" class="balance-sub">~<NumberFlow :value="dashboardPortfolioFiat" :format="fiatNumberFormat" /> {{ fiatCurrency }} portfolio · {{ formatBchFromSats(dashboardAvailableBchSats) }} {{ bchTicker }} available</span>
        <span v-else-if="dashboardAvailableBchSats !== bchBalance" class="balance-sub">{{ formatBchFromSats(dashboardAvailableBchSats) }} {{ bchTicker }} available after trading reservations</span>
        <div class="balance-actions">
          <button type="button" class="btn btn-primary" @click="openSendAssetModalForBch"><FontAwesomeIcon :icon="['fas', 'arrow-up']" /> Pay</button>
          <button type="button" class="btn btn-ghost" @click="openReceiveModal()"><FontAwesomeIcon :icon="['fas', 'arrow-down']" /> Receive</button>
        </div>
        <button v-if="isAdvancedMode || showDashTools" type="button" class="btn btn-ghost tools-toggle" :aria-expanded="dashToolsExpanded" aria-controls="dashboard-trading-tools" @click="dashToolsExpanded = !dashToolsExpanded">
          <FontAwesomeIcon :icon="['fas', 'chart-line']" aria-hidden="true" />
          <span class="tools-toggle-text">
            <strong>{{ dashToolsExpanded ? 'Hide trading tools' : 'Show trading tools' }}</strong>
            <small>{{ isAdvancedMode ? 'Orders, Trade, Autopilot, Allocation' : 'Orders and grids' }}</small>
          </span>
          <FontAwesomeIcon :icon="['fas', 'chevron-down']" class="tools-toggle-caret" aria-hidden="true" />
        </button>
      </section>

      <!-- Healthy order status lives on the tool tiles below; only warnings get a banner. A live Autopilot run always shows one, so it stays visible without opening the tools menu. -->
      <p v-if="activeWallet && limitOrderMonitor && limitOrderMonitor.tone !== 'ok'" class="limit-order-monitor" :class="`monitor-${limitOrderMonitor.tone}`" role="status">{{ limitOrderMonitor.text }}</p>
      <button v-if="activeWallet && autopilotBanner" type="button" class="limit-order-monitor autopilot-banner" :class="`monitor-${autopilotBanner.tone}`" :title="autopilotBanner.title" @click="openAutopilot"><AutopilotLogo :size="14" :engaged="autopilotBanner.tone === 'ok'" /><span class="autopilot-banner-text">{{ maskDecimals(autopilotBanner.text) }}</span></button>

      <!-- Advanced trading tools stay one tap away without dominating the wallet overview. -->
      <nav v-if="dashToolsExpanded" id="dashboard-trading-tools" class="dash-tools" aria-label="Trading tools">
        <button type="button" class="dash-tool" :title="limitOrderMonitor ? limitOrderMonitor.text : 'All orders & grids'" @click="openOrdersOverview">
          <span class="dash-tool-icon"><FontAwesomeIcon :icon="['fas', 'list-ul']" /><span v-if="ordersOverviewRunningCount" class="action-badge">{{ ordersOverviewRunningCount }}</span></span>
          <span class="dash-tool-label">Orders</span>
          <span class="dash-tool-sub" :class="dashboardTradingTone"><i v-if="dashboardTradingTone === 'live'" class="dash-dot"></i>{{ dashboardTradingSummary }}</span>
        </button>
        <button v-if="isAdvancedMode" type="button" class="dash-tool" title="Orders & grids: pick any token listed on Cauldron" @click="openOrdersPicker">
          <span class="dash-tool-icon"><FontAwesomeIcon :icon="['fas', 'chart-line']" /></span>
          <span class="dash-tool-label">Trade</span>
          <span class="dash-tool-sub">Any token</span>
        </button>
        <button v-if="isAdvancedMode" type="button" class="dash-tool dash-tool-autopilot" :class="{ 'is-live': dashAutopilot, 'is-warn': dashAutopilot?.warn }" :title="dashAutopilot ? dashAutopilot.title : 'Autopilot: Set the target. Autopilot does the rounds.'" @click="openAutopilot">
          <span class="dash-tool-icon"><AutopilotLogo :size="26" :engaged="!!dashAutopilot && !dashAutopilot.warn" /></span>
          <span class="dash-tool-label">Autopilot</span>
          <span class="dash-tool-sub" :class="dashAutopilot ? (dashAutopilot.positive ? 'positive' : 'negative') : ''">{{ dashAutopilot ? maskDecimals(dashAutopilot.gain) : 'Set up' }}</span>
          <span v-if="dashAutopilot" class="dash-tool-bar"><span :style="{ width: `${dashAutopilot.progress}%` }"></span></span>
        </button>
        <button v-if="isAdvancedMode" type="button" class="dash-tool" :disabled="assetItems.length === 0" title="Fund allocation" @click="openAllocationChartModal">
          <span class="dash-tool-icon"><FontAwesomeIcon :icon="['fas', 'chart-pie']" /></span>
          <span class="dash-tool-label">Allocation</span>
          <span class="dash-tool-sub">Chart</span>
        </button>
      </nav>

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
            Cauldron ({{ cauldron.positionCount.value }})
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
        @enable-minting="enableNftMintingFromViewer"
      />

      <div class="private-blur">
      <CauldronTab
        v-if="activeWallet && showCauldronTab && dashTab === 'cauldron'"
        :groups="cauldronGroups"
        :status="cauldron.status.value"
        :error-message="cauldron.errorMessage.value"
        :total-bch-text="cauldronTotalBchText"
        :total-usd-text="cauldronTotalUsdText"
        :position-count="cauldron.positionCount.value"
        :last-checked-at="cauldron.lastCheckedAt.value"
        :show-disclaimer="!cauldronDisclaimerSeen"
        :is-connected="!!cauldronSession"
        @open="openCauldron"
        @retry="scheduleCauldronRefresh({ force: true, immediate: true })"
        @refresh="scheduleCauldronRefresh({ force: true, immediate: true })"
        @copy="(address: string) => copyText(address, 'Pool address')"
        @withdraw="openCauldronWithdraw"
        @add-liquidity="(rowKey: string) => openCauldronDeposit('add', rowKey)"
        @create-pool="openCauldronDeposit('create')"
        @dismiss-disclaimer="dismissCauldronDisclaimer"
      />
      </div>

      <div v-if="tradingPaused" class="trading-paused-banner" role="status">
        <span><FontAwesomeIcon :icon="['fas', 'pause']" aria-hidden="true" /> Trading is paused</span>
        <button type="button" class="mini-btn trading-toggle-btn" aria-label="Resume trading" title="Resume trading" @click="toggleTradingPaused">
          <FontAwesomeIcon :icon="['fas', 'play']" aria-hidden="true" />
        </button>
      </div>

      <!-- Assets -->
      <section v-if="activeWallet && (dashTab === 'assets' || (!showCauldronTab && dashTab !== 'collectibles'))" class="assets" aria-label="Assets">
        <div class="assets-head">
          <span class="section-heading asset-heading">Your purse</span>
          <div class="assets-head-actions">
            <span v-if="assetDataIsStale" class="asset-refresh-age stale" role="status" title="Balance data is older than 90 seconds">Tap Manage to refresh</span>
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
            :class="{ 'has-chart': asset.kind === 'token' && asset.category }"
            :aria-label="`Open ${asset.displayName} details`"
            @click="openAssetScreen(asset)"
          >
            <span class="asset-logo" :class="{ 'is-pumping': isHeldTokenPumping(asset) }">
              <AssetIcon
                :uri="asset.iconUri"
                :alt="`${asset.displayName} icon`"
                :visible="isAssetIconVisible(asset)"
                @icon-error="onAssetIconError($event, asset.key, asset.iconUri)"
              />
            </span>
            <span class="asset-main">
              <span class="asset-name-row">
                <span class="asset-name">
                <FontAwesomeIcon v-if="asset.kind === 'token' && asset.category && isTokenCategoryFavorite(asset.category)" :icon="['fas', 'star']" class="asset-star" aria-label="Favorite" />
                {{ asset.displayName }}
                </span>
                <span v-if="asset.kind === 'token' && asset.symbol" class="asset-symbol">{{ tokenTicker(asset) }}</span>
              </span>
              <span v-if="assetLockInfoByKey[asset.key]" class="asset-sub asset-sub-locked" :title="assetLockInfoByKey[asset.key].title">
                <span class="asset-free">{{ assetLockInfoByKey[asset.key].freeText }}<span v-if="asset.kind === 'bch'"> BCH</span> free</span>
                <span class="asset-lock" :aria-label="assetLockInfoByKey[asset.key].title">
                  <FontAwesomeIcon :icon="['fas', 'lock']" />
                  <FontAwesomeIcon v-if="assetLockInfoByKey[asset.key].sources.includes('limit')" :icon="['fas', 'list-ul']" />
                  <FontAwesomeIcon v-if="assetLockInfoByKey[asset.key].sources.includes('grid')" :icon="['fas', 'chart-line']" />
                  <AutopilotLogo v-if="assetLockInfoByKey[asset.key].sources.includes('autopilot')" :size="11" />
                  {{ assetLockInfoByKey[asset.key].lockedText }}
                </span>
              </span>
              <span v-else class="asset-sub">
                {{ dashboardAssetAmountLabel(asset) }}
              </span>
            </span>
            <OrderRowSparkline
              v-if="asset.kind === 'token' && asset.category"
              class="asset-row-chart"
              :category="asset.category"
              :indexer-url="CAULDRON_INDEXER_URL"
              :label="asset.displayName"
            />
            <span class="asset-side">
              <span class="asset-value">{{ asset.usdValueText }}</span>
              <span v-if="asset.kind === 'bch' && bchChange24hText" class="asset-side-sub delta" :class="bchChange24hTone">{{ bchChange24hText }}</span>
              <span v-else-if="heldTokenChange(asset)" class="asset-side-sub delta" :class="heldTokenChange(asset)?.tone">{{ heldTokenChange(asset)?.text }}</span>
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
        <div class="token-logo-zone">
          <div v-if="detailAsset.kind === 'token' && detailAsset.category" class="token-market-backdrop">
            <OrderRowSparkline
              variant="hero"
              :category="detailAsset.category"
              :indexer-url="CAULDRON_INDEXER_URL"
              :label="detailAsset.displayName"
            />
          </div>
          <component
            :is="detailAsset.kind === 'token' && detailAsset.category && !isChipnet ? 'a' : 'span'"
            class="token-logo-link"
            v-bind="detailAsset.kind === 'token' && detailAsset.category && !isChipnet
              ? { href: `${CAULDRON_URL}/swap/${detailAsset.category}`, target: '_blank', rel: 'noopener noreferrer', title: 'View on Cauldron', 'aria-label': `View ${detailAsset.displayName} on Cauldron` }
              : {}"
          >
            <AssetIcon
              size="lg"
              :uri="detailAsset.iconUri"
              :alt="`${detailAsset.displayName} icon`"
              :visible="isAssetIconVisible(detailAsset)"
              @icon-error="onAssetIconError($event, detailAsset.key, detailAsset.iconUri)"
            />
          </component>
        </div>
        <div class="token-amount">{{ assetAmountLabel(detailAsset) }}</div>
        <div class="token-market-summary" aria-label="Market value">
          <div class="token-market-stat">
            <span>Price</span>
            <strong>{{ isChipnet ? 'Testnet' : detailAsset.cauldronPriceText }}</strong>
          </div>
          <div class="token-market-stat">
            <span>USD value</span>
            <strong data-private>{{ isChipnet ? 'No market value' : detailAsset.usdValueText }}</strong>
          </div>
        </div>
        <div
          class="locked-token-banner"
          v-if="detailAsset.kind === 'bch' ? lockedBchSats > 0n : lockedTokenAmountFor(detailAsset.category) > 0n"
        >
          <span class="locked-token-icon" aria-hidden="true">
            <FontAwesomeIcon :icon="['fas', 'lock']" />
          </span>
          <span class="locked-token-copy">
            <span class="locked-token-label">Locked in trading</span>
            <span class="locked-token-detail">Orders, grids &amp; Autopilot</span>
          </span>
          <strong class="locked-token-amount">
            {{ detailAsset.kind === 'bch'
              ? `${formatBchFromSats(lockedBchSats < bchBalance ? lockedBchSats : bchBalance)} ${bchTicker}`
              : `${formatTokenAmount(lockedTokenAmountFor(detailAsset.category), detailAsset.decimals ?? 0)}${detailAsset.symbol ? ` ${detailAsset.symbol}` : ''}` }}
          </strong>
        </div>
        <div
          class="locked-token-banner locked-token-banner-free"
          v-if="detailAsset.kind === 'bch' ? lockedBchSats > 0n : lockedTokenAmountFor(detailAsset.category) > 0n"
        >
          <span class="locked-token-icon" aria-hidden="true">
            <FontAwesomeIcon :icon="['fas', 'check']" />
          </span>
          <span class="locked-token-copy">
            <span class="locked-token-label">Spendable</span>
            <span class="locked-token-detail">Free to send or trade</span>
          </span>
          <strong class="locked-token-amount">
            {{ detailAsset.kind === 'bch'
              ? `${formatBchFromSats(unlockedBchSats)} ${bchTicker}`
              : `${formatTokenAmount(unlockedTokenAmount(detailAsset.fungibleAmount ?? 0n, detailAsset.category), detailAsset.decimals ?? 0)}${detailAsset.symbol ? ` ${detailAsset.symbol}` : ''}` }}
          </strong>
        </div>
        <div class="token-sub" v-if="detailAsset.kind === 'bch'">
          <span v-if="bchChange24hText && fiatBalance !== null" class="delta" :class="bchChange24hTone">{{ bchChange24hText }} 24h</span>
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
          v-if="detailAsset.kind === 'token' && !isChipnet"
          type="button"
          class="action-btn trade-grid-action"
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

      <div class="orders-controls">
        <div v-if="ordersOverviewWalletChips.length" class="orders-wallet-filter" role="tablist" aria-label="Filter by wallet">
          <button type="button" role="tab" class="orders-wallet-chip" :class="{ active: ordersOverviewWalletSelected === 'all' }" :aria-selected="ordersOverviewWalletSelected === 'all'" @click="ordersOverviewWalletFilter = 'all'">All wallets</button>
          <button v-for="chip in ordersOverviewWalletChips" :key="chip.name" type="button" role="tab" class="orders-wallet-chip" :class="{ active: ordersOverviewWalletSelected === chip.name }" :aria-selected="ordersOverviewWalletSelected === chip.name" @click="ordersOverviewWalletFilter = chip.name">
            {{ chip.name }}<span class="orders-wallet-chip-count">{{ chip.count }}</span><span v-if="chip.name === activeWalletName" class="orders-wallet-chip-now">open</span>
          </button>
        </div>

        <PriceDisplayBar :unit="orderPriceUnit" :decimals="orderPriceDecimals" @update:unit="setOrderPriceUnit" @update:decimals="setOrderPriceDecimals" />
        <button type="button" class="btn btn-ghost btn-block run-report-btn" @click="showRunReports = true">Run reports</button>
        <div v-if="ordersOverviewTab === 'running' && ordersOverviewStopAll.total > 0" class="orders-stop-all">
          <button type="button" class="btn btn-danger btn-block" @click="stopAllOrdersAndGrids"><FontAwesomeIcon :icon="['fas', 'stop']" /> Stop all{{ ordersOverviewWalletSelected !== 'all' ? ` in ${ordersOverviewWalletSelected}` : '' }} ({{ ordersOverviewStopAll.total }})</button>
        </div>
      </div>
      <HistoryClearBar v-if="ordersOverviewTab === 'history'" :cancelled="ordersOverviewHistoryCounts.cancelled" :finished="ordersOverviewHistoryCounts.finished" @clear="clearOverviewHistory" />

      <p v-if="!ordersOverviewItems.length && !(ordersOverviewTab === 'running' && ordersOverviewAutopilot)" class="trade-empty">
        <span><FontAwesomeIcon :icon="['fas', 'box-open']" /> {{ ordersOverviewTab === 'running' ? 'Nothing is running.' : 'No finished orders or grids yet.' }}</span>
        <button type="button" class="mini-btn" @click="openOrdersPicker">Create one</button>
      </p>

      <button v-if="ordersOverviewTab === 'running' && ordersOverviewAutopilot" type="button" class="autopilot-pinned" :class="{ warn: ordersOverviewAutopilot.attention }" @click="openAutopilot">
        <span class="autopilot-pinned-text"><strong>{{ ordersOverviewAutopilot.title }}</strong><span>{{ ordersOverviewAutopilot.detail }} · managed in Autopilot</span></span>
        <span class="autopilot-pinned-open">Open <FontAwesomeIcon :icon="['fas', 'chevron-right']" /></span>
      </button>

      <OrdersSummaryCard
        v-if="ordersOverviewTab === 'running' && ordersOverviewItems.length"
        v-bind="ordersOverviewSummary"
        :pnl="ordersOverviewGridPnl ? `${gridPnlSatsText(ordersOverviewGridPnl.totalSats)} ${gridPnlPercentText(ordersOverviewGridPnl.percent)}` : '—'"
        :tone="ordersOverviewGridPnl ? gridPnlTone(ordersOverviewGridPnl.totalSats) : ''"
      />

      <div v-if="ordersOverviewItems.length" class="orders-table orders-table-4" :class="{ 'has-actions': ordersOverviewTab === 'running' }" role="table" aria-label="Orders and grids">
        <div class="orders-row orders-head" role="row">
          <span class="orders-cols" role="presentation">
            <span role="columnheader">Token</span>
            <span role="columnheader">Price</span>
            <span role="columnheader">{{ ordersOverviewItems.some((i) => i.kind === 'order' && i.order.side === 'sell') ? 'Amount' : 'Invested' }}</span>
            <span role="columnheader">Status</span>
          </span>
          <span v-if="ordersOverviewTab === 'running'" class="orders-actions" role="presentation"></span>
        </div>
        <div v-for="item in ordersOverviewItems" :key="`${item.kind}-${item.id}`" class="orders-row" role="row" :title="ordersOverviewRowTitle(item)">
          <div class="orders-line" role="presentation">
            <button type="button" class="orders-cols orders-main" :aria-label="`Open ${ordersOverviewTokenLabel(item)} details`" @click="openOrdersOverviewDetail(item)">
              <span class="orders-cell" role="cell">
                <span class="orders-token">
                  <AssetIcon size="sm" :uri="orderIconUri(ordersOverviewCategory(item))" :alt="`${ordersOverviewTokenLabel(item)} icon`" :visible="isOrderIconVisible(ordersOverviewCategory(item))" @icon-error="onOrderIconError($event, ordersOverviewCategory(item))" />
                  <span class="orders-token-text">
                    <span class="orders-symbol-line">
                      <strong class="orders-l1">{{ ordersOverviewTokenLabel(item) }}</strong>
                      <VerifiedBadge compact :category="ordersOverviewCategory(item)" />
                    </span>
                    <span class="orders-kind" :class="item.kind === 'order' ? item.order.side : 'grid'">{{ item.kind === 'order' ? (item.order.side === 'buy' ? 'Buy' : 'Sell') : 'Grid' }}</span>
                    <span v-if="ordersOverviewShowWallet" class="orders-wallet" :class="{ 'is-background': ordersOverviewRunsInBackground(item) }" :title="ordersOverviewRunsInBackground(item) ? `Runs in the background with wallet ${ordersOverviewItemWallet(item)}` : `Wallet ${ordersOverviewItemWallet(item)}`">{{ ordersOverviewItemWallet(item) }}</span>
                  </span>
                </span>
              </span>
              <span class="orders-cell" role="cell">
                <span class="orders-l1 orders-price" :class="{ long: ordersOverviewPriceText(item).length > 10, xlong: ordersOverviewPriceText(item).length > 12 }">{{ ordersOverviewPriceText(item) }}</span>
                <span class="orders-l2 orders-price-sub">{{ item.kind === 'grid' ? ordersOverviewPriceSub(item).replace(/^to /, 'Grid ') : ordersOverviewPriceSub(item) }}</span>
              </span>
              <span class="orders-cell" role="cell">
                <span class="orders-l1">{{ ordersOverviewInvestedText(item) }}</span>
                <span class="orders-l2">{{ ordersOverviewInvestedSub(item) }}</span>
              </span>
              <span class="orders-cell" role="cell">
                <span class="orders-l1"><em class="cex-flag orders-flag" :class="`status-${item.kind === 'order' ? item.order.status : item.grid.status}`">{{ ordersOverviewStatusText(item) }}</em></span>
                <span class="orders-l2 orders-pnl" :class="ordersOverviewStatusTone(item)">
                  <span v-for="part in ordersOverviewStatusSub(item)" :key="part">{{ part }}</span>
                </span>
              </span>
            </button>
            <span v-if="ordersOverviewTab === 'running'" class="orders-actions" role="cell">
              <button v-if="ordersOverviewCanResume(item)" type="button" class="orders-icon-btn" :aria-label="`Resume ${ordersOverviewTokenLabel(item)}`" title="Resume" @click="ordersOverviewResume(item)"><FontAwesomeIcon :icon="['fas', 'play']" /></button>
              <button v-if="ordersOverviewCanCancel(item)" type="button" class="orders-icon-btn" :aria-label="`${item.kind === 'order' ? 'Cancel' : 'Stop'} ${ordersOverviewTokenLabel(item)}`" :title="item.kind === 'order' ? 'Cancel order' : 'Stop grid'" @click="ordersOverviewCancel(item)"><FontAwesomeIcon :icon="['fas', item.kind === 'order' ? 'xmark' : 'stop']" /></button>
            </span>
          </div>
          <div class="orders-row-chart">
            <OrderRowSparkline day-change :category="ordersOverviewCategory(item)" :indexer-url="CAULDRON_INDEXER_URL" :label="ordersOverviewTokenLabel(item)" />
          </div>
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
      <!-- Wallet -->
      <section class="card group-card" aria-label="Active wallet">
        <button type="button" class="setting-row" :disabled="!activeWalletName" @click="openWalletActionSheet(activeWalletName)">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'wallet']" /></span>
          <span class="setting-main">
            <span class="setting-title">{{ activeWalletName || 'No wallet selected' }}</span>
            <span class="setting-sub">{{ isChipnet ? 'Chipnet' : 'Mainnet' }} · {{ activeWalletType === 'hd' ? 'HD wallet' : 'Single address' }}</span>
          </span>
          <span class="setting-value">Manage</span>
          <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" />
        </button>
      </section>

      <section ref="backupSectionEl" class="card group-card" aria-label="Recovery phrase">
        <button
          type="button"
          class="setting-row"
          :disabled="!activeWallet"
          @click="openWalletManagerAction(activeWalletName, 'backup')"
        >
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'key']" /></span>
          <span class="setting-main">
            <span class="setting-title">Recovery backup</span>
            <span class="setting-sub">View this wallet’s recovery phrase securely</span>
          </span>
          <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" />
        </button>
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
        <div class="wc-state-card" :class="{ 'is-connected': dappConnectionCount > 0, 'is-warn': wcNeedsReview || wcHasOutOfSyncSession }">
          <span class="wc-state-icon"><FontAwesomeIcon :icon="['fas', wcNeedsReview || wcHasOutOfSyncSession ? 'triangle-exclamation' : 'plug']" /></span>
          <span class="wc-state-copy">
            <strong>{{ dappConnectionTitle }}</strong>
            <span>{{ activeWalletName }} · {{ isChipnet ? 'Chipnet' : 'Mainnet' }} · {{ activeWalletType === 'hd' ? 'HD wallet' : 'Single address' }}</span>
          </span>
          <button v-if="wcNeedsReview" type="button" class="btn btn-small" @click="wcReviewOpen = true">Review</button>
          <button v-else-if="dappConnectionCount === 0" type="button" class="btn btn-small btn-primary" @click="focusConnectInput()">Connect</button>
        </div>

        <details class="wc-details">
          <summary><FontAwesomeIcon :icon="['fas', 'chevron-down']" /> Connection details</summary>
          <div class="wc-address-block">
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
        </details>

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
          @paste="pasteDappUri('wizardconnect')"
          @help="showWizardHelp = true"
        >
          <p class="wc-approval-note">Connecting does not move funds. Every transaction requires your approval.</p>
          <DappBrowser :session-urls="[...wcSessionViews.map((s) => s.peerUrl), ...wizard.sessions.value.map((s) => s.dappUrl)]" @connect="onBrowseConnect" />
        </WizardConnectConnect>
        <p v-if="wizard.enabled.value && connectProtocol === 'wizardconnect' && activeWallet && !wizardWalletIsHd" class="notice notice-warn" role="alert">
          <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
          <span>WizardConnect requires an HD wallet. Use WalletConnect for this wallet, or switch to an HD wallet.</span>
        </p>
        <button v-if="wizard.enabled.value && connectProtocol === 'wizardconnect' && canConvertToHd" type="button" class="btn btn-ghost btn-block" :disabled="isConvertingToHd" @click="convertWalletToHd()">
          <FontAwesomeIcon :icon="['fas', isConvertingToHd ? 'rotate' : 'code-branch']" :class="{ 'icon-spin': isConvertingToHd }" />
          {{ isConvertingToHd ? 'Converting...' : 'Convert this wallet to HD' }}
        </button>

        <template v-if="connectProtocol === 'walletconnect' || !wizard.enabled.value">
        <details ref="wcManualEl" class="wc-pair wc-pair-walletconnect" :open="!!wcUri || undefined">
          <summary>Can't find your dApp? Connect manually ▾</summary>
          <p class="wc-connect-instruction">
            <FontAwesomeIcon :icon="['fas', 'plug']" aria-hidden="true" />
            <span>{{ cauldronConnectPrompt && !wizard.enabled.value ? 'In Cauldron, choose WalletConnect, copy the URI, then paste it here.' : 'Open the dApp, choose WalletConnect, and paste its connection URI here.' }}</span>
          </p>
          <label for="wc-uri-input" class="field-label">WalletConnect URI</label>
          <div class="wc-pair-row">
            <input id="wc-uri-input" v-model="wcUri" placeholder="Paste a dApp connection link" autocomplete="off" spellcheck="false" @keydown.enter.prevent="pairWalletConnect" />
            <button type="button" class="btn btn-ghost wc-paste-btn" @click="pasteDappUri('walletconnect')">Paste</button>
            <button type="button" class="btn btn-primary" :disabled="!activeWallet || !/^wc:/i.test(wcUri.trim())" @click="pairWalletConnect">Connect</button>
          </div>
          <p v-if="!activeWallet" class="hint">Select a wallet before pairing.</p>
          <p v-else class="wc-approval-note"><FontAwesomeIcon :icon="['fas', 'shield-halved']" aria-hidden="true" /> Connecting does not move funds. Every transaction requires your approval.</p>
        </details>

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

        <div v-if="wcRecentDapps.length > 0" class="wc-sessions wc-recent">
          <div class="wc-sessions-head">
            <span class="wc-sessions-title">Recent dApps</span>
            <span class="chip">{{ wcRecentDapps.length }}</span>
          </div>
          <ul class="session-list">
            <li v-for="dapp in wcRecentDapps" :key="`recent-${dapp.host}`" class="wc-recent-row">
              <span class="session-row wc-recent-top">
                <span class="dapp-avatar" aria-hidden="true">
                  <img v-if="dapp.icon" :src="dapp.icon" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                  <span v-else>{{ (dapp.name || '?').charAt(0).toUpperCase() }}</span>
                </span>
                <span class="session-main">
                  <span class="session-name">{{ dapp.name }}</span>
                  <span class="session-host">{{ dapp.host }} · {{ wcRecentWhenText(dapp.lastUsed) }}</span>
                </span>
                <span class="status-pill" :class="dapp.connected ? 'ok' : 'warn'">{{ dapp.connected ? 'Connected' : 'Not connected' }}</span>
              </span>
              <span class="wc-recent-actions">
                <label class="wc-recent-wallet">
                  <span class="wc-recent-label">Wallet</span>
                  <select class="wc-recent-select" :value="dapp.wallet || activeWalletName" :aria-label="`Wallet for ${dapp.name}`" @change="useWalletForDapp(dapp.host, ($event.target as HTMLSelectElement).value)">
                    <option v-for="name in walletNames" :key="name" :value="name">{{ name }}{{ name === activeWalletName ? ' (active)' : '' }}</option>
                  </select>
                </label>
                <a class="btn btn-ghost wc-recent-open" :href="dapp.url" target="_blank" rel="noopener noreferrer">Open</a>
              </span>
              <span v-if="!dapp.connected" class="wc-recent-hint">The connection ended. Open the dApp and connect again, from this wallet.</span>
            </li>
          </ul>
        </div>
      </section>

      </template>

      <template v-else>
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
            <span class="setting-sub">BCH-native dApp connections for HD wallets</span>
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
            <span class="setting-sub">Show detected Cauldron positions</span>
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
            <span class="setting-sub">Reveal mint controls for supported collectibles</span>
          </span>
          <label class="toggle" for="nft-minting-toggle">
            <input id="nft-minting-toggle" class="toggle-input" type="checkbox" role="switch" :checked="enableNftMinting" @change="onNftMintingToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Enable NFT minting</span>
          </label>
        </div>
        <div class="setting-row is-static">
          <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'arrow-right-arrow-left']" /></span>
          <span class="setting-main">
            <span class="setting-title">Guanaco swaps (beta)</span>
            <span class="setting-sub">Compare and swap through Guanaco pools. Experimental</span>
          </span>
          <label class="toggle" for="guanaco-swaps-toggle">
            <input id="guanaco-swaps-toggle" class="toggle-input" type="checkbox" role="switch" :checked="guanacoEnabled" @change="onGuanacoToggle" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Guanaco swaps (beta)</span>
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
            <span class="setting-sub">Check more address paths when scanning for funds</span>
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
        <InstallApp variant="row" />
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

    <div v-for="ask in tradingPrompts" :key="ask.id" class="card pad" role="alert">
      <strong>Check before trading</strong>
      <p class="hint">Purze was paused or away, so this plan may be outdated. This one will not trade until you answer, and its stop loss waits too.</p>
      <p class="hint hint-warn">{{ ask.text }}</p>
      <button type="button" class="btn" @click="continueTradingAfterBreak(ask.id)">Continue</button>
      <button v-if="ask.kind === 'grid'" type="button" class="btn btn-ghost" @click="recalculateGridAfterBreak(ask.id)">Recalculate from today’s price</button>
      <button v-else type="button" class="btn btn-ghost" @click="cancelOrderAfterBreak(ask.id)">Cancel order</button>
    </div>

    <div v-if="autopilotHoldPrompt" class="card pad" role="alert">
      <strong>Check before Autopilot continues</strong>
      <p class="hint">Stop loss and the loss cap wait for your answer.</p>
      <p class="hint hint-warn">{{ autopilotHoldPrompt.text }}</p>
      <button type="button" class="btn" :disabled="!autopilotHoldPrompt.ready" @click="continueAutopilotAfterBreak">Continue</button>
      <button v-if="autopilotHoldPrompt.buying" type="button" class="btn btn-ghost" @click="rescanAutopilotAfterBreak">Cancel buy and rescan</button>
    </div>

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

    <!-- Compact access to powerful wallet recovery and dApp tools -->
    <div v-if="activeOverlayScreen === 'wallet-tools'" class="sheet-overlay" @click.self="closeWalletTools">
      <div class="sheet wallet-tools-sheet" role="dialog" aria-modal="true" aria-label="Wallet tools">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Wallet tools</h2>
            <p class="sheet-sub">{{ activeWalletName }} · {{ isChipnet ? 'Chipnet' : 'Mainnet' }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close wallet tools" @click="closeWalletTools">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body">
          <button type="button" class="wallet-tool-row wallet-tool-primary" @click="openDappConnections">
            <span class="wallet-tool-icon"><FontAwesomeIcon :icon="['fas', 'plug']" /></span>
            <span class="wallet-tool-copy">
              <strong>{{ hasActiveWcSessions || wizardLive ? 'Manage dApp connections' : 'Connect a dApp' }}</strong>
              <span>WizardConnect for HD wallets, with WalletConnect compatibility</span>
            </span>
            <FontAwesomeIcon :icon="['fas', 'chevron-right']" />
          </button>
          <button v-if="!isChipnet" type="button" class="wallet-tool-row" @click="openDustCleanup">
            <span class="wallet-tool-icon"><FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" /></span>
            <span class="wallet-tool-copy">
              <strong>Clean up token dust</strong>
              <span>Burn worthless tokens to get their locked BCH back, or sell the ones with value</span>
            </span>
            <FontAwesomeIcon :icon="['fas', 'chevron-right']" />
          </button>
          <button type="button" class="wallet-tool-row" @click="closeWalletTools(); openQuickScanFunds()">
            <span class="wallet-tool-icon"><FontAwesomeIcon :icon="['fas', 'magnifying-glass']" /></span>
            <span class="wallet-tool-copy">
              <strong>Scan missing funds</strong>
              <span>Check derivation paths and reveal only useful results first</span>
            </span>
            <FontAwesomeIcon :icon="['fas', 'chevron-right']" />
          </button>
          <button type="button" class="wallet-tool-row" @click="closeWalletTools(); openWalletManagerAction(activeWalletName, 'derivation', 'paths')">
            <span class="wallet-tool-icon"><FontAwesomeIcon :icon="['fas', 'code-branch']" /></span>
            <span class="wallet-tool-copy">
              <strong>Derivation paths</strong>
              <span>Inspect paths, consolidate balances, and sweep individual paths</span>
            </span>
            <FontAwesomeIcon :icon="['fas', 'chevron-right']" />
          </button>
          <button type="button" class="wallet-tool-row" @click="closeWalletTools(); openWalletManagerAction(activeWalletName, 'backup')">
            <span class="wallet-tool-icon"><FontAwesomeIcon :icon="['fas', 'key']" /></span>
            <span class="wallet-tool-copy">
              <strong>Recovery backup</strong>
              <span>Reveal this wallet’s recovery phrase securely</span>
            </span>
            <FontAwesomeIcon :icon="['fas', 'chevron-right']" />
          </button>
          <button type="button" class="wallet-tool-row" @click="closeWalletTools(); openWalletActionSheet(activeWalletName)">
            <span class="wallet-tool-icon"><FontAwesomeIcon :icon="['fas', 'wallet']" /></span>
            <span class="wallet-tool-copy">
              <strong>Manage wallet</strong>
              <span>Rename, inspect addresses, or remove this device entry</span>
            </span>
            <FontAwesomeIcon :icon="['fas', 'chevron-right']" />
          </button>
        </div>
      </div>
    </div>

    <!-- Wallet list -->
    <div v-if="activeOverlayScreen === 'wallet-list'" class="sheet-overlay" @click.self="closeWalletListModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Wallets">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Wallets</h2>
            <p class="sheet-sub">Choose a wallet or open its details</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close wallet list" @click="closeWalletListModal">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div ref="walletScrollEl" class="sheet-body wallet-list-body">
          <p v-if="wallets.length === 0" class="hint">No wallets yet.</p>

          <div v-if="wallets.length > 0" class="total-strip">
            <div class="total-strip-copy">
              <span class="total-strip-label">{{ wallets.length }} wallet{{ wallets.length === 1 ? '' : 's' }} · combined</span>
              <span class="total-strip-amount">
                {{ walletBchText(walletsCombinedSats) }}
                <span v-if="!walletFiguresHidden && walletFiatValue(walletsCombinedSats) !== null" class="total-strip-fiat">~<NumberFlow :value="walletFiatValue(walletsCombinedSats)!" :format="fiatNumberFormat" /></span>
              </span>
              <span v-if="showCauldronTab && (cauldronAllWalletsSats > 0n || isLoadingWalletCauldron)" class="total-strip-split">
                <span>Available {{ walletBchText(grandTotalSats) }}</span>
                <span><FontAwesomeIcon :icon="['fas', 'coins']" /> In Cauldron {{ isLoadingWalletCauldron && cauldronAllWalletsSats === 0n ? 'checking...' : walletBchText(cauldronAllWalletsSats) }}</span>
              </span>
              <span v-if="walletTotalsWarning" class="total-strip-warning" role="status">{{ walletTotalsWarning }}</span>
            </div>
            <div class="total-strip-buttons">
              <button type="button" class="mini-btn" :aria-pressed="walletFiguresHidden" :aria-label="walletFiguresHidden ? 'Show balances' : 'Hide balances'" :title="walletFiguresHidden ? 'Show balances' : 'Hide balances'" @click="toggleWalletFiguresHidden">
                <FontAwesomeIcon :icon="['fas', walletFiguresHidden ? 'eye-slash' : 'eye']" />
              </button>
              <button type="button" class="mini-btn" :disabled="isLoadingWalletBalances" aria-label="Refresh wallet balances" title="Refresh wallet balances" @click="refreshWalletListFigures(true)">
                <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isLoadingWalletBalances || isLoadingWalletCauldron }" />
              </button>
            </div>
          </div>

          <div v-if="autopilotWalletInfo" class="ap-wallet-banner" :class="{ 'is-warn': autopilotWalletInfo.attention }" role="status">
            <FontAwesomeIcon :icon="['fas', 'bolt']" aria-hidden="true" />
            <span class="ap-wallet-banner-text">
              Autopilot {{ autopilotWalletInfo.attention ? 'needs attention' : autopilotWalletInfo.paused ? 'is paused' : 'is running' }} in <strong>{{ autopilotWalletInfo.name }}</strong>
            </span>
            <button v-if="autopilotWalletInfo.exists && !autopilotWalletInfo.isActive" type="button" class="btn btn-ghost ap-wallet-switch" :disabled="isSwitchingToAutopilotWallet" @click="switchToAutopilotWallet">Switch</button>
            <span v-else-if="autopilotWalletInfo.isActive" class="chip">Active</span>
          </div>

          <div v-if="wallets.length > 1" class="wallet-toolbar">
            <div class="wallet-toolbar-row">
              <input v-model="walletListQuery" type="search" class="wallet-search" placeholder="Search wallets" aria-label="Search wallets" autocomplete="off" />
              <UiSelect class="compact-select wallet-sort-select" aria-label="Sort wallets" :model-value="walletSortMode" :options="walletSortSelectOptions" @update:modelValue="onWalletSortModeChange" />
            </div>
            <div class="wallet-filters" role="group" aria-label="Filter wallets">
              <button v-for="f in walletListFilters" :key="f.id" type="button" class="chip" :class="{ 'chip-accent': walletListFilter === f.id }" :aria-pressed="walletListFilter === f.id" @click="walletListFilter = f.id">{{ f.label }}</button>
            </div>
          </div>

          <p v-if="wallets.length > 0 && visibleWalletRows.length === 0 && walletListView.empty.length === 0" class="hint">No wallets match. Try another name or filter.</p>

          <ul v-if="wallets.length > 0" ref="walletListEl" class="wallet-list" :style="walletWindow.style.value">
            <li v-for="{ item: { wallet }, index } in windowedWalletRows" :key="`modal-${wallet.name}`" :data-index="index" :ref="walletWindow.measure" class="wallet-item" :class="{ 'is-active': wallet.name === activeWalletName }">
              <button type="button" class="wallet-item-main" :aria-label="`Switch to ${wallet.name}`" @click="onActiveWalletChange(wallet.name)">
                <span class="wallet-item-identity">
                  <span class="wallet-item-name">
                    <span class="wallet-item-name-text">{{ wallet.name }}</span>
                    <FontAwesomeIcon v-if="pinnedWallets.includes(wallet.name)" :icon="['fas', 'star']" class="wallet-pin-mark" title="Pinned" />
                    <span v-if="wallet.name === activeWalletName" class="wallet-active-label">Active</span>
                  </span>
                  <span class="wallet-item-meta">
                    <span>{{ isChipnet ? 'Chipnet · ' : '' }}{{ wallet.type === 'hd' ? 'HD' : 'Single' }}</span>
                    <span v-if="showCauldronTab && getWalletCauldronEntry(wallet.name)?.sats" class="wallet-item-chip is-cauldron" title="In Cauldron pools">
                      <FontAwesomeIcon :icon="['fas', 'coins']" aria-hidden="true" /> {{ walletBchText(getWalletCauldronEntry(wallet.name)!.sats) }}
                    </span>
                    <span v-if="walletTradingHints[wallet.name]" class="wallet-item-chip is-trading">
                      <FontAwesomeIcon :icon="['fas', 'bolt']" aria-hidden="true" /> {{ walletTradingHints[wallet.name] }}
                    </span>
                    <span v-if="walletHasNfts(wallet.name)" class="wallet-item-chip is-nft" title="This wallet contains one or more NFTs">
                      <FontAwesomeIcon :icon="['fas', 'cube']" aria-hidden="true" /> NFTs
                    </span>
                  </span>
                </span>
                <span class="wallet-item-value">
                  <template v-if="!getWalletBalanceEntry(wallet.name).known">
                    <span v-if="getWalletBalanceEntry(wallet.name).error" class="wallet-item-balance is-muted">Unavailable</span>
                    <span v-else class="skeleton skeleton-balance" role="status" aria-label="Loading balance"></span>
                    <span v-if="getWalletBalanceEntry(wallet.name).error" class="wallet-item-fiat">&nbsp;</span>
                    <span v-else class="skeleton skeleton-fiat" aria-hidden="true"></span>
                  </template>
                  <template v-else>
                    <span class="wallet-item-balance" :class="{ 'is-stale': getWalletBalanceEntry(wallet.name).loading }" :title="walletBchText(getWalletBalanceEntry(wallet.name).sats)">{{ walletBchText(getWalletBalanceEntry(wallet.name).sats) }}</span>
                    <span class="wallet-item-fiat">{{ getWalletBalanceEntry(wallet.name).error ? 'Not updated' : walletFiatText(getWalletBalanceEntry(wallet.name).sats) || '\u00a0' }}</span>
                  </template>
                </span>
              </button>
              <button type="button" class="mini-btn wallet-item-menu" :aria-label="`More options for ${wallet.name}`" title="Wallet options" @click="closeWalletListModal(); openWalletActionSheet(wallet.name)">
                <FontAwesomeIcon :icon="['fas', 'ellipsis-vertical']" />
              </button>
            </li>
          </ul>

          <button v-if="walletListView.empty.length > 0" type="button" class="btn btn-ghost btn-block" :aria-expanded="showEmptyWallets" @click="showEmptyWallets = !showEmptyWallets">
            {{ showEmptyWallets ? 'Hide' : 'Show' }} {{ walletListView.empty.length }} empty wallet{{ walletListView.empty.length === 1 ? '' : 's' }}
          </button>
        </div>

        <div class="wallet-sheet-actions">
          <div class="wallet-sheet-secondary-actions">
            <button v-if="wallets.length > 1" type="button" class="btn btn-ghost" @click="openWalletTransfer()">
              <FontAwesomeIcon :icon="['fas', 'arrow-right-arrow-left']" /> Transfer
            </button>
            <button type="button" class="btn btn-ghost" @click="closeWalletListModal(); openCreateImportModal('import')">
              <FontAwesomeIcon :icon="['fas', 'cloud-arrow-down']" /> Import wallet
            </button>
          </div>
          <button type="button" class="btn btn-primary btn-block" @click="closeWalletListModal(); openCreateImportModal('create')">
            <FontAwesomeIcon :icon="['fas', 'plus']" /> Add wallet
          </button>
        </div>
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
              <button v-if="notificationCount > 0" type="button" class="mini-btn notif-read-all" aria-label="Mark all notifications as read" title="Mark all as read" @click="markAllNotificationsRead">
                <FontAwesomeIcon :icon="['fas', 'check']" aria-hidden="true" />
              </button>
            </div>

            <p v-if="filteredNotificationEvents.length === 0" class="hint notif-empty">
              {{ hasEnabledNotificationTypes ? 'No notifications.' : 'All notification types are turned off.' }}
            </p>

            <div v-else class="notif-groups">
              <section v-for="group in notificationGroups" :key="group.key" class="notif-group" :aria-label="group.label">
                <h3 class="notif-group-label">{{ group.label }}</h3>
                <ul class="notif-list">
                  <li v-for="item in group.items" :key="item.id">
                    <button type="button" class="notif-item" :class="[{ 'is-unread': !item.read }, `is-${notificationTone(item)}`]" :title="item.message" @click="handleNotificationClick(item)">
                      <span class="notif-avatar" aria-hidden="true"><FontAwesomeIcon :icon="['fas', item.icon]" /></span>
                      <span class="notif-content">
                        <span class="notif-heading">
                          <span class="notif-title">{{ item.label }}</span>
                          <span class="notif-meta">{{ formatNotificationTime(item.createdAt) }}</span>
                        </span>
                        <span class="notif-message">{{ item.message }}</span>
                      </span>
                      <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="notif-chevron" aria-hidden="true" />
                      <span v-if="!item.read" class="notif-dot" aria-hidden="true"></span>
                    </button>
                  </li>
                </ul>
              </section>
              <button v-if="displayedNotifications.length < filteredNotificationEvents.length" type="button" class="btn btn-ghost btn-block notif-load-more" @click="notificationVisibleCount += notificationPageSize">
                Show {{ Math.min(notificationPageSize, filteredNotificationEvents.length - displayedNotifications.length) }} more
              </button>
            </div>
          </template>

          <template v-else>
            <p class="hint">Choose which alerts appear in the bell list.</p>
            <div v-for="item in allNotificationItems" :key="`notif-setting-${item.id}`" class="setting-row is-static">
              <span class="setting-icon"><FontAwesomeIcon :icon="['fas', item.icon]" /></span>
              <span class="setting-main">
                <span class="setting-title">{{ item.label }}</span>
                <span class="setting-sub">{{ notificationDescription(item) }}</span>
              </span>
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

    <AutopilotHistorySheet v-if="showAutopilotHistory" :reports="runReports" :bch-rate="bchUsdRate === null || isChipnet ? null : bchUsdRate * usdToFiatRate" :current-input="autopilotInput" :can-apply="!autopilotRun" @close="showAutopilotHistory = false" @delete="deleteReport" @apply="applyAutopilotAiSettings" />
    <RunReportSheet v-if="showRunReports" :reports="runReports" @close="showRunReports = false" @delete="deleteReport" />
    <FundAdjustSheet
      v-if="fundSheet"
      :key="`fund-${fundSheet.kind}-${fundSheet.id}-${fundSheet.direction}`"
      :direction="fundSheet.direction"
      :title="fundSheet.title"
      :subtitle="fundSheet.subtitle"
      :wallet-name="fundSheet.walletName"
      :ticker="bchTicker"
      :loading="fundSheet.loading"
      :load-error="fundSheet.loadError"
      :available-sats="fundSheet.availableSats"
      :bch-usd-rate="bchUsdRate"
      :applying="fundSheet.applying"
      :apply-error="fundSheet.applyError"
      :preview="previewFundSheet"
      :note="fundSheetNote"
      @close="closeFundSheet"
      @retry="retryFundSheet"
      @submit="submitFundSheet"
    />

    <CauldronDepositSheet
      v-if="cauldronDeposit"
      :key="`cauldron-deposit-${cauldronDeposit.mode}-${cauldronDeposit.position?.txid ?? 'new'}`"
      :mode="cauldronDeposit.mode"
      :title="cauldronDeposit.title"
      :subtitle="cauldronDeposit.subtitle"
      :wallet-name="activeWalletName"
      :fixed-token-id="cauldronDeposit.position?.tokenId ?? ''"
      :tokens="cauldronDepositTokens"
      :applying="cauldronDeposit.applying"
      :apply-error="cauldronDeposit.error"
      :progress-text="cauldronDeposit.progress"
      :result-tx-id="cauldronDeposit.txId"
      :result-text="cauldronDeposit.resultText"
      :view="cauldronDepositView"
      @close="closeCauldronDeposit"
      @submit="submitCauldronDeposit"
      @token="loadCauldronDepositMarket"
    />

    <CauldronWithdrawSheet
      v-if="cauldronWithdraw"
      :key="`cauldron-withdraw-${cauldronWithdraw.position.txid}-${cauldronWithdraw.position.vout}`"
      :title="cauldronWithdraw.title"
      :subtitle="cauldronWithdraw.subtitle"
      :wallet-name="activeWalletName"
      :applying="cauldronWithdraw.applying"
      :apply-error="cauldronWithdraw.error"
      :result-tx-id="cauldronWithdraw.txId"
      :result-text="cauldronWithdraw.resultText"
      :preview="previewCauldronWithdraw"
      :fees-view="cauldronFeesView"
      @close="closeCauldronWithdraw"
      @submit="submitCauldronWithdraw"
      @submit-fees="submitCauldronWithdraw(1n, 'fees')"
    />

    <WalletTransferSheet
      v-if="activeOverlayScreen === 'wallet-transfer'"
      :key="`transfer-${walletTransferFrom}`"
      :wallets="wallets"
      :initial-from="walletTransferFrom"
      :bch-ticker="bchTicker"
      :load-holdings="transferLoadHoldings"
      :resolve-address="transferResolveAddress"
      :transfer="transferExecute"
      :tx-url="(txid: string) => explorerTxUrl(explorerId, customExplorer, txid)"
      @close="closeWalletTransfer"
      @done="onWalletTransferDone"
    />

    <!-- Orders & grids: pick any Cauldron token -->
    <SwapSheet
      v-if="activeOverlayScreen === 'swap' && swapWallet"
      :key="`swap-${activeWalletName}`"
      :wallet="swapWallet"
      :wallet-address="walletAddress"
      :bch-balance-sats="unlockedBchSats"
      :locked-bch-sats="swapLockedBchSats"
      :guanaco-enabled="guanacoSwapsEnabled"
      :bch-usd-rate="bchUsdRate"
      :tokens="swapTokens"
      :initial-category="swapInitialCategory"
      :indexer-url="CAULDRON_INDEXER_URL"
      :resolve-token="resolveSwapToken"
      :load-token-meta="fetchTokenName"
      :token-icon="(category: string) => (isOrderIconVisible(category) ? orderIconUri(category) : undefined)"
      :token-icon-error="onOrderIconError"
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
            <div class="picker-hint-row">
              <p class="picker-chip-hint">{{ ordersPickerActiveFilter.hint }}</p>
              <button v-if="ordersPickerFilter === 'reco' || ordersPickerFilter === 'movers7d'" type="button" class="picker-refresh" :disabled="isLoadingOrdersPickerReco || isLoadingOrdersPickerWeek" :aria-label="`Refresh ${ordersPickerActiveFilter.label}`" @click="refreshOrdersPickerFilter">
                <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isLoadingOrdersPickerReco || isLoadingOrdersPickerWeek }" /> Refresh
              </button>
            </div>
            <p v-if="ordersPickerError" class="hint" role="alert">
              {{ ordersPickerError }}
              <button type="button" class="link-btn" @click="loadOrdersPickerTokens">Retry</button>
            </p>
            <p v-else-if="ordersPickerFilterRows.length === 0" class="hint" role="status">{{ ordersPickerFilterEmptyText }}</p>
            <ul v-else class="manage-list">
              <li v-for="(asset, rowIndex) in ordersPickerFilterRows" :key="`picker-${ordersPickerFilter}-${asset.key}`" class="manage-row">
                <button type="button" class="manage-row-main" :disabled="!!ordersPickerPreparing" :aria-label="`${ordersPickerFilterPrefersGrid ? 'Start a grid for' : 'Orders and grids for'} ${asset.displayName}`" @click="selectOrdersPickerToken(asset, ordersPickerFilterPrefersGrid)">
                  <AssetIcon :uri="asset.iconUri" :alt="`${asset.displayName} icon`" :visible="isAssetIconVisible(asset)" @icon-error="onAssetIconError($event, asset.key, asset.iconUri)" />
                  <span class="asset-main">
                    <span class="asset-name">
                      <span v-if="ordersPickerFilter === 'reco'" class="picker-rank">#{{ rowIndex + 1 }}</span>{{ asset.displayName }}
                      <span v-if="ordersPickerFilter === 'reco' && ordersPickerRecoFor(asset.category)" class="picker-score" :class="`is-${ordersPickerRecoTone(ordersPickerRecoFor(asset.category)!.score)}`" :title="`Score ${ordersPickerRecoFor(asset.category)!.score} out of 100`">{{ ordersPickerRecoFor(asset.category)!.score }}</span>
                    </span>
                    <span class="asset-sub" :class="{ 'picker-reco-sub': ordersPickerFilter === 'reco' }">{{ ordersPickerRowSub(asset) }}</span>
                    <span v-if="ordersPickerTvlText(asset.category)" class="asset-sub">{{ ordersPickerTvlText(asset.category) }}</span>
                    <span v-if="ordersPickerFilter === 'reco' && ordersPickerRecoFor(asset.category)?.cautions.length" class="asset-sub picker-caution"><FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" /> {{ ordersPickerRecoFor(asset.category)?.cautions[0] }}</span>
                    <span v-if="ordersPickerRunningWalletsText(asset.category)" class="asset-sub picker-running-wallets"><FontAwesomeIcon :icon="['fas', 'bolt']" /> {{ ordersPickerRunningWalletsText(asset.category) }}</span>
                  </span>
                  <span v-if="ordersPickerPriceText(asset.category)" class="asset-side">
                    <span class="asset-amount">{{ ordersPickerPriceText(asset.category) }}</span>
                    <span v-if="ordersPickerChange(asset.category)" class="asset-side-sub delta" :class="ordersPickerChange(asset.category)?.tone">{{ ordersPickerChange(asset.category)?.text }}</span>
                  </span>
                  <span v-if="ordersPickerRunningCount(asset.category)" class="action-badge" :aria-label="`${ordersPickerRunningCount(asset.category)} running`">{{ ordersPickerRunningCount(asset.category) }}</span>
                </button>
              </li>
            </ul>
            <p v-if="ordersPickerFilter === 'reco' && ordersPickerFilterRows.length" class="hint">Based only on pool depth and the last 24 hours. A good score does not mean the price will go up, and grids can still lose money. Check the token before you trade.</p>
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
                    <span v-if="ordersPickerRunningWalletsText(asset.category)" class="asset-sub picker-running-wallets"><FontAwesomeIcon :icon="['fas', 'bolt']" /> {{ ordersPickerRunningWalletsText(asset.category) }}</span>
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
                  <span v-if="ordersPickerRunningWalletsText(asset.category)" class="asset-sub picker-running-wallets"><FontAwesomeIcon :icon="['fas', 'bolt']" /> {{ ordersPickerRunningWalletsText(asset.category) }}</span>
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
    <div v-if="activeOverlayScreen === 'autopilot'" class="sheet-overlay" @click.self="closeAutopilot">
      <div class="sheet ap-sheet" role="dialog" aria-modal="true" aria-label="Purze Autopilot">
        <div class="sheet-head">
          <div class="ap-head">
            <AutopilotLogo :size="32" :engaged="autopilotView?.status === 'running'" />
            <div class="ap-head-text">
              <h2 class="sheet-title">Purze Autopilot</h2>
              <span class="ap-pill ap-status" :class="autopilotView ? [`is-${autopilotView.tone}`, `is-${autopilotView.status}`] : 'is-standby'" :title="autopilotView ? autopilotView.message : undefined">
                <span class="ap-status-dot" aria-hidden="true"></span>
                <template v-if="!autopilotView">AUTOPILOT: STANDBY</template>
                <template v-else-if="autopilotView.paused">AUTOPILOT: PAUSED</template>
                <template v-else-if="autopilotView.status === 'running'">AUTOPILOT: ENGAGED</template>
                <template v-else-if="autopilotView.status === 'stopping'">AUTOPILOT: STOPPING</template>
                <template v-else-if="autopilotView.status === 'attention'">AUTOPILOT: NEEDS ATTENTION</template>
                <template v-else-if="autopilotView.status === 'completed'">AUTOPILOT: GOAL REACHED</template>
                <template v-else>AUTOPILOT: STANDBY</template>
              </span>
              <p class="sheet-sub">Experimental: automatic buy and sell rounds until your target</p>
            </div>
          </div>
          <button type="button" class="sheet-close" aria-label="Close Autopilot" @click="closeAutopilot">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="sheet-body">
          <div v-if="autopilotView && autopilotWalletMissing" class="ap-wallet-line is-away ap-wallet-missing" role="alert">
            <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" aria-hidden="true" />
            <span class="ap-wallet-text">
              Autopilot is set to wallet “{{ autopilotView.walletName }}”, which no longer exists here (it may have been renamed).
              <template v-if="!autopilotWalletSuggestion">Pick the wallet it was started in:</template>
            </span>
            <button v-if="autopilotWalletSuggestion" type="button" class="btn btn-primary ap-wallet-switch" @click="repointAutopilotWallet(autopilotWalletSuggestion)">Use “{{ autopilotWalletSuggestion }}”</button>
            <select v-else class="wc-recent-select ap-wallet-pick" aria-label="Wallet Autopilot should run in" @change="repointAutopilotWallet(($event.target as HTMLSelectElement).value)">
              <option value="" selected disabled>Choose wallet</option>
              <option v-for="name in walletNames" :key="name" :value="name">{{ name }}</option>
            </select>
          </div>
          <div v-else-if="autopilotView && autopilotView.walletName" class="ap-wallet-line" :class="{ 'is-away': autopilotWalletInfo && !autopilotWalletInfo.isActive }">
            <FontAwesomeIcon :icon="['fas', 'wallet']" aria-hidden="true" />
            <span class="ap-wallet-text">
              Wallet: <strong>{{ autopilotView.walletName }}</strong>
              <template v-if="autopilotView.walletName === activeWalletName"> · active now</template>
              <template v-else> · not the active wallet</template>
            </span>
            <button v-if="autopilotWalletInfo && autopilotWalletInfo.exists && !autopilotWalletInfo.isActive" type="button" class="btn btn-ghost ap-wallet-switch" :disabled="isSwitchingToAutopilotWallet" @click="switchToAutopilotWallet">Switch to it</button>
          </div>
          <section v-if="autopilotView" class="autopilot-panel ap-dash" :class="`is-${autopilotView.tone}`" aria-label="Autopilot status" aria-live="polite">
            <!-- Hero: the part made for screenshots. No wallet name on purpose. -->
            <div class="ap-hero">
              <div class="ap-hero-top">
                <span class="ap-brand ap-round-label" :title="autopilotView.message">
                  <template v-if="autopilotView.live">ROUND {{ autopilotView.roundNumber ?? autopilotView.rounds + 1 }}</template>
                  <template v-else>ROUNDS DONE: {{ autopilotView.rounds }}</template>
                </span>
                <span class="ap-hero-tools">
                  <button type="button" class="ap-round-btn" aria-label="Autopilot history" title="Autopilot history and AI review" @click="showAutopilotHistory = true"><FontAwesomeIcon :icon="['fas', 'clock-rotate-left']" /></button>
                  <button type="button" class="ap-round-btn" aria-label="Share summary" title="Share a short summary (no wallet details)" @click="shareAutopilotSummary"><FontAwesomeIcon :icon="['fas', 'share-nodes']" /></button>
                  <button type="button" class="ap-round-btn" :aria-label="autopilotAllOpen ? 'Collapse all sections' : 'Expand all sections'" :title="autopilotAllOpen ? 'Collapse all sections' : 'Expand all sections'" @click="setAllAutopilotSections(!autopilotAllOpen)">
                    <FontAwesomeIcon :icon="['fas', autopilotAllOpen ? 'chevron-up' : 'chevron-down']" />
                  </button>
                </span>
              </div>
              <div class="ap-hero-gain" title="Your total gain so far, including the token currently held">
                <span class="ap-hero-label">Gain so far <span v-if="autopilotView.gainUsdText" class="ap-hero-usd">· {{ autopilotView.gainUsdText }}</span></span>
                <strong :class="autopilotView.gainText.startsWith('-') ? 'negative' : 'positive'">{{ autopilotView.gainApproximate ? '≈ ' : '' }}{{ autopilotView.gainText }} <small>BCH</small></strong>
              </div>
              <div class="ap-goal" title="How close you are to your target gain">
                <div class="ap-goal-row">
                  <span class="ap-target">TARGET: +{{ autopilotView.goalText }} BCH</span>
                  <strong>{{ autopilotView.progressText }}</strong>
                </div>
                <div class="autopilot-progress ap-goal-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(autopilotView.progress)" aria-label="Progress to your target gain">
                  <span :style="{ width: `${autopilotView.progress}%` }"></span>
                </div>
              </div>
              <div class="ap-chips">
                <span class="ap-chip" title="The amount of BCH currently reserved for this strategy"><span class="ap-chip-main"><FontAwesomeIcon :icon="['fas', 'sack-dollar']" /><b>{{ autopilotView.reservedCashText }}</b></span><small>Reserved BCH</small></span>
                <span class="ap-chip" title="Finished buy and sell rounds"><span class="ap-chip-main"><FontAwesomeIcon :icon="['fas', 'repeat']" /><b>{{ autopilotView.rounds }}</b></span><small>Rounds</small></span>
                <span class="ap-chip" title="Rounds that ended in profit"><span class="ap-chip-main"><FontAwesomeIcon :icon="['fas', 'trophy']" /><b>{{ autopilotView.winsText }}</b></span><small>Wins</small></span>
                <span class="ap-chip" title="How long this run has been going"><span class="ap-chip-main"><FontAwesomeIcon :icon="['fas', 'stopwatch']" /><b>{{ autopilotView.runningFor }}</b></span><small>Running</small></span>
              </div>
            </div>

            <!-- Steps -->
            <ol class="ap-steps" aria-label="What Autopilot is doing">
              <li :class="{ active: autopilotView.step === 0 }" title="Looking for the best token to trade"><FontAwesomeIcon :icon="['fas', 'magnifying-glass-chart']" /><span>Find</span></li>
              <li :class="{ active: autopilotView.step === 1, done: autopilotView.step > 1 }" title="Buying the token it picked"><FontAwesomeIcon :icon="['fas', 'arrow-down']" /><span>Buy</span></li>
              <li :class="{ active: autopilotView.step === 2 }" title="Waiting to sell at a profit"><FontAwesomeIcon :icon="['fas', 'arrow-up']" /><span>Sell</span></li>
            </ol>
            <p class="ap-message">{{ autopilotView.message }}</p>
            <p class="hint ap-note">{{ autopilotView.marketFreshness }} · {{ autopilotView.walletFreeBchText }} BCH outside strategy reservations.</p>
            <div v-if="autopilotWheel" class="ap-wheel">
              <span class="ap-wheel-text"><b>Take the wheel</b><small>Skip the wait once. Autopilot keeps running.</small></span>
              <button v-if="autopilotWheel.kind === 'scan'" type="button" class="btn btn-ghost ap-wheel-btn" :disabled="autopilotWheelBusy" @click="autopilotScanNow">
                <FontAwesomeIcon :icon="['fas', 'magnifying-glass-chart']" /> Scan now
              </button>
              <button v-else-if="autopilotWheel.kind === 'buy'" type="button" class="btn btn-primary ap-wheel-btn" :disabled="autopilotWheelBusy" @click="autopilotBuyNow">
                <FontAwesomeIcon :icon="['fas', 'arrow-down']" /> Buy {{ autopilotWheel.symbol }} now
              </button>
              <button v-else type="button" class="btn btn-primary ap-wheel-btn" :disabled="autopilotWheelBusy" @click="autopilotSellNow">
                <FontAwesomeIcon :icon="['fas', 'arrow-up']" /> Sell {{ autopilotWheel.symbol }} now
              </button>
            </div>
            <div v-if="autopilotView.recoveryRequired" class="ap-card is-warn">
              <div class="ap-card-body">
                <strong>Check <span v-if="autopilotView.walletName">{{ autopilotView.walletName }}</span><span v-else>your wallet</span> before continuing</strong>
                <p class="hint">Autopilot could not confirm whether its last transaction reached the network, so it has stopped trading to protect your funds. It will not retry on its own.</p>
                <ol class="ap-recovery-steps">
                  <li>Open that wallet's activity and look at the newest transactions.</li>
                  <li>Check whether you now hold the round's token or only BCH.</li>
                  <li>Then choose how to finish: keep any tokens and stop, or sell them back to BCH and stop.</li>
                </ol>
                <div class="ap-recovery-actions">
                  <button v-if="autopilotWalletInfo && autopilotWalletInfo.exists && !autopilotWalletInfo.isActive" type="button" class="btn btn-primary" :disabled="isSwitchingToAutopilotWallet" @click="switchToAutopilotWallet">Switch to {{ autopilotWalletInfo.name }}</button>
                  <button v-else type="button" class="btn btn-primary" @click="openActivitySheet">Open wallet activity</button>
                  <button type="button" class="btn btn-ghost" @click="autopilotEmergencyStop('keep')">Stop and keep tokens</button>
                  <button type="button" class="btn btn-ghost" @click="autopilotEmergencyStop('sell')">Sell to BCH and stop</button>
                </div>
              </div>
            </div>
            <div v-if="autopilotView.retained" class="ap-card">
              <div class="ap-card-body">
                <strong>Retained token position</strong>
                <p class="hint">{{ autopilotView.retained.amountText }} {{ autopilotView.retained.symbol }} was kept after stopping at {{ autopilotView.retained.stoppedAt }}. Cost: {{ autopilotView.retained.costText }} BCH plus {{ autopilotView.retained.feeText }} BCH recorded buy fees.</p>
                <p class="hint limit-order-error">Final P/L is unknown until this token position is sold.</p>
              </div>
            </div>

            <AutopilotMarketPanel
              v-if="autopilotView.live && autopilotView.roundCard && autopilotView.roundCard.ladder"
              :category="autopilotView.roundCard.category"
              :indexer-url="CAULDRON_INDEXER_URL"
              :entry="autopilotView.roundCard.ladder.entryNum"
              :target="autopilotView.roundCard.ladder.targetNum"
              :stop="autopilotView.roundCard.ladder.stopNum"
              :market="autopilotView.roundCard.ladder.marketNum"
              :format="formatAutopilotChartPrice"
              :change-text="autopilotView.roundCard.unrealizedPercent"
              :tone="autopilotView.roundCard.unrealizedTone"
            />

            <!-- Between rounds -->
            <div v-if="autopilotView.ongoing" class="ap-card">
              <button type="button" class="ap-card-head" :aria-expanded="autopilotOpen.ongoing" @click="toggleAutopilotSection('ongoing')">
                <span class="ap-card-title"><FontAwesomeIcon :icon="['fas', autopilotView.ongoing.scanning ? 'rotate' : 'hourglass-half']" :class="{ 'asset-refresh-spin': autopilotView.ongoing.scanning }" /> {{ autopilotView.ongoing.stage }}</span>
                <FontAwesomeIcon :icon="['fas', autopilotOpen.ongoing ? 'chevron-up' : 'chevron-down']" class="ap-caret" />
              </button>
              <div v-if="autopilotOpen.ongoing" class="ap-card-body">
                <div v-if="autopilotView.ongoing.funnel.length" class="ap-funnel">
                  <span v-for="item in autopilotView.ongoing.funnel" :key="item.label" class="ap-funnel-item" :title="item.label"><FontAwesomeIcon :icon="['fas', item.icon]" /><b>{{ item.value }}</b><small>{{ item.label }}</small></span>
                </div>
                <p v-for="line in autopilotView.ongoing.lines" :key="line" class="hint">{{ line }}</p>
                <p v-if="autopilotView.ongoing.last" class="hint">{{ autopilotView.ongoing.last }}</p>
                <template v-if="autopilotView.ongoing.skipped.length">
                  <p class="ap-sub"><FontAwesomeIcon :icon="['fas', 'ban']" /> Taking a break from</p>
                  <ul class="ap-token-list">
                    <li v-for="item in autopilotView.ongoing.skipped" :key="item.key" :title="`Skipped for ${item.left}`">
                      <AssetIcon :uri="item.iconUri" :alt="`${item.label} logo`" :visible="autopilotIconVisible(item.iconUri)" size="sm" @icon-error="onAutopilotIconError(item.iconUri)" />
                      <strong>{{ item.label }}</strong><small>back in {{ item.left }}</small>
                    </li>
                  </ul>
                </template>
              </div>
            </div>

            <!-- Current round -->
            <div v-if="autopilotView.roundCard" class="ap-card">
              <button type="button" class="ap-card-head" :aria-expanded="autopilotOpen.round" @click="toggleAutopilotSection('round')">
                <span class="ap-card-title">
                  <AssetIcon :uri="autopilotView.roundCard.iconUri" :alt="`${autopilotView.roundCard.symbol} logo`" :visible="autopilotIconVisible(autopilotView.roundCard.iconUri)" size="sm" @icon-error="onAutopilotIconError(autopilotView.roundCard.iconUri)" />
                  {{ autopilotView.roundCard.symbol }}
                  <span class="ap-tag">{{ autopilotView.roundCard.phaseText }}</span>
                </span>
                <span class="ap-card-side" :class="autopilotView.roundCard.unrealizedTone" :title="'Open profit or loss on the token you hold, before fees'">{{ autopilotView.roundCard.unrealizedPercent }}</span>
                <FontAwesomeIcon :icon="['fas', autopilotOpen.round ? 'chevron-up' : 'chevron-down']" class="ap-caret" />
              </button>
              <div v-if="autopilotOpen.round" class="ap-card-body">
                <div v-if="autopilotView.roundCard.ladder" class="ap-ladder" title="Where the price is now, between the exit price and your sell target">
                  <div class="ap-ladder-bar" :class="autopilotView.roundCard.unrealizedTone" :style="{ '--entry': `${autopilotView.roundCard.ladder.entryPct}%`, '--fill-left': `${autopilotView.roundCard.ladder.fillLeftPct}%`, '--fill-width': `${autopilotView.roundCard.ladder.fillWidthPct}%`, '--now': `${autopilotView.roundCard.ladder.marketPct ?? autopilotView.roundCard.ladder.entryPct}%` }">
                    <div class="ap-ladder-track">
                      <span class="ap-ladder-fill"></span>
                      <span class="ap-ladder-tick" title="Your entry price"></span>
                    </div>
                    <template v-if="autopilotView.roundCard.ladder.marketPct !== null">
                      <span class="ap-ladder-now-label">Now {{ autopilotView.roundCard.ladder.marketText }}</span>
                      <span class="ap-ladder-now"></span>
                    </template>
                  </div>
                  <div class="ap-ladder-labels">
                    <span class="stop" title="If the price falls here, Autopilot sells to limit the loss"><FontAwesomeIcon :icon="['fas', 'arrow-trend-down']" /> {{ autopilotView.roundCard.ladder.stopText }}</span>
                    <span class="goal" title="Autopilot sells when the price reaches this"><FontAwesomeIcon :icon="['fas', 'bullseye']" /> {{ autopilotView.roundCard.ladder.targetText }}</span>
                  </div>
                </div>
                <div class="ap-tiles">
                  <div title="BCH spent on this token"><small><FontAwesomeIcon :icon="['fas', 'coins']" /> Invested</small><b>{{ autopilotView.roundCard.invested }}</b></div>
                  <div title="How many tokens you hold in this round"><small><FontAwesomeIcon :icon="['fas', 'box-open']" /> Holding</small><b>{{ autopilotView.roundCard.holding }}</b></div>
                  <div title="Open profit or loss, before fees"><small><FontAwesomeIcon :icon="['fas', 'chart-line']" /> Profit / loss</small><b :class="autopilotView.roundCard.unrealizedTone">{{ autopilotView.roundCard.unrealizedText }}</b></div>
                  <div title="Autopilot closes the round if this runs out"><small><FontAwesomeIcon :icon="['fas', 'hourglass-half']" /> {{ autopilotView.roundCard.timeLabel }}</small><b>{{ autopilotView.roundCard.timeLeft }}</b><span class="autopilot-progress ap-time-bar"><span :style="{ width: `${autopilotView.roundCard.timePct}%` }"></span></span></div>
                </div>
              </div>
            </div>

            <!-- Orders -->
            <div v-if="autopilotOrders.length" class="ap-card">
              <button type="button" class="ap-card-head" :aria-expanded="autopilotOpen.orders" @click="toggleAutopilotSection('orders')">
                <span class="ap-card-title"><FontAwesomeIcon :icon="['fas', 'list-ul']" /> Orders <span class="ap-count">{{ autopilotOrders.length }}</span></span>
                <span class="ap-card-side muted">View only</span>
                <FontAwesomeIcon :icon="['fas', autopilotOpen.orders ? 'chevron-up' : 'chevron-down']" class="ap-caret" />
              </button>
              <div v-if="autopilotOpen.orders" class="ap-card-body">
                <div class="cex-list">
                  <div v-for="order in autopilotOrders" :key="order.id" class="cex-item">
                    <button type="button" class="cex-row" :aria-expanded="isLimitOrderExpanded(order)" @click="toggleLimitOrderRow(order)">
                      <AssetIcon :uri="orderIconUri(order.category)" :alt="`${order.symbol ?? order.displayName} logo`" :visible="autopilotIconVisible(orderIconUri(order.category))" size="sm" @icon-error="onAutopilotIconError(orderIconUri(order.category))" />
                      <span class="cex-side" :class="order.side"><FontAwesomeIcon :icon="['fas', order.side === 'buy' ? 'arrow-down' : 'arrow-up']" /> {{ order.side === 'buy' ? 'Buy' : 'Sell' }}</span>
                      <span class="cex-main"><span class="cex-text">{{ formatCompactTokenAmount(BigInt(order.amountRaw), order.decimals) }}{{ order.symbol ? ` ${order.symbol}` : '' }}</span><em v-if="order.status !== 'filled'" class="cex-flag" :class="`status-${order.status}`">{{ order.status }}</em></span>
                      <span class="cex-time">{{ formatCompactTradeTime(order.updatedAt ?? order.createdAt) }}</span>
                    </button>
                    <div v-if="isLimitOrderExpanded(order)" class="cex-detail-wrap">
                      <dl class="cex-detail">
                        <dt>Limit price</dt><dd>{{ formatLimitPriceDetail(order.limitPriceBch) }}</dd>
                        <dt>Status</dt><dd>{{ order.status }}</dd>
                        <dt>Created</dt><dd>{{ formatAutoSpotGridTradeTime(order.createdAt) }}</dd>
                        <template v-if="order.message"><dt>Note</dt><dd>{{ order.message }}</dd></template>
                        <dt>Transaction</dt><dd><TxList :txids="order.transactionIds" :tx-url="explorerTx" :pending="['active', 'executing'].includes(order.status)" /></dd>
                      </dl>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Finished rounds -->
            <div v-if="autopilotView.recent.length > 0" class="ap-card">
              <button type="button" class="ap-card-head" :aria-expanded="autopilotOpen.rounds" @click="toggleAutopilotSection('rounds')">
                <span class="ap-card-title"><FontAwesomeIcon :icon="['fas', 'clock-rotate-left']" /> Finished rounds <span class="ap-count">{{ autopilotView.recent.length }}</span></span>
                <FontAwesomeIcon :icon="['fas', autopilotOpen.rounds ? 'chevron-up' : 'chevron-down']" class="ap-caret" />
              </button>
              <div v-if="autopilotOpen.rounds" class="ap-card-body">
                <ul class="ap-rounds">
                  <li v-for="round in (autopilotShowAllRounds ? autopilotView.recent : autopilotView.recent.slice(0, 5))" :key="round.key">
                    <AssetIcon :uri="round.iconUri" :alt="`${round.symbol} logo`" :visible="autopilotIconVisible(round.iconUri)" size="sm" @icon-error="onAutopilotIconError(round.iconUri)" />
                    <span class="ap-round-main"><strong>{{ round.symbol }}</strong><small><FontAwesomeIcon :icon="['fas', round.outcomeIcon]" /> {{ round.outcome }} · {{ round.endedText }}</small></span>
                    <span class="ap-round-profit" :class="round.tone" :title="round.cost">{{ round.profit }} <small>BCH</small></span>
                  </li>
                </ul>
                <button v-if="autopilotView.recent.length > 5" type="button" class="link-btn" @click="autopilotShowAllRounds = !autopilotShowAllRounds">{{ autopilotShowAllRounds ? 'Show fewer rounds' : `Show all ${autopilotView.recent.length} rounds` }}</button>
                <p class="hint">Profit includes actual recorded miner fees for each completed order; legacy fills fall back to the original estimate.</p>
              </div>
            </div>

            <!-- Safety -->
            <div class="ap-card">
              <button type="button" class="ap-card-head" :aria-expanded="autopilotOpen.limits" @click="toggleAutopilotSection('limits')">
                <span class="ap-card-title"><FontAwesomeIcon :icon="['fas', 'shield-halved']" /> Safety limits</span>
                <FontAwesomeIcon :icon="['fas', autopilotOpen.limits ? 'chevron-up' : 'chevron-down']" class="ap-caret" />
              </button>
              <div v-if="autopilotOpen.limits" class="ap-card-body">
                <ul class="ap-limits">
                  <li v-for="limit in autopilotView.limits" :key="limit"><FontAwesomeIcon :icon="['fas', 'circle-check']" /><span>{{ limit }}</span></li>
                </ul>
                <p class="hint">Started {{ autopilotView.startedText }} · wallet “{{ autopilotView.walletName }}”</p>
                <template v-if="autopilotView.canEdit">
                  <template v-if="autopilotRun?.status === 'running'">
                    <button type="button" class="btn btn-ghost btn-block" @click="editAutopilotFunds(1)">Add funds</button>
                    <button type="button" class="btn btn-ghost btn-block" @click="editAutopilotFunds(-1)">Withdraw unused</button>
                  </template>
                  <button v-if="!autopilotEdit" type="button" class="btn btn-ghost btn-block" @click="openAutopilotEdit">
                    <FontAwesomeIcon :icon="['fas', 'gear']" /> {{ autopilotView.status === 'completed' ? 'Extend this run' : 'Edit settings' }}
                  </button>
                  <div v-else class="autopilot-edit" aria-label="Edit Autopilot settings">
                    <p class="hint">Changes apply without restarting. The fund ({{ autopilotView.fundText }} BCH) stays as it is.</p>
                    <div class="autopilot-grid">
                      <div class="field">
                        <label for="autopilot-edit-target">
                          Target
                          <span class="autopilot-unit" role="group" aria-label="Target type">
                            <button type="button" :class="{ active: autopilotEdit.targetKind === 'percent' }" @click.prevent="autopilotEdit.targetKind = 'percent'">%</button>
                            <button type="button" :class="{ active: autopilotEdit.targetKind === 'bch' }" @click.prevent="autopilotEdit.targetKind = 'bch'">BCH</button>
                          </span>
                        </label>
                        <input id="autopilot-edit-target" v-model="autopilotEdit.targetValue" inputmode="decimal" autocomplete="off" />
                      </div>
                      <div class="field">
                        <label for="autopilot-edit-max-loss">Total loss cap (%)</label>
                        <input id="autopilot-edit-max-loss" v-model="autopilotEdit.maxLossPercent" inputmode="decimal" autocomplete="off" />
                      </div>
                      <div class="field">
                        <label for="autopilot-edit-round-gain">Profit / round (%)</label>
                        <input id="autopilot-edit-round-gain" v-model="autopilotEdit.roundGainPercent" inputmode="decimal" autocomplete="off" />
                      </div>
                      <div class="field">
                        <label for="autopilot-edit-round-stop">Exit loss / round (%)</label>
                        <input id="autopilot-edit-round-stop" v-model="autopilotEdit.roundStopPercent" inputmode="decimal" autocomplete="off" />
                      </div>
                      <div class="field">
                        <label for="autopilot-edit-patience">Patience (hours)</label>
                        <input id="autopilot-edit-patience" v-model="autopilotEdit.patienceHours" inputmode="numeric" autocomplete="off" />
                      </div>
                      <div class="field">
                        <label for="autopilot-edit-buy-timeout">Buy timeout (min)</label>
                        <input id="autopilot-edit-buy-timeout" v-model="autopilotEdit.buyTimeoutMinutes" inputmode="numeric" autocomplete="off" />
                      </div>
                      <div class="field">
                        <label for="autopilot-edit-min-tvl">Min. liquidity (BCH)</label>
                        <input id="autopilot-edit-min-tvl" v-model="autopilotEdit.minTvlBch" inputmode="decimal" autocomplete="off" />
                      </div>
                    </div>
                    <p class="hint">Exit loss, patience and buy timeout apply to the open round right away. Min. liquidity applies to the next scan. Profit per round applies to the next sell order; a sell that is already waiting keeps its price.</p>
                    <p v-if="autopilotEditParsed && !autopilotEditParsed.ok" class="hint limit-order-error" role="alert">{{ autopilotEditParsed.error }}</p>
                    <template v-else-if="autopilotEditParsed">
                      <p v-for="warning in autopilotEditParsed.warnings" :key="warning" class="hint">{{ warning }}</p>
                      <ul v-if="autopilotEditParsed.changes.length" class="autopilot-limits">
                        <li v-for="line in autopilotEditParsed.changes" :key="line">{{ line }}</li>
                      </ul>
                    </template>
                    <p v-if="autopilotEditError" class="hint limit-order-error" role="alert">{{ autopilotEditError }}</p>
                    <div class="autopilot-edit-actions">
                      <button type="button" class="btn btn-primary" :disabled="!autopilotEditParsed || !autopilotEditParsed.ok || autopilotEditParsed.changes.length === 0" @click="saveAutopilotEdit">{{ autopilotView.status === 'completed' ? 'Save and continue' : 'Save changes' }}</button>
                      <button type="button" class="btn btn-ghost" @click="cancelAutopilotEdit">Cancel</button>
                    </div>
                  </div>
                </template>
              </div>
            </div>

            <template v-if="autopilotView.live">
              <div class="autopilot-edit-actions">
                <button v-if="!autopilotView.paused" type="button" class="btn btn-ghost" @click="pauseAutopilot"><FontAwesomeIcon :icon="['fas', 'pause']" /> Pause</button>
                <button v-else type="button" class="btn btn-primary" @click="resumeAutopilot"><FontAwesomeIcon :icon="['fas', 'play']" /> Resume</button>
                <button v-if="!autopilotView.stopAfterRound" type="button" class="btn btn-ghost" @click="stopAutopilotAfterRound"><FontAwesomeIcon :icon="['fas', 'flag-checkered']" /> Stop after round</button>
              </div>
              <p v-if="autopilotView.stopAfterRound" class="hint">Stop requested: the current round will finish normally, then Autopilot will stop.</p>
              <button v-if="autopilotView.status !== 'stopping'" type="button" class="btn btn-danger btn-block" title="Cancels Autopilot's orders and sells any token it holds back to BCH" @click="autopilotEmergencyStop('sell')"><FontAwesomeIcon :icon="['fas', 'stop']" /> Emergency stop: cancel orders and sell to BCH</button>
              <button v-if="autopilotView.status !== 'stopping'" type="button" class="link-btn autopilot-keep-btn" title="Cancels orders but keeps any token you already hold" @click="autopilotEmergencyStop('keep')">Stop and keep any tokens instead</button>
              <p v-else class="hint">Stopping. Keep Purze open until it finishes.</p>
            </template>
            <button v-else type="button" class="btn btn-primary btn-block" @click="dismissAutopilotRun"><FontAwesomeIcon :icon="['fas', 'check']" /> Done. Set up a new run</button>
          </section>

          <template v-else>
          <p class="hint"><strong>Losses are possible.</strong> After one authorization, Autopilot buys, sells and re-picks tokens by itself until your target gain is reached. It only works while Purze is open and this wallet is unlocked. After a break of more than 3 minutes it asks before buying or selling at market; stop loss waits for your answer.</p>
          <button type="button" class="link-btn ap-history-link" @click="showAutopilotHistory = true"><FontAwesomeIcon :icon="['fas', 'clock-rotate-left']" /> History and AI review<template v-if="autopilotFinishedCount"> ({{ autopilotFinishedCount }})</template></button>

          <section v-if="autopilotTuning.length" class="ap-assist" aria-label="Suggestions from your past runs">
            <h3 class="section-heading">Tuned from your past runs</h3>
            <div v-for="tip in autopilotTuning" :key="tip.id" class="ap-assist-item">
              <p class="hint"><strong>{{ tip.title }}</strong> {{ tip.reason }}</p>
              <button type="button" class="btn btn-ghost" @click="applyAutopilotFix(tip)">Use this</button>
            </div>
          </section>

          <section class="autopilot-presets" aria-label="Suggested setups for this wallet">
            <div class="autopilot-presets-head">
              <h3 class="section-heading">Suggested setups</h3>
              <button type="button" class="link-btn" :aria-expanded="autopilotSpendOpen" @click="autopilotSpendOpen = !autopilotSpendOpen">{{ formatBchFromSats(autopilotUsableSats) }} BCH usable <FontAwesomeIcon :icon="['fas', autopilotSpendOpen ? 'chevron-up' : 'chevron-down']" /></button>
            </div>
            <div v-if="autopilotSpendOpen && autopilotSpendable" class="ap-spend" aria-label="Where this wallet's BCH is">
              <p class="hint">Wallet balance: {{ autopilotMoneyText(bchBalance) }}</p>
              <ul class="autopilot-limits">
                <li v-for="part in autopilotSpendable.parts" :key="part.key">{{ part.label }}: −{{ formatBchFromSats(part.sats) }} BCH</li>
                <li><strong>Usable now: {{ autopilotMoneyText(autopilotSpendable.usableSats) }}</strong></li>
              </ul>
              <div class="autopilot-progress" aria-hidden="true"><span :style="{ width: `${autopilotSpendable.usablePercent}%` }"></span></div>
              <p class="hint">Autopilot can only use BCH that no open order, grid or other run is holding. Cancel or finish those to free more.</p>
            </div>
            <p v-if="autopilotSuggestion.reason" class="hint">{{ autopilotSuggestion.reason }}</p>
            <template v-else>
              <div class="autopilot-preset-row" role="group" aria-label="Risk level">
                <button
                  v-for="preset in autopilotSuggestion.presets"
                  :key="preset.id"
                  type="button"
                  class="autopilot-preset-btn"
                  :class="[`is-${preset.id}`, { active: autopilotActivePresetId === preset.id }]"
                  :aria-pressed="autopilotActivePresetId === preset.id"
                  @click="applyAutopilotPreset(preset)"
                >
                  <strong>{{ preset.label }}</strong>
                  <span>{{ formatFixedDecimal(preset.fundSats, 8) }} BCH</span>
                </button>
              </div>
              <template v-for="preset in autopilotSuggestion.presets" :key="`preset-detail-${preset.id}`">
                <ul v-if="autopilotActivePresetId === preset.id" class="autopilot-limits autopilot-preset-detail">
                  <li>Aims for +{{ formatBchFromSats(preset.targetGainSats) }} BCH ({{ preset.input.targetValue }}% of the fund).</li>
                  <li>Stops and sells everything if the fund falls by {{ formatBchFromSats(preset.worstCaseLossSats) }} BCH ({{ preset.input.maxLossPercent }}%). A sale at market can slip past that.</li>
                  <li>A winning round nets about {{ formatBchFromSats(preset.roundNetGainSats) }} BCH after estimated fees.</li>
                  <li v-if="preset.gainRaisedForFees">Profit per round was raised to {{ preset.input.roundGainPercent }}% so miner fees do not eat the win on this fund.</li>
                </ul>
              </template>
              <p class="hint">
                <template v-if="autopilotActivePresetId">Loaded. You can still change any value below.</template>
                <template v-else>Tap a level to fill in every setting below. Your wallet's remaining BCH stays untouched for fees. Presets are suggestions, not promises: all of them can lose money.</template>
              </p>
            </template>
          </section>

          <div class="autopilot-grid">
            <div class="field">
              <label for="autopilot-fund">Fund (BCH) <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'fund' }" aria-label="About Fund" @click.prevent="toggleAutopilotHelp('fund')">i</button></label>
              <input id="autopilot-fund" v-model="autopilotInput.fundBch" inputmode="decimal" autocomplete="off" placeholder="e.g. 0.05" />
              <div v-if="autopilotFundChips.length" class="ap-chip-row" role="group" aria-label="Fund as a share of usable BCH">
                <button v-for="chip in autopilotFundChips" :key="chip.label" type="button" class="ap-mini-chip" @click="setAutopilotFundFromChip(chip.sats)">{{ chip.label }}</button>
              </div>
              <small v-if="autopilotFundShareText" class="hint">{{ autopilotFundShareText }}</small>
            </div>
            <div class="field">
              <label for="autopilot-min-tvl">Min. liquidity (BCH) <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'minTvl' }" aria-label="About Minimum liquidity" @click.prevent="toggleAutopilotHelp('minTvl')">i</button></label>
              <input id="autopilot-min-tvl" v-model="autopilotInput.minTvlBch" inputmode="decimal" autocomplete="off" />
            </div>
            <div class="field">
              <label for="autopilot-target">
                Target
                <span class="autopilot-unit" role="group" aria-label="Target type">
                  <button type="button" :class="{ active: autopilotInput.targetKind === 'percent' }" @click.prevent="autopilotInput.targetKind = 'percent'">%</button>
                  <button type="button" :class="{ active: autopilotInput.targetKind === 'bch' }" @click.prevent="autopilotInput.targetKind = 'bch'">BCH</button>
                </span>
                <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'target' }" aria-label="About Target gain" @click.prevent="toggleAutopilotHelp('target')">i</button>
              </label>
              <input id="autopilot-target" v-model="autopilotInput.targetValue" inputmode="decimal" autocomplete="off" />
            </div>
            <div class="field">
              <label for="autopilot-round-gain">Profit / round (%) <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'roundGain' }" aria-label="About Profit per round" @click.prevent="toggleAutopilotHelp('roundGain')">i</button></label>
              <input id="autopilot-round-gain" v-model="autopilotInput.roundGainPercent" inputmode="decimal" autocomplete="off" />
            </div>
          </div>
          <p v-if="autopilotInput.targetKind === 'bch' && autopilotParsed.ok" class="hint">That target is {{ formatFixedDecimal(autopilotParsed.settings.targetHundredths, 2) }}% of your fund.</p>

          <h3 class="section-heading autopilot-subheading">Safety limits</h3>
          <div class="autopilot-grid">
            <div class="field">
              <label for="autopilot-round-stop">Exit loss / round (%) <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'roundStop' }" aria-label="About Exit loss per round" @click.prevent="toggleAutopilotHelp('roundStop')">i</button></label>
              <input id="autopilot-round-stop" v-model="autopilotInput.roundStopPercent" inputmode="decimal" autocomplete="off" />
            </div>
            <div class="field">
              <label for="autopilot-patience">Patience (hours) <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'patience' }" aria-label="About Patience limit" @click.prevent="toggleAutopilotHelp('patience')">i</button></label>
              <input id="autopilot-patience" v-model="autopilotInput.patienceHours" inputmode="numeric" autocomplete="off" />
            </div>
            <div class="field">
              <label for="autopilot-buy-timeout">Buy timeout (min) <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'buyTimeout' }" aria-label="About Buy timeout" @click.prevent="toggleAutopilotHelp('buyTimeout')">i</button></label>
              <input id="autopilot-buy-timeout" v-model="autopilotInput.buyTimeoutMinutes" inputmode="numeric" autocomplete="off" />
            </div>
            <div class="field">
              <label for="autopilot-max-loss">Total loss cap (%) <button type="button" class="autopilot-info" :class="{ active: autopilotHelpKey === 'maxLoss' }" aria-label="About Total loss cap" @click.prevent="toggleAutopilotHelp('maxLoss')">i</button></label>
              <input id="autopilot-max-loss" v-model="autopilotInput.maxLossPercent" inputmode="decimal" autocomplete="off" />
            </div>
          </div>
          <p v-if="autopilotHelpKey" class="autopilot-help" role="note">{{ AUTOPILOT_HELP[autopilotHelpKey] }}</p>

          <p v-if="autopilotSettingsError" class="hint limit-order-error" role="alert">{{ autopilotSettingsError }}</p>
          <template v-if="autopilotParsed.ok">
            <p v-for="warning in autopilotParsed.warnings" :key="warning" class="hint">{{ warning }}</p>
          </template>

          <section v-if="autopilotParsed.ok && autopilotPlan" class="ap-assist" aria-label="What to expect with these settings">
            <h3 class="section-heading">What to expect</h3>
            <ul class="autopilot-limits">
              <li>A winning round keeps about {{ autopilotMoneyText(autopilotPlan.netWinSats > 0n ? autopilotPlan.netWinSats : 0n) }} after miner fees.</li>
              <li>A round closed at its exit loss costs about {{ autopilotMoneyText(autopilotPlan.netLossSats) }}.</li>
              <li>Worst case before the total loss cap stops everything: {{ autopilotMoneyText(autopilotPlan.worstCaseLossSats) }}.</li>
            </ul>
            <div v-for="finding in autopilotAssist" :key="finding.id" class="ap-assist-item" :class="`is-${finding.severity}`">
              <p class="hint">{{ finding.text }}</p>
              <button v-if="finding.fixLabel" type="button" class="btn btn-ghost" @click="applyAutopilotFix(finding)">{{ finding.fixLabel }}</button>
            </div>
            <p class="hint">Estimates from your numbers, not predictions. Price impact assumes half the pool's TVL is BCH.</p>
          </section>

          <div v-if="autopilotParsed.ok" class="autopilot-summary" aria-label="What Autopilot will do">
            <h3 class="section-heading">What you are authorizing</h3>
            <ul class="autopilot-limits">
              <li>Trades automatically with up to {{ formatFixedDecimal(autopilotParsed.settings.fundSats, 8) }} BCH, until the fund has grown by {{ formatBchFromSats(targetGainSats(autopilotParsed.settings.fundSats, autopilotParsed.settings.targetHundredths)) }} BCH ({{ formatFixedDecimal(autopilotParsed.settings.targetHundredths, 2) }}%).</li>
              <li>Each round sells {{ formatFixedDecimal(autopilotParsed.settings.roundGainBps, 2) }}% above its buy, and is closed at market at -{{ formatFixedDecimal(autopilotParsed.settings.roundStopBps, 2) }}% or after {{ Math.round(autopilotParsed.settings.patienceMs / 3600000) }} h.</li>
              <li>Stops and sells everything if the fund falls to {{ formatBchFromSats(lossCapFloorSats(autopilotParsed.settings.fundSats, autopilotParsed.settings.maxLossHundredths)) }} BCH.</li>
              <li>Emergency stop is always on the Autopilot screen and cancels everything.</li>
            </ul>
          </div>
          <label class="limit-order-consent">
            <input v-model="autopilotConsent" type="checkbox" />
            <span>I authorize Autopilot to place buy and sell orders automatically within these limits, without asking again. I understand I can lose money.</span>
          </label>
          <button type="button" class="btn btn-primary btn-block ap-cta" :disabled="autopilotStarting || isLoadingOrdersPicker || !autopilotParsed.ok || !autopilotConsent || autopilotSelectable.length === 0" @click="startAutopilot">
            {{ autopilotStarting ? 'Engaging…' : 'Engage Autopilot' }}
          </button>
          <p class="hint">This list is a preview of currently eligible tokens, not a guaranteed next trade. Before every round, Autopilot re-scans prices and liquidity, checks conflicting strategies, evaluates price history and supply share, and can reject any previewed token. Untick a token to never use it.</p>
          <p v-if="autopilotError" class="hint limit-order-error" role="alert">{{ autopilotError }}</p>

          <h3 class="section-heading">Tokens</h3>
          <div class="autopilot-toolbar">
            <input v-model="ordersPickerQuery" type="search" class="autopilot-search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Find a token: name, symbol or ID" aria-label="Find a token" @input="onOrdersPickerInput" />
            <button type="button" class="link-btn" :disabled="isLoadingOrdersPicker" @click="rescanAutopilot">Rescan</button>
          </div>
          <p class="hint" role="status">
            <template v-if="isLoadingOrdersPicker">Scanning Cauldron tokens…</template>
            <template v-else>
              {{ autopilotRows.length }} of {{ autopilotCandidates.length }} scanned tokens meet your {{ formatFixedDecimal(autopilotMinTvlSats, 8) }} BCH minimum liquidity.
              <template v-if="autopilotPendingMarket > 0"> Pricing {{ autopilotPendingMarket }} more…</template>
              <template v-else-if="autopilotShareChecking > 0"> Checking supply…</template>
            </template>
          </p>
          <p v-if="ordersPickerError" class="hint limit-order-error" role="alert">{{ ordersPickerError }}</p>
          <template v-for="group in autopilotRowGroups" :key="group.id">
            <template v-if="group.rows.length > 0">
              <template v-if="group.id === 'below'">
                <h3 class="section-heading autopilot-subheading">Not usable ({{ group.rows.length }})</h3>
                <p class="hint">Below your minimum liquidity, or no live price, or the token's decimals could not be confirmed. Tick a token below your minimum to allow it anyway: its pool is thinner, so your trades move the price more and an exit can slip a lot. Ticks are forgotten when you close this screen. A token with no price or unconfirmed decimals cannot be used.</p>
              </template>
              <ul class="autopilot-list" :aria-label="group.id === 'below' ? 'Tokens below your minimum liquidity' : 'Tokens Autopilot may use'">
            <li v-for="row in group.rows" :key="`autopilot-${group.id}-${row.category}`" class="autopilot-token" :class="{ 'is-next': row.isNext, 'is-off': row.quiet || (group.id === 'below' ? !autopilotAllowedAnyway[row.category] : !row.included) }">
              <label class="autopilot-token-main">
                <input v-if="group.id === 'below'" type="checkbox" class="autopilot-check" :checked="!!autopilotAllowedAnyway[row.category]" :disabled="row.locked || row.quiet" :aria-label="`Allow Autopilot to use ${row.asset.displayName} even though its liquidity is below your minimum`" @change="toggleAutopilotBelowMin(row.category)" />
                <input v-else type="checkbox" class="autopilot-check" :checked="row.included" :disabled="row.quiet || row.locked" :aria-label="`Allow Autopilot to use ${row.asset.displayName}`" @change="toggleAutopilotToken(row.category)" />
                <AssetIcon :uri="row.asset.iconUri" :alt="`${row.asset.displayName} icon`" :visible="isAssetIconVisible(row.asset)" @icon-error="onAssetIconError($event, row.asset.key, row.asset.iconUri)" />
                <span class="autopilot-token-id">
                  <span class="autopilot-name">
                    <span class="autopilot-name-text">{{ row.asset.displayName }}</span>
                  </span>
                  <span class="autopilot-sub">
                    <span>{{ row.asset.symbol || `${row.category.slice(0, 8)}…` }}</span>
                    <span v-if="row.isNext" class="autopilot-badge" title="This candidate leads the lightweight preview. Runtime history and pool checks still decide the actual trade.">Preview candidate</span>
                    <span v-if="row.topMover" class="autopilot-badge" title="One of the biggest 24h movers, so people are buying and selling it">Top mover</span>
                    <span v-if="row.quiet" class="autopilot-badge autopilot-badge-muted" :title="`Moved under ${AUTOPILOT_MIN_24H_MOVE_PERCENT}% in 24h: little recent trading. Autopilot skips it for now.`">Quiet · skipped</span>
                    <span v-if="group.id === 'below' && row.belowMin" class="autopilot-badge autopilot-badge-warn">Below minimum</span>
                    <span v-if="row.allowedAnyway" class="autopilot-badge autopilot-badge-warn">Thin supply</span>
                    <span v-if="row.unverified" class="autopilot-badge autopilot-badge-muted" title="Not in the token registry. A registry entry is not a safety audit either way.">Unverified</span>
                    <span v-if="row.volatile" class="autopilot-badge autopilot-badge-muted" title="Moved more than 10% in 24h">Volatile</span>
                    <span v-if="row.shared && !row.belowMin" class="autopilot-badge autopilot-badge-muted" title="A grid or manual order also trades this token. Autopilot only sells what it bought itself.">Shared</span>
                  </span>
                </span>
                <span class="autopilot-token-stats">
                  <span v-if="row.priceText" class="autopilot-price">{{ row.priceText }}</span>
                  <span v-if="row.changeText" class="autopilot-change" :class="row.changeTone">
                    <FontAwesomeIcon v-if="row.changeTone" :icon="['fas', row.changeTone === 'positive' ? 'arrow-trend-up' : 'arrow-trend-down']" aria-hidden="true" />
                    {{ row.changeText }}
                  </span>
                </span>
              </label>
              <div class="autopilot-tvl-row">
                <span>Liquidity</span>
                <strong>{{ row.tvlText ?? '--' }}</strong>
                <span v-if="row.depthLabel" class="autopilot-depth" :class="`depth-${row.depthLevel}`" :title="`Pool liquidity compared with your minimum: ${row.depthLabel}. Thin pools move a lot when you trade.`">
                  <span class="autopilot-depth-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                  {{ row.depthLabel }}
                </span>
                <span v-if="row.shareText" class="autopilot-share">{{ row.shareText }}</span>
              </div>
              <p v-if="row.locked" class="hint autopilot-token-reason">Can't be used: {{ row.reasonText }}</p>
              <p v-else-if="row.shared" class="hint autopilot-token-reason">Also used by a grid or order. Autopilot only sells the tokens it buys itself and never touches the ones your grid holds.</p>
            </li>
              </ul>
            </template>
          </template>
          <p v-if="autopilotRows.length === 0 && !isLoadingOrdersPicker" class="hint">No scanned token meets your minimum liquidity and price checks yet. Lower the minimum liquidity, tick a token below, or tap Rescan.</p>

          <details v-if="autopilotWarnings.length > 0" class="autopilot-warnings" open>
            <summary>Warning list ({{ autopilotWarnings.length }})</summary>
            <p class="hint">These meet your minimum liquidity, but their pool holds under {{ AUTOPILOT_MIN_POOL_SUPPLY_SHARE_PERCENT }}% of the token's total supply. Most of the supply sits outside the pool, so holders can sell into it and the price can drop hard. Autopilot skips them unless you tick one. Ticks are forgotten when you close this screen.</p>
            <ul class="autopilot-skip-list">
              <li v-for="entry in autopilotWarnings" :key="`autopilot-warn-${entry.category}`">
                <label>
                  <input type="checkbox" :checked="!!autopilotAllowedAnyway[entry.category]" @change="toggleAutopilotAllowAnyway(entry.category)" />
                  <span><strong>{{ entry.name }}</strong><template v-if="entry.tvlText"> · TVL {{ entry.tvlText }}</template>: {{ entry.warningText }}</span>
                </label>
              </li>
            </ul>
          </details>

          </template>
        </div>
      </div>
    </div>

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

        <div ref="assetScrollEl" class="sheet-body asset-list-body">
          <div class="wallet-toolbar">
            <div class="wallet-toolbar-row">
              <input v-model="assetListQuery" type="search" class="wallet-search" placeholder="Search assets" aria-label="Search assets" autocomplete="off" />
              <UiSelect class="compact-select wallet-sort-select" aria-label="Sort assets" :model-value="dashboardAssetSort" :options="assetSortSelectOptions" @update:modelValue="onAssetSortChange" />
            </div>
            <div class="asset-toolbar-foot">
              <div class="wallet-filters" role="group" aria-label="Filter assets">
                <button type="button" class="chip" :class="{ 'chip-accent': assetListFilter === 'all' }" :aria-pressed="assetListFilter === 'all'" @click="assetListFilter = 'all'">All {{ assetItems.length }}</button>
                <button type="button" class="chip" :class="{ 'chip-accent': assetListFilter === 'favorites' }" :aria-pressed="assetListFilter === 'favorites'" @click="assetListFilter = 'favorites'"><FontAwesomeIcon :icon="['fas', 'star']" /> {{ favoriteAssetCount }}</button>
              </div>
              <button type="button" class="asset-refresh-link" :disabled="isRefreshingAssets" aria-label="Refresh assets" @click="refreshAssetsNow(true)">
                <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'asset-refresh-spin': isRefreshingAssets }" />
                {{ isRefreshingAssets ? 'Refreshing…' : assetRefreshAgeText || 'Refresh' }}
              </button>
            </div>
          </div>
          <p v-if="assetItems.length === 0" class="hint">No assets found.</p>
          <p v-else-if="filteredAssetItems.length === 0" class="hint">{{ assetListFilter === 'favorites' && !assetListQuery.trim() ? 'No favorites yet. Open ⋮ on a token to favorite it.' : 'No assets match your search.' }}</p>

          <ul v-else ref="assetListEl" class="manage-list" :style="assetWindow.style.value">
            <li v-for="{ item: asset, index } in windowedAssetRows" :key="`all-${asset.key}`" :data-index="index" :ref="assetWindow.measure" class="manage-row asset-row">
              <button type="button" class="manage-row-main" :aria-label="`Open ${asset.displayName} details`" @click="openAssetScreen(asset)">
                <AssetIcon :uri="asset.iconUri" :alt="`${asset.displayName} icon`" :visible="isAssetIconVisible(asset)" @icon-error="onAssetIconError($event, asset.key, asset.iconUri)" />
                <span class="asset-main">
                  <span class="asset-name">
                    <FontAwesomeIcon v-if="asset.kind === 'token' && asset.category && isTokenCategoryFavorite(asset.category)" :icon="['fas', 'star']" class="asset-star" aria-label="Favorite" />
                    {{ asset.displayName }}
                  </span>
                  <span class="asset-sub asset-sub-line">
                    <span class="asset-sub-amount">{{ assetAmountLabel(asset) }}</span>
                    <span v-if="assetLockInfoByKey[asset.key]" class="asset-lock" :title="assetLockInfoByKey[asset.key].title" :aria-label="assetLockInfoByKey[asset.key].title">
                      <FontAwesomeIcon :icon="['fas', 'lock']" />
                      <FontAwesomeIcon v-if="assetLockInfoByKey[asset.key].sources.includes('limit')" :icon="['fas', 'list-ul']" />
                      <FontAwesomeIcon v-if="assetLockInfoByKey[asset.key].sources.includes('grid')" :icon="['fas', 'chart-line']" />
                      <AutopilotLogo v-if="assetLockInfoByKey[asset.key].sources.includes('autopilot')" :size="11" />
                      {{ assetLockInfoByKey[asset.key].lockedText }}
                    </span>
                    <span v-if="asset.usdValueText" class="asset-sub-value">{{ asset.usdValueText }}</span>
                  </span>
                </span>
              </button>
              <div class="manage-row-actions">
                <button type="button" class="mini-btn" :disabled="!asset.canSend" :aria-label="`Send ${asset.displayName}`" @click="openSendAssetModal(asset)">
                  <FontAwesomeIcon :icon="['fas', 'paper-plane']" />
                </button>
                <button
                  v-if="asset.kind === 'token' && asset.category"
                  type="button"
                  class="mini-btn"
                  :class="{ 'is-on': expandedAssetKey === asset.key }"
                  :aria-expanded="expandedAssetKey === asset.key"
                  :aria-label="`More actions for ${asset.displayName}`"
                  @click="toggleAssetRowMenu(asset.key)"
                >
                  <FontAwesomeIcon :icon="['fas', 'ellipsis-vertical']" />
                </button>
              </div>
              <div v-if="expandedAssetKey === asset.key && asset.kind === 'token' && asset.category" class="asset-row-more">
                <button type="button" class="btn btn-ghost" :aria-pressed="isTokenCategoryFavorite(asset.category)" @click="toggleFavoriteToken(asset.category)">
                  <FontAwesomeIcon :icon="['fas', 'star']" /> {{ isTokenCategoryFavorite(asset.category) ? 'Unfavorite' : 'Favorite' }}
                </button>
                <button type="button" class="btn btn-ghost" @click="copyTokenId(asset.category)">
                  <FontAwesomeIcon :icon="['fas', copiedTokenId === asset.category ? 'check' : 'copy']" /> {{ copiedTokenId === asset.category ? 'Copied' : 'Copy ID' }}
                </button>
                <button type="button" class="btn btn-ghost" @click="expandedAssetKey = null; hideToken(asset.category)">
                  <FontAwesomeIcon :icon="['fas', 'eye-slash']" /> Hide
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
            <p class="sheet-sub">{{ isChipnet ? 'From tokenexplorer.cash' : 'From ToknCap' }}</p>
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
            allow="clipboard-write"
            title="Token explorer detail"
            referrerpolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          ></iframe>
          <p v-if="tokenDetailUrl" class="hint">
            If the detail doesn't load,
            <a :href="tokenDetailUrl" target="_blank" rel="noopener noreferrer">open it in a new tab</a>.
          </p>
          <p v-if="tokenDetailAsset?.category && !isChipnet" class="hint">
            No Cauldron market, or want supply details?
            <a class="cex-link" :href="`${TOKEN_EXPLORER_BASE_URL}${tokenDetailAsset.category}`" target="_blank" rel="noopener noreferrer">Open Token Explorer</a>
          </p>
        </div>
      </div>
    </div>

    <!-- Limit orders -->
    <div v-if="activeOverlayScreen === 'limit-order'" class="sheet-overlay sheet-overlay-high">
      <div class="sheet sheet-fixed trade-sheet" role="dialog" aria-modal="true" aria-label="Limit orders and Auto Spot Grids">
        <div class="sheet-head">
          <div class="sheet-head-main">
            <AssetIcon v-if="limitOrderAsset" size="sm" :uri="limitOrderAsset.iconUri" :alt="`${limitOrderAsset.displayName} icon`" :visible="isAssetIconVisible(limitOrderAsset)" @icon-error="onAssetIconError($event, limitOrderAsset.key, limitOrderAsset.iconUri)" />
            <div>
              <h2 class="sheet-title">Limit orders &amp; grids</h2>
              <p class="sheet-sub">{{ limitOrderAsset?.symbol ? `${limitOrderAsset.symbol} · ` : '' }}{{ limitOrderAsset?.displayName || 'CashToken' }} · {{ focusedTrade?.walletName || activeWalletName || 'Active wallet' }}</p>
            </div>
          </div>
          <button type="button" class="sheet-close" aria-label="Close limit orders and grids" @click="closeLimitOrder">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div class="trade-status-strip" title="Live Cauldron pool updates trigger checks immediately, with a 15-second fallback while this tab is open in the foreground.">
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
          <button type="button" role="tab" class="tab" :class="{ active: tradeSheetTab === 'create' }" :aria-selected="tradeSheetTab === 'create'" @click="tradeSheetTab = 'create'; focusedTradeId = null"><FontAwesomeIcon :icon="['fas', 'plus']" class="tab-icon" />Create</button>
          <button type="button" role="tab" class="tab" :class="{ active: tradeSheetTab === 'running' }" :aria-selected="tradeSheetTab === 'running'" @click="tradeSheetTab = 'running'; focusedTradeId = null"><FontAwesomeIcon :icon="['fas', 'bolt']" class="tab-icon" />Running<span v-if="tradeRunningCount" class="tab-count">{{ tradeRunningCount }}</span></button>
          <button type="button" role="tab" class="tab" :class="{ active: tradeSheetTab === 'history' }" :aria-selected="tradeSheetTab === 'history'" @click="tradeSheetTab = 'history'; focusedTradeId = null"><FontAwesomeIcon :icon="['fas', 'clock-rotate-left']" class="tab-icon" />History<span v-if="tradeHistoryCount" class="tab-count">{{ tradeHistoryCount }}</span></button>
        </div>

        <div class="sheet-body">
          <PriceDisplayBar v-if="tradeSheetTab !== 'create'" :unit="orderPriceUnit" :decimals="orderPriceDecimals" @update:unit="setOrderPriceUnit" @update:decimals="setOrderPriceDecimals" />
          <button v-if="focusedTrade && tradeSheetTab !== 'create'" type="button" class="trade-running-banner" @click="focusedTradeId = null">
            <span>Showing the one you opened</span>
            <span>Show all for this token <FontAwesomeIcon :icon="['fas', 'chevron-right']" /></span>
          </button>
          <HistoryClearBar v-if="tradeSheetTab === 'history' && !focusedTrade" :cancelled="tradeHistoryCounts.cancelled" :finished="tradeHistoryCounts.finished" @clear="clearSheetHistory" />
          <template v-if="tradeSheetTab === 'create'">
          <button v-if="tradeRunningCount" type="button" class="trade-running-banner" @click="tradeSheetTab = 'running'">
            <span><FontAwesomeIcon :icon="['fas', 'bolt']" /> {{ tradeRunningCount }} running on this token</span>
            <span>View <FontAwesomeIcon :icon="['fas', 'chevron-right']" /></span>
          </button>

          <details class="trade-help">
            <summary>Help: orders, grids, Autopilot and Pump ladder</summary>
            <h4>Before you start</h4>
            <p>Automatic trading runs only while Purze is open in the foreground and the wallet is unlocked. Keep some BCH free for miner fees.</p>
            <h4>After a pause or break</h4>
            <p>If Purze was paused, closed or in the background for more than 3 minutes, it asks before an outdated trade goes ahead. <b>Continue</b> trades on the current price. For a grid, <b>Recalculate from today’s price</b> skips the buy levels passed while away, and can still sell what it holds. While it waits for your answer, stop loss does not act.</p>
            <h4>Price impact</h4>
            <p>Your own trade moves the pool price. No trade goes through if its average price, pool fee included, is more than 5% worse than the pool price. Your limit still applies and is often stricter. Large trades may fill in parts.</p>
            <h4>Limit order</h4>
            <p>Buys at your price or lower, or sells at your price or higher. Anything unfilled keeps waiting until it can trade, is cancelled or expires.</p>
            <h4>Auto Spot Grid</h4>
            <p>Buys with up to half the investment at start (at most 2% above the price), then buys dips and sells rises. It does not buy back on the line it just sold on; it waits for a lower one. If the rest of the first buy stays priced out for 60 seconds, the grid starts with what it has. Take profit or stop loss sells everything and ends the grid. These exit sells follow the price down, so in a thin pool the total drop can exceed 5%.</p>
            <h4>Autopilot</h4>
            <p>Sizes each buy to the pool and skips tokens that can take less than 20% of the round’s budget. Its limits reduce risk but cannot remove it.</p>
            <h4>Pump ladder</h4>
            <ol>
              <li>Buy the token first, with a swap or a limit buy.</li>
              <li>Choose Limit order, then Sell. Enter the amount, or leave it blank for all free tokens.</li>
              <li>Confirm automatic execution and tap Pump ladder.</li>
            </ol>
            <p>It sells a quarter each at 1.5x, 2x and 3x the current price (not your buy price) and keeps the rest. There is no stop loss.</p>
            <h4>Small pools</h4>
            <p>High TVL trades more smoothly. With low TVL, use small amounts and fewer grid intervals. A price shown on screen may not be what you can sell for.</p>
          </details>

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
              <!-- 1. Style: one tap sets range, levels and exits -->
              <div class="field">
                <span class="field-label">Style</span>
                <div class="grid-presets" role="group" aria-label="Grid style">
                  <button
                    v-for="preset in AUTO_GRID_PRESETS"
                    :key="preset.id"
                    type="button"
                    class="grid-preset"
                    :class="{ active: activeAutoSpotGridPresetId === preset.id }"
                    :aria-pressed="activeAutoSpotGridPresetId === preset.id"
                    :disabled="limitOrderMarketPriceUsd === null"
                    @click="applyAutoSpotGridPreset(preset.id)"
                  >
                    <strong>{{ preset.label }}</strong>
                    <span>±{{ preset.rangePercent }}% · {{ preset.intervals }} levels</span>
                  </button>
                </div>
                <p class="hint">
                  <template v-if="activeAutoSpotGridPresetId">{{ autoSpotGridPreset(activeAutoSpotGridPresetId).blurb }}</template>
                  <template v-else>Custom settings (see Advanced).</template>
                  Examples, not advice.
                </p>
                <p v-if="autoSpotGridFeeWarning" class="hint hint-warn">{{ autoSpotGridFeeWarning }}</p>
              </div>

              <!-- 2. Amount -->
              <div class="field">
                <label for="auto-grid-investment">Amount to invest (USD)</label>
                <input
                  id="auto-grid-investment"
                  v-model="autoSpotGridInvestmentUsd"
                  inputmode="decimal"
                  autocomplete="off"
                  :placeholder="autoSpotGridAvailableUsdCents === null ? 'Your amount' : `Max $${formatFixedDecimal(autoSpotGridAvailableUsdCents, 2)}`"
                />
                <div class="auto-grid-investment-percentages" aria-label="Investment percentages of available BCH">
                  <button
                    v-for="percentage in [25, 50, 75, 100]"
                    :key="percentage"
                    type="button"
                    class="mini-btn"
                    :disabled="isLoadingAutoSpotGridAvailability"
                    @click="useAutoSpotGridInvestmentPercent(percentage)"
                  >{{ percentage === 100 ? 'Max' : `${percentage}%` }}</button>
                </div>
                <p v-if="isLoadingAutoSpotGridAvailability" class="hint">Checking spendable BCH…</p>
                <p v-else-if="autoSpotGridAvailabilityError" class="hint limit-order-error">{{ autoSpotGridAvailabilityError }}</p>
                <p v-else-if="autoSpotGridSpendableBchSats !== null" class="hint">
                  Available: {{ formatBchFromSats(autoSpotGridSpendableBchSats) }} BCH (≈ ${{ formatFixedDecimal(autoSpotGridAvailableUsdCents ?? 0n, 2) }}) after order reserves and a {{ formatBchFromSats(AUTO_GRID_INITIAL_FEE_BUFFER_SATS) }} BCH fee buffer.
                </p>
                <div v-if="autoSpotGridMinimum && (autoSpotGridMinimum.belowMinimum || autoSpotGridMinimum.shortSats > 0n)" class="auto-grid-minimum is-short" aria-live="polite">
                  <p class="hint">
                    <template v-if="autoSpotGridMinimum.shortSats > 0n">Not enough spendable BCH: about ${{ autoSpotGridMinimum.shortUsd }} short of the ${{ autoSpotGridMinimum.minimumUsd }} minimum for {{ autoSpotGridMinimum.quantity }} levels.</template>
                    <template v-else-if="autoSpotGridMinimum.maxIntervals < 2">Too small even for 2 levels on this token (minimum ${{ autoSpotGridMinimum.minimumUsd }}).</template>
                    <template v-else>Below the ${{ autoSpotGridMinimum.minimumUsd }} minimum for {{ autoSpotGridMinimum.quantity }} levels.</template>
                  </p>
                  <div class="auto-grid-minimum-actions">
                    <button type="button" class="btn btn-small" @click="useSuggestedAutoSpotGridInvestment">
                      <FontAwesomeIcon :icon="['fas', 'bolt']" /> Use ${{ autoSpotGridMinimum.suggestedUsd }}
                    </button>
                    <button v-if="autoSpotGridMinimum.belowMinimum && autoSpotGridMinimum.maxIntervals >= 2" type="button" class="btn btn-small btn-ghost" @click="useMaxAutoSpotGridIntervals">
                      Use {{ autoSpotGridMinimum.maxIntervals }} levels instead
                    </button>
                  </div>
                </div>
              </div>

              <!-- 3. What will happen -->
              <div v-if="autoSpotGridPlanSummary" class="grid-summary" aria-live="polite">
                <p v-if="autoSpotGridPlanSummary.rangeState !== 'inside'" class="hint limit-order-error">
                  The price is {{ autoSpotGridPlanSummary.rangeState === 'below' ? 'below' : 'above' }} your range, so the grid can't start. Pick a style again or widen the range in Advanced.
                </p>
                <dl>
                  <div><dt>Buys now</dt><dd>≈ ${{ autoSpotGridPlanSummary.initialUsd }}</dd></div>
                  <div><dt>Kept as BCH</dt><dd>${{ autoSpotGridPlanSummary.reserveUsd }}</dd></div>
                  <div><dt>Per grid buy</dt><dd>≈ ${{ autoSpotGridPlanSummary.perLevelUsd }}</dd></div>
                  <div><dt>Levels</dt><dd>{{ autoSpotGridPlanSummary.buyLevels }} buy · {{ autoSpotGridPlanSummary.sellLevels }} sell</dd></div>
                  <div><dt>Exits at</dt><dd><span class="grid-up">+${{ autoSpotGridPlanSummary.takeProfitUsd }}</span> / <span class="grid-down">−${{ autoSpotGridPlanSummary.stopLossUsd }}</span></dd></div>
                </dl>
              </div>

              <!-- 4. Everything else, tucked away -->
              <details class="grid-advanced">
                <summary>Advanced settings</summary>
                <div class="grid-advanced-body">
                  <div class="grid-adv-row">
                    <div class="field">
                      <label for="auto-grid-low-price">Low (USD)</label>
                      <input id="auto-grid-low-price" v-model="autoSpotGridLowUsd" inputmode="decimal" autocomplete="off" placeholder="USD" />
                    </div>
                    <div class="field">
                      <label for="auto-grid-high-price">High (USD)</label>
                      <input id="auto-grid-high-price" v-model="autoSpotGridHighUsd" inputmode="decimal" autocomplete="off" placeholder="USD" />
                    </div>
                  </div>
                  <div class="grid-adv-row">
                    <div class="field">
                      <label for="auto-grid-take-profit">Take profit %</label>
                      <input id="auto-grid-take-profit" v-model="autoSpotGridTakeProfitPercent" inputmode="decimal" autocomplete="off" placeholder="10" />
                    </div>
                    <div class="field">
                      <label for="auto-grid-stop-loss">Stop loss %</label>
                      <input id="auto-grid-stop-loss" v-model="autoSpotGridStopLossPercent" inputmode="decimal" autocomplete="off" placeholder="5" />
                    </div>
                  </div>
                  <div class="grid-adv-row">
                    <div class="field">
                      <label for="auto-grid-quantity">Levels (2-100)</label>
                      <input id="auto-grid-quantity" v-model="autoSpotGridQuantity" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="2-100" />
                    </div>
                    <div class="field">
                      <span class="field-label">Fill tolerance</span>
                      <div class="grid-segmented" role="group" aria-label="Grid fill tolerance">
                        <button
                          v-for="tolerance in AUTO_GRID_TRADE_TOLERANCE_OPTIONS"
                          :key="tolerance"
                          type="button"
                          :class="{ active: autoSpotGridTradeToleranceBpsValue === tolerance }"
                          :aria-pressed="autoSpotGridTradeToleranceBpsValue === tolerance"
                          @click="autoSpotGridTradeToleranceBpsValue = tolerance"
                        >{{ tolerance / 100 }}%</button>
                      </div>
                    </div>
                  </div>
                  <p class="hint">Fill tolerance: lower is stricter, higher fills faster but accepts more slippage.</p>
                  <p class="hint">Levels are evenly spaced in USD when you start, then frozen in BCH. The first buy is limited to 2% above the Cauldron price; level fills use {{ autoSpotGridTradeToleranceBpsValue / 100 }}% tolerance. Sells and exits use strategy-acquired tokens only. P&amp;L excludes miner fees. Funds are not locked.</p>
                  <p class="hint">I authorize automatic token buys and sells, including selling grid-held tokens when take profit or stop loss triggers, or when I choose to sell on stopping a running grid. Liquidation quotes may be up to 5% below the current reference. Miner fees are separate. The wallet must stay unlocked and Purze open in the foreground.</p>
                </div>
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

              <!-- Amount -->
              <div class="field">
                <label for="limit-order-token-amount">{{ limitOrderSide === 'buy' ? 'Amount to buy' : 'Amount to sell' }}{{ limitOrderAsset?.symbol ? ` (${limitOrderAsset.symbol})` : '' }}</label>
                <input id="limit-order-token-amount" v-model="limitOrderAmount" inputmode="decimal" autocomplete="off" placeholder="1.0" />
                <div class="quick-chips" aria-label="Use part of available funds">
                  <button
                    v-for="percentage in ([25, 50, 75, 100] as const)"
                    :key="percentage"
                    type="button"
                    class="mini-btn"
                    :disabled="!limitOrderAsset || (limitOrderSide === 'sell' && limitOrderSellAvailableRaw === 0n) || (limitOrderSide === 'buy' && (!limitOrderPriceBch.trim() || limitOrderBuyAvailableSats === 0n))"
                    @click="useLimitOrderAmountPercent(percentage)"
                  >{{ percentage === 100 ? 'Max' : `${percentage}%` }}</button>
                </div>
                <template v-if="limitOrderSide === 'sell' && limitOrderAsset">
                  <p class="hint">
                    Available: <strong>{{ formatTokenAmount(limitOrderSellAvailableRaw, limitOrderAsset.decimals ?? 0) }}{{ limitOrderAsset.symbol ? ` ${limitOrderAsset.symbol}` : '' }}</strong>
                    <template v-if="limitOrderSellLockedRaw > 0n"> · <FontAwesomeIcon :icon="['fas', 'lock']" /> {{ formatTokenAmount(limitOrderSellLockedRaw, limitOrderAsset.decimals ?? 0) }} reserved by orders, grids or Autopilot</template>
                  </p>
                  <p v-if="unlockedBchSats < AUTO_GRID_INITIAL_FEE_BUFFER_SATS" class="hint limit-order-error">
                    Need about {{ formatBchFromSats(AUTO_GRID_INITIAL_FEE_BUFFER_SATS - unlockedBchSats) }} more BCH for the miner-fee buffer.
                  </p>
                </template>
                <p v-else-if="limitOrderSide === 'buy'" class="hint">
                  Available: <strong>{{ formatBchFromSats(limitOrderBuyAvailableSats) }} BCH</strong>
                  <template v-if="lockedBchSats > 0n"> · {{ formatBchFromSats(lockedBchSats) }} reserved</template>
                  · {{ formatBchFromSats(AUTO_GRID_INITIAL_FEE_BUFFER_SATS) }} kept for fees
                </p>
              </div>

              <!-- Price -->
              <div class="field">
                <div class="price-unit-row price-unit-row-field">
                  <label :for="limitOrderPriceInUsd ? 'limit-order-price-usd' : 'limit-order-price'">Limit price ({{ limitOrderPriceInUsd ? 'USD' : 'BCH' }} per token)</label>
                  <div class="seg price-unit-seg" role="group" aria-label="Enter price in">
                    <button type="button" class="seg-btn" :class="{ active: orderPriceUnit === 'usd' }" :aria-pressed="orderPriceUnit === 'usd'" :disabled="limitOrderBchUsdRate === null" @click="setOrderPriceUnit('usd')">USD</button>
                    <button type="button" class="seg-btn" :class="{ active: orderPriceUnit === 'bch' }" :aria-pressed="orderPriceUnit === 'bch'" @click="setOrderPriceUnit('bch')">BCH</button>
                  </div>
                </div>
                <input v-if="limitOrderPriceInUsd" id="limit-order-price-usd" v-model="limitOrderPriceUsd" inputmode="decimal" autocomplete="off" :placeholder="limitOrderMarketPriceUsd !== null ? formatCompactUsdPrice(limitOrderMarketPriceUsd).slice(1) : 'USD per token'" @input="onLimitOrderUsdInput" />
                <input v-else id="limit-order-price" v-model="limitOrderPriceBch" inputmode="decimal" autocomplete="off" :placeholder="limitOrderCurrentPriceInput || '0.0001'" @input="limitOrderPriceUsd = ''" />
                <div v-if="limitOrderMarketPriceBchScaled !== null" class="quick-chips" aria-label="Set limit relative to market price">
                  <button v-if="limitOrderCurrentPriceInput" type="button" class="mini-btn" title="Set to market price (executes now)" @click="useCurrentLimitOrderPrice">Market</button>
                  <button v-for="percent in [1, 5, 10]" :key="percent" type="button" class="mini-btn" :title="limitOrderSide === 'buy' ? 'Wait for a drop' : 'Wait for a rise'" @click="setLimitPriceFromMarketOffset(percent)">
                    {{ limitOrderSide === 'buy' ? '−' : '+' }}{{ percent }}%
                  </button>
                </div>
                <p v-if="limitOrderPriceEquivalent" class="hint">{{ limitOrderPriceEquivalent }}</p>
                <p v-if="limitOrderVerdict" class="hint" :class="{ 'limit-order-error': limitOrderVerdict.immediate }" aria-live="polite">{{ limitOrderVerdict.text }}</p>
                <p v-if="limitOrderPrecisionWarning" class="hint">{{ limitOrderPrecisionWarning }}</p>
                <p v-if="limitOrderSide === 'buy' && limitOrderMaxSpendPreview !== null" class="hint">
                  Max Cauldron spend at this limit: {{ formatBchFromSats(limitOrderMaxSpendPreview) }} BCH
                </p>
                <button type="button" class="link-btn" :disabled="isQuotingLimitOrder || !limitOrderAmount.trim()" @click="previewLimitOrderFill">
                  {{ isQuotingLimitOrder ? 'Getting quote…' : 'Check expected fill price' }}
                </button>
                <p v-if="limitOrderQuoteText" class="hint" aria-live="polite">{{ limitOrderQuoteText }}</p>
              </div>

              <section v-if="limitOrderPreview" class="limit-order-preview" aria-label="Order preview">
                <div class="limit-order-preview-head">
                  <span>Order preview</span>
                  <span class="chip" :class="{ 'chip-accent': limitOrderVerdict?.immediate }">{{ limitOrderVerdict?.immediate ? 'Can fill now' : 'Waiting order' }}</span>
                </div>
                <strong>{{ limitOrderPreview.side === 'buy' ? 'Buy' : 'Sell' }} {{ limitOrderPreview.amount }}</strong>
                <span>At {{ limitOrderPreview.price }} per token</span>
                <span class="limit-order-preview-total">
                  {{ limitOrderPreview.side === 'buy' ? 'Maximum spend' : 'Minimum proceeds' }}:
                  <strong>{{ limitOrderPreview.bch }} BCH</strong>
                </span>
                <span v-if="limitOrderExpiry !== 'none'">Expires in {{ limitOrderExpiry === '24h' ? '24 hours' : '7 days' }}</span>
              </section>

              <!-- Everything else, tucked away -->
              <details class="grid-advanced">
                <summary>More options <small>· {{ limitOrderExpiry === 'none' ? 'stays open until filled' : (limitOrderExpiry === '24h' ? 'cancels after 24 hours' : 'cancels after 7 days') }}</small></summary>
                <div class="grid-advanced-body">
                  <div class="field">
                    <span class="field-label">Cancel automatically</span>
                    <div class="grid-segmented" role="group" aria-label="Order expiry">
                      <button type="button" :class="{ active: limitOrderExpiry === 'none' }" :aria-pressed="limitOrderExpiry === 'none'" @click="limitOrderExpiry = 'none'">Keep open</button>
                      <button type="button" :class="{ active: limitOrderExpiry === '24h' }" :aria-pressed="limitOrderExpiry === '24h'" @click="limitOrderExpiry = '24h'">24 hours</button>
                      <button type="button" :class="{ active: limitOrderExpiry === '7d' }" :aria-pressed="limitOrderExpiry === '7d'" @click="limitOrderExpiry = '7d'">7 days</button>
                    </div>
                  </div>
                  <p class="hint">The full amount must be available at or better than your limit; partial fills are not submitted. Miner fees are paid separately in BCH. Funds are not locked, so keep them in this wallet.</p>
                  <p class="hint">I authorize Purze to automatically build and broadcast this trade without another confirmation when the limit is reached. The wallet must remain unlocked and Purze must stay open in the foreground.</p>
                </div>
              </details>

              <div class="trade-sticky-footer">
                <label class="limit-order-consent">
                  <input v-model="limitOrderConsent" type="checkbox" />
                  <span>I authorize Purze to broadcast this trade automatically when the limit is reached.</span>
                </label>
                <p v-if="limitOrderFormError" class="hint limit-order-error">{{ limitOrderFormError }}</p>
                <button type="button" class="btn btn-primary btn-block" :disabled="isCreatingLimitOrder || !limitOrderConsent" @click="createLimitOrder">
                  {{ isCreatingLimitOrder ? 'Checking balance...' : `Create ${limitOrderSide} order` }}
                </button>
                <button v-if="limitOrderSide === 'sell'" type="button" class="btn btn-block btn-small btn-ghost" :disabled="isCreatingLimitOrder || !limitOrderConsent" @click="createPumpLadder">
                  Pump ladder: sell &frac14; at 1.5x, 2x, 3x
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
                <div v-else class="grid-head">
                  <div class="grid-status-row">
                    <span class="limit-order-status" :class="`status-${grid.status}`">{{ autoSpotGridStatusLabel(grid) }}</span>
                    <strong class="limit-order-range" :title="`${grid.lowPriceUsd} – ${grid.highPriceUsd} USD`">{{ autoSpotGridRangeLabel(grid) }}</strong>
                  </div>
                  <div v-if="grid.status === 'active' || grid.status === 'failed' || grid.status === 'interrupted' || grid.status === 'partial'" class="grid-actions">
                    <template v-if="grid.status === 'active' || grid.status === 'failed'">
                      <button type="button" class="grid-btn is-primary" @click="editAutoSpotGridFunds(grid.id, 1)"><FontAwesomeIcon :icon="['fas', 'plus']" /> Add funds</button>
                      <button type="button" class="grid-btn" @click="editAutoSpotGridFunds(grid.id, -1)">Withdraw unused</button>
                    </template>
                    <button type="button" class="grid-btn is-danger" @click="requestStopAutoSpotGrid(grid)"><FontAwesomeIcon :icon="['fas', 'stop']" /> Stop</button>
                  </div>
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
                <p class="hint">TP {{ grid.takeProfitPercent }}% · SL {{ grid.stopLossPercent }}% · Fill tolerance {{ autoSpotGridTradeToleranceBps(grid) / 100 }}% · {{ grid.walletName }}</p>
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
                    <div class="history-filters" role="group" aria-label="Filter trade history">
                      <button type="button" class="history-chip" :aria-pressed="historyFilter(grid.id) === 'all'" @click="setHistoryFilter(grid.id, 'all')">All</button>
                      <button type="button" class="history-chip" :aria-pressed="historyFilter(grid.id) === 'filled'" @click="setHistoryFilter(grid.id, 'filled')">Filled</button>
                      <button type="button" class="history-chip" :aria-pressed="historyFilter(grid.id) === 'open'" @click="setHistoryFilter(grid.id, 'open')">Open</button>
                      <button type="button" class="history-chip" :aria-pressed="historyFilter(grid.id) === 'failed'" @click="setHistoryFilter(grid.id, 'failed')">Failed ({{ autoSpotGridFailedCount(grid) }})</button>
                    </div>
                    <button type="button" class="hide-failed-toggle" role="switch" :aria-checked="hideFailedAttempts" @click="toggleHideFailed">
                      <span>👁 Hide failed: {{ hideFailedAttempts ? 'ON' : 'OFF' }}</span><i aria-hidden="true"></i>
                    </button>
                    <button v-if="hideFailedAttempts && historyFilter(grid.id) === 'all' && autoSpotGridFailedCount(grid)" type="button" class="history-hidden-line" :aria-expanded="!!revealedFailed[grid.id]" @click="revealedFailed[grid.id] = !revealedFailed[grid.id]">
                      {{ autoSpotGridFailedCount(grid) }} failed attempt{{ autoSpotGridFailedCount(grid) === 1 ? '' : 's' }} {{ revealedFailed[grid.id] ? 'shown · Tap to hide' : 'hidden · Tap to show' }}
                    </button>
                    <label v-if="autoSpotGridCancelledCount(grid) > 0" class="cex-toggle">
                      <input v-model="showCancelledTrades" type="checkbox" />
                      <span>Show cancelled ({{ autoSpotGridCancelledCount(grid) }})</span>
                    </label>
                    <p v-if="!autoSpotGridHistoryEntries(grid).length" class="hint">{{ historyFilter(grid.id) === 'all' ? 'No trades to show.' : 'No trades match this filter.' }}</p>
                    <div v-for="entry in visibleActivityRows(autoSpotGridHistoryEntries(grid), `${grid.id}-history`)" :key="entry.id" class="cex-item">
                      <template v-if="entry.kind === 'failed'">
                        <button type="button" class="failed-row" :aria-expanded="!!expandedActivityRows[entry.id]" :title="entry.attempts[0].message || 'Retry - no fill'" @click="toggleActivityRow(entry.id)">
                          <span class="cex-side" :class="entry.attempts[0].side">{{ entry.attempts[0].side === 'buy' ? 'Buy' : 'Sell' }}</span>
                          <span class="failed-main">
                            <span class="failed-title">
                              <span class="cex-text">{{ formatCompactTokenAmount(BigInt(entry.attempts[0].amountRaw), grid.decimals) }} {{ grid.symbol || grid.displayName }}</span>
                              <em class="cex-flag status-failed">Failed{{ entry.attempts.length > 1 ? ` ×${entry.attempts.length}` : '' }}</em>
                            </span>
                            <span class="cex-time">{{ failedRangeText(entry.from, entry.at) }}</span>
                          </span>
                          <FontAwesomeIcon :icon="['fas', 'chevron-down']" class="failed-chevron" :class="{ 'is-open': expandedActivityRows[entry.id] }" />
                        </button>
                        <div v-if="expandedActivityRows[entry.id]" class="failed-detail">
                          <ul class="failed-attempts">
                            <li v-for="group in groupFailedAttempts(entry.attempts)" :key="group.message">
                              <span class="failed-message">{{ group.message }}<strong v-if="group.times.length > 1"> ×{{ group.times.length }}</strong></span>
                              <details v-if="group.times.length > 1">
                                <summary>Show all {{ group.times.length }} timestamps</summary>
                                <span v-for="(time, i) in group.times" :key="i" class="failed-stamp">{{ formatAutoSpotGridTradeTime(time) }}</span>
                              </details>
                              <span v-else class="failed-stamp">{{ formatAutoSpotGridTradeTime(group.times[0]) }}</span>
                            </li>
                          </ul>
                          <button type="button" class="failed-copy" @click="copyFailedLog(entry.id, entry.attempts)">
                            <template v-if="copiedFailedId === entry.id">✓ Copied!</template>
                            <template v-else><span class="failed-copy-icon" aria-hidden="true">📋</span> Copy input log</template>
                          </button>
                          <p v-if="copyFailedError" class="hint" role="alert">{{ copyFailedError }}</p>
                        </div>
                      </template>
                      <template v-else v-for="trade in [entry.trade]" :key="trade.id">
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
                          <dt>Transaction</dt><dd><TxList :txids="trade.transactionIds" :tx-url="explorerTx" :pending="trade.status === 'pending'" /></dd>
                        </dl>
                      </template>
                    </div>
                    <button v-if="autoSpotGridHistoryEntries(grid).length > ACTIVITY_COLLAPSED_ROWS" type="button" class="cex-more" @click="toggleActivityShowAll(`${grid.id}-history`)">
                      {{ activityShowAll[`${grid.id}-history`] ? 'Show less' : `Show all ${autoSpotGridHistoryEntries(grid).length}` }}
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
                            <em v-if="row.trigger.status !== 'waiting'" class="cex-flag" :class="`status-${row.trigger.status}`">{{ autoSpotGridTriggerStatusText(row.trigger) }}</em>
                          </span>
                          <span class="cex-time">{{ row.trigger.kind === 'exit' ? 'Market' : formatTriggerUsd(row.trigger.priceUsdScaled) }}</span>
                        </button>
                        <dl v-if="expandedActivityRows[row.trigger.id]" class="cex-detail">
                          <dt>Type</dt><dd>{{ autoSpotGridTriggerTitle(row.trigger) }}</dd>
                          <dt>Status</dt><dd>{{ autoSpotGridTriggerStatusText(row.trigger) }}</dd>
                          <dt>Transaction</dt><dd><TxList :txids="[]" :tx-url="explorerTx" pending /></dd>
                          <template v-if="row.trigger.kind !== 'exit'">
                            <dt>Trigger price</dt><dd>{{ formatTriggerPriceDetail(row.trigger.priceUsdScaled) }}</dd>
                          </template>
                          <template v-if="!row.trigger.amountRaw && autoSpotGridTriggerAmountText(grid, row.trigger)">
                            <dt>Size</dt><dd>{{ autoSpotGridTriggerAmountText(grid, row.trigger) }} {{ grid.symbol || grid.displayName }}. Buys are sized when they trigger, from this level's share of the grid's BCH budget.</dd>
                          </template>
                          <template v-if="row.dormant">
                            <dt>Note</dt><dd>Arms after the price rises above this level, then triggers when it falls back to it.</dd>
                          </template>
                          <template v-if="autoSpotGridTriggerReason(row.trigger)">
                            <dt>{{ row.trigger.status === 'waiting' ? 'Note' : 'Last attempt' }}</dt><dd>{{ autoSpotGridTriggerReason(row.trigger) }}</dd>
                          </template>
                          <template v-if="row.trigger.lastAttemptAt">
                            <dt>Last checked</dt><dd>{{ formatAutoSpotGridTradeTime(row.trigger.lastAttemptAt) }}</dd>
                          </template>
                        </dl>
                      </div>
                    </template>
                    <button v-if="autoSpotGridPendingTriggers(grid).length > 8" type="button" class="cex-more" @click="toggleActivityShowAll(`${grid.id}-open`)">
                      {{ activityShowAll[`${grid.id}-open`] ? 'Show nearest only' : `Show all ${autoSpotGridPendingTriggers(grid).length}` }}
                    </button>
                  </div>
                </details>
                <div v-if="grid.status === 'failed' || grid.status === 'interrupted'" class="limit-order-item-actions">
                  <button type="button" class="mini-btn" @click="resumeAutoSpotGrid(grid)"><FontAwesomeIcon :icon="['fas', 'play']" /> Resume</button>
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
                    <dt>Transaction</dt><dd><TxList :txids="order.transactionIds" :tx-url="explorerTx" :pending="['active', 'executing'].includes(order.status)" /></dd>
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

    <!-- Stop all orders and grids -->
    <div v-if="stopAllDialogOpen" class="sheet-overlay sheet-overlay-top" @click.self="closeStopAllDialog">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Stop all orders and grids">
        <div class="sheet-head">
          <h2 class="sheet-title">Stop all{{ ordersOverviewWalletSelected !== 'all' ? ` in ${ordersOverviewWalletSelected}` : '' }} ({{ ordersOverviewStopAll.total }})?</h2>
          <button type="button" class="sheet-close" aria-label="Close stop all dialog" @click="closeStopAllDialog">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <p class="hint">
          Nothing new will be bought or sold by these orders and grids. Trades that already broadcast stay on-chain.
          <template v-if="ordersOverviewStopAll.busy"> {{ ordersOverviewStopAll.busy }} item{{ ordersOverviewStopAll.busy === 1 ? ' is' : 's are' }} in the middle of a trade and will not be stopped.</template>
        </p>
        <div v-if="stopAllSellPlan.sellable.length || stopAllSellPlan.alreadySelling" class="setting-row is-static">
          <span class="setting-main">
            <span class="setting-title">Sell grid tokens to BCH</span>
            <span class="setting-sub">{{ stopAllSellToggleHint }}</span>
          </span>
          <label class="toggle" for="stop-all-sell-toggle">
            <input id="stop-all-sell-toggle" v-model="stopAllSellTokens" class="toggle-input" type="checkbox" role="switch" />
            <span class="toggle-track" aria-hidden="true"></span>
            <span class="sr-only">Sell grid tokens to BCH</span>
          </label>
        </div>
        <p v-else class="hint">None of these grids hold tokens right now, so there is nothing to sell.</p>
        <p v-if="stopAllSellTokens && stopAllSellPlan.needsCheck" class="hint limit-order-error">
          {{ stopAllSellPlan.needsCheck }} interrupted grid{{ stopAllSellPlan.needsCheck === 1 ? '' : 's' }} may have broadcast a trade before Purze closed. {{ stopAllSellPlan.needsCheck === 1 ? 'It' : 'They' }} will be stopped without selling; check wallet activity, then stop and sell {{ stopAllSellPlan.needsCheck === 1 ? 'it' : 'them' }} individually.
        </p>
        <button type="button" class="btn btn-danger btn-block" @click="confirmStopAllOrdersAndGrids">{{ stopAllSellTokens ? 'Stop all and sell tokens' : 'Stop all, keep tokens' }}</button>
        <button type="button" class="btn btn-ghost btn-block" @click="closeStopAllDialog">Keep running</button>
      </div>
    </div>

    <!-- Send -->
    <div v-if="gridStopDialogGrid" class="sheet-overlay sheet-overlay-top" @click.self="closeGridStopDialog">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Stop Auto Spot Grid">
        <div class="sheet-head">
          <h2 class="sheet-title">Stop {{ gridStopDialogGrid.symbol || gridStopDialogGrid.displayName }} grid?</h2>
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
            <span class="setting-sub">{{ gridStopSellTokens ? 'Sells all grid tokens at up to 5% below the current price, then ends the grid. If a sale would move the price more than 5%, it is split into smaller parts that go out one after another right away. Miner fees apply. Keep Purze open with the wallet unlocked until it finishes.' : 'Off: the tokens stay in your wallet.' }}</span>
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
        <button type="button" class="btn btn-ghost btn-block" @click="closeGridStopDialog">Keep grid running</button>
      </div>
    </div>

    <div v-if="activeOverlayScreen === 'send-asset'" class="sheet-overlay" @click.self="closeSendAssetModal">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Send asset">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">{{ isBurningToken ? `Burn ${activeSendAssetLabel}` : `Send ${activeSendAssetLabel}` }}</h2>
            <p class="sheet-sub">{{ isBurningToken ? (burnSendsToAddress ? 'Irreversible. This collection also holds NFTs, so the tokens go to a burn address and the BCH inside them goes with them.' : 'Irreversible. The tokens are destroyed and the BCH locked inside them returns to your wallet, minus a small network fee.') : `Transfer from ${activeWalletName || 'the current wallet'}` }}</p>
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

          <div class="field" v-if="sendDestinationMode === 'external' && (!isBurningToken || burnSendsToAddress)">
            <label for="send-modal-to-address-input">{{ isBurningToken ? 'Burn address' : (sendMode === 'token' ? 'To token address' : 'To BCH address') }}</label>
            <input
              id="send-modal-to-address-input"
              v-model="sendToAddress"
              autocomplete="off"
              spellcheck="false"
              :readonly="isBurningToken"
              :placeholder="sendMode === 'token' ? (isChipnet ? 'bchtest:z... token address (legacy m.../n... also accepted)' : 'bitcoincash:z... token address (legacy 1.../3... also accepted)') : (isChipnet ? 'bchtest:q... tBCH address (legacy m.../n... also accepted)' : 'bitcoincash:q... BCH address (legacy 1.../3... also accepted)')"
            />
            <button
              v-if="!isBurningToken"
              type="button"
              class="btn btn-ghost btn-block"
              @click="recipientQrScannerOpen = !recipientQrScannerOpen"
            >
              <FontAwesomeIcon :icon="['fas', 'magnifying-glass']" />
              {{ recipientQrScannerOpen ? 'Close camera' : 'Scan recipient QR' }}
            </button>
            <RecipientQrScanner
              v-if="recipientQrScannerOpen"
              @scan="handleRecipientQrScan"
              @close="recipientQrScannerOpen = false"
            />
            <p v-if="recipientQrError" class="hint limit-order-error" role="alert">{{ recipientQrError }}</p>
            <p class="hint" v-if="externalSendAddressResolution.error">{{ externalSendAddressResolution.error }}</p>
            <p class="hint mono-hint" v-else-if="externalSendAddressResolution.isLegacy && externalSendAddressResolution.address">Legacy address converted to: {{ externalSendAddressResolution.address }}</p>
            <p class="hint" v-if="isBurningToken">The selected CashToken amount will be sent to this address (collections that hold NFTs only).</p>
          </div>

          <div class="field" v-if="sendMode === 'bch'">
            <label for="send-modal-bch-amount-input">Amount ({{ bchTicker }})</label>
            <input id="send-modal-bch-amount-input" :value="sendBchAmount" placeholder="0.00001" inputmode="decimal" @input="onSendBchAmountInput" />
            <p class="hint">Available: {{ formatBchFromSats(unlockedBchSats) }} {{ bchTicker }}</p>
            <p class="hint hint-warn" v-if="lockedBchSats > 0n">
              <FontAwesomeIcon :icon="['fas', 'lock']" /> {{ formatBchFromSats(lockedBchSats < bchBalance ? lockedBchSats : bchBalance) }} {{ bchTicker }} is reserved by open limit orders, Auto Spot Grids or Autopilot.
            </p>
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
            <div class="amount-field-head">
              <label for="send-modal-token-amount-input">Amount{{ selectedSendToken ? ` (${selectedSendToken.decimals} decimals)` : '' }}</label>
              <button v-if="isBurningToken && selectedSendToken" type="button" class="btn btn-small btn-ghost" @click="setMaxBurnAmount">Max</button>
            </div>
            <input id="send-modal-token-amount-input" v-model="sendTokenAmount" inputmode="decimal" :placeholder="selectedSendToken?.decimals ? '1.0' : '1'" />
            <p class="hint" v-if="selectedSendToken">
              Available: {{ formatTokenAmount(unlockedTokenAmount(selectedSendToken.fungibleAmount, selectedSendToken.category), selectedSendToken.decimals) }}{{ selectedSendToken.symbol ? ` ${selectedSendToken.symbol}` : '' }}
            </p>
            <p class="hint hint-warn" v-if="selectedSendToken && lockedTokenAmountFor(selectedSendToken.category) > 0n">
              <FontAwesomeIcon :icon="['fas', 'lock']" /> {{ formatTokenAmount(lockedTokenAmountFor(selectedSendToken.category), selectedSendToken.decimals) }}{{ selectedSendToken.symbol ? ` ${selectedSendToken.symbol}` : '' }} is locked by open limit orders and Auto Spot Grids.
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
          <p v-if="sendFormError" class="hint limit-order-error" role="alert">{{ sendFormError }}</p>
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
            <li v-for="row in activityRows" :key="`activity-${row.hash}`">
              <button type="button" class="act-row" :aria-expanded="expandedActivityTx === row.hash" @click="toggleActivityTx(row.hash)">
                <span class="tx-icon act-icon" :class="row.kind" aria-hidden="true"><FontAwesomeIcon :icon="['fas', row.icon]" /></span>
                <span class="act-body">
                  <span class="act-line">
                    <span class="tx-title">{{ row.title }}</span>
                    <span class="tx-time act-time" :class="{ 'is-pending': row.pending }">{{ row.timeText }}</span>
                    <span v-if="row.bchText" class="tx-amount act-bch" :class="row.bchDirection">{{ row.bchText }}</span>
                  </span>
                  <span v-if="row.chips.length" class="act-chips" :class="{ 'is-open': expandedActivityTx === row.hash }">
                    <span v-for="chip in expandedActivityTx === row.hash ? row.chips : row.chips.slice(0, row.visibleChips)" :key="chip.key" class="act-chip">
                      <img v-if="isOrderIconVisible(chip.category)" :src="orderIconUri(chip.category)" alt="" loading="lazy" referrerpolicy="no-referrer" @error="onOrderIconError($event, chip.category)" />
                      <span class="act-chip-text tx-amount" :class="chip.direction">{{ chip.text }}</span>
                    </span>
                    <span v-if="expandedActivityTx !== row.hash && row.chips.length > row.visibleChips" class="act-chip act-chip-more">+{{ row.chips.length - row.visibleChips }}</span>
                  </span>
                </span>
              </button>
              <div v-if="expandedActivityTx === row.hash" class="act-link">
                <ExplorerLink :txid="row.hash" :href="historyTxUrl(row.hash)" />
              </div>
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
            <h2 class="sheet-title">{{ manageShortcutView === 'scan' ? 'Scan missing funds' : manageShortcutView === 'paths' ? 'Derivation paths' : manageShortcutView === 'backup' ? 'Recovery backup' : actionSheetWalletName }}</h2>
            <p class="sheet-sub">{{ actionSheetWalletName }}{{ manageShortcutView === 'all' ? ' · Wallet details and security' : '' }}</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close wallet actions" @click="closeWalletActionSheet">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>

        <div v-if="manageShortcutView === 'all'" class="tabs tabs-inline" role="tablist" aria-label="Wallet sections">
          <button type="button" role="tab" class="tab" :class="{ active: manageModalMode === 'overview' }" :aria-selected="manageModalMode === 'overview'" @click="manageModalMode = 'overview'">Overview</button>
          <button type="button" role="tab" class="tab" :class="{ active: manageModalMode === 'derivation' }" :aria-selected="manageModalMode === 'derivation'" @click="openManageDerivation">Advanced</button>
          <button type="button" role="tab" class="tab" :class="{ active: manageModalMode === 'backup' }" :aria-selected="manageModalMode === 'backup'" @click="openManageBackup">Backup</button>
        </div>

        <div class="sheet-body" v-if="manageModalMode === 'overview'">
          <template v-if="manageWalletDetails">
            <p class="hint" v-if="loadingManageWalletDetails">Loading wallet details...</p>
            <template v-else>
              <div class="manage-wallet-summary">
                <div class="manage-wallet-summary-copy">
                  <span class="manage-wallet-summary-name">{{ manageWalletDetails.name }}</span>
                  <span class="manage-wallet-summary-meta">{{ isChipnet ? 'Chipnet' : 'Mainnet' }} · {{ manageWalletDetails.type === 'hd' ? 'HD wallet' : 'Single address' }}</span>
                </div>
                <span class="wallet-active-label" :class="{ 'is-inactive': !manageWalletDetails.isActive }">{{ manageWalletDetails.isActive ? 'Active' : 'Inactive' }}</span>
              </div>

              <button v-if="!manageWalletDetails.isActive" type="button" class="btn btn-primary btn-block" @click="activateManagedWallet">
                <FontAwesomeIcon :icon="['fas', 'check']" /> Use this wallet
              </button>

              <button type="button" class="btn btn-ghost btn-block" :aria-pressed="pinnedWallets.includes(manageWalletDetails.name)" @click="toggleWalletPin(manageWalletDetails.name)">
                <FontAwesomeIcon :icon="['fas', 'star']" /> {{ pinnedWallets.includes(manageWalletDetails.name) ? 'Unpin from top of list' : 'Pin to top of list' }}
              </button>

              <div class="manage-wallet-section rename-wallet">
                <label for="rename-wallet-input">Rename wallet</label>
                <div class="manage-wallet-rename-row">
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
                  <button type="button" class="btn btn-ghost" :disabled="!canRenameWallet" @click="renameManagedWallet">
                    {{ isRenamingWallet ? 'Saving...' : 'Save' }}
                  </button>
                </div>
                <p class="hint" v-if="renameError || renameValidationError" role="alert">{{ renameError || renameValidationError }}</p>
                <p class="hint manage-wallet-section-note" v-else>Only the label changes. Keys and addresses stay the same.</p>
              </div>

              <section class="manage-wallet-section manage-wallet-addresses" aria-label="Receive addresses">
                <div class="manage-wallet-section-head">
                  <span>Receive addresses</span>
                  <span class="manage-wallet-section-sub">Tap to copy</span>
                </div>
                <button type="button" class="manage-wallet-address-row" :disabled="!manageWalletDetails.address" :title="manageWalletDetails.address" @click="copyText(manageWalletDetails.address ?? '', `${bchTicker} address`)">
                  <span class="manage-wallet-address-copy">
                    <span class="manage-wallet-address-label">{{ bchTicker }}</span>
                    <span class="mono manage-wallet-address-value">{{ manageWalletDetails.address ? formatAddressSingleLine(manageWalletDetails.address) : 'Not available' }}</span>
                  </span>
                  <FontAwesomeIcon :icon="['fas', 'copy']" />
                </button>
                <button type="button" class="manage-wallet-address-row" :disabled="!manageWalletDetails.tokenAddress" :title="manageWalletDetails.tokenAddress" @click="copyText(manageWalletDetails.tokenAddress ?? '', 'CashToken address')">
                  <span class="manage-wallet-address-copy">
                    <span class="manage-wallet-address-label">CashToken</span>
                    <span class="mono manage-wallet-address-value">{{ manageWalletDetails.tokenAddress ? formatAddressSingleLine(manageWalletDetails.tokenAddress) : 'Not available' }}</span>
                  </span>
                  <FontAwesomeIcon :icon="['fas', 'copy']" />
                </button>
              </section>
              <p class="hint" v-if="manageWalletDetails.error">{{ manageWalletDetails.error }}</p>
            </template>
          </template>

          <div class="danger-zone">
            <div class="danger-zone-copy">
              <div class="danger-title"><FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" /> Remove from this device</div>
              <p class="hint">{{ manageWalletDetails?.isActive ? 'Switch to another wallet before removing this one.' : 'Make sure its recovery phrase is safely backed up.' }}</p>
            </div>
            <button type="button" class="btn btn-danger btn-small" :disabled="manageWalletDetails?.isActive" @click="deleteManagedWallet">
              <FontAwesomeIcon :icon="['fas', 'xmark']" /> Delete
            </button>
          </div>
        </div>

        <div class="sheet-body" v-else-if="manageModalMode === 'derivation'">
          <div v-if="manageShortcutView !== 'scan'" class="info-row"><span class="info-label">{{ manageWalletDetails?.type === 'hd' ? 'Account path' : 'Current derivation' }}</span><span class="info-value mono wrap">{{ manageWalletDetails?.derivation ?? activeDerivationPath }}</span></div>
          <p v-if="manageShortcutView !== 'scan' && manageWalletDetails?.type === 'hd'" class="hint">Most wallets never need this. Only change it if you restored a recovery phrase from another wallet and your balance shows empty.</p>
          <p v-if="manageShortcutView !== 'scan'" class="hint">Picking a path applies instantly and reloads this wallet.</p>
          <DerivationPicker
            v-if="manageShortcutView !== 'scan'"
            :model-value="derivationUpdateType"
            :choices="derivationChoices"
            :custom-path="customDerivationPathUpdate"
            :disabled="!canChangeDerivation"
            :busy="isUpdatingDerivation"
            @select="onDerivationUpdateTypeChangeAndApply"
            @update:custom-path="customDerivationPathUpdate = $event"
            @apply-custom="applyCustomDerivationIfValid"
          />

          <div v-if="manageShortcutView !== 'scan' && manageWalletDetails?.type === 'single' && !manageWalletDetails.error" class="convert-hd">
            <p class="hint">
              {{ manageWalletDetails.canConvertToHd
                ? 'Convert to HD to use connected apps. The recovery phrase and primary address stay the same; nothing moves on-chain.'
                : 'Private-key wallets do not have a recovery phrase and cannot be converted to HD.' }}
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

          <div class="scan-section" v-if="manageWalletDetails?.isActive && manageShortcutView !== 'paths'">
            <p v-if="manageShortcutView === 'scan'" class="hint">Checking recovery paths and address indexes for BCH, CashTokens, and NFTs. Funded paths appear first; empty paths stay hidden.</p>
            <button type="button" class="btn btn-ghost btn-block" :disabled="isScanningActiveWalletDerivations || !activeSeedPhrase" @click="scanActiveWalletDerivationPaths">
              <FontAwesomeIcon :icon="['fas', isScanningActiveWalletDerivations ? 'rotate' : 'magnifying-glass']" :class="{ 'icon-spin': isScanningActiveWalletDerivations }" />
              {{ isScanningActiveWalletDerivations ? 'Scanning paths...' : 'Scan for missing funds' }}
            </button>
            <p class="hint" v-if="!activeSeedPhrase">Seed phrase unavailable for this wallet; scanning requires an HD or seed-based wallet.</p>
            <p class="hint">Checks other common account paths, plus addresses 1-{{ OWN_ACCOUNT_INDEX_GAP_LIMIT }} of this account's receive and change chains - can take a little while.</p>
            <p class="hint" v-if="activeWalletScanMessage">{{ activeWalletScanMessage }}</p>

            <div v-if="activeWalletScanResults.length > 0" class="scan-results">
              <div class="scan-summary">
                <div class="scan-summary-heading">
                  <strong>{{ activeWalletScanFundedCount }}</strong>
                  <span>paths with funds</span>
                  <span class="scan-summary-total">of {{ activeWalletScanResults.length }} checked</span>
                </div>
                <span
                  class="scan-summary-meter"
                  role="progressbar"
                  :aria-valuenow="activeWalletScanFundedCount"
                  :aria-valuemin="0"
                  :aria-valuemax="activeWalletScanResults.length"
                  :aria-label="`${activeWalletScanFundedCount} of ${activeWalletScanResults.length} paths with funds`"
                >
                  <span :style="{ width: `${(activeWalletScanFundedCount / activeWalletScanResults.length) * 100}%` }"></span>
                </span>
              </div>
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
                      <button v-if="result.switchable" type="button" class="btn btn-small" :disabled="isUpdatingDerivation" @click="switchActiveWalletToScannedPath(result)">
                        <FontAwesomeIcon :icon="['fas', 'code-branch']" aria-hidden="true" /> Switch
                      </button>
                      <button
                        v-if="result.address && result.address !== walletAddress && scanResultHasFunds(result)"
                        type="button"
                        class="btn btn-small btn-primary"
                        :disabled="isConsolidating"
                        title="Move this path's BCH, tokens and NFTs into the active address"
                        @click="consolidateSinglePath(result)"
                      >
                        <FontAwesomeIcon :icon="['fas', 'arrow-right-arrow-left']" aria-hidden="true" /> Sweep here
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

    <!-- Clean up dust -->
    <div v-if="activeOverlayScreen === 'dust-cleanup'" class="sheet-overlay" @click.self="closeDustCleanup">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Clean up token dust">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Clean up token dust</h2>
            <p class="sheet-sub">Every token UTXO holds a little BCH. Burning the token frees it.</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close dust cleanup" :disabled="isBurningDust" @click="closeDustCleanup">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body">
          <p v-if="isScanningDust" class="hint">Scanning your tokens…</p>
          <p v-else-if="dustCandidates.length === 0" class="hint">No fungible tokens to clean up.</p>
          <div v-else class="dust-summary">
            <div>
              <strong>{{ dustSelection.count }} selected</strong>
              <span>{{ dustSelection.count === 1 ? 'token' : 'tokens' }}</span>
            </div>
            <div class="dust-summary-recovery">
              <span>Recover</span>
              <strong>≈ {{ formatBchFromSats(dustSelection.netSats > 0n ? dustSelection.netSats : 0n) }} {{ bchTicker }}</strong>
            </div>
          </div>
          <ul v-if="!isScanningDust && dustCandidates.length > 0" class="dust-list">
            <li v-for="candidate in dustCandidates" :key="candidate.category" class="dust-row" :class="{
              'is-disabled': candidate.advice === 'skip' || candidate.advice === 'keep',
              'is-selected': dustSelected.has(candidate.category)
            }">
              <label class="dust-check">
                <input type="checkbox" :checked="dustSelected.has(candidate.category)" :disabled="candidate.advice === 'skip' || candidate.advice === 'keep' || isBurningDust" @change="toggleDustSelected(candidate)" />
                <span class="dust-copy">
                  <span class="dust-token-head">
                    <strong>{{ dustTokenLabel(candidate.category) }}</strong>
                    <span class="dust-status" :class="`dust-status-${candidate.advice}`">{{ candidate.advice === 'sell' ? 'Sell suggested' : candidate.advice === 'keep' ? 'Keep' : candidate.advice === 'skip' ? 'Skip' : 'Burn' }}</span>
                  </span>
                  <span class="dust-meta">{{ dustAmountText(candidate) }} · {{ candidate.utxoCount }} UTXO{{ candidate.utxoCount === 1 ? '' : 's' }}</span>
                  <span class="dust-values">
                    <span>{{ candidate.valueSats === null ? 'No market price' : `≈ ${formatBchFromSats(candidate.valueSats)} ${bchTicker}` }}</span>
                    <span v-if="candidate.reason">{{ candidate.reason }}</span>
                    <span v-else>Frees ≈ {{ formatBchFromSats(candidate.netSats > 0n ? candidate.netSats : 0n) }} {{ bchTicker }}</span>
                  </span>
                </span>
              </label>
              <button v-if="candidate.advice === 'sell'" type="button" class="mini-btn dust-sell-btn" :aria-label="`Sell ${dustTokenLabel(candidate.category)} instead of burning`" :title="`Sell ${dustTokenLabel(candidate.category)} instead`" :disabled="isBurningDust" @click="sellDustToken(candidate.category)">
                <FontAwesomeIcon :icon="['fas', 'arrow-trend-down']" aria-hidden="true" />
              </button>
            </li>
          </ul>
          <p v-if="!isScanningDust && dustSelection.unpricedCount > 0" class="hint limit-order-error">{{ dustSelection.unpricedCount }} selected token{{ dustSelection.unpricedCount === 1 ? ' has' : 's have' }} no Cauldron price. They look worthless, but burning is permanent: untick anything you might want.</p>
          <p v-if="dustProgress" class="hint" aria-live="polite">{{ dustProgress }}</p>
          <p v-if="dustResult" class="hint" aria-live="polite">{{ dustResult }}</p>
          <p class="hint">Estimates use a 1 sat/byte fee. Tokens in open orders or grids and collections with NFTs are never touched.</p>
        </div>
        <div class="dust-actions">
          <button type="button" class="btn btn-danger" :disabled="isBurningDust || isScanningDust || dustSelection.count === 0" @click="burnSelectedDust">
            {{ isBurningDust ? 'Burning…' : `Burn ${dustSelection.count} token${dustSelection.count === 1 ? '' : 's'} · get back ≈ ${formatBchFromSats(dustSelection.netSats > 0n ? dustSelection.netSats : 0n)} ${bchTicker}` }}
          </button>
        </div>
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
          <div class="info-row"><span class="info-label">Version</span><span class="info-value">v{{ APP_VERSION }}</span></div>
          <div class="info-row"><span class="info-label">Capabilities</span><span class="info-value">Multiple wallets, custom derivation paths, BCH and CashToken sending, token metadata, WalletConnect and WizardConnect.</span></div>
          <div class="info-row"><span class="info-label">Why WizardConnect?</span><span class="info-value">Purze recommends WizardConnect for compatible BCH dApps, especially DeFi. Its HD-aware connection lets dApps work with dedicated receive, change and DeFi paths instead of only one address. Private keys stay in Purze and transactions still need your approval. WalletConnect remains available for compatibility and message signing.</span></div>
          <div class="info-row"><span class="info-label">Swaps &amp; limit orders</span><span class="info-value">Swap on Cauldron and place limit orders for any token listed there, including very low-priced tokens that show full-precision prices.</span></div>
          <div class="info-row"><span class="info-label">Auto Spot Grid</span><span class="info-value">Set a price range, number of intervals, take profit and stop loss. The grid buys on dips and sells on rises, and when you stop it you choose to keep the tokens or sell them to BCH.</span></div>
          <div class="info-row"><span class="info-label">Orders &amp; grids overview</span><span class="info-value">One screen for every running and finished limit order and grid, with filters, USD or BCH prices, adjustable decimals and quick stop or cancel.</span></div>
          <div class="info-row"><span class="info-label">Grid profit &amp; loss</span><span class="info-value">Each grid shows its profit or loss and percent return, split into realized (sold) and unrealized (still held), plus a combined total in the overview.</span></div>
          <p class="hint">Limit orders and grids are set up in Advanced mode. You can pause all trading at any time from the orders list. Orders and grids only run while Purze is open with the wallet unlocked. After a break of more than 3 minutes, Purze asks before an outdated trade goes ahead. Profit and loss figures are estimates from the last price check.</p>
          <p class="hint"><strong>What's new in v{{ APP_VERSION }}</strong></p>
          <div class="info-row"><span class="info-label">Guanaco swaps (beta)</span><span class="info-value">Swap compares Cauldron and Guanaco for your exact amount. When Guanaco pays more you can choose it, review the swap, and confirm in two taps. Every Guanaco pool is checked against its own on-chain address before it is used, and tokens that only trade on Guanaco can be found and swapped too. Experimental and off by default: turn it on in Settings (Advanced mode), DeFi. Guanaco is a separate protocol, so start with a small amount.</span></div>
          <div class="info-row"><span class="info-label">Wallet list</span><span class="info-value">Search, filter chips (In Cauldron, Trading, NFTs), pin favorites, sort by balance including Cauldron funds, a hide-balances button, saved balances that show instantly, a warning when a total is incomplete, and empty wallets tucked away.</span></div>
          <div class="info-row"><span class="info-label">Assets</span><span class="info-value">Search and favorites filter in All assets, compact rows with fiat values, and each token shows what is spendable and what is locked, with icons for limit orders, Spot Grids and Autopilot.</span></div>
          <div class="info-row"><span class="info-label">Smoother &amp; lighter</span><span class="info-value">Swipe a sheet's header down to close it, animated lists and balances, loading placeholders, faster long lists, and rarely used screens load on demand.</span></div>
          <div class="info-row"><span class="info-label">Local control</span><span class="info-value">Wallet records stay in this device's storage. Back up your recovery phrase and check every recipient address before sending.</span></div>
        </div>
      </div>
    </div>

    <!-- First-use notice for the experimental Guanaco swaps -->
    <div v-if="guanacoNoticeOpen" class="sheet-overlay sheet-overlay-high" @click.self="guanacoNoticeOpen = false">
      <div class="sheet" role="alertdialog" aria-modal="true" aria-label="Guanaco swaps notice">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">Guanaco swaps (beta)</h2>
            <p class="sheet-sub">Please read before turning this on</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Close notice" @click="guanacoNoticeOpen = false">
            <FontAwesomeIcon :icon="['fas', 'xmark']" />
          </button>
        </div>
        <div class="sheet-body">
          <p>Guanaco is a separate liquidity protocol. Purze is not affiliated with it and does not control its pools.</p>
          <p>This feature is new and has not been independently audited. Swaps are built on your device, checked against the pool's rules, and signed with your wallet's keys, but a mistake or a bug can still lose funds.</p>
          <p>Start with a small amount. Only use it with money you can afford to lose, and keep your recovery phrase backed up.</p>
          <p class="hint">Purze adds no fee. You can turn this off at any time in Settings, DeFi. Cauldron swaps are not affected.</p>
          <button type="button" class="btn btn-primary btn-block" @click="confirmGuanacoNotice">I understand, turn it on</button>
          <button type="button" class="btn btn-ghost btn-block" @click="guanacoNoticeOpen = false">Not now</button>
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

<style>
.wc-recent-row {
  display: grid;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid var(--border-soft);
}
.wc-recent-row:first-child {
  border-top: 0;
}
.wc-recent-top {
  padding: 0;
}
.wc-recent-actions {
  display: flex;
  align-items: end;
  gap: 8px;
}
.wc-recent-wallet {
  display: grid;
  flex: 1;
  gap: 4px;
  min-width: 0;
}
.wc-recent-label {
  color: var(--text-muted);
  font-size: 0.75rem;
}
.wc-recent-select {
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
  color: var(--text);
  font-size: 0.9rem;
}
.wc-recent-open {
  min-height: 40px;
  text-decoration: none;
}
.wc-recent-hint {
  color: var(--text-muted);
  font-size: 0.8rem;
}
</style>

<style>
.ap-wallet-line,
.ap-wallet-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
  font-size: 0.9rem;
}
.ap-wallet-line.is-away,
.ap-wallet-banner.is-warn {
  border-color: var(--warning, #e0a43a);
}
.ap-wallet-text,
.ap-wallet-banner-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ap-wallet-switch {
  min-height: 36px;
  padding: 0 12px;
  white-space: nowrap;
}
.ap-wallet-banner {
  margin-bottom: 10px;
}
.ap-recovery-steps {
  margin: 8px 0 12px;
  padding-left: 20px;
  color: var(--text-muted);
  font-size: 0.9rem;
  display: grid;
  gap: 4px;
}
.ap-recovery-actions {
  display: grid;
  gap: 8px;
}
</style>

<style>
.ap-wheel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
}
.ap-wheel-text {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.ap-wheel-text small {
  color: var(--text-muted);
  font-size: 0.8rem;
}
.ap-wheel-btn {
  min-height: 40px;
  white-space: nowrap;
}
</style>

<style>
.picker-caution {
  color: var(--warning, #e0a43a);
}
</style>

<style>
.picker-hint-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.picker-hint-row .picker-chip-hint {
  flex: 1;
  margin: 0;
}
.picker-refresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--border-soft);
  border-radius: 999px;
  background: var(--surface-hover);
  color: var(--accent-text);
  font-size: 0.85rem;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.picker-refresh:disabled {
  opacity: 0.6;
  cursor: progress;
}
.picker-rank {
  margin-right: 6px;
  color: var(--text-muted);
  font-size: 0.8em;
  font-weight: 700;
}
.picker-score {
  display: inline-block;
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  vertical-align: middle;
}
.picker-score.is-good {
  background: rgba(46, 204, 113, 0.16);
  color: #4ade80;
}
.picker-score.is-ok {
  background: rgba(224, 164, 58, 0.16);
  color: #e0a43a;
}
.picker-score.is-low {
  background: rgba(150, 150, 170, 0.18);
  color: var(--text-muted);
}
/* The reasons are the point of this list, so let them wrap instead of cutting them off. */
.manage-row .asset-main .picker-reco-sub {
  overflow: visible;
  text-overflow: clip;
  white-space: normal;
}
</style>

<style>
/* Privacy mode: each amount becomes a soft bar in its own colour, so screenshots are safe to share. */
.amounts-hidden .balance-value,
.amounts-hidden .balance-fiat,
.amounts-hidden .asset-value,
.amounts-hidden .asset-sub,
.amounts-hidden .token-amount,
.amounts-hidden .locked-token-amount,
.amounts-hidden .tx-amount,
.amounts-hidden .orders-cell:nth-child(3),
.amounts-hidden .orders-pnl-summary strong,
.amounts-hidden [data-private] {
  font-size: 0 !important;
}
.amounts-hidden .balance-value > :not(.delta),
.amounts-hidden .balance-fiat > :not(.delta),
.amounts-hidden .asset-value > :not(.delta),
.amounts-hidden .asset-sub > :not(.delta),
.amounts-hidden .token-amount > :not(.delta),
.amounts-hidden .locked-token-amount > :not(.delta),
.amounts-hidden .tx-amount > :not(.delta),
.amounts-hidden .orders-cell:nth-child(3) > :not(.delta),
.amounts-hidden .orders-pnl-summary strong > :not(.delta),
.amounts-hidden [data-private] > :not(.delta) {
  display: none !important;
}
.amounts-hidden .balance-value::after,
.amounts-hidden .balance-fiat::after,
.amounts-hidden .asset-value::after,
.amounts-hidden .asset-sub::after,
.amounts-hidden .token-amount::after,
.amounts-hidden .locked-token-amount::after,
.amounts-hidden .tx-amount::after,
.amounts-hidden .orders-cell:nth-child(3)::after,
.amounts-hidden .orders-pnl-summary strong::after,
.amounts-hidden [data-private]::after {
  content: '';
  display: inline-block;
  width: var(--mask-w);
  height: var(--mask-h);
  border-radius: 999px;
  background: currentColor;
  opacity: 0.2;
  vertical-align: middle;
}
.amounts-hidden .balance-value { --mask-w: 150px; --mask-h: 30px; }
.amounts-hidden .balance-fiat { --mask-w: 72px; --mask-h: 12px; }
.amounts-hidden .asset-value { --mask-w: 52px; --mask-h: 12px; }
.amounts-hidden .asset-sub { --mask-w: 76px; --mask-h: 9px; }
.amounts-hidden .token-amount { --mask-w: 140px; --mask-h: 26px; }
.amounts-hidden .locked-token-amount { --mask-w: 72px; --mask-h: 11px; }
.amounts-hidden .tx-amount { --mask-w: 64px; --mask-h: 11px; }
.amounts-hidden .orders-cell:nth-child(3) { --mask-w: 44px; --mask-h: 11px; }
.amounts-hidden .orders-pnl-summary strong { --mask-w: 72px; --mask-h: 11px; }
.amounts-hidden [data-private] { --mask-w: 64px; --mask-h: 11px; }
.amounts-hidden .balance-value {
  align-self: center;
}
.amounts-hidden .balance-fiat .delta {
  font-size: 0.875rem;
  margin-left: 8px;
}
.amounts-hidden .balance-sub {
  display: none;
}
.amounts-hidden .private-blur,
.amounts-hidden .cauldron-tab-btn .tab-sub {
  filter: blur(9px);
  user-select: none;
}
</style>

<style>
.balance-card .balance-actions {
  display: flex;
}
.balance-card .balance-actions > .btn {
  flex: 1;
}
.balance-card .tools-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin-top: 8px;
  text-align: left;
}
.tools-toggle-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.tools-toggle-text small {
  font-weight: 400;
  opacity: 0.7;
}
.tools-toggle-caret {
  transition: transform 0.2s;
}
.tools-toggle[aria-expanded='true'] .tools-toggle-caret {
  transform: rotate(180deg);
}
@media (prefers-reduced-motion: reduce) {
  .tools-toggle-caret {
    transition: none;
  }
}
</style>

<style>
/* The logo's pale line art washes out on light backgrounds. */
.app-shell[data-theme='light'] .brand-logo {
  filter: brightness(0.55) saturate(2.6);
}
</style>
