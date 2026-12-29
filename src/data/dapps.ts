// To add a dApp: copy 1 object in dapps.json, change id/name/url/deepLink/connectUrl/domains,
// set featured true/false. No code change needed. (JSON files cannot hold comments.)
import type { Dapp } from '../types/dapp';
import data from './dapps.json';

export const dapps = data as Dapp[];
export const getFeaturedDapps = () => dapps.filter((d) => d.featured).sort((a, b) => a.featuredOrder - b.featuredOrder);
export const getDappsByCategory = (cat: string) => (cat === 'All' ? dapps : dapps.filter((d) => d.category === cat));
export const searchDapps = (query: string) => {
  const q = query.trim().toLowerCase();
  return dapps.filter((d) => `${d.name} ${d.tagline} ${d.description} ${d.category}`.toLowerCase().includes(q));
};
export const getDappByDomain = (domain: string) => dapps.find((d) => d.domains.includes(domain.toLowerCase()));
export const getDappByUrl = (url?: string) => {
  try { return url ? getDappByDomain(new URL(url).hostname) : undefined; } catch { return undefined; }
};
export const getAllCategories = () => [...new Set(dapps.map((d) => d.category))];

/**
 * Where "Open" on a connected session should go. Prefers the dApp's own http(s) address. Some dApps
 * (e.g. Kepler over WizardConnect) send only a name, so fall back to the curated catalog entry with
 * exactly that name. The name is self-reported, so this only ever yields our curated URL.
 */
export const getDappOpenUrl = (url?: string, name?: string): string => {
  try {
    const parsed = new URL(url ?? '');
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    // No usable address from the dApp.
  }
  const wanted = (name ?? '').trim().toLowerCase();
  return dapps.find((d) => d.name.toLowerCase() === wanted)?.deepLink ?? '';
};
