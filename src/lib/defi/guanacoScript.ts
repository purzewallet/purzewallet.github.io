import { GUANACO_FEE_TIERS, type GuanacoFee } from './guanacoMath';

/**
 * The Guanaco V1 pool script, rebuilt from the optimized CashAssembly in Guanaco's public docs
 * (github.com/guanaco-fi/docs, contract/GuanacoV1-CashAssembly.md).
 *
 * A pool's address is the hash of this script, which commits to the creator's withdrawal key hash and the
 * fee. So a pool the indexer lists can be checked without trusting the indexer: rebuild the script from the
 * claimed owner and a fee, and see whether it hashes to the pool's own locking bytecode. That also reveals
 * the true fee tier, whatever the indexer says.
 */

/** P2PKH locking bytecode of the fixed V1 buyback-and-burn allocation address. */
export const GUANACO_ALLOCATION_P2PKH = '76a914748e3dffdc1ab726e8d7d8d381e56034871fe62388ac';

function hexToBytes(hex: string): number[] {
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(hex)) throw new Error('Invalid hex');
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

export function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hexToBytes(hex));
}

export function bytesToHex(bytes: ArrayLike<number>): string {
  return Array.from(bytes as ArrayLike<number>, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Minimal Script-number encoding of a small non-negative integer, as a data push. */
function pushNumber(value: number): number[] {
  if (value >= 1 && value <= 16) return [0x50 + value];
  const bytes: number[] = [];
  let rest = value;
  while (rest > 0) {
    bytes.push(rest & 0xff);
    rest = Math.floor(rest / 256);
  }
  if (bytes[bytes.length - 1] & 0x80) bytes.push(0);
  return [bytes.length, ...bytes];
}

const OP = {
  IF: 0x63, ELSE: 0x67, ENDIF: 0x68, VERIFY: 0x69, DEPTH: 0x74, NIP: 0x77, DUP: 0x76, PICK: 0x79,
  EQUALVERIFY: 0x88, SUB1: 0x8c, ABS: 0x90, SUB: 0x94, MUL: 0x95, DIV: 0x96,
  LESSTHANOREQUAL: 0xa1, GREATERTHANOREQUAL: 0xa2, HASH160: 0xa9, CHECKSIG: 0xac,
  INPUTINDEX: 0xc0, UTXOVALUE: 0xc6, UTXOBYTECODE: 0xc7, TXVERSION: 0xc2, TXOUTPUTCOUNT: 0xc4,
  OUTPUTVALUE: 0xcc, OUTPUTBYTECODE: 0xcd, UTXOTOKENCATEGORY: 0xce, UTXOTOKENAMOUNT: 0xd0,
  OUTPUTTOKENCATEGORY: 0xd1, OUTPUTTOKENAMOUNT: 0xd3,
} as const;
const OP_2 = 0x52;
const OP_10 = 0x5a;

/** The fee fragment: `<denominator> OP_DIV`, preceded by `<numerator> OP_MUL` unless the numerator is one. */
function feeCalculation(fee: GuanacoFee): number[] {
  const out: number[] = [];
  if (fee.numerator !== 1n) out.push(...pushNumber(Number(fee.numerator)), OP.MUL);
  out.push(...pushNumber(Number(fee.denominator)), OP.DIV);
  return out;
}

/** The pool's redeem script for a creator's withdrawal key hash and a fee. */
export function guanacoRedeemScript(ownerPkhHex: string, fee: GuanacoFee): Uint8Array {
  if (!/^[0-9a-fA-F]{40}$/.test(ownerPkhHex)) throw new Error('Owner must be a 20-byte hash');
  const script = [
    OP.DEPTH, OP.IF,
    OP.DUP, OP.HASH160, 0x14, ...hexToBytes(ownerPkhHex), OP.EQUALVERIFY, OP.CHECKSIG,
    OP.ELSE,
    OP.INPUTINDEX, OP.OUTPUTTOKENCATEGORY, OP.INPUTINDEX, OP.UTXOTOKENCATEGORY, OP.EQUALVERIFY,
    OP.TXVERSION, OP_2, OP.EQUALVERIFY,
    OP.INPUTINDEX, OP.OUTPUTBYTECODE, OP.INPUTINDEX, OP.UTXOBYTECODE, OP.EQUALVERIFY,
    OP.INPUTINDEX, OP.UTXOVALUE, OP.INPUTINDEX, OP.OUTPUTVALUE, OP.SUB, OP.ABS,
    ...feeCalculation(fee),
    OP.DUP, OP_10, OP.DIV,
    OP.TXOUTPUTCOUNT, OP.SUB1, OP.INPUTINDEX, OP.SUB,
    OP.DUP, OP.OUTPUTVALUE, OP_2, OP.PICK, OP.GREATERTHANOREQUAL, OP.VERIFY,
    OP.OUTPUTBYTECODE, 0x19, ...hexToBytes(GUANACO_ALLOCATION_P2PKH), OP.EQUALVERIFY,
    OP.SUB,
    OP.INPUTINDEX, OP.UTXOVALUE, OP.INPUTINDEX, OP.UTXOTOKENAMOUNT, OP.MUL,
    OP.INPUTINDEX, OP.OUTPUTVALUE, OP_2, OP.PICK, OP.SUB, OP.INPUTINDEX, OP.OUTPUTTOKENAMOUNT, OP.MUL,
    OP.LESSTHANOREQUAL, OP.NIP,
    OP.ENDIF,
  ];
  return Uint8Array.from(script);
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
}

/** P2SH32 locking bytecode (hex) of a script: OP_HASH256 <32-byte hash> OP_EQUAL. */
export async function p2sh32LockingBytecode(redeemScript: Uint8Array): Promise<string> {
  const hash = await sha256(await sha256(redeemScript));
  return `aa20${bytesToHex(hash)}87`;
}

export interface VerifiedGuanacoFee {
  fee: GuanacoFee;
  label: string;
}

/**
 * Which fee tier, if any, makes the pool's own locking bytecode equal the script rebuilt from its owner.
 * Returns null when no known tier matches (a different contract version, a newer tier, or a mislabelled pool).
 */
export async function verifyGuanacoPool(ownerPkhHex: string, lockingBytecodeHex: string): Promise<VerifiedGuanacoFee | null> {
  const wanted = lockingBytecodeHex.toLowerCase();
  if (!/^aa20[0-9a-f]{64}87$/.test(wanted) || !/^[0-9a-fA-F]{40}$/.test(ownerPkhHex)) return null;
  for (const tier of GUANACO_FEE_TIERS) {
    const fee = { numerator: tier.numerator, denominator: tier.denominator };
    if ((await p2sh32LockingBytecode(guanacoRedeemScript(ownerPkhHex, fee))) === wanted) return { fee, label: tier.label };
  }
  return null;
}
