import { readFile, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashLines } from '../../src/core/canonical.ts';
import { checkProject } from '../../src/app.ts';
import type { CheckResult } from '../../src/report/result.ts';
import { escapeLine } from '../../src/report/terminal.ts';
import {
  articleBody,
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
  type Project,
  type Routes,
} from '../helpers.ts';

const revisionsPath = `law_revisions/${LAW_ID}`;
const revisions = (...items: unknown[]): Routes => ({
  [revisionsPath]: () => json(revisionsBody(...items)),
});
const article = (id: string, text: string): Routes => ({
  [`law_data/${id}`]: () => json(articleBody(id, text)),
});
const SENTENCE = 'Paragraph.ParagraphSentence.Sentence';

const before: Routes = {
  ...revisions(revision(OLD, 'CurrentEnforced')),
  ...article(OLD, 'old text'),
};
const changed = (text: string): Routes => ({
  ...revisions(revision(CURRENT, 'CurrentEnforced'), revision(OLD, 'PreviousEnforced')),
  ...article(CURRENT, text),
});
const upcoming: Routes = {
  ...before,
  ...revisions(revision(NEXT, 'UnEnforced'), revision(OLD, 'CurrentEnforced')),
  ...article(NEXT, 'next text'),
};

let project: Project;
beforeEach(async () => {
  project = await createProject();
});
afterEach(() => project.remove());

async function checkJson(
  routes: Routes = {},
  ...args: string[]
): Promise<{ code: number; result: CheckResult }> {
  const { code, out } = await project.lawpin(['check', '--format', 'json', ...args], routes);
  return { code, result: JSON.parse(out) as CheckResult };
}

describe('init', () => {
  const config = (): string => join(project.root, 'lawpin.yaml');

  it('creates a configuration that scan accepts', async () => {
    await rm(config());
    expect(await project.lawpin(['init'])).toMatchObject({
      code: 0,
      out: 'created lawpin.yaml',
      urls: [],
    });
    expect((await project.lawpin(['scan'])).out).toBe(`src/overtime.ts:2 ${REF}`);
  });

  it('never replaces an existing file', async () => {
    const original = await readFile(config(), 'utf8');
    const result = await project.lawpin(['init']);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/already exists/);
    expect(await readFile(config(), 'utf8')).toBe(original);
  });

  it('does not write through a dangling symbolic link', async () => {
    await rm(config());
    await symlink(join(project.root, 'elsewhere.yaml'), config());
    expect((await project.lawpin(['init'])).code).toBe(2);
    await expect(readFile(join(project.root, 'elsewhere.yaml'))).rejects.toThrow(/ENOENT/);
  });

  it('lets exactly one of two concurrent runs create the file', async () => {
    await rm(config());
    const results = await Promise.all([project.lawpin(['init']), project.lawpin(['init'])]);
    expect(results.map((result) => result.code).sort()).toEqual([0, 2]);
  });
});

describe('arguments', () => {
  it.each([
    [['check', '--format']],
    [['check', '--format', 'yaml']],
    [['check', '--format', '--fail-on-upcoming']],
    [['check', '--format', 'json', '--format', 'json']],
    [['check', '--fail-on-upcoming=1']],
    [['check', '--nope']],
    [['check', 'extra']],
    [['scan', '--format', 'json']],
    [['init', 'extra']],
  ])('exits 2 without output or requests for %j', async (args) => {
    const result = await project.lawpin(args);
    expect(result).toMatchObject({ code: 2, out: '', urls: [] });
    expect(result.err).toMatch(/^error: /);
  });

  it('turns UPCOMING into exit 1 only with --fail-on-upcoming', async () => {
    await project.lawpin(['pin'], before);
    expect((await project.lawpin(['check'], upcoming)).code).toBe(0);
    expect((await project.lawpin(['check', '--fail-on-upcoming'], upcoming)).code).toBe(1);
    expect((await project.lawpin(['check', '--fail-on-upcoming'], before)).code).toBe(0);
  });

  it('keeps exit 3 for unknown data with --fail-on-upcoming', async () => {
    await project.lawpin(['pin'], before);
    const failing = { ...upcoming, [`law_data/${NEXT}`]: () => json({}, 503) };
    expect((await project.lawpin(['check', '--fail-on-upcoming'], failing)).code).toBe(3);
  });
});

describe('check --format json', () => {
  it('gives the full evidence for a change', async () => {
    await project.lawpin(['pin'], before);
    const { code, result } = await checkJson(changed('new text'));
    expect(code).toBe(1);
    expect(result).toMatchObject({
      schema_version: 1,
      exit_code: 1,
      fail_on_upcoming: false,
      warnings: [],
      error: null,
    });
    expect(result.checked_at).toMatch(/^2026-12-30T/);
    expect(result.findings).toEqual([
      {
        status: 'CHANGED',
        ref: REF,
        detail: 'the text in force differs from the reviewed text',
        locations: [{ file: 'src/overtime.ts', line: 2 }],
        reviewed: { revision_id: OLD, date: '2026-12-30' },
        old_revision_id: OLD,
        new_revision_id: CURRENT,
        upcoming: false,
        enforcement_date: '2026-04-01',
        enforcement_date_provisional: false,
        diff: [
          { kind: 'removed', text: `${SENTENCE}: old text` },
          { kind: 'added', text: `${SENTENCE}: new text` },
        ],
        old_content_key:
          'text:' +
          hashLines(['ArticleTitle: 第三十七条', 'Paragraph.Num: 1', `${SENTENCE}: old text`]),
        new_content_key:
          'text:' +
          hashLines(['ArticleTitle: 第三十七条', 'Paragraph.Num: 1', `${SENTENCE}: new text`]),
        source_url: `https://laws.e-gov.go.jp/api/2/law_data/${CURRENT}?elm=MainProvision-Article_37&response_format=json&json_format=light`,
      },
    ]);
  });

  it('uses null for evidence that does not exist', async () => {
    const { code, result } = await checkJson();
    expect(code).toBe(1);
    expect(result.findings).toMatchObject([
      {
        status: 'UNPINNED',
        reviewed: null,
        old_revision_id: null,
        new_revision_id: null,
        upcoming: null,
        enforcement_date: null,
        enforcement_date_provisional: null,
        diff: null,
        source_url: null,
      },
    ]);
  });

  it('names the text in force, not the reviewed text, as the old side of an upcoming diff', async () => {
    await project.lawpin(['pin'], before);
    const { result } = await checkJson({
      ...changed('new text'),
      ...revisions(
        revision(NEXT, 'UnEnforced', { amendment_scheduled_enforcement_date: '2027-05-01' }),
        revision(CURRENT, 'CurrentEnforced'),
      ),
      ...article(NEXT, 'next text'),
    });
    expect(result.findings[1]).toMatchObject({
      status: 'UPCOMING',
      reviewed: { revision_id: OLD },
      old_revision_id: CURRENT,
      new_revision_id: NEXT,
      upcoming: true,
      enforcement_date: '2027-05-01',
      enforcement_date_provisional: true,
      diff: [{ text: `${SENTENCE}: new text` }, { text: `${SENTENCE}: next text` }],
    });
  });

  it('reports a source failure as UNKNOWN, never as UNCHANGED', async () => {
    await project.lawpin(['pin'], before);
    const { code, result } = await checkJson({ [revisionsPath]: () => json({}, 503) });
    expect(code).toBe(3);
    expect(result.exit_code).toBe(3);
    expect(result.findings.map((finding) => finding.status)).toEqual(['UNKNOWN']);
    expect(result.findings[0]).toMatchObject({
      old_revision_id: OLD,
      new_revision_id: null,
      diff: null,
    });
  });

  it('stays valid JSON for a configuration error', async () => {
    await project.write('lawpin.yaml', 'version: 2\n');
    const { code, result } = await checkJson();
    expect(code).toBe(2);
    expect(result).toMatchObject({ exit_code: 2, findings: [], error: { kind: 'usage' } });
    expect(result.error?.message).toMatch(/version must be 1/);
  });

  it('is the result that checkProject returns to other entry points', async () => {
    await project.lawpin(['pin'], before);
    const { result } = await checkJson(upcoming, '--fail-on-upcoming');
    const clock = fakeClock();
    const direct = await checkProject(
      { cwd: project.root, fetch: fakeFetch(upcoming).fetch, now: clock.now, sleep: clock.sleep },
      { failOnUpcoming: true },
    );
    expect(direct).toEqual(result);
  });
});

describe('untrusted text', () => {
  const hostile = 'x</pre><img src=x> ```js @octocat \u202e\u200b\u001b[31m ##[error]y';

  beforeEach(async () => {
    await project.lawpin(['pin'], before);
    await project.write('src/<b>@octocat`.ts', `// @law ${REF}\n`);
  });

  it('cannot inject HTML, code fences or mentions into Markdown', async () => {
    const { code, out } = await project.lawpin(['check', '--format', 'markdown'], changed(hostile));
    expect(code).toBe(1);
    expect(out).toContain('### CHANGED');
    expect(out).toContain('src/overtime.ts:2');
    expect(out).toContain('&lt;img src=x&gt;');
    expect(out).not.toMatch(/@[A-Za-z0-9]/);
    expect(out).not.toContain('`');
    expect(out).not.toMatch(/<(?!\/?pre>|a href="https:\/\/laws\.e-gov\.go\.jp\/|\/a>)/);
    expect(out.match(/<\/pre>/g)).toHaveLength(1);
    expect(out).not.toMatch(/[\u001b\u200b\u202e]/);
  });

  it('is escaped in JSON output but unchanged after parsing', async () => {
    const { out } = await project.lawpin(['check', '--format', 'json'], changed(hostile));
    expect(out).not.toMatch(/[\u001b\u200b\u202e]|##\[/);
    const result = JSON.parse(out) as CheckResult;
    expect(result.findings[0]?.diff?.at(-1)?.text).toBe(`${SENTENCE}: ${hostile}`);
  });

  it('cannot drive the terminal or start a workflow command', async () => {
    const { out } = await project.lawpin(['check'], changed(hostile));
    expect(out).not.toMatch(/[\u001b\u200b\u202e]|##\[/);
    expect(escapeLine('::error::x')).toBe('\\u003a:error::x');
    expect(escapeLine(' \u001b::x')).toBe(' \\u001b::x');
    expect(escapeLine('a\u061c\ufeff\u{e0041}')).toBe('a\\u061c\\ufeff\\udb40\\udc41');
  });
});

it.each(['terminal', 'json', 'markdown'])(
  'shows the legal notice and the source in %s output',
  async (format) => {
    const { out } = await project.lawpin(['check', '--format', format]);
    expect(out).toContain('does not interpret law or give legal advice');
    expect(out).toContain('出典：e-Gov法令検索');
  },
);

it.each(['terminal', 'markdown'])(
  'says so in %s output when there was nothing to check',
  async (format) => {
    await project.write('src/overtime.ts', '');
    const { code, out } = await project.lawpin(['check', '--format', format]);
    expect(code).toBe(0);
    expect(out).toContain('nothing was checked');
  },
);

it('shows a configuration error in the Markdown report', async () => {
  await project.write('src/overtime.ts', '// @law bad\n');
  const { code, out, err } = await project.lawpin(['check', '--format', 'markdown']);
  expect(code).toBe(2);
  expect(out).toContain('### ERROR');
  expect(out).toContain('src/overtime.ts:1: invalid reference');
  expect(out).not.toContain('nothing was checked');
  expect(err).toMatch(/^error: invalid @law marks$/m);
});
