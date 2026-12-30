import { describe, expect, it } from 'vitest';
import { buildResult, type CheckResult } from '../../src/report/result.ts';
import { renderJson } from '../../src/report/json.ts';
import { renderMarkdown } from '../../src/report/markdown.ts';
import { renderTerminal } from '../../src/report/terminal.ts';

function resultWithSourceUrl(source_url: string): CheckResult {
  return {
    schema_version: 1,
    checked_at: '2026-12-30T00:00:00.000Z',
    exit_code: 1,
    fail_on_upcoming: false,
    disclaimer: [],
    warnings: [],
    error: null,
    findings: [
      {
        status: 'CHANGED',
        ref: 'example#Article_1',
        detail: '<img src=x onerror=alert(1)> @octocat',
        locations: [],
        reviewed: null,
        old_revision_id: null,
        new_revision_id: null,
        upcoming: null,
        enforcement_date: null,
        enforcement_date_provisional: null,
        diff: null,
        source_url,
      },
    ],
  };
}

describe('report renderers', () => {
  it.each([
    'javascript:alert(1)',
    'https://attacker.example/law',
    'https://laws.e-gov.go.jp.attacker.example/law',
    'https://attacker.example/"><img src=x onerror=alert(1)>@octocat',
  ])('does not turn an untrusted source URL into a Markdown link: %s', (sourceUrl) => {
    const output = renderMarkdown(resultWithSourceUrl(sourceUrl)).join('\n');

    expect(output).not.toContain('<a href=');
    expect(output).not.toContain('<img');
    expect(output).not.toMatch(/@[A-Za-z0-9]/);
  });

  it('escapes terminal controls while retaining the visible evidence', () => {
    const result = resultWithSourceUrl('');
    result.findings[0]!.detail = 'red\u001b[31m\u202e\u200b\u001f';

    const lines = renderTerminal(result);

    expect(lines).toContain('  red\\u001b[31m\\u202e\\u200b\\u001f');
    expect(lines.every((line) => !/[\u0000-\u001f\u007f-\u009f]/.test(line))).toBe(true);
  });

  it('keeps escaped JSON valid and preserves its structured values', () => {
    const result = resultWithSourceUrl('');
    result.findings[0]!.detail = 'quote: " slash: \\ control: \u0001 ##[warning]';

    const lines = renderJson(result);

    expect(lines.every((line) => !/[\u0000-\u001f\u007f-\u009f]/.test(line))).toBe(true);
    expect(JSON.parse(lines.join('\n'))).toEqual(result);
  });

  it('uses null for report evidence that is not available', () => {
    const result = buildResult({
      checkedAt: new Date('2026-12-30T00:00:00.000Z'),
      failOnUpcoming: false,
      warnings: [],
      error: null,
      reports: [
        {
          ref: 'example#Article_1',
          elm: 'Article_1',
          locations: [],
          pinned: null,
          findings: [
            {
              status: 'UNKNOWN',
              detail: 'revision could not be checked',
              baseRevisionId: null,
              revision: null,
              diff: [],
            },
          ],
        },
      ],
    });

    expect(result.findings[0]).toMatchObject({
      reviewed: null,
      old_revision_id: null,
      new_revision_id: null,
      upcoming: null,
      enforcement_date: null,
      enforcement_date_provisional: null,
      diff: null,
      source_url: null,
    });
  });
});
