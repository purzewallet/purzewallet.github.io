// WizardConnect signing. Reuses Purze's existing WalletConnect signer (lib/wcSigning.ts) and only
// adds what WizardConnect needs on top: a key per input chosen via `inputPaths`.
import {
  binToHex,
  decodeTransaction,
  encodeLockingBytecodeP2pkh,
  hexToBin,
  sha256,
} from '@bitauth/libauth';
import type { WcSignTransactionRequest } from '@bch-wc2/interfaces';
import { createSignedWcTransactionWithKeys } from '../wcSigning';
import type { PurzeWizardAdapter } from './adapter';
import { validateInputPaths, type WizardInputPath } from './paths';
import { reviveWcRequest } from './revive';

export type NormalizedSignRequest = {
  wc: WcSignTransactionRequest;
  inputPaths: WizardInputPath[];
};

/**
 * Accepts `{ transaction: WcTransactionObject, inputPaths }` (spec shape). The WcTransactionObject
 * itself is `{ transaction, sourceOutputs, broadcast?, userPrompt? }`. Validates everything a
 * dApp controls before any key is touched. Throws a descriptive Error.
 */
export function normalizeSignRequest(raw: unknown): NormalizedSignRequest {
  if (!raw || typeof raw !== 'object') throw new Error('Malformed sign request');
  const request = raw as { transaction?: unknown; inputPaths?: unknown };
  // Byte fields / amounts may arrive as hex strings, number arrays or numeric strings: fix shapes first.
  const wc = reviveWcRequest(request.transaction) as WcSignTransactionRequest | undefined;
  if (!wc || typeof wc !== 'object' || !('transaction' in wc) || !Array.isArray(wc.sourceOutputs)) {
    throw new Error('Sign request has no transaction / sourceOutputs');
  }
  const decoded = typeof wc.transaction === 'string' ? decodeTransaction(hexToBin(wc.transaction)) : wc.transaction;
  if (typeof decoded === 'string') throw new Error(`Invalid transaction: ${decoded}`);
  if (decoded.inputs.length === 0) throw new Error('Transaction has no inputs');
  if (wc.sourceOutputs.length !== decoded.inputs.length) {
    throw new Error(`sourceOutputs (${wc.sourceOutputs.length}) must match the number of inputs (${decoded.inputs.length})`);
  }
  const inputPaths = validateInputPaths(request.inputPaths, decoded.inputs.length);
  if (inputPaths.length === 0) throw new Error('inputPaths is empty: nothing for this wallet to sign');
  return { wc, inputPaths };
}

export type SignedWizardTransaction = { hex: string; txid: string; bytes: Uint8Array };

/**
 * Signs every input listed in `inputPaths` with the HD key at that path/index; every other input
 * is left untouched. P2PKH inputs must really be locked to the derived key (so a dApp cannot get
 * a signature from an unexpected key); contract inputs get their sig/pubkey placeholders filled.
 */
export function signWizardTransaction(request: NormalizedSignRequest, adapter: PurzeWizardAdapter): SignedWizardTransaction {
  const { wc, inputPaths } = request;
  const byInput = new Map<number, WizardInputPath>(inputPaths.map((entry) => [entry[0], entry]));

  const keyForInput = (inputIndex: number) => {
    const entry = byInput.get(inputIndex);
    if (!entry) return undefined; // not ours: leave untouched
    const key = adapter.getSigningKey(entry[1], entry[2]);
    const lockingBytecodeHex = binToHex(encodeLockingBytecodeP2pkh(key.publicKeyHash));
    const source = wc.sourceOutputs[inputIndex] as { contract?: unknown; lockingBytecode: Uint8Array };
    if (!source.contract && binToHex(source.lockingBytecode) !== lockingBytecodeHex) {
      throw new Error(`Input ${inputIndex} is not locked to ${entry[1]}/${entry[2]} of this wallet`);
    }
    return { privateKey: key.privateKey, pubkeyCompressed: key.pubkeyCompressed, lockingBytecodeHex };
  };

  const bytes = createSignedWcTransactionWithKeys(wc, keyForInput, { p2pkhSighashUtxos: true });
  const txid = binToHex(sha256.hash(sha256.hash(bytes)).reverse());
  return { hex: binToHex(bytes), txid, bytes };
}
