import { canonicalLines, hashLines } from '../core/canonical.ts';
import { errorMessage, SourceError } from '../core/errors.ts';
import type { ArticleResult, Revision } from '../core/evaluate.ts';
import type { LawRef } from '../core/ref.ts';
import { parseArticle, parseErrorCode, parseRevisions } from './schema.ts';

const ORIGIN = 'https://laws.e-gov.go.jp';
const API_PATH = '/api/2/';
const MIN_GAP_MS = 1000;
const MAX_RETRIES = 2;
const ELEMENT_NOT_FOUND = '400021';

export interface EgovDeps {
  fetch: typeof fetch;
  /** Milliseconds. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface EgovClient {
  revisions(lawId: string): Promise<Revision[]>;
  article(lawId: string, revisionId: string, ref: LawRef): Promise<ArticleResult>;
}

interface ApiResponse {
  status: number;
  body: unknown;
}

/** Network errors, timeouts and HTTP 5xx: the only failures worth retrying. */
class RetryableError extends SourceError {}

export function revisionsUrl(lawId: string): string {
  return apiUrl(`law_revisions/${encodeURIComponent(lawId)}`, { response_format: 'json' });
}

export function articleUrl(revisionId: string, elm: string): string {
  return apiUrl(`law_data/${encodeURIComponent(revisionId)}`, {
    elm,
    response_format: 'json',
    json_format: 'light',
  });
}

function apiUrl(path: string, query: Record<string, string>): string {
  const url = new URL(`${ORIGIN}${API_PATH}${path}`);
  url.search = new URLSearchParams(query).toString();
  if (url.origin !== ORIGIN || !url.pathname.startsWith(API_PATH)) {
    throw new SourceError('refusing to request a URL outside the e-Gov API');
  }
  return url.href;
}

export function createEgovClient(deps: EgovDeps): EgovClient {
  const timeoutMs = deps.timeoutMs ?? 15_000;
  const maxBytes = deps.maxBytes ?? 5 * 1024 * 1024;
  const cache = new Map<string, Promise<ApiResponse>>();
  let queue: Promise<unknown> = Promise.resolve();
  let lastFinished: number | null = null;

  // Failures are cached too, so one run never repeats a request beyond its retries.
  function get(url: string): Promise<ApiResponse> {
    const cached = cache.get(url);
    if (cached) return cached;
    const result = queue.then(() => requestWithRetry(url));
    queue = result.catch(() => undefined);
    cache.set(url, result);
    return result;
  }

  async function requestWithRetry(url: string): Promise<ApiResponse> {
    for (let attempt = 0; ; attempt++) {
      await waitForGap(MIN_GAP_MS * 2 ** attempt);
      try {
        return await requestOnce(url);
      } catch (error) {
        if (!(error instanceof RetryableError) || attempt >= MAX_RETRIES) throw error;
      } finally {
        lastFinished = deps.now();
      }
    }
  }

  async function waitForGap(gapMs: number): Promise<void> {
    if (lastFinished === null) return;
    const elapsed = Math.max(0, deps.now() - lastFinished);
    if (elapsed < gapMs) await deps.sleep(gapMs - elapsed);
  }

  async function requestOnce(url: string): Promise<ApiResponse> {
    let status: number;
    let bytes: Uint8Array;
    try {
      const response = await deps.fetch(url, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        // Also aborts reading the body.
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = response.status;
      if (status >= 500) {
        await response.body?.cancel();
        throw new RetryableError(`e-Gov API returned HTTP ${status}`);
      }
      bytes = await readCapped(response, maxBytes);
    } catch (error) {
      if (error instanceof SourceError) throw error;
      throw new RetryableError(`e-Gov API request failed: ${errorMessage(error)}`);
    }
    if (status !== 200 && status !== 400)
      throw new SourceError(`e-Gov API returned HTTP ${status}`);
    try {
      return { status, body: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
    } catch {
      throw new SourceError(`e-Gov API returned a body that is not valid JSON (HTTP ${status})`);
    }
  }

  return {
    async revisions(lawId) {
      const { status, body } = await get(revisionsUrl(lawId));
      if (status !== 200) throw httpError(status, body);
      return parseRevisions(body, lawId);
    },
    async article(lawId, revisionId, ref) {
      const { status, body } = await get(articleUrl(revisionId, ref.elm));
      if (status !== 200) {
        if (parseErrorCode(body) === ELEMENT_NOT_FOUND) return { kind: 'missing' };
        throw httpError(status, body);
      }
      const lines = canonicalLines(parseArticle(body, lawId, revisionId, ref));
      if (lines.length === 0) throw new SourceError('e-Gov API returned a provision without text');
      return { kind: 'text', lines, sha256: hashLines(lines) };
    },
  };
}

function httpError(status: number, body: unknown): SourceError {
  return new SourceError(
    `e-Gov API returned HTTP ${status} (code ${parseErrorCode(body) ?? 'none'})`,
  );
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new SourceError(`e-Gov API response is larger than ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks, size);
}
