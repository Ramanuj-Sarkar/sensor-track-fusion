/** Tiny dense-matrix helpers. Sizes here are 2x2 and 4x4, so clarity beats speed. */
export type Mat = readonly (readonly number[])[];

export const rows = (m: Mat): number => m.length;
export const cols = (m: Mat): number => m[0]?.length ?? 0;
export const at = (m: Mat, i: number, j: number): number => m[i]?.[j] ?? 0;

export const build = (r: number, c: number, f: (i: number, j: number) => number): number[][] =>
  Array.from({ length: r }, (_, i) => Array.from({ length: c }, (_, j) => f(i, j)));

export const eye = (n: number): number[][] => build(n, n, (i, j) => (i === j ? 1 : 0));
export const transpose = (m: Mat): number[][] => build(cols(m), rows(m), (i, j) => at(m, j, i));
export const add = (a: Mat, b: Mat): number[][] => build(rows(a), cols(a), (i, j) => at(a, i, j) + at(b, i, j));
export const sub = (a: Mat, b: Mat): number[][] => build(rows(a), cols(a), (i, j) => at(a, i, j) - at(b, i, j));

export function mul(a: Mat, b: Mat): number[][] {
  if (cols(a) !== rows(b)) throw new Error(`dimension mismatch: ${rows(a)}x${cols(a)} * ${rows(b)}x${cols(b)}`);
  return build(rows(a), cols(b), (i, j) => {
    let sum = 0;
    for (let k = 0; k < cols(a); k++) sum += at(a, i, k) * at(b, k, j);
    return sum;
  });
}

export function inv2(m: Mat): number[][] {
  const a = at(m, 0, 0);
  const b = at(m, 0, 1);
  const c = at(m, 1, 0);
  const d = at(m, 1, 1);
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) throw new Error('singular matrix');
  return [
    [d / det, -b / det],
    [-c / det, a / det],
  ];
}
