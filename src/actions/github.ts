import { appendFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { checkProject, type AppDeps } from '../app.ts';
import { errorMessage, SourceError, UsageError } from '../core/errors.ts';
import { renderMarkdown } from '../report/markdown.ts';
import { buildResult, type CheckResult } from '../report/result.ts';
import { escapeLine, renderTerminal } from '../report/terminal.ts';
import { ensureIssues, fitMarkdown, type IssueGateway } from './issues.ts';

const ORIGIN = 'https://api.github.com';
const TIMEOUT_MS = 30_000;
/** Room for 100 issues with bodies of the maximum size. */
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const MAX_PAGES = 1000;
/** GitHub drops a step summary larger than 1 MiB. */
const MAX_SUMMARY_BYTES = 1024 * 1024;
/** Events that only people with write access, or the repository itself, can cause. */
const WRITE_EVENTS: readonly string[] = ['workflow_dispatch', 'push', 'schedule'];
const TRUSTED_AUTHORS: readonly unknown[] = ['OWNER', 'MEMBER', 'COLLABORATOR'];

export interface ActionDeps extends Pick<AppDeps, 'fetch' | 'now' | 'sleep'> {
  env: Readonly<Record<string, string | undefined>>;
  log: (line: string) => void;
}

interface Options {
  root: string;
  failOnUpcoming: boolean;
  /** Null unless issues were requested and may be written. */
  gateway: IssueGateway | null;
}

/** Runs the check as a GitHub Action step and returns the exit code of the process. */
export async function runAction(deps: ActionDeps): Promise<number> {
  const log = (text: string): void => {
    for (const line of text.split('\n')) deps.log(escapeLine(line));
  };
  let gateway: IssueGateway | null = null;
  let result: CheckResult;
  try {
    const options = await readOptions(deps);
    gateway = options.gateway;
    result = await checkProject(
      { cwd: options.root, fetch: deps.fetch, now: deps.now, sleep: deps.sleep },
      { failOnUpcoming: options.failOnUpcoming },
    );
  } catch (error) {
    result = buildResult({
      checkedAt: deps.now(),
      failOnUpcoming: false,
      warnings: [],
      error: { kind: 'usage', message: errorMessage(error) },
      reports: [],
    });
  }
  let code: number = result.exit_code;
  let issuesCreated = 0;

  for (const warning of result.warnings) log(`warning: ${warning}`);
  if (result.error) log(`error: ${result.error.message}`);
  else renderTerminal(result).forEach(log);

  if (gateway && !result.error) {
    try {
      issuesCreated = await ensureIssues(result.findings, gateway);
      log(`issues created: ${issuesCreated}`);
    } catch (error) {
      const message = `issues could not be synchronized: ${errorMessage(error)}`;
      log(`error: ${message}`);
      result.warnings.push(message);
      code = 3;
    }
  }

  try {
    await writeSummary(deps.env.GITHUB_STEP_SUMMARY, result);
  } catch (error) {
    log(`error: the step summary could not be written: ${errorMessage(error)}`);
    code ||= 2;
  }
  try {
    if (deps.env.GITHUB_OUTPUT)
      await appendFile(
        deps.env.GITHUB_OUTPUT,
        `exit-code=${code}\nissues-created=${issuesCreated}\n`,
      );
  } catch (error) {
    log(`error: the step output could not be written: ${errorMessage(error)}`);
    code ||= 2;
  }
  return code;
}

async function readOptions({ env, fetch }: ActionDeps): Promise<Options> {
  const failOnUpcoming = booleanInput(env, 'fail-on-upcoming');
  const createIssue = booleanInput(env, 'create-issue');
  return {
    failOnUpcoming,
    gateway: createIssue ? authorizeGateway(env, fetch) : null,
    root: await projectRoot(env.GITHUB_WORKSPACE, input(env, 'path') || '.'),
  };
}

function input(env: ActionDeps['env'], name: string): string {
  return env[`INPUT_${name.toUpperCase()}`] ?? '';
}

function booleanInput(env: ActionDeps['env'], name: string): boolean {
  const value = input(env, name).trim();
  if (value === 'true') return true;
  if (value === 'false' || value === '') return false;
  throw new UsageError(`input ${name} must be true or false`);
}

async function projectRoot(workspace: string | undefined, path: string): Promise<string> {
  if (!workspace || !isAbsolute(workspace)) {
    throw new UsageError('GITHUB_WORKSPACE is not set to an absolute path');
  }
  let base: string;
  let root: string;
  let isDirectory: boolean;
  try {
    base = await realpath(workspace);
    root = await realpath(resolve(base, path));
    isDirectory = (await stat(root)).isDirectory();
  } catch {
    throw new UsageError('input path does not exist or cannot be read');
  }
  const inside = relative(base, root);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new UsageError('input path is outside the workspace');
  }
  if (!isDirectory) throw new UsageError('input path is not a directory');
  return root;
}

function authorizeGateway(env: ActionDeps['env'], fetch: ActionDeps['fetch']): IssueGateway {
  if (!WRITE_EVENTS.includes(env.GITHUB_EVENT_NAME ?? '')) {
    throw new UsageError(`create-issue is only allowed for the events ${WRITE_EVENTS.join(', ')}`);
  }
  // A GitHub Enterprise Server token must not be sent to github.com.
  if ((env.GITHUB_API_URL ?? ORIGIN) !== ORIGIN) {
    throw new UsageError(`create-issue only supports ${ORIGIN}`);
  }
  return createGitHubGateway({
    fetch,
    repository: env.GITHUB_REPOSITORY ?? '',
    token: input(env, 'github-token').trim(),
  });
}

async function writeSummary(path: string | undefined, result: CheckResult): Promise<void> {
  if (!path) return;
  const used = await stat(path).then(
    ({ size }) => size,
    () => 0,
  );
  const text = fitMarkdown(['', ...renderMarkdown(result)], MAX_SUMMARY_BYTES - used);
  if (text !== '') await appendFile(path, text);
}

export interface GitHubDeps {
  fetch: typeof fetch;
  /** `owner/name` */
  repository: string;
  token: string;
}

export function createGitHubGateway({ fetch, repository, token }: GitHubDeps): IssueGateway {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*\/(?!\.{1,2}$)[A-Za-z0-9._-]+$/.test(repository)) {
    throw new UsageError('GITHUB_REPOSITORY is not a valid owner/name');
  }
  if (token === '') throw new UsageError('create-issue needs the input github-token');
  // fetch would repeat an invalid header value, and so the token, in its error message.
  if (!/^[\x21-\x7e]+$/.test(token))
    throw new UsageError('input github-token is not a valid token');
  const path = `/repos/${repository}/issues`;

  async function request(url: string, expected: number, payload?: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: payload === undefined ? 'GET' : 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(payload === undefined ? { 'Cache-Control': 'no-cache' } : {}),
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SourceError('GitHub API request failed (network error, redirect or timeout)');
    }
    if (response.status !== expected) {
      await response.body?.cancel().catch(() => undefined);
      throw new SourceError(`GitHub API returned HTTP ${response.status}`);
    }
    return response;
  }

  return {
    async bodies() {
      const bodies: string[] = [];
      const seen = new Set<string>();
      let url: string | null = `${ORIGIN}${path}?state=all&sort=created&direction=asc&per_page=100`;
      while (url !== null) {
        if (seen.has(url) || seen.size >= MAX_PAGES) {
          throw new SourceError('GitHub API issue list does not end');
        }
        seen.add(url);
        const response = await request(url, 200);
        bodies.push(...trustedBodies(await readJson(response)));
        url = nextPage(response.headers.get('link'), path);
      }
      return bodies;
    },
    // Never retried: after a lost response the issue may exist, and the next run will find it.
    async create(title, body) {
      const response = await request(`${ORIGIN}${path}`, 201, { title, body });
      await response.body?.cancel().catch(() => undefined);
    },
  };
}

async function readJson(response: Response): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_RESPONSE_BYTES) break;
      chunks.push(chunk);
    }
  } catch {
    throw new SourceError('GitHub API response could not be read');
  }
  if (size > MAX_RESPONSE_BYTES) throw new SourceError('GitHub API response is too large');
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new SourceError('GitHub API returned a body that is not valid JSON');
  }
}

/**
 * Markers are predictable, so on a public repository anyone could open an issue with one to
 * suppress a report. Only issues of bots (apps installed here) and people with access count.
 */
function trustedBodies(page: unknown): string[] {
  if (!Array.isArray(page)) throw new SourceError('GitHub API returned an unexpected issue list');
  const bodies: string[] = [];
  for (const issue of page as unknown[]) {
    if (!isRecord(issue) || !(typeof issue.body === 'string' || issue.body === null)) {
      throw new SourceError('GitHub API returned an unexpected issue');
    }
    // The issue list also contains pull requests.
    if (issue.body === null || issue.pull_request) continue;
    const isBot =
      isRecord(issue.user) &&
      (issue.user.type === 'Bot' ||
        (issue.user.id === 41898282 && issue.user.login === 'github-actions[bot]'));
    if (isBot || TRUSTED_AUTHORS.includes(issue.author_association)) bodies.push(issue.body);
  }
  return bodies;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Large repositories only support cursors, so pages are followed by link instead of counted. */
function nextPage(link: string | null, path: string): string | null {
  if (link === null || !/rel="?next\b/.test(link)) return null;
  const target = /<([^<>]+)>;\s*rel="next"/.exec(link)?.[1];
  const url = target !== undefined && URL.canParse(target) ? new URL(target) : null;
  if (
    !url ||
    url.origin !== ORIGIN ||
    url.username !== '' ||
    url.password !== '' ||
    // GitHub writes these links with the numeric repository ID.
    !(url.pathname === path || /^\/repositories\/\d+\/issues$/.test(url.pathname)) ||
    url.searchParams.get('state') !== 'all'
  ) {
    throw new SourceError('GitHub API returned an unexpected link to the next page');
  }
  return url.href;
}
