import { describe, expect, it } from 'vitest';
import type { DraftSaveInput } from '@formspec-org/surface';
import { HttpDraftPort } from '../../../src/adapters/http/draft-port.ts';
import { HttpAdapterError } from '../../../src/adapters/http/http-client.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';
import { jsonResponse, recordingFetch } from './test-fetch.ts';

const SCOPE_KEY = parseScopeKey('a'.repeat(64));
const DEF_URL = 'https://example.org/forms/explanations-unit';
const EXACT_DEC = '123456789012345678.125';

describe('HttpDraftPort explanations serialization & return stamps', () => {
  it('forwards input.explanations into canonical_response without corrupting exact decimals and returns server stamps', async () => {
    const unstampedExplanations: NonNullable<DraftSaveInput['explanations']> = [
      {
        shapeId: 'highAllocation',
        path: 'declaredAmount',
        basis: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
        text: 'Approved multi-year allocation.',
      },
      {
        group: true,
        code: 'HIDDEN_ANSWERS_OMITTED',
        paths: ['extraNote'],
        basis: 'sha256:2222222222222222222222222222222222222222222222222222222222222222',
      },
    ];
    const stampedExplanations: NonNullable<DraftSaveInput['explanations']> = [
      {
        shapeId: 'highAllocation',
        path: 'declaredAmount',
        basis: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
        text: 'Approved multi-year allocation.',
        recorded: '2026-12-02T14:00:00Z',
        author: { id: 'oidc:coord-a' },
      },
      {
        group: true,
        code: 'HIDDEN_ANSWERS_OMITTED',
        paths: ['extraNote'],
        basis: 'sha256:2222222222222222222222222222222222222222222222222222222222222222',
        recorded: '2026-12-02T14:00:00Z',
        author: { id: 'oidc:coord-a' },
      },
    ];
    let draftVersion = 1;

    const { fetch, requests } = recordingFetch((request) => {
      const path = new URL(request.url).pathname;
      if (path === '/runtime/forms/form-exp') {
        return jsonResponse({ form_id: 'form-exp', form_version_id: 'fv-1' });
      }
      if (request.method === 'POST' && path === '/runtime/forms/form-exp/drafts') {
        return jsonResponse({
          draft_id: 'draft-exp-1',
          draft_version: 1,
          definition_version: '1.0.0',
          is_initialization_only: true,
          canonical_response: null,
          draft_snapshot: null,
          selection_pins: {},
        });
      }
      if (request.method === 'PATCH' && path === '/drafts/draft-exp-1') {
        draftVersion += 1;
        const body = request.body as { canonical_response: Record<string, unknown> };
        const serverCanonical = {
          ...body.canonical_response,
          ...(Array.isArray(body.canonical_response.explanations)
            ? { explanations: stampedExplanations }
            : {}),
        };
        return new Response(
          JSON.stringify({
            draft_id: 'draft-exp-1',
            draft_version: draftVersion,
            definition_version: '1.0.0',
            is_initialization_only: false,
            canonical_response: serverCanonical,
            draft_snapshot: { definitionUrl: DEF_URL, definitionVersion: '1.0.0', data: {} },
            selection_pins: {},
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return jsonResponse({ detail: 'unexpected route' }, 500);
    });

    const port = new HttpDraftPort({
      baseUrl: 'https://source.example.test',
      scopeKeys: { main: SCOPE_KEY },
      fetchImpl: fetch,
      resolveForm: async () => ({ formId: 'form-exp', formVersionId: 'fv-1' }),
    });

    const responseJson =
      `{"$formspecResponse":"1.0","id":"resp-1","definitionUrl":"${DEF_URL}","definitionVersion":"1.0.0","status":"in_progress","authored":"2026-12-02T14:00:00Z","data":{"declaredAmount":${EXACT_DEC}},"explanations":[]}`;
    const snapshotJson =
      `{"definitionUrl":"${DEF_URL}","definitionVersion":"1.0.0","data":{"declaredAmount":${EXACT_DEC},"extraNote":"kept"}}`;

    const saved = await port.save({
      key: { scope: 'main', definitionUrl: DEF_URL },
      definitionVersion: '1.0.0',
      snapshotJson,
      responseJson,
      explanations: unstampedExplanations,
      summary: null,
      expectedRevision: null,
    });

    expect(saved).toEqual({
      status: 'saved',
      revision: 'draft-exp-1:2',
      explanations: stampedExplanations,
    });

    const patchReq = requests.find((r) => r.method === 'PATCH');
    expect(patchReq?.bodyText).toContain(`"declaredAmount":${EXACT_DEC}`);
    expect((patchReq?.body as { canonical_response: { explanations?: unknown } }).canonical_response.explanations).toEqual(
      unstampedExplanations,
    );

    // Clearing explanations (`[]`) removes canonical_response.explanations cleanly.
    const cleared = await port.save({
      key: { scope: 'main', definitionUrl: DEF_URL },
      definitionVersion: '1.0.0',
      snapshotJson,
      responseJson,
      explanations: [],
      summary: null,
      expectedRevision: 'draft-exp-1:2',
    });
    expect(cleared).toEqual({
      status: 'saved',
      revision: 'draft-exp-1:3',
      explanations: [],
    });
    const clearPatchReq = requests.filter((r) => r.method === 'PATCH').at(-1);
    expect(
      (clearPatchReq?.body as { canonical_response: Record<string, unknown> }).canonical_response.explanations,
    ).toBeUndefined();
    expect(clearPatchReq?.bodyText).toContain(`"declaredAmount":${EXACT_DEC}`);
  });

  it('rejects malformed, non-object, or data-missing responseJson before dispatching any HTTP requests', async () => {
    const sampleExplanation: NonNullable<DraftSaveInput['explanations']>[number] = {
      shapeId: 'highAllocation',
      path: 'declaredAmount',
      basis: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
      text: 'Approved multi-year allocation.',
    };
    const invalidCases = [
      '{"data":{"a":1},}',
      '{"data":{"a":1}',
      '{"data":{"a":1}} trailing',
      '[]',
      'null',
      '123',
      '"str"',
      '{"id":"r1"}',
      '{"data":null}',
      '{"data":[1,2]}',
      '{"data":"oops"}',
      '{"data":42}',
    ];

    for (const badResponseJson of invalidCases) {
      for (const explanations of [undefined, [], [sampleExplanation]] as const) {
        const { fetch, requests } = recordingFetch(() => {
          throw new Error('HTTP request must not be dispatched for invalid responseJson');
        });
        let resolveFormCalls = 0;
        const port = new HttpDraftPort({
          baseUrl: 'https://source.example.test',
          scopeKeys: { main: SCOPE_KEY },
          fetchImpl: fetch,
          resolveForm: async () => {
            resolveFormCalls += 1;
            return { formId: 'form-exp', formVersionId: 'fv-1' };
          },
        });

        await expect(
          port.save({
            key: { scope: 'main', definitionUrl: DEF_URL },
            definitionVersion: '1.0.0',
            snapshotJson: '{}',
            responseJson: badResponseJson,
            ...(explanations !== undefined ? { explanations } : {}),
            summary: null,
            expectedRevision: null,
          }),
        ).rejects.toBeInstanceOf(HttpAdapterError);

        expect(requests).toHaveLength(0);
        expect(resolveFormCalls).toBe(0);
      }
    }
  });

  it('fails closed as unavailable when server returns empty recorded timestamp or malformed explanations', async () => {
    const malformedPayloads: readonly unknown[] = [
      [
        {
          shapeId: 'highAllocation',
          path: 'declaredAmount',
          basis: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
          text: 'Approved multi-year allocation.',
          recorded: '',
          author: { id: 'oidc:coord-a' },
        },
      ],
      'not-an-array',
      [{ shapeId: 'highAllocation', path: 'declaredAmount', basis: 'bad-digest', recorded: '2026-12-02T14:00:00Z', author: { id: 'oidc:coord-a' } }],
    ];

    for (const badExplanations of malformedPayloads) {
      const { fetch } = recordingFetch((request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'PATCH' && path === '/drafts/draft-exp-1') {
          return jsonResponse({
            draft_id: 'draft-exp-1',
            draft_version: 2,
            definition_version: '1.0.0',
            is_initialization_only: false,
            canonical_response: {
              $formspecResponse: '1.0',
              id: 'resp-1',
              definitionUrl: DEF_URL,
              definitionVersion: '1.0.0',
              status: 'in_progress',
              authored: '2026-12-02T14:00:00Z',
              data: { declaredAmount: 10 },
              explanations: badExplanations,
            },
            draft_snapshot: { definitionUrl: DEF_URL, definitionVersion: '1.0.0', data: {} },
            selection_pins: {},
          });
        }
        return jsonResponse({ detail: 'unexpected route' }, 500);
      });

      const port = new HttpDraftPort({
        baseUrl: 'https://source.example.test',
        scopeKeys: { main: SCOPE_KEY },
        fetchImpl: fetch,
        resolveForm: async () => ({ formId: 'form-exp', formVersionId: 'fv-1' }),
      });

      const result = await port.save({
        key: { scope: 'main', definitionUrl: DEF_URL },
        definitionVersion: '1.0.0',
        snapshotJson: `{"definitionUrl":"${DEF_URL}","definitionVersion":"1.0.0","data":{"declaredAmount":10}}`,
        responseJson: `{"$formspecResponse":"1.0","id":"resp-1","definitionUrl":"${DEF_URL}","definitionVersion":"1.0.0","status":"in_progress","authored":"2026-12-02T14:00:00Z","data":{"declaredAmount":10}}`,
        explanations: [],
        summary: null,
        expectedRevision: 'draft-exp-1:1',
      });

      expect(result).toEqual({ status: 'unavailable' });
    }
  });

  it('saveDraftRevisionRaw rejects invalid responseJson before dispatching any HTTP request', async () => {
    const invalidCases = [
      '{"data":{"a":1},}',
      '[]',
      '{"id":"r1"}',
      '{"data":null}',
      '{"data":[1,2]}',
    ];

    for (const badResponseJson of invalidCases) {
      const { fetch, requests } = recordingFetch(() => {
        throw new Error('HTTP request must not be dispatched for invalid responseJson');
      });
      const port = new HttpDraftPort({
        baseUrl: 'https://source.example.test',
        scopeKeys: { main: SCOPE_KEY },
        fetchImpl: fetch,
        resolveForm: async () => ({ formId: 'form-exp', formVersionId: 'fv-1' }),
      });

      await expect(
        port.saveDraftRevisionRaw({
          scope: 'main',
          draftId: 'draft-exp-1',
          responseJson: badResponseJson,
          draftStateJson: '{"a":1}',
          expectedDraftVersion: 1,
        }),
      ).rejects.toBeInstanceOf(HttpAdapterError);

      expect(requests).toHaveLength(0);
    }
  });
});
