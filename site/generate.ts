import { readFileSync, writeFileSync } from 'node:fs';
import { canonicalLines, hashLines } from '../src/core/canonical.ts';
import { diffLines } from '../src/core/diff.ts';
import { parseRef } from '../src/core/ref.ts';
import { articleUrl } from '../src/egov/client.ts';
import { parseArticle } from '../src/egov/schema.ts';

interface RawVersion {
  revision: string;
  json: unknown;
}
interface RawRow {
  law: string;
  article: number;
  versions: RawVersion[];
}
const raw = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const historical = JSON.parse(raw('../benchmark/recorded.json')) as {
  collected_at: string;
  rows: RawRow[];
};
const upcoming = JSON.parse(raw('../benchmark/upcoming.json')) as RawRow & { collected_at: string };

function sample(row: RawRow | undefined, id: string, capturedAt: string, alias: string) {
  if (!row) throw new Error(`Missing recorded demo sample: ${id}`);
  const ref = parseRef(`${alias}#Article_${row.article}`);
  const versions = row.versions.map(({ revision, json }) => {
    const lines = canonicalLines(parseArticle(json, row.law, revision, ref));
    const date = revision.split('_')[1];
    if (!date) throw new Error('Missing date in revision ID');
    return {
      revision,
      date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`,
      lines,
      source: articleUrl(revision, ref.elm),
    };
  });
  const [base, compared] = versions;
  if (!base || !compared || versions.length !== 2) throw new Error('Expected two versions');
  const same = hashLines(base.lines) === hashLines(compared.lines);
  const status = same ? 'UNCHANGED' : id === 'upcoming' ? 'UPCOMING' : 'CHANGED';
  if (status.toLowerCase() !== id)
    throw new Error(`Recorded demo does not justify ${id}: ${status}`);
  return {
    id,
    ref: ref.ref,
    capturedAt,
    status,
    base,
    compared,
    diff: same ? [] : diffLines(base.lines, compared.lines),
  };
}

const output = [
  sample(
    historical.rows.find((r) => r.law === '322AC0000000049' && r.article === 1),
    'unchanged',
    historical.collected_at,
    'labor-standards',
  ),
  sample(
    historical.rows.find((r) => r.law === '415AC0000000057' && r.article === 2),
    'changed',
    historical.collected_at,
    'personal-information',
  ),
  sample(upcoming, 'upcoming', upcoming.collected_at, 'labor-standards'),
];
writeFileSync(new URL('./src/recorded.json', import.meta.url), `${JSON.stringify(output)}\n`);
