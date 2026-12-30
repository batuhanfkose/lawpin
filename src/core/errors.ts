/** Wrong usage, configuration or lockfile. Exit code 2. */
export class UsageError extends Error {}

/** e-Gov data could not be obtained or was not in the expected shape. Exit code 3. */
export class SourceError extends Error {}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
