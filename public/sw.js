// Minimal service worker: makes Purze installable as a standalone app.
// It deliberately caches nothing, so wallet data and new deployments are never served stale.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
