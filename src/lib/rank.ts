/**
 * Fractional ranks: a string that sorts between its neighbours, so a drag
 * rewrites one row (SRS, Methodology rules). Keys use digits and letters in
 * ASCII order and compare with plain `<` (the column is collated "C").
 */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;

function midpoint(a: string, b: string | null): string {
  // a < b, both made of DIGITS; returns c with a < c < b
  let i = 0;
  let out = "";
  for (;;) {
    const ca = i < a.length ? DIGITS.indexOf(a[i]) : 0;
    const cb = b !== null && i < b.length ? DIGITS.indexOf(b[i]) : BASE;
    if (ca === cb) {
      out += DIGITS[ca];
      i++;
      continue;
    }
    if (cb - ca > 1) {
      return out + DIGITS[Math.floor((ca + cb) / 2)];
    }
    // adjacent digits: take a's digit and find room after it
    out += DIGITS[ca];
    const restA = a.slice(i + 1);
    return out + midpoint(restA, null);
  }
}

/** A key strictly between `before` and `after` (either may be null for an end). */
export function rankBetween(before: string | null | undefined, after: string | null | undefined): string {
  const a = before ?? "";
  const b = after ?? null;
  if (b !== null && a >= b) {
    // out of order input: fall back to just after `a`
    return midpoint(a, null);
  }
  return midpoint(a, b);
}

/** Fresh, evenly spread keys of one length for a whole list (used when ties make a gap impossible). */
export function rerank(n: number): string[] {
  if (n <= 0) return [];
  let len = 1;
  while (Math.pow(BASE, len) < (n + 1) * 4) len++;
  const space = Math.pow(BASE, len);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    let v = Math.floor(((i + 1) * space) / (n + 1));
    if (v % BASE === 0) v += 1; // never end in "0"
    let k = "";
    for (let d = 0; d < len; d++) {
      k = DIGITS[v % BASE] + k;
      v = Math.floor(v / BASE);
    }
    out.push(k);
  }
  return out;
}

/** True when two neighbours share a key, so nothing fits between them. */
export function hasTies(list: { rank: string }[]): boolean {
  for (let i = 1; i < list.length; i++) if (list[i - 1].rank >= list[i].rank) return true;
  return false;
}

/** n evenly spaced keys after `start` (for creating a list in one go). */
export function ranksAfter(start: string | null, n: number): string[] {
  const out: string[] = [];
  let prev = start;
  for (let k = 0; k < n; k++) {
    prev = rankBetween(prev, null);
    out.push(prev);
  }
  return out;
}

export function compareRank(a: { rank: string; created_at?: string }, b: { rank: string; created_at?: string }): number {
  if (a.rank < b.rank) return -1;
  if (a.rank > b.rank) return 1;
  return (a.created_at ?? "").localeCompare(b.created_at ?? "");
}

/** Rank for dropping item at `index` in `list` (list excludes the moved item). */
export function rankForIndex(list: { rank: string }[], index: number): string {
  const before = index > 0 ? list[index - 1]?.rank ?? null : null;
  const after = index < list.length ? list[index]?.rank ?? null : null;
  if (before !== null && after !== null && before >= after) {
    // equal ranks (e.g. rows created by sync): place just after `before`
    return rankBetween(before, null);
  }
  return rankBetween(before, after);
}
