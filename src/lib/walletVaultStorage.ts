// Bridge between the vault and the wallet storage the app ALREADY uses. It adds no new storage
// format: wallets are read through mainnet-js named wallets (whose ids live in the app's
// IndexedDB storage provider) and written back with replaceNamed(), exactly like the existing
// create / import / change-derivation code does. The wallet list itself (localStorage
// "slim.wallets") is still owned and saved by App.vue.

import type { VaultWalletRecord } from './vaultCrypto';

export type LocalWalletMeta = {
  name: string;
  type: 'single' | 'hd';
  source?: 'created' | 'imported';
};

type NamedWalletClass = {
  named(name: string): Promise<{ toDbString(): string; getDepositAddress(index?: number): string }>;
  namedExists?: (name: string) => Promise<boolean>;
};

async function classFor(type: 'single' | 'hd'): Promise<NamedWalletClass> {
  const { HDWallet, Wallet } = await import('mainnet-js');
  return (type === 'hd' ? HDWallet : Wallet) as NamedWalletClass;
}

/** The first receive address (index 0 for HD wallets), the same one the Dashboard shows. */
function firstAddress(type: 'single' | 'hd', wallet: { getDepositAddress(index?: number): string }): string {
  return type === 'hd' ? wallet.getDepositAddress(0) : wallet.getDepositAddress();
}

/**
 * Reads every wallet listed in the app's wallet list from its existing storage. Wallets whose
 * stored data can't be found are skipped (and reported by name) instead of being invented.
 */
export async function readLocalWalletRecords(metas: LocalWalletMeta[]): Promise<{ records: VaultWalletRecord[]; skipped: string[] }> {
  const records: VaultWalletRecord[] = [];
  const skipped: string[] = [];
  for (const meta of metas) {
    try {
      const cls = await classFor(meta.type);
      // named() creates a brand-new random wallet when the name is unknown - never do that here.
      if (typeof cls.namedExists === 'function' && !(await cls.namedExists(meta.name))) {
        skipped.push(meta.name);
        continue;
      }
      const wallet = await cls.named(meta.name);
      const walletId = wallet.toDbString();
      if (typeof walletId !== 'string' || !walletId) {
        skipped.push(meta.name);
        continue;
      }
      records.push({
        name: meta.name,
        type: meta.type,
        ...(meta.source ? { source: meta.source } : {}),
        walletId,
        address: firstAddress(meta.type, wallet),
      });
    } catch {
      skipped.push(meta.name);
    }
  }
  return { records, skipped };
}

/**
 * Writes one wallet into the app's existing wallet storage (same calls as the existing import
 * flow: mainnet entry plus its testnet twin; a WIF import has no testnet twin).
 * Returns whether the wallet re-derives the same first address that was recorded at backup.
 */
export async function writeWalletRecord(record: VaultWalletRecord, targetName: string): Promise<boolean | null> {
  const { HDWallet, TestNetHDWallet, TestNetWallet, Wallet } = await import('mainnet-js');
  const kind = record.walletId.slice(0, record.walletId.indexOf(':'));
  const testnetId = record.walletId.replace(/^(hd|seed|wif):mainnet:/, '$1:testnet:');

  if (kind === 'hd') {
    await HDWallet.replaceNamed(targetName, record.walletId);
    await TestNetHDWallet.replaceNamed(targetName, testnetId);
  } else if (kind === 'seed') {
    await Wallet.replaceNamed(targetName, record.walletId);
    await TestNetWallet.replaceNamed(targetName, testnetId);
  } else {
    await Wallet.replaceNamed(targetName, record.walletId);
  }

  if (!record.address) return null;
  try {
    const cls = (record.type === 'hd' ? HDWallet : Wallet) as NamedWalletClass;
    const wallet = await cls.named(targetName);
    return firstAddress(record.type, wallet) === record.address;
  } catch {
    return null;
  }
}

/** Max length for a wallet name typed into the rename box (the create flow has no limit; this keeps the UI tidy). */
export const MAX_WALLET_NAME_LENGTH = 40;

/**
 * Checks a proposed new wallet name. Returns an error message, or null when it is fine.
 * Names are compared exactly (case-sensitive), the same way the create/import flow does.
 */
export function validateWalletName(raw: string, currentName: string, existingNames: readonly string[]): string | null {
  const name = raw.trim();
  if (!name) return 'Wallet name is required';
  if (name.length > MAX_WALLET_NAME_LENGTH) return `Wallet name must be ${MAX_WALLET_NAME_LENGTH} characters or fewer`;
  if (name === currentName) return 'That is already the wallet name';
  if (existingNames.includes(name)) return 'Wallet name already exists';
  return null;
}

/**
 * Moves a stored wallet to a new name using the same storage calls the create/import flow uses
 * (replaceNamed on the mainnet entry and its testnet twin). The recovery phrase / key is copied
 * byte-for-byte, so addresses never change. The old entries are left untouched here; the caller
 * removes them only AFTER this resolves, so a failure part-way never loses a wallet.
 */
export async function copyWalletToName(
  oldName: string,
  newName: string,
  type: 'single' | 'hd',
): Promise<{ firstAddressMatches: boolean }> {
  const { HDWallet, TestNetHDWallet, TestNetWallet, Wallet } = await import('mainnet-js');
  const cls = (type === 'hd' ? HDWallet : Wallet) as NamedWalletClass;
  if (typeof cls.namedExists === 'function' && !(await cls.namedExists(oldName))) {
    throw new Error('Stored wallet data was not found on this device');
  }
  const source = await cls.named(oldName);
  const walletId = source.toDbString();
  if (typeof walletId !== 'string' || !walletId) throw new Error('Could not read the stored wallet');
  const oldAddress = firstAddress(type, source);

  const kind = walletId.slice(0, walletId.indexOf(':'));
  const testnetId = walletId.replace(/^(hd|seed|wif):mainnet:/, '$1:testnet:');
  if (kind === 'hd') {
    await HDWallet.replaceNamed(newName, walletId);
    await TestNetHDWallet.replaceNamed(newName, testnetId);
  } else if (kind === 'seed') {
    await Wallet.replaceNamed(newName, walletId);
    await TestNetWallet.replaceNamed(newName, testnetId);
  } else {
    // WIF imports only have a mainnet entry.
    await Wallet.replaceNamed(newName, walletId);
  }

  const copy = await cls.named(newName);
  return { firstAddressMatches: firstAddress(type, copy) === oldAddress };
}
