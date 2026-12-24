// Links between Purze and ToknCap. Only a 64-character hex category ID is ever accepted.
const TOKNCAP = 'https://tokncap.pages.dev';
const CATEGORY = /^[0-9a-f]{64}$/;

export const toknCapTokenUrl = (category: string) => `${TOKNCAP}/token?id=${encodeURIComponent(category)}`;
export const toknCapEmbedUrl = (category: string, theme: 'dark' | 'light') =>
  `${TOKNCAP}/embed?id=${encodeURIComponent(category)}&theme=${theme}&info=1`;

/** The token asked for by `?swap=<id>`, or null. It only preselects a token; nothing is ever sent. */
export function parseSwapLink(search: string): string | null {
  const id = new URLSearchParams(search).get('swap')?.toLowerCase() ?? '';
  return CATEGORY.test(id) ? id : null;
}
