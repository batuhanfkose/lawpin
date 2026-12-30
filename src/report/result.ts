import type { DiffLine } from '../core/diff.ts';
import { exitCodeFor, type Finding, type Status } from '../core/evaluate.ts';
import { articleUrl } from '../egov/client.ts';
import type { LockEntry } from '../lock/lockfile.ts';
import type { Annotation } from '../scan/annotations.ts';

export const DISCLAIMER = [
  'LawPin only reports that a text differs. It does not interpret law or give legal advice.',
  '出典：e-Gov法令検索（デジタル庁）; text processed by LawPin.',
];

/** One pinned reference with its evaluation, before it is turned into the public contract. */
export interface RefReport {
  ref: string;
  elm: string;
  locations: Annotation[];
  pinned: LockEntry | null;
  findings: Finding[];
}

/**
 * Result of a check: the output of `check --format json`, and the input of every renderer.
 * Strings are raw data; renderers escape them. Evidence that does not exist is null.
 */
export interface CheckResult {
  schema_version: 1;
  /** Start of the check, ISO 8601 in UTC. */
  checked_at: string;
  exit_code: 0 | 1 | 2 | 3;
  fail_on_upcoming: boolean;
  disclaimer: string[];
  warnings: string[];
  /** Set when the check could not run. `findings` is then empty and says nothing about the law. */
  error: ResultError | null;
  findings: ResultFinding[];
}

export interface ResultError {
  kind: 'usage' | 'source';
  message: string;
}

export interface ResultFinding {
  status: Status;
  ref: string;
  detail: string;
  /** Every line that relies on this text. */
  locations: { file: string; line: number }[];
  /** The lockfile entry. */
  reviewed: { revision_id: string; date: string } | null;
  /** Old side of `diff`: the reviewed revision, or the one in force when `upcoming` is true. */
  old_revision_id: string | null;
  new_revision_id: string | null;
  /** Whether the new revision is published but not in force yet. */
  upcoming: boolean | null;
  enforcement_date: string | null;
  enforcement_date_provisional: boolean | null;
  diff: DiffLine[] | null;
  /** Canonical content identity of the text behind `old_revision_id`; null if unavailable. */
  old_content_key?: string | null;
  /** Canonical content identity; null for unavailable evidence. */
  new_content_key?: string | null;
  /** e-Gov API URL of the new text. */
  source_url: string | null;
}

export interface ResultInput {
  checkedAt: Date;
  failOnUpcoming: boolean;
  warnings: string[];
  error: ResultError | null;
  reports: readonly RefReport[];
}

export function buildResult({
  checkedAt,
  failOnUpcoming,
  warnings,
  error,
  reports,
}: ResultInput): CheckResult {
  const findings = error
    ? []
    : reports.flatMap((report) => report.findings.map((finding) => toResult(report, finding)));
  return {
    schema_version: 1,
    checked_at: checkedAt.toISOString(),
    exit_code: error
      ? errorExitCode(error)
      : exitCodeFor(
          findings.map((finding) => finding.status),
          failOnUpcoming,
        ),
    fail_on_upcoming: failOnUpcoming,
    disclaimer: DISCLAIMER,
    warnings,
    error,
    findings,
  };
}

export function errorExitCode(error: ResultError): 2 | 3 {
  return error.kind === 'source' ? 3 : 2;
}

function toResult(
  report: RefReport,
  { status, detail, baseRevisionId, revision, diff, baseContentKey, contentKey }: Finding,
): ResultFinding {
  const date = revision && (revision.scheduledDate ?? revision.enforcementDate);
  return {
    status,
    ref: report.ref,
    detail,
    locations: report.locations.map(({ file, line }) => ({ file, line })),
    reviewed: report.pinned && {
      revision_id: report.pinned.revisionId,
      date: report.pinned.reviewedAt,
    },
    old_revision_id: baseRevisionId,
    new_revision_id: revision && revision.id,
    upcoming: revision && revision.status === 'UnEnforced',
    enforcement_date: date,
    enforcement_date_provisional:
      revision && date !== null ? revision.scheduledDate !== null : null,
    diff: diff.length > 0 ? diff : null,
    old_content_key: baseContentKey ?? null,
    new_content_key: contentKey ?? null,
    source_url: revision && articleUrl(revision.id, report.elm),
  };
}
