// Everything the sign-request dialog shows, computed from the request (pure; no keys needed).
import { binToHex, decodeTransaction, hexToBin, lockingBytecodeToCashAddress } from '@bitauth/libauth';
import type { WcSignTransactionRequest } from '@bch-wc2/interfaces';
import { describeInputPath, fullPathOf, type WizardInputPath } from './paths';

export type PreviewToken = { category: string; amount: bigint; nft?: { capability: string; commitment: string } };

export type PreviewInput = {
  index: number;
  valueSats: bigint;
  token?: PreviewToken;
  /** "Input 0: defi / 12", or null if the dApp did not ask this wallet to sign it. */
  pathLabel: string | null;
  fullPath: string | null;
  isContract: boolean;
};

export type PreviewOutput = { index: number; address: string; valueSats: bigint; token?: PreviewToken };

export type TransactionPreview = {
  inputs: PreviewInput[];
  outputs: PreviewOutput[];
  totalInSats: bigint;
  totalOutSats: bigint;
  feeSats: bigint;
  broadcast: boolean;
  userPrompt?: string;
};

type AnyToken = { amount: bigint; category: Uint8Array; nft?: { capability: string; commitment: Uint8Array } } | undefined;

function toPreviewToken(token: AnyToken): PreviewToken | undefined {
  if (!token) return undefined;
  return {
    category: binToHex(token.category),
    amount: token.amount,
    nft: token.nft ? { capability: token.nft.capability, commitment: binToHex(token.nft.commitment) } : undefined,
  };
}

export function buildTransactionPreview(
  wc: WcSignTransactionRequest,
  inputPaths: readonly WizardInputPath[],
  addressPrefix: 'bitcoincash' | 'bchtest' = 'bitcoincash',
): TransactionPreview {
  const decoded = typeof wc.transaction === 'string' ? decodeTransaction(hexToBin(wc.transaction)) : wc.transaction;
  if (typeof decoded === 'string') throw new Error(`Invalid transaction: ${decoded}`);
  const byInput = new Map(inputPaths.map((entry) => [entry[0], entry]));

  const inputs: PreviewInput[] = wc.sourceOutputs.map((source, index) => {
    const entry = byInput.get(index);
    const s = source as { valueSatoshis: bigint; token?: AnyToken; contract?: unknown };
    return {
      index,
      valueSats: s.valueSatoshis,
      token: toPreviewToken(s.token),
      pathLabel: entry ? describeInputPath(entry) : null,
      fullPath: entry ? fullPathOf(entry[1], entry[2]) : null,
      isContract: !!s.contract,
    };
  });

  const outputs: PreviewOutput[] = decoded.outputs.map((output, index) => {
    const encoded = lockingBytecodeToCashAddress({ bytecode: output.lockingBytecode, prefix: addressPrefix, tokenSupport: !!output.token });
    return {
      index,
      address: typeof encoded === 'string' ? `Non-standard script (${binToHex(output.lockingBytecode).slice(0, 24)}...)` : encoded.address,
      valueSats: output.valueSatoshis,
      token: toPreviewToken(output.token as AnyToken),
    };
  });

  const totalInSats = inputs.reduce((sum, input) => sum + input.valueSats, 0n);
  const totalOutSats = outputs.reduce((sum, output) => sum + output.valueSats, 0n);
  return {
    inputs,
    outputs,
    totalInSats,
    totalOutSats,
    feeSats: totalInSats - totalOutSats,
    broadcast: !!(wc as { broadcast?: boolean }).broadcast,
    userPrompt: (wc as { userPrompt?: string }).userPrompt,
  };
}
