import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshFetcher } from '../src/request-budget.mjs';

test('parallel store and discovery requests share a bounded upstream budget', async () => {
  const calls = [];
  const fetcher = refreshFetcher(async (...args) => {
    calls.push(args);
    return new Response('ok');
  });
  const outcomes = await Promise.allSettled(Array.from({length:60}, (_, id) => fetcher('https://example.com/' + id)));
  assert.equal(calls.length, 45);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 45);
  assert.equal(outcomes.filter(result => result.status === 'rejected').length, 15);
  assert.match(outcomes[59].reason.message, /budget reached/);
  assert.ok(calls.every(([, options]) => options.redirect === 'error'));
});

test('failed calls consume budget and allowlisted manual redirects remain inspectable', async () => {
  const calls = [];
  const signal = AbortSignal.timeout(1000);
  const fetcher = refreshFetcher(async (url, options) => {
    calls.push({url, options});
    if (calls.length === 1) throw new Error('Upstream unavailable');
    return new Response(null, {status:302, headers:{Location:'https://store.epicgames.com/en-US/p/example'}});
  }, 2);
  await assert.rejects(fetcher('https://example.com', {redirect:'follow'}), /Upstream unavailable/);
  const redirect = await fetcher('https://www.gamerpower.com/open/example', {method:'HEAD', redirect:'manual', signal});
  assert.equal(redirect.status, 302);
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[1].options.redirect, 'manual');
  assert.equal(calls[1].options.signal, signal);
  await assert.rejects(fetcher('https://example.com/again'), /budget reached/);
  assert.equal(calls.length, 2);
});
