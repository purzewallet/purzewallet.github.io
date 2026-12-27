export type ElectrumNet = 'mainnet' | 'testnet';
export const BUILT_IN: Record<ElectrumNet, string[]> = {
  mainnet: ['wss://bch.imaginary.cash:50004', 'wss://blackie.c3-soft.com:50004', 'wss://fulcrum.jettscythe.xyz:50004', 'wss://cashnode.bch.ninja:50004'],
  testnet: ['wss://chipnet.imaginary.cash:50004', 'wss://chipnet.bch.ninja:50004'],
};
export interface ElectrumPrefs { selected: string; custom: string[]; auto: boolean }
const key = (net: ElectrumNet) => `purze.electrum.${net}.v1`;

/** "host", "host:port" or "wss://host:port" -> wss URL, or null if invalid. */
export function normalizeServer(input: string): string | null {
  const m = /^(?:wss:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::(\d{1,5}))?\/?$/i.exec(input.trim());
  if (!m) return null;
  const port = Number(m[2] ?? 50004);
  return port > 0 && port < 65536 ? `wss://${m[1].toLowerCase()}:${port}` : null;
}

export function readPrefs(net: ElectrumNet): ElectrumPrefs {
  const prefs: ElectrumPrefs = { selected: BUILT_IN[net][0], custom: [], auto: true };
  try {
    const saved = JSON.parse(localStorage.getItem(key(net)) ?? '{}');
    if (Array.isArray(saved.custom)) prefs.custom = saved.custom.filter((u: unknown) => typeof u === 'string' && normalizeServer(u) === u);
    if ([...BUILT_IN[net], ...prefs.custom].includes(saved.selected)) prefs.selected = saved.selected;
    if (saved.auto === false) prefs.auto = false;
  } catch { /* use defaults */ }
  return prefs;
}

export function savePrefs(net: ElectrumNet, prefs: ElectrumPrefs): boolean {
  try { localStorage.setItem(key(net), JSON.stringify(prefs)); return true; } catch { return false; }
}

/** Preferred server first; the others only when automatic switching is on. */
export function serverList(net: ElectrumNet): string[] {
  const p = readPrefs(net);
  return p.auto ? [...new Set([p.selected, ...BUILT_IN[net], ...p.custom])] : [p.selected];
}

/** Opens a throwaway connection and returns the server's latest block height. */
export function testServer(url: string, timeoutMs = 8000): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let settled = false;
    const done = (height?: number, reason = 'No response from Electrum server') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.close();
      if (height === undefined) reject(new Error(reason));
      else resolve(height);
    };
    const timer = setTimeout(() => done(undefined, 'Connection timed out'), timeoutMs);
    const send = (id: number, method: string, params: unknown[]) => ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    ws.onopen = () => send(1, 'server.version', ['Purze', '1.4']);
    ws.onerror = () => done(undefined, 'WebSocket connection failed');
    ws.onmessage = (event) => {
      try {
        const reply = JSON.parse(String(event.data));
        if (reply.error) done(undefined, 'Electrum server rejected its JSON-RPC request');
        else if (reply.id === 1) send(2, 'blockchain.headers.subscribe', []);
        else if (reply.id === 2 && Number.isSafeInteger(reply.result?.height)) done(reply.result.height);
        else if (reply.id === 2) done(undefined, 'Electrum server returned an invalid block height');
      } catch {
        done(undefined, 'Electrum server returned an invalid response');
      }
    };
  });
}
