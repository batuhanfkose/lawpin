import { describe, expect, it } from 'vitest';
import { canonicalLines, hashLines } from '../../src/core/canonical.ts';
import { diffLines } from '../../src/core/diff.ts';
import { exitCodeFor } from '../../src/core/evaluate.ts';
import { parseRef } from '../../src/core/ref.ts';
import { parseLock, serializeLock, type LockEntry } from '../../src/lock/lockfile.ts';
import { escapeLine } from '../../src/report/terminal.ts';
import { findAnnotations } from '../../src/scan/annotations.ts';
import { parseConfig } from '../../src/scan/config.ts';
import { CURRENT, LAW_ID, REF } from '../helpers.ts';

describe('references', () => {
  it('maps articles, sub-numbers and paragraphs to e-Gov selectors', () => {
    expect(parseRef('a#Article_37').elm).toBe('MainProvision-Article_37');
    expect(parseRef('a#Article_32_2').elm).toBe('MainProvision-Article_32_2');
    expect(parseRef('a#Article_37-Paragraph_1')).toMatchObject({
      elm: 'MainProvision-Article_37-Paragraph_1',
      root: 'Paragraph',
      paragraph: '1',
    });
  });

  it('explains unsupported and malformed references', () => {
    expect(() => parseRef('a#SupplProvision[1]')).toThrow(/not supported/);
    expect(() => parseRef('a#AppdxTable[1]')).toThrow(/not supported/);
    for (const bad of [
      '',
      'a',
      'a#',
      'a#Article_0',
      'a#Article_37.',
      'a#Article_37-Item_1',
      '1a#Article_1',
    ]) {
      expect(() => parseRef(bad), bad).toThrow(/invalid reference/);
    }
  });
});

describe('annotations', () => {
  it('finds marks in different comment styles and ignores look-alikes', () => {
    const source = `/* @law ${REF}*/\r\n# @law ${REF}-Paragraph_1\n// @lawyer x, me@law office, @law/pkg\n`;
    const { annotations, problems } = findAnnotations('a.py', source);
    expect(annotations.map((a) => [a.line, a.ref.ref])).toEqual([
      [1, REF],
      [2, `${REF}-Paragraph_1`],
    ]);
    expect(problems).toEqual([]);
  });

  it('reports a malformed mark with its position', () => {
    expect(findAnnotations('a.ts', '\n// @law labor-standards\n').problems[0]).toMatch(
      /^a\.ts:2: invalid reference/,
    );
  });
});

describe('canonical text', () => {
  const lines = (sentence: string): string[] => canonicalLines({ Sentence: [sentence] });

  it('ignores formatting whitespace only', () => {
    expect(lines(' 二割五分\n  以上 ')).toEqual(lines('二割五分 以上'));
    for (const other of [
      '二割六分 以上',
      '二割五分　以上',
      '　二割五分 以上',
      '二割五分以上',
      '二割五分 以上。',
    ]) {
      expect(lines(other)).not.toEqual(lines('二割五分 以上'));
    }
  });

  it('keeps the structure visible', () => {
    expect(
      canonicalLines({
        P: [
          { Num: '1', S: 'a' },
          { Num: '2', S: 'b' },
        ],
      }),
    ).toEqual(['P[1].Num: 1', 'P[1].S: a', 'P[2].Num: 2', 'P[2].S: b']);
  });

  it('hashes with SHA-256', () => {
    expect(hashLines(['abc'])).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('diff', () => {
  it('returns removed and added lines only', () => {
    expect(diffLines(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'y', 'd'])).toEqual([
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'x' },
      { kind: 'added', text: 'y' },
    ]);
    expect(diffLines(['a'], ['a'])).toEqual([]);
  });
});

describe('exit code', () => {
  it('ranks unknown above review and treats upcoming as a warning', () => {
    expect(exitCodeFor(['UNCHANGED', 'UPCOMING'])).toBe(0);
    for (const status of ['CHANGED', 'MISSING', 'REPEALED', 'UNPINNED'] as const) {
      expect(exitCodeFor(['UNCHANGED', status])).toBe(1);
    }
    expect(exitCodeFor(['CHANGED', 'UNKNOWN'])).toBe(3);
  });
});

describe('lockfile', () => {
  const entry = (ref: string): LockEntry => ({
    ref,
    lawId: LAW_ID,
    elm: parseRef(ref).elm,
    revisionId: CURRENT,
    sha256: hashLines(['Article: x']),
    reviewedAt: '2026-12-30',
    text: ['Article: x'],
  });
  const a = entry('labor-standards#Article_32');
  const b = entry(REF);

  it('is independent of insertion order and round-trips', () => {
    const first = serializeLock(
      new Map([
        [b.ref, b],
        [a.ref, a],
      ]),
    );
    expect(first).toBe(
      serializeLock(
        new Map([
          [a.ref, a],
          [b.ref, b],
        ]),
      ),
    );
    expect([...parseLock(first).values()]).toEqual([a, b]);
  });

  it('rejects text that does not match its hash', () => {
    const edited = serializeLock(new Map([[a.ref, a]])).replace('Article: x', 'Article: y');
    expect(() => parseLock(edited)).toThrow(/do not match/);
  });
});

describe('configuration', () => {
  const config = (include: string): string =>
    `version: 1\ninclude: [${include}]\nlaws: { a: "${LAW_ID}" }\n`;

  it('accepts a valid file and rejects patterns that leave the project', () => {
    expect(parseConfig(config('"src/**/*.ts"')).laws.get('a')).toBe(LAW_ID);
    for (const pattern of ['"../x"', '"/etc/*"', '"src/../../x"', '"{..,src}/*"', "'a\\b'", '""']) {
      expect(() => parseConfig(config(pattern)), pattern).toThrow(/include pattern/);
    }
  });

  it('rejects unknown keys, versions and law IDs', () => {
    expect(() => parseConfig(`${config('"a"')}extra: 1\n`)).toThrow(/unknown key/);
    expect(() => parseConfig(config('"a"').replace('version: 1', 'version: 2'))).toThrow(/version/);
    expect(() => parseConfig(config('"a"').replace(LAW_ID, 'x/../y'))).toThrow(/law ID/);
  });
});

it('escapes terminal control and bidirectional characters', () => {
  expect(escapeLine('a\u001b[31m\u202eb')).toBe('a\\u001b[31m\\u202eb');
});
