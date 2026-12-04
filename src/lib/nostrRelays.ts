// Minimal NIP-01 relay client (REQ / EVENT / EOSE / OK over WebSocket).
//
// It only moves events. It does not verify signatures or read event content - that happens in
// nostrVault.ts. Every relay is handled independently, so one relay being offline, slow or
// misbehaving never fails the whole operation.

export type NostrEvent = {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
};

export type NostrFilter = {
  kinds?: number[];
  authors?: string[];
  '#d'?: string[];
  limit?: number;
};

export type RelayQueryResult = {
  url: string;
  /** True when the relay answered the query (even with zero events). */
  ok: boolean;
  events: NostrEvent[];
};

export type RelayPublishResult = {
  url: string;
  ok: boolean;
  /** Short, user-safe reason when a relay refused or did not answer. */
  reason?: string;
};

type WebSocketLike = {
  send(data: string): void;
  close(): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
};

type WebSocketFactory = (url: string) => WebSocketLike;

const MAX_MESSAGE_CHARS = 1_000_000;
const MAX_EVENTS_PER_RELAY = 25;

const defaultFactory: WebSocketFactory = (url) => new WebSocket(url) as unknown as WebSocketLike;

export function relayHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'relay';
  }
}

/**
 * Only encrypted-transport relays (wss://) are used; anything else in the config is ignored.
 * The one exception is a relay on this machine (ws://localhost), handy for local development.
 */
export function usableRelays(urls: readonly string[]): string[] {
  return [...new Set(urls.filter((url) => typeof url === 'string' && /^(wss:\/\/[^\s/]+|ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$))/i.test(url)))];
}

function safeReason(value: unknown): string {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 120).trim();
}

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function queryRelay(url: string, filter: NostrFilter, timeoutMs: number, createSocket: WebSocketFactory = defaultFactory): Promise<RelayQueryResult> {
  return new Promise((resolve) => {
    const events: NostrEvent[] = [];
    const subId = randomId();
    let settled = false;
    let socket: WebSocketLike | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (ok && socket) socket.send(JSON.stringify(['CLOSE', subId]));
      } catch {
        // The socket may already be gone.
      }
      try {
        socket?.close();
      } catch {
        // Nothing to clean up.
      }
      resolve({ url, ok, events: ok ? events : [] });
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    try {
      socket = createSocket(url);
    } catch {
      finish(false);
      return;
    }

    socket.onopen = () => {
      try {
        socket?.send(JSON.stringify(['REQ', subId, filter]));
      } catch {
        finish(false);
      }
    };
    socket.onmessage = (message) => {
      if (typeof message.data !== 'string' || message.data.length > MAX_MESSAGE_CHARS) return;
      let frame: unknown;
      try {
        frame = JSON.parse(message.data);
      } catch {
        return;
      }
      if (!Array.isArray(frame) || frame[1] !== subId) return;
      if (frame[0] === 'EVENT' && typeof frame[2] === 'object' && frame[2] !== null) {
        if (events.length < MAX_EVENTS_PER_RELAY) events.push(frame[2] as NostrEvent);
      } else if (frame[0] === 'EOSE') {
        finish(true);
      } else if (frame[0] === 'CLOSED') {
        // e.g. the relay requires authentication or refuses the query.
        finish(false);
      }
    };
    socket.onerror = () => finish(false);
    socket.onclose = () => finish(false);
  });
}

export function publishToRelay(url: string, event: NostrEvent, timeoutMs: number, createSocket: WebSocketFactory = defaultFactory): Promise<RelayPublishResult> {
  return new Promise((resolve) => {
    let settled = false;
    let socket: WebSocketLike | null = null;

    const finish = (ok: boolean, reason?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // Nothing to clean up.
      }
      resolve({ url, ok, ...(reason ? { reason } : {}) });
    };

    const timer = setTimeout(() => finish(false, 'no response'), timeoutMs);

    try {
      socket = createSocket(url);
    } catch {
      finish(false, 'could not connect');
      return;
    }

    socket.onopen = () => {
      try {
        socket?.send(JSON.stringify(['EVENT', event]));
      } catch {
        finish(false, 'could not send');
      }
    };
    socket.onmessage = (message) => {
      if (typeof message.data !== 'string' || message.data.length > MAX_MESSAGE_CHARS) return;
      let frame: unknown;
      try {
        frame = JSON.parse(message.data);
      } catch {
        return;
      }
      if (Array.isArray(frame) && frame[0] === 'OK' && frame[1] === event.id) {
        finish(frame[2] === true, frame[2] === true ? undefined : safeReason(frame[3]) || 'rejected');
      }
    };
    socket.onerror = () => finish(false, 'could not connect');
    socket.onclose = () => finish(false, 'connection closed');
  });
}
