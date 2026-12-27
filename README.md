# Purze Wallet

![Purze repository activity](https://repobeats.axiom.co/api/embed/8f036b43c11e396cdefce5b336bf6b58389d673c.svg "Repobeats analytics image")

Purze is a browser-based Bitcoin Cash (BCH) and CashTokens wallet focused on a compact, mobile-friendly interface.

It supports everyday wallet operations, HD and single-address wallets, CashTokens and NFTs, WalletConnect and WizardConnect integrations, optional encrypted backups, and BCH DeFi tools.

## Features

### Wallets

- Create HD or single-address wallets
- Import a recovery phrase or a WIF private key
- Switch between wallets and move BCH or CashTokens between them
- Select common BCH derivation presets or enter a custom derivation path
- Scan derivation paths for missing funds, then consolidate or sweep them
- Duplicate-wallet detection during import and restore
- Switch between Mainnet and Chipnet (Advanced mode)

### Assets and transactions

- View BCH, CashTokens, and NFT collectibles
- Send and receive BCH or CashTokens, with QR code scanning for recipients
- Copy addresses and generate receive QR codes
- View asset balances and activity history
- Hide or favorite tokens
- View NFT collection and item details, and optionally mint NFTs
- Burn tokens, or clean up token dust by burning or selling it
- Choose a block explorer, or enter custom explorer links (Advanced mode)

### DeFi

DeFi tools are intended for Mainnet. The Cauldron tab and the order, grid, and Autopilot screens require Advanced mode.

- Swap BCH and CashTokens through Cauldron pools, with no added Purze fee
- View Cauldron liquidity positions, open or add to pools, and withdraw
- Create and manage limit orders
- Run Auto Spot Grids
- Autopilot (experimental): automated BCH → token → BCH rounds with user-set limits, plus run reports and history
- Guanaco swaps (beta): compare with Cauldron and swap through Guanaco pools; off by default, Advanced mode only

> Limit orders, grids, and Autopilot run in your browser. They trade only while Purze is open with the wallet unlocked. Funds are reserved by the app, not escrowed on-chain. After a break of more than 3 minutes, Purze asks before an outdated Autopilot, grid, or limit-order trade goes ahead.

### dApp connections

- Pair dApps through WizardConnect (HD wallets)
- Connect to dApps with WalletConnect (Advanced mode)
- Review connection and transaction requests before approval
- View active sessions and disconnect them

### Backups and privacy

- Keep wallet state in browser storage
- Create and restore an encrypted Nostr backup with a separate vault passphrase (Advanced mode)
- Prevent accidental duplicate imports

### Interface

- Mobile-first, compact purple-and-black design
- Simple mode (default for new installs) and Advanced mode
- Dark and light themes, and a choice of interface font
- Bottom navigation: Dashboard, Swap, Send, Receive, Activity
- Installable as a standalone web app (the service worker caches nothing, so it does not work offline)
- Configurable notifications
- Token receive alerts resolve metadata before displaying symbols/names and decimal-adjusted amounts; unregistered tokens use a shortened category ID
- Live BCH price with a choice of fiat currency, and a fund allocation chart
- Preferred IPFS gateway selection in Advanced settings, including a custom HTTPS gateway, with automatic fallback through the supported public gateways

## Technology

- Vue 3
- TypeScript
- Vite
- mainnet-js
- Browser storage (IndexedDB and localStorage)
- Reown WalletKit and WalletConnect
- WizardConnect
- libauth
- Cauldron (`@cashlab/cauldron`)
- Nostr (`nostr-tools`)
- Lightweight Charts
- Font Awesome

## Getting started

### Requirements

- Node.js 20 or newer
- npm

### Install dependencies

```bash
npm install
```

### Start development server

```bash
npm run dev
```

### Create a production build

```bash
npm run build
```

### Preview the build

```bash
npm run preview
```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Build the app for production |
| `npm run build:analyze` | Build and write a bundle report to `dist/stats.html` |
| `npm run preview` | Preview the production build locally |
| `npm run typecheck` | Type-check with `vue-tsc` |
| `npm run test:limit-orders` | Run limit-order self-tests |
| `npm run test:auto-grid` | Run auto-grid self-tests |
| `npm run test:autopilot-resume` | Run resume-hold self-tests |
| `npm run test:ipfs-gateway` | Test preferred IPFS gateway and fallback ordering |

Additional `test:*` scripts cover wallet, notification, swap, NFT, Cauldron, WizardConnect, and other modules. Run the scripts relevant to the area you changed.

## External services

The app connects directly to third-party services, including:

- Electrum/Fulcrum servers, through mainnet-js defaults and the app's own connections
- Cauldron and the Riften Labs indexer (pools and token prices)
- Guanaco's indexer (Guanaco pools)
- Paytaca BCMR (token metadata) and public IPFS gateways (images)
- Public price and exchange-rate APIs
- WalletConnect and WizardConnect relays
- Nostr relays (optional backup)

## Project structure

```text
.
├── docs/                # Integration notes
├── public/              # Static assets, web manifest, and service worker
├── src/
│   ├── App.vue          # Application shell and primary wallet flows
│   ├── components/      # Interface and feature components
│   ├── composables/     # Shared feature state and workflows
│   ├── lib/             # Wallet, DeFi, NFT, and protocol utilities
│   ├── stores/          # Protocol session state
│   └── styles/          # Theme and layout styles
├── tests/               # Limit-order and auto-grid self-tests
├── index.html
├── package.json
├── vite.config.ts
└── tsconfig.json
```

## Deployment

`npm run build` writes a static site to `dist/`, which can be hosted on any static web host.

When the `GITHUB_REPOSITORY` environment variable is set (as in GitHub Actions) and the repository name does not end in `.github.io`, Vite sets the base path to `/<repository>/`.

The GitHub Actions workflow in `.github/workflows/deploy.yml` type-checks and builds the site before deploying it to GitHub Pages.

The web manifest and service worker registration use root paths, so installing the app may not work correctly from a sub-path.

## Security

**Purze is in beta and has not had an independent security audit.** Use small amounts.

- Purze runs in the browser; core wallet actions do not require a separate application backend.
- Wallet secrets and recovery phrases should be backed up securely outside the browser.
- Do not share recovery phrases or private keys.
- Review recipient addresses and dApp requests before approving transactions.
- Treat browser storage as device-specific and remember to protect access to the device.

## Contributing

1. Fork the repository and create a feature branch.
2. Make focused changes and add or update relevant self-tests.
3. Run `npm run typecheck`, `npm run build`, and the applicable test scripts.
4. Open a pull request with a clear summary and testing notes.

## License

Purze Wallet is available under the [MIT License](LICENSE).

## Disclaimer

This software is provided as-is, without warranty of any kind. Use it at your own risk. You are responsible for wallet backups, key management, network selection, and verification of every transaction and dApp request.
