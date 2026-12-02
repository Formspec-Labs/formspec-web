import { describe, expect, it } from 'vitest';
import type { FormStatusObservation, StatusReader } from '@formspec-org/surface';
import type { Sha256Digest } from '@formspec-org/types';
import { createWosReviewDispositionStatusReader } from '../../../src/adapters/http/wos-review-dispositions.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';
import { jsonResponse, problemResponse, recordingFetch } from './test-fetch.ts';

const SCOPE_KEY = parseScopeKey('a'.repeat(64));
const DIGEST_1 = `sha256:${'1'.repeat(64)}` as Sha256Digest;
const DIGEST_2 = `sha256:${'2'.repeat(64)}` as Sha256Digest;

function makeFiledObservation(
  receiptRef: string,
  responseHash: Sha256Digest,
  matchedSubject = false,
): FormStatusObservation {
  const filing = {
    status: 'filed' as const,
    receiptRef,
    responseHash,
    review: 'unavailable' as const,
    comments: [] as readonly string[],
  };
  return matchedSubject
    ? {
        draft: { status: 'absent' as const },
        filing,
        subject: { type: 'urn:example:unit', keys: { id: receiptRef } },
        subjectMatch: 'matched' as const,
      }
    : {
        draft: { status: 'absent' as const },
        filing,
      };
}

describe('createWosReviewDispositionStatusReader', () => {
  it('enriches filed observations matched by exact {responseId, responseHash} with state and trimmed comments', async () => {
    const baseMap = new Map<string, FormStatusObservation>([
      ['k1', makeFiledObservation('resp-1', DIGEST_1, true)],
      ['k2', makeFiledObservation('resp-2', DIGEST_2, false)],
      [
        'k3',
        {
          draft: { status: 'absent' },
          filing: { status: 'none' },
          subjectMatch: 'none',
        },
      ],
    ]);
    const baseReader: StatusReader = async () => baseMap;
    const { fetch: wosFetch, requests } = recordingFetch(() =>
      jsonResponse({
        items: [
          {
            responseId: 'resp-1',
            responseHash: DIGEST_1,
            mappingStatus: 'mapped',
            state: 'returned',
            comments: [
              { id: 'c1', body: '  Please clarify entry 4  ' },
              { id: 'c2', body: '   ' },
            ],
          },
          {
            responseId: 'resp-2',
            responseHash: `sha256:${'f'.repeat(64)}`,
            mappingStatus: 'mapped',
            state: 'accepted',
            comments: [{ id: 'c3', body: 'Wrong digest must be ignored' }],
          },
        ],
      }),
    );

    const reader = createWosReviewDispositionStatusReader({
      baseReadSummaries: baseReader,
      wosBaseUrl: 'https://wos.example.test/',
      accessToken: 'wos-token',
      fetchImpl: wosFetch,
    });

    const result = await reader([], {
      previewScope: SCOPE_KEY,
      signal: new AbortController().signal,
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://wos.example.test/api/v1/review-dispositions/query');
    expect(requests[0]?.headers.get('x-stack-scope-key')).toBe(SCOPE_KEY);
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer wos-token');
    expect(requests[0]?.body).toEqual({
      filings: [
        { responseId: 'resp-1', responseHash: DIGEST_1 },
        { responseId: 'resp-2', responseHash: DIGEST_2 },
      ],
      includeComments: true,
    });

    const obs1 = result.get('k1');
    expect(obs1?.subjectMatch).toBe('matched');
    expect(obs1?.filing).toMatchObject({
      status: 'returned',
      review: 'available',
      comments: ['Please clarify entry 4'],
    });

    // Wrong responseHash in WOS payload does not alter base observation.
    const obs2 = result.get('k2');
    expect(obs2?.filing).toMatchObject({
      status: 'filed',
      review: 'unavailable',
      comments: [],
    });
    expect(result.get('k3')?.subjectMatch).toBe('none');
  });

  it('batches queries above 200 items cleanly', async () => {
    const entries: Array<[string, FormStatusObservation]> = [];
    for (let i = 0; i < 205; i += 1) {
      const hex = i.toString(16).padStart(64, '0');
      entries.push([`k-${i}`, makeFiledObservation(`resp-${i}`, `sha256:${hex}` as Sha256Digest)]);
    }
    const baseReader: StatusReader = async () => new Map(entries);
    const { fetch: wosFetch, requests } = recordingFetch((req) => {
      const filings = (req.body as { filings: Array<{ responseId: string; responseHash: string }> }).filings;
      return jsonResponse({
        items: filings.map((f) => ({
          responseId: f.responseId,
          responseHash: f.responseHash,
          mappingStatus: 'mapped',
          state: 'accepted',
          comments: [],
        })),
      });
    });

    const reader = createWosReviewDispositionStatusReader({
      baseReadSummaries: baseReader,
      wosBaseUrl: 'https://wos.example.test',
      scopeKey: SCOPE_KEY,
      fetchImpl: wosFetch,
      includeComments: false,
    });

    const result = await reader([], {
      previewScope: undefined,
      signal: new AbortController().signal,
    });

    expect(requests).toHaveLength(2);
    expect((requests[0]?.body as { filings: unknown[] }).filings).toHaveLength(200);
    expect((requests[1]?.body as { filings: unknown[]; includeComments: boolean }).filings).toHaveLength(5);
    expect((requests[1]?.body as { includeComments: boolean }).includeComments).toBe(false);
    expect(result.get('k-204')?.filing).toMatchObject({ status: 'accepted', review: 'available' });
  });

  it('fails closed with review=unavailable on HTTP error or malformed payload', async () => {
    const baseReader: StatusReader = async () =>
      new Map([['k1', makeFiledObservation('resp-1', DIGEST_1)]]);

    const { fetch: errFetch } = recordingFetch(() => problemResponse(503, 'Service unavailable'));
    const errorReader = createWosReviewDispositionStatusReader({
      baseReadSummaries: baseReader,
      wosBaseUrl: 'https://wos.example.test',
      scopeKey: SCOPE_KEY,
      fetchImpl: errFetch,
    });
    const failedRes = await errorReader([], {
      previewScope: SCOPE_KEY,
      signal: new AbortController().signal,
    });
    expect(failedRes.get('k1')?.filing).toMatchObject({
      status: 'filed',
      review: 'unavailable',
      comments: [],
    });

    const { fetch: badShapeFetch } = recordingFetch(() => jsonResponse({ notItems: true }));
    const malformedReader = createWosReviewDispositionStatusReader({
      baseReadSummaries: baseReader,
      wosBaseUrl: 'https://wos.example.test',
      scopeKey: SCOPE_KEY,
      fetchImpl: badShapeFetch,
    });
    const malformedRes = await malformedReader([], {
      previewScope: SCOPE_KEY,
      signal: new AbortController().signal,
    });
    expect(malformedRes.get('k1')?.filing).toMatchObject({
      status: 'filed',
      review: 'unavailable',
      comments: [],
    });
  });
});
