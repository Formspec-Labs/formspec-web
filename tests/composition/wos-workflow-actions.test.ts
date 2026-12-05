import { describe, expect, it } from 'vitest';
import { normalizeWidgetActionResult } from '@formspec-org/surface-react';
import type { DataSourcesDocument, ResponseActionsDocument } from '@formspec-org/types';
import {
  createMemoryWosReviewMemosClient,
  verifySubjectReviewExportDigest,
} from '../../src/adapters/http/wos-review-memos.ts';
import { createHostedSurfaceRuntime } from '../../src/composition/hosted-surface.ts';
import { createWosWorkflowActionExecutor } from '../../src/composition/wos-workflow-actions.ts';
import { jsonResponse, recordingFetch } from '../adapters/http/test-fetch.ts';

const SCOPE = 'a'.repeat(64);
const HASH_A = `sha256:${'a'.repeat(64)}`;
const SUBJ_A = {
  id: '1'.repeat(64),
  type: 'urn:example:subject:unit',
  keys: [{ key: 'unit', dataType: 'string' as const, stringValue: 'UNIT-1' }],
};
const SUBJ_B = {
  id: '2'.repeat(64),
  type: 'urn:example:subject:unit',
  keys: [{ key: 'unit', dataType: 'string' as const, stringValue: 'UNIT-2' }],
};

const ACTIONS_DOC = {
  $formspecResponseActions: '1.0',
  version: '1.0.0',
  scope: 'app',
  actions: [
    {
      id: 'return-filing',
      intent: 'review',
      label: { literal: 'Return' },
      validation: { profile: 'off', blocking: 'non-blocking', persistence: 'none' },
      effects: [{ type: 'hostEvent', eventName: 'workflow.return' }],
    },
    {
      id: 'reopen-filing',
      intent: 'review',
      label: { literal: 'Reopen' },
      validation: { profile: 'off', blocking: 'non-blocking', persistence: 'none' },
      effects: [{ type: 'hostEvent', eventName: 'workflow.reopen' }],
    },
    {
      id: 'export-filing',
      intent: 'review',
      label: { literal: 'Export' },
      validation: { profile: 'off', blocking: 'non-blocking', persistence: 'none' },
      effects: [{ type: 'hostEvent', eventName: 'workflow.export' }],
    },
  ],
} as unknown as ResponseActionsDocument;

const SOURCE_META = {
  route: { surfaceId: 'main', routeId: 'review', routeClass: 'intake', params: {} },
  slotId: 'queue',
  moduleId: 'x-workflows',
  widgetName: 'ReviewQueue',
  outputName: 'primary',
} as const;

describe('WOS review memos memory client, workflow executor, and hosted runtime auto-wiring', () => {
  it('executes return, isolated single-subject reopen, locked disposition refusal, and verified export', async () => {
    const reviewMemos = createMemoryWosReviewMemosClient([
      {
        caseId: 'case-1',
        caseLedgerId: 'urn:wos:case-1',
        parentResponseId: 'resp-parent',
        parentResponseHash: HASH_A,
        subjectFilings: {
          [SUBJ_A.id]: {
            filings: [
              {
                responseId: 'resp-a',
                responseHash: HASH_A,
                definitionUrl: 'urn:example:form',
                definitionVersion: '1.0.0',
                acceptedAt: '2026-10-01T00:00:00Z',
              },
            ],
            dispositions: [
              {
                responseId: 'resp-a',
                responseHash: HASH_A,
                state: 'accepted',
                mappingStatus: 'mapped',
                outcomeUri: 'urn:wos:outcome:accepted',
                sourceKind: 'decision-record' as const,
                decidedAt: '2026-10-02T00:00:00Z',
                comments: [],
              },
            ],
          },
          [SUBJ_B.id]: {
            filings: [],
            dispositions: [
              {
                responseId: 'resp-b',
                responseHash: HASH_A,
                state: 'accepted',
                mappingStatus: 'mapped',
                outcomeUri: 'urn:wos:outcome:accepted',
                sourceKind: 'decision-record' as const,
                decidedAt: '2026-10-02T00:00:00Z',
                comments: [],
              },
            ],
          },
        },
      },
    ]);

    const runtime = createWosWorkflowActionExecutor({
      reviewMemos,
      defaultCaseId: 'case-1',
    });

    const returned = normalizeWidgetActionResult(await runtime.widgetActionExecutor({
      document: ACTIONS_DOC,
      actionRef: 'return-filing',
      invocationId: 'inv-1',
      source: SOURCE_META,
      input: {
        responseId: 'resp-a',
        responseHash: HASH_A,
        subject: SUBJ_A,
        comment: 'Clarify budget line',
      },
    }));
    expect(returned.status).toBe('completed');
    expect(returned.detail).toMatchObject({ findingId: 'finding-1' });

    const reopened = normalizeWidgetActionResult(await runtime.widgetActionExecutor({
      document: ACTIONS_DOC,
      actionRef: 'reopen-filing',
      invocationId: 'inv-2',
      source: SOURCE_META,
      input: {
        responseId: 'resp-a',
        responseHash: HASH_A,
        subject: SUBJ_A,
        reason: 'Unit 1 amendment needed',
      },
    }));
    expect(reopened.status).toBe('completed');
    expect(reopened.detail).toMatchObject({ reopenId: 'reopen-3' });

    const exported = normalizeWidgetActionResult(await runtime.widgetActionExecutor({
      document: ACTIONS_DOC,
      actionRef: 'export-filing',
      invocationId: 'inv-3',
      source: SOURCE_META,
      input: {
        subject: SUBJ_A,
        format: 'json',
      },
    }));
    expect(exported.status).toBe('completed');
    expect(exported.detail).toMatchObject({ siblingIsolationVerified: true });
    const exportPayload = runtime.getLastExport();
    expect(exportPayload).toBeDefined();
    expect(await verifySubjectReviewExportDigest(exportPayload!)).toBe(true);

    // Sibling B remains untouched
    const exportB = await reviewMemos.exportSubjectReview('case-1', { subject: SUBJ_B });
    expect(exportB.dispositions[0]?.state).toBe('accepted');
    expect(exportB.reopens).toHaveLength(0);

    // Locked disposition refuses return
    const locked = normalizeWidgetActionResult(await runtime.widgetActionExecutor({
      document: ACTIONS_DOC,
      actionRef: 'return-filing',
      invocationId: 'inv-4',
      source: SOURCE_META,
      input: {
        responseId: 'resp-a',
        currentStatus: 'best-and-final',
        comment: 'Too late',
      },
    }));
    expect(locked.status).toBe('failed');
  });

  it('auto-wires reviewMemos, default widgetActionExecutor, and host:workflow-actor on createHostedSurfaceRuntime', async () => {
    const { fetch } = recordingFetch(() => jsonResponse({ detail: 'unexpected' }, 500));
    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://source.example.test',
      wosBaseUrl: 'https://wos.example.test',
      scope: SCOPE,
      author: { id: 'actor:human:reviewer-1', name: 'Pat Reviewer', role: 'reviewer' },
      fetchImpl: fetch,
    });

    expect(runtime.reviewMemos).toBeDefined();
    expect(runtime.adapters.widgetActionExecutor).toBeTypeOf('function');

    const catalog: DataSourcesDocument = {
      $formspecDataSources: '1.0',
      id: 'https://example.test/data/workflow',
      version: '1.0.0',
      sources: [
        {
          id: 'host:workflow-actor',
          kind: 'host-state',
          owner: 'host',
          scope: 'session',
          availability: { level: 'app' },
          runtime: {
            delivery: 'snapshot',
            cache: { mode: 'none' },
            authorizationBoundary: 'host',
            failureMode: 'block-render',
            provenance: { kind: 'host-state', source: 'session' },
          },
        },
      ],
    };

    const actorResult = await runtime.adapters.dataSourceLoader!({
      descriptor: {
        catalogRef: catalog.id,
        sourceRef: 'host:workflow-actor',
        catalog,
        source: catalog.sources[0]!,
      },
      context: {
        surfaceId: 'main',
        routeId: 'review',
        slotId: 'queue',
        params: {},
      },
    });
    expect(actorResult).toMatchObject({
      status: 'loaded',
      sourceRef: 'host:workflow-actor',
      value: {
        id: 'actor:human:reviewer-1',
        displayName: 'Pat Reviewer',
        role: 'reviewer',
      },
    });
  });
});
