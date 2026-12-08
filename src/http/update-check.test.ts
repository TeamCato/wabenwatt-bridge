import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { UpdateCheck, newer } from './update-check.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function fakeFetch(handler: () => Response | Promise<Response>): () => number {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return handler();
  }) as typeof fetch;
  return () => calls;
}

describe('UpdateCheck', () => {
  it('reports a newer release and checks at most once a day', async () => {
    const calls = fakeFetch(() => Response.json({ tag_name: 'v99.0.0', html_url: 'https://example.test/r' }));
    const check = new UpdateCheck();
    await check.maybeCheck(true, 1_000);
    assert.deepEqual(check.current(), { latest: '99.0.0', url: 'https://example.test/r' });
    await check.maybeCheck(true, 1_000 + 60 * 60 * 1000);
    assert.equal(calls(), 1);
  });

  it('retries after an hour when GitHub fails', async () => {
    const calls = fakeFetch(() => new Response('', { status: 503 }));
    const check = new UpdateCheck();
    await check.maybeCheck(true, 0);
    await check.maybeCheck(true, 30 * 60 * 1000);
    assert.equal(calls(), 1);
    await check.maybeCheck(true, 61 * 60 * 1000);
    assert.equal(calls(), 2);
    assert.equal(check.current(), null);
  });

  it('does nothing when switched off', async () => {
    const calls = fakeFetch(() => Response.json({}));
    await new UpdateCheck().maybeCheck(false, 0);
    assert.equal(calls(), 0);
  });
});

describe('newer', () => {
  it('compares versions numerically', () => {
    assert.equal(newer('0.10.0', '0.9.1'), true);
    assert.equal(newer('0.1.0', '0.1.0'), false);
    assert.equal(newer('0.1.0', '0.2.0'), false);
  });
});
