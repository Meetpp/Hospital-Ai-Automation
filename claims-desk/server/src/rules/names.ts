const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'shri', 'smt', 'kumari', 'master']);

/** Name as a sorted list of words, without titles, case or punctuation. */
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !TITLES.has(w))
    .sort();
}

/** True when two names have the same words in any order ("Kapoor Neha" = "Mrs. Neha Kapoor"). */
export function namesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = nameWords(a);
  const y = nameWords(b);
  return x.length > 0 && x.join(' ') === y.join(' ');
}
