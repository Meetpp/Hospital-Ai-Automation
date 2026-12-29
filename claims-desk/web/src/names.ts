const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'shri', 'smt', 'kumari', 'master']);
const words = (n: string) => n.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w && !TITLES.has(w)).sort().join(' ');
/** Same rule as the server: same words in any order, titles and case ignored. The server decides; this is only a hint. */
export const namesMatch = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && words(a) !== '' && words(a) === words(b);
