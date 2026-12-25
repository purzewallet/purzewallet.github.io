import { ref } from 'vue';

const ids = ref<Set<string> | null>(null);
let loading = false;

/** Loads the list once for the whole app. null = not known, so no badge is shown. */
export function useVerifiedTokens() {
  if (!ids.value && !loading) {
    loading = true;
    fetch(`${import.meta.env.BASE_URL}verified-tokens.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { tokens: { id: string }[] }) => { ids.value = new Set(d.tokens.map((t) => t.id)); })
      .catch(() => { loading = false; });
  }
  return ids;
}
