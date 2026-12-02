import type { DraftActionInvoker } from '@formspec-org/surface-react';
import type { FormResponse, ResponseActionsDocument } from '@formspec-org/types';
import { expect, it, vi } from 'vitest';
import { createHostedSurfaceRuntime } from '../../src/composition/hosted-surface.ts';
import { isUuidV7IdempotencyKey } from '../../src/shared/idempotency-key.ts';
import { idempotencyKey, jsonResponse, recordingFetch } from '../adapters/http/test-fetch.ts';

const baseUrl = 'https://source.example.test';
const scope = 'a'.repeat(64);
const definitionUrl = 'https://example.test/forms/application';
const definitionVersion = '1.0.0';
const document: ResponseActionsDocument = {
  $formspecResponseActions: '1.0',
  version: '1.0.0',
  scope: 'response',
  targetDefinition: { url: definitionUrl },
  actions: [
    { id: 'submit', intent: 'submit', label: { literal: 'Submit' }, effects: [{ type: 'hostEvent', eventName: 'submitted' }] },
    { id: 'review', intent: 'review', label: { literal: 'Review' }, effects: [{ type: 'hostEvent', eventName: 'reviewed' }] },
  ],
};
const candidate: FormResponse = {
  $formspecResponse: '1.0',
  definitionUrl,
  definitionVersion,
  status: 'completed',
  authored: '2026-01-01T00:00:00Z',
  data: { rows: [{ name: 'Example' }] },
};
const draftFence = {
  key: { scope, definitionUrl },
  definitionVersion,
  revision: 'draft_1:7',
  responseJson: JSON.stringify({
    ...candidate, id: 'response-stable', status: 'in-progress', data: { rows: [{ name: 'Example', hidden: 'Omit' }] },
  }),
};

function invokeInput(valid = true): Parameters<DraftActionInvoker>[0] {
  return {
    document, actionRef: 'submit', draftFence,
    ports: {
      submit: () => ({ response: candidate, validationReport: null }),
      validationReportValid: () => valid,
      dispatchHostEvent: vi.fn(),
    },
  };
}

it('posts a revision-bound Response with scope, bearer and a fresh UUIDv7 key', async () => {
  const responseHash = `sha256:${'1'.repeat(64)}`;
  const { fetch, requests } = recordingFetch(() => jsonResponse({
    response_id: 'response-1', receipt_id: ' receipt-1 ', response_hash: responseHash,
  }, 201));
  const runtime = createHostedSurfaceRuntime({ baseUrl, scope, accessToken: s => s === scope ? 'respondent' : undefined, fetchImpl: fetch });
  const input = invokeInput();
  const invoke = runtime.adapters.definitionActionInvoker!;
  const response = { ...candidate, id: 'response-stable' };
  expect(await invoke(input)).toMatchObject({
    status: 'completed', detail: { response, filing: { receiptRef: 'receipt-1', responseHash } },
  });
  expect(input.ports.dispatchHostEvent).not.toHaveBeenCalled();
  expect(requests).toHaveLength(1);
  const request = requests[0]!;
  expect(request).toMatchObject({
    method: 'POST', url: `${baseUrl}/drafts/draft_1/submit`,
    body: { expected_draft_version: 7, canonical_response: response, response_data: response.data, signing_requested: false },
  });
  expect(request.headers.get('authorization')).toBe('Bearer respondent');
  expect(request.headers.get('x-stack-scope-key')).toBe(scope);
  expect(isUuidV7IdempotencyKey(idempotencyKey(request)!)).toBe(true);
  await invoke(input);
  expect(isUuidV7IdempotencyKey(idempotencyKey(requests[1]!)!)).toBe(true);
  expect(idempotencyKey(requests[1]!)).not.toBe(idempotencyKey(request));
});

it('uses the filed Response identifier when no separate receipt is returned', async () => {
  const { fetch } = recordingFetch(() => jsonResponse({ response_id: ' response-1 ' }));
  const { adapters } = createHostedSurfaceRuntime({ baseUrl, scope, fetchImpl: fetch });
  expect(await adapters.definitionActionInvoker!(invokeInput())).toMatchObject({
    status: 'completed', detail: { filing: { receiptRef: 'response-1' } },
  });
});

it('blocks invalid submissions locally and delegates non-submit actions', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const { adapters } = createHostedSurfaceRuntime({ baseUrl, scope, fetchImpl: fetch });
  const invoke = adapters.definitionActionInvoker!;
  expect(await invoke(invokeInput(false))).toMatchObject({ status: 'blocked' });
  const review = { ...invokeInput(), actionRef: 'review' };
  expect(await invoke(review)).toMatchObject({ status: 'completed' });
  expect(review.ports.dispatchHostEvent).toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it('refuses a missing draft, invalid revision, or changed saved answer before HTTP', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const { adapters } = createHostedSurfaceRuntime({ baseUrl, scope, fetchImpl: fetch });
  const invoke = adapters.definitionActionInvoker!;
  for (const fence of [
    undefined,
    { ...draftFence, revision: 'invalid' },
    { ...draftFence, responseJson: JSON.stringify({ ...candidate, data: { rows: [{ name: 'Different' }] } }) },
  ]) {
    expect(await invoke({ ...invokeInput(), draftFence: fence })).toMatchObject({ status: 'failed' });
  }
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ['conflict', () => jsonResponse({}, 409)],
  ['server error', () => jsonResponse({}, 500)],
  ['missing durable ID', () => jsonResponse({ receipt_id: 'receipt-without-response' })],
  ['blank durable ID', () => jsonResponse({ response_id: ' ' })],
  ['malformed JSON', () => new Response('{', { headers: { 'content-type': 'application/json' } })],
  ['network error', () => { throw new Error('Network error'); }],
] as const)('fails closed on %s', async (_name, reply) => {
  const { fetch, requests } = recordingFetch(reply);
  const { adapters } = createHostedSurfaceRuntime({ baseUrl, scope, fetchImpl: fetch });
  const invocation = await adapters.definitionActionInvoker!(invokeInput());
  expect(invocation).toMatchObject({ status: 'failed', failureReason: expect.any(String) });
  if ('detail' in invocation) expect(invocation.detail).not.toHaveProperty('filing');
  expect(requests).toHaveLength(1);
});
