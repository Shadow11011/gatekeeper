/**
 * Turn a human event name into a URL-safe kebab-case slug. Pure and
 * deterministic so it can be unit-tested and reused by the seed script.
 */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-') // non-alphanumerics become hyphens
    .replace(/^-+|-+$/g, '') // trim leading/trailing hyphens
    .replace(/-{2,}/g, '-'); // collapse repeats
}

/** Append a short suffix to disambiguate a slug collision. */
export function withSuffix(slug: string, suffix: string): string {
  const base = slug || 'event';
  return `${base}-${suffix}`;
}
