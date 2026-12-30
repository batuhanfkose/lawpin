export type DiffLine =
  { kind: 'removed' | 'added'; text: string } | { kind: 'moved'; from: string; text: string };

const MAX_TABLE_CELLS = 4_000_000;

/** Line diff (longest common subsequence). Unchanged lines are left out. */
export function diffLines(before: readonly string[], after: readonly string[]): DiffLine[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  const a = before.slice(start, endBefore);
  const b = after.slice(start, endAfter);
  const removed = (text: string): DiffLine => ({ kind: 'removed', text });
  const added = (text: string): DiffLine => ({ kind: 'added', text });

  // Very large rewrites are shown as a full replacement to bound memory use.
  if ((a.length + 1) * (b.length + 1) > MAX_TABLE_CELLS)
    return markMoves([...a.map(removed), ...b.map(added)]);

  // common[i * width + j] = length of the longest common subsequence of a[i..] and b[j..]
  const width = b.length + 1;
  const common = new Uint32Array((a.length + 1) * width);
  const at = (i: number, j: number): number => common[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const left = a[i];
    const right = b[j];
    if (left !== undefined && left === right) {
      i++;
      j++;
    } else if (left !== undefined && (right === undefined || at(i + 1, j) >= at(i, j + 1))) {
      result.push(removed(left));
      i++;
    } else if (right !== undefined) {
      result.push(added(right));
      j++;
    }
  }
  return markMoves(result);
}

/** Pair only unambiguous lines with identical text and structural shape after index shifts.
 * Preserve both raw canonical paths; hashes and detection are unchanged.
 */
function markMoves(lines: DiffLine[]): DiffLine[] {
  const key = (line: string): string | null => {
    const colon = line.indexOf(': ');
    if (colon < 1) return null;
    return JSON.stringify([line.slice(0, colon).replace(/\[\d+\]/g, ''), line.slice(colon + 2)]);
  };
  const positions = (kind: 'added' | 'removed'): Map<string, number[]> => {
    const result = new Map<string, number[]>();
    lines.forEach((line, i) => {
      if (line.kind !== kind) return;
      const k = key(line.text);
      if (k !== null) {
        const bucket = result.get(k);
        if (bucket) bucket.push(i);
        else result.set(k, [i]);
      }
    });
    return result;
  };
  const removed = positions('removed');
  const added = positions('added');
  const hidden = new Set<number>();
  const moves = new Map<number, DiffLine>();
  for (const [k, left] of removed) {
    const right = added.get(k);
    if (left.length !== 1 || right?.length !== 1) continue;
    const i = left[0],
      j = right[0];
    if (i === undefined || j === undefined) continue;
    const from = lines[i]?.text,
      to = lines[j]?.text;
    if (from === undefined || to === undefined || from === to) continue;
    hidden.add(i);
    moves.set(j, { kind: 'moved', from, text: to });
  }
  return lines.flatMap((line, i) => (hidden.has(i) ? [] : [moves.get(i) ?? line]));
}
