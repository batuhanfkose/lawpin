import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import { errorMessage, UsageError } from '../core/errors.ts';
import { ALIAS_PATTERN } from '../core/ref.ts';
import { assertSafePattern } from './files.ts';

export const CONFIG_FILE = 'lawpin.yaml';
export const LAW_ID_PATTERN = /^[0-9A-Z]{15}$/;

export interface Config {
  include: string[];
  /** Alias to e-Gov law ID. */
  laws: Map<string, string>;
}

const TEMPLATE = `version: 1
# Files to scan for "@law <alias>#Article_<n>" marks.
include:
  - "src/**/*"
# Alias to e-Gov law ID, the last part of https://laws.e-gov.go.jp/law/<law ID>.
laws:
  labor-standards: "322AC0000000049"
`;

/** Create-only: the exclusive flag also refuses symbolic links and a file created at the same time. */
export async function createConfig(root: string): Promise<void> {
  try {
    await writeFile(join(root, CONFIG_FILE), TEMPLATE, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new UsageError(`${CONFIG_FILE} already exists; it was not changed`);
    }
    throw new UsageError(`cannot create ${CONFIG_FILE}: ${errorMessage(error)}`);
  }
}

export function parseConfig(text: string): Config {
  const fail = (message: string): UsageError => new UsageError(`${CONFIG_FILE}: ${message}`);
  let data: unknown;
  try {
    data = parse(text);
  } catch (error) {
    throw fail(errorMessage(error));
  }
  if (!isObject(data)) throw fail('expected a mapping');
  const unknownKey = Object.keys(data).find((key) => !['version', 'include', 'laws'].includes(key));
  if (unknownKey !== undefined) throw fail(`unknown key "${unknownKey}"`);
  if (data.version !== 1) throw fail('version must be 1');

  const include = data.include;
  if (
    !Array.isArray(include) ||
    include.length === 0 ||
    !include.every((item) => typeof item === 'string')
  ) {
    throw fail('include must be a non-empty list of glob patterns');
  }
  include.forEach(assertSafePattern);

  if (!isObject(data.laws)) throw fail('laws must map aliases to law IDs');
  const laws = new Map<string, string>();
  for (const [alias, lawId] of Object.entries(data.laws)) {
    if (!ALIAS_PATTERN.test(alias)) throw fail(`invalid alias "${alias}"`);
    if (typeof lawId !== 'string' || !LAW_ID_PATTERN.test(lawId)) {
      throw fail(`law ID of "${alias}" must be a 15-character e-Gov law ID in quotes`);
    }
    laws.set(alias, lawId);
  }
  return { include, laws };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
