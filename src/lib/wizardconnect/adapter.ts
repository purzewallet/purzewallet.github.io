// WalletAdapter for Purze's HD wallet (mirrors Cashonize's adapter surface):
//   walletName, walletIcon, getRelayPrivateKey(), getPublicKey(path, index), getXpub(path)
//
// Only public material leaves this module (xpubs, public keys). Private keys are derived on
// demand for signing (`getSigningKey`) and for the relay identity, and are never stored.
import {
  deriveHdPath,
  deriveHdPrivateNodeChild,
  deriveHdPrivateNodeFromSeed,
  deriveHdPublicNode,
  deriveHdPublicNodeChild,
  deriveSeedFromBip39Mnemonic,
  encodeHdPublicKey,
  flattenBinArray,
  hash160,
  secp256k1,
  sha256,
  utf8ToBin,
} from '@bitauth/libauth';
import { WIZARD_PATHS, type WizardPathName } from './paths';

export type WizardSigningKey = {
  privateKey: Uint8Array;
  pubkeyCompressed: Uint8Array;
  publicKeyHash: Uint8Array;
};

export interface PurzeWizardAdapter {
  walletName: string;
  walletIcon: string;
  getRelayPrivateKey(): Uint8Array;
  getPublicKey(path: WizardPathName, index: number): Uint8Array;
  getXpub(path: WizardPathName): string;
  /** Private key for signing. Internal to Purze - NOT part of what is sent to the library. */
  getSigningKey(path: WizardPathName, index: number): WizardSigningKey;
}

export type AdapterOptions = {
  /** Called whenever the seed is needed; the adapter never keeps the phrase. */
  getMnemonic: () => string;
  walletName: string;
  walletIcon: string;
  network: 'mainnet' | 'testnet';
  /** Random per-session salt so every dApp sees a different relay identity. */
  sessionSalt: string;
};

const RELAY_KEY_DOMAIN = 'purze/wizardconnect/relay-key/v1';

function masterNode(mnemonic: string) {
  return deriveHdPrivateNodeFromSeed(deriveSeedFromBip39Mnemonic(mnemonic));
}

function chainNode(mnemonic: string, path: WizardPathName) {
  const node = deriveHdPath(masterNode(mnemonic), WIZARD_PATHS[path]);
  if (typeof node === 'string') throw new Error(`Cannot derive ${path} path: ${node}`);
  return node;
}

export function createPurzeWizardAdapter(options: AdapterOptions): PurzeWizardAdapter {
  const { getMnemonic, walletName, walletIcon, network, sessionSalt } = options;
  const xpubCache = new Map<WizardPathName, string>();

  return {
    walletName,
    walletIcon,

    getRelayPrivateKey() {
      // Independent of every wallet key: sha256(masterPrivateKey || domain || salt), re-hashed
      // until it is a valid secp256k1 scalar (practically always the first try).
      const master = masterNode(getMnemonic());
      let candidate = sha256.hash(flattenBinArray([master.privateKey, utf8ToBin(RELAY_KEY_DOMAIN), utf8ToBin(sessionSalt)]));
      for (let attempt = 0; attempt < 8 && !secp256k1.validatePrivateKey(candidate); attempt++) {
        candidate = sha256.hash(candidate);
      }
      if (!secp256k1.validatePrivateKey(candidate)) throw new Error('Could not derive relay key');
      return candidate;
    },

    getPublicKey(path, index) {
      const publicNode = deriveHdPublicNode(chainNode(getMnemonic(), path));
      const child = deriveHdPublicNodeChild(publicNode, index);
      if (typeof child === 'string') throw new Error(`Cannot derive public key ${path}/${index}: ${child}`);
      return child.publicKey;
    },

    getXpub(path) {
      const cached = xpubCache.get(path);
      if (cached) return cached;
      const publicNode = deriveHdPublicNode(chainNode(getMnemonic(), path));
      const encoded = encodeHdPublicKey({ network, node: publicNode });
      const xpub = typeof encoded === 'string' ? encoded : encoded.hdPublicKey;
      xpubCache.set(path, xpub);
      return xpub;
    },

    getSigningKey(path, index) {
      const child = deriveHdPrivateNodeChild(chainNode(getMnemonic(), path), index);
      if (typeof child === 'string') throw new Error(`Cannot derive key ${path}/${index}: ${child}`);
      const pubkey = secp256k1.derivePublicKeyCompressed(child.privateKey);
      if (typeof pubkey === 'string') throw new Error('Failed to derive public key');
      return { privateKey: child.privateKey, pubkeyCompressed: pubkey, publicKeyHash: hash160(pubkey) };
    },
  };
}
