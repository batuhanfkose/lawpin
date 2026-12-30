import { describe, expect, it } from 'vitest';
import { ensureIssues, type IssueGateway } from '../../src/actions/issues.ts';
import { hashLines } from '../../src/core/canonical.ts';
import type { ResultFinding } from '../../src/report/result.ts';

type DedupeFinding = ResultFinding & {
  old_content_key?: string | null;
};

const finding = (values: Partial<DedupeFinding> = {}): DedupeFinding => ({
  status: 'CHANGED',
  ref: 'labor-standards#Article_37',
  detail: 'Changed',
  locations: [{ file: 'src/pay.ts', line: 8 }],
  reviewed: { revision_id: 'old-review', date: '2026-01-01' },
  old_revision_id: 'rev-a',
  new_revision_id: 'rev-b',
  upcoming: false,
  enforcement_date: '2027-01-01',
  enforcement_date_provisional: false,
  diff: [
    { kind: 'removed', text: 'A' },
    { kind: 'added', text: 'B' },
  ],
  old_content_key: 'text:' + hashLines(['A']),
  new_content_key: 'text:' + hashLines(['B']),
  source_url: null,
  ...values,
});

function persistentGateway() {
  const bodies: string[] = [];
  const gateway: IssueGateway = {
    async bodies() {
      return bodies.slice();
    },
    async create(_, body) {
      bodies.push(body);
    },
  };
  return { gateway, bodies };
}

describe('v0.11 issue deduplication', () => {
  it('creates A-to-B, B-to-C, and C-to-B as three transitions', async () => {
    const { gateway, bodies } = persistentGateway();

    const aToB = finding();
    expect(await ensureIssues([aToB], gateway)).toBe(1);

    const bToC = finding({
      old_revision_id: 'rev-b',
      new_revision_id: 'rev-c',
      old_content_key: 'text:' + hashLines(['B']),
      new_content_key: 'text:' + hashLines(['C']),
      diff: [
        { kind: 'removed', text: 'B' },
        { kind: 'added', text: 'C' },
      ],
    });
    expect(await ensureIssues([bToC], gateway)).toBe(1);

    const cToB = finding({
      old_revision_id: 'rev-c',
      new_revision_id: 'rev-b',
      old_content_key: 'text:' + hashLines(['C']),
      new_content_key: 'text:' + hashLines(['B']),
      diff: [
        { kind: 'removed', text: 'C' },
        { kind: 'added', text: 'B' },
      ],
    });
    expect(await ensureIssues([cToB], gateway)).toBe(1);

    expect(bodies).toHaveLength(3);
  });

  it('does not create exact retries', async () => {
    const { gateway, bodies } = persistentGateway();
    const transition = finding();

    expect(await ensureIssues([transition], gateway)).toBe(1);
    expect(await ensureIssues([transition], gateway)).toBe(0);
    expect(bodies).toHaveLength(1);
  });

  it('ignores revision ID changes when old and new text are identical', async () => {
    const { gateway, bodies } = persistentGateway();

    expect(
      await ensureIssues(
        [
          finding({
            old_revision_id: 'rev-a',
            new_revision_id: 'rev-b-1',
          }),
        ],
        gateway,
      ),
    ).toBe(1);
    expect(
      await ensureIssues(
        [
          finding({
            old_revision_id: 'rev-a-new-id',
            new_revision_id: 'rev-b-2',
          }),
        ],
        gateway,
      ),
    ).toBe(0);
    expect(bodies).toHaveLength(1);
  });
});
