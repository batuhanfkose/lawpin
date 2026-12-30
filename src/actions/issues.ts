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
const MARKER = /<!-- lawpin:v[12]:[0-9a-f]{64} -->/g;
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
    if (
      known.has(marker) ||
      known.has(legacyMarker(finding, finding.new_revision_id)) ||
      bodies.some((body) => matchesLegacy(body, finding))
    )
      continue;
    await gateway.create(titleFor(finding), bodyFor(finding, marker));
    known.add(marker);
    created++;
  }
  return created;
}

/** Leaves out what may move while the change stays the same: lines, dates and the old revision. */
function hashedMarker(version: 1 | 2, key: unknown[]): string {
  return `<!-- lawpin:v${version}:${createHash('sha256').update(JSON.stringify(key)).digest('hex')} -->`;
}

function markerFor({ status, ref, new_content_key: content }: ResultFinding): string | null {
  return content ? hashedMarker(2, [status, ref, content]) : null;
}

function legacyMarker({ status, ref }: ResultFinding, id: string | null): string {
  return hashedMarker(1, [status, ref, id]);
}

/** Old issues did not store a content hash. Match their trusted, untruncated
 * rendered evidence only when it proves the same change from the same baseline.
 * A missing/corrupt legacy proof is never used to suppress an alert.
 */
function matchesLegacy(body: string, finding: ResultFinding): boolean {
  if (!body.includes('<!-- lawpin:v1:') || body.includes(TRUNCATED)) return false;
  const oldLines = body.split('\n');
  const revisionLine = oldLines.find((line) => /^(?:current|upcoming): /.test(line));
  const revision = revisionLine?.match(/^(?:current|upcoming): ([^ ]+)/)?.[1];
  if (!revision || !body.includes(legacyMarker(finding, revision))) return false;
  if (!oldLines.includes(`### ${finding.status}`)) return false;
  const expanded = (finding.diff ?? []).flatMap((line) =>
    line.kind === 'moved'
      ? [
          { kind: 'removed' as const, text: line.from },
          { kind: 'added' as const, text: line.text },
        ]
      : [line],
  );
  const expected = bodyFor({ ...finding, diff: expanded }, '').split('\n');
  const firstPreLine = (lines: string[]): string | undefined => lines[lines.indexOf('<pre>') + 1];
  if (firstPreLine(oldLines) !== firstPreLine(expected)) return false;
  if (finding.status === 'MISSING' || finding.status === 'REPEALED') return true;
  const evidence = (lines: string[]): string[] =>
    lines
      .filter((line) => /^[-+] |^reviewed: |^compared with: /.test(line))
      .map((line) => line.replace(/^(reviewed: [^ ]+) \(on [^)]+\)$/, '$1'))
      .sort();
  const before = evidence(oldLines);
  const after = evidence(expected);
  if (JSON.stringify(before) !== JSON.stringify(after)) return false;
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
