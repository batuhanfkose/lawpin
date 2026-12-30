import { describe, expect, it } from 'vitest';
import { SourceError } from '../../src/core/errors.ts';
import { parseRef } from '../../src/core/ref.ts';
import { createEgovClient } from '../../src/egov/client.ts';
import {
  articleBody,
  CURRENT,
  fakeClock,
  fakeFetch,
  json,
  LAW_ID,
  NEXT,
  notFound,
  REF,
  revision,
  revisionsBody,
} from '../helpers.ts';

const ref = parseRef(REF);
const revisionsPath = `law_revisions/${LAW_ID}`;
const okRevisions = (): Response => json(revisionsBody(revision(CURRENT, 'CurrentEnforced')));

function clientFor(
  fetchImpl: typeof fetch,
  options: { timeoutMs?: number; maxBytes?: number } = {},
) {
  const clock = fakeClock();
  const client = createEgovClient({
    fetch: fetchImpl,
    now: () => clock.now().getTime(),
    sleep: clock.sleep,
    ...options,
  });
  return { client, sleeps: clock.sleeps };
}

describe('e-Gov client', () => {
  it('requests the documented URLs and refuses redirects', async () => {
    const seen: { url: string; redirect: string | undefined }[] = [];
    const api = fakeFetch({
      [revisionsPath]: okRevisions,
      [`law_data/${CURRENT}`]: () => json(articleBody(CURRENT, 'A')),
    });
    const { client } = clientFor(((input, init) => {
      seen.push({ url: String(input), redirect: init?.redirect });
      return api.fetch(input, init);
    }) as typeof fetch);
    await client.revisions(LAW_ID);
    await client.article(LAW_ID, CURRENT, ref);
    expect(seen).toEqual([
      {
        url: `https://laws.e-gov.go.jp/api/2/law_revisions/${LAW_ID}?response_format=json`,
        redirect: 'error',
      },
      {
        url: `https://laws.e-gov.go.jp/api/2/law_data/${CURRENT}?elm=MainProvision-Article_37&response_format=json&json_format=light`,
        redirect: 'error',
      },
    ]);
  });

  it('runs concurrent calls one at a time, one second apart, and caches repeats', async () => {
    let active = 0;
    let maxActive = 0;
    const slow = (body: unknown) => async (): Promise<Response> => {
      maxActive = Math.max(maxActive, ++active);
      await new Promise((resolve) => setImmediate(resolve));
      active--;
      return json(body);
    };
    const api = fakeFetch({
      [`law_data/${CURRENT}`]: slow(articleBody(CURRENT, 'A')),
      [`law_data/${NEXT}`]: slow(articleBody(NEXT, 'B')),
    });
    const { client, sleeps } = clientFor(api.fetch);
    await Promise.all([
      client.article(LAW_ID, CURRENT, ref),
      client.article(LAW_ID, NEXT, ref),
      client.article(LAW_ID, CURRENT, ref),
    ]);
    expect(maxActive).toBe(1);
    expect(api.urls).toHaveLength(2);
    expect(sleeps).toEqual([1000]);
  });

  it('retries HTTP 5xx twice with growing waits', async () => {
    let calls = 0;
    const api = fakeFetch({ [revisionsPath]: () => (++calls < 3 ? json({}, 503) : okRevisions()) });
    const { client, sleeps } = clientFor(api.fetch);
    await expect(client.revisions(LAW_ID)).resolves.toHaveLength(1);
    expect(sleeps).toEqual([2000, 4000]);
  });

  it('gives up after two retries and does not ask again in the same run', async () => {
    const api = fakeFetch({ [revisionsPath]: () => Promise.reject(new TypeError('fetch failed')) });
    const { client } = clientFor(api.fetch);
    await expect(client.revisions(LAW_ID)).rejects.toThrow(SourceError);
    await expect(client.revisions(LAW_ID)).rejects.toThrow(/fetch failed/);
    expect(api.urls).toHaveLength(3);
  });

  it('times out a request that never answers', async () => {
    const hanging = ((_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init?.signal?.reason));
      })) as typeof fetch;
    const { client } = clientFor(hanging, { timeoutMs: 5 });
    await expect(client.revisions(LAW_ID)).rejects.toThrow(/request failed/);
  });

  it('rejects an oversized body without retrying', async () => {
    const api = fakeFetch({ [revisionsPath]: okRevisions });
    const { client } = clientFor(api.fetch, { maxBytes: 20 });
    await expect(client.revisions(LAW_ID)).rejects.toThrow(/larger than 20 bytes/);
    expect(api.urls).toHaveLength(1);
  });

  it('reports only error code 400021 as a missing provision', async () => {
    const missing = clientFor(fakeFetch({ [`law_data/${CURRENT}`]: notFound }).fetch);
    await expect(missing.client.article(LAW_ID, CURRENT, ref)).resolves.toEqual({
      kind: 'missing',
    });
    const other = clientFor(
      fakeFetch({ [`law_data/${CURRENT}`]: () => json({ code: '400004' }, 400) }).fetch,
    );
    await expect(other.client.article(LAW_ID, CURRENT, ref)).rejects.toThrow(/400004/);
  });

  it.each([
    ['invalid JSON', () => new Response('<html>')],
    ['another law', () => json({ law_info: { law_id: '000AC0000000000' }, revisions: [] })],
    ['no revisions', () => json(revisionsBody())],
    ['unknown status', () => json(revisionsBody(revision(CURRENT, 'SomethingNew')))],
    ['foreign revision ID', () => json(revisionsBody(revision('../../evil', 'CurrentEnforced')))],
  ])('rejects a revisions response with %s', async (_name, respond) => {
    const { client } = clientFor(fakeFetch({ [revisionsPath]: respond }).fetch);
    await expect(client.revisions(LAW_ID)).rejects.toThrow(SourceError);
  });

  it.each([
    ['another revision', () => json(articleBody(NEXT, 'A'))],
    [
      'no text',
      () =>
        json({
          law_info: { law_id: LAW_ID },
          revision_info: { law_revision_id: CURRENT },
          law_full_text: { Article: {} },
        }),
    ],
    [
      'another element',
      () =>
        json({
          law_info: { law_id: LAW_ID },
          revision_info: { law_revision_id: CURRENT },
          law_full_text: { Paragraph: { Num: '1' } },
        }),
    ],
  ])('rejects an article response with %s', async (_name, respond) => {
    const { client } = clientFor(fakeFetch({ [`law_data/${CURRENT}`]: respond }).fetch);
    await expect(client.article(LAW_ID, CURRENT, ref)).rejects.toThrow(SourceError);
  });
});
