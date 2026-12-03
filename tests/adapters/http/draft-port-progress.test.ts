import { describe, expect, it } from 'vitest';
import { HttpDraftPort } from '../../../src/adapters/http/draft-port.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';
import { jsonResponse, recordingFetch } from './test-fetch.ts';

const SCOPE_KEY = parseScopeKey('a'.repeat(64));
const DEF_URL = 'https://example.org/forms/unsectioned-rules';

describe('HttpDraftPort progressSummary section serialization', () => {
  it('omits unnamed or whitespace-only sections from saveDraftRevisionRaw and readProgressBatchRaw while preserving named sections and form counts', async () => {
    const { fetch, requests } = recordingFetch((request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'PATCH' && path === '/drafts/draft-1') {
        return jsonResponse({ draft_id: 'draft-1', draft_version: 2 });
      }
      if (request.method === 'POST' && path === '/drafts/progress') {
        return jsonResponse({ results: { q1: { status: 'absent' } } });
      }
      return jsonResponse({ detail: 'unexpected route' }, 500);
    });

    const port = new HttpDraftPort({
      baseUrl: 'https://source.example.test',
      scopeKeys: { main: SCOPE_KEY },
      fetchImpl: fetch,
      resolveForm: async () => ({ formId: 'rules', formVersionId: 'fv-1' }),
    });

    const formCounts = { total: 3, filled: 2, toFix: 1, toCheck: 0, ready: false };
    await port.saveDraftRevisionRaw({
      scope: 'main',
      draftId: 'draft-1',
      responseJson: JSON.stringify({
        $formspecResponse: '1.0',
        id: 'resp-1',
        definitionUrl: DEF_URL,
        definitionVersion: '1.0.0',
        status: 'in-progress',
        authored: '2026-12-03T00:00:00Z',
        data: { a: '1' },
      }),
      expectedDraftVersion: 1,
      progressSummary: {
        sections: [
          { fields: ['a', 'b'] },
          { id: '   ', fields: ['c'] },
          { id: 'named-sec', fields: ['d'] },
        ],
        progress: {
          status: 'current',
          form: formCounts,
          sections: { 'named-sec': { total: 1, filled: 0, toFix: 0, toCheck: 0 } },
        },
      },
    });

    const patchBody = requests[0]!.body as {
      progress_summary: {
        sections: Array<{ id: string; fields: string[] }>;
        progress: { form: typeof formCounts; sections: Record<string, unknown> };
      };
    };
    expect(patchBody.progress_summary.sections).toEqual([
      { id: 'named-sec', fields: ['d'] },
    ]);
    expect(patchBody.progress_summary.progress.form).toEqual(formCounts);

    await port.readProgressBatchRaw({
      scope: 'main',
      queries: [
        {
          key: 'q1',
          definitionUrl: DEF_URL,
          definitionVersion: '1.0.0',
          sections: [
            { fields: ['a', 'b'] },
            { id: '', fields: ['c'] },
            { id: 'named-sec', fields: ['d'] },
          ],
        },
      ],
    });

    const progressBody = requests[1]!.body as {
      queries: Array<{ sections: Array<{ id: string; fields: string[] }> }>;
    };
    expect(progressBody.queries[0]!.sections).toEqual([
      { id: 'named-sec', fields: ['d'] },
    ]);
  });
});
