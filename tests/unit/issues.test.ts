import { describe, expect, it } from 'vitest';
import { ensureIssues, type IssueGateway } from '../../src/actions/issues.ts';
import { hashLines } from '../../src/core/canonical.ts';
import type { ResultFinding } from '../../src/report/result.ts';

const finding = (values: Partial<ResultFinding> = {}): ResultFinding => ({
  status: 'CHANGED',
  ref: 'labor-standards#Article_37',
  detail: 'Changed',
  locations: [{ file: 'src/pay.ts', line: 8 }],
  reviewed: null,
  old_revision_id: 'old',
  new_revision_id: 'new',
  upcoming: false,
  enforcement_date: '2027-01-01',
  enforcement_date_provisional: false,
  diff: [{ kind: 'added', text: '@everyone <script>`' }],
  source_url: null,
  old_content_key: 'text:' + hashLines(['old']),
  new_content_key: 'text:' + hashLines(['new']),
  ...values,
});

describe('issue synchronization', () => {
  it('creates only one issue across two checks, including previously closed issues', async () => {
    const stored: string[] = [];
    const gateway: IssueGateway = {
      async bodies() {
        return stored.slice();
      },
      async create(_, body) {
        stored.push(body);
      },
    };
    expect(
      await ensureIssues([finding(), finding(), finding({ status: 'UNCHANGED' })], gateway),
    ).toBe(1);
    expect(
      await ensureIssues([finding({ locations: [{ file: 'src/pay.ts', line: 12 }] })], gateway),
    ).toBe(0);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toContain('<!-- lawpin:v3:');
    expect(stored[0]).not.toMatch(/@everyone|<script>/);
  });

  it('does not coalesce different new content', async () => {
    const stored: string[] = [];
    const gateway: IssueGateway = {
      async bodies() {
        return stored;
      },
      async create(_, body) {
        stored.push(body);
      },
    };
    expect(
      await ensureIssues(
        [
          finding(),
          finding({ new_revision_id: 'next', new_content_key: 'text:' + hashLines(['different']) }),
        ],
        gateway,
      ),
    ).toBe(2);
  });
});
