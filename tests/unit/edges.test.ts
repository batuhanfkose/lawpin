import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalLines, hashLines } from '../../src/core/canonical.ts';
import { diffLines } from '../../src/core/diff.ts';
import { errorMessage, SourceError } from '../../src/core/errors.ts';
import {
  evaluate,
  exitCodeFor,
  selectCurrent,
  selectUpcoming,
  type ArticleResult,
  type PinnedText,
  type Revision,
} from '../../src/core/evaluate.ts';
import { parseRef } from '../../src/core/ref.ts';
import { createEgovClient } from '../../src/egov/client.ts';
import { parseArticle, parseErrorCode, parseRevisions } from '../../src/egov/schema.ts';
import { parseLock, writeLock } from '../../src/lock/lockfile.ts';
import {
  createProject,
  CURRENT,
  fakeClock,
  fakeFetch,
  json,
  LAW_ID,
  NEXT,
  OLD,
  REF,
  revision,
  revisionsBody,
} from '../helpers.ts';

const rev = (id: string, status: Revision['status']): Revision => ({
  id,
  status,
  repealStatus: 'None',
  enforcementDate: null,
  scheduledDate: null,
});
const text = (...lines: string[]): ArticleResult => ({
  kind: 'text',
  lines,
  sha256: hashLines(lines),
});
const pinned: PinnedText = { revisionId: OLD, text: ['a'], sha256: hashLines(['a']) };

describe('revision selection', () => {
  it('refuses to choose between two revisions in force', () => {
    expect(
      selectCurrent([rev(OLD, 'CurrentEnforced'), rev(CURRENT, 'CurrentEnforced')]),
    ).toBeNull();
  });

  it('uses the newest repealed revision and sorts upcoming ones by date', () => {
    expect(selectCurrent([rev(CURRENT, 'Repeal'), rev(OLD, 'Repeal')])?.id).toBe(CURRENT);
    expect(
      selectUpcoming([rev(NEXT, 'UnEnforced'), rev(CURRENT, 'UnEnforced')]).map((r) => r.id),
    ).toEqual([CURRENT, NEXT]);
  });
});

describe('evaluation of upcoming revisions', () => {
  const statuses = (current: ArticleResult, next: ArticleResult): string[] =>
    evaluate(pinned, {
      kind: 'known',
      current: { revision: rev(OLD, 'CurrentEnforced'), article: current },
      upcoming: [{ revision: rev(NEXT, 'UnEnforced'), article: next }],
    }).map((finding) => finding.status);

  it.each<[string, ArticleResult, ArticleResult, string[]]>([
    ['removal', text('a'), { kind: 'missing' }, ['UNCHANGED', 'UPCOMING']],
    ['repeal', text('a'), { kind: 'repealed' }, ['UNCHANGED', 'UPCOMING']],
    ['nothing new when already missing', { kind: 'missing' }, { kind: 'missing' }, ['MISSING']],
    ['a return with the reviewed text', { kind: 'missing' }, text('a'), ['MISSING', 'UPCOMING']],
    ['unknown data', text('a'), { kind: 'unknown', reason: 'x' }, ['UNKNOWN']],
    [
      'a change next to unknown data',
      text('b'),
      { kind: 'unknown', reason: 'x' },
      ['CHANGED', 'UNKNOWN'],
    ],
  ])('handles %s', (_name, current, next, expected) => {
    expect(statuses(current, next)).toEqual(expected);
  });

  it('fails on UPCOMING only when asked to, and never hides UNKNOWN', () => {
    expect(exitCodeFor(['UPCOMING'])).toBe(0);
    expect(exitCodeFor(['UPCOMING'], true)).toBe(1);
    expect(exitCodeFor(['UNCHANGED'], true)).toBe(0);
    expect(exitCodeFor(['UPCOMING', 'UNKNOWN'], true)).toBe(3);
  });
});

describe('core helpers', () => {
  it('shows a very large rewrite as a full replacement', () => {
    const lines = (prefix: string): string[] =>
      Array.from({ length: 2000 }, (_, i) => `${prefix}${i}`);
    const diff = diffLines(lines('a'), lines('b'));
    expect(diff).toHaveLength(4000);
    expect(diff[1999]?.kind).toBe('removed');
    expect(diff[2000]?.kind).toBe('added');
  });

  it('skips empty values and accepts thrown values that are not errors', () => {
    expect(canonicalLines({ a: null, b: ' ', c: 1 })).toEqual(['c: 1']);
    expect(errorMessage('plain')).toBe('plain');
  });
});

describe('lockfile validation', () => {
  const valid = {
    ref: REF,
    law_id: LAW_ID,
    elm: parseRef(REF).elm,
    revision_id: OLD,
    sha256: hashLines(['a']),
    reviewed_at: '2026-12-30',
    text: ['a'],
  };
  const lock = (...entries: unknown[]): string => JSON.stringify({ version: 1, entries });

  it.each<[string, string, RegExp]>([
    ['broken JSON', '{', /lawpin\.lock\.json/],
    ['another version', '{"version":2,"entries":[]}', /unsupported format/],
    ['duplicates', lock(valid, valid), /duplicate entry/],
    ['an entry that is not an object', lock(null), /ref is missing/],
    ['a wrong selector', lock({ ...valid, elm: 'x' }), /elm/],
    ['a wrong law ID', lock({ ...valid, law_id: '../x' }), /law_id/],
    [
      'a revision of another law',
      lock({ ...valid, revision_id: OLD.replace('322', '323') }),
      /revision_id/,
    ],
    ['a wrong date', lock({ ...valid, reviewed_at: 'today' }), /reviewed_at/],
    ['empty text', lock({ ...valid, text: [] }), /invalid text/],
  ])('rejects %s', (_name, content, message) => {
    expect(() => parseLock(content)).toThrow(message);
  });

  it('leaves no temporary file when the lockfile cannot be replaced', async () => {
    const project = await createProject();
    try {
      await mkdir(join(project.root, 'lawpin.lock.json'));
      await expect(writeLock(project.root, new Map())).rejects.toThrow(/cannot write/);
      expect((await readdir(project.root)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    } finally {
      await project.remove();
    }
  });
});

describe('e-Gov schema', () => {
  const body = (element: unknown): unknown => ({
    law_info: { law_id: LAW_ID },
    revision_info: { law_revision_id: CURRENT },
    law_full_text: element,
  });
  const paragraph = parseRef(`${REF}-Paragraph_2`);

  it('accepts only the requested paragraph', () => {
    expect(parseArticle(body({ Paragraph: { Num: 2 } }), LAW_ID, CURRENT, paragraph)).toEqual({
      Num: 2,
    });
    expect(() =>
      parseArticle(body({ Paragraph: { Num: '1' } }), LAW_ID, CURRENT, paragraph),
    ).toThrow(/paragraph number/);
  });

  it.each([
    ['no title', { Article: { Paragraph: [{}] } }],
    ['no paragraphs', { Article: { ArticleTitle: 'x', Paragraph: [] } }],
    ['two elements', { Article: {}, Paragraph: {} }],
  ])('rejects an article with %s', (_name, element) => {
    expect(() => parseArticle(body(element), LAW_ID, CURRENT, parseRef(REF))).toThrow(SourceError);
  });

  it('rejects malformed revisions and ignores malformed error codes', () => {
    expect(() => parseRevisions([], LAW_ID)).toThrow(/not an object/);
    const badDate = revision(OLD, 'CurrentEnforced', { amendment_enforcement_date: 'soon' });
    expect(() => parseRevisions(revisionsBody(badDate), LAW_ID)).toThrow(/not a date/);
    expect(parseErrorCode(null)).toBeNull();
    expect(parseErrorCode({ code: '<b>' })).toBeNull();
  });
});

it.each([
  [404, /HTTP 404/],
  [400, /code none/],
])('treats HTTP %i without a known code as a source error', async (status, message) => {
  const clock = fakeClock();
  const { fetch, urls } = fakeFetch({ [`law_data/${CURRENT}`]: () => json({}, status) });
  const client = createEgovClient({ fetch, now: () => clock.now().getTime(), sleep: clock.sleep });
  await expect(client.article(LAW_ID, CURRENT, parseRef(REF))).rejects.toThrow(message);
  expect(urls).toHaveLength(1);
});

it.each(['CurrentEnforced', 'UnEnforced'])(
  'reports UNKNOWN when a %s revision is suspended',
  async (status) => {
    const project = await createProject();
    try {
      const article = {
        [`law_data/${OLD}`]: () =>
          json({
            law_info: { law_id: LAW_ID },
            revision_info: { law_revision_id: OLD },
            law_full_text: { Article: { ArticleTitle: 't', Paragraph: [{ Num: '1' }] } },
          }),
      };
      const routes = (...items: unknown[]) => ({
        ...article,
        [`law_revisions/${LAW_ID}`]: () => json(revisionsBody(...items)),
      });
      await project.lawpin(['pin'], routes(revision(OLD, 'CurrentEnforced')));
      const suspended = { repeal_status: 'Suspend' };
      const result = await project.lawpin(
        ['check'],
        status === 'CurrentEnforced'
          ? routes(revision(OLD, status, suspended))
          : routes(revision(OLD, 'CurrentEnforced'), revision(NEXT, status, suspended)),
      );
      expect(result.code).toBe(3);
      expect(result.out).toMatch(/^UNKNOWN/);
      expect(result.out).not.toContain('UNCHANGED');
    } finally {
      await project.remove();
    }
  },
);
