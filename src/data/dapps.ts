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
