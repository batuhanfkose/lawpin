import { UsageError } from './errors.ts';

export interface LawRef {
  /** The reference exactly as written, e.g. `labor-standards#Article_37`. */
  ref: string;
  alias: string;
  /** e-Gov element selector, e.g. `MainProvision-Article_37`. */
  elm: string;
  /** Element the API returns for this selector. */
  root: 'Article' | 'Paragraph';
  /** Paragraph number, or null when the whole article is pinned. */
  paragraph: string | null;
}

export const ALIAS_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;
const TARGET_PATTERN = /^Article_[1-9]\d*(?:_[1-9]\d*)*(?:-Paragraph_([1-9]\d*))?$/;
const UNSUPPORTED_PATTERN = /^(?:MainProvision-)?(?:Suppl|Appdx|Appendix)/;

export function parseRef(input: string): LawRef {
  const separator = input.indexOf('#');
  const alias = separator < 0 ? input : input.slice(0, separator);
  const target = separator < 0 ? '' : input.slice(separator + 1);

  if (separator < 0 || !ALIAS_PATTERN.test(alias)) {
    throw new UsageError(`invalid reference "${input}"; expected <alias>#Article_<n>`);
  }
  if (UNSUPPORTED_PATTERN.test(target)) {
    throw new UsageError(
      `"${input}" is not supported: only articles of the main provisions can be pinned, not supplementary provisions or appendices`,
    );
  }
  const match = TARGET_PATTERN.exec(target);
  if (!match) {
    throw new UsageError(
      `invalid reference "${input}"; expected Article_<n>, Article_<n>_<m> or Article_<n>-Paragraph_<k>`,
    );
  }
  const paragraph = match[1] ?? null;
  return {
    ref: input,
    alias,
    elm: `MainProvision-${target}`,
    root: paragraph === null ? 'Article' : 'Paragraph',
    paragraph,
  };
}
