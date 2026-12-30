import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ensureIssues, type IssueGateway } from '../../src/actions/issues.ts';
import { hashLines } from '../../src/core/canonical.ts';
import { diffLines } from '../../src/core/diff.ts';
import { evaluate, type ArticleResult, type Revision } from '../../src/core/evaluate.ts';
import { renderMarkdown } from '../../src/report/markdown.ts';
import type { ResultFinding } from '../../src/report/result.ts';

const ref = 'labor#Article_37';
const text = (...lines: string[]): ArticleResult => ({
  kind: 'text',
  lines,
  sha256: hashLines(lines),
});
const rev = (id: string, status: Revision['status']): Revision => ({
  id,
  status,
  repealStatus: 'None',
  enforcementDate: null,
  scheduledDate: null,
});
const pinned = { revisionId: 'old', sha256: hashLines(['old text']), text: ['old text'] };
const make = (overrides: Partial<ResultFinding> = {}): ResultFinding => ({
  status: 'CHANGED',
  ref,
  detail: 'changed',
  locations: [{ file: 'a.ts', line: 1 }],
  reviewed: { revision_id: 'old', date: '2026-01-01' },
  old_revision_id: 'old',
  new_revision_id: 'r1',
  upcoming: false,
  enforcement_date: null,
  enforcement_date_provisional: null,
  source_url: null,
  diff: [
    { kind: 'removed', text: 'old text' },
    { kind: 'added', text: 'new text' },
  ],
  old_content_key: 'text:' + hashLines(['old text']),
  new_content_key: 'text:' + hashLines(['new text']),
  ...overrides,
});
function gateway(stored: string[]): IssueGateway {
  return {
    async bodies() {
      return stored.slice();
    },
    async create(_title, body) {
      stored.push(body);
    },
  };
}

describe('v0.1.1 regressions', () => {
  it('deduplicates identical content across different revisions but not a distinct text', async () => {
    const g = gateway([]);
    expect(await ensureIssues([make()], g)).toBe(1);
    expect(await ensureIssues([make({ new_revision_id: 'r2' })], g)).toBe(0);
    expect(
      await ensureIssues(
        [make({ new_revision_id: 'r3', new_content_key: 'text:' + hashLines(['different']) })],
        g,
      ),
    ).toBe(1);
  });

  it('recognizes a legacy v1 issue after the revision changes when reviewed baseline and diff match', async () => {
    const old = make();
    const marker =
      '<!-- lawpin:v1:' +
      createHash('sha256')
        .update(JSON.stringify([old.status, old.ref, old.new_revision_id]))
        .digest('hex') +
      ' -->';
    const body = [
      marker,
      '',
      ...renderMarkdown({
        schema_version: 1,
        checked_at: '',
        exit_code: 1,
        fail_on_upcoming: false,
        disclaimer: [],
        warnings: [],
        error: null,
        findings: [old],
      }),
    ].join('\n');
    const g = gateway([body]);
    expect(await ensureIssues([make({ new_revision_id: 'r2' })], g)).toBe(0);
    expect(
      await ensureIssues(
        [
          make({
            new_revision_id: 'r3',
            new_content_key: 'text:' + hashLines(['different']),
            diff: [{ kind: 'added', text: 'different' }],
          }),
        ],
        g,
      ),
    ).toBe(1);
  });

  it('uses stable keys for missing and repealed separately', async () => {
    const g = gateway([]);
    expect(
      await ensureIssues([make({ status: 'MISSING', new_content_key: 'missing', diff: null })], g),
    ).toBe(1);
    expect(
      await ensureIssues(
        [
          make({
            status: 'MISSING',
            new_content_key: 'missing',
            new_revision_id: 'r2',
            diff: null,
          }),
        ],
        g,
      ),
    ).toBe(0);
    expect(
      await ensureIssues(
        [
          make({
            status: 'REPEALED',
            new_content_key: 'repealed',
            new_revision_id: 'r3',
            diff: null,
          }),
        ],
        g,
      ),
    ).toBe(1);
  });

  it('reports consecutive future changes once, including a return and an unknown revision', () => {
    const versions = [
      text('new'),
      text('new'),
      text('new'),
      { kind: 'unknown', reason: '503' } as const,
      text('old text'),
    ];
    const found = evaluate(pinned, {
      kind: 'known',
      current: { revision: rev('r0', 'CurrentEnforced'), article: text('old text') },
      upcoming: versions.map((article, i) => ({
        revision: rev('r' + (i + 1), 'UnEnforced'),
        article,
      })),
    });
    expect(found.map((f) => [f.status, f.revision?.id])).toEqual([
      ['UPCOMING', 'r1'],
      ['UNKNOWN', 'r4'],
      ['UPCOMING', 'r5'],
    ]);
    expect(found.at(-1)?.diff).toEqual([
      { kind: 'removed', text: 'new' },
      { kind: 'added', text: 'old text' },
    ]);
  });

  it('distinguishes shifted paths from real edits', () => {
    const a = ['Item[1].Sentence: retained', 'Item[2].Sentence: removed'];
    const b = [
      'Item[1].Sentence: inserted',
      'Item[2].Sentence: retained',
      'Item[3].Sentence: edited',
    ];
    const diff = diffLines(a, b);
    expect(diff).toContainEqual({ kind: 'moved', from: a[0], text: b[1] });
    expect(diff).toContainEqual({ kind: 'removed', text: a[1] });
    expect(diff).toContainEqual({ kind: 'added', text: b[0] });
    expect(diff).toContainEqual({ kind: 'added', text: b[2] });
  });
});
