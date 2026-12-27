// UI state machine for "Backup to Nostr" / "Restore from Nostr".
//
// Secrets (nsec, passphrase, decrypted vault) are deliberately NOT reactive state: they live in
// a plain closure variable (`session`) so they don't end up in Vue's reactive proxies or
// devtools, are never written to any storage, and are wiped by endSession().
// The two <input> fields (nsec / passphrase) are the only reactive copies while the user types;
// they are cleared as soon as the credentials have been read.

import { computed, onBeforeUnmount, ref, type Ref } from 'vue';
import { MIN_PASSPHRASE_LENGTH } from '../lib/nostrConfig';
import type { NostrSigner } from '../lib/nostrSigner';
import type { VaultLookup } from '../lib/nostrVault';

// nostr-tools and the relay code are only needed when someone opens Nostr backup/restore, so they
// are loaded on first use instead of being part of the initial download.
const loadSigner = () => import('../lib/nostrSigner');
const loadVault = () => import('../lib/nostrVault');
import {
  assertStrongEnoughPassphrase,
  buildVaultPayload,
  NostrVaultError,
  toSafeMessage,
  uniqueRestoredName,
  type VaultPayload,
  type VaultWalletRecord,
} from '../lib/vaultCrypto';
import { readLocalWalletRecords, writeWalletRecord, type LocalWalletMeta } from '../lib/walletVaultStorage';
import { truncateAddress } from '../lib/walletIdentity';

export type NostrFlow = 'backup' | 'restore';
export type NostrStep =
  | 'credentials'
  | 'no-vault'
  | 'vault-found'
  | 'confirm-replace-backup'
  | 'select'
  | 'local-conflict'
  | 'confirm-replace-local'
  | 'done';

export type NostrRestoreItem = {
  index: number;
  name: string;
  type: 'single' | 'hd';
  source?: 'created' | 'imported';
  address?: string;
  selected: boolean;
};

type Deps = {
  wallets: Ref<LocalWalletMeta[]>;
  activeWalletName: Ref<string>;
  /** Replaces the app's wallet list, saves it, and loads `nextActive` (if given). */
  commitWallets: (list: LocalWalletMeta[], nextActive: string | null) => Promise<void>;
  setStatus: (message: string) => void;
};

type Session = {
  signer: NostrSigner;
  passphrase: string;
  lookup: VaultLookup;
  vault: VaultPayload | null;
  timer: ReturnType<typeof setTimeout>;
};

const SESSION_TIMEOUT_MS = 5 * 60 * 1000;

export function useNostrVault(deps: Deps) {
  const open = ref(false);
  const flow = ref<NostrFlow>('backup');
  const step = ref<NostrStep>('credentials');
  const busy = ref('');
  const error = ref('');

  const nsecInput = ref('');
  const passphraseInput = ref('');
  const passphraseConfirm = ref('');
  const showNsec = ref(false);
  const showPassphrase = ref(false);

  const identity = ref('');
  const relayNote = ref('');
  const existing = ref<{ createdAt: number; walletCount: number | null; canRead: boolean } | null>(null);
  const restoreItems = ref<NostrRestoreItem[]>([]);
  const conflict = ref<{ localNames: string[]; backupCount: number; selectedCount: number } | null>(null);
  const confirmChecked = ref(false);
  const confirmText = ref('');
  const result = ref<{ title: string; lines: string[] }>({ title: '', lines: [] });

  let session: Session | null = null;

  // ----- session handling -------------------------------------------------

  function endSession() {
    if (!session) return;
    clearTimeout(session.timer);
    session.signer.dispose();
    session = null;
  }

  function clearSecretsFromForm() {
    nsecInput.value = '';
    passphraseInput.value = '';
    passphraseConfirm.value = '';
    showNsec.value = false;
    showPassphrase.value = false;
  }

  function resetState(nextFlow: NostrFlow) {
    endSession();
    clearSecretsFromForm();
    flow.value = nextFlow;
    step.value = 'credentials';
    busy.value = '';
    error.value = '';
    identity.value = '';
    relayNote.value = '';
    existing.value = null;
    restoreItems.value = [];
    conflict.value = null;
    confirmChecked.value = false;
    confirmText.value = '';
    result.value = { title: '', lines: [] };
  }

  function openBackup() {
    resetState('backup');
    open.value = true;
  }

  function openRestore() {
    resetState('restore');
    open.value = true;
  }

  function close() {
    if (busy.value) return;
    endSession();
    clearSecretsFromForm();
    restoreItems.value = [];
    open.value = false;
  }

  /** Back to the first screen after a failure; the key and passphrase must be entered again. */
  function failToCredentials(message: string) {
    endSession();
    clearSecretsFromForm();
    step.value = 'credentials';
    error.value = message;
  }

  onBeforeUnmount(() => {
    endSession();
  });

  // ----- step 1: credentials ----------------------------------------------

  async function submitCredentials() {
    if (busy.value) return;
    error.value = '';
    const nsec = nsecInput.value;
    const passphrase = passphraseInput.value;
    if (!nsec.trim()) {
      error.value = 'Enter your Nostr private key (nsec).';
      return;
    }
    if (!passphrase) {
      error.value = 'Enter your vault passphrase.';
      return;
    }

    let signer: NostrSigner;
    try {
      if (flow.value === 'backup') assertStrongEnoughPassphrase(passphrase);
      const { createNsecSigner } = await loadSigner();
      signer = createNsecSigner(nsec);
    } catch (caught) {
      error.value = toSafeMessage(caught);
      return;
    }

    // The nsec text has been decoded into the signer: remove every other copy right away.
    nsecInput.value = '';
    passphraseInput.value = '';
    showNsec.value = false;
    showPassphrase.value = false;

    busy.value = 'Checking Nostr relays...';
    let started = false;
    try {
      const { lookupVault, formatNpub, openVault } = await loadVault();
      const lookup = await lookupVault(signer);
      session = {
        signer,
        passphrase,
        lookup,
        vault: null,
        timer: setTimeout(() => {
          endSession();
          open.value = false;
          restoreItems.value = [];
          deps.setStatus('Nostr session timed out. Nothing was changed.');
        }, SESSION_TIMEOUT_MS),
      };
      started = true;

      identity.value = formatNpub(lookup.pubkey);
      relayNote.value =
        lookup.relaysAnswered < lookup.relaysQueried
          ? `${lookup.relaysQueried - lookup.relaysAnswered} of ${lookup.relaysQueried} relays could not be reached.`
          : '';

      if (!lookup.latest) {
        if (flow.value === 'restore') throw new NostrVaultError('not-found');
        step.value = 'no-vault';
        return;
      }

      const createdAt = lookup.latest.created_at;
      try {
        session.vault = await openVault(lookup.latest, passphrase, signer);
        existing.value = { createdAt, walletCount: session.vault.wallets.length, canRead: true };
      } catch (caught) {
        if (flow.value === 'restore') throw caught;
        if (caught instanceof NostrVaultError && caught.code === 'decrypt-failed') {
          existing.value = { createdAt, walletCount: null, canRead: false };
        } else {
          throw caught;
        }
      }

      if (flow.value === 'restore') {
        prepareSelection();
      } else {
        step.value = 'vault-found';
      }
    } catch (caught) {
      if (!started) signer.dispose();
      failToCredentials(toSafeMessage(caught));
    } finally {
      busy.value = '';
    }
  }

  // ----- backup -----------------------------------------------------------

  const needsPassphraseConfirm = computed(
    () => step.value === 'no-vault' || (step.value === 'confirm-replace-backup' && !!existing.value && !existing.value.canRead),
  );

  function chooseReplaceBackup() {
    error.value = '';
    confirmChecked.value = false;
    passphraseConfirm.value = '';
    step.value = 'confirm-replace-backup';
  }

  function chooseRestoreExisting() {
    if (!session?.vault) return;
    error.value = '';
    flow.value = 'restore';
    prepareSelection();
  }

  async function createBackup() {
    if (busy.value || !session) return;
    if (step.value !== 'no-vault' && step.value !== 'confirm-replace-backup') return;
    error.value = '';

    if (step.value === 'confirm-replace-backup' && !confirmChecked.value) {
      error.value = 'Please confirm that you want to replace the existing backup.';
      return;
    }
    if (needsPassphraseConfirm.value && passphraseConfirm.value !== session.passphrase) {
      error.value = 'The passphrases do not match.';
      return;
    }

    busy.value = 'Encrypting and publishing...';
    try {
      const { records, skipped } = await readLocalWalletRecords(deps.wallets.value);
      if (records.length === 0) throw new NostrVaultError('no-wallets');

      const vault = buildVaultPayload(records, deps.activeWalletName.value || undefined, session.vault?.createdAt);
      const { sealVault, publishVault } = await loadVault();
      const content = await sealVault(vault, session.passphrase, session.signer);
      const summary = await publishVault(content, session.signer, session.lookup.latest);

      const lines = [
        `${records.length} wallet${records.length === 1 ? '' : 's'} encrypted and published.`,
        `Accepted by ${summary.accepted.length} of ${summary.accepted.length + summary.rejected.length} relays (${summary.accepted.join(', ')}).`,
      ];
      if (summary.rejected.length > 0) {
        lines.push(`Not accepted: ${summary.rejected.map((item) => `${item.host} (${item.reason})`).join(', ')}.`);
      }
      if (skipped.length > 0) {
        lines.push(`Not included (stored data missing): ${skipped.join(', ')}.`);
      }
      result.value = { title: 'Backup complete', lines };
      deps.setStatus(`Nostr backup complete (${records.length} wallets)`);
      endSession();
      step.value = 'done';
    } catch (caught) {
      failToCredentials(toSafeMessage(caught));
    } finally {
      busy.value = '';
    }
  }

  // ----- restore ----------------------------------------------------------

  function prepareSelection() {
    const vault = session?.vault;
    if (!vault) {
      failToCredentials(toSafeMessage(new NostrVaultError('corrupted')));
      return;
    }
    restoreItems.value = vault.wallets.map((wallet, index) => ({
      index,
      name: wallet.name,
      type: wallet.type,
      source: wallet.source,
      address: wallet.address,
      selected: true,
    }));
    step.value = 'select';
  }

  const selectedCount = computed(() => restoreItems.value.filter((item) => item.selected).length);
  const allSelected = computed(() => restoreItems.value.length > 0 && selectedCount.value === restoreItems.value.length);

  function toggleAll() {
    const next = !allSelected.value;
    restoreItems.value = restoreItems.value.map((item) => ({ ...item, selected: next }));
  }

  function toggleItem(index: number) {
    restoreItems.value = restoreItems.value.map((item) => (item.index === index ? { ...item, selected: !item.selected } : item));
  }

  /** "Restore Selected Wallets": never overwrites local wallets without asking. */
  function confirmSelection() {
    if (selectedCount.value === 0) {
      error.value = 'Select at least one wallet to restore.';
      return;
    }
    error.value = '';
    if (deps.wallets.value.length === 0) {
      void commitRestore('replace');
      return;
    }
    conflict.value = {
      localNames: deps.wallets.value.map((wallet) => wallet.name),
      backupCount: restoreItems.value.length,
      selectedCount: selectedCount.value,
    };
    step.value = 'local-conflict';
  }

  function chooseReplaceLocal() {
    confirmChecked.value = false;
    confirmText.value = '';
    error.value = '';
    step.value = 'confirm-replace-local';
  }

  const replaceLocalConfirmed = computed(() => confirmChecked.value && confirmText.value.trim().toUpperCase() === 'REPLACE');

  function confirmReplaceLocal() {
    if (!replaceLocalConfirmed.value) {
      error.value = 'Tick the box and type REPLACE to continue.';
      return;
    }
    void commitRestore('replace');
  }

  function chooseMerge() {
    void commitRestore('merge');
  }

  function backToSelection() {
    error.value = '';
    step.value = 'select';
  }

  async function commitRestore(strategy: 'replace' | 'merge') {
    if (busy.value || !session?.vault) return;
    const vault = session.vault;
    const chosen = restoreItems.value.filter((item) => item.selected).map((item) => vault.wallets[item.index]);
    if (chosen.length === 0) return;

    busy.value = 'Restoring wallets...';
    error.value = '';
    const localMetas = [...deps.wallets.value];
    const written: string[] = [];
    let rollbackRecords: VaultWalletRecord[] = [];
    let committed = false;
    try {
      const { partitionIncomingWallets, readExistingFingerprints } = await import('../lib/duplicateWallet');
      const toWrite: { record: VaultWalletRecord; name: string }[] = [];
      const skippedDuplicates: string[] = [];
      const pathWarnings: string[] = [];

      // Duplicate prevention: same address (any format) or same phrase at the same account path.
      // Merge checks the backup against this device AND against itself; replace only against itself
      // (the local list is being replaced). Duplicates are skipped, the rest of the batch continues.
      const local = strategy === 'merge' ? await readExistingFingerprints(localMetas) : { index: [], unreadable: [] as string[] };
      if (local.unreadable.length > 0) throw new NostrVaultError('corrupted');
      const { accepted, skipped, warnings } = await partitionIncomingWallets(chosen, local.index);
      for (const item of skipped) skippedDuplicates.push(`${item.record.name} (same as ${item.matchName}, ${truncateAddress(item.address)})`);
      for (const item of warnings) pathWarnings.push(`${item.record.name} uses the same recovery phrase as ${item.matchName} with a different path`);

      if (strategy === 'merge') {
        const taken = new Set(localMetas.map((wallet) => wallet.name));
        for (const record of accepted) {
          const name = uniqueRestoredName(record.name, taken);
          taken.add(name);
          toWrite.push({ record, name });
        }
      } else {
        for (const record of accepted) toWrite.push({ record, name: record.name });
        // Same-name local wallets are about to be overwritten: keep a copy in memory so a failure
        // half-way through can put them back.
        const collidingNames = new Set(toWrite.map((item) => item.name));
        rollbackRecords = (await readLocalWalletRecords(localMetas.filter((wallet) => collidingNames.has(wallet.name)))).records;
      }

      const mismatches: string[] = [];
      for (const item of toWrite) {
        const matches = await writeWalletRecord(item.record, item.name);
        written.push(item.name);
        if (matches === false) mismatches.push(item.name);
      }

      const restoredMetas: LocalWalletMeta[] = toWrite.map((item) => ({
        name: item.name,
        type: item.record.type,
        ...(item.record.source ? { source: item.record.source } : {}),
      }));

      let nextActive: string | null = null;
      let list: LocalWalletMeta[];
      if (strategy === 'replace') {
        list = restoredMetas;
        nextActive = restoredMetas.find((meta) => meta.name === vault.activeWalletName)?.name ?? restoredMetas[0]?.name ?? null;
      } else {
        list = [...localMetas, ...restoredMetas];
      }

      await deps.commitWallets(list, nextActive);
      committed = true;

      const lines = [`${toWrite.length} wallet${toWrite.length === 1 ? '' : 's'} restored.`];
      if (strategy === 'merge' && toWrite.some((item) => item.name !== item.record.name)) {
        lines.push('Wallets whose name already existed were added with "(restored)" in the name; nothing was overwritten.');
      }
      if (skippedDuplicates.length > 0) lines.push(`Wallet already imported (skipped): ${skippedDuplicates.join(', ')}.`);
      if (pathWarnings.length > 0) lines.push(`Note: ${pathWarnings.join('; ')}.`);
      if (mismatches.length > 0) lines.push(`Warning: the first address of ${mismatches.join(', ')} differs from the one saved in the backup. Check the derivation path before using it.`);
      result.value = { title: 'Restore complete', lines };
      deps.setStatus(
        toWrite.length === 0 && skippedDuplicates.length > 0
          ? 'Wallet already imported: nothing new to restore'
          : `Restored ${toWrite.length} wallet${toWrite.length === 1 ? '' : 's'} from Nostr`,
      );
      endSession();
      restoreItems.value = [];
      step.value = 'done';
    } catch (caught) {
      // Put back any local wallet that was overwritten before the failure (only if the new wallet
      // list was never committed; afterwards the restored wallets are the source of truth).
      for (const record of committed ? [] : rollbackRecords) {
        if (written.includes(record.name)) {
          try {
            await writeWalletRecord(record, record.name);
          } catch {
            // Best effort only.
          }
        }
      }
      endSession();
      clearSecretsFromForm();
      restoreItems.value = [];
      step.value = 'credentials';
      error.value = 'The wallets could not be restored. Your existing wallets were left as they were. Please try again.';
    } finally {
      busy.value = '';
    }
  }

  function formatDate(seconds: number): string {
    return new Date(seconds * 1000).toLocaleString();
  }

  return {
    formatNostrDate: formatDate,
    nostrOpen: open,
    nostrFlow: flow,
    nostrStep: step,
    nostrBusy: busy,
    nostrError: error,
    nostrNsecInput: nsecInput,
    nostrPassphraseInput: passphraseInput,
    nostrPassphraseConfirm: passphraseConfirm,
    nostrShowNsec: showNsec,
    nostrShowPassphrase: showPassphrase,
    nostrIdentity: identity,
    nostrRelayNote: relayNote,
    nostrExisting: existing,
    nostrRestoreItems: restoreItems,
    nostrConflict: conflict,
    nostrConfirmChecked: confirmChecked,
    nostrConfirmText: confirmText,
    nostrResult: result,
    nostrSelectedCount: selectedCount,
    nostrAllSelected: allSelected,
    nostrNeedsPassphraseConfirm: needsPassphraseConfirm,
    nostrReplaceLocalConfirmed: replaceLocalConfirmed,
    nostrMinPassphraseLength: MIN_PASSPHRASE_LENGTH,
    openNostrBackup: openBackup,
    openNostrRestore: openRestore,
    closeNostr: close,
    submitNostrCredentials: submitCredentials,
    chooseNostrReplaceBackup: chooseReplaceBackup,
    chooseNostrRestoreExisting: chooseRestoreExisting,
    createNostrBackup: createBackup,
    toggleNostrAll: toggleAll,
    toggleNostrItem: toggleItem,
    confirmNostrSelection: confirmSelection,
    chooseNostrReplaceLocal: chooseReplaceLocal,
    confirmNostrReplaceLocal: confirmReplaceLocal,
    chooseNostrMerge: chooseMerge,
    backNostrToSelection: backToSelection,
  };
}
