# Purze Wallet

![Purze repository activity](https://repobeats.axiom.co/api/embed/754cf0503977a706ed6724856cf280b40e59358c.svg "Repobeats analytics image")

Purze is a browser-based Bitcoin Cash (BCH) and CashTokens wallet focused on a compact, mobile-friendly interface.

It supports everyday wallet operations, HD and single-address wallets, CashTokens and NFTs, WalletConnect and WizardConnect integrations, optional encrypted backups, and BCH DeFi tools.

## Features

### Wallets

- Create HD or single-address wallets
- Import recovery phrases
- Switch between wallets
- Select common BCH derivation presets or enter a custom derivation path
- Scan common derivation paths for existing balances
- Duplicate-wallet detection during import and restore
- Switch between Mainnet and Chipnet

### Assets and transactions

- View BCH, CashTokens, and NFT collectibles
- Send and receive BCH or CashTokens
- Copy addresses and generate receive QR codes
- View asset balances and transaction history
- Hide or mark tokens as favorites
- View NFT collection and item details

### DeFi

- Browse and manage supported Cauldron liquidity positions
- Swap through supported liquidity integrations
- Create and manage limit orders
- Use the auto-spot-grid trading interface
- Preview transaction details before confirmation

### dApp connections

- Connect to dApps with WalletConnect
- Pair dApps through WizardConnect
- Review connection and transaction requests before approval
- View active sessions and disconnect them

### Backups and privacy

- Keep wallet state in browser storage
- Create and restore an encrypted Nostr backup with a separate vault passphrase
- Prevent accidental duplicate imports
- Review signing requests and dApp activity before execution

### Interface

- Mobile-first, compact purple-and-black design
- Simple and advanced settings modes
- Light and dark interface themes
- Configurable notifications
- Token receive alerts resolve metadata before displaying symbols/names and decimal-adjusted amounts; unregistered tokens use a shortened category ID.
- Optional live BCH price and allocation views
- Sticky quick-action bar

## Technology

- Vue 3
- TypeScript
- Vite
- mainnet-js
- IndexedDB browser storage
- Reown WalletKit and WalletConnect
- WizardConnect
- libauth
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
| `npm run preview` | Preview the production build locally |
| `npm run build:analyze` | Build with bundle analysis enabled |
| `npm run test:limit-orders` | Run limit-order self-tests |
| `npm run test:auto-grid` | Run auto-grid self-tests |
| `npm run test:swap` | Run swap self-tests |
| `npm run test:format` | Run compact-number formatting self-tests |
| `npm run test:nft` | Run NFT and NFT-sweep self-tests |
| `npm run test:cauldron-token-list` | Run Cauldron token-list self-tests |
| `npm run test:wizardconnect` | Run WizardConnect self-tests |

## Project structure

```text
.
├── public/              # Static assets and web manifest
├── src/
│   ├── App.vue          # Application shell and primary wallet flows
│   ├── components/      # Interface and feature components
│   ├── composables/     # Shared feature state and workflows
│   ├── lib/             # Wallet, DeFi, NFT, and protocol utilities
│   ├── stores/          # Protocol session state
│   └── styles/          # Theme and layout styles
├── tests/               # Focused self-tests
├── index.html
├── package.json
├── vite.config.ts
└── tsconfig.json
```

## Deployment

The repository includes a GitHub Actions workflow that builds the Vite application and deploys the `dist` directory to GitHub Pages.

The app can also be hosted on any static web host that serves `index.html` for the application entry point.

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
3. Run `npm run build` and the applicable test scripts.
4. Open a pull request with a clear summary and testing notes.

## License

Purze Wallet is available under the [MIT License](LICENSE).

## Disclaimer

This software is provided as-is, without warranty of any kind. Use it at your own risk. You are responsible for wallet backups, key management, network selection, and verification of every transaction and dApp request.
