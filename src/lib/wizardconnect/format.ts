// Small display helpers (pure).
export function formatSats(sats: bigint): string {
  const negative = sats < 0n;
  const abs = negative ? -sats : sats;
  const whole = abs / 100_000_000n;
  const frac = (abs % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

export function shortHex(value: string, head = 8, tail = 6): string {
  return value.length <= head + tail + 3 ? value : `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function shortAddress(address: string): string {
  const bare = address.includes(':') ? address.split(':')[1] : address;
  return bare.length <= 26 ? bare : `${bare.slice(0, 14)}...${bare.slice(-8)}`;
}
