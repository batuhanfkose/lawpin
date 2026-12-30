import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hashLines } from '../core/canonical.ts';
import { errorMessage, UsageError } from '../core/errors.ts';
import { parseRef } from '../core/ref.ts';
import { isRevisionIdOf } from '../egov/schema.ts';
import { LAW_ID_PATTERN } from '../scan/config.ts';

export const LOCK_FILE = 'lawpin.lock.json';
const SOURCE_NOTE =
  '出典：e-Gov法令検索（デジタル庁） https://laws.e-gov.go.jp/ (text processed by LawPin)';

export interface LockEntry {
  ref: string;
  lawId: string;
  elm: string;
  revisionId: string;
  sha256: string;
  /** Date this revision was approved with `lawpin pin`, in Japan time. */
  reviewedAt: string;
  /** Canonical lines of the reviewed text; `sha256` is computed from these. */
  text: string[];
}

export type Lock = Map<string, LockEntry>;

/** Same entries always give the same bytes: fixed key order, entries sorted by ref. */
export function serializeLock(lock: Lock): string {
  const entries = [...lock.values()]
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
    .map((entry) => ({
      ref: entry.ref,
      law_id: entry.lawId,
      elm: entry.elm,
      revision_id: entry.revisionId,
      sha256: entry.sha256,
      reviewed_at: entry.reviewedAt,
      text: entry.text,
    }));
  return `${JSON.stringify({ version: 1, source: SOURCE_NOTE, entries }, null, 2)}\n`;
}

export function parseLock(content: string): Lock {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch (error) {
    throw new UsageError(`${LOCK_FILE}: ${errorMessage(error)}`);
  }
  const root = data as { version?: unknown; entries?: unknown } | null;
  if (
    typeof root !== 'object' ||
    root === null ||
    root.version !== 1 ||
    !Array.isArray(root.entries)
  ) {
    throw new UsageError(`${LOCK_FILE}: unsupported format`);
  }
  const lock: Lock = new Map();
  for (const item of root.entries as unknown[]) {
    const entry = parseEntry(item);
    if (lock.has(entry.ref)) throw new UsageError(`${LOCK_FILE}: duplicate entry ${entry.ref}`);
    lock.set(entry.ref, entry);
  }
  return lock;
}

function parseEntry(item: unknown): LockEntry {
  const raw = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
  const {
    ref,
    law_id: lawId,
    elm,
    revision_id: revisionId,
    sha256,
    reviewed_at: reviewedAt,
    text,
  } = raw;
  const invalid = (what: string): UsageError =>
    new UsageError(`${LOCK_FILE}: entry ${JSON.stringify(ref) ?? '(no ref)'}: ${what}`);

  if (typeof ref !== 'string') throw invalid('ref is missing');
  if (elm !== parseRef(ref).elm) throw invalid('elm does not match ref');
  if (typeof lawId !== 'string' || !LAW_ID_PATTERN.test(lawId)) throw invalid('invalid law_id');
  if (!isRevisionIdOf(revisionId, lawId)) throw invalid('invalid revision_id');
  if (typeof reviewedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(reviewedAt))
    throw invalid('invalid reviewed_at');
  if (
    !Array.isArray(text) ||
    text.length === 0 ||
    !text.every((line) => typeof line === 'string')
  ) {
    throw invalid('invalid text');
  }
  if (typeof sha256 !== 'string' || sha256 !== hashLines(text)) {
    throw invalid('text and sha256 do not match; restore the file or pin again');
  }
  return { ref, lawId, elm, revisionId, sha256, reviewedAt, text };
}

/** Replaces the lockfile in one step, so an interrupted run cannot leave half a file. */
export async function writeLock(root: string, lock: Lock): Promise<void> {
  const temporary = join(root, `.${LOCK_FILE}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, serializeLock(lock), { flag: 'wx' });
    await rename(temporary, join(root, LOCK_FILE));
  } catch (error) {
    await rm(temporary, { force: true });
    throw new UsageError(`cannot write ${LOCK_FILE}: ${errorMessage(error)}`);
  }
}
