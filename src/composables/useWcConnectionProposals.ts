import { computed, ref } from 'vue';

export type WcConnectionProposal = {
  id: number;
  appName: string;
  appUrl?: string;
  appIcon?: string;
};

type WcConnectionProposalsOptions = {
  isReady: () => boolean;
  hasActiveWallet: () => boolean;
  approveProposal: (proposal: WcConnectionProposal) => Promise<void>;
  rejectProposal: (id: number, message: string) => Promise<void>;
  onApproved: (proposal: WcConnectionProposal) => void;
  onQueued: (proposal: WcConnectionProposal) => void;
  setStatus: (message: string) => void;
};

const MAX_PENDING_PROPOSALS = 5;

export function useWcConnectionProposals(options: WcConnectionProposalsOptions) {
  const pendingWcConnectionProposals = ref<WcConnectionProposal[]>([]);
  const isHandlingWcConnectionProposal = ref(false);
  const pendingWcConnectionProposal = computed(() => pendingWcConnectionProposals.value[0] ?? null);
  const hasPendingWcConnectionProposal = computed(() => pendingWcConnectionProposals.value.length > 0);
  const pendingWcConnectionProposalCount = computed(() => pendingWcConnectionProposals.value.length);

  function dequeueProposal(id: number) {
    pendingWcConnectionProposals.value = pendingWcConnectionProposals.value.filter((item) => item.id !== id);
  }

  async function receiveProposal(
    proposal: WcConnectionProposal,
    reject: (id: number, message: string) => Promise<void> = options.rejectProposal,
  ) {
    if (!options.hasActiveWallet()) {
      await reject(proposal.id, 'No active wallet selected.');
      options.setStatus(`WalletConnect rejected for ${proposal.appName}: no active wallet selected`);
      return;
    }

    if (pendingWcConnectionProposals.value.length >= MAX_PENDING_PROPOSALS) {
      await reject(proposal.id, 'Too many pending connection approvals.');
      options.setStatus(`WalletConnect request from ${proposal.appName} was rejected: too many pending approvals`);
      return;
    }

    pendingWcConnectionProposals.value = [...pendingWcConnectionProposals.value, proposal];
    options.onQueued(proposal);
    options.setStatus(`Connection approval required for ${proposal.appName}`);
  }

  async function approvePendingWcConnectionProposal() {
    const proposal = pendingWcConnectionProposal.value;
    if (!options.isReady() || !proposal || isHandlingWcConnectionProposal.value) return;
    isHandlingWcConnectionProposal.value = true;
    try {
      await options.approveProposal(proposal);
      options.onApproved(proposal);
      dequeueProposal(proposal.id);
      options.setStatus(`WalletConnect approved for ${proposal.appName}`);
    } catch (error) {
      options.setStatus(error instanceof Error ? error.message : 'Failed to approve WalletConnect connection');
    } finally {
      isHandlingWcConnectionProposal.value = false;
    }
  }

  async function rejectPendingWcConnectionProposal() {
    const proposal = pendingWcConnectionProposal.value;
    if (!options.isReady() || !proposal || isHandlingWcConnectionProposal.value) return;
    isHandlingWcConnectionProposal.value = true;
    try {
      await options.rejectProposal(proposal.id, 'User rejected connection.');
      dequeueProposal(proposal.id);
      options.setStatus(`WalletConnect connection rejected for ${proposal.appName}`);
    } finally {
      isHandlingWcConnectionProposal.value = false;
    }
  }

  return {
    pendingWcConnectionProposals,
    pendingWcConnectionProposal,
    pendingWcConnectionProposalCount,
    hasPendingWcConnectionProposal,
    isHandlingWcConnectionProposal,
    receiveProposal,
    approvePendingWcConnectionProposal,
    rejectPendingWcConnectionProposal,
  };
}
