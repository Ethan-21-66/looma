export type DiffLineKind = 'equal' | 'add' | 'remove';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  leftLine?: number;
  rightLine?: number;
}

export interface LineDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
}

const MAX_LCS_CELLS = 250_000;

/**
 * Computes a deterministic line-by-line diff between two strings using LCS
 * with a bounded cell fallback for very large files so the UI never freezes.
 */
export function computeLineDiff(left: string, right: string): LineDiffResult {
  const leftLines = left === '' ? [] : left.split(/\r?\n/);
  const rightLines = right === '' ? [] : right.split(/\r?\n/);

  if (leftLines.length === 0 && rightLines.length === 0) {
    return { lines: [], added: 0, removed: 0, unchanged: 0 };
  }

  // Trim identical prefix and suffix lines first to shrink DP table.
  let prefix = 0;
  while (
    prefix < leftLines.length &&
    prefix < rightLines.length &&
    leftLines[prefix] === rightLines[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < leftLines.length - prefix &&
    suffix < rightLines.length - prefix &&
    leftLines[leftLines.length - 1 - suffix] ===
      rightLines[rightLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const lines: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    lines.push({
      kind: 'equal',
      text: leftLines[i],
      leftLine: i + 1,
      rightLine: i + 1,
    });
  }

  const midLeft = leftLines.slice(prefix, leftLines.length - suffix);
  const midRight = rightLines.slice(prefix, rightLines.length - suffix);

  if (midLeft.length * midRight.length > MAX_LCS_CELLS) {
    for (let i = 0; i < midLeft.length; i++) {
      lines.push({
        kind: 'remove',
        text: midLeft[i],
        leftLine: prefix + i + 1,
      });
    }
    for (let j = 0; j < midRight.length; j++) {
      lines.push({
        kind: 'add',
        text: midRight[j],
        rightLine: prefix + j + 1,
      });
    }
  } else if (midLeft.length > 0 || midRight.length > 0) {
    const m = midLeft.length;
    const n = midRight.length;
    const dp = new Uint32Array((m + 1) * (n + 1));
    const width = n + 1;

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midLeft[i] === midRight[j]) {
          dp[i * width + j] = dp[(i + 1) * width + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * width + j];
          const rightVal = dp[i * width + (j + 1)];
          dp[i * width + j] = down >= rightVal ? down : rightVal;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midLeft[i] === midRight[j]) {
        lines.push({
          kind: 'equal',
          text: midLeft[i],
          leftLine: prefix + i + 1,
          rightLine: prefix + j + 1,
        });
        i++;
        j++;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        lines.push({
          kind: 'remove',
          text: midLeft[i],
          leftLine: prefix + i + 1,
        });
        i++;
      } else {
        lines.push({
          kind: 'add',
          text: midRight[j],
          rightLine: prefix + j + 1,
        });
        j++;
      }
    }
    while (i < m) {
      lines.push({
        kind: 'remove',
        text: midLeft[i],
        leftLine: prefix + i + 1,
      });
      i++;
    }
    while (j < n) {
      lines.push({
        kind: 'add',
        text: midRight[j],
        rightLine: prefix + j + 1,
      });
      j++;
    }
  }

  for (let s = 0; s < suffix; s++) {
    const lIdx = leftLines.length - suffix + s;
    const rIdx = rightLines.length - suffix + s;
    lines.push({
      kind: 'equal',
      text: leftLines[lIdx],
      leftLine: lIdx + 1,
      rightLine: rIdx + 1,
    });
  }

  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const line of lines) {
    if (line.kind === 'add') added++;
    else if (line.kind === 'remove') removed++;
    else unchanged++;
  }

  return { lines, added, removed, unchanged };
}
