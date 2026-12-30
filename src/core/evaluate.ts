import { diffLines, type DiffLine } from './diff.ts';

export type Status =
  'UNCHANGED' | 'CHANGED' | 'UPCOMING' | 'REPEALED' | 'MISSING' | 'UNPINNED' | 'UNKNOWN';

export interface Revision {
  id: string;
  status: 'CurrentEnforced' | 'UnEnforced' | 'PreviousEnforced' | 'Repeal';
  repealStatus: 'None' | 'Repeal' | 'Expire' | 'Suspend' | 'LossOfEffectiveness';
  enforcementDate: string | null;
  /** Set by e-Gov when the enforcement date is only provisional. */
  scheduledDate: string | null;
}

export type ArticleResult =
  | { kind: 'text'; lines: string[]; sha256: string }
  | { kind: 'missing' }
  | { kind: 'repealed' }
  | { kind: 'unknown'; reason: string };

export interface RevisionArticle {
  revision: Revision;
  article: ArticleResult;
}

export type Snapshot =
  | { kind: 'unknown'; reason: string }
  | { kind: 'known'; current: RevisionArticle; upcoming: RevisionArticle[] };

/** The reviewed text, as stored in the lockfile. */
export interface PinnedText {
  revisionId: string;
  sha256: string;
  text: string[];
}

export interface Finding {
  status: Status;
  detail: string;
  /** Old side of the comparison: the reviewed revision, or the one in force for upcoming text. */
  baseRevisionId: string | null;
  revision: Revision | null;
  diff: DiffLine[];
}

/** The revision in force, the newest repealed one, or null when neither is unambiguous. */
export function selectCurrent(revisions: readonly Revision[]): Revision | null {
  const enforced = revisions.filter((r) => r.status === 'CurrentEnforced');
  if (enforced.length > 0) return enforced.length === 1 ? (enforced[0] ?? null) : null;
  return (
    revisions
      .filter((r) => r.status === 'Repeal')
      .sort(byRevisionId)
      .at(-1) ?? null
  );
}

export function selectUpcoming(revisions: readonly Revision[]): Revision[] {
  return revisions.filter((r) => r.status === 'UnEnforced').sort(byRevisionId);
}

// IDs of one law share a prefix followed by yyyymmdd, so this is date order.
function byRevisionId(a: Revision, b: Revision): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Compares the pinned text with the text in force, then each upcoming text with
 * the text in force. Text that was not obtained never counts as unchanged.
 */
export function evaluate(pinned: PinnedText, snapshot: Snapshot): Finding[] {
  if (snapshot.kind === 'unknown') {
    return [
      {
        status: 'UNKNOWN',
        detail: snapshot.reason,
        baseRevisionId: pinned.revisionId,
        revision: null,
        diff: [],
      },
    ];
  }
  const { current, upcoming } = snapshot;
  const findings: Finding[] = [
    { baseRevisionId: pinned.revisionId, ...evaluateCurrent(pinned, current) },
  ];
  const base =
    current.article.kind === 'text'
      ? {
          revisionId: current.revision.id,
          sha256: current.article.sha256,
          lines: current.article.lines,
        }
      : { revisionId: pinned.revisionId, sha256: pinned.sha256, lines: pinned.text };

  for (const { revision, article } of upcoming) {
    const finding = (status: Status, detail: string, diff: DiffLine[] = []): void => {
      findings.push({ status, detail, baseRevisionId: base.revisionId, revision, diff });
    };
    switch (article.kind) {
      case 'text':
        if (article.sha256 !== base.sha256) {
          finding(
            'UPCOMING',
            'a published revision that is not in force yet changes this text',
            diffLines(base.lines, article.lines),
          );
        }
        break;
      case 'missing':
        if (current.article.kind !== 'missing') {
          finding(
            'UPCOMING',
            'the provision does not exist in a published revision that is not in force yet',
          );
        }
        break;
      case 'repealed':
        finding(
          'UPCOMING',
          'a published revision that is not in force yet ends the effect of this law',
        );
        break;
      case 'unknown':
        finding(
          'UNKNOWN',
          `effect of an upcoming revision could not be verified: ${article.reason}`,
        );
        break;
    }
  }
  return findings.some((finding) => finding.status === 'UNKNOWN')
    ? findings.filter((finding) => finding.status !== 'UNCHANGED')
    : findings;
}

function evaluateCurrent(
  pinned: PinnedText,
  { revision, article }: RevisionArticle,
): Omit<Finding, 'baseRevisionId'> {
  switch (article.kind) {
    case 'unknown':
      return { status: 'UNKNOWN', detail: article.reason, revision, diff: [] };
    case 'repealed':
      return { status: 'REPEALED', detail: 'the law is no longer in effect', revision, diff: [] };
    case 'missing':
      return {
        status: 'MISSING',
        detail: 'the provision does not exist in the revision in force',
        revision,
        diff: [],
      };
    case 'text':
      if (article.sha256 !== pinned.sha256) {
        return {
          status: 'CHANGED',
          detail: 'the text in force differs from the reviewed text',
          revision,
          diff: diffLines(pinned.text, article.lines),
        };
      }
      return {
        status: 'UNCHANGED',
        detail:
          revision.id === pinned.revisionId
            ? 'same revision, same text'
            : 'the law has a different revision in force, but this text is the same',
        revision,
        diff: [],
      };
  }
}

/** 3 when anything is unknown, else 1 when review is needed. UPCOMING is a warning unless `failOnUpcoming`. */
export function exitCodeFor(statuses: Iterable<Status>, failOnUpcoming = false): 0 | 1 | 3 {
  let code: 0 | 1 = 0;
  for (const status of statuses) {
    if (status === 'UNKNOWN') return 3;
    if (status !== 'UNCHANGED' && (status !== 'UPCOMING' || failOnUpcoming)) code = 1;
  }
  return code;
}
