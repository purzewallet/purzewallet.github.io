// Coerces a dApp's sign request into the exact shapes libauth expects (Uint8Array, bigint).
//
// Why: the request crosses a JSON relay. Depending on library version and dApp, byte fields can
// arrive as hex strings, "<Uint8Array: 0x..>" strings, number arrays or {"0":1,...} objects, and
// amounts as numeric strings. libauth's binToHex() is `bytes.reduce(...)`, so a non-byte value
// there surfaces as "e.reduce is not a function". This module is pure (no dependencies).

const BYTE_KEYS = new Set([
  'lockingBytecode',
  'unlockingBytecode',
  'outpointTransactionHash',
  'category',
  'commitment',
  'redeemScript',
]);
const BIGINT_KEYS = new Set(['valueSatoshis', 'amount']);
// Contract artifacts are ABI metadata (hex strings by design); never rewrite them.
const OPAQUE_KEYS = new Set(['artifact', 'abiFunction']);

const HEX = /^(?:0x)?((?:[0-9a-fA-F]{2})*)$/;
const TAGGED_BYTES = /^<Uint8Array: 0x([0-9a-fA-F]*)>$/;
const TAGGED_BIGINT = /^<bigint: ([0-9]+)n>$/;

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function toBytes(value: unknown): Uint8Array | undefined {
  if (value instanceof Uint8Array) return value;
  if (typeof value === 'string') {
    const tagged = TAGGED_BYTES.exec(value);
    if (tagged) return hexToBytes(tagged[1]);
    const hex = HEX.exec(value);
    return hex ? hexToBytes(hex[1]) : undefined;
  }
  if (Array.isArray(value) && value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return Uint8Array.from(value as number[]);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.type === 'Buffer' && Array.isArray(record.data)) return toBytes(record.data);
    const keys = Object.keys(record);
    if (keys.length > 0 && keys.every((k, i) => k === String(i))) return toBytes(keys.map((k) => record[k]));
  }
  return undefined;
}

export function toBigInt(value: unknown): bigint | undefined {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string') {
    const tagged = TAGGED_BIGINT.exec(value);
    if (tagged) return BigInt(tagged[1]);
    if (/^[0-9]+$/.test(value)) return BigInt(value);
  }
  return undefined;
}

/** Returns a deep copy of `input` with known byte fields as Uint8Array and amounts as bigint. */
export function reviveWcRequest<T>(input: T): T {
  const walk = (value: unknown, key?: string): unknown => {
    if (value instanceof Uint8Array || typeof value === 'bigint') return value;
    if (typeof value === 'string') {
      const tagged = TAGGED_BYTES.exec(value);
      if (tagged) return hexToBytes(tagged[1]);
      const taggedBig = TAGGED_BIGINT.exec(value);
      if (taggedBig) return BigInt(taggedBig[1]);
    }
    if (key && BYTE_KEYS.has(key)) {
      const bytes = toBytes(value);
      if (bytes) return bytes;
    }
    if (key && BIGINT_KEYS.has(key)) {
      const big = toBigInt(value);
      if (big !== undefined) return big;
    }
    if (Array.isArray(value)) return value.map((item) => walk(item));
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = OPAQUE_KEYS.has(k) ? v : walk(v, k);
      }
      return out;
    }
    return value;
  };
  return walk(input) as T;
}
