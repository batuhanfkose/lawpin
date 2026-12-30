import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { createProject, json, revision } from '../helpers.ts';

// The provision payloads are unmodified per-provision e-Gov light JSON.
// Acquisition date, revision IDs and source are in benchmark/recorded.json.
// The two revision lists are controlled time snapshots to replay pin and check offline.
it('replays a recorded e-Gov article change through pin and check', async () => {
  const dataset = JSON.parse(
    await readFile(new URL('../../benchmark/recorded.json', import.meta.url), 'utf8'),
  ) as {
    rows: { law: string; article: number; versions: { revision: string; json: unknown }[] }[];
  };
  const law = '415AC0000000057';
  const sample = dataset.rows.find((row) => row.law === law && row.article === 2);
  const [before, after] = sample?.versions ?? [];
  if (!before || !after) throw new Error('Recorded fixture missing');
  const project = await createProject();
  const name = 'personal-information#Article_2';
  const current = (id: string) => ({
    law_info: { law_id: law },
    revisions: [revision(id, 'CurrentEnforced')],
  });
  try {
    await project.write(
      'lawpin.yaml',
      `version: 1\ninclude: ["src/**/*.ts"]\nlaws:\n  personal-information: "${law}"\n`,
    );
    await project.write('src/overtime.ts', `// fixture\n// @law ${name}\n`);
    expect(
      (
        await project.lawpin(['pin'], {
          [`law_revisions/${law}`]: () => json(current(before.revision)),
          [`law_data/${before.revision}`]: () => json(before.json),
        })
      ).code,
    ).toBe(0);
    const result = await project.lawpin(['check', '--format', 'json'], {
      [`law_revisions/${law}`]: () => json(current(after.revision)),
      [`law_data/${after.revision}`]: () => json(after.json),
    });
    expect(result.code).toBe(1);
    const { findings } = JSON.parse(result.out);
    expect(findings[0]).toMatchObject({
      status: 'CHANGED',
      ref: name,
      old_revision_id: before.revision,
      new_revision_id: after.revision,
      locations: [{ file: 'src/overtime.ts', line: 2 }],
    });
    expect(findings[0].diff.length).toBeGreaterThan(0);
  } finally {
    await project.remove();
  }
});
