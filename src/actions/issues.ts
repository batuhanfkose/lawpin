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
const MARKER = /<!-- lawpin:v1:[0-9a-f]{64} -->/g;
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

  const known = new Set((await gateway.bodies()).flatMap((body) => body.match(MARKER) ?? []));
  let created = 0;
  for (const finding of reported) {
    const marker = markerFor(finding);
    if (known.has(marker)) continue;
    await gateway.create(titleFor(finding), bodyFor(finding, marker));
    known.add(marker);
    created++;
  }
  return created;
}

/** Leaves out what may move while the change stays the same: lines, dates and the old revision. */
function markerFor({ status, ref, new_revision_id: revisionId }: ResultFinding): string {
  const key = JSON.stringify([status, ref, revisionId]);
  return `<!-- lawpin:v1:${createHash('sha256').update(key).digest('hex')} -->`;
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
