// One long-lived Cauldron pool connection per open swap sheet.
//
// The one-shot loader in cauldronLimitOrders.ts opens a websocket, subscribes, waits for the first
// message and disconnects. Doing that every few seconds is heavy on a server we do not run. This feed
// connects once and re-uses the connection:
//  - a refresh re-subscribes on the SAME connection to get a fresh snapshot of the pools;
//  - if the server pushes anything else for this token, it is treated as "pools changed" and
//    triggers one (rate-limited) refresh, so no timer is needed while the feed is lively;
//  - if re-subscribing on the open connection fails or times out, the connection is dropped and
//    one fresh connection is tried, so this can never be worse than the one-shot loader.
// Failures are reported through `onError`; `refresh()` itself never throws.
import { ElectrumClient, type ElectrumClientEvents, type RPCNotification } from '@electrum-cash/network';
import { ElectrumWebSocket } from '@electrum-cash/web-socket';
import ExchangeLab from '@cashlab/cauldron/exchange-lab.js';
import type { PoolV0 } from '@cashlab/cauldron';
import {
  CAULDRON_ELECTRUM_VERSION,
  CAULDRON_POOL_METHOD,
  CAULDRON_ROSTRUM_HOST,
  CAULDRON_ROSTRUM_PORT,
  CONNECTION_TIMEOUT_MS,
  CauldronPoolFeedError,
  isRecord,
  parsePool,
  withTimeout,
} from './cauldronLimitOrders';

/** Pushed updates closer together than this are folded into one refresh. */
const PUSH_REFRESH_MIN_GAP_MS = 2_000;
const PUSH_DEBOUNCE_MS = 400;

export interface PoolFeedHandlers {
  onPools: (pools: PoolV0[], exlab: ExchangeLab) => void;
  onError: (message: string) => void;
}

type PendingInitial = {
  resolve: (pools: PoolV0[]) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class CauldronPoolFeed {
  readonly exlab = new ExchangeLab();
  private client: ElectrumClient<ElectrumClientEvents> | null = null;
  private subscribed = false;
  private pending: PendingInitial | null = null;
  private inFlight: Promise<boolean> | null = null;
  private closed = false;
  private lastRefreshAt = 0;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly category: string,
    private readonly handlers: PoolFeedHandlers,
  ) {}

  get connected(): boolean {
    return this.client !== null && !this.closed;
  }

  /** Fetches a fresh pool snapshot. Resolves true on success, false after reporting an error. */
  refresh(): Promise<boolean> {
    if (this.closed) return Promise.resolve(false);
    if (!this.inFlight) {
      this.inFlight = this.run().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  close() {
    this.closed = true;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = null;
    this.failPending(new CauldronPoolFeedError('Pool feed closed'));
    void this.dropClient();
  }

  private async run(): Promise<boolean> {
    let lastError: unknown;
    // Attempt 0 re-uses the open connection (if any); attempt 1 starts from a clean connection.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.closed) return false;
      try {
        const pools = await this.fetchSnapshot();
        if (this.closed) return false;
        this.lastRefreshAt = Date.now();
        this.handlers.onPools(pools, this.exlab);
        return true;
      } catch (error) {
        lastError = error;
        await this.dropClient();
      }
    }
    if (!this.closed) {
      this.handlers.onError(lastError instanceof Error ? lastError.message : String(lastError));
    }
    return false;
  }

  private async fetchSnapshot(): Promise<PoolV0[]> {
    if (!this.client) await this.connect();
    const client = this.client;
    if (!client || this.closed) throw new CauldronPoolFeedError('Pool feed closed');

    const initial = this.waitForInitial();
    try {
      if (this.subscribed) {
        // Best effort: not every server offers an unsubscribe for this method.
        try {
          await client.unsubscribe(CAULDRON_POOL_METHOD, 2, this.category);
        } catch {
          // the re-subscribe below decides whether the connection is still usable
        }
      }
      const result: unknown = await client.subscribe(CAULDRON_POOL_METHOD, 2, this.category);
      if (result instanceof Error) throw result;
      this.subscribed = true;
    } catch (error) {
      this.failPending(error);
      await initial.catch(() => undefined);
      throw new CauldronPoolFeedError(`Could not subscribe to Cauldron pools: ${error instanceof Error ? error.message : String(error)}`);
    }
    return initial;
  }

  private async connect() {
    const socket = new ElectrumWebSocket(CAULDRON_ROSTRUM_HOST, {
      port: CAULDRON_ROSTRUM_PORT,
      encrypted: true,
      timeoutInMilliSeconds: CONNECTION_TIMEOUT_MS,
    });
    const client = new ElectrumClient<ElectrumClientEvents>(
      'purze-swap',
      CAULDRON_ELECTRUM_VERSION,
      socket,
      { useBigInt: true },
    );
    client.on('notification', this.onNotification);
    try {
      await withTimeout(client.connect(), CONNECTION_TIMEOUT_MS, 'Timed out connecting to Cauldron');
    } catch (error) {
      client.removeListener('notification', this.onNotification);
      try {
        await client.disconnect(true, false);
      } catch {
        // already down
      }
      throw error instanceof CauldronPoolFeedError
        ? error
        : new CauldronPoolFeedError(`Could not load Cauldron pools: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (this.closed) {
      client.removeListener('notification', this.onNotification);
      try {
        await client.disconnect(true, false);
      } catch {
        // ignore
      }
      return;
    }
    this.client = client;
    this.subscribed = false;
  }

  private waitForInitial(): Promise<PoolV0[]> {
    this.failPending(new CauldronPoolFeedError('Superseded by a newer request'));
    return new Promise<PoolV0[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.timer === timer) this.pending = null;
        reject(new CauldronPoolFeedError('Timed out waiting for Cauldron pool data'));
      }, CONNECTION_TIMEOUT_MS);
      this.pending = { resolve, reject, timer };
    });
  }

  private failPending(error: unknown) {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    clearTimeout(pending.timer);
    pending.reject(error);
  }

  private readonly onNotification = (notification: RPCNotification) => {
    if (notification.method !== CAULDRON_POOL_METHOD || !Array.isArray(notification.params)) return;
    const [version, subscribedCategory, rawEvent] = notification.params;
    const isVersion2 = (version as unknown) === 2 || (version as unknown) === 2n;
    if (!isVersion2 || subscribedCategory !== this.category || !isRecord(rawEvent)) return;

    if (rawEvent.type === 'initial' && Array.isArray(rawEvent.utxos)) {
      const pending = this.pending;
      if (!pending) return;
      this.pending = null;
      clearTimeout(pending.timer);
      try {
        pending.resolve(rawEvent.utxos
          .map((utxo) => parsePool(this.exlab, utxo, this.category))
          .filter((pool): pool is PoolV0 => pool !== null));
      } catch (error) {
        pending.reject(error);
      }
      return;
    }

    // Anything else for this token means the pools changed on the server: refresh once, soon.
    if (this.pushTimer || this.closed) return;
    const wait = Math.max(PUSH_DEBOUNCE_MS, PUSH_REFRESH_MIN_GAP_MS - (Date.now() - this.lastRefreshAt));
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      void this.refresh();
    }, wait);
  };

  private async dropClient() {
    const client = this.client;
    this.client = null;
    this.subscribed = false;
    if (!client) return;
    client.removeListener('notification', this.onNotification);
    try {
      await client.disconnect(true, false);
    } catch {
      // already disconnected
    }
  }
}

export function openCauldronPoolFeed(category: string, handlers: PoolFeedHandlers): CauldronPoolFeed {
  if (!/^[0-9a-f]{64}$/i.test(category)) throw new Error('Invalid CashToken category');
  return new CauldronPoolFeed(category, handlers);
}
