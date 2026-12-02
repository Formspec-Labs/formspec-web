import { createHash, webcrypto } from 'node:crypto';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createFormEngine, initFormspecEngine, responseSubjectId } from '@formspec-org/engine';
import { parseJsonExact } from '@formspec-org/integrity-canonical';
import {
  composeSurfaceApp,
  dereferenceBundleExport,
  matchRoute,
  routeHref,
  type BundleExport,
  type DraftKey,
} from '@formspec-org/surface';
import { BrowserSurfaceApp } from '@formspec-org/surface-react';
import type {
  FormDefinition,
  FormResponse,
  ResponseActionsDocument,
  ResponseSelectionDelivery,
  Sha256Digest,
  SurfaceDocument,
} from '@formspec-org/types';
import { publishedDefinitionDraftStore } from '../../../src/adapters/composing/published-definition-draft-store.ts';
import { createHttpAdapterCohort } from '../../../src/adapters/http/cohort.ts';
import {
  HttpDraftPort,
  HttpResponseSelector,
  extractJsonObjectMember,
} from '../../../src/adapters/http/draft-port.ts';
import { HttpDraftStore } from '../../../src/adapters/http/draft-store.ts';
import { createDefaultComposition } from '../../../src/composition/default.ts';
import { createHostedSurfaceRuntime } from '../../../src/composition/hosted-surface.ts';
import { createStubComposition } from '../../../src/composition/stub.ts';
import { resolveActiveConfig } from '../../../src/config/runtime.ts';
import { departmentAppProfile, publicPortalProfile } from '../../../src/profiles/profiles.ts';
import { canonicalJsonIdentity } from '../../../src/shared/exact-json.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';
import { jsonResponse, problemResponse, recordingFetch } from './test-fetch.ts';

const SCOPE_KEY = parseScopeKey('a'.repeat(64));
const DIGEST_SIBLING = `sha256:${'1'.repeat(64)}` as Sha256Digest;
const DIGEST_PRIOR_1 = `sha256:${'2'.repeat(64)}` as Sha256Digest;
const DIGEST_PRIOR_2 = `sha256:${'3'.repeat(64)}` as Sha256Digest;
const DIGEST_OPENING = `sha256:${'4'.repeat(64)}` as Sha256Digest;

const SIBLING_DEF_URL = 'https://example.test/forms/entity-profile';
const PRIOR_DEF_URL = 'https://example.test/forms/annual-report';
const CURRENT_DEF_URL = 'https://example.test/forms/annual-report';
const ENTRY_DEF_URL = 'https://example.test/forms/period-entry';

function reportDefinitionWithInstances(): FormDefinition {
  return {
    $formspec: '1.0',
    status: 'active',
    url: CURRENT_DEF_URL,
    version: '1.0.0',
    title: 'Annual Entity Report',
    subject: {
      type: 'urn:example:org-report',
      keys: {
        org_id: { dataType: 'string', authorizationParent: 'org' },
        period: { dataType: 'integer' },
      },
    },
    instances: {
      siblingProfile: {
        schema: {
          orgName: 'string',
          regionCode: 'string',
        },
        response: {
          definition: { url: SIBLING_DEF_URL },
          subject: [
            { key: 'org_id', op: 'eq', from: { subject: 'org_id' } },
          ],
          status: 'current',
          cardinality: 'latest',
          pin: 'none',
        },
      },
      priorReport: {
        schema: {
          priorTotal: 'integer',
        },
        response: {
          definition: { url: PRIOR_DEF_URL },
          subject: [
            { key: 'org_id', op: 'eq', from: { subject: 'org_id' } },
            { key: 'period', op: 'eq', from: { subject: 'period' }, offset: -1 },
          ],
          status: 'completed',
          cardinality: 'latest',
          pin: 'at-open',
        },
      },
    },
    items: [
      {
        key: 'displayOrg',
        type: 'field',
        dataType: 'string',
        label: 'Organization name',
      },
      {
        key: 'carriedTotal',
        type: 'field',
        dataType: 'integer',
        label: 'Prior period total',
      },
      {
        key: 'currentDelta',
        type: 'field',
        dataType: 'integer',
        label: 'Current adjustment',
      },
      {
        key: 'combinedTotal',
        type: 'field',
        dataType: 'integer',
        label: 'Combined total',
      },
    ],
    binds: [
      {
        path: 'displayOrg',
        calculate: "@instance('siblingProfile').orgName",
      },
      {
        path: 'carriedTotal',
        calculate: "@instance('priorReport').priorTotal",
      },
      {
        path: 'combinedTotal',
        calculate: '$carriedTotal + $currentDelta',
      },
    ],
  };
}

function mintedEntryDefinition(): FormDefinition {
  return {
    $formspec: '1.0',
    status: 'active',
    url: ENTRY_DEF_URL,
    version: '1.0.0',
    title: 'Period Entry',
    subject: {
      type: 'urn:example:org-entry',
      keys: {
        org_id: { dataType: 'string', authorizationParent: 'org' },
        period: { dataType: 'integer' },
        entry_id: { dataType: 'string', minted: true },
      },
    },
    items: [
      { key: 'entryLabel', type: 'field', dataType: 'string', label: 'Entry label' },
      { key: 'amount', type: 'field', dataType: 'integer', label: 'Amount' },
    ],
  };
}

describe('converged DraftPort composition, live hydration, at-open pins, and minted unit start (fs-w14h, fs-mgom, fs-0rup)', () => {
  it('wires DraftPort and ResponseSelector in default and stub compositions (fs-w14h)', async () => {
    const stub = createStubComposition();
    expect(stub.draftPort).toBeDefined();

    const stubKey = {
      formUrl: 'https://example.test/forms/stub-report',
      formVersion: '1.0.0',
      subjectRef: 'user-1',
    };
    const sampleResponse = {
      $formspecResponse: '1.0' as const,
      id: 'urn:uuid:11111111-1111-4111-8111-111111111111',
      definitionUrl: stubKey.formUrl,
      definitionVersion: '1.0.0',
      status: 'in-progress' as const,
      authored: '2026-03-01T00:00:00Z',
      data: { entryLabel: 'Draft entry' },
    };
    await stub.draftStore.save(stubKey, sampleResponse);
    await expect(stub.draftStore.load(stubKey)).resolves.toEqual(sampleResponse);

    const { fetch } = recordingFetch(() => jsonResponse({}));
    const prod = createDefaultComposition(
      {
        ...publicPortalProfile,
        scopeKey: SCOPE_KEY,
        ports: {
          ...publicPortalProfile.ports,
          definitionSource: 'reference-http',
          draftStore: 'reference-http',
          submitTransport: 'reference-http',
        },
        referenceAdapters: {
          formspecStack: { formspecServerUrl: 'https://server.example.test' },
        },
      },
      {
        initialDefinitionUrl: CURRENT_DEF_URL,
        fetchImpl: fetch,
      },
    );
    expect(prod.draftPort).toBeDefined();
    expect(prod.responseSelector).toBeDefined();
    expect(prod.grantedSpaces).toBeUndefined();

    const authProd = createDefaultComposition(
      {
        ...publicPortalProfile,
        scopeKey: SCOPE_KEY,
        ports: {
          ...publicPortalProfile.ports,
          definitionSource: 'reference-http',
          draftStore: 'reference-http',
          submitTransport: 'reference-http',
        },
        referenceAdapters: {
          formspecStack: { formspecServerUrl: 'https://server.example.test' },
        },
      },
      {
        initialDefinitionUrl: CURRENT_DEF_URL,
        identityBinding: {
          provider: stub.identityProvider,
          accessToken: async () => 'bearer-tok',
        },
        fetchImpl: fetch,
      },
    );
    expect(authProd.grantedSpaces).toBeDefined();
  });

  it('(a) hydrates sibling current + filed completed instances through FormEngine responseInstanceResolutions (fs-mgom)', async () => {
    await initFormspecEngine();
    const definition = reportDefinitionWithInstances();

    const { fetch, requests } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'POST' && path === '/responses/select') {
        const body = req.body as {
          key: string;
          kind: string;
          selection: { status: string; pin: string };
        };
        expect(body.kind).toBe('definition');
        if (body.key === 'siblingProfile') {
          expect(body.selection.status).toBe('current');
          return jsonResponse({
            status: 'available',
            value: { orgName: 'North Valley Org', regionCode: 'R-04' },
            records: [{ responseId: 'resp-sibling-draft-1', definitionVersion: '1.0.0' }],
            valueDigest: DIGEST_SIBLING,
            none: false,
            pinned: false,
          });
        }
        if (body.key === 'priorReport') {
          expect(body.selection.status).toBe('completed');
          expect(body.selection.pin).toBe('at-open');
          return jsonResponse({
            status: 'available',
            value: { priorTotal: 150 },
            records: [
              {
                responseId: 'resp-prior-2025-1',
                definitionVersion: '1.0.0',
                responseHash: DIGEST_PRIOR_1,
              },
            ],
            valueDigest: DIGEST_PRIOR_1,
            none: false,
            pinned: true,
          });
        }
      }
      return problemResponse(404, 'not found');
    });

    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://server.example.test',
      scope: 'workspace-main',
      scopeKeys: { 'workspace-main': SCOPE_KEY },
      accessToken: 'preparer-token',
      fetchImpl: fetch,
      resolveForm: () => ({ formId: 'annual-report', formVersionId: 'fv-1' }),
    });

    const draftKey: DraftKey = {
      scope: 'workspace-main',
      definitionUrl: CURRENT_DEF_URL,
      subject: {
        id: responseSubjectId('urn:example:org-report', { org_id: 'org-alpha', period: 2026 }),
        type: 'urn:example:org-report',
        keys: { org_id: 'org-alpha', period: 2026 },
      },
    };

    const { deliveries } = await runtime.resolveDefinitionInstances(definition, draftKey);
    expect(deliveries.siblingProfile?.value).toEqual({
      orgName: 'North Valley Org',
      regionCode: 'R-04',
    });
    expect(deliveries.priorReport?.pinned).toBe(true);
    expect(deliveries.priorReport?.value).toEqual({ priorTotal: 150 });
    expect(requests.every((r) => r.headers.get('x-stack-scope-key') === SCOPE_KEY)).toBe(true);
    expect(requests.every((r) => r.headers.get('authorization') === 'Bearer preparer-token')).toBe(
      true,
    );

    const engine = createFormEngine(definition, {
      responseSubject: { type: draftKey.subject!.type, keys: draftKey.subject!.keys },
      responseInstanceResolutions: deliveries,
    });
    try {
      expect(engine.hasSubjectRefusal()).toBe(false);
      engine.setValue('currentDelta', 35);
      const data = engine.getResponse({ profile: 'off' }).data;
      expect(data.displayOrg).toBe('North Valley Org');
      expect(data.carriedTotal).toBe(150);
      expect(data.combinedTotal).toBe(185);
    } finally {
      engine.dispose();
    }
  });

  it('(b) retains at-open pin after a newer filing arrives and surfaces newer metadata without mutating the pin (fs-mgom)', async () => {
    await initFormspecEngine();
    const definition = reportDefinitionWithInstances();

    let newerFiled = false;
    let storedDraft:
      | {
          draftId: string;
          version: number;
          snapshotJson: string;
          responseJson: string;
          pins: Record<string, ResponseSelectionDelivery>;
        }
      | undefined;

    const initialPriorPin: ResponseSelectionDelivery = {
      value: { priorTotal: 150 },
      records: [
        {
          responseId: 'resp-prior-2025-1',
          definitionVersion: '1.0.0',
          responseHash: DIGEST_PRIOR_1,
        },
      ],
      valueDigest: DIGEST_PRIOR_1,
      none: false,
      pinned: true,
    };

    const { fetch } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'POST' && path === '/responses/select') {
        const body = req.body as {
          key: string;
          pin?: ResponseSelectionDelivery;
        };
        if (body.key === 'siblingProfile') {
          return jsonResponse({
            status: 'available',
            value: { orgName: 'North Valley Org', regionCode: 'R-04' },
            records: [{ responseId: 'resp-sibling-draft-1', definitionVersion: '1.0.0' }],
            valueDigest: DIGEST_SIBLING,
            none: false,
            pinned: false,
          });
        }
        if (body.key === 'priorReport') {
          if (body.pin) {
            // Honor retained at-open pin even after a newer filing has arrived.
            return jsonResponse({
              status: 'available',
              ...body.pin,
              ...(newerFiled
                ? {
                    newer: {
                      responseId: 'resp-prior-2025-2',
                      responseHash: DIGEST_PRIOR_2,
                    },
                  }
                : {}),
            });
          }
          return jsonResponse({
            status: 'available',
            ...(newerFiled
              ? {
                  value: { priorTotal: 275 },
                  records: [
                    {
                      responseId: 'resp-prior-2025-2',
                      definitionVersion: '1.0.0',
                      responseHash: DIGEST_PRIOR_2,
                    },
                  ],
                  valueDigest: DIGEST_PRIOR_2,
                  none: false,
                  pinned: true,
                }
              : initialPriorPin),
          });
        }
      }

      if (req.method === 'POST' && path === '/runtime/forms/annual-report/drafts') {
        const body = req.body as {
          resume_existing: boolean;
          expected_selection_pins?: Record<string, string>;
        };
        if (body.resume_existing) {
          if (!storedDraft) return problemResponse(404, 'absent');
          return new Response(
            `{"draft_id":${JSON.stringify(storedDraft.draftId)},"draft_version":${storedDraft.version},"definition_version":"1.0.0","is_initialization_only":false,"canonical_response":${storedDraft.responseJson},"draft_snapshot":${storedDraft.snapshotJson},"selection_pins":${JSON.stringify(storedDraft.pins)}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (body.expected_selection_pins?.priorReport !== DIGEST_PRIOR_1) {
          return problemResponse(409, 'PIN_UNAVAILABLE:priorReport: mismatch');
        }
        storedDraft = {
          draftId: 'draft-annual-1',
          version: 1,
          snapshotJson: '',
          responseJson: '',
          pins: { priorReport: initialPriorPin },
        };
        return jsonResponse({
          draft_id: storedDraft.draftId,
          draft_version: 1,
          definition_version: '1.0.0',
          is_initialization_only: true,
          canonical_response: null,
          selection_pins: storedDraft.pins,
        });
      }

      if (req.method === 'PATCH' && path === '/drafts/draft-annual-1') {
        const body = req.body as {
          canonical_response: unknown;
          draft_snapshot: unknown;
          expected_draft_version: number;
        };
        if (!storedDraft || storedDraft.version !== body.expected_draft_version) {
          return problemResponse(409, 'conflict');
        }
        storedDraft.version += 1;
        const rawText = req.bodyText ?? JSON.stringify(body);
        const responseSlice = extractJsonObjectMember(rawText, 'canonical_response');
        const snapshotSlice = extractJsonObjectMember(rawText, 'draft_snapshot');
        if (!responseSlice || !snapshotSlice) {
          return problemResponse(400, 'missing raw canonical_response or draft_snapshot');
        }
        storedDraft.responseJson = responseSlice;
        storedDraft.snapshotJson = snapshotSlice;
        return jsonResponse({
          draft_id: storedDraft.draftId,
          draft_version: storedDraft.version,
          definition_version: '1.0.0',
          is_initialization_only: false,
          selection_pins: storedDraft.pins,
        });
      }

      return problemResponse(404, 'not found');
    });

    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://server.example.test',
      scope: 'workspace-main',
      scopeKeys: { 'workspace-main': SCOPE_KEY },
      fetchImpl: fetch,
      resolveForm: () => ({ formId: 'annual-report', formVersionId: 'fv-1' }),
    });

    const draftKey: DraftKey = {
      scope: 'workspace-main',
      definitionUrl: CURRENT_DEF_URL,
      subject: {
        id: responseSubjectId('urn:example:org-report', { org_id: 'org-alpha', period: 2026 }),
        type: 'urn:example:org-report',
        keys: { org_id: 'org-alpha', period: 2026 },
      },
    };

    // 1. Open and create draft while initial filing (150) is latest.
    const initialReads = await runtime.resolveDefinitionInstances(definition, draftKey);
    const created = await runtime.draftPort.save({
      key: draftKey,
      definitionVersion: '1.0.0',
      expectedRevision: null,
      creationPins: { priorReport: initialReads.deliveries.priorReport! },
      snapshotJson: JSON.stringify({
        definitionUrl: CURRENT_DEF_URL,
        definitionVersion: '1.0.0',
        data: { currentDelta: 20 },
      }),
      responseJson: JSON.stringify({
        $formspecResponse: '1.0',
        id: 'urn:uuid:22222222-2222-4222-8222-222222222222',
        definitionUrl: CURRENT_DEF_URL,
        definitionVersion: '1.0.0',
        status: 'in-progress',
        authored: '2026-03-01T00:00:00Z',
        subject: draftKey.subject,
        data: { currentDelta: 20 },
      }),
      summary: null,
    });
    expect(created.status).toBe('saved');

    // 2. A newer upstream filing (275) arrives after the draft was opened.
    newerFiled = true;

    // 3. Reload draft -> opening pin (150) is retained; selector reports `newer` without replacing pin.
    const reloaded = await runtime.draftPort.load(draftKey, '1.0.0');
    expect(reloaded.status).toBe('loaded');
    if (reloaded.status !== 'loaded') throw new Error('expected loaded draft');
    expect(reloaded.draft.pins.priorReport?.records[0]?.responseId).toBe('resp-prior-2025-1');

    const resumedReads = await runtime.resolveDefinitionInstances(
      definition,
      draftKey,
      reloaded.draft.pins,
    );
    expect(resumedReads.deliveries.priorReport?.value).toEqual({ priorTotal: 150 });
    const priorOutcome = resumedReads.outcomes.get('priorReport');
    expect(priorOutcome?.status).toBe('available');
    if (priorOutcome?.status === 'available') {
      expect(priorOutcome.records[0]?.responseId).toBe('resp-prior-2025-1');
      expect(priorOutcome.newer).toEqual({
        responseId: 'resp-prior-2025-2',
        responseHash: DIGEST_PRIOR_2,
      });
    }

    const engine = createFormEngine(definition, {
      responseSubject: { type: draftKey.subject!.type, keys: draftKey.subject!.keys },
      responseInstanceResolutions: resumedReads.deliveries,
      draftSnapshot: JSON.parse(reloaded.draft.snapshotJson),
    });
    try {
      expect(engine.hasSubjectRefusal()).toBe(false);
      const data = engine.getResponse({ profile: 'off' }).data;
      expect(data.carriedTotal).toBe(150);
      expect(data.combinedTotal).toBe(170);
    } finally {
      engine.dispose();
    }
  });

  it('(c) creates two distinct minted-key units via startUnit and resumes each by its keyed route (fs-0rup)', async () => {
    const entryDef = mintedEntryDefinition();
    const surface: SurfaceDocument = {
      $formspecSurface: '0.4',
      id: 'entries-surface',
      entry: 'entries-overview',
      title: 'Entries',
      routes: [
        {
          id: 'entries-overview',
          path: '/orgs/{org_id}/periods/{period}/entries',
          routeClass: 'intake',
          title: 'Period Entries',
          slots: [
            {
              id: 'start-entry',
              slotType: 'draft-start',
              binding: {
                routeId: 'entry-edit',
                label: 'Add period entry',
              },
            },
          ],
        },
        {
          id: 'entry-edit',
          path: '/orgs/{org_id}/periods/{period}/entries/{entry_id}',
          routeClass: 'intake',
          title: 'Edit Entry',
          slots: [
            {
              id: 'entry-form',
              slotType: 'definition-form',
              binding: {
                definitionRef: ENTRY_DEF_URL,
                subjectParams: {
                  org_id: 'org_id',
                  period: 'period',
                  entry_id: 'entry_id',
                },
              },
            },
          ],
        },
      ],
    };

    const app = composeSurfaceApp([surface]);
    const editHandle = app.routes.find((r) => r.route.id === 'entry-edit')!;
    const definitions = new Map([[ENTRY_DEF_URL, entryDef]]);
    const parentSubject = {
      type: 'urn:example:org-entry',
      keys: { org_id: 'org-alpha', period: 2026 },
    };

    // Stateful fake server implementing server-minted unit start, idempotent retry, opening pins, and keyed resume.
    let mintCounter = 0;
    const byAttempt = new Map<string, string>();
    const units = new Map<
      string,
      {
        draftId: string;
        version: number;
        subject: NonNullable<DraftKey['subject']>;
        initializedOnly: boolean;
        snapshotJson: string;
        responseJson: string;
        pins: Record<string, ResponseSelectionDelivery>;
      }
    >();
    const byDraftId = new Map<string, string>();

    const openingPin: ResponseSelectionDelivery = {
      value: { baselineCap: 500 },
      records: [
        {
          responseId: 'resp-baseline-1',
          definitionVersion: '1.0.0',
          responseHash: DIGEST_OPENING,
        },
      ],
      valueDigest: DIGEST_OPENING,
      none: false,
      pinned: true,
    };

    const { fetch } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'POST' && path === '/runtime/forms/period-entry/drafts') {
        const body = req.body as {
          resume_existing: boolean;
          subject: { type: string; keys: Record<string, string | number> };
        };
        if (body.resume_existing) {
          const entryId = String(body.subject.keys.entry_id ?? '');
          const unit = units.get(entryId);
          if (!unit) return problemResponse(404, 'absent');
          if (unit.initializedOnly) {
            return jsonResponse({
              draft_id: unit.draftId,
              draft_version: unit.version,
              definition_version: '1.0.0',
              is_initialization_only: true,
              canonical_response: null,
              subject: unit.subject,
              selection_pins: unit.pins,
            });
          }
          return new Response(
            `{"draft_id":${JSON.stringify(unit.draftId)},"draft_version":${unit.version},"definition_version":"1.0.0","is_initialization_only":false,"subject":${JSON.stringify(unit.subject)},"canonical_response":${unit.responseJson},"draft_snapshot":${unit.snapshotJson},"selection_pins":${JSON.stringify(unit.pins)}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        const attemptId = req.headers.get('idempotency-key') ?? '';
        const priorEntryId = byAttempt.get(attemptId);
        if (priorEntryId) {
          const existing = units.get(priorEntryId)!;
          return jsonResponse({
            draft_id: existing.draftId,
            draft_version: existing.version,
            definition_version: '1.0.0',
            is_initialization_only: existing.initializedOnly,
            canonical_response: null,
            subject: existing.subject,
            selection_pins: existing.pins,
          });
        }

        mintCounter += 1;
        const entryId = `entry-${mintCounter}`;
        const draftId = `draft-entry-${mintCounter}`;
        const subject: NonNullable<DraftKey['subject']> = {
          id: `org-alpha:2026:${entryId}`,
          type: body.subject.type,
          keys: { ...body.subject.keys, entry_id: entryId },
        };
        units.set(entryId, {
          draftId,
          version: 1,
          subject,
          initializedOnly: true,
          snapshotJson: '',
          responseJson: '',
          pins: { openingBaseline: openingPin },
        });
        byDraftId.set(draftId, entryId);
        byAttempt.set(attemptId, entryId);
        return jsonResponse({
          draft_id: draftId,
          draft_version: 1,
          definition_version: '1.0.0',
          is_initialization_only: true,
          canonical_response: null,
          subject,
          selection_pins: { openingBaseline: openingPin },
        });
      }

      const patchMatch = /^\/drafts\/([^/]+)$/.exec(path);
      if (req.method === 'PATCH' && patchMatch) {
        const draftId = decodeURIComponent(patchMatch[1]!);
        const entryId = byDraftId.get(draftId);
        const unit = entryId ? units.get(entryId) : undefined;
        if (!unit) return problemResponse(404, 'absent');
        const body = req.body as {
          canonical_response: unknown;
          draft_snapshot: unknown;
          expected_draft_version: number;
        };
        if (unit.version !== body.expected_draft_version) {
          return problemResponse(409, 'conflict');
        }
        unit.version += 1;
        unit.initializedOnly = false;
        const rawText = req.bodyText ?? JSON.stringify(body);
        const responseSlice = extractJsonObjectMember(rawText, 'canonical_response');
        const snapshotSlice = extractJsonObjectMember(rawText, 'draft_snapshot');
        if (!responseSlice || !snapshotSlice) {
          return problemResponse(400, 'missing raw canonical_response or draft_snapshot');
        }
        unit.responseJson = responseSlice;
        unit.snapshotJson = snapshotSlice;
        return jsonResponse({
          draft_id: unit.draftId,
          draft_version: unit.version,
          definition_version: '1.0.0',
          is_initialization_only: false,
          subject: unit.subject,
          selection_pins: unit.pins,
        });
      }

      return problemResponse(404, 'not found');
    });

    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://server.example.test',
      scope: 'workspace-main',
      scopeKeys: { 'workspace-main': SCOPE_KEY },
      fetchImpl: fetch,
      definitions,
      resolveForm: () => ({ formId: 'period-entry', formVersionId: 'fv-entry-1' }),
    });

    // 1. Start unit 1 (plus idempotent retry with same attemptId).
    const started1 = await runtime.startUnit({
      scope: 'workspace-main',
      definitionUrl: ENTRY_DEF_URL,
      definitionVersion: '1.0.0',
      subject: parentSubject,
      attemptId: 'attempt-unit-1',
    });
    const retry1 = await runtime.startUnit({
      scope: 'workspace-main',
      definitionUrl: ENTRY_DEF_URL,
      definitionVersion: '1.0.0',
      subject: parentSubject,
      attemptId: 'attempt-unit-1',
    });
    expect(started1.status).toBe('started');
    expect(retry1).toEqual(started1);

    // 2. Start distinct unit 2 with a fresh attemptId.
    const started2 = await runtime.startUnit({
      scope: 'workspace-main',
      definitionUrl: ENTRY_DEF_URL,
      definitionVersion: '1.0.0',
      subject: parentSubject,
      attemptId: 'attempt-unit-2',
    });
    expect(started2.status).toBe('started');
    if (started1.status !== 'started' || started2.status !== 'started') {
      throw new Error('expected both minted units to start');
    }

    expect(started1.subject.keys.entry_id).toBe('entry-1');
    expect(started2.subject.keys.entry_id).toBe('entry-2');
    expect(started1.subject.id).not.toBe(started2.subject.id);

    // Build and match each unit's keyed route href via Surface `routeHref` / `matchRoute`.
    const href1 = routeHref(editHandle, {
      org_id: String(started1.subject.keys.org_id),
      period: String(started1.subject.keys.period),
      entry_id: String(started1.subject.keys.entry_id),
    });
    const href2 = routeHref(editHandle, {
      org_id: String(started2.subject.keys.org_id),
      period: String(started2.subject.keys.period),
      entry_id: String(started2.subject.keys.entry_id),
    });
    expect(href1.href).toBe('/orgs/org-alpha/periods/2026/entries/entry-1');
    expect(href1.refusal).toBeUndefined();
    expect(href2.href).toBe('/orgs/org-alpha/periods/2026/entries/entry-2');
    expect(href2.refusal).toBeUndefined();
    const match1 = matchRoute(app, href1.href!);
    const match2 = matchRoute(app, href2.href!);
    expect(match1.match?.params).toEqual({ org_id: 'org-alpha', period: '2026', entry_id: 'entry-1' });
    expect(match2.match?.params).toEqual({ org_id: 'org-alpha', period: '2026', entry_id: 'entry-2' });

    // 3. Load each initialized unit (receiving opening pins) and save distinct answers.
    const key1: DraftKey = {
      scope: 'workspace-main',
      definitionUrl: ENTRY_DEF_URL,
      subject: started1.subject,
    };
    const key2: DraftKey = {
      scope: 'workspace-main',
      definitionUrl: ENTRY_DEF_URL,
      subject: started2.subject,
    };

    const init1 = await runtime.draftPort.load(key1, '1.0.0');
    const init2 = await runtime.draftPort.load(key2, '1.0.0');
    expect(init1.status).toBe('initialized');
    expect(init2.status).toBe('initialized');
    if (init1.status !== 'initialized' || init2.status !== 'initialized') {
      throw new Error('expected initialized minted drafts');
    }
    expect(init1.pins.openingBaseline?.records[0]?.responseId).toBe('resp-baseline-1');
    expect(init2.pins.openingBaseline?.records[0]?.responseId).toBe('resp-baseline-1');

    const save1 = await runtime.draftPort.save({
      key: key1,
      definitionVersion: '1.0.0',
      expectedRevision: init1.revision,
      snapshotJson: JSON.stringify({
        definitionUrl: ENTRY_DEF_URL,
        definitionVersion: '1.0.0',
        data: { entryLabel: 'First entry', amount: 120 },
      }),
      responseJson: JSON.stringify({
        $formspecResponse: '1.0',
        id: 'urn:uuid:33333333-3333-4333-8333-333333333331',
        definitionUrl: ENTRY_DEF_URL,
        definitionVersion: '1.0.0',
        status: 'in-progress',
        authored: '2026-03-01T00:00:00Z',
        subject: started1.subject,
        data: { entryLabel: 'First entry', amount: 120 },
      }),
      summary: null,
    });
    const save2 = await runtime.draftPort.save({
      key: key2,
      definitionVersion: '1.0.0',
      expectedRevision: init2.revision,
      snapshotJson: JSON.stringify({
        definitionUrl: ENTRY_DEF_URL,
        definitionVersion: '1.0.0',
        data: { entryLabel: 'Second entry', amount: 340 },
      }),
      responseJson: JSON.stringify({
        $formspecResponse: '1.0',
        id: 'urn:uuid:33333333-3333-4333-8333-333333333332',
        definitionUrl: ENTRY_DEF_URL,
        definitionVersion: '1.0.0',
        status: 'in-progress',
        authored: '2026-03-01T00:00:00Z',
        subject: started2.subject,
        data: { entryLabel: 'Second entry', amount: 340 },
      }),
      summary: null,
    });
    expect(save1.status).toBe('saved');
    expect(save2.status).toBe('saved');

    // 4. Resume each unit independently by its keyed route subject.
    const resumed1 = await runtime.draftPort.load(key1, '1.0.0');
    const resumed2 = await runtime.draftPort.load(key2, '1.0.0');
    expect(resumed1.status).toBe('loaded');
    expect(resumed2.status).toBe('loaded');
    if (resumed1.status !== 'loaded' || resumed2.status !== 'loaded') {
      throw new Error('expected loaded minted drafts');
    }
    expect(JSON.parse(resumed1.draft.responseJson).data).toEqual({
      entryLabel: 'First entry',
      amount: 120,
    });
    expect(JSON.parse(resumed2.draft.responseJson).data).toEqual({
      entryLabel: 'Second entry',
      amount: 340,
    });
    expect(resumed1.draft.pins.openingBaseline?.valueDigest).toBe(DIGEST_OPENING);
    expect(resumed2.draft.pins.openingBaseline?.valueDigest).toBe(DIGEST_OPENING);
  });

  it('preserves 18-digit decimal precision verbatim across HttpDraftPort and HttpResponseSelector', async () => {
    const rawPreciseSnapshot =
      '{"definitionUrl":"https://example.test/forms/precision","definitionVersion":"1.0.0","data":{"preciseDecimal":1.234567890123456789,"largeUnit":123456789012345678}}';
    const rawPreciseResponse =
      '{"$formspecResponse":"1.0","id":"urn:uuid:11111111-1111-4111-8111-111111111111","definitionUrl":"https://example.test/forms/precision","definitionVersion":"1.0.0","status":"in-progress","authored":"2026-01-01T00:00:00Z","data":{"preciseDecimal":1.234567890123456789,"largeUnit":123456789012345678}}';
    const rawSelectionDelivery =
      '{"status":"available","value":{"preciseDecimal":1.234567890123456789,"largeUnit":123456789012345678},"records":[{"responseId":"resp-prec-1","definitionVersion":"1.0.0"}],"valueDigest":"' +
      DIGEST_SIBLING +
      '","none":false,"pinned":false}';

    let savedResponseJson = '';
    let savedSnapshotJson = '';
    let version = 0;

    const { fetch } = recordingFetch((request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'GET' && path === '/runtime/forms/precision') {
        return jsonResponse({ form_id: 'precision', form_version_id: 'fv-prec-1' });
      }
      if (request.method === 'POST' && path === '/runtime/forms/precision/drafts') {
        const body = parseJsonExact(request.bodyText ?? '{}') as { resume_existing?: boolean };
        if (body.resume_existing) {
          if (version === 0) return problemResponse(404, 'absent');
          return new Response(
            `{"draft_id":"draft-prec-1","draft_version":${version},"definition_version":"1.0.0","is_initialization_only":false,"canonical_response":${savedResponseJson},"draft_snapshot":${savedSnapshotJson},"selection_pins":{}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        version = 1;
        return new Response(
          `{"draft_id":"draft-prec-1","draft_version":1,"definition_version":"1.0.0","is_initialization_only":true,"canonical_response":null,"draft_snapshot":null,"selection_pins":{}}`,
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (request.method === 'PATCH' && path === '/drafts/draft-prec-1') {
        const respSlice = extractJsonObjectMember(request.bodyText ?? '', 'canonical_response');
        const snapSlice = extractJsonObjectMember(request.bodyText ?? '', 'draft_snapshot');
        if (!respSlice || !snapSlice) {
          return problemResponse(400, 'missing raw payload');
        }
        version += 1;
        savedResponseJson = respSlice;
        savedSnapshotJson = snapSlice;
        return new Response(
          `{"draft_id":"draft-prec-1","draft_version":${version},"definition_version":"1.0.0","is_initialization_only":false,"canonical_response":${savedResponseJson},"draft_snapshot":${savedSnapshotJson},"selection_pins":{}}`,
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (request.method === 'POST' && path === '/responses/select') {
        return new Response(rawSelectionDelivery, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return problemResponse(404, 'not found');
    });

    const port = new HttpDraftPort({
      baseUrl: 'https://api.example.test',
      scopeKeys: { main: SCOPE_KEY },
      fetchImpl: fetch,
      resolveForm: async () => ({ formId: 'precision', formVersionId: 'fv-prec-1' }),
    });
    const selector = new HttpResponseSelector({
      baseUrl: 'https://api.example.test',
      scopeKeys: { main: SCOPE_KEY },
      fetchImpl: fetch,
    });

    const saved = await port.save({
      key: { scope: 'main', definitionUrl: 'https://example.test/forms/precision' },
      definitionVersion: '1.0.0',
      expectedRevision: null,
      snapshotJson: rawPreciseSnapshot,
      responseJson: rawPreciseResponse,
      summary: null,
    });
    expect(saved.status).toBe('saved');

    const loaded = await port.load(
      { scope: 'main', definitionUrl: 'https://example.test/forms/precision' },
      '1.0.0',
    );
    expect(loaded.status).toBe('loaded');
    if (loaded.status === 'loaded') {
      expect(loaded.draft.snapshotJson).toContain('1.234567890123456789');
      expect(loaded.draft.snapshotJson).toContain('123456789012345678');
      expect(loaded.draft.responseJson).toContain('1.234567890123456789');
      expect(loaded.draft.responseJson).toContain('123456789012345678');
    }

    const selected = await selector.select([
      {
        key: 'prec',
        kind: 'definition',
        scope: 'main',
        selection: {
          definition: { url: 'https://example.test/forms/upstream' },
          subject: [],
          status: 'completed',
          cardinality: 'latest',
          whenNone: 'empty',
          pin: 'none',
        },
      },
    ]);
    const prec = selected.get('prec');
    expect(prec?.status).toBe('available');
    if (prec?.status === 'available') {
      const canonical = canonicalJsonIdentity(prec.value) ?? '';
      expect(canonical).toContain('1.234567890123456789');
      expect(canonical).toContain('123456789012345678');
    }
  });

  it('mounts <BrowserSurfaceApp> end-to-end across <DraftStart>, <DraftDefinitionForm>, createDraftSession, and at-open pin retention', async () => {
    await initFormspecEngine();

    const baseMinted = mintedEntryDefinition();
    const orgDefUrl = 'https://example.test/forms/org-profile';
    const openingDefUrl = 'https://example.test/forms/opening-baseline';
    const definition: FormDefinition = {
      ...baseMinted,
      instances: {
        orgProfile: {
          schema: { orgLabel: 'string' },
          response: {
            definition: { url: orgDefUrl },
            subject: [{ key: 'org_id', op: 'eq', from: { subject: 'org_id' } }],
            status: 'current',
            cardinality: 'latest',
            whenNone: 'empty',
            pin: 'none',
          },
        },
        openingBaseline: {
          schema: { baselineAmount: 'integer' },
          response: {
            definition: { url: openingDefUrl },
            subject: [
              { key: 'org_id', op: 'eq', from: { subject: 'org_id' } },
              { key: 'period', op: 'eq', from: { subject: 'period' } },
            ],
            status: 'completed',
            cardinality: 'latest',
            whenNone: 'unavailable',
            pin: 'at-open',
          },
        },
      },
      items: [
        ...baseMinted.items,
        { key: 'hydratedOrg', type: 'field', dataType: 'string', label: 'Hydrated Org', readOnly: true },
        { key: 'hydratedBaseline', type: 'field', dataType: 'integer', label: 'Hydrated Baseline', readOnly: true },
      ],
      binds: [
        { path: 'hydratedOrg', calculate: "@instance('orgProfile').orgLabel" },
        { path: 'hydratedBaseline', calculate: "@instance('openingBaseline').baselineAmount" },
      ],
    };
    const orgDefinition: FormDefinition = {
      $formspec: '1.0',
      status: 'active',
      url: orgDefUrl,
      version: '1.0.0',
      title: 'Organization Profile',
      subject: { type: 'urn:example:org', keys: { org_id: { dataType: 'string' } } },
      items: [{ key: 'orgLabel', type: 'field', dataType: 'string', label: 'Org Label' }],
    };
    const openingDefinition: FormDefinition = {
      $formspec: '1.0',
      status: 'active',
      url: openingDefUrl,
      version: '1.0.0',
      title: 'Opening Baseline',
      subject: {
        type: 'urn:example:orgPeriod',
        keys: { org_id: { dataType: 'string' }, period: { dataType: 'integer' } },
      },
      items: [{ key: 'baselineAmount', type: 'field', dataType: 'integer', label: 'Baseline Amount' }],
    };

    const surfaceDoc: SurfaceDocument = {
      $formspecSurface: '0.4',
      id: 'hosted-surface',
      title: 'Hosted Workspace',
      entry: 'entries-home',
      routes: [
        {
          id: 'entries-home',
          path: '/orgs/{org_id}/periods/{period}/entries',
          title: 'Entries Home',
          params: [
            { name: 'org_id', type: 'string' },
            { name: 'period', type: 'string' },
          ],
          slots: [
            {
              id: 'start-entry',
              slotType: 'draft-start',
              binding: {
                label: 'Start New Entry',
                routeRef: 'entry-edit',
                slotRef: 'entry-form',
              },
            },
          ],
        },
        {
          id: 'entry-edit',
          path: '/orgs/{org_id}/periods/{period}/entries/{entry_id}',
          title: 'Entry Form',
          params: [
            { name: 'org_id', type: 'string' },
            { name: 'period', type: 'string' },
            { name: 'entry_id', type: 'string' },
          ],
          slots: [
            {
              id: 'entry-form',
              slotType: 'definition-form',
              binding: {
                definitionRef: definition.url,
                subjectKeys: {
                  org_id: 'org_id',
                  period: 'period',
                  entry_id: 'entry_id',
                },
              },
            },
          ],
        },
      ],
    };

    const actionsUrl = 'https://example.test/actions/entry-autosave';
    const actionsDoc: ResponseActionsDocument = {
      $formspecResponseActions: '1.0',
      version: '1.0.0',
      scope: 'response',
      targetDefinition: { url: definition.url },
      actions: [
        {
          id: 'autosave-entry',
          intent: 'autosave',
          label: { literal: 'Autosave entry' },
          validation: {
            profile: 'off',
            blocking: 'non-blocking',
            persistence: 'draft-checkpoint',
          },
          effects: [{ type: 'hostEvent', eventName: 'draft-checkpointed' }],
        },
      ],
    };

    const bundleExport: BundleExport = {
      manifest: {
        $formspecBundle: '2.4',
        id: 'https://example.test/bundles/hosted-e2e',
        title: 'Hosted E2E Bundle',
        entrySurface: 'https://example.test/surfaces/hosted',
        surfaces: [{ url: 'https://example.test/surfaces/hosted' }],
        definitions: [
          { url: definition.url, version: definition.version },
          { url: orgDefinition.url, version: orgDefinition.version },
          { url: openingDefinition.url, version: openingDefinition.version },
        ],
        responseActionDocuments: [{ url: actionsUrl, version: '1.0.0' }],
      },
      documents: {
        'https://example.test/surfaces/hosted': surfaceDoc,
        [definition.url]: definition,
        [orgDefinition.url]: orgDefinition,
        [openingDefinition.url]: openingDefinition,
        [actionsUrl]: actionsDoc,
      },
    };
    const resolvedBundle = dereferenceBundleExport(bundleExport);

    interface StoredUnit {
      draftId: string;
      version: number;
      initializedOnly: boolean;
      subject: NonNullable<DraftKey['subject']>;
      pins: Record<string, ResponseSelectionDelivery>;
      snapshotJson: string;
      responseJson: string;
    }

    const bySubjectId = new Map<string, StoredUnit>();
    const byDraftId = new Map<string, StoredUnit>();
    const attempts = new Map<string, StoredUnit>();
    let seq = 0;
    let baselineStage: 'v1' | 'v2' = 'v1';

    const { fetch } = recordingFetch(async (request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'GET' && path === '/runtime/forms/minted-entry') {
        return jsonResponse({ form_id: 'minted-entry', form_version_id: 'fv-minted-1' });
      }
      if (request.method === 'POST' && path === '/runtime/forms/minted-entry/drafts') {
        const body = request.body as {
          resume_existing?: boolean;
          subject?: { type: string; keys: Record<string, string | number> };
        };
        if (!body.subject) return problemResponse(400, 'missing subject');

        if (body.resume_existing) {
          const id = responseSubjectId(body.subject.type, body.subject.keys);
          const stored = bySubjectId.get(id);
          if (!stored) return problemResponse(404, 'absent');
          return new Response(
            `{"draft_id":${JSON.stringify(stored.draftId)},"draft_version":${stored.version},"definition_version":"1.0.0","is_initialization_only":${stored.initializedOnly},"subject":${JSON.stringify(stored.subject)},"canonical_response":${stored.initializedOnly ? 'null' : stored.responseJson},"draft_snapshot":${stored.initializedOnly ? 'null' : stored.snapshotJson},"selection_pins":${JSON.stringify(stored.pins)}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        const attemptId = request.headers.get('idempotency-key') ?? '';
        const prior = attempts.get(attemptId);
        if (prior) {
          return new Response(
            `{"draft_id":${JSON.stringify(prior.draftId)},"draft_version":${prior.version},"definition_version":"1.0.0","is_initialization_only":true,"subject":${JSON.stringify(prior.subject)},"canonical_response":null,"draft_snapshot":null,"selection_pins":${JSON.stringify(prior.pins)}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        seq += 1;
        const mintedKeys = { ...body.subject.keys, entry_id: `entry-${seq}` };
        const fullSubject = {
          id: responseSubjectId(body.subject.type, mintedKeys),
          type: body.subject.type,
          keys: mintedKeys,
        };
        const digest = baselineStage === 'v1' ? DIGEST_OPENING : DIGEST_PRIOR_2;
        const respId = baselineStage === 'v1' ? 'resp-baseline-1' : 'resp-baseline-2';
        const val = baselineStage === 'v1' ? { baselineAmount: 25 } : { baselineAmount: 99 };
        const pins: Record<string, ResponseSelectionDelivery> = {
          openingBaseline: {
            value: val,
            records: [{ responseId: respId, definitionVersion: '1.0.0', responseHash: digest }],
            valueDigest: digest,
            none: false,
            pinned: true,
          },
        };
        const created: StoredUnit = {
          draftId: `mounted-draft-${seq}`,
          version: 1,
          initializedOnly: true,
          subject: fullSubject,
          pins,
          snapshotJson: '',
          responseJson: '',
        };
        bySubjectId.set(fullSubject.id, created);
        byDraftId.set(created.draftId, created);
        attempts.set(attemptId, created);
        return new Response(
          `{"draft_id":${JSON.stringify(created.draftId)},"draft_version":1,"definition_version":"1.0.0","is_initialization_only":true,"subject":${JSON.stringify(created.subject)},"canonical_response":null,"draft_snapshot":null,"selection_pins":${JSON.stringify(created.pins)}}`,
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      const patchMatch = /^\/drafts\/([^/]+)$/.exec(path);
      if (request.method === 'PATCH' && patchMatch) {
        const draftId = decodeURIComponent(patchMatch[1]!);
        const stored = byDraftId.get(draftId);
        if (!stored) return problemResponse(404, 'absent');
        const raw = request.bodyText ?? '';
        const respSlice = extractJsonObjectMember(raw, 'canonical_response');
        const snapSlice = extractJsonObjectMember(raw, 'draft_snapshot');
        if (!respSlice || !snapSlice) return problemResponse(400, 'missing raw payload');
        stored.version += 1;
        stored.initializedOnly = false;
        stored.responseJson = respSlice;
        stored.snapshotJson = snapSlice;
        return new Response(
          `{"draft_id":${JSON.stringify(stored.draftId)},"draft_version":${stored.version},"definition_version":"1.0.0","is_initialization_only":false,"subject":${JSON.stringify(stored.subject)},"canonical_response":${stored.responseJson},"draft_snapshot":${stored.snapshotJson},"selection_pins":${JSON.stringify(stored.pins)}}`,
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (request.method === 'POST' && path === '/responses/select') {
        const req = request.body as { key: string; pin?: ResponseSelectionDelivery };
        if (req.key === 'orgProfile') {
          return jsonResponse({
            status: 'available',
            value: { orgLabel: 'Hosted Alpha Org' },
            records: [{ responseId: 'resp-org-live', definitionVersion: '1.0.0' }],
            valueDigest: DIGEST_SIBLING,
            none: false,
            pinned: false,
          });
        }
        if (req.key === 'openingBaseline') {
          const pinned = req.pin;
          if (pinned && pinned.valueDigest === DIGEST_OPENING && baselineStage === 'v2') {
            return jsonResponse({
              status: 'available',
              ...pinned,
              newer: { responseId: 'resp-baseline-2', responseHash: DIGEST_PRIOR_2 },
            });
          }
          if (pinned) {
            return jsonResponse({ status: 'available', ...pinned });
          }
          return jsonResponse({
            status: 'available',
            value: { baselineAmount: baselineStage === 'v1' ? 25 : 99 },
            records: [
              {
                responseId: baselineStage === 'v1' ? 'resp-baseline-1' : 'resp-baseline-2',
                definitionVersion: '1.0.0',
                responseHash: baselineStage === 'v1' ? DIGEST_OPENING : DIGEST_PRIOR_2,
              },
            ],
            valueDigest: baselineStage === 'v1' ? DIGEST_OPENING : DIGEST_PRIOR_2,
            none: false,
            pinned: true,
          });
        }
        return jsonResponse({ status: 'unavailable' });
      }
      return problemResponse(404, 'not found');
    });

    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      scope: 'hosted-e2e',
      defaultScopeKey: SCOPE_KEY,
      accessToken: 'preparer-token',
      fetchImpl: fetch,
      definitions: resolvedBundle.definitions,
      formIdResolver: () => 'minted-entry',
    });

    window.history.replaceState(null, '', '/orgs/org-alpha/periods/2026/entries');
    try {
      const mounted = render(
        createElement(BrowserSurfaceApp, {
          bundle: resolvedBundle,
          adapters: { ...runtime.adapters, mode: 'history' },
        }),
      );

      // 1. Click <DraftStart> button to mint entry-1 and navigate to keyed edit route.
      const startBtn = await screen.findByRole('button', { name: 'Start New Entry' });
      fireEvent.click(startBtn);

      await waitFor(() => {
        expect(window.location.pathname).toBe('/orgs/org-alpha/periods/2026/entries/entry-1');
      });

      // 2. <DraftDefinitionForm> + createDraftSession opens the unit form, hydrates sibling/baseline, and saves answers.
      const labelInput = await screen.findByLabelText(/Entry Label/i);
      fireEvent.change(labelInput, { target: { value: 'Mounted Unit One' } });
      fireEvent.blur(labelInput);

      await waitFor(
        () => {
          const entry1 = [...bySubjectId.values()].find((u) => u.subject.keys.entry_id === 'entry-1');
          expect(entry1?.initializedOnly).toBe(false);
          expect(entry1?.responseJson).toContain('Mounted Unit One');
        },
        { timeout: 3000 },
      );

      // 3. Advance upstream baseline filing to v2; navigate back and start a second minted unit.
      baselineStage = 'v2';
      mounted.unmount();
      window.history.replaceState(null, '', '/orgs/org-alpha/periods/2026/entries');

      render(
        createElement(BrowserSurfaceApp, {
          bundle: resolvedBundle,
          adapters: { ...runtime.adapters, mode: 'history' },
        }),
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Start New Entry' }));

      await waitFor(() => {
        expect(window.location.pathname).toBe('/orgs/org-alpha/periods/2026/entries/entry-2');
      });

      // 4. Reload entry-1 via DraftPort and verify its at-open pin stayed at resp-baseline-1 with newer reported.
      const unit1Subject = [...bySubjectId.values()].find((u) => u.subject.keys.entry_id === 'entry-1')!.subject;
      const reloaded1 = await runtime.draftPort.load(
        { scope: 'hosted-e2e', definitionUrl: definition.url, subject: unit1Subject },
        '1.0.0',
      );
      expect(reloaded1.status).toBe('loaded');
      if (reloaded1.status === 'loaded') {
        expect(reloaded1.draft.pins.openingBaseline?.records[0]?.responseId).toBe('resp-baseline-1');
        const resolved1 = await runtime.resolveDefinitionInstances(
          definition,
          { scope: 'hosted-e2e', definitionUrl: definition.url, subject: unit1Subject },
          reloaded1.draft.pins,
        );
        const opening1 = resolved1.outcomes.get('openingBaseline');
        expect(opening1?.status).toBe('available');
        if (opening1?.status === 'available') {
          expect(opening1.records[0]?.responseId).toBe('resp-baseline-1');
          expect(opening1.newer?.responseId).toBe('resp-baseline-2');
        }
      }
      expect(bySubjectId.size).toBe(2);
    } finally {
      cleanup();
    }
  });

  it('fails closed on mismatched pins, malformed draft views/subjects, altered start parents, and malformed HttpDraftStore 2xx saves', async () => {
    await initFormspecEngine();

    // 1. ResponseSelector & resolveDefinitionInstances fail closed when server ignores req.pin.
    const ignoredPinFetch = recordingFetch(() =>
      jsonResponse({
        status: 'available',
        value: { priorTotal: 999 },
        records: [{ responseId: 'resp-wrong', definitionVersion: '1.0.0', responseHash: DIGEST_PRIOR_2 }],
        valueDigest: DIGEST_PRIOR_2,
        none: false,
        pinned: true,
      }),
    );
    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      scope: 'main',
      defaultScopeKey: SCOPE_KEY,
      fetchImpl: ignoredPinFetch.fetch,
    });
    const selector = new HttpResponseSelector({
      baseUrl: 'https://api.example.test',
      scopeKeys: { main: SCOPE_KEY },
      fetchImpl: ignoredPinFetch.fetch,
    });
    const expectedPin: ResponseSelectionDelivery = {
      value: { priorTotal: 150 },
      records: [{ responseId: 'resp-prior-1', definitionVersion: '1.0.0', responseHash: DIGEST_PRIOR_1 }],
      valueDigest: DIGEST_PRIOR_1,
      none: false,
      pinned: true,
    };
    const selOutcomes = await selector.select([
      {
        key: 'priorReport',
        kind: 'definition',
        scope: 'main',
        selection: reportDefinitionWithInstances().instances!.priorReport.response!,
        pin: expectedPin,
      },
    ]);
    expect(selOutcomes.get('priorReport')?.status).toBe('unavailable');

    const instBundle = await runtime.resolveDefinitionInstances(
      reportDefinitionWithInstances(),
      { scope: 'main', definitionUrl: 'https://example.test/forms/annual' },
      { priorReport: expectedPin },
    );
    expect(instBundle.outcomes.get('priorReport')?.status).toBe('unavailable');
    expect(instBundle.deliveries.priorReport).toBeUndefined();

    // 2. parseDraftView fails closed on malformed selection_pins or malformed subject.
    for (const badBody of [
      '{"draft_id":"d1","draft_version":1,"definition_version":"1.0.0","is_initialization_only":true,"canonical_response":null,"draft_snapshot":null,"selection_pins":{"bad":{"pinned":true}}}',
      '{"draft_id":"d1","draft_version":1,"definition_version":"1.0.0","is_initialization_only":true,"subject":{"id":"s1","type":"t","keys":{"nested":["bad"]}},"canonical_response":null,"draft_snapshot":null,"selection_pins":{}}',
    ]) {
      const badPortFetch = recordingFetch((req) => {
        const p = new URL(req.url).pathname;
        if (p === '/runtime/forms/f1') return jsonResponse({ form_id: 'f1', form_version_id: 'fv1' });
        return new Response(badBody, { status: 200, headers: { 'content-type': 'application/json' } });
      });
      const badPort = new HttpDraftPort({
        baseUrl: 'https://api.example.test',
        scopeKeys: { main: SCOPE_KEY },
        fetchImpl: badPortFetch.fetch,
        resolveForm: async () => ({ formId: 'f1', formVersionId: 'fv1' }),
      });
      await expect(
        badPort.load({ scope: 'main', definitionUrl: 'https://example.test/f1' }, '1.0.0'),
      ).resolves.toEqual({ status: 'unavailable' });
    }

    // 3. HttpDraftPort.start fails closed when returned subject drops or alters requested parent keys.
    const alteredParentFetch = recordingFetch((req) => {
      const p = new URL(req.url).pathname;
      if (p === '/runtime/forms/mint') return jsonResponse({ form_id: 'mint', form_version_id: 'fv1' });
      const forgedKeys = { org_id: 'forged-org', period: 2026, entry_id: 'entry-1' };
      return jsonResponse({
        draft_id: 'd1',
        draft_version: 1,
        definition_version: '1.0.0',
        is_initialization_only: true,
        subject: { id: responseSubjectId('urn:example:entry', forgedKeys), type: 'urn:example:entry', keys: forgedKeys },
        canonical_response: null,
        draft_snapshot: null,
        selection_pins: {},
      });
    });
    const mintPort = new HttpDraftPort({
      baseUrl: 'https://api.example.test',
      scopeKeys: { main: SCOPE_KEY },
      fetchImpl: alteredParentFetch.fetch,
      resolveForm: async () => ({ formId: 'mint', formVersionId: 'fv1' }),
    });
    const started = await mintPort.start({
      scope: 'main',
      definitionUrl: 'https://example.test/mint',
      definitionVersion: '1.0.0',
      subject: { type: 'urn:example:entry', keys: { org_id: 'org-alpha', period: 2026 } },
      attemptId: 'att-forged',
    });
    expect(started.status).toBe('unavailable');

    // 4. HttpDraftStore fails closed on malformed 2xx save response.
    const malformedSaveFetch = recordingFetch((req) => {
      const p = new URL(req.url).pathname;
      if (p === '/runtime/forms/form-a') return jsonResponse({ form_id: 'form-a', form_version_id: 'fv1' });
      if (req.method === 'POST' && p === '/runtime/forms/form-a/drafts') {
        return jsonResponse({
          draft_id: 'draft-malformed',
          draft_version: 1,
          definition_version: '1.0.0',
          is_initialization_only: true,
          canonical_response: null,
          draft_snapshot: null,
          selection_pins: {},
        });
      }
      // Malformed 200 PATCH (draft_version: 0, missing valid draft_id)
      return jsonResponse({ draft_id: '', draft_version: 0 });
    });
    const malformedStore = new HttpDraftStore({
      baseUrl: 'https://api.example.test',
      scopeKey: SCOPE_KEY,
      fetchImpl: malformedSaveFetch.fetch,
      formIdResolver: () => 'form-a',
    });
    const sampleResp: FormResponse = {
      $formspecResponse: '1.0',
      id: 'urn:uuid:22222222-2222-4222-8222-222222222222',
      definitionUrl: 'https://example.test/forms/form-a',
      definitionVersion: '1.0.0',
      status: 'in-progress',
      authored: '2026-01-01T00:00:00Z',
      data: { answer: 'ok' },
    };
    await expect(
      malformedStore.save(
        { formUrl: 'https://example.test/forms/form-a', formVersion: '1.0.0' },
        sampleResp,
      ),
    ).rejects.toThrow();
  });

  it('invokes anonymous createDefaultComposition, packageUrl preview composition, cohort, and publishedDefinitionDraftStore forwarding', async () => {
    const nativeCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    try {
      // 1. Anonymous createDefaultComposition calls draftPort and responseSelector using anonymous session bearer.
      const anonRequests: Array<{ method: string; path: string; auth: string | null }> = [];
      const { fetch: anonFetch } = recordingFetch((req) => {
        const path = new URL(req.url).pathname;
        anonRequests.push({ method: req.method, path, auth: req.headers.get('authorization') });
        if (req.method === 'POST' && path === '/runtime/forms/anon-form/sessions/anonymous') {
          return jsonResponse({
            session_id: 'sess-anon-1',
            session_token: 'tok-anon-xyz',
            subject_ref: 'anon:sub-1',
            form_id: 'anon-form',
            expires_at: new Date(Date.now() + 3600_000).toISOString(),
          });
        }
        if (req.method === 'GET' && path === '/runtime/forms/anon-form') {
          return jsonResponse({ form_id: 'anon-form', form_version_id: 'fv-anon-1' });
        }
        if (req.method === 'POST' && path === '/runtime/forms/anon-form/drafts') {
          return problemResponse(404, 'absent');
        }
        if (req.method === 'POST' && path === '/responses/select') {
          return jsonResponse({
            status: 'available',
            value: { ok: true },
            records: [{ responseId: 'r-anon-1', definitionVersion: '1.0.0' }],
            valueDigest: DIGEST_SIBLING,
            none: false,
            pinned: false,
          });
        }
        return problemResponse(404, 'not found');
      });

      const anonConfig = resolveActiveConfig(publicPortalProfile, {
        formspecServerUrl: 'https://api.example.test',
        scopeKey: SCOPE_KEY,
      });
      const anonComp = createDefaultComposition(anonConfig, {
        initialDefinitionUrl: 'https://example.test/forms/anon-form',
        fetchImpl: anonFetch,
      });
      expect(anonComp.grantedSpaces).toBeUndefined();
      await expect(
        anonComp.draftPort!.load(
          { scope: 'anon', definitionUrl: 'https://example.test/forms/anon-form' },
          '1.0.0',
        ),
      ).resolves.toEqual({ status: 'absent' });
      await expect(
        anonComp.responseSelector!.select([
          {
            key: 'sel',
            kind: 'definition',
            scope: 'anon',
            selection: {
              definition: { url: 'https://example.test/forms/up' },
              subject: [],
              status: 'completed',
              cardinality: 'latest',
              whenNone: 'unavailable',
              pin: 'none',
            },
          },
        ]),
      ).resolves.toSatisfy(
        (outcomes: ReadonlyMap<string, { status: string }>) =>
          outcomes.get('sel')?.status === 'available',
      );
      expect(anonRequests.some((r) => r.path.endsWith('/sessions/anonymous'))).toBe(true);
      expect(anonRequests.some((r) => r.path === '/responses/select' && r.auth === 'Bearer tok-anon-xyz')).toBe(
        true,
      );

      // 2. packageUrl composition exposes draftPort, responseSelector, and grantedSpaces.
      const pkgDef: FormDefinition = {
        $formspec: '1.0',
        status: 'active',
        url: 'https://example.test/forms/pkg-form',
        version: '1.0.0',
        title: 'Package Form',
        items: [{ key: 'fieldA', type: 'field', dataType: 'string', label: 'Field A' }],
      };
      const pkgDefText = JSON.stringify(pkgDef);
      const pkgSha = createHash('sha256').update(pkgDefText).digest('hex');
      const { fetch: pkgFetch } = recordingFetch((req) => {
        const path = new URL(req.url).pathname;
        if (path.endsWith('/package.json')) {
          return jsonResponse({ files: { definition: { path: 'definition.json', sha256: pkgSha } } });
        }
        if (path.endsWith('/definition.json')) {
          return new Response(pkgDefText, { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return jsonResponse({ ok: true });
      });
      const pkgComp = createDefaultComposition(
        resolveActiveConfig(departmentAppProfile, {
          formspecServerUrl: 'https://api.example.test',
          scopeKey: SCOPE_KEY,
        }),
        {
          initialDefinitionUrl: pkgDef.url,
          packageUrl: '/package.json',
          identityBinding: {
            provider: {
              async discover() {
                return [];
              },
              async authenticate() {
                throw new Error('unused');
              },
              async revoke() {},
              subscribe() {
                return () => {};
              },
            },
            accessToken: async () => 'oidc-pkg-token',
            browserAuthSession: {
              async begin() {},
              async completeCallback() {
                throw new Error('unused');
              },
              async completeSilentCallback() {},
              async getSession() {
                return null;
              },
              async renew() {
                throw new Error('unused');
              },
              async logout() {},
              async completeLogoutCallback() {},
              async accessToken() {
                return 'oidc-pkg-token';
              },
              subscribe() {
                return () => {};
              },
              dispose() {},
            },
          },
          fetchImpl: pkgFetch,
        },
      );
      expect(pkgComp.draftPort).toBeDefined();
      expect(pkgComp.responseSelector).toBeDefined();
      expect(pkgComp.grantedSpaces).toBeDefined();

      // 3. cohort + publishedDefinitionDraftStore forward repinDraft, readDraftProgress, and full DraftSaveOptions with bound `this`.
      const forwardedCalls: Array<{ method: string; path: string; body: unknown }> = [];
      let cohortVersion = 1;
      let cohortDraftJson = JSON.stringify({
        $formspecResponse: '1.0',
        id: 'urn:uuid:33333333-3333-4333-8333-333333333333',
        definitionUrl: pkgDef.url,
        definitionVersion: pkgDef.version,
        status: 'in-progress',
        authored: '2026-01-01T00:00:00Z',
        data: { fieldA: 'init' },
      });
      let cohortSnapshotJson = JSON.stringify({
        definitionUrl: pkgDef.url,
        definitionVersion: pkgDef.version,
        data: { fieldA: 'init' },
      });
      const { fetch: cohortFetch } = recordingFetch((req) => {
        const path = new URL(req.url).pathname;
        forwardedCalls.push({ method: req.method, path, body: req.body });
        if (req.method === 'GET' && path === '/runtime/forms/pkg-form') {
          return jsonResponse({
            form_id: 'pkg-form',
            form_version_id: 'fv-pkg-1',
            definition_url: pkgDef.url,
            definition_version: pkgDef.version,
          });
        }
        if (req.method === 'POST' && path === '/runtime/forms/pkg-form/drafts') {
          return new Response(
            `{"draft_id":"cohort-draft-1","draft_version":${cohortVersion},"form_version_id":"fv-pkg-1","definition_version":"1.0.0","subject_ref":"user:1","status":"in_progress","is_initialization_only":true,"draft_state":{},"canonical_response":null,"draft_snapshot":null,"selection_pins":{}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (req.method === 'PATCH' && path === '/drafts/cohort-draft-1') {
          cohortVersion += 1;
          cohortDraftJson = extractJsonObjectMember(req.bodyText ?? '', 'canonical_response') ?? cohortDraftJson;
          cohortSnapshotJson = extractJsonObjectMember(req.bodyText ?? '', 'draft_snapshot') ?? cohortSnapshotJson;
          const draftStateSlice = extractJsonObjectMember(req.bodyText ?? '', 'draft_state') ?? '{"fieldA":"init"}';
          return new Response(
            `{"draft_id":"cohort-draft-1","draft_version":${cohortVersion},"form_version_id":"fv-pkg-1","definition_version":"1.0.0","subject_ref":"user:1","status":"in_progress","is_initialization_only":false,"draft_state":${draftStateSlice},"canonical_response":${cohortDraftJson},"draft_snapshot":${cohortSnapshotJson},"selection_pins":{"prior":{"value":{"fieldA":"new"},"records":[{"responseId":"r-new","definitionVersion":"1.0.0"}],"valueDigest":"${DIGEST_PRIOR_2}","none":false,"pinned":true}}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (req.method === 'POST' && path === '/drafts/cohort-draft-1/repin') {
          cohortVersion += 1;
          const repinnedResp = JSON.parse(cohortDraftJson) as FormResponse;
          repinnedResp.data = { fieldA: 'updated' };
          cohortDraftJson = JSON.stringify(repinnedResp);
          return new Response(
            `{"draft_id":"cohort-draft-1","draft_version":${cohortVersion},"form_version_id":"fv-pkg-1","definition_version":"1.0.0","subject_ref":"user:1","status":"in_progress","is_initialization_only":false,"draft_state":{"fieldA":"updated"},"canonical_response":${cohortDraftJson},"draft_snapshot":${cohortSnapshotJson},"selection_pins":{"prior":{"value":{"fieldA":"new"},"records":[{"responseId":"r-new","definitionVersion":"1.0.0"}],"valueDigest":"${DIGEST_PRIOR_2}","none":false,"pinned":true}}}`,
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (req.method === 'POST' && path === '/drafts/progress') {
          return jsonResponse({
            results: { q1: { status: 'absent' } },
            filings: { q1: { status: 'none' } },
          });
        }
        return problemResponse(404, 'not found');
      });

      const cohort = createHttpAdapterCohort({
        baseUrl: 'https://api.example.test',
        scopeKey: SCOPE_KEY,
        accessToken: () => 'cohort-token',
        fetchImpl: cohortFetch,
        formIdResolver: () => 'pkg-form',
      });
      const publishedStore = publishedDefinitionDraftStore(
        cohort.draftStore,
        async () => pkgDef,
        async () => pkgDef,
      );

      let guardCalls = 0;
      const guardContext = {
        marker: 'bound-ok',
        assertBeforeDispatch(this: { marker: string }) {
          if (this.marker !== 'bound-ok') throw new Error('lost this binding');
          guardCalls += 1;
        },
      };
      const draftKey = { formUrl: pkgDef.url, formVersion: pkgDef.version, subjectRef: 'user:1' };
      await publishedStore.initializeDraft!(draftKey);
      await publishedStore.save(
        draftKey,
        JSON.parse(cohortDraftJson) as FormResponse,
        {
          draftSnapshot: { extra: 'kept' },
          progressSummary: {
            sections: [{ id: 's1', fields: ['fieldA'] }],
            progress: {
              status: 'current',
              form: { total: 1, filled: 1, toFix: 0, toCheck: 0, ready: true },
              sections: { s1: { total: 1, filled: 1, toFix: 0, toCheck: 0 } },
            },
          },
          draftFence: { revision: 1 },
          assertBeforeDispatch: guardContext.assertBeforeDispatch.bind(guardContext),
        },
      );
      const patchCall = forwardedCalls.find((c) => c.method === 'PATCH');
      expect((patchCall?.body as Record<string, unknown>)?.draft_snapshot).toEqual({ extra: 'kept' });
      expect((patchCall?.body as Record<string, unknown>)?.progress_summary).toBeDefined();
      expect((patchCall?.body as Record<string, unknown>)?.draftFence).toEqual({ revision: 1 });
      // Also verify publishedDefinitionDraftStore binds `options.assertBeforeDispatch` when passed un-prebound:
      const directOptions = {
        marker: 'bound-direct',
        assertBeforeDispatch(this: { marker: string }) {
          if (this.marker !== 'bound-direct') throw new Error('publishedDefinitionDraftStore broke this');
          guardCalls += 1;
        },
        expectedDraftVersion: cohortVersion,
        instances: [{ instance: 'prior', priorValueDigest: DIGEST_PRIOR_1 }],
        refillFields: ['fieldA'],
        refillValues: { fieldA: 'updated' },
      };
      const repinned = await publishedStore.repinDraft!(draftKey, directOptions);
      expect(repinned.draftVersion).toBe(3);
      expect(guardCalls).toBe(2);

      const readProgressSpy = vi.spyOn(cohort.draftStore, 'readDraftProgress');
      const progressQueries = [
        {
          key: 'q1',
          definitionUrl: pkgDef.url,
          definitionVersion: pkgDef.version,
          sections: [{ id: 's1', fields: ['fieldA'] }],
        },
      ];
      const progress = await publishedStore.readDraftProgress!(progressQueries, draftKey);
      expect(readProgressSpy).toHaveBeenCalledWith(progressQueries, draftKey);
      expect(progress).toHaveProperty('q1');

      // 4. Unmapped non-hex scope fails closed on HttpDraftPort and createDefaultComposition when scopeKeys is configured.
      const unmappedFetch = recordingFetch(() => {
        throw new Error('unmapped scope must fail closed before fetch');
      });
      const scopedPort = new HttpDraftPort({
        baseUrl: 'https://api.example.test',
        scopeKeys: { 'space-a': SCOPE_KEY },
        defaultScopeKey: SCOPE_KEY,
        fetchImpl: unmappedFetch.fetch,
        resolveForm: async () => ({ formId: 'pkg-form', formVersionId: 'fv-pkg-1' }),
      });
      await expect(
        scopedPort.load(
          { scope: 'unknown-scope', definitionUrl: pkgDef.url },
          pkgDef.version,
        ),
      ).resolves.toEqual({ status: 'unavailable' });
      expect(unmappedFetch.requests).toHaveLength(0);

      const scopedComp = createDefaultComposition(anonConfig, {
        initialDefinitionUrl: pkgDef.url,
        scopeKeys: { 'space-a': SCOPE_KEY },
        fetchImpl: unmappedFetch.fetch,
      });
      await expect(
        scopedComp.draftPort!.load(
          { scope: 'unknown-scope', definitionUrl: pkgDef.url },
          pkgDef.version,
        ),
      ).resolves.toEqual({ status: 'unavailable' });
      expect(unmappedFetch.requests).toHaveLength(0);

      // 5. HttpDraftPort.save refuses non-advancing draft_version on initial save (`expectedRevision: null`).
      const nonAdvancingFetch = recordingFetch((req) => {
        const p = new URL(req.url).pathname;
        if (p === '/runtime/forms/pkg-form') return jsonResponse({ form_id: 'pkg-form', form_version_id: 'fv1' });
        if (req.method === 'POST' && p === '/runtime/forms/pkg-form/drafts') {
          return jsonResponse({
            draft_id: 'draft-non-advancing',
            draft_version: 1,
            definition_version: '1.0.0',
            is_initialization_only: true,
            canonical_response: null,
            draft_snapshot: null,
            selection_pins: {},
          });
        }
        // Returns non-advancing draft_version: 1 on PATCH
        return new Response(
          `{"draft_id":"draft-non-advancing","draft_version":1,"definition_version":"1.0.0","is_initialization_only":false,"canonical_response":${cohortDraftJson},"draft_snapshot":${cohortSnapshotJson},"selection_pins":{}}`,
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      });
      const nonAdvancingPort = new HttpDraftPort({
        baseUrl: 'https://api.example.test',
        scopeKeys: { main: SCOPE_KEY },
        fetchImpl: nonAdvancingFetch.fetch,
        resolveForm: async () => ({ formId: 'pkg-form', formVersionId: 'fv1' }),
      });
      await expect(
        nonAdvancingPort.save({
          key: { scope: 'main', definitionUrl: pkgDef.url },
          definitionVersion: '1.0.0',
          snapshotJson: cohortSnapshotJson,
          responseJson: cohortDraftJson,
          summary: null,
          expectedRevision: null,
        }),
      ).resolves.toEqual({ status: 'unavailable' });
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: nativeCrypto, configurable: true });
    }
  });

  it('fails closed in createHostedSurfaceRuntime default resolver when an unmapped scope lacks pinnedScope', async () => {
    const { fetch, requests } = recordingFetch(() => problemResponse(404, 'not found'));
    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://server.example.test',
      scope: 'space-a',
      scopeKeys: { 'space-a': SCOPE_KEY },
      fetchImpl: fetch,
    });

    await expect(
      runtime.draftPort.load({ scope: 'unmapped', definitionUrl: CURRENT_DEF_URL }, '1.0.0'),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(requests).toHaveLength(0);

    await expect(
      runtime.draftPort.load({ scope: 'space-a', definitionUrl: CURRENT_DEF_URL }, '1.0.0'),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0]!.url).pathname).toBe('/runtime/forms/annual-report');
    expect(requests[0]!.headers.get('x-stack-scope-key')).toBe(SCOPE_KEY);
  });
});
