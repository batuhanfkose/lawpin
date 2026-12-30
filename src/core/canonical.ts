import { createHash } from 'node:crypto';

/**
 * Turns an e-Gov "light" JSON element into lines of `<structural path>: <text>`.
 *
 * Only ASCII whitespace is normalized. Digits, punctuation, full-width forms and
 * ideographic spaces are kept, so a change to any of them stays visible. The path
 * is part of the line, so moving text to another paragraph is visible as well.
 */
export function canonicalLines(element: unknown): string[] {
  const lines: string[] = [];
  walk(element, '', lines);
  return lines;
}

function walk(value: unknown, path: string, lines: string[]): void {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walk(item, value.length > 1 ? `${path}[${index + 1}]` : path, lines);
    });
    return;
  }
  if (typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      walk(child, path === '' ? key : `${path}.${key}`, lines);
    }
    return;
  }
  // Not trim(): it would also drop ideographic spaces.
  const text = String(value)
    .replace(/[ \t\r\n]+/g, ' ')
    .replace(/^ | $/g, '');
  if (text !== '') lines.push(`${path}: ${text}`);
}

/** SHA-256 of the canonical lines joined with LF, UTF-8 encoded. */
export function hashLines(lines: readonly string[]): string {
  return createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex');
}
