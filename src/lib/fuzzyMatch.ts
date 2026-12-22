import fuzzysort from 'fuzzysort';

/**
 * Forgiving name match for search boxes. An exact fragment always matches; from three letters on,
 * letters in order also match, so "bely" finds "Belly". Only for names: never use it on long ids.
 */
export function fuzzyIncludes(text: string, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  if (text.toLocaleLowerCase().includes(needle)) return true;
  return needle.length >= 3 && fuzzysort.single(needle, text) !== null;
}
