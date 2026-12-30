import { readFileSync } from 'node:fs';
import { canonicalLines, hashLines } from '../src/core/canonical.ts';
import { evaluate, type Revision } from '../src/core/evaluate.ts';
import { parseRef } from '../src/core/ref.ts';
import { parseArticle } from '../src/egov/schema.ts';

interface Sample {
  law: string;
  article: number;
  versions: { revision: string; json: unknown }[];
}
const samples = (JSON.parse(readFileSync(0, 'utf8')) as { rows: Sample[] }).rows;
const result = samples.map(({ law, article, versions }) => {
  const ref = parseRef(`example#Article_${article}`);
  try {
    const [old, current] = versions.map(({ revision, json }) => {
      const lines = canonicalLines(parseArticle(json, law, revision, ref));
      if (!lines.length) throw new Error('Empty normalized article');
      return { revision, lines, sha: hashLines(lines) };
    });
    if (!old || !current) throw new Error('Expected two versions');
    const rev: Revision = {
      id: current.revision,
      status: 'CurrentEnforced',
      repealStatus: 'None',
      enforcementDate: null,
      scheduledDate: null,
    };
    const [finding] = evaluate(
      { revisionId: old.revision, sha256: old.sha, text: old.lines },
      {
        kind: 'known',
        current: {
          revision: rev,
          article: { kind: 'text', lines: current.lines, sha256: current.sha },
        },
        upcoming: [],
      },
    );
    return { law, article, status: finding?.status, difference: finding?.diff };
  } catch (error) {
    return {
      law,
      article,
      status: 'UNKNOWN',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
});
process.stdout.write(JSON.stringify(result));
