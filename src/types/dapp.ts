export interface Dapp {
  id: string; name: string; tagline: string; description: string; category: string;
  url: string; deepLink: string; connectUrl: string; connectType: 'WalletConnect' | 'WizardConnect';
  logoEmoji: string; logoUrl: string; featured: boolean; featuredOrder: number; domains: string[];
}
