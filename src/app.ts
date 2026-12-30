import { realpath } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { errorMessage, SourceError, UsageError } from './core/errors.ts';
import {
  evaluate,
  selectCurrent,
  selectUpcoming,
  type ArticleResult,
  type Revision,
  type RevisionArticle,
  type Snapshot,
} from './core/evaluate.ts';
import { parseRef, type LawRef } from './core/ref.ts';
import { createEgovClient, type EgovClient } from './egov/client.ts';
import { LOCK_FILE, parseLock, writeLock, type Lock, type LockEntry } from './lock/lockfile.ts';
import { renderJson } from './report/json.ts';
import { renderMarkdown } from './report/markdown.ts';
import {
  buildResult,
  errorExitCode,
  type CheckResult,
  type RefReport,
  type ResultError,
} from './report/result.ts';
import { escapeLine, renderTerminal } from './report/terminal.ts';
import { findAnnotations, type Annotation } from './scan/annotations.ts';
import { CONFIG_FILE, createConfig, parseConfig } from './scan/config.ts';
import { listFiles, readProjectFile } from './scan/files.ts';

/** Everything outside the program, so tests can replace network, clock and output. */
export interface AppDeps {
  cwd: string;
  fetch: typeof fetch;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  out: (line: string) => void;
  err: (line: string) => void;
}

const USAGE = [
  'Usage: lawpin <command>',
  `  init        create ${CONFIG_FILE}; never replaces an existing file`,
  '  scan        list @law marks as file:line (no network)',
  `  pin [ref]   record the reviewed text in ${LOCK_FILE}`,
  '  check       compare the lockfile with current and upcoming revisions',
  '    --format terminal|json|markdown   output format (default: terminal)',
  '    --fail-on-upcoming                exit 1 when a published future revision changes a text',
  'Exit codes: 0 clean, 1 review needed, 2 usage or configuration error, 3 data source error',
];

const RENDERERS = { terminal: renderTerminal, json: renderJson, markdown: renderMarkdown };
type Format = keyof typeof RENDERERS;

export interface CheckOptions {
  failOnUpcoming: boolean;
}

interface Target {
  ref: LawRef;
  lawId: string;
  locations: Annotation[];
}

export async function run(args: readonly string[], rawDeps: AppDeps): Promise<number> {
  const deps: AppDeps = {
    ...rawDeps,
    out: (line) => rawDeps.out(escapeLine(line)),
    err: (line) => rawDeps.err(escapeLine(line)),
  };
  try {
    const [command, ...rest] = args;
    if (command === '--help' || command === '-h') {
      USAGE.forEach(deps.out);
      return 0;
    }
    if (command === undefined) throw new UsageError('missing command; see lawpin --help');
    if (!['init', 'scan', 'pin', 'check'].includes(command)) {
      throw new UsageError(`unknown command "${command}"; see lawpin --help`);
    }
    if (command === 'check') return await check(parseCheckArgs(rest), deps);
    if (rest.length > (command === 'pin' ? 1 : 0))
      throw new UsageError(`unexpected argument "${rest.at(-1)}"`);

    const root = await realpath(deps.cwd);
    if (command === 'init') {
      await createConfig(root);
      deps.out(`created ${CONFIG_FILE}`);
      return 0;
    }
    const targets = await findTargets(root, (message) => deps.err(`warning: ${message}`));
    if (command === 'scan') return scan(targets, deps);
    return await pin(root, targets, rest[0], await readLock(root), clientFor(deps), deps);
  } catch (error) {
    return printError(toResultError(error), deps);
  }
}

function toResultError(error: unknown): ResultError {
  return { kind: error instanceof SourceError ? 'source' : 'usage', message: errorMessage(error) };
}

function printError(error: ResultError, deps: AppDeps): number {
  const label = error.kind === 'source' ? 'UNKNOWN' : 'error';
  `${label}: ${error.message}`.split('\n').forEach((line) => deps.err(line));
  return errorExitCode(error);
}

function parseCheckArgs(args: string[]): CheckOptions & { format: Format } {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: {
        format: { type: 'string', multiple: true },
        'fail-on-upcoming': { type: 'boolean' },
      },
    }));
  } catch (error) {
    throw new UsageError(errorMessage(error));
  }
  const formats = values.format ?? ['terminal'];
  const format = (Object.keys(RENDERERS) as Format[]).find((name) => name === formats[0]);
  if (formats.length !== 1 || format === undefined) {
    throw new UsageError(
      `--format must be given once, as one of ${Object.keys(RENDERERS).join(', ')}`,
    );
  }
  return { format, failOnUpcoming: values['fail-on-upcoming'] ?? false };
}

async function readLock(root: string): Promise<Lock> {
  const text = await readProjectFile(root, LOCK_FILE);
  return text === null ? new Map() : parseLock(text);
}

function clientFor({ fetch, sleep, now }: Pick<AppDeps, 'fetch' | 'sleep' | 'now'>): EgovClient {
  return createEgovClient({ fetch, sleep, now: () => now().getTime() });
}

async function findTargets(root: string, warn: (message: string) => void): Promise<Target[]> {
  const configText = await readProjectFile(root, CONFIG_FILE);
  if (configText === null)
    throw new UsageError(`${CONFIG_FILE} not found in the current directory`);
  const config = parseConfig(configText);
  const { files, skippedLinks } = await listFiles(root, config.include);
  for (const link of skippedLinks) warn(`symbolic link not followed: ${link}`);
  if (files.length === 0) warn(`no file matches "include" in ${CONFIG_FILE}`);

  const targets = new Map<string, Target>();
  const problems: string[] = [];
  for (const file of files) {
    const source = await readProjectFile(root, file);
    if (source === null) throw new UsageError(`${file} disappeared during the scan`);
    const found = findAnnotations(file, source);
    problems.push(...found.problems);
    for (const annotation of found.annotations) {
      const { ref, alias } = annotation.ref;
      const lawId = config.laws.get(alias);
      if (lawId === undefined) {
        problems.push(
          `${file}:${annotation.line}: alias "${alias}" is not defined in ${CONFIG_FILE}`,
        );
        continue;
      }
      const target = targets.get(ref);
      if (target) target.locations.push(annotation);
      else targets.set(ref, { ref: annotation.ref, lawId, locations: [annotation] });
    }
  }
  if (problems.length > 0) throw new UsageError(`invalid @law marks\n${problems.join('\n')}`);
  return [...targets.values()].sort((a, b) => (a.ref.ref < b.ref.ref ? -1 : 1));
}

function scan(targets: readonly Target[], deps: AppDeps): number {
  for (const { ref, locations } of targets) {
    for (const { file, line } of locations) deps.out(`${file}:${line} ${ref.ref}`);
  }
  if (targets.length === 0) deps.out('No @law marks found.');
  return 0;
}

async function pin(
  root: string,
  targets: readonly Target[],
  requested: string | undefined,
  lock: Lock,
  client: EgovClient,
  deps: AppDeps,
): Promise<number> {
  const wanted = requested === undefined ? null : parseRef(requested).ref;
  const selected = targets.filter((target) => wanted === null || target.ref.ref === wanted);
  if (selected.length === 0) {
    throw new UsageError(wanted === null ? 'no @law marks to pin' : `no @law mark uses ${wanted}`);
  }

  const updated: Lock = new Map(lock);
  const messages: string[] = [];
  let refused = false;
  for (const { ref, lawId } of selected) {
    const { revision, article } = await fetchCurrent(
      client,
      lawId,
      ref,
      await client.revisions(lawId),
    );
    if (article.kind === 'unknown') throw new SourceError(`${ref.ref}: ${article.reason}`);
    if (article.kind !== 'text') {
      deps.err(
        `${article.kind === 'missing' ? 'MISSING' : 'REPEALED'} ${ref.ref} in ${revision.id}`,
      );
      refused = true;
      continue;
    }
    const previous = lock.get(ref.ref);
    if (previous?.revisionId === revision.id && previous.sha256 === article.sha256) {
      messages.push(`already pinned ${ref.ref} at ${revision.id}`);
      continue;
    }
    const entry: LockEntry = {
      ref: ref.ref,
      lawId,
      elm: ref.elm,
      revisionId: revision.id,
      sha256: article.sha256,
      reviewedAt: japanDate(deps.now()),
      text: article.lines,
    };
    updated.set(ref.ref, entry);
    messages.push(
      `pinned ${ref.ref} at ${revision.id}${previous ? ` (was ${previous.revisionId})` : ''}`,
    );
  }
  if (refused) {
    deps.err(`${LOCK_FILE} was not changed`);
    return 1;
  }
  await writeLock(root, updated);
  messages.forEach(deps.out);
  return 0;
}

async function check(
  { format, failOnUpcoming }: CheckOptions & { format: Format },
  deps: AppDeps,
): Promise<number> {
  const result = await checkProject(deps, { failOnUpcoming });
  for (const warning of result.warnings) deps.err(`warning: ${warning}`);
  if (result.error) printError(result.error, deps);
  if (!result.error || format !== 'terminal')
    RENDERERS[format](result).forEach((line) => deps.out(line));
  return result.exit_code;
}

/**
 * The check without any output, for the CLI and other entry points such as a GitHub Action.
 * Failures do not throw: they are in `error`, or are findings with status UNKNOWN.
 */
export async function checkProject(
  deps: Pick<AppDeps, 'cwd' | 'fetch' | 'now' | 'sleep'>,
  { failOnUpcoming }: CheckOptions,
): Promise<CheckResult> {
  const checkedAt = deps.now();
  const warnings: string[] = [];
  let reports: RefReport[] = [];
  let error: ResultError | null = null;
  try {
    const root = await realpath(deps.cwd);
    const targets = await findTargets(root, (message) => warnings.push(message));
    reports = await compare(targets, await readLock(root), clientFor(deps), (message) =>
      warnings.push(message),
    );
  } catch (caught) {
    error = toResultError(caught);
  }
  return buildResult({ checkedAt, failOnUpcoming, warnings, error, reports });
}

async function compare(
  targets: readonly Target[],
  lock: Lock,
  client: EgovClient,
  warn: (message: string) => void,
): Promise<RefReport[]> {
  for (const { ref, lawId } of targets) {
    const pinned = lock.get(ref.ref);
    if (pinned && pinned.lawId !== lawId) {
      throw new UsageError(
        `${ref.ref} is pinned to law ${pinned.lawId}, but ${CONFIG_FILE} says ${lawId}; pin it again`,
      );
    }
  }
  const reports: RefReport[] = [];
  for (const { ref, lawId, locations } of targets) {
    const pinned = lock.get(ref.ref) ?? null;
    reports.push({
      ref: ref.ref,
      elm: ref.elm,
      locations,
      pinned,
      findings: pinned
        ? evaluate(pinned, await fetchSnapshot(client, lawId, ref))
        : [
            {
              status: 'UNPINNED',
              detail: `not in ${LOCK_FILE}; review the text and run lawpin pin`,
              baseRevisionId: null,
              revision: null,
              diff: [],
            },
          ],
    });
  }
  const used = new Set(targets.map((target) => target.ref.ref));
  for (const ref of lock.keys()) {
    if (!used.has(ref)) warn(`${ref} is in ${LOCK_FILE}, but no @law mark uses it`);
  }
  return reports;
}

async function fetchCurrent(
  client: EgovClient,
  lawId: string,
  ref: LawRef,
  revisions: readonly Revision[],
): Promise<RevisionArticle> {
  const revision = selectCurrent(revisions);
  if (!revision) throw new SourceError(`no single revision of ${lawId} is in force`);
  return fetchArticle(client, lawId, ref, revision);
}

async function fetchSnapshot(client: EgovClient, lawId: string, ref: LawRef): Promise<Snapshot> {
  try {
    const revisions = await client.revisions(lawId);
    const current = await fetchCurrent(client, lawId, ref, revisions);
    if (current.article.kind === 'unknown') return { kind: 'known', current, upcoming: [] };
    const upcoming: RevisionArticle[] = [];
    for (const revision of selectUpcoming(revisions)) {
      upcoming.push(await fetchArticle(client, lawId, ref, revision));
    }
    return { kind: 'known', current, upcoming };
  } catch (error) {
    if (error instanceof SourceError) return { kind: 'unknown', reason: error.message };
    throw error;
  }
}

async function fetchArticle(
  client: EgovClient,
  lawId: string,
  ref: LawRef,
  revision: Revision,
): Promise<RevisionArticle> {
  let article: ArticleResult;
  if (revision.repealStatus === 'Suspend') {
    article = { kind: 'unknown', reason: 'e-Gov marks this revision as suspended' };
  } else if (revision.status === 'Repeal' || revision.repealStatus !== 'None') {
    article = { kind: 'repealed' };
  } else {
    try {
      article = await client.article(lawId, revision.id, ref);
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      article = { kind: 'unknown', reason: error.message };
    }
  }
  return { revision, article };
}

/** Japan has no daylight saving time, so a fixed offset is exact. */
function japanDate(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
