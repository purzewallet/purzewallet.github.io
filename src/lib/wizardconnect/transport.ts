// The ONLY file that talks to @wizardconnect/wallet.
//
// Written against the official docs (https://wizardconnect-456f57.gitlab.io/wallet/):
//   const manager = new WalletConnectionManager(adapter);   // ONE argument
//   const connectionId = manager.connect(uri);              // returns a string id, synchronously
//   manager.on('pendingSignRequest', ({ connectionId, request }) => ...)
//   manager.sendSignResponse(connectionId, sequence, signedTxHex) / sendSignError(...)
//   manager.on('signCancelled' | 'remoteDisconnect' | 'connectionsChanged' | 'connectionStatusChanged')
// The earlier version treated connect() as returning an object and listened on it, so no event ever
// arrived and the dApp never saw the wallet. Relay key, handshake (wallet_ready / dapp_ready),
// NIP-44 transport and chunking all live inside the library.
import type { PurzeWizardAdapter } from './adapter';
import { isWizardPathName, type WizardPathName } from './paths';

export type TransportHandlers = {
  /** dApp asked for a transaction signature (`sign_transaction_request`). */
  onSignTransactionRequest(request: { requestId: string; transaction: unknown; inputPaths: unknown }): void;
  /** dApp cancelled a pending request (`sign_cancel`). */
  onSignCancel(requestId: string): void;
  /** dApp sent anything this wallet does not support (e.g. a generic signMessage). */
  onUnsupportedRequest(request: { requestId: string; method: string }): void;
  /** dApp identity learned from the handshake (`dapp_ready`). */
  onDappInfo(info: { name?: string; url?: string; icon?: string }): void;
  /** Session ended by the dApp or the relay dropped for good. */
  onClosed(reason?: string): void;
};

export interface WizardTransport {
  /** Handshake: wallet_ready, supported_protocols, hdwalletv1 negotiation. */
  connect(): Promise<void>;
  respondSigned(requestId: string, signedTransactionHex: string): Promise<void>;
  respondError(requestId: string, message: string): Promise<void>;
  /** Tears down the relay subscription and closes the session. */
  disconnect(): Promise<void>;
}

export type TransportFactory = (args: {
  uri: string;
  adapter: PurzeWizardAdapter;
  handlers: TransportHandlers;
}) => Promise<WizardTransport>;

/* eslint-disable @typescript-eslint/no-explicit-any */
// Library DerivationPath enum values (numeric, wallet-internal): Receive = 0, Change = 1, Cauldron/defi = 7.
const PATH_BY_CHILD_INDEX: Record<number, WizardPathName> = { 0: 'receive', 1: 'change', 7: 'defi' };

function pathNameOf(path: unknown): WizardPathName {
  if (typeof path === 'string' && isWizardPathName(path)) return path;
  const name = typeof path === 'number' ? PATH_BY_CHILD_INDEX[path] : undefined;
  if (!name) throw new Error(`Unsupported WizardConnect derivation path: ${String(path)}`);
  return name;
}

const CONNECT_TIMEOUT_MS = 20_000;

export const createLibraryTransport: TransportFactory = async ({ uri, adapter, handlers }) => {
  const wallet: any = await import('@wizardconnect/wallet');

  const libAdapter = {
    walletName: adapter.walletName,
    walletIcon: adapter.walletIcon,
    // Must be stable per URI: Purze derives it from the seed plus the session's persisted salt.
    getRelayPrivateKey: (_uri: string) => adapter.getRelayPrivateKey(),
    getPublicKey: (path: unknown, index: bigint | number) => adapter.getPublicKey(pathNameOf(path), Number(index)),
    getXpub: (path: unknown) => adapter.getXpub(pathNameOf(path)),
    // Never called by the manager (it emits `pendingSignRequest` instead). Signing happens after the
    // user approves in Purze's review sheet, then respondSigned() sends the result.
    signTransaction: async () => {
      throw new Error('Purze signs after you approve the request in the wallet.');
    },
  };

  const manager: any = new wallet.WalletConnectionManager(libAdapter);
  // Keep the exact sequence the dApp used (it may be a large number) keyed by our string id.
  const sequences = new Map<string, unknown>();

  manager.on('pendingSignRequest', (event: any) => {
    const request = event?.request ?? event;
    const requestId = String(request.sequence);
    sequences.set(requestId, request.sequence);
    handlers.onSignTransactionRequest({ requestId, transaction: request.transaction, inputPaths: request.inputPaths });
  });
  manager.on('signCancelled', (_id: string, sequence: unknown) => {
    sequences.delete(String(sequence));
    handlers.onSignCancel(String(sequence));
  });
  manager.on('remoteDisconnect', (_id: string, reason: unknown, message?: string) => {
    handlers.onClosed(message || (typeof reason === 'string' ? reason : undefined));
  });

  // connect() returns the connection id right away; the relay connects in the background.
  const connectionId: string = manager.connect(uri);

  let lastDappName: string | null = null;
  const publishDappInfo = () => {
    const state = manager.getConnections?.()?.[connectionId];
    if (!state) return;
    if (state.dappName && state.dappName !== lastDappName) {
      lastDappName = state.dappName;
      handlers.onDappInfo({ name: state.dappName, icon: state.dappIcon ?? undefined });
    }
  };
  manager.on('connectionsChanged', publishDappInfo);

  const isConnected = () => manager.getConnections?.()?.[connectionId]?.status?.status === 'connected';

  return {
    async connect() {
      // Resolve once the relay socket is up; fail clearly if it never is.
      await new Promise<void>((resolve, reject) => {
        if (isConnected()) return resolve();
        const poll = setInterval(() => {
          if (isConnected()) done(resolve);
        }, 250);
        const timer = setTimeout(
          () => done(() => reject(new Error('Could not reach the WizardConnect relay. Check your connection, then get a fresh link from the dApp and try again.'))),
          CONNECT_TIMEOUT_MS,
        );
        const onStatus = (id: string, status: any) => {
          if (id === connectionId && status?.status === 'connected') done(resolve);
        };
        manager.on('connectionStatusChanged', onStatus);
        function done(finish: () => void) {
          clearInterval(poll);
          clearTimeout(timer);
          manager.off?.('connectionStatusChanged', onStatus);
          finish();
        }
      }).catch((error) => {
        try {
          manager.disconnect(connectionId);
        } catch {
          // Already gone.
        }
        throw error;
      });
      publishDappInfo();
    },
    async respondSigned(requestId, signedTransactionHex) {
      const sequence = sequences.get(requestId) ?? Number(requestId);
      sequences.delete(requestId);
      await manager.sendSignResponse(connectionId, sequence, signedTransactionHex);
    },
    async respondError(requestId, message) {
      const sequence = sequences.get(requestId) ?? Number(requestId);
      sequences.delete(requestId);
      await manager.sendSignError(connectionId, sequence, message);
    },
    async disconnect() {
      try {
        manager.disconnect(connectionId);
      } finally {
        manager.removeAllListeners?.();
      }
    },
  };
};
