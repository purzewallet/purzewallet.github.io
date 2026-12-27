// WizardConnect session store. Mirrors the shape of Purze's WalletConnect handling (pending
// proposals, pending requests, persisted sessions) but lives in its own module so App.vue only
// wires it up. All side effects (wallet access, relay transport, broadcast, storage) are injected,
// which keeps the logic unit-testable without a network.
import { computed, ref } from 'vue';
import type { PurzeWizardAdapter } from '../lib/wizardconnect/adapter';
import { WIZARD_PATHS } from '../lib/wizardconnect/paths';
import type { TransactionPreview } from '../lib/wizardconnect/preview';
import type { NormalizedSignRequest } from '../lib/wizardconnect/signing';
import type { TransportFactory, WizardTransport } from '../lib/wizardconnect/transport';
import { domainMismatchWarning, hostOf, parseWizardConnectUri, type ParsedWizardUri } from '../lib/wizardconnect/uri';

export const WIZARD_SESSIONS_KEY = 'slim.wizardconnect.sessions.v1';
export const WIZARD_ENABLED_KEY = 'slim.wizardconnect.enabled.v1';
export const WIZARD_ACTIVITY_KEY = 'slim.wizardconnect.activity.v1';
export const WIZARD_XPUB_WARNED_KEY = 'slim.wizardconnect.xpubWarned.v1';

export const ERR_NEEDS_HD = 'WizardConnect requires an HD wallet. Use WalletConnect for this wallet, or switch to an HD wallet.';
export const ERR_NO_MESSAGE_SIGNING = 'WizardConnect does not support message signing. Use WalletConnect for message signing.';
export const ERR_REJECTED = 'User rejected the request';

export type WizardWalletContext = {
  walletName: string;
  kind: 'hd' | 'single';
  network: 'mainnet' | 'testnet';
  getMnemonic: () => string | null;
};

export type StoredWizardSession = {
  id: string;
  walletName: string;
  uri: string;
  salt: string;
  dappName: string;
  dappUrl?: string;
  dappIcon?: string;
  uriHost: string;
  relay: string;
  connectedAt: number;
};

export type WizardSessionStatus = 'connecting' | 'connected' | 'inactive' | 'error';
export type WizardSession = StoredWizardSession & { status: WizardSessionStatus; error?: string; domainWarning?: string | null };

export type PendingConnect = {
  id: string;
  parsed: ParsedWizardUri;
  warnings: string[];
  /** True until the user has seen the one-time xpub disclosure. */
  firstConnect: boolean;
};

export type PendingSign = {
  id: string;
  sessionId: string;
  requestId: string;
  dappName: string;
  request: NormalizedSignRequest;
  preview: TransactionPreview;
};

export type ActivityEntry = {
  at: number;
  dapp: string;
  kind: 'connect' | 'disconnect' | 'sign' | 'reject' | 'error';
  detail: string;
  txid?: string;
};

export type WizardStoreDeps = {
  getWallet: () => WizardWalletContext | null;
  transportFactory?: TransportFactory;
  /** Broadcast a signed transaction (only when the dApp asked for it). */
  broadcast?: (bytes: Uint8Array) => Promise<void>;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  walletIcon?: string;
  notify?: (message: string) => void;
};

const MAX_PENDING_CONNECTS = 5;
const MAX_PENDING_SIGNS = 10;
const MAX_ACTIVITY = 50;

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function randomId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  c?.getRandomValues?.(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createWizardConnectStore(deps: WizardStoreDeps) {
  const storage = deps.storage ?? (typeof localStorage !== 'undefined' ? localStorage : memoryStorage());
  const notify = deps.notify ?? (() => undefined);
  const walletIcon = deps.walletIcon ?? '';

  const transports = new Map<string, WizardTransport>();
  const adapters = new Map<string, PurzeWizardAdapter>();

  const readJson = <T,>(key: string, fallback: T): T => {
    try {
      const raw = storage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const writeJson = (key: string, value: unknown) => {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage full/unavailable: sessions simply will not survive a reload.
    }
  };

  const enabled = ref(storage.getItem(WIZARD_ENABLED_KEY) !== 'false');
  const sessions = ref<WizardSession[]>(
    readJson<StoredWizardSession[]>(WIZARD_SESSIONS_KEY, []).map((s) => ({ ...s, status: 'inactive' as WizardSessionStatus })),
  );
  const pendingConnects = ref<PendingConnect[]>([]);
  const pendingSigns = ref<PendingSign[]>([]);
  const activity = ref<ActivityEntry[]>(readJson<ActivityEntry[]>(WIZARD_ACTIVITY_KEY, []));
  const lastConnected = ref<WizardSession | null>(null);

  const pendingConnect = computed(() => pendingConnects.value[0] ?? null);
  const pendingSign = computed(() => pendingSigns.value[0] ?? null);
  const pendingCount = computed(() => pendingConnects.value.length + pendingSigns.value.length);
  const liveSessions = computed(() => sessions.value.filter((s) => s.status === 'connected' || s.status === 'connecting'));

  function persistSessions() {
    const stored: StoredWizardSession[] = sessions.value.map(({ status: _s, error: _e, domainWarning: _d, ...rest }) => rest);
    writeJson(WIZARD_SESSIONS_KEY, stored);
  }
  function log(entry: Omit<ActivityEntry, 'at'>) {
    activity.value = [{ at: Date.now(), ...entry }, ...activity.value].slice(0, MAX_ACTIVITY);
    writeJson(WIZARD_ACTIVITY_KEY, activity.value);
  }
  const findSession = (id: string) => sessions.value.find((s) => s.id === id);
  const patchSession = (id: string, patch: Partial<WizardSession>) => {
    sessions.value = sessions.value.map((s) => (s.id === id ? { ...s, ...patch } : s));
  };

  // ---- pairing -------------------------------------------------------------------------------
  /** Validates and queues a pairing URI for approval. Never connects by itself. */
  function beginPairing(uriInput: string): PendingConnect {
    if (!enabled.value) throw new Error('WizardConnect is turned off in Settings > dApps.');
    const wallet = deps.getWallet();
    if (!wallet) throw new Error('Select a wallet before pairing.');
    if (wallet.kind !== 'hd') throw new Error(ERR_NEEDS_HD);

    const parsed = parseWizardConnectUri(uriInput);
    if (sessions.value.some((s) => s.uri === parsed.raw && s.walletName === wallet.walletName)) {
      throw new Error('This pairing link is already connected.');
    }
    if (pendingConnects.value.length >= MAX_PENDING_CONNECTS) throw new Error('Too many pending connection approvals.');

    const warnings: string[] = [];
    if (wallet.network !== 'mainnet') {
      warnings.push('You are on chipnet/testnet. Most WizardConnect dApps (including Cauldron) only support mainnet.');
    }
    const pending: PendingConnect = {
      id: randomId(),
      parsed,
      warnings,
      firstConnect: storage.getItem(WIZARD_XPUB_WARNED_KEY) !== 'true',
    };
    pendingConnects.value = [...pendingConnects.value, pending];
    return pending;
  }

  function rejectConnect(id: string) {
    pendingConnects.value = pendingConnects.value.filter((p) => p.id !== id);
  }

  async function buildAdapter(wallet: WizardWalletContext, salt: string): Promise<PurzeWizardAdapter> {
    const { createPurzeWizardAdapter } = await import('../lib/wizardconnect/adapter');
    return createPurzeWizardAdapter({
      getMnemonic: () => {
        const mnemonic = wallet.getMnemonic();
        if (!mnemonic) throw new Error('Wallet seed is not available');
        return mnemonic;
      },
      walletName: 'Purze Wallet',
      walletIcon,
      network: wallet.network,
      sessionSalt: salt,
    });
  }

  function handlersFor(sessionId: string) {
    return {
      onSignTransactionRequest: (req: { requestId: string; transaction: unknown; inputPaths: unknown }) =>
        void handleSignRequest(sessionId, req.requestId, { transaction: req.transaction, inputPaths: req.inputPaths }),
      onSignCancel: (requestId: string) => cancelPendingSign(sessionId, requestId),
      onUnsupportedRequest: (req: { requestId: string; method: string }) => void handleUnsupported(sessionId, req.requestId, req.method),
      onDappInfo: (info: { name?: string; url?: string; icon?: string }) => {
        const session = findSession(sessionId);
        if (!session) return;
        patchSession(sessionId, {
          dappName: info.name || session.dappName,
          dappUrl: info.url || session.dappUrl,
          dappIcon: info.icon || session.dappIcon,
          domainWarning: domainMismatchWarning(session.uriHost ? `https://${session.uriHost}` : undefined, info.url),
        });
        persistSessions();
      },
      onClosed: () => {
        void teardown(sessionId, { remove: true, reason: 'dApp disconnected' });
      },
    };
  }

  // Sessions whose transport is being opened, so overlapping restores never open a second one.
  const opening = new Set<string>();

  async function openTransport(session: WizardSession, wallet: WizardWalletContext) {
    opening.add(session.id);
    const adapter = await buildAdapter(wallet, session.salt);
    adapters.set(session.id, adapter);
    patchSession(session.id, { status: 'connecting', error: undefined });
    try {
      const factory = deps.transportFactory ?? (await import('../lib/wizardconnect/transport')).createLibraryTransport;
      const transport = await factory({ uri: session.uri, adapter, handlers: handlersFor(session.id) });
      transports.set(session.id, transport);
      await transport.connect();
      patchSession(session.id, { status: 'connected' });
    } catch (error) {
      adapters.delete(session.id);
      transports.delete(session.id);
      patchSession(session.id, { status: 'error', error: error instanceof Error ? error.message : 'Connection failed' });
      throw error;
    } finally {
      opening.delete(session.id);
    }
  }

  /** Approve: creates + persists the session and opens the encrypted relay connection. */
  async function approveConnect(id: string): Promise<WizardSession> {
    const pending = pendingConnects.value.find((p) => p.id === id);
    if (!pending) throw new Error('This connection request is no longer pending.');
    const wallet = deps.getWallet();
    if (!wallet) throw new Error('Select a wallet before pairing.');
    if (wallet.kind !== 'hd') throw new Error(ERR_NEEDS_HD);

    const { parsed } = pending;
    const session: WizardSession = {
      id: randomId(),
      walletName: wallet.walletName,
      uri: parsed.raw,
      salt: randomId(),
      dappName: parsed.name || hostOf(parsed.url) || 'Unknown dApp',
      dappUrl: parsed.url,
      dappIcon: parsed.icon,
      uriHost: hostOf(parsed.url),
      relay: parsed.relays[0] ?? '',
      connectedAt: Date.now(),
      status: 'connecting',
    };
    sessions.value = [...sessions.value, session];
    rejectConnect(id);
    await openTransport(session, wallet).catch((error) => {
      sessions.value = sessions.value.filter((s) => s.id !== session.id);
      throw error;
    });
    persistSessions();
    storage.setItem(WIZARD_XPUB_WARNED_KEY, 'true');
    lastConnected.value = findSession(session.id) ?? null;
    log({ dapp: session.dappName, kind: 'connect', detail: session.relay ? `Connected via ${session.relay}` : 'Connected via the default relay' });
    notify(`Connected to ${session.dappName} via WizardConnect`);
    return findSession(session.id)!;
  }

  // ---- requests ------------------------------------------------------------------------------
  async function respondError(sessionId: string, requestId: string, message: string) {
    try {
      await transports.get(sessionId)?.respondError(requestId, message);
    } catch {
      // The relay may be gone; nothing more to do.
    }
  }

  async function handleSignRequest(sessionId: string, requestId: string, raw: unknown) {
    const session = findSession(sessionId);
    if (!session) return;
    const wallet = deps.getWallet();
    try {
      if (!wallet || wallet.walletName !== session.walletName) throw new Error('The wallet for this session is not active.');
      if (wallet.kind !== 'hd') throw new Error(ERR_NEEDS_HD);
      if (pendingSigns.value.length >= MAX_PENDING_SIGNS) throw new Error('Too many pending signing requests.');
      const [{ normalizeSignRequest }, { buildTransactionPreview }] = await Promise.all([
        import('../lib/wizardconnect/signing'),
        import('../lib/wizardconnect/preview'),
      ]);
      const request = normalizeSignRequest(raw);
      const preview = buildTransactionPreview(request.wc, request.inputPaths, wallet.network === 'mainnet' ? 'bitcoincash' : 'bchtest');
      if (preview.feeSats < 0n) throw new Error('Transaction outputs exceed inputs.');
      pendingSigns.value = [
        ...pendingSigns.value,
        { id: `${sessionId}:${requestId}`, sessionId, requestId, dappName: session.dappName, request, preview },
      ];
      notify(`${session.dappName} wants you to sign a transaction.`);
    } catch (error) {
      console.error('[wizardconnect] sign request failed', error);
      const message = error instanceof Error ? error.message : 'Invalid sign request';
      log({ dapp: session.dappName, kind: 'error', detail: message });
      await respondError(sessionId, requestId, message);
    }
  }

  async function handleUnsupported(sessionId: string, requestId: string, method: string) {
    const session = findSession(sessionId);
    log({ dapp: session?.dappName ?? 'Unknown dApp', kind: 'error', detail: `Unsupported request: ${method}` });
    const isMessage = /sign.?message|personal_sign/i.test(method);
    await respondError(sessionId, requestId, isMessage ? ERR_NO_MESSAGE_SIGNING : `Unsupported WizardConnect request: ${method}`);
    if (isMessage) notify(ERR_NO_MESSAGE_SIGNING);
  }

  function cancelPendingSign(sessionId: string, requestId: string) {
    pendingSigns.value = pendingSigns.value.filter((p) => !(p.sessionId === sessionId && p.requestId === requestId));
  }

  async function approveSign(id: string) {
    const pending = pendingSigns.value.find((p) => p.id === id);
    if (!pending) return;
    const adapter = adapters.get(pending.sessionId);
    const transport = transports.get(pending.sessionId);
    try {
      if (!adapter || !transport) throw new Error('Session is not connected.');
      const { signWizardTransaction } = await import('../lib/wizardconnect/signing');
      const signed = signWizardTransaction(pending.request, adapter);
      if (pending.preview.broadcast) {
        if (!deps.broadcast) throw new Error('Broadcasting is not available.');
        await deps.broadcast(signed.bytes);
      }
      await transport.respondSigned(pending.requestId, signed.hex);
      log({ dapp: pending.dappName, kind: 'sign', detail: `Signed ${pending.request.inputPaths.length} input(s)`, txid: signed.txid });
    } catch (error) {
      console.error('[wizardconnect] signing failed', error);
      const message = error instanceof Error ? error.message : 'Signing failed';
      log({ dapp: pending.dappName, kind: 'error', detail: message });
      await respondError(pending.sessionId, pending.requestId, message);
      throw error;
    } finally {
      cancelPendingSign(pending.sessionId, pending.requestId);
    }
  }

  async function rejectSign(id: string) {
    const pending = pendingSigns.value.find((p) => p.id === id);
    if (!pending) return;
    cancelPendingSign(pending.sessionId, pending.requestId);
    log({ dapp: pending.dappName, kind: 'reject', detail: 'You rejected a signing request' });
    await respondError(pending.sessionId, pending.requestId, ERR_REJECTED);
  }

  // ---- lifecycle -----------------------------------------------------------------------------
  async function teardown(sessionId: string, opts: { remove: boolean; reason: string }) {
    const session = findSession(sessionId);
    const transport = transports.get(sessionId);
    transports.delete(sessionId);
    adapters.delete(sessionId);
    pendingSigns.value = pendingSigns.value.filter((p) => p.sessionId !== sessionId);
    try {
      await transport?.disconnect();
    } catch {
      // Closing a dead relay is best effort.
    }
    if (opts.remove) {
      sessions.value = sessions.value.filter((s) => s.id !== sessionId);
      persistSessions();
      if (session) log({ dapp: session.dappName, kind: 'disconnect', detail: opts.reason });
    } else {
      patchSession(sessionId, { status: 'inactive' });
    }
  }

  /** User disconnect: closes the relay AND removes the session. */
  const disconnect = (sessionId: string) => teardown(sessionId, { remove: true, reason: 'Disconnected by you' });

  /** Called after a wallet is unlocked/selected: reconnects that wallet's saved sessions. */
  async function restoreSessions() {
    if (!enabled.value) return;
    const wallet = deps.getWallet();
    if (!wallet || wallet.kind !== 'hd') {
      await suspendAll();
      return;
    }
    // Sessions of other wallets stay saved but are not connected.
    await Promise.all(
      sessions.value
        .filter((s) => s.walletName !== wallet.walletName && transports.has(s.id))
        .map((s) => teardown(s.id, { remove: false, reason: 'wallet switched' })),
    );
    await Promise.all(
      sessions.value
        .filter((s) => s.walletName === wallet.walletName && !transports.has(s.id) && !opening.has(s.id))
        .map((s) => openTransport(s, wallet).catch(() => undefined)),
    );
  }

  /** Stops relay connections without forgetting sessions (wallet locked / switched away). */
  async function suspendAll() {
    await Promise.all(sessions.value.filter((s) => transports.has(s.id)).map((s) => teardown(s.id, { remove: false, reason: 'suspended' })));
  }

  async function setEnabled(value: boolean) {
    enabled.value = value;
    storage.setItem(WIZARD_ENABLED_KEY, value ? 'true' : 'false');
    if (!value) {
      pendingConnects.value = [];
      await Promise.all(sessions.value.map((s) => teardown(s.id, { remove: true, reason: 'WizardConnect turned off' })));
    } else {
      await restoreSessions();
    }
  }

  const sessionFor = (host: string) =>
    sessions.value.find((s) => (hostOf(s.dappUrl) === host || s.uriHost === host) && s.status === 'connected') ?? null;

  /** A wallet was renamed: keep its saved dApp sessions attached to it under the new name. */
  function renameWallet(oldName: string, newName: string) {
    if (!sessions.value.some((s) => s.walletName === oldName)) return;
    sessions.value = sessions.value.map((s) => (s.walletName === oldName ? { ...s, walletName: newName } : s));
    persistSessions();
  }

  return {
    // state
    enabled, sessions, pendingConnects, pendingSigns, activity, lastConnected,
    pendingConnect, pendingSign, pendingCount, liveSessions,
    // actions
    beginPairing, approveConnect, rejectConnect, approveSign, rejectSign, disconnect,
    restoreSessions, suspendAll, setEnabled, sessionFor, renameWallet,
    // exposed for the transport glue / tests
    handleSignRequest, handleUnsupported,
    paths: WIZARD_PATHS,
  };
}

export type WizardConnectStore = ReturnType<typeof createWizardConnectStore>;
