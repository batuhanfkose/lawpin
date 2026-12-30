import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../src/app.ts';

// All law text and revisions in the unit tests are synthetic, not recorded e-Gov data.
export const LAW_ID = '322AC0000000049';
export const OLD = `${LAW_ID}_20240401_506AC0000000001`;
export const CURRENT = `${LAW_ID}_20260401_508AC0000000001`;
export const NEXT = `${LAW_ID}_20270401_508AC0000000002`;
export const REF = 'labor-standards#Article_37';

export function revision(
  id: string,
  status: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const day = id.split('_')[1] ?? '';
  return {
    law_revision_id: id,
    current_revision_status: status,
    repeal_status: 'None',
    amendment_enforcement_date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`,
    amendment_scheduled_enforcement_date: null,
    ...extra,
  };
}

export function revisionsBody(...revisions: unknown[]): unknown {
  return { law_info: { law_id: LAW_ID }, revisions };
}

export function articleBody(id: string, sentence: string): unknown {
  return {
    law_info: { law_id: LAW_ID },
    revision_info: { law_revision_id: id },
    law_full_text: {
      Article: {
        ArticleTitle: '第三十七条',
        Paragraph: [{ ParagraphNum: null, Num: '1', ParagraphSentence: { Sentence: [sentence] } }],
      },
    },
  };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

export const notFound = (): Response => json({ code: '400021', message: 'synthetic' }, 400);

export type Routes = Record<string, () => Response | Promise<Response>>;

/** Fake API: routes are keyed by `law_revisions/<id>` or `law_data/<revision id>`. */
export function fakeFetch(routes: Routes): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  const fake = async (input: unknown): Promise<Response> => {
    const url = new URL(String(input));
    urls.push(url.href);
    const route = routes[url.pathname.replace('/api/2/', '')];
    if (!route) throw new Error(`unexpected request ${url.href}`);
    return route();
  };
  return { fetch: fake as typeof fetch, urls };
}

/** Clock that only moves when something sleeps. */
export function fakeClock(start = '2026-12-30T00:00:00Z'): {
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  sleeps: number[];
} {
  let time = Date.parse(start);
  const sleeps: number[] = [];
  return {
    now: () => new Date(time),
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
    sleeps,
  };
}

export interface Project {
  root: string;
  write(path: string, content: string): Promise<void>;
  lawpin(
    args: string[],
    routes?: Routes,
    now?: string,
  ): Promise<{ code: number; out: string; err: string; urls: string[] }>;
  remove(): Promise<void>;
}

/** Temporary project below the git-ignored .probe directory, with one mark at src/overtime.ts:2. */
export async function createProject(): Promise<Project> {
  const base = fileURLToPath(new URL('../.probe/', import.meta.url));
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, 'unit-'));
  const write = async (path: string, content: string): Promise<void> => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  };
  await write(
    'lawpin.yaml',
    `version: 1\ninclude: ["src/**/*.{ts,js}"]\nlaws:\n  labor-standards: "${LAW_ID}"\n`,
  );
  await write('src/overtime.ts', `// payroll rule\n// @law ${REF}\n`);
  return {
    root,
    write,
    async lawpin(args, routes = {}, now) {
      const out: string[] = [];
      const err: string[] = [];
      const api = fakeFetch(routes);
      const clock = fakeClock(now);
      const code = await run(args, {
        cwd: root,
        fetch: api.fetch,
        now: clock.now,
        sleep: clock.sleep,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
      });
      return { code, out: out.join('\n'), err: err.join('\n'), urls: api.urls };
    },
    remove: () => rm(root, { recursive: true, force: true }),
  };
}
