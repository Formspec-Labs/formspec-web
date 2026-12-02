import { expect, it, vi } from 'vitest';
import { HttpDraftPort } from '../../../src/adapters/http/draft-port.ts';
import { createHostedSurfaceRuntime } from '../../../src/composition/hosted-surface.ts';
import { jsonResponse, recordingFetch } from './test-fetch.ts';

const baseUrl = 'https://source.example.test';
const scope = 'a'.repeat(64);
const definitionUrl = 'https://example.test/forms/application';
const definitionVersion = '1.0.0';
const subject = { type: 'urn:subject:application', keys: { ref: 'unit-1' }, id: 'subject-1' };
const key = { scope, definitionUrl, subject };
const filing = {
  status: 'filed',
  receiptRef: 'response-1',
  responseHash: `sha256:${'b'.repeat(64)}`,
  review: 'unavailable',
  comments: [],
};
const canonicalResponse = {
  $formspecResponse: '1.0', definitionUrl, definitionVersion, id: 'stable-id',
  status: 'completed', data: { name: 'Example' },
};
const exactView = { responseId: filing.receiptRef, responseHash: filing.responseHash, definitionVersion, canonicalResponse };
function progress(observation: unknown = filing) {
  return jsonResponse({ results: { filing: { status: 'absent' } }, filings: { filing: observation } });
}
function port(fetchImpl: typeof fetch) {
  return new HttpDraftPort({ baseUrl, resolveForm: () => ({ formId: 'application', formVersionId: 'v1' }), fetchImpl });
}

it('loads the exact record with the hosted review status and comments when no draft is open', async () => {
  const { fetch, requests } = recordingFetch(req => {
    if (req.url.endsWith('/drafts/progress')) return progress();
    if (req.url.endsWith('/responses/exact-read')) return jsonResponse(exactView);
    return jsonResponse({}, 404);
  });
  const wos = recordingFetch(() => jsonResponse({
    items: [{
      responseId: filing.receiptRef, responseHash: filing.responseHash, mappingStatus: 'mapped',
      state: 'returned', comments: [{ id: 'comment-1', body: 'Please revise the answer.' }],
    }],
  }));
  const runtime = createHostedSurfaceRuntime({
    baseUrl, scope, accessToken: 'reviewer', fetchImpl: fetch,
    wosBaseUrl: 'https://workflow.example.test', wosFetchImpl: wos.fetch,
  });
  expect(await runtime.draftPort.loadFiling(key, definitionVersion)).toEqual({
    status: 'loaded',
    filing: {
      responseJson: JSON.stringify(canonicalResponse), definitionVersion,
      observation: { ...filing, status: 'returned', review: 'available', comments: ['Please revise the answer.'] },
    },
  });
  expect(requests).toHaveLength(2);
  expect(requests[0]!.body).toEqual({
    includeFilings: true,
    queries: [{ key: 'filing', definitionUrl, definitionVersion, subject: { type: subject.type, keys: subject.keys }, sections: [] }],
  });
  expect(requests[1]).toMatchObject({
    method: 'POST', url: `${baseUrl}/responses/exact-read`,
    body: { responseId: filing.receiptRef, responseHash: filing.responseHash, expectedDefinitionUrl: definitionUrl, expectedDefinitionVersion: definitionVersion },
  });
  expect(requests[1]!.headers.get('authorization')).toBe('Bearer reviewer');
  expect(requests[1]!.headers.get('x-stack-scope-key')).toBe(scope);
  expect(wos.requests).toHaveLength(1);
});

it.each([
  ['none', 'absent'],
  ['denied', 'denied'],
  ['unavailable', 'unavailable'],
] as const)('maps a %s filing summary to %s without exact-read', async (status, expected) => {
  const { fetch, requests } = recordingFetch(() => progress({ status }));
  expect(await port(fetch).loadFiling(key, definitionVersion)).toEqual({ status: expected });
  expect(requests.map(request => request.url)).toEqual([`${baseUrl}/drafts/progress`]);
});

it.each([
  [401, 'denied'], [403, 'denied'], [404, 'unavailable'], [409, 'unavailable'],
  [422, 'unavailable'], [500, 'unavailable'],
] as const)('maps exact-read HTTP %i to %s', async (status, expected) => {
  const { fetch } = recordingFetch(req => req.url.endsWith('/drafts/progress') ? progress() : jsonResponse({}, status));
  expect(await port(fetch).loadFiling(key, definitionVersion)).toEqual({ status: expected });
});

it.each([
  { responseId: 'other-response' },
  { responseHash: `sha256:${'c'.repeat(64)}` },
  { definitionVersion: '2.0.0' },
  { canonicalResponse: { ...canonicalResponse, $formspecResponse: '2.0' } },
])('refuses an exact-read reply with mismatched fields %j', async change => {
  const { fetch } = recordingFetch(req => req.url.endsWith('/drafts/progress') ? progress() : jsonResponse({ ...exactView, ...change }));
  expect(await port(fetch).loadFiling(key, definitionVersion)).toEqual({ status: 'unavailable' });
});

it('keeps exact decimal digits from the filed Response', async () => {
  const rawText = JSON.stringify(exactView).replace('"Example"', '0.123456789012345678');
  const { fetch } = recordingFetch(req => req.url.endsWith('/drafts/progress') ? progress() :
    new Response(rawText, { headers: { 'content-type': 'application/json' } }));
  expect(await port(fetch).loadFiling(key, definitionVersion)).toMatchObject({
    status: 'loaded', filing: { responseJson: expect.stringContaining('0.123456789012345678') },
  });
});

it('propagates cancellation without opening an exact record', async () => {
  const controller = new AbortController();
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    controller.abort();
    throw controller.signal.reason;
  });
  await expect(port(fetch).loadFiling(key, definitionVersion, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(1);
});
