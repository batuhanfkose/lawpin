import { constants } from 'node:fs';
import { open, readdir, realpath } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { errorMessage, UsageError } from '../core/errors.ts';

const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules']);

export interface FileList {
  /** Matching files, relative to the root, with forward slashes, sorted. */
  files: string[];
  /** Symbolic links that were not followed. */
  skippedLinks: string[];
}

/** Include patterns must stay inside the project. */
export function assertSafePattern(pattern: string): void {
  if (
    pattern.trim() === '' ||
    pattern.startsWith('/') ||
    pattern.includes('..') ||
    /[\\\0]/.test(pattern) ||
    /^[A-Za-z]:/.test(pattern)
  ) {
    throw new UsageError(
      `include pattern "${pattern}" must be a relative path inside the project, using "/" and no ".."`,
    );
  }
}

/**
 * Walks the tree itself and matches patterns against the paths it found, so a
 * pattern can never reach outside the root. Symbolic links are not followed.
 */
export async function listFiles(root: string, patterns: readonly string[]): Promise<FileList> {
  patterns.forEach(assertSafePattern);
  const normalized = patterns.map((pattern) => pattern.replace(/^(?:\.\/)+/, ''));
  const files: string[] = [];
  const skippedLinks: string[] = [];

  async function visit(directory: string): Promise<void> {
    for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
      const path = posix.join(directory, entry.name);
      if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
      if (entry.isSymbolicLink()) skippedLinks.push(path);
      else if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() && normalized.some((pattern) => posix.matchesGlob(path, pattern)))
        files.push(path);
    }
  }
  try {
    await visit('');
  } catch (error) {
    throw new UsageError(`cannot list project files: ${errorMessage(error)}`);
  }
  return { files: files.sort(), skippedLinks: skippedLinks.sort() };
}

/** Reads a file below the root; returns null when it does not exist. */
export async function readProjectFile(root: string, path: string): Promise<string | null> {
  const absolute = join(root, path);
  try {
    if ((await realpath(absolute)) !== join(await realpath(root), path)) {
      throw new UsageError('symbolic links are not allowed');
    }
    const file = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return await file.readFile('utf8');
    } finally {
      await file.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new UsageError(`cannot read ${path}: ${errorMessage(error)}`);
  }
}
