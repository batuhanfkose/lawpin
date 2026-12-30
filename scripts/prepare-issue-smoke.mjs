import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// A deliberately false baseline for the opt-in GitHub issue dedup smoke only.
const id = process.env.GITHUB_RUN_ID;
if (!id || !/^\d+$/.test(id)) throw new Error('Expected GitHub run ID');
const alias = `test-run-${id}`;
const root = '.probe/issue-smoke';
await mkdir(root, { recursive: true });
await cp('examples/overtime/src', `${root}/src`, { recursive: true });
for (const file of ['lawpin.yaml', 'src/overtime.ts']) {
  const data = await readFile(`examples/overtime/${file}`, 'utf8');
  await writeFile(`${root}/${file}`, data.replaceAll('labor-standards', alias));
}
const text = [`TEST ONLY, not a quotation or statement of law (run ${id})`];
const lock = {
  version: 1,
  source: 'Synthetic GitHub Actions smoke fixture; not legal text',
  entries: [
    {
      ref: `${alias}#Article_37`,
      law_id: '322AC0000000049',
      elm: 'MainProvision-Article_37',
      revision_id: '322AC0000000049_20260717_508AC0000000060',
      sha256: createHash('sha256').update(text.join('\n')).digest('hex'),
      reviewed_at: '2026-12-30',
      text,
    },
  ],
};
await writeFile(`${root}/lawpin.lock.json`, `${JSON.stringify(lock)}\n`);
