// Parsing of WizardConnect pairing URIs (pure, no dependencies).
//
// Format seen in production from Cauldron (wallet-side, "Copy link" and QR):
//   wiz://?p=<dApp public key>&s=<secret>[&r=<relay>]
// `p` is the dApp's 32-byte Nostr public key. Cauldron sends it COMPACTLY: 52 characters in the
// bech32 alphabet (no `npub1` prefix, no checksum), not 64-char hex. `s` is a short secret in the
// same alphabet. There is no relay param: the library falls back to its default relay.
//
// This parser is a tolerant PRE-parser used for the preview/approval UI and early, specific error
// messages. transport.ts hands the normalized URI to @wizardconnect/core for the real connection,
// so the library stays the authority on the protocol.
//
// ASSUMPTION - VERIFY AGAINST @wizardconnect/core (no network when this was written): the compact
// key encoding below (bech32 alphabet, 5->8 bit regroup, zero padding) is inferred from the real
// Cauldron URI (52 chars -> 260 bits -> 32 bytes + 4 zero pad bits). The key is used for display
// and dedupe only; it is never used for crypto here.

export type DappKeyEncoding = 'hex' | 'npub' | 'bech32-compact';

export type ParsedWizardUri = {
  /** Cleaned URI. This is what gets stored, de-duplicated and given to the library. */
  raw: string;
  /** dApp public key as 64-char lowercase hex. */
  dappPublicKey: string;
  /** How the URI encoded the key (informational). */
  dappKeyEncoding: DappKeyEncoding;
  /** Shared pairing secret (as given in the URI). */
  secret: string;
  /** Relay URLs (wss://...). EMPTY means "use the library's default relay". */
  relays: string[];
  /** Optional dApp metadata the URI may carry. */
  name?: string;
  url?: string;
  icon?: string;
};

export class WizardUriError extends Error {
  code: 'empty' | 'scheme' | 'missing-key' | 'bad-key' | 'missing-secret' | 'bad-relay';
  constructor(code: WizardUriError['code'], message: string) {
    super(message);
    this.name = 'WizardUriError';
    this.code = code;
  }
}

const SCHEMES = ['wizardconnect', 'wiz'];
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const KEY_PARAMS = ['p', 'pubkey', 'pk', 'dapp'];
const SECRET_PARAMS = ['s', 'secret', 'key', 'k'];

function first(params: URLSearchParams, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = params.get(key);
    if (value) return value;
  }
  return undefined;
}

/**
 * Cleans what people actually paste: whitespace/newlines/zero-width chars, wrapping quotes or
 * <>, a fully percent-encoded link, a missing `//` (or the whole `wiz://` stripped by iOS/Safari).
 * Returns `scheme://rest` with `scheme` being `wiz` or `wizardconnect`.
 */
export function normalizeWizardUri(input: string): string {
  let text = (input ?? '').replace(/[\s\u200b-\u200d\ufeff]+/g, '');
  text = text.replace(/^[<"'`(]+|[>"'`).,;]+$/g, '');
  if (/^(wiz|wizardconnect)%3a/i.test(text)) {
    try {
      text = decodeURIComponent(text);
    } catch {
      // Leave as is; the parser reports what is wrong with it.
    }
  }
  const match = /^(wizardconnect|wiz):\/{0,3}(.*)$/i.exec(text);
  if (match) {
    let rest = match[2];
    // QR-safe form from the dApp: WIZ://%3FP%3D...%26S%3D... (upper-cased and percent-encoded).
    if (!rest.includes('?') && /%3f/i.test(rest)) {
      try {
        rest = decodeURIComponent(rest);
      } catch {
        // Leave as is; the parser reports what is wrong with it.
      }
      if (!/[a-z]/.test(rest)) rest = rest.toLowerCase();
    }
    return `${match[1].toLowerCase()}://${rest}`;
  }
  // Scheme stripped (iOS Safari): "?p=...&s=..." or "p=...&s=..."
  if (/^\??[a-z]+=/i.test(text) && /(^|[?&])(p|pubkey|pk|dapp)=/i.test(text)) {
    return `wiz://?${text.replace(/^\?/, '')}`;
  }
  return text;
}

export function looksLikeWizardUri(input: string): boolean {
  const normalized = normalizeWizardUri(input).toLowerCase();
  return SCHEMES.some((scheme) => normalized.startsWith(`${scheme}://`));
}

// ---- key decoding -------------------------------------------------------------------------------

function regroup(values: number[], from: number, to: number): { bytes: number[]; leftover: number; leftoverBits: number } {
  let acc = 0;
  let bits = 0;
  const bytes: number[] = [];
  const max = (1 << to) - 1;
  for (const value of values) {
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      bytes.push((acc >> bits) & max);
    }
    acc &= (1 << bits) - 1;
  }
  return { bytes, leftover: acc, leftoverBits: bits };
}

const toHex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');

function bech32Polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= gen[i];
  }
  return chk >>> 0;
}

function decodeNpub(text: string): string | null {
  const lower = text.toLowerCase();
  const sep = lower.lastIndexOf('1');
  if (sep < 1 || lower.slice(0, sep) !== 'npub') return null;
  const data = [...lower.slice(sep + 1)].map((c) => BECH32.indexOf(c));
  if (data.length < 7 || data.some((v) => v < 0)) return null;
  const hrpExpanded = [...'npub'].map((c) => c.charCodeAt(0) >> 5).concat([0], [...'npub'].map((c) => c.charCodeAt(0) & 31));
  if (bech32Polymod(hrpExpanded.concat(data)) !== 1) return null;
  const { bytes, leftover } = regroup(data.slice(0, -6), 5, 8);
  return bytes.length === 32 && leftover === 0 ? toHex(bytes) : null;
}

function decodeCompact(text: string): string | null {
  const data = [...text.toLowerCase()].map((c) => BECH32.indexOf(c));
  if (data.length !== 52 || data.some((v) => v < 0)) return null;
  const { bytes, leftover } = regroup(data, 5, 8);
  return bytes.length === 32 && leftover === 0 ? toHex(bytes) : null;
}

export function decodeDappPublicKey(value: string): { hex: string; encoding: DappKeyEncoding } | null {
  const text = value.trim();
  if (/^[0-9a-f]{64}$/i.test(text)) return { hex: text.toLowerCase(), encoding: 'hex' };
  const npub = text.toLowerCase().startsWith('npub1') ? decodeNpub(text) : null;
  if (npub) return { hex: npub, encoding: 'npub' };
  const compact = decodeCompact(text);
  if (compact) return { hex: compact, encoding: 'bech32-compact' };
  return null;
}

function describeBadKey(value: string): string {
  const charset = /[^0-9a-z]/i.test(value) ? 'contains characters that are not letters or digits' : 'has the wrong length for a key';
  return `The dApp public key (p) looks invalid: it is ${value.length} characters and ${charset}. Expected a 64-character hex key, an npub, or Cauldron's 52-character key. Re-copy the full link from Cauldron.`;
}

// ---- parser -------------------------------------------------------------------------------------

type ParseOptions = { debug?: boolean };

/** Returns the parsed URI or throws a WizardUriError with a specific, user-facing message. */
export function parseWizardConnectUri(input: string, options: ParseOptions = {}): ParsedWizardUri {
  if (!(input ?? '').trim()) throw new WizardUriError('empty', 'Paste a WizardConnect link (it starts with wiz://).');
  const normalized = normalizeWizardUri(input);
  if (!looksLikeWizardUri(normalized)) {
    throw new WizardUriError('scheme', 'Not a WizardConnect link. It should start with wiz:// (or wizardconnect://). WalletConnect links (wc:...) go in the WalletConnect tab.');
  }

  const afterScheme = normalized.slice(normalized.indexOf('://') + 3);
  const queryStart = afterScheme.indexOf('?');
  const head = (queryStart === -1 ? afterScheme : afterScheme.slice(0, queryStart)).replace(/\/+$/, '');
  // Param NAMES are case-insensitive (some mail/chat apps upper-case links); values are untouched.
  const params = new URLSearchParams(
    [...new URLSearchParams(queryStart === -1 ? '' : afterScheme.slice(queryStart + 1))].map(([k, v]) => [k.toLowerCase(), v] as [string, string]),
  );

  // Key: the `p` query param (official format). Older/looser links put it in the host/path instead.
  // In the official format a non-empty host is a custom relay: wiz://<host>:<port>?p=..&s=..&pr=wss
  const keyInQuery = first(params, KEY_PARAMS);
  const keyValue = (keyInQuery ?? head).trim();
  if (!keyValue) {
    throw new WizardUriError('missing-key', 'Missing dApp public key (p). Make sure you copied the full Cauldron link.');
  }
  const key = decodeDappPublicKey(keyValue);
  if (!key) throw new WizardUriError('bad-key', describeBadKey(keyValue));

  const secret = first(params, SECRET_PARAMS);
  if (!secret) throw new WizardUriError('missing-secret', 'Missing secret (s). This link is incomplete. Copy the whole link from Cauldron again.');

  const relays = [...params.getAll('relay'), ...params.getAll('r'), ...params.getAll('relays')]
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);
  if (keyInQuery && head && !relays.length) {
    const protocol = (params.get('pr') || 'wss').toLowerCase();
    relays.push(`${protocol}://${head}`);
  }
  for (const relay of relays) {
    if (!/^wss:\/\//i.test(relay)) throw new WizardUriError('bad-relay', `The relay must use wss:// (got ${relay}).`);
  }

  // The library expects the p/s form. Rebuild only when the link used the host/path style.
  let raw = normalized;
  if (!first(params, KEY_PARAMS)) {
    const rebuilt = new URLSearchParams(params);
    rebuilt.set('p', keyValue);
    raw = `${normalized.slice(0, normalized.indexOf('://') + 3)}?${rebuilt.toString()}`;
  }

  const parsed: ParsedWizardUri = {
    raw,
    dappPublicKey: key.hex,
    dappKeyEncoding: key.encoding,
    secret,
    relays,
    name: first(params, ['name', 'n']),
    url: first(params, ['url', 'u', 'origin']),
    icon: first(params, ['icon', 'i']),
  };

  const dev = options.debug ?? Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  if (dev && typeof console !== 'undefined') {
    console.debug('[wizardconnect] parsed URI', {
      scheme: normalized.slice(0, normalized.indexOf(':')),
      keyEncoding: key.encoding,
      keyPreview: `${key.hex.slice(0, 8)}...`,
      secret: `<redacted ${secret.length} chars>`,
      relays: relays.length ? relays : '<library default>',
      name: parsed.name,
      url: parsed.url,
    });
  }
  return parsed;
}

export function hostOf(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Domain mismatch check: URI-declared origin vs. the origin the dApp reports once connected
 * (session metadata). Returns a warning string or null.
 */
export function domainMismatchWarning(uriUrl: string | undefined, metadataUrl: string | undefined): string | null {
  const a = hostOf(uriUrl);
  const b = hostOf(metadataUrl);
  if (!a || !b) return null;
  if (a === b) return null;
  return `This pairing link says it is from ${a}, but the dApp identifies itself as ${b}. Only continue if you trust both.`;
}
