import { createHash } from 'node:crypto';
import type { Status } from '../core/evaluate.ts';
import { renderMarkdown } from '../report/markdown.ts';
import { DISCLAIMER, type ResultFinding } from '../report/result.ts';
import { escapeLine } from '../report/terminal.ts';

export interface IssueGateway {
  /** Bodies of every open and closed issue whose marker may be trusted. Must throw if incomplete. */
  bodies(): Promise<string[]>;
  create(title: string, body: string): Promise<void>;
}

/** GitHub accepts 65,536 characters; counting bytes keeps a margin. */
const MAX_BODY_BYTES = 60_000;
const MARKER = /<!-- lawpin:v3:[0-9a-f]{64} -->/g;
const TRUNCATED = '_Truncated: the full report is in the job log._';

/** Changes of the law itself. UNPINNED and UNKNOWN are problems of the setup or the run. */
const REPORTED: ReadonlySet<Status> = new Set(['CHANGED', 'UPCOMING', 'REPEALED', 'MISSING']);

/** Creates one issue per change that has none yet, open or closed. Returns how many it created. */
export async function ensureIssues(
  findings: readonly ResultFinding[],
  gateway: IssueGateway,
): Promise<number> {
  const reported = findings.filter((finding) => REPORTED.has(finding.status));
  if (reported.length === 0) return 0;

  const bodies = await gateway.bodies();
  const known = new Set(bodies.flatMap((body) => body.match(MARKER) ?? []));
  let created = 0;
  for (const finding of reported) {
    const marker = markerFor(finding);
    if (marker === null) throw new Error('Missing verified issue content identity');
    if (known.has(marker) || bodies.some((body) => matchesLegacy(body, finding))) continue;
    await gateway.create(titleFor(finding), bodyFor(finding, marker));
    known.add(marker);
    created++;
  }
  return created;
}

/** Leaves out what may move while the change stays the same: lines, dates and revision IDs. */
function hashedMarker(version: 1 | 2 | 3, key: unknown[]): string {
  return `<!-- lawpin:v${version}:${createHash('sha256').update(JSON.stringify(key)).digest('hex')} -->`;
}

/** Identifies the ordered transition, so that A→B, B→C and C→B are three changes. */
function markerFor(finding: ResultFinding): string | null {
  const { status, ref, old_content_key: from, new_content_key: to } = finding;
  return from && to ? hashedMarker(3, [status, ref, from, to]) : null;
}

/** Old markers named only the new side: v1 its revision ID, v2 its content. On their own they
 * cannot tell A→B from C→B. Match the trusted, untruncated rendered evidence only when it proves
 * the same change from the same baseline. Otherwise one repeated issue beats a lost change.
 */
function matchesLegacy(body: string, finding: ResultFinding): boolean {
  if (body.includes(TRUNCATED)) return false;
  const { status, ref } = finding;
  const oldLines = body.split('\n');
  const revisionLine = oldLines.find((line) => /^(?:current|upcoming): /.test(line));
  const revision = revisionLine?.match(/^(?:current|upcoming): ([^ ]+)/)?.[1];
  const isV2 = body.includes(hashedMarker(2, [status, ref, finding.new_content_key]));
  const isV1 = revision !== undefined && body.includes(hashedMarker(1, [status, ref, revision]));
  if (!isV1 && !isV2) return false;
  if (!oldLines.includes(`### ${status}`)) return false;
  // v1 reports had no moved lines.
  const diff = (finding.diff ?? []).flatMap((line) =>
    line.kind === 'moved' && !isV2
      ? [
          { kind: 'removed' as const, text: line.from },
          { kind: 'added' as const, text: line.text },
        ]
      : [line],
  );
  const expected = bodyFor({ ...finding, diff }, '').split('\n');
  const firstPreLine = (lines: string[]): string | undefined => lines[lines.indexOf('<pre>') + 1];
  if (firstPreLine(oldLines) !== firstPreLine(expected)) return false;
  const evidence = (lines: string[]): string[] =>
    lines
      .filter((line) => /^[-+~] |^reviewed: |^compared with: /.test(line))
      .map((line) => line.replace(/^(reviewed: [^ ]+) \(on [^)]+\)$/, '$1'))
      .sort();
  const before = evidence(oldLines);
  const after = evidence(expected);
  if (JSON.stringify(before) !== JSON.stringify(after)) return false;
  // Without a baseline in the report, the source of the change is not proven.
  if (!before.some((line) => /^(?:reviewed|compared with): /.test(line))) return false;
  if (isV2 || status === 'MISSING' || status === 'REPEALED') return true;
  if (before.some((line) => /^[-+] /.test(line))) return true;
  return (
    (finding.new_content_key === 'missing' || finding.new_content_key === 'repealed') &&
    expected.some((line) => line === finding.detail && oldLines.includes(line))
  );
}

function titleFor({ status, ref }: ResultFinding): string {
  return escapeLine(`LawPin: ${status} ${ref}`).replaceAll('@', '(at)').slice(0, 200);
}

function bodyFor(finding: ResultFinding, marker: string): string {
  const report = renderMarkdown({
    schema_version: 1,
    checked_at: '',
    exit_code: 1,
    fail_on_upcoming: false,
    disclaimer: DISCLAIMER,
    warnings: [],
    error: null,
    findings: [finding],
  });
  return fitMarkdown([marker, '', ...report], MAX_BODY_BYTES);
}

/** Joins renderer output, cut at a line so that no <pre> stays open. Empty if nothing fits. */
export function fitMarkdown(lines: readonly string[], maxBytes: number): string {
  const full = `${lines.join('\n')}\n`;
  if (Buffer.byteLength(full) <= maxBytes) return full;

  let left = maxBytes - Buffer.byteLength(`</pre>\n\n${TRUNCATED}\n`);
  if (left < 0) return '';
  const kept: string[] = [];
  let open = false;
  for (const line of lines) {
    left -= Buffer.byteLength(line) + 1;
    if (left < 0) break;
    kept.push(line);
    if (line === '<pre>') open = true;
    if (line === '</pre>') open = false;
  }
  if (open) kept.push('</pre>');
  return `${[...kept, '', TRUNCATED].join('\n')}\n`;
}
