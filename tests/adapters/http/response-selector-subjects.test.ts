import type { FormDefinition, ResponseSelectionRequest } from '@formspec-org/types';
import { describe, expect, it, vi } from 'vitest';
import {
  HttpDraftPort,
  HttpResponseSelector,
  type FetchLike,
  type SealedSelectionListRequest,
} from '../../../src/adapters/http/index.ts';
import { createHostedSurfaceRuntime } from '../../../src/composition/hosted-surface.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';

const baseUrl = 'https://source.example.test';
const digest = `sha256:${'1'.repeat(64)}`;
const scopeKeys = {
  main: parseScopeKey('a'.repeat(64)),
  other: parseScopeKey('b'.repeat(64)),
};
const subject = { id: 'subject-1', type: 'urn:example:report', keys: { org: 'A', period: 2026 } };
const filingRecord = { responseId: 'filing-1', definitionVersion: '1.0.0', responseHash: digest };
const draftRecord = { responseId: 'draft-1', definitionVersion: '1.0.1' };
const delivery = {
  records: [filingRecord],
  value: { total: 42 },
  valueDigest: digest,
  none: false,
  pinned: true,
  mapping: { url: 'https://example.test/mapping', digest },
};
const available = { status: 'available', ...delivery };
const unavailable = { status: 'unavailable' };
const listRequest = {
  catalogRef: 'https://example.test/catalog',
  catalogDigest: digest,
  sourceRef: 'prior-reports',
} satisfies SealedSelectionListRequest;
const catalogRequest: ResponseSelectionRequest = { ...listRequest, kind: 'catalog', key: 'prior' };
const noItems = { items: [], searchIncomplete: false };
const filingItem = { ...filingRecord, subject, authored: '2026-01-01T00:00:00Z', kind: 'filing', data: { total: 42 } };

function selectorReturning(value: unknown): HttpResponseSelector {
  return new HttpResponseSelector({ baseUrl, fetchImpl: async () => Response.json(value) });
}

describe('authorized selection subjects', () => {
  it('preserves subjects on filings and open drafts in record order', async () => {
    const value = {
      ...available,
      records: [{ ...filingRecord, subject }, { ...draftRecord, subject: { ...subject, id: 'subject-2', keys: {} } }],
      newer: { responseId: 'filing-2', responseHash: digest },
      value: [{ total: 42 }, { total: 11 }],
    };
    const outcomes = await selectorReturning(value).select([catalogRequest]);
    const outcome = outcomes.get(catalogRequest.key);
    expect(outcome).toStrictEqual(value);
    expect(outcome?.status === 'available' && outcome.records.map((record) => record.subject?.keys)).toEqual([
      subject.keys, {},
    ]);
  });

  it('preserves a successful empty selection', async () => {
    const value = { ...available, records: [], value: null, none: true, pinned: false };
    const outcomes = await selectorReturning(value).select([catalogRequest]);
    expect(outcomes.get(catalogRequest.key)).toStrictEqual(value);
  });

  it.each([
    ['null subject', null],
    ['missing ID', { type: subject.type, keys: subject.keys }],
    ['missing type', { id: subject.id, keys: subject.keys }],
    ['missing keys', { id: subject.id, type: subject.type }],
    ['empty ID', { ...subject, id: '' }],
    ['empty type', { ...subject, type: '' }],
    ['non-object keys', { ...subject, keys: [] }],
    ['nested array key', { ...subject, keys: { org: ['A'] } }],
    ['nested object key', { ...subject, keys: { org: { id: 'A' } } }],
    ['boolean key', { ...subject, keys: { org: true } }],
    ['NaN key serialized as null', { ...subject, keys: { period: NaN } }],
  ])('refuses the whole result with a %s', async (_label, invalidSubject) => {
    const value = { ...available, records: [filingRecord, { ...draftRecord, subject: invalidSubject }] };
    const outcomes = await selectorReturning(value).select([catalogRequest]);
    expect(outcomes.get(catalogRequest.key)).toEqual(unavailable);
  });

  it.each(['{"period":1e400}', '1e400'])('rejects non-finite subject keys on the wire (%s)', async (keys) => {
    const raw = JSON.stringify({
      ...available,
      records: [{ ...filingRecord, subject: { ...subject, keys: '__raw_keys__' } }],
    }).replace('"__raw_keys__"', keys);
    const selector = new HttpResponseSelector({
      baseUrl,
      fetchImpl: async () => new Response(raw, { headers: { 'content-type': 'application/json' } }),
    });
    expect((await selector.select([catalogRequest])).get(catalogRequest.key)).toEqual(unavailable);
  });

  it.each([
    { records: [null] },
    { records: [{ ...filingRecord, responseId: '' }] },
    { records: [{ ...filingRecord, definitionVersion: '' }] },
    { records: [{ ...filingRecord, responseHash: null }] },
    { records: [{ ...filingRecord, responseHash: 'bad' }] },
    { valueDigest: 'bad' },
    { none: 'false' },
    { pinned: null },
    { mapping: { url: delivery.mapping.url, digest: 'bad' } },
    { newer: { responseId: '', responseHash: digest } },
    { newer: { responseId: 'filing-2', responseHash: 'bad' } },
    { value: undefined },
  ])('refuses invalid selection fields (%j)', async (invalid) => {
    const outcomes = await selectorReturning({ ...available, ...invalid }).select([catalogRequest]);
    expect(outcomes.get(catalogRequest.key)).toEqual(unavailable);
  });
});

describe('canonical selection pins', () => {
  const value = { ...available, records: [{ ...filingRecord, subject }] };
  const enrichedPin = { ...delivery, records: value.records };

  it('strips record subjects from catalog pins on the wire', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => Response.json(value));
    const selector = new HttpResponseSelector({ baseUrl, fetchImpl });
    const outcomes = await selector.select([{ ...catalogRequest, pin: enrichedPin }]);
    expect(outcomes.get(catalogRequest.key)).toStrictEqual(value);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`${baseUrl}/responses/select`);
    expect(JSON.parse(String(init?.body))).toStrictEqual({ ...catalogRequest, pin: delivery });
  });

  it('keeps definition pins canonical on the wire and in hosted deliveries', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => Response.json(value));
    const runtime = createHostedSurfaceRuntime({ baseUrl, scope: 'main', scopeKeys, fetchImpl });
    const definition: FormDefinition = {
      $formspec: '1.0',
      url: 'https://example.test/forms/current',
      status: 'active',
      version: '1.0.0',
      title: 'Current report',
      items: [],
      instances: {
        prior: {
          response: {
            definition: { url: 'https://example.test/forms/prior' },
            status: 'completed',
            cardinality: 'latest',
            pin: 'at-open',
            subject: [],
          },
        },
      },
    };
    const resolved = await runtime.resolveDefinitionInstances(
      definition, { scope: 'main', definitionUrl: definition.url }, { prior: enrichedPin },
    );
    expect(resolved.outcomes.get('prior')).toStrictEqual(value);
    expect(resolved.deliveries).toStrictEqual({ prior: delivery });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toMatchObject({
      kind: 'definition',
      key: 'prior',
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)).pin).toStrictEqual(delivery);
  });

  it.each([
    { subject },
    { extra: true },
    { responseId: '' },
    { definitionVersion: '' },
  ])('rejects non-canonical records in persisted draft pins (%j)', async (invalid) => {
    const port = new HttpDraftPort({
      baseUrl,
      resolveForm: () => ({ formId: 'form-1', formVersionId: 'version-1' }),
      fetchImpl: async () => Response.json({
        draft_id: 'draft-2',
        draft_version: 1,
        definition_version: '1.0.0',
        is_initialization_only: true,
        canonical_response: null,
        selection_pins: { prior: { ...delivery, records: [{ ...filingRecord, ...invalid }] } },
      }),
    });
    expect(await port.load({ scope: 'main', definitionUrl: 'https://example.test/forms/current' }, '1.0.0'))
      .toEqual(unavailable);
  });
});

describe('sealed selection lists', () => {
  it('sends the sealed request with scoped credentials, cancellation, and only server fields', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => Response.json(noItems));
    const accessToken = vi.fn(async (scope?: string) => `token-${scope}`);
    const selector = new HttpResponseSelector({ baseUrl, scopeKeys, defaultScope: 'main', accessToken, fetchImpl });
    const { signal } = new AbortController();
    const request = {
      ...listRequest,
      routeParams: { org: 'A' },
      consumerSubject: { org: 'A', period: 2026 },
      cursor: 'opaque-cursor',
      limit: 10,
    };
    const requestWithScope = { ...request, scope: 'other', unexpected: true };
    expect(await selector.selectList(requestWithScope, { signal, scope: 'main' }, 'other'))
      .toStrictEqual({ status: 'available', ...noItems });
    expect(accessToken).toHaveBeenCalledExactlyOnceWith('other');
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`${baseUrl}/responses/select/list`);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(init?.signal).toBe(signal);
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
      'x-stack-scope-key': scopeKeys.other,
      authorization: 'Bearer token-other',
    });
    expect(JSON.parse(String(init?.body))).toStrictEqual(request);
  });

  it('resolves the request, options, default, and pinned scopes and refuses unmapped scopes', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => Response.json(noItems));
    const accessToken = vi.fn(async (_scope?: string) => 'token');
    const selector = new HttpResponseSelector({ baseUrl, scopeKeys, defaultScope: 'main', accessToken, fetchImpl });
    const { signal } = new AbortController();
    const pinned = selector.forScope('other');
    expect(await selector.selectList(listRequest, signal)).toMatchObject({ status: 'available' });
    expect(await selector.selectList({ ...listRequest, scope: 'other' })).toMatchObject({ status: 'available' });
    expect(await selector.selectList({ ...listRequest, scope: 'other' }, { scope: 'main' })).toMatchObject({ status: 'available' });
    expect(await pinned.selectList(listRequest)).toMatchObject({ status: 'available' });
    expect(await pinned.selectList({ ...listRequest, scope: 'main' })).toEqual(unavailable);
    expect(await pinned.selectList(listRequest, { scope: 'main' })).toEqual(unavailable);
    expect(await pinned.selectList(listRequest, signal, 'main')).toEqual(unavailable);
    expect(await selector.selectList(listRequest, signal, 'unknown')).toEqual(unavailable);
    expect(await selector.forScope('unknown').selectList(listRequest)).toEqual(unavailable);
    expect(accessToken.mock.calls).toEqual([['main'], ['other'], ['main'], ['other']]);
    expect(fetchImpl.mock.calls.map(([, init]) => new Headers(init?.headers).get('x-stack-scope-key')))
      .toEqual([scopeKeys.main, scopeKeys.other, scopeKeys.main, scopeKeys.other]);
    expect(fetchImpl.mock.calls[0]?.[1]?.signal).toBe(signal);
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toStrictEqual(listRequest);
  });

  it('preserves approved filings, open drafts, projected data, and the opaque cursor', async () => {
    const draft = { ...draftRecord, subject, authored: filingItem.authored, kind: 'open-draft', data: null };
    const anotherDraft = { ...draft, responseId: 'draft-2', data: ['projected'] };
    const page = {
      items: [filingItem, { ...draft, responseHash: null }, anotherDraft],
      nextCursor: 'opaque-+/=',
      searchIncomplete: false,
    };
    expect(await selectorReturning(page).selectList(listRequest)).toStrictEqual({
      ...page,
      status: 'available',
      items: [filingItem, draft, anotherDraft],
    });
  });

  it.each([null, undefined])('preserves an incomplete page with no cursor (%s)', async (nextCursor) => {
    const selector = selectorReturning({ items: [], nextCursor, searchIncomplete: true });
    expect(await selector.selectList(listRequest)).toStrictEqual({
      status: 'available', items: [], searchIncomplete: true,
    });
  });

  it.each([401, 403, 404, 500])('refuses HTTP %s and cancels the unread body', async (status) => {
    const response = new Response(JSON.stringify(noItems), { status, headers: { 'content-type': 'application/json' } });
    const cancel = vi.spyOn(response.body!, 'cancel');
    const selector = new HttpResponseSelector({ baseUrl, fetchImpl: async () => response });
    expect(await selector.selectList(listRequest)).toEqual(unavailable);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each(['text/html', 'application/jsonp', ''])('refuses non-JSON content type (%s)', async (contentType) => {
    const response = new Response(JSON.stringify(noItems), { headers: { 'content-type': contentType } });
    const cancel = vi.spyOn(response.body!, 'cancel');
    const selector = new HttpResponseSelector({ baseUrl, fetchImpl: async () => response });
    expect(await selector.selectList(listRequest)).toEqual(unavailable);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('refuses invalid JSON and network errors', async () => {
    const invalidJson = new HttpResponseSelector({
      baseUrl,
      fetchImpl: async () => new Response('{', { headers: { 'content-type': 'application/json' } }),
    });
    const networkError = new HttpResponseSelector({
      baseUrl,
      fetchImpl: async () => { throw new TypeError('network unavailable'); },
    });
    expect(await invalidJson.selectList(listRequest)).toEqual(unavailable);
    expect(await networkError.selectList(listRequest)).toEqual(unavailable);
  });

  it('checks for cancellation before and after obtaining credentials', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<FetchLike>(async () => Response.json(noItems));
    const accessToken = vi.fn(async () => {
      controller.abort();
      return 'token';
    });
    const selector = new HttpResponseSelector({ baseUrl, accessToken, fetchImpl });
    expect(await selector.selectList(listRequest, AbortSignal.abort())).toEqual(unavailable);
    expect(accessToken).not.toHaveBeenCalled();
    expect(await selector.selectList(listRequest, { signal: controller.signal })).toEqual(unavailable);
    expect(accessToken).toHaveBeenCalledOnce();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuses and cancels a response that arrives after abort', async () => {
    const controller = new AbortController();
    const response = Response.json(noItems);
    const cancel = vi.spyOn(response.body!, 'cancel');
    const selector = new HttpResponseSelector({
      baseUrl,
      fetchImpl: async () => {
        controller.abort();
        return response;
      },
    });
    expect(await selector.selectList(listRequest, controller.signal)).toEqual(unavailable);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([
    null, [], {}, { items: [] }, { searchIncomplete: false },
    { ...noItems, searchIncomplete: 'false' },
    { ...noItems, items: {} },
    { ...noItems, nextCursor: '' },
    { ...noItems, nextCursor: 123 },
  ])('refuses an invalid list page (%j)', async (page) => {
    expect(await selectorReturning(page).selectList(listRequest)).toEqual(unavailable);
  });

  it.each([
    { responseId: undefined }, { responseId: '' },
    { definitionVersion: undefined }, { definitionVersion: '' },
    { responseHash: 'bad' }, { responseHash: 1 },
    { authored: undefined }, { authored: '' },
    { kind: undefined }, { kind: 'unknown' },
    { subject: undefined }, { subject: { ...subject, keys: { org: ['A'] } } },
    { data: undefined },
  ])('refuses the whole page if one item is invalid (%j)', async (invalid) => {
    const selector = selectorReturning({ ...noItems, items: [filingItem, { ...filingItem, ...invalid }] });
    expect(await selector.selectList(listRequest)).toEqual(unavailable);
  });

  it('refuses a non-object item', async () => {
    const selector = selectorReturning({ ...noItems, items: [null] });
    expect(await selector.selectList(listRequest)).toEqual(unavailable);
  });
});
