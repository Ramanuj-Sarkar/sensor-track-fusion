/**
 * Minimum-cost assignment (Hungarian algorithm, shortest-augmenting-path form with
 * row/column potentials). O(n^2 m) for an n x m matrix, n <= m.
 *
 * `cost[i][j]` is the cost of giving row i to column j. Every entry must be finite;
 * to forbid a pairing, give it a cost larger than any real total and discard it afterwards
 * (see `assignGated`). Rectangular matrices are supported: the smaller side is fully
 * assigned and the larger side leaves some members unassigned.
 *
 * Returns, for each row, the assigned column index or -1.
 */
export function hungarian(cost: readonly (readonly number[])[]): number[] {
  const rows = cost.length;
  const cols = cost[0]?.length ?? 0;
  if (rows === 0 || cols === 0) return new Array<number>(rows).fill(-1);
  if (rows > cols) {
    // Solve the transpose, then invert the mapping.
    const t = Array.from({ length: cols }, (_, j) => Array.from({ length: rows }, (_, i) => cost[i]?.[j] ?? 0));
    const byCol = hungarian(t); // for each column, the row it received
    const out = new Array<number>(rows).fill(-1);
    byCol.forEach((row, col) => {
      if (row >= 0) out[row] = col;
    });
    return out;
  }

  const INF = Number.POSITIVE_INFINITY;
  // 1-indexed working arrays; index 0 is a sentinel column.
  const u = new Array<number>(rows + 1).fill(0);
  const v = new Array<number>(cols + 1).fill(0);
  const owner = new Array<number>(cols + 1).fill(0); // owner[j] = row holding column j
  const way = new Array<number>(cols + 1).fill(0);

  for (let i = 1; i <= rows; i++) {
    owner[0] = i;
    let j0 = 0;
    const minv = new Array<number>(cols + 1).fill(INF);
    const used = new Array<boolean>(cols + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = owner[j0] ?? 0;
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= cols; j++) {
        if (used[j]) continue;
        const cur = (cost[i0 - 1]?.[j - 1] ?? 0) - (u[i0] ?? 0) - (v[j] ?? 0);
        if (cur < (minv[j] ?? INF)) {
          minv[j] = cur;
          way[j] = j0;
        }
        if ((minv[j] ?? INF) < delta) {
          delta = minv[j] ?? INF;
          j1 = j;
        }
      }
      for (let j = 0; j <= cols; j++) {
        if (used[j]) {
          u[owner[j] ?? 0] = (u[owner[j] ?? 0] ?? 0) + delta;
          v[j] = (v[j] ?? 0) - delta;
        } else {
          minv[j] = (minv[j] ?? INF) - delta;
        }
      }
      j0 = j1;
    } while ((owner[j0] ?? 0) !== 0);
    // Augment along the alternating path.
    do {
      const j1 = way[j0] ?? 0;
      owner[j0] = owner[j1] ?? 0;
      j0 = j1;
    } while (j0 !== 0);
  }

  const out = new Array<number>(rows).fill(-1);
  for (let j = 1; j <= cols; j++) {
    const row = owner[j] ?? 0;
    if (row > 0) out[row - 1] = j - 1;
  }
  return out;
}

/** Stand-in cost for a forbidden pairing; far above any real total so it is only chosen as a last resort. */
export const FORBIDDEN = 1e9;

/**
 * Assignment where `Infinity` marks a forbidden pairing. Returns [row, col] pairs for
 * allowed assignments only, maximising the number of allowed pairs first and minimising
 * their total cost second (a forbidden pairing costs more than any number of real ones).
 */
export function assignGated(cost: readonly (readonly number[])[]): [number, number][] {
  const finite = cost.map((row) => row.map((c) => (Number.isFinite(c) ? c : FORBIDDEN)));
  const pairs: [number, number][] = [];
  hungarian(finite).forEach((col, row) => {
    if (col >= 0 && (finite[row]?.[col] ?? FORBIDDEN) < FORBIDDEN) pairs.push([row, col]);
  });
  return pairs;
}
