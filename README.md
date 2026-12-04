# Purze

![Alt](https://repobeats.axiom.co/api/embed/754cf0503977a706ed6724856cf280b40e59358c.svg "Repobeats analytics image")

Purze is a compact, mobile-friendly Bitcoin Cash (BCH) and CashToken web wallet built with Vue 3 + TypeScript.

It is designed around four goals:
1. Fast everyday actions
2. Compact but readable UI
3. Intuitive wallet management
4. Power-user controls when needed

The app runs fully in the browser and stores wallet state locally on the device.

Repository: https://github.com/invalidcastvibe/purze

## Highlights

1. Multi-wallet support
2. Create and import wallets (single-address and HD)
3. BCH send/receive flows
4. CashToken send/receive flows
5. WalletConnect pairing and request approval
6. Notification center (send, receive, WalletConnect approval)
7. Token visibility and favorite controls
8. Custom derivation path support with presets
9. QR receive modal
10. Compact footer command/status bar

## Simple and Advanced settings

Settings has a **Simple | Advanced** switch (`slim.settingsMode.v1`). New installs start in Simple: the app runs on its recommended settings and hides every option (Mainnet, SalemKode explorer, all notifications on, Cauldron tab off so no pool lookups run). Advanced unlocks everything. Saved Advanced choices are never overwritten by Simple, so they return when you switch back. Installs that already have wallets or saved choices start in Advanced. In Simple the dashboard is minimal too (no derivation/link/lock chips, explorer button, Swap or allocation chart), dApps use WizardConnect only, and the WalletConnect chunk and relay connection are never loaded. Changing mode reloads the app so it starts with only what that mode needs, then returns to Settings. Switching to Simple while on Chipnet asks to reload on Mainnet.

## Optional Nostr encrypted backup

Settings > Nostr backup adds **Backup to Nostr** and **Restore from Nostr**. Nothing changes for people who don't use it: wallets are still stored exactly as before (wallet list in `localStorage` key `slim.wallets`, wallet ids/seeds in the app's IndexedDB storage provider via mainnet-js).

- The backup is a `kind 30078` (NIP-78) replaceable event with `d` tag `purze-wallet-vault`, published to the relays listed in `src/lib/nostrConfig.ts`
- It is encrypted twice on the device: first with a separate vault passphrase (PBKDF2-HMAC-SHA-256, 1M iterations, then AES-256-GCM via WebCrypto), then with NIP-44 to your own Nostr key. Recovering the wallets takes both the nsec and the passphrase
- The nsec is only decoded in memory for the duration of the flow and is never stored, logged or sent anywhere
- Restore never overwrites local wallets silently: Replace needs typed confirmation, Merge keeps everything that exists
- Signing is behind a small `NostrSigner` interface (`src/lib/nostrSigner.ts`), so a NIP-07/NIP-46 signer can replace the nsec input later

Self-test (no network needed): `npx tsx --tsconfig tests/tsconfig.json tests/vault.selftest.ts`

## Duplicate wallet prevention

Importing a wallet that is already on the device is blocked before anything is saved (`src/lib/walletIdentity.ts` for the rules, `src/lib/duplicateWallet.ts` for address decoding/derivation).

1. Default path for checks and derivations is `m/44'/145'/0'` (`getAddressFromSeed(mnemonic, path = "m/44'/145'/0'")`)
2. Seed phrases are trimmed, lower-cased and whitespace-collapsed before use; a SHA-256 of the normalised phrase identifies "the same seed" (recomputed from stored wallet ids, nothing new is stored)
3. Addresses are compared by their decoded locking bytecode, so legacy, cashaddr (with or without prefix), UPPERCASE and token-aware (`z...`) forms of one address are the same wallet
4. Blocked: same address, or same seed at the same account path (an HD wallet also covers every address in its account). Toast: `Wallet already imported: <truncated address>`
5. Same seed at a different path: allowed after a confirmation naming the existing wallet
6. Also applied to Nostr restore (merge and replace): duplicates inside the backup or against local wallets are skipped and listed in the result; the rest is restored

Self-test: `npx tsx tests/duplicate.selftest.ts`

## Cauldron liquidity tab

The dashboard has an **Assets / Cauldron** tab bar. The Cauldron tab lists the active wallet's liquidity pools on Cauldron (read-only; Purze never signs or broadcasts anything for it). Switch it off in Settings > DeFi > Show Cauldron Tab (default on; off also skips detection).

1. Detection mirrors Cashonize (`src/utils/defi/cauldronPools.ts`): a pool is a raw-script contract whose only variable part is the owner's 20-byte public key hash, so all pools of one owner sit at one p2sh32 address. `src/lib/defi/cauldronPools.ts` derives that address and looks up its UTXOs on the wallet's own Electrum connection (no third-party indexer sees your addresses)
2. Owner hashes checked: the shown address, the first 10 addresses of an HD wallet, and the first 10 addresses of the HD dapp chain (index 7), where dApps create pools over WizardConnect
3. Value is estimated from the pool itself (both sides of a constant-product pool are worth the same, so stake = 2 x BCH reserve), converted to USD with Purze's existing BCH rate
4. Runs in the background after balances load, debounced, cached in memory for 60s (cleared when the UTXO set changes, on manual refresh and on wallet switch). Nothing is persisted. Mainnet only; shown as "Not available on this network" on chipnet/testnet
5. "Open in Cauldron" / "Manage on Cauldron" opens https://app.cauldron.quest straight from the click. If Purze has no Cauldron WalletConnect session yet, it also jumps to the WalletConnect pairing field with a hint. Cauldron generates its own pairing URI, so Purze cannot pre-fill it; the session is only created after you approve it in Purze

Self-test (no network needed): `npx tsx tests/cauldron.selftest.ts`

## WizardConnect (BCH, HD-aware)

Settings > dApp connections now has a protocol selector: **WalletConnect** (default, unchanged) or **WizardConnect (BCH)**, recommended for Cauldron / DeFi because those dApps need HD xpubs rather than one address. Settings > dApps > Enable WizardConnect (default on) hides it and disconnects its sessions when switched off.

1. Paths are fixed by the spec: `receive` m/44'/145'/0'/0, `change` m/44'/145'/0'/1, `defi` m/44'/145'/0'/7 (`src/lib/wizardconnect/paths.ts`). Only xpubs and public keys are shared; private keys are derived on demand for signing and never stored
2. Pasting (or scanning, where the browser has `BarcodeDetector`) a `wizardconnect:` URI queues an approval dialog showing the dApp, relay and the three xpubs. Nothing connects before Approve
3. Signing reuses the WalletConnect signer: `lib/wcSigning.ts` gained `createSignedWcTransactionWithKeys` (key per input); `createSignedWcTransaction` is now a wrapper with identical behaviour. Inputs listed in `inputPaths` are signed with the HD key at that path/index, all other inputs are untouched. A P2PKH input must really be locked to the requested key or the request fails
4. Every sign request opens a preview (inputs with resolved paths like `Input 0: defi / 12`, outputs, BCH + token amounts, fee). Reject or any error is returned to the dApp; no auto-approve
5. Single-address wallets get "WizardConnect requires an HD wallet..."; generic message signing is refused with "Use WalletConnect for message signing"
6. Sessions are saved in `localStorage` (`slim.wizardconnect.sessions.v1`, including the pairing URI needed to reconnect) and reconnect when their wallet is loaded; signings and connects are logged in `slim.wizardconnect.activity.v1` and shown under the session list
7. All relay traffic goes through `@wizardconnect/wallet` / `@wizardconnect/core` via `src/lib/wizardconnect/transport.ts` (the only file that imports them)

Self-test (no network needed): `npm run test:wizardconnect`

## Screens and Design System

The UI follows a purple-and-black glassmorphism design system (neon `#A855F7`, compact and dense, mobile-first) built around three screens:

1. **Dashboard** - selected wallet with BCH and CashToken addresses, QR, an inline derivation path picker, total balance and the assets list
2. **Token Detail** - per-asset balance, Send/Receive, receive QR and Transactions/Info tabs (works for BCH and every CashToken)
3. **Settings** - wallet, configuration, derivation paths, WalletConnect status for `app.cauldron.quest`, security/backup, notification toggles and a dark mode switch

Everything else (send, receive, wallet list, activity, WalletConnect approvals) is a bottom sheet layered on these screens. All colors, spacing and radii are CSS variables in `src/styles/app.css`; the light theme only overrides those variables.

## WalletConnect and the selected derivation path

The address shown on the Dashboard is the single source of truth for WalletConnect:

1. HD wallets present the first address (index 0) of the selected path on the Dashboard, Receive and WalletConnect, matching other wallets restored from the same seed (mainnet-js `getDepositAddress()` with no index returns the next available address, which drifts away from it)
2. Sessions are proposed with, and re-synced to, the address of the currently selected derivation path (`syncSessionAddresses`), including right after a path change and before any balance refresh
3. Signing never falls back to a hardcoded index `0`; a session bound to a stale address is re-synced and the request is rejected with a clear error instead of being signed with the wrong key
4. Settings > dApp connections shows the active address, the session address and an in-sync indicator per session

## Feature Overview

### Wallet Management

1. Create or import wallets
2. Switch active wallet quickly
3. Manage wallet details via action sheets
4. Backup and derivation management screens

### Derivation Paths

Purze supports:
1. Standard BCH path: `m/44'/145'/0'`
2. Bitcoin.com-style path: `m/44'/0'/0'`
3. Zapit-style path: `m/44'/245'/0'`
4. Custom parent or full path input

Custom path validation supports:
1. Parent format: `m/...` with account level
2. Full address format ending in `/0/0`

### BCH + CashToken Assets

1. Combined asset view for BCH and tokens
2. Token metadata hydration and icon loading
3. Favorite and hide token categories
4. Send history for BCH and token activity

### WalletConnect

1. Pair using `wc:` URI
2. Review and approve/reject connection proposals
3. Review and approve/reject session requests
4. View and disconnect active sessions

### Notifications

Notification types:
1. Send funds
2. Receive funds
3. WalletConnect approval

Notification capabilities:
1. Unread badge count
2. Mark all as read
3. Per-type toggle settings
4. Persisted notification history in local storage

### Footer Command Bar

The sticky footer includes:
1. Branding area (wallet icon links to GitHub repo)
2. Quick action icons for wallet list, WalletConnect, notifications, compact mode
3. Live status indicators (alerts, connected state)

## Tech Stack

1. Vue 3 + TypeScript
2. Vite
3. mainnet-js for BCH wallet operations
4. @reown/walletkit + @walletconnect/core for WalletConnect
5. @bitauth/libauth for signing/bytecode utilities
6. Font Awesome (solid icons)
7. qrcode for receive QR generation

## Project Structure

```text
.
├── public/
├── src/
│   ├── App.vue                 # Main app UI, state, wallet flows
│   ├── main.ts                 # App bootstrap and icon registry
│   ├── components/
│   │   └── UiSelect.vue        # Reusable select control
│   └── lib/
│       ├── derivation.ts       # Derivation presets + validation
│       ├── extendedJson.ts      # Extended JSON parser helpers
│       └── wcSigning.ts         # WalletConnect tx signing helpers
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Getting Started

### Prerequisites

1. Node.js 18+ (recommended)
2. npm 9+

### Install

```bash
npm install
```

### Run Development Server

```bash
npm run dev
```

### Build for Production

```bash
npm run build
```

### Preview Production Build

```bash
npm run preview
```

## Scripts

1. `npm run dev`: start Vite dev server
2. `npm run build`: create production build
3. `npm run preview`: preview production build locally

## Usage Guide

### 1) Create or Import Wallet

1. Open wallet selector
2. Choose create/import
3. Pick wallet type (single or HD)
4. For import, provide seed phrase and derivation path
5. Activate wallet

### 2) Receive Funds

1. Tap receive button
2. Choose BCH or CashToken address type
3. Copy address or share QR

### 3) Send Funds

1. Open send action from asset card
2. Select BCH or token mode
3. Enter destination and amount
4. Confirm send request

### 4) Pair WalletConnect

1. Open WalletConnect modal
2. Paste a WalletConnect URI
3. Pair and review incoming connection proposal
4. Approve or reject

### 5) Notifications

1. Open footer bell icon
2. Review unread events
3. Mark all as read if needed
4. Adjust notification type toggles in wallet settings

## Storage and Persistence

Purze uses browser-local persistence for UX speed and offline-like continuity.

Primary persisted data includes:
1. Wallet records/state (via mainnet-js + IndexedDB provider)
2. Token metadata cache
3. USD rate cache
4. Hidden/favorite token category preferences
5. Notification settings and event history

No server-side backend is required for core wallet UI behavior.

## Security and Privacy Notes

1. Wallet data is local-device scoped in browser storage.
2. Always back up seed phrases securely outside the browser.
3. Verify recipient addresses before sending.
4. Treat any dApp connection as a trust decision.
5. Review WalletConnect requests carefully before approval.

### Open-Source Readiness Checklist

Before publishing publicly, verify:
1. No `.env` or key files are committed.
2. No private keys, seed phrases, tokens, or credentials are hardcoded.
3. No sensitive debug logs are committed.
4. Repo has a license file that matches your intent.
5. README and contribution guidance are up to date.

## Configuration Notes

The app currently defines a WalletConnect project ID constant in source.

For stricter deployment hygiene, consider moving this to environment configuration in a follow-up, then reading it from `import.meta.env`.

## Development Guidelines

1. Keep UI compact but readable on small screens.
2. Preserve one-tap actions for core wallet flows.
3. Validate builds after UI/state changes.
4. Prefer explicit approval flows over implicit behavior for signing actions.

## Contributing

1. Fork repository
2. Create feature branch
3. Implement changes with build verification
4. Open pull request with concise change summary

## Disclaimer

This software is provided as-is. Use at your own risk. You are responsible for key management, wallet backups, and transaction verification.

## Chipnet (testnet)

Settings > Configuration > Network switches between Mainnet and Chipnet. The choice is saved in the browser and the app reloads on switch. Every wallet keeps a mainnet entry and a chipnet twin with the same seed, so the same wallets and addresses work on both (WIF wallets get their twin created the first time chipnet is opened). On chipnet fiat values, the Cauldron tab and the token metadata registry are off; explorer links point to chipnet.imaginary.cash and the Settings page links a faucet.
