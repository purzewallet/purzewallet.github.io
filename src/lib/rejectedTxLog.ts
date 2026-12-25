// Diagnostics only: remembers which coins a rejected trade tried to spend. Kept on this device.
// Holds public outpoints (txid:vout), never keys. Nothing here may throw into the trading code.

export const REJECTED_TX_LOG_KEY = 'purze_rejected_tx_log';
const MAX_ENTRIES = 30;

export type RejectedInput = {
  outpoint: string;
  source: 'wallet' | 'pool' | 'earlier-step' | 'unknown';
  /** Wallet coins only: was it still in the wallet's coin list when read again after the rejection? */
  stillListedByWallet?: boolean;
};

export type RejectedTx = {
  id: string;
  at: string;
  category: string;
  side: 'buy' | 'sell';
  amountRaw: string;
  /** 'snapshot' = pools passed in by the caller, 'fetched' = loaded for this attempt. */
  poolsFrom: 'snapshot' | 'fetched';
  /** Which transaction of a chain failed, counting from 1. */
  step: number;
  steps: number;
  error: string;
  inputs: RejectedInput[];
};

export function classifyInput(
  outpoint: string,
  wallet: ReadonlySet<string>,
  pools: ReadonlySet<string>,
  earlierTxids: ReadonlySet<string>,
): RejectedInput['source'] {
  if (wallet.has(outpoint)) return 'wallet';
  if (pools.has(outpoint)) return 'pool';
  return earlierTxids.has(outpoint.split(':')[0]) ? 'earlier-step' : 'unknown';
}

export function readRejectedTxLog(): RejectedTx[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(REJECTED_TX_LOG_KEY) ?? '[]');
    return Array.isArray(value) ? (value as RejectedTx[]) : [];
  } catch {
    return [];
  }
}

/** Adds an entry, or replaces the one with the same id. */
export function saveRejectedTx(entry: RejectedTx): void {
  try {
    const rest = readRejectedTxLog().filter((old) => old.id !== entry.id);
    localStorage.setItem(REJECTED_TX_LOG_KEY, JSON.stringify([entry, ...rest].slice(0, MAX_ENTRIES)));
  } catch {
    // Storage full or blocked: the console line below still has it.
  }
  console.warn('[purze] rejected trade inputs', entry);
}
