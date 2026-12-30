import type { CheckResult } from './result.ts';
import { escapeLine, findingLines, NOTHING_CHECKED } from './terminal.ts';

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
  // GitHub looks for mentions after decoding entities, so "@" alone needs a separator behind it.
  '@': '@&#8203;',
};

function html(text: string): string {
  return escapeLine(text).replace(/[&<>"'`@]/g, (char) => ENTITIES[char] ?? char);
}

/** Markdown is not parsed inside <pre>, so untrusted text only has to be safe as HTML. */
function block(lines: readonly string[]): string[] {
  return ['<pre>', ...lines.map(html), '</pre>', ''];
}

function officialSource(value: string | null): URL | null {
  if (value === null || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.origin === 'https://laws.e-gov.go.jp' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname.startsWith('/api/2/law_data/')
    ? url
    : null;
}

/** GitHub-flavored Markdown for a job summary or a comment. */
export function renderMarkdown(result: CheckResult): string[] {
  const lines = [
    '## LawPin',
    '',
    ...result.disclaimer.flatMap((line) => [`> ${html(line)}`, '>']).slice(0, -1),
    '',
  ];
  if (result.error) lines.push('### ERROR', '', ...block(result.error.message.split('\n')));
  else if (result.findings.length === 0) lines.push(html(NOTHING_CHECKED), '');
  for (const finding of result.findings) {
    lines.push(`### ${finding.status}`, '', ...block([finding.ref, ...findingLines(finding)]));
    const source = officialSource(finding.source_url);
    if (source) lines.push(`<a href="${html(source.href)}">e-Gov source</a>`, '');
  }
  if (result.warnings.length > 0) lines.push('### Warnings', '', ...block(result.warnings));
  return lines;
}
