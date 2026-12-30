import type { CheckResult } from './result.ts';
import { escapeLine } from './terminal.ts';

export function renderJson(result: CheckResult): string[] {
  return JSON.stringify(result, null, 2).split('\n').map(escapeLine);
}
