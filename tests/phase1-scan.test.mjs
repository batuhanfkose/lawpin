import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const tmp = fileURLToPath(new URL('../.probe/', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

test('scan finds an annotation at its path and line without networking', async () => {
  await mkdir(tmp, { recursive: true });
  const cwd = await mkdtemp(join(tmp, 'scan-test-'));
  try {
    await mkdir(join(cwd, 'src'));
    await writeFile(
      join(cwd, 'src', 'overtime.ts'),
      '// payroll rule\n// @law labor-standards#Article_37\n',
    );
    await writeFile(
      join(cwd, 'lawpin.yaml'),
      'version: 1\ninclude: ["src/**/*.ts"]\nlaws:\n  labor-standards: "322AC0000000049"\n',
    );
    const result = spawnSync(process.execPath, [cli, 'scan'], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /src\/overtime\.ts:2/);
    assert.match(result.stdout, /labor-standards#Article_37/);
  } finally {
    await rm(join(cwd, 'src', 'overtime.ts'), { force: true });
    await rm(join(cwd, 'lawpin.yaml'), { force: true });
    // Leave only empty directories under the ignored probe directory.
  }
});
