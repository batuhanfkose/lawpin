import { SourceError } from '../core/errors.ts';
import type { Revision } from '../core/evaluate.ts';
import type { LawRef } from '../core/ref.ts';

const REVISION_STATUSES = ['CurrentEnforced', 'UnEnforced', 'PreviousEnforced', 'Repeal'] as const;
const REPEAL_STATUSES = ['None', 'Repeal', 'Expire', 'Suspend', 'LossOfEffectiveness'] as const;

type JsonObject = Record<string, unknown>;

function unexpected(what: string): SourceError {
  return new SourceError(`unexpected e-Gov API response: ${what}`);
}

function object(value: unknown, name: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw unexpected(`${name} is not an object`);
  }
  return value as JsonObject;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], name: string): T {
  const found = allowed.find((item) => item === value);
  if (found === undefined) throw unexpected(`${name} has an unknown value`);
  return found;
}

function optionalDate(value: unknown, name: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw unexpected(`${name} is not a date`);
  return value;
}

export function isRevisionIdOf(value: unknown, lawId: string): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(`${lawId}_`) &&
    /^\d{8}_[0-9A-Z]{15}$/.test(value.slice(lawId.length + 1))
  );
}

export function parseRevisions(body: unknown, lawId: string): Revision[] {
  const root = object(body, 'body');
  if (object(root.law_info, 'law_info').law_id !== lawId)
    throw unexpected('law_id does not match the request');
  if (!Array.isArray(root.revisions) || root.revisions.length === 0)
    throw unexpected('no revisions');

  return root.revisions.map((item: unknown): Revision => {
    const revision = object(item, 'revision');
    const id = revision.law_revision_id;
    if (!isRevisionIdOf(id, lawId)) throw unexpected('law_revision_id has an unknown format');
    return {
      id,
      status: oneOf(revision.current_revision_status, REVISION_STATUSES, 'current_revision_status'),
      repealStatus: oneOf(revision.repeal_status, REPEAL_STATUSES, 'repeal_status'),
      enforcementDate: optionalDate(
        revision.amendment_enforcement_date,
        'amendment_enforcement_date',
      ),
      scheduledDate: optionalDate(
        revision.amendment_scheduled_enforcement_date,
        'amendment_scheduled_enforcement_date',
      ),
    };
  });
}

/** Checks that the response is the requested provision of the requested revision. */
export function parseArticle(
  body: unknown,
  lawId: string,
  revisionId: string,
  ref: LawRef,
): JsonObject {
  const root = object(body, 'body');
  if (object(root.law_info, 'law_info').law_id !== lawId)
    throw unexpected('law_id does not match the request');
  if (object(root.revision_info, 'revision_info').law_revision_id !== revisionId) {
    throw unexpected('law_revision_id does not match the request');
  }
  const text = object(root.law_full_text, 'law_full_text');
  if (Object.keys(text).length !== 1) throw unexpected('law_full_text is not a single element');
  const element = object(text[ref.root], `law_full_text.${ref.root}`);
  if (ref.root === 'Article') {
    if (typeof element.ArticleTitle !== 'string' || element.ArticleTitle.trim().length === 0) {
      throw unexpected('ArticleTitle has no text');
    }
    const paragraphs = Array.isArray(element.Paragraph) ? element.Paragraph : [element.Paragraph];
    if (paragraphs.length === 0) throw unexpected('Article has no paragraphs');
    for (const paragraph of paragraphs) object(paragraph, 'Article.Paragraph');
  }
  if (
    ref.paragraph !== null &&
    element.Num !== undefined &&
    String(element.Num) !== ref.paragraph
  ) {
    throw unexpected('paragraph number does not match the request');
  }
  return element;
}

export function parseErrorCode(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const code = (body as JsonObject).code;
  return (typeof code === 'string' || typeof code === 'number') && /^\d{1,10}$/.test(String(code))
    ? String(code)
    : null;
}
