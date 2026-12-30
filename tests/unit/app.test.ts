import { readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  articleBody,
  createProject,
  CURRENT,
  json,
  LAW_ID,
  NEXT,
  notFound,
  OLD,
  REF,
  revision,
  revisionsBody,
  type Project,
  type Routes,
} from '../helpers.ts';

const OLD_TEXT = '二割五分以上の率';
const NEW_TEXT = '三割以上の率';
const revisionsPath = `law_revisions/${LAW_ID}`;

const revisions = (...items: unknown[]) => ({
  [revisionsPath]: () => json(revisionsBody(...items)),
});
const article = (id: string, text: string) => ({
  [`law_data/${id}`]: () => json(articleBody(id, text)),
});

/** State at pin time: OLD is in force. */
const before: Routes = {
  ...revisions(revision(OLD, 'CurrentEnforced')),
  ...article(OLD, OLD_TEXT),
};
/** Later: CURRENT has replaced OLD. */
const replaced = revisions(revision(CURRENT, 'CurrentEnforced'), revision(OLD, 'PreviousEnforced'));

let project: Project;
beforeEach(async () => {
  project = await createProject();
});
afterEach(() => project.remove());

const readLock = (): Promise<string> => readFile(join(project.root, 'lawpin.lock.json'), 'utf8');

describe('scan', () => {
  it('lists marks without any request', async () => {
    const result = await project.lawpin(['scan']);
    expect(result).toMatchObject({ code: 0, out: `src/overtime.ts:2 ${REF}`, urls: [] });
  });

  it('does not follow symbolic links to files or directories', async () => {
    await project.write('outside/secret.ts', '// @law labor-standards#Article_1\n');
    await symlink(join(project.root, 'outside'), join(project.root, 'src', 'dir'));
    await symlink(join(project.root, 'outside', 'secret.ts'), join(project.root, 'src', 'file.ts'));
    const result = await project.lawpin(['scan']);
    expect(result.out).toBe(`src/overtime.ts:2 ${REF}`);
    expect(result.err).toMatch(/not followed: src\/dir/);
    expect(result.err).toMatch(/not followed: src\/file\.ts/);
  });

  it('exits 2 for malformed marks and undefined aliases, with their positions', async () => {
    await project.write(
      'src/bad.ts',
      '// @law labor-standards#Artcle_1\n// @law other#Article_1\n',
    );
    const result = await project.lawpin(['scan']);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/^src\/bad\.ts:1: invalid reference/m);
    expect(result.err).toMatch(/^src\/bad\.ts:2: alias "other"/m);
  });
});

describe('pin', () => {
  it('stores the revision, text, hash and review date in Japan time', async () => {
    const result = await project.lawpin(['pin'], before, '2026-12-30T16:00:00Z');
    expect(result.code).toBe(0);
    const [entry] = JSON.parse(await readLock()).entries;
    expect(entry).toMatchObject({
      ref: REF,
      law_id: LAW_ID,
      elm: 'MainProvision-Article_37',
      revision_id: OLD,
      reviewed_at: '2026-12-31',
    });
    expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(entry.text.at(-1)).toContain(OLD_TEXT);
  });

  it('leaves the file byte-identical when nothing changed', async () => {
    await project.lawpin(['pin'], before);
    const first = await readLock();
    expect((await project.lawpin(['pin', REF], before, '2027-02-01T00:00:00Z')).code).toBe(0);
    expect(await readLock()).toBe(first);
  });

  it('writes nothing when the source fails or the article is missing', async () => {
    expect((await project.lawpin(['pin'], { [revisionsPath]: () => json({}, 500) })).code).toBe(3);
    const missing = await project.lawpin(['pin'], { ...before, [`law_data/${OLD}`]: notFound });
    expect(missing.code).toBe(1);
    expect(missing.err).toMatch(/MISSING/);
    await expect(readLock()).rejects.toThrow(/ENOENT/);
  });

  it('exits 2 for a reference that no mark uses', async () => {
    expect((await project.lawpin(['pin', 'labor-standards#Article_1'], before)).code).toBe(2);
  });
});

describe('check', () => {
  it('reports UNPINNED without a request', async () => {
    const result = await project.lawpin(['check']);
    expect(result).toMatchObject({ code: 1, urls: [] });
    expect(result.out).toMatch(/^UNPINNED/);
  });

  it('reports a different revision with the same text as UNCHANGED', async () => {
    await project.lawpin(['pin'], before);
    const result = await project.lawpin(['check'], { ...replaced, ...article(CURRENT, OLD_TEXT) });
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/^UNCHANGED/);
    expect(result.out).toContain('different revision');
  });

  it('reports CHANGED with file:line, both revisions, old and new text and the source', async () => {
    await project.lawpin(['pin'], before);
    const result = await project.lawpin(['check'], { ...replaced, ...article(CURRENT, NEW_TEXT) });
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/^CHANGED/);
    expect(result.out).toContain('at src/overtime.ts:2');
    expect(result.out).toContain(OLD);
    expect(result.out).toContain(`${CURRENT} (enforcement: 2026-04-01)`);
    expect(result.out).toMatch(new RegExp(`^ {2}- .*${OLD_TEXT}$`, 'm'));
    expect(result.out).toMatch(new RegExp(`^ {2}\\+ .*${NEW_TEXT}$`, 'm'));
    expect(result.out).toContain(
      `https://laws.e-gov.go.jp/api/2/law_data/${CURRENT}?elm=MainProvision-Article_37`,
    );
  });

  it('reports UPCOMING with its date, as a warning', async () => {
    await project.lawpin(['pin'], before);
    const result = await project.lawpin(['check'], {
      ...before,
      ...revisions(
        revision(NEXT, 'UnEnforced', { amendment_scheduled_enforcement_date: '2027-04-01' }),
        revision(OLD, 'CurrentEnforced'),
      ),
      ...article(NEXT, NEW_TEXT),
    });
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/^UNCHANGED/m);
    expect(result.out).toMatch(/^UPCOMING/m);
    expect(result.out).toContain(`${NEXT} (enforcement: 2027-04-01 (provisional date))`);
    expect(result.out).toMatch(new RegExp(`^ {2}\\+ .*${NEW_TEXT}$`, 'm'));
  });

  it('does not report an upcoming revision that leaves the text alone', async () => {
    await project.lawpin(['pin'], before);
    const result = await project.lawpin(['check'], {
      ...before,
      ...revisions(revision(NEXT, 'UnEnforced'), revision(OLD, 'CurrentEnforced')),
      ...article(NEXT, OLD_TEXT),
    });
    expect(result.code).toBe(0);
    expect(result.out).not.toContain('UPCOMING');
  });

  it('reports MISSING and REPEALED', async () => {
    await project.lawpin(['pin'], before);
    const missing = await project.lawpin(['check'], {
      ...replaced,
      [`law_data/${CURRENT}`]: notFound,
    });
    expect(missing.code).toBe(1);
    expect(missing.out).toMatch(/^MISSING/);
    const repealed = await project.lawpin(
      ['check'],
      revisions(revision(OLD, 'Repeal', { repeal_status: 'Repeal' })),
    );
    expect(repealed.code).toBe(1);
    expect(repealed.out).toMatch(/^REPEALED/);
  });

  it.each<[string, Routes]>([
    ['the revision list fails', { [revisionsPath]: () => json({}, 503) }],
    ['the article fails', { ...before, [`law_data/${OLD}`]: () => json({}, 503) }],
    [
      'the article payload has no provision',
      {
        ...before,
        [`law_data/${OLD}`]: () =>
          json({
            ...(articleBody(OLD, OLD_TEXT) as object),
            law_full_text: { Article: { Error: 'malformed' } },
          }),
      },
    ],
    ['the shape is unexpected', { [revisionsPath]: () => json({ ok: true }) }],
    ['no revision is in force', revisions(revision(OLD, 'PreviousEnforced'))],
  ])('reports UNKNOWN and exits 3 when %s', async (_name, routes) => {
    await project.lawpin(['pin'], before);
    const result = await project.lawpin(['check'], routes);
    expect(result.code).toBe(3);
    expect(result.out).toMatch(/^UNKNOWN/);
    expect(result.out).not.toContain('UNCHANGED');
  });

  it('exits 3 when only the upcoming text could not be fetched', async () => {
    await project.lawpin(['pin'], before);
    const result = await project.lawpin(['check'], {
      ...before,
      ...revisions(revision(NEXT, 'UnEnforced'), revision(OLD, 'CurrentEnforced')),
      [`law_data/${NEXT}`]: () => json({}, 503),
    });
    expect(result.code).toBe(3);
    expect(result.out).toMatch(/^UNKNOWN/m);
    expect(result.out).not.toContain('UNCHANGED');
  });

  it('does not infer an upcoming change when current text could not be fetched', async () => {
    await project.lawpin(['pin'], before);
    const result = await project.lawpin(['check'], {
      ...revisions(revision(NEXT, 'UnEnforced'), revision(OLD, 'CurrentEnforced')),
      ...article(NEXT, NEW_TEXT),
      [`law_data/${OLD}`]: () => json({}, 503),
    });
    expect(result.code).toBe(3);
    expect(result.out).toMatch(/^UNKNOWN/m);
    expect(result.out).not.toContain('UPCOMING');
  });

  it('exits 2 for an edited lockfile, before any request', async () => {
    await project.lawpin(['pin'], before);
    await project.write('lawpin.lock.json', (await readLock()).replace(OLD_TEXT, NEW_TEXT));
    expect(await project.lawpin(['check'], before)).toMatchObject({ code: 2, urls: [] });
  });
});

it('exits 2 for wrong usage and a missing configuration', async () => {
  expect((await project.lawpin([])).code).toBe(2);
  expect((await project.lawpin(['nope'])).code).toBe(2);
  expect((await project.lawpin(['check', '--format'])).code).toBe(2);
  await project.write('lawpin.yaml', '');
  expect((await project.lawpin(['scan'])).code).toBe(2);
});
