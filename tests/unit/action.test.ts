import { mkdir, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGitHubGateway, runAction } from '../../src/actions/github.ts';
import { fitMarkdown } from '../../src/actions/issues.ts';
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
  revision,
  revisionsBody,
  type Project,
  type Routes,
} from '../helpers.ts';

const TOKEN = 'fixture-not-a-credential';
const ISSUES = 'https://api.github.com/repos/owner/repo/issues';

const pinRoutes: Routes = {
  [`law_revisions/${LAW_ID}`]: () => json(revisionsBody(revision(OLD, 'CurrentEnforced'))),
  [`law_data/${OLD}`]: () => json(articleBody(OLD, 'old text')),
};
const changedRoutes: Routes = {
  [`law_revisions/${LAW_ID}`]: () => json(revisionsBody(revision(CURRENT, 'CurrentEnforced'))),
  [`law_data/${CURRENT}`]: () => json(articleBody(CURRENT, '@everyone <b>new</b>')),
};
const upcomingRoutes: Routes = {
  [`law_revisions/${LAW_ID}`]: () =>
    json(revisionsBody(revision(OLD, 'CurrentEnforced'), revision(NEXT, 'UnEnforced'))),
  [`law_data/${OLD}`]: () => json(articleBody(OLD, 'old text')),
  [`law_data/${NEXT}`]: () => json(articleBody(NEXT, 'next text')),
};

interface GitHubCall {
  url: string;
  init: RequestInit;
}
type GitHubHandler = (call: GitHubCall) => Response | Promise<Response>;

const issue = (body: string | null, extra: Record<string, unknown> = {}): unknown => ({
  body,
  state: 'closed',
  user: { type: 'Bot' },
  author_association: 'NONE',
  ...extra,
});
const noGitHub: GitHubHandler = () => {
  throw new Error('unexpected GitHub request');
};

let project: Project;
beforeEach(async () => {
  project = await createProject();
  expect((await project.lawpin(['pin'], pinRoutes)).code).toBe(0);
});
afterEach(() => project.remove());

async function action(
  env: Record<string, string | undefined> = {},
  routes: Routes = changedRoutes,
  github: GitHubHandler = noGitHub,
): Promise<{ code: number; log: string; egov: string[]; calls: GitHubCall[] }> {
  const egov = fakeFetch(routes);
  const clock = fakeClock();
  const calls: GitHubCall[] = [];
  const log: string[] = [];
  const fetch = async (target: unknown, init: RequestInit = {}): Promise<Response> => {
    const url = String(target);
    if (new URL(url).origin !== 'https://api.github.com') return egov.fetch(url, init);
    calls.push({ url, init });
    return github({ url, init });
  };
  const code = await runAction({
    env: {
      GITHUB_WORKSPACE: project.root,
      GITHUB_STEP_SUMMARY: join(project.root, 'summary.md'),
      GITHUB_OUTPUT: join(project.root, 'output.txt'),
      ...env,
    },
    fetch: fetch as typeof globalThis.fetch,
    now: clock.now,
    sleep: clock.sleep,
    log: (line) => log.push(line),
  });
  return { code, log: log.join('\n'), egov: egov.urls, calls };
}

const written = (name: string): Promise<string> => readFile(join(project.root, name), 'utf8');

const issueEnv = {
  'INPUT_CREATE-ISSUE': 'true',
  'INPUT_GITHUB-TOKEN': TOKEN,
  GITHUB_EVENT_NAME: 'schedule',
  GITHUB_REPOSITORY: 'owner/repo',
};

describe('action check', () => {
  it('reports a change without touching GitHub by default', async () => {
    const { code, log, calls } = await action();
    expect(code).toBe(1);
    expect(log).toContain('CHANGED');
    expect(calls).toEqual([]);
    expect(await written('output.txt')).toBe('exit-code=1\nissues-created=0\n');
    const summary = await written('summary.md');
    expect(summary).toContain('### CHANGED');
    expect(summary).not.toMatch(/@everyone|<b>/);
  });

  it('fails on upcoming changes only when asked', async () => {
    expect((await action({}, upcomingRoutes)).code).toBe(0);
    expect((await action({ 'INPUT_FAIL-ON-UPCOMING': 'true' }, upcomingRoutes)).code).toBe(1);
  });

  it('returns 3 when e-Gov cannot be read and 2 for invalid input', async () => {
    const down = { [`law_revisions/${LAW_ID}`]: () => json({}, 500) };
    expect((await action({}, down)).code).toBe(3);
    expect((await action({ 'INPUT_FAIL-ON-UPCOMING': 'yes' })).code).toBe(2);
    expect(await written('output.txt')).toBe(
      'exit-code=3\nissues-created=0\nexit-code=2\nissues-created=0\n',
    );
    expect(await written('summary.md')).toContain('### ERROR');
  });

  it('keeps path inside the workspace, also through symbolic links', async () => {
    const workspace = join(project.root, 'workspace');
    await mkdir(workspace);
    await symlink(project.root, join(workspace, 'link'));
    for (const path of ['..', 'link', project.root]) {
      const { code, log, egov } = await action({ GITHUB_WORKSPACE: workspace, INPUT_PATH: path });
      expect(code).toBe(2);
      expect(log).toContain('outside the workspace');
      expect(egov).toEqual([]);
    }
    for (const path of ['absent', 'lawpin.yaml']) {
      expect((await action({ INPUT_PATH: path })).code).toBe(2);
    }
  });

  it('does not hide a summary or output that could not be written', async () => {
    const same = pinRoutes;
    expect((await action({}, same)).code).toBe(0);
    expect((await action({ GITHUB_STEP_SUMMARY: project.root }, same)).code).toBe(2);
    expect((await action({ GITHUB_OUTPUT: project.root }, same)).code).toBe(2);
  });
});

describe('action issues', () => {
  it('creates one issue, then finds it closed on a later page', async () => {
    const created: { title: string; body: string }[] = [];
    const first = await action(issueEnv, changedRoutes, ({ init }) => {
      if (init.method !== 'POST') return json([]);
      created.push(JSON.parse(String(init.body)) as { title: string; body: string });
      return json({}, 201);
    });
    expect(first.code).toBe(1);
    expect(created).toHaveLength(1);
    expect(created[0]?.title).toBe('LawPin: CHANGED labor-standards#Article_37');
    expect(created[0]?.body).toContain('enforcement: 2026-04-01');
    expect(created[0]?.body).not.toContain('@everyone');
    expect(first.log).not.toContain(TOKEN);
    for (const { url, init } of first.calls) {
      expect(url.startsWith(ISSUES)).toBe(true);
      expect(init.redirect).toBe('error');
    }

    const next = 'https://api.github.com/repositories/1/issues?state=all&after=cursor';
    const second = await action(issueEnv, changedRoutes, ({ url }) =>
      url === next
        ? json([issue(created[0]?.body ?? '')])
        : new Response(JSON.stringify([issue(null)]), {
            headers: { link: `<${next}>; rel="next"` },
          }),
    );
    expect(second.code).toBe(1);
    expect(second.calls.map(({ init }) => init.method)).toEqual(['GET', 'GET']);
  });

  it.each(['pull_request', 'pull_request_target', 'issue_comment', 'workflow_run', ''])(
    'refuses to write for the event "%s"',
    async (event) => {
      const { code, egov, calls } = await action({ ...issueEnv, GITHUB_EVENT_NAME: event });
      expect(code).toBe(2);
      expect([...egov, ...calls]).toEqual([]);
    },
  );

  it.each([
    { GITHUB_REPOSITORY: 'owner/repo/../other' },
    { GITHUB_REPOSITORY: 'owner/..' },
    { GITHUB_API_URL: 'https://github.example/api/v3' },
    { 'INPUT_GITHUB-TOKEN': '' },
    { 'INPUT_GITHUB-TOKEN': `${TOKEN}\n${TOKEN}` },
  ])('refuses an invalid environment: %j', async (env) => {
    const { code, log, calls } = await action({
      GITHUB_TOKEN: TOKEN,
      ...issueEnv,
      ...env,
    });
    expect(code).toBe(2);
    expect(calls).toEqual([]);
    expect(log).not.toContain(TOKEN);
  });

  it('creates nothing and returns 3 when a page cannot be listed', async () => {
    const next = `${ISSUES}?state=all&page=2`;
    const { code, log, calls } = await action(issueEnv, changedRoutes, ({ url }) =>
      url === next
        ? json({ message: TOKEN }, 502)
        : new Response('[]', { headers: { link: `<${next}>; rel="next"` } }),
    );
    expect(code).toBe(3);
    expect(calls.map(({ init }) => init.method)).toEqual(['GET', 'GET']);
    expect(log).not.toContain(TOKEN);
    expect(await written('output.txt')).toBe('exit-code=3\nissues-created=0\n');
    expect(await written('summary.md')).toContain('issues could not be synchronized');
  });
});

describe('GitHub gateway', () => {
  const gateway = (handler: (url: string) => Response) =>
    createGitHubGateway({
      fetch: (async (url: unknown) => handler(String(url))) as typeof fetch,
      repository: 'owner/repo',
      token: TOKEN,
    });

  it('ignores markers from outsiders and pull requests', async () => {
    const page = [
      issue('bot'),
      issue('actions', { user: { id: 41898282, login: 'github-actions[bot]' } }),
      issue('lookalike', { user: { id: 123, login: 'github-actions[bot]' } }),
      issue('member', { user: { type: 'User' }, author_association: 'MEMBER' }),
      issue('outsider', { user: { type: 'User' } }),
      issue('ghost', { user: null }),
      issue('pull request', { pull_request: {} }),
    ];
    expect(await gateway(() => json(page)).bodies()).toEqual(['bot', 'actions', 'member']);
  });

  it.each([
    '<https://evil.example/repos/owner/repo/issues?state=all>; rel="next"',
    '<https://api.github.com/user?state=all>; rel="next"',
    `<${ISSUES}?page=2>; rel="next"`,
    'broken; rel="next"',
    // Also covers a list that never ends.
    `<${ISSUES}?state=all&page=2>; rel="next"`,
  ])('rejects the next page %s', async (link) => {
    await expect(gateway(() => new Response('[]', { headers: { link } })).bodies()).rejects.toThrow(
      /GitHub API/,
    );
  });

  it('rejects unexpected bodies and hides network error details', async () => {
    for (const body of ['{', '{}', '[1]', '[{}]']) {
      await expect(gateway(() => new Response(body)).bodies()).rejects.toThrow(/GitHub API/);
    }
    const failing = gateway(() => {
      throw new Error(TOKEN);
    });
    await expect(failing.create('title', 'body')).rejects.toThrow(/^GitHub API request failed/);
  });
});

describe('fitMarkdown', () => {
  it('cuts at a line, closes <pre> and respects the byte limit', () => {
    const lines = ['## LawPin', '<pre>', ...Array<string>(100).fill('条文'), '</pre>'];
    const text = fitMarkdown(lines, 300);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(300);
    expect(text.match(/<\/pre>/g)).toHaveLength(1);
    expect(text).toContain('Truncated');
    expect(fitMarkdown(lines, 10)).toBe('');
    expect(fitMarkdown(['short'], 300)).toBe('short\n');
  });
});
