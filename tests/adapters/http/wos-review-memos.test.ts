import { createHash } from 'node:crypto';
import { canonicalJsonBytes } from '@formspec-org/integrity-canonical';
import { describe, expect, it } from 'vitest';
import type { FormStatusObservation, StatusReader } from '@formspec-org/surface';
import {
  HttpAdapterError,
  HttpWosReviewMemosClient,
  createWosReviewDispositionStatusReader,
  verifySubjectReviewExportDigest,
  type WosFilteredSubjectReviewExportResponse,
} from '../../../src/adapters/http/index.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';

const SCOPE_KEY = parseScopeKey('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
const HASH_A = `sha256:${'a'.repeat(64)}` as const;
const HASH_B = `sha256:${'b'.repeat(64)}` as const;

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

describe('WOS review dispositions (6 canonical states) & review memos HTTP adapters', () => {
  it('enriches all 6 canonical disposition states and fails closed on unknown values', async () => {
    const states = [
      'returned',
      'accepted',
      'accepted-with-comments',
      'best-and-final',
      'closed-without-acceptance',
      'reopened',
    ] as const;

    const baseObservations = new Map<string, FormStatusObservation>();
    states.forEach((st, idx) => {
      const hash = `sha256:${String(idx + 1).repeat(64)}` as `sha256:${string}`;
      baseObservations.set(`q-${st}`, {
        draft: { status: 'absent' },
        filing: {
          status: 'filed',
          receiptRef: `resp-${st}`,
          responseHash: hash,
          review: 'available',
          comments: [],
        },
      });
    });
    baseObservations.set('q-unknown', {
      draft: { status: 'absent' },
      filing: {
        status: 'filed',
        receiptRef: 'resp-unknown',
        responseHash: HASH_A,
        review: 'available',
        comments: [],
      },
    });

    const baseReadSummaries: StatusReader = async () => baseObservations;
    const reader = createWosReviewDispositionStatusReader({
      baseReadSummaries,
      wosBaseUrl: 'https://wos.example.test',
      scopeKey: SCOPE_KEY,
      fetchImpl: async () =>
        jsonResponse({
          items: [
            ...states.map((st, idx) => ({
              responseId: `resp-${st}`,
              responseHash: `sha256:${String(idx + 1).repeat(64)}`,
              mappingStatus: 'mapped',
              state: st,
              comments: [{ body: `Note for ${st}` }],
            })),
            {
              responseId: 'resp-unknown',
              responseHash: HASH_A,
              mappingStatus: 'mapped',
              state: 'non-canonical-state',
              comments: [{ body: 'Must not appear' }],
            },
          ],
        }),
    });

    const result = await reader([], { previewScope: undefined, signal: new AbortController().signal });
    for (const st of states) {
      const obs = result.get(`q-${st}`);
      expect(obs?.filing.status).toBe(st);
      if (obs && 'comments' in obs.filing) {
        expect(obs.filing.comments).toEqual([`Note for ${st}`]);
      }
    }
    const unknownObs = result.get('q-unknown');
    expect(unknownObs?.filing.status).toBe('filed');
  });

  it('supports multi-round findings, single-subject reopen/amendment, and verifies exportDigest offline', async () => {
    const requests: { method: string; url: string; idempotencyKey: string | null }[] = [];
    const subject = {
      id: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      type: 'urn:example:subject:org-period',
      keys: [{ key: 'org_id', dataType: 'string' as const, stringValue: 'org-beta' }],
    };

    const finding = {
      findingId: 'fnd_01',
      caseLedgerId: 'urn:wos:case_01',
      responseId: 'resp_b_1',
      responseHash: HASH_A,
      subject,
      itemPath: '/data/declaredAmount',
      status: 'open' as const,
      currentRound: 1,
      maxRounds: 3,
      createdAt: '2026-12-03T12:00:00Z',
      updatedAt: '2026-12-03T12:00:00Z',
      createdBy: 'actor:human:reviewer-1',
      entries: [
        {
          entryId: 'ent_01',
          round: 1,
          entryKind: 'action-required' as const,
          body: 'Explain variance.',
          authorRef: 'actor:human:reviewer-1',
          recordedAt: '2026-12-03T12:00:00Z',
        },
      ],
    };

    const reopen = {
      reopenId: 'reo_01',
      caseLedgerId: 'urn:wos:case_01',
      subject,
      originalResponseId: 'resp_b_1',
      originalResponseHash: HASH_A,
      outcomeUri: 'https://example.org/outcomes/reopened',
      reason: 'Reopen org-beta alone.',
      status: 'open' as const,
      reopenedAt: '2026-12-03T12:05:00Z',
      reopenedBy: 'actor:human:reviewer-1',
    };

    const exportCore = {
      caseLedgerId: 'urn:wos:case_01',
      subject,
      filings: [],
      dispositions: [],
      findings: [finding],
      reopens: [reopen],
      canonicalResponses: [],
    };
    const canonical = canonicalJsonBytes(exportCore);
    const validDigest = `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
    const validExport: WosFilteredSubjectReviewExportResponse = {
      ...exportCore,
      exportedAt: '2026-12-03T12:10:00Z',
      exportDigest: validDigest,
      siblingIsolationVerified: true,
    };

    let tamperExport = false;
    const client = new HttpWosReviewMemosClient({
      baseUrl: 'https://wos.example.test',
      scopeKey: SCOPE_KEY,
      accessToken: 'tok-reviewer',
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const method = init?.method ?? 'GET';
        const headers = new Headers(init?.headers);
        requests.push({ method, url, idempotencyKey: headers.get('idempotency-key') });

        if (method === 'POST' && url.endsWith('/review-memos/findings')) {
          return jsonResponse(finding, 201);
        }
        if (method === 'POST' && url.endsWith('/review-memos/findings/fnd_01/entries')) {
          return jsonResponse({ ...finding, currentRound: 2 }, 200);
        }
        if (method === 'POST' && url.endsWith('/review-memos/findings/fnd_01/resolve')) {
          return jsonResponse({ ...finding, status: 'after-action-recommended' }, 200);
        }
        if (method === 'POST' && url.endsWith('/subject-reopens')) {
          return jsonResponse(reopen, 201);
        }
        if (method === 'POST' && url.endsWith('/subject-reopens/reo_01/amendment')) {
          return jsonResponse({
            ...reopen,
            status: 'amended',
            amendedResponseId: 'resp_b_2',
            amendedResponseHash: HASH_B,
          });
        }
        if (method === 'POST' && url.endsWith('/review-export')) {
          return jsonResponse(
            tamperExport ? { ...validExport, exportDigest: HASH_B } : validExport,
            200,
          );
        }
        return jsonResponse({ title: 'Not Found', status: 404 }, 404);
      },
    });

    const created = await client.createReviewFinding('case_01', {
      responseId: 'resp_b_1',
      responseHash: HASH_A,
      itemPath: '/data/declaredAmount',
      body: 'Explain variance.',
    });
    expect(created.findingId).toBe('fnd_01');
    expect(requests[0]?.idempotencyKey).toBeTruthy();

    const updated = await client.appendReviewEntry('case_01', 'fnd_01', {
      entryKind: 'reviewer-follow-up',
      body: 'Follow-up round 2.',
    });
    expect(updated.currentRound).toBe(2);

    const resolved = await client.resolveReviewFinding('case_01', 'fnd_01', {
      status: 'after-action-recommended',
      body: 'Track in next cycle.',
    });
    expect(resolved.status).toBe('after-action-recommended');

    const reopened = await client.createSubjectReopen('case_01', {
      subject,
      responseId: 'resp_b_1',
      responseHash: HASH_A,
      reason: 'Reopen org-beta alone.',
    });
    expect(reopened.reopenId).toBe('reo_01');

    const amended = await client.recordSubjectAmendment('case_01', 'reo_01', {
      amendedResponseId: 'resp_b_2',
      amendedResponseHash: HASH_B,
    });
    expect(amended.status).toBe('amended');

    // Valid digest export succeeds and passes offline check.
    const exported = await client.exportSubjectReview('case_01', { subject });
    expect(exported.siblingIsolationVerified).toBe(true);
    expect(await verifySubjectReviewExportDigest(exported)).toBe(true);

    // Tampered exportDigest MUST fail closed with 409!
    tamperExport = true;
    await expect(client.exportSubjectReview('case_01', { subject })).rejects.toMatchObject({
      name: HttpAdapterError.name,
      status: 409,
    });
  });
});
