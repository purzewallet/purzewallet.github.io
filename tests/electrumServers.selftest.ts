import assert from 'node:assert/strict';
import { testServer } from '../src/lib/electrumServers';

const originalWebSocket = globalThis.WebSocket;

class FakeWebSocket {
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;

  constructor() {
    queueMicrotask(() => this.onopen?.({} as Event));
  }

  send(data: string) {
    const request = JSON.parse(data) as { id: number };
    const reply = request.id === 1
      ? { id: 1, result: ['Electrum', '1.4'] }
      : { id: 2, result: { height: 876_543 } };
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(reply) } as MessageEvent));
  }

  close() {}
}

class StalledWebSocket {
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  send() {}
  close() {}
}

try {
  globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
  assert.equal(await testServer('wss://electrum.example.com:50004'), 876_543);

  globalThis.WebSocket = StalledWebSocket as unknown as typeof WebSocket;
  await assert.rejects(testServer('wss://electrum.example.com:50004', 1), /Connection timed out/);
} finally {
  globalThis.WebSocket = originalWebSocket;
}

console.log('Electrum server self-test passed');
