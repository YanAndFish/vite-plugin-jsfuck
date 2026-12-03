export interface BalancedJoinOptions {
  /** Number of terms combined per leaf group before balancing into a binary tree. */
  readonly leafSize?: number;
  /**
   * Prefix prepended to every leaf group (e.g. `[]+`) so every leaf evaluates
   * to a string before being joined with `+`.
   */
  readonly leafPrefix?: string;
}

/**
 * Joins an array of JSFuck expression terms with `+` using a balanced binary
 * tree of leaf chunks.
 *
 * A naive left-associative `t1+t2+...+tN` chain creates an AST of depth O(N),
 * which can overflow engine parser recursion stacks on large bundles. Grouping
 * into leaves and combining pairwise caps AST depth to O(leafSize + log2(N)).
 */
export function joinBalanced(
  terms: readonly string[],
  options: BalancedJoinOptions = {},
): string {
  const leafSize = options.leafSize ?? 128;
  const leafPrefix = options.leafPrefix ?? '';

  if (terms.length === 0) {
    return '([]+[])';
  }
  if (terms.length === 1) {
    const single = terms[0]!;
    return leafPrefix ? `(${leafPrefix}${single})` : single;
  }

  let level: string[] = [];
  for (let i = 0; i < terms.length; i += leafSize) {
    const slice = terms.slice(i, i + leafSize);
    const body = slice.join('+');
    level.push(leafPrefix ? `(${leafPrefix}${body})` : `(${body})`);
  }

  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]!;
      const right = level[i + 1];
      next.push(right !== undefined ? `(${left}+${right})` : left);
    }
    level = next;
  }

  return level[0]!;
}
