import type { CheckResult, ResultFinding } from './result.ts';

export const NOTHING_CHECKED = 'No @law marks found; nothing was checked.';

const HIDDEN =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/gu;

/**
 * Makes one line of untrusted text safe to print: control, bidirectional and invisible
 * characters become \uXXXX, and GitHub Actions cannot read the line as a workflow command.
 * The escapes are also valid inside JSON strings, so escaped JSON parses to the same data.
 */
export function escapeLine(text: string): string {
  return text
    .replace(HIDDEN, (char) => char.split('').map(unicodeEscape).join(''))
    .replace(/^(\s*):(?=:)/, '$1\\u003a')
    .replace(/##(?=\[)/g, '#\\u0023');
}

function unicodeEscape(unit: string): string {
  return `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

/** The evidence of one finding, unescaped. Also used by the Markdown report. */
export function findingLines(finding: ResultFinding): string[] {
  const {
    detail,
    locations,
    reviewed,
    old_revision_id: oldId,
    new_revision_id: newId,
    diff,
  } = finding;
  const lines = locations.map(({ file, line }) => `at ${file}:${line}`);
  lines.push(detail);
  if (reviewed) lines.push(`reviewed: ${reviewed.revision_id} (on ${reviewed.date})`);
  if (oldId !== null && oldId !== reviewed?.revision_id) lines.push(`compared with: ${oldId}`);
  if (newId !== null) {
    const date = finding.enforcement_date ?? 'date not set';
    const provisional = finding.enforcement_date_provisional ? ' (provisional date)' : '';
    lines.push(
      `${finding.upcoming ? 'upcoming' : 'current'}: ${newId} (enforcement: ${date}${provisional})`,
    );
  }
  if (finding.source_url !== null) lines.push(`source: ${finding.source_url}`);
  for (const change of diff ?? [])
    if (change.kind === 'moved') lines.push(`~ ${change.from} → ${change.text}`);
    else lines.push(`${change.kind === 'removed' ? '-' : '+'} ${change.text}`);
  return lines;
}

/** Errors and warnings are not included; the command prints them to stderr. */
export function renderTerminal(result: CheckResult): string[] {
  const lines = result.findings.flatMap((finding) => [
    `${finding.status} ${finding.ref}`,
    ...findingLines(finding).map((line) => `  ${line}`),
    '',
  ]);
  if (lines.length === 0 && !result.error) lines.push(NOTHING_CHECKED, '');
  return [...lines, ...result.disclaimer].map(escapeLine);
}
