import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseJsonExact } from '@formspec-org/integrity-canonical';
import type { DraftKey, DraftRecord } from '@formspec-org/surface';
import type {
  FormDefinition,
  MappingDocument,
  ResponseSelectionDelivery,
  ResponseSelectionOutcome,
  Sha256Digest,
} from '@formspec-org/types';
import {
  HttpDraftPort,
  extractJsonObjectMember,
} from '../../src/adapters/http/draft-port.ts';
import {
  DraftNewerFilingRepinPanel,
  DraftVersionMismatchRecoveryPanel,
} from '../../src/app/DraftRepinPanel.tsx';
import {
  applySelectedRefillToData,
  detectNewerFilingUpdates,
  evaluatePrefillMappingCandidates,
} from '../../src/app/draft-repin.ts';
import { setFieldRefValue } from '../../src/shared/field-ref-path.ts';
import { parseScopeKey } from '../../src/shared/scope-key.ts';
import { jsonResponse, problemResponse, recordingFetch } from '../adapters/http/test-fetch.ts';

afterEach(() => {
  cleanup();
});

const SCOPE_KEY = parseScopeKey('d'.repeat(64));
const DIGEST_PRIOR_1 = `sha256:${'1'.repeat(64)}` as Sha256Digest;
const DIGEST_PRIOR_2 = `sha256:${'2'.repeat(64)}` as Sha256Digest;
const DEF_URL = 'https://example.test/forms/annual-report';

const REPIN_DEFINITION: FormDefinition = {
  $formspec: '1.0',
  status: 'active',
  url: DEF_URL,
  version: '1.0.0',
  title: 'Annual Report',
  items: [
    { key: 'baselineAmount', type: 'field', dataType: 'integer', label: 'Prior baseline amount' },
    {
      key: 'organization',
      type: 'group',
      label: 'Organization',
      children: [
        { key: 'city', type: 'field', dataType: 'string', label: 'Organization city' },
        { key: 'zip', type: 'field', dataType: 'string', label: 'Organization postal code' },
      ],
    },
    { key: 'carryoverNote', type: 'field', dataType: 'string', label: 'Carryover note' },
    { key: 'unrelatedAnswer', type: 'field', dataType: 'string', label: 'Unrelated preparer notes' },
  ],
};

const PREFILL_MAPPING: MappingDocument = {
  $formspecMapping: '1.0',
  version: '1.0.0',
  definitionRef: DEF_URL,
  definitionVersion: '1.0.0',
  direction: 'forward',
  targetSchema: { format: 'json' },
  rules: [
    { sourcePath: 'priorTotal', targetPath: 'baselineAmount', transform: 'preserve' },
    { sourcePath: 'cityName', targetPath: 'organization.city', transform: 'preserve' },
    { sourcePath: 'filingNote', targetPath: 'carryoverNote', transform: 'preserve' },
  ],
};

const DRAFT_KEY: DraftKey = {
  scope: 'main',
  definitionUrl: DEF_URL,
  subject: {
    id: 'org-1:2026',
    type: 'urn:example:org-period',
    keys: { org_id: 'org-1', period: 2026 },
  },
};

const INITIAL_PIN: ResponseSelectionDelivery = {
  value: { priorTotal: 100, cityName: 'Oldtown', filingNote: 'Old filing note' },
  records: [{ responseId: 'resp-prior-1', definitionVersion: '1.0.0', responseHash: DIGEST_PRIOR_1 }],
  valueDigest: DIGEST_PRIOR_1,
  none: false,
  pinned: true,
};

const NEWER_PIN: ResponseSelectionDelivery = {
  value: { priorTotal: 250, cityName: 'Newville', filingNote: 'Updated filing note' },
  records: [{ responseId: 'resp-prior-2', definitionVersion: '1.0.0', responseHash: DIGEST_PRIOR_2 }],
  valueDigest: DIGEST_PRIOR_2,
  none: false,
  pinned: true,
};

interface FakeDraftServerOptions {
  readonly draftId?: string;
  readonly initialVersion?: number;
  readonly initialDefinitionVersion?: string;
  readonly initialInitializedOnly?: boolean;
  readonly initialData?: Record<string, unknown>;
  readonly initialPins?: Record<string, ResponseSelectionDelivery>;
  readonly overrideRepinStatus?: number;
  readonly overrideDefinitionVersionOnRepin?: string | null;
}

function createFaithfulRepinServer(options: FakeDraftServerOptions = {}) {
  const draftId = options.draftId ?? 'draft-repin-1';
  let draftVersion = options.initialVersion ?? 2;
  let definitionVersion = options.initialDefinitionVersion ?? '1.0.0';
  let initializedOnly = options.initialInitializedOnly ?? false;
  let pins: Record<string, ResponseSelectionDelivery> = structuredClone(
    options.initialPins ?? { priorReport: INITIAL_PIN },
  );
  const initialData = options.initialData ?? {
    baselineAmount: 100,
    organization: { city: 'Oldtown', zip: '10001' },
    carryoverNote: 'Original note kept by preparer',
    unrelatedAnswer: 'Local preparer commentary',
  };
  let responseJson = JSON.stringify({
    $formspecResponse: '1.0',
    id: 'urn:uuid:77777777-7777-4777-8777-777777777777',
    definitionUrl: DEF_URL,
    definitionVersion,
    status: 'in-progress',
    authored: '2026-03-10T00:00:00Z',
    subject: DRAFT_KEY.subject,
    data: initialData,
  });
  let snapshotJson = JSON.stringify({
    definitionUrl: DEF_URL,
    definitionVersion,
    data: initialData,
  });

  const renderView = (overrideDefVer?: string | null) => {
    const defVerEntry =
      overrideDefVer === null ? '' : `"definition_version":${JSON.stringify(overrideDefVer ?? definitionVersion)},`;
    return new Response(
      `{"draft_id":${JSON.stringify(draftId)},"draft_version":${draftVersion},${defVerEntry}"is_initialization_only":${initializedOnly},"subject":${JSON.stringify(DRAFT_KEY.subject)},"canonical_response":${initializedOnly ? 'null' : responseJson},"draft_snapshot":${initializedOnly ? 'null' : snapshotJson},"selection_pins":${JSON.stringify(pins)}}`,
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const { fetch, requests } = recordingFetch((req) => {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/runtime/forms/annual-report') {
      return jsonResponse({ form_id: 'annual-report', form_version_id: 'fv-ar-1' });
    }
    if (req.method === 'POST' && path === '/runtime/forms/annual-report/drafts') {
      const body = parseJsonExact(req.bodyText ?? '{}') as { resume_existing?: boolean };
      if (body.resume_existing) {
        return renderView();
      }
      return problemResponse(404, 'not handled');
    }
    if (req.method === 'PATCH' && path === `/drafts/${draftId}`) {
      const raw = req.bodyText ?? '';
      const respSlice = extractJsonObjectMember(raw, 'canonical_response');
      const snapSlice = extractJsonObjectMember(raw, 'draft_snapshot');
      if (!respSlice || !snapSlice) return problemResponse(400, 'missing raw payload');
      draftVersion += 1;
      initializedOnly = false;
      responseJson = respSlice;
      snapshotJson = snapSlice;
      return renderView();
    }
    if (req.method === 'POST' && path === `/drafts/${draftId}/repin`) {
      if (options.overrideRepinStatus !== undefined) {
        return problemResponse(
          options.overrideRepinStatus,
          options.overrideRepinStatus === 503 ? 'service unavailable' : 'conflict',
        );
      }
      const raw = req.bodyText ?? '';
      const body = parseJsonExact(raw) as {
        expected_draft_version?: number;
        stored_definition_version?: string;
        target_definition_version?: string;
        instances?: Array<{
          instance: string;
          prior_value_digest: string;
          prior_records?: Array<{ response_id: string; response_hash?: string }>;
        }>;
        refill_fields?: string[];
        refill_values?: Record<string, unknown>;
      };
      if (body.expected_draft_version !== draftVersion) {
        return problemResponse(409, 'conflict');
      }
      for (const instReq of body.instances ?? []) {
        const currentPin = pins[instReq.instance];
        if (!currentPin || currentPin.valueDigest !== instReq.prior_value_digest) {
          return problemResponse(409, 'pin digest mismatch');
        }
        if (instReq.prior_records) {
          if (instReq.prior_records.length !== currentPin.records.length) {
            return problemResponse(409, 'prior records length mismatch');
          }
          for (let i = 0; i < currentPin.records.length; i += 1) {
            const exp = currentPin.records[i]!;
            const act = instReq.prior_records[i]!;
            if (act.response_id !== exp.responseId || (act.response_hash && act.response_hash !== exp.responseHash)) {
              return problemResponse(409, 'prior record mismatch');
            }
          }
        }
        pins = { ...pins, [instReq.instance]: structuredClone(NEWER_PIN) };
      }

      if (body.target_definition_version && options.overrideDefinitionVersionOnRepin === undefined) {
        if (body.stored_definition_version !== definitionVersion) {
          return problemResponse(409, 'stored definition version mismatch');
        }
        definitionVersion = body.target_definition_version;
      } else if (body.target_definition_version && options.overrideDefinitionVersionOnRepin) {
        definitionVersion = options.overrideDefinitionVersionOnRepin;
      }

      if (!initializedOnly) {
        const respObj = parseJsonExact(responseJson) as Record<string, unknown>;
        const snapObj = parseJsonExact(snapshotJson) as Record<string, unknown>;
        let nextRespData = ((respObj.data as Record<string, unknown>) ?? {});
        let nextSnapData = ((snapObj.data as Record<string, unknown>) ?? {});
        for (const fieldPath of body.refill_fields ?? []) {
          if (body.refill_values && Object.hasOwn(body.refill_values, fieldPath)) {
            nextRespData = setFieldRefValue(nextRespData, fieldPath, body.refill_values[fieldPath]);
            nextSnapData = setFieldRefValue(nextSnapData, fieldPath, body.refill_values[fieldPath]);
          }
        }
        respObj.data = nextRespData;
        respObj.definitionVersion = definitionVersion;
        snapObj.data = nextSnapData;
        snapObj.definitionVersion = definitionVersion;
        responseJson = JSON.stringify(respObj);
        snapshotJson = JSON.stringify(snapObj);
      }

      draftVersion += 1;
      return renderView(options.overrideDefinitionVersionOnRepin);
    }
    return problemResponse(404, 'not found');
  });

  const draftPort = new HttpDraftPort({
    baseUrl: 'https://api.example.test',
    scopeKeys: { main: SCOPE_KEY },
    accessToken: 'preparer-token',
    fetchImpl: fetch,
    resolveForm: async () => ({ formId: 'annual-report', formVersionId: 'fv-ar-1' }),
  });

  return { draftPort, requests };
}

describe('Web re-pin notice, per-field refill picker, and ADR 0175 version-mismatch recovery (fs-cvrl)', () => {
  it('detects newer filings against retained pins and computes refill candidates from real prefill MappingDocument execution', async () => {
    const outcomes = new Map<string, ResponseSelectionOutcome>([
      [
        'priorReport',
        {
          status: 'available',
          ...INITIAL_PIN,
          newer: { responseId: 'resp-prior-2', responseHash: DIGEST_PRIOR_2 },
        },
      ],
    ]);

    const updates = detectNewerFilingUpdates(
      outcomes,
      { priorReport: INITIAL_PIN },
      { priorReport: 'Prior Period Report' },
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]?.label).toBe('Prior Period Report');
    expect(updates[0]?.newer.responseId).toBe('resp-prior-2');

    const currentData = {
      baselineAmount: 100,
      organization: { city: 'Oldtown', zip: '10001' },
      carryoverNote: 'Old filing note',
      unrelatedAnswer: 'Manual note stays',
    };
    const evaluated = await evaluatePrefillMappingCandidates({
      mappingDocument: PREFILL_MAPPING,
      sourceValue: NEWER_PIN.value,
      currentData,
      definition: REPIN_DEFINITION,
      instance: 'priorReport',
    });
    expect(evaluated.status).toBe('ready');
    if (evaluated.status !== 'ready') throw new Error('expected ready mapping evaluation');

    expect(evaluated.candidates).toEqual([
      {
        fieldPath: 'baselineAmount',
        label: 'Prior baseline amount',
        currentValue: 100,
        proposedValue: 250,
        instance: 'priorReport',
      },
      {
        fieldPath: 'organization.city',
        label: 'Organization city',
        currentValue: 'Oldtown',
        proposedValue: 'Newville',
        instance: 'priorReport',
      },
      {
        fieldPath: 'carryoverNote',
        label: 'Carryover note',
        currentValue: 'Old filing note',
        proposedValue: 'Updated filing note',
        instance: 'priorReport',
      },
    ]);

    const projected = applySelectedRefillToData(
      currentData,
      evaluated.candidates,
      new Set(['baselineAmount', 'organization.city']),
    );
    expect(projected).toEqual({
      baselineAmount: 250,
      organization: { city: 'Newville', zip: '10001' },
      carryoverNote: 'Old filing note',
      unrelatedAnswer: 'Manual note stays',
    });
  });

  it('shows newer notice without auto-repinning, refills 2 of 3 selected flat+nested fields via HttpDraftPort, verifies reload, and resets selections on prop change', async () => {
    const server = createFaithfulRepinServer();
    const initialLoad = await server.draftPort.load(DRAFT_KEY, '1.0.0');
    expect(initialLoad.status).toBe('loaded');
    if (initialLoad.status !== 'loaded') throw new Error('expected loaded draft');
    const initialDraft = initialLoad.draft;
    const currentData = (parseJsonExact(initialDraft.responseJson) as { data: Record<string, unknown> }).data;

    const evaluated = await evaluatePrefillMappingCandidates({
      mappingDocument: PREFILL_MAPPING,
      sourceValue: NEWER_PIN.value,
      currentData,
      definition: REPIN_DEFINITION,
      instance: 'priorReport',
    });
    if (evaluated.status !== 'ready') throw new Error('expected mapping candidates');

    const updates = detectNewerFilingUpdates(
      new Map<string, ResponseSelectionOutcome>([
        [
          'priorReport',
          {
            status: 'available',
            ...INITIAL_PIN,
            newer: { responseId: 'resp-prior-2', responseHash: DIGEST_PRIOR_2 },
          },
        ],
      ]),
      initialDraft.pins,
      { priorReport: 'Prior Period Report' },
    );

    const onRepinned = vi.fn<(draft: DraftRecord) => void>();
    const rendered = render(
      <DraftNewerFilingRepinPanel
        draftKey={DRAFT_KEY}
        definitionVersion="1.0.0"
        draft={initialDraft}
        updates={updates}
        refillCandidates={evaluated.candidates}
        draftPort={server.draftPort}
        onRepinned={onRepinned}
      />,
    );

    // Notice renders with zero automatic re-pin calls.
    const notice = screen.getByRole('region');
    expect(notice.getAttribute('data-repin-notice')).toBe('newer');
    expect(notice.textContent).toContain('Prior Period Report');
    expect(server.requests.filter((r) => r.url.endsWith('/repin'))).toHaveLength(0);

    // Expand per-field refill picker and choose 2 of 3 fields (1 flat, 1 nested dotted path).
    fireEvent.click(screen.getByRole('button', { name: 'Review and update reference' }));
    const baselineCheckbox = screen.getByRole('checkbox', { name: /Prior baseline amount/i }) as HTMLInputElement;
    const cityCheckbox = screen.getByRole('checkbox', { name: /Organization city/i }) as HTMLInputElement;
    const noteCheckbox = screen.getByRole('checkbox', { name: /Carryover note/i }) as HTMLInputElement;
    expect(baselineCheckbox.checked).toBe(false);
    expect(cityCheckbox.checked).toBe(false);
    expect(noteCheckbox.checked).toBe(false);

    fireEvent.click(baselineCheckbox);
    fireEvent.click(cityCheckbox);
    expect(baselineCheckbox.checked).toBe(true);
    expect(cityCheckbox.checked).toBe(true);
    expect(noteCheckbox.checked).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Apply update' }));

    await waitFor(() => expect(onRepinned).toHaveBeenCalledTimes(1));
    const repinRequests = server.requests.filter((r) => r.url.endsWith('/repin'));
    expect(repinRequests).toHaveLength(1);
    expect(repinRequests[0]?.body).toEqual({
      expected_draft_version: 2,
      instances: [
        {
          instance: 'priorReport',
          prior_value_digest: DIGEST_PRIOR_1,
          prior_records: [
            { response_id: 'resp-prior-1', response_hash: DIGEST_PRIOR_1 },
          ],
        },
      ],
      refill_fields: ['baselineAmount', 'organization.city'],
      refill_values: {
        baselineAmount: 250,
        'organization.city': 'Newville',
      },
    });

    const repinnedDraft = onRepinned.mock.calls[0]![0];
    expect(repinnedDraft.revision).toBe('draft-repin-1:3');
    expect(repinnedDraft.pins.priorReport?.records[0]?.responseId).toBe('resp-prior-2');

    // Reload directly via HttpDraftPort.load and verify persisted nested + flat state.
    const reloaded = await server.draftPort.load(DRAFT_KEY, '1.0.0');
    expect(reloaded.status).toBe('loaded');
    if (reloaded.status !== 'loaded') throw new Error('expected loaded draft after repin');
    expect(reloaded.draft.revision).toBe('draft-repin-1:3');
    expect(reloaded.draft.pins.priorReport?.records[0]?.responseId).toBe('resp-prior-2');
    expect(JSON.parse(reloaded.draft.responseJson).data).toEqual({
      baselineAmount: 250,
      organization: { city: 'Newville', zip: '10001' },
      carryoverNote: 'Original note kept by preparer',
      unrelatedAnswer: 'Local preparer commentary',
    });

    // Re-render with updated revision / new candidate set and prove picker & checkboxes reset cleanly.
    rendered.rerender(
      <DraftNewerFilingRepinPanel
        draftKey={DRAFT_KEY}
        definitionVersion="1.0.0"
        draft={reloaded.draft}
        updates={updates}
        refillCandidates={evaluated.candidates}
        draftPort={server.draftPort}
        onRepinned={onRepinned}
      />,
    );
    expect(screen.queryByRole('checkbox', { name: /Prior baseline amount/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Review and update reference' }));
    expect((screen.getByRole('checkbox', { name: /Prior baseline amount/i }) as HTMLInputElement).checked).toBe(
      false,
    );
    expect((screen.getByRole('checkbox', { name: /Organization city/i }) as HTMLInputElement).checked).toBe(false);
  });

  it('preserves prior draft on 409 conflict and 503 unavailable re-pin failures and confirms via reload', async () => {
    for (const [statusCode, expectedAttr] of [
      [409, 'conflict'],
      [503, 'unavailable'],
    ] as const) {
      const server = createFaithfulRepinServer({ overrideRepinStatus: statusCode });
      const initialLoad = await server.draftPort.load(DRAFT_KEY, '1.0.0');
      if (initialLoad.status !== 'loaded') throw new Error('expected loaded draft');

      const onRepinned = vi.fn<(draft: DraftRecord) => void>();
      const updates = detectNewerFilingUpdates(
        new Map<string, ResponseSelectionOutcome>([
          [
            'priorReport',
            {
              status: 'available',
              ...INITIAL_PIN,
              newer: { responseId: 'resp-prior-2', responseHash: DIGEST_PRIOR_2 },
            },
          ],
        ]),
        initialLoad.draft.pins,
        { priorReport: 'Prior Period Report' },
      );

      render(
        <DraftNewerFilingRepinPanel
          draftKey={DRAFT_KEY}
          definitionVersion="1.0.0"
          draft={initialLoad.draft}
          updates={updates}
          refillCandidates={[
            {
              fieldPath: 'organization.city',
              label: 'Organization city',
              currentValue: 'Oldtown',
              proposedValue: 'Newville',
              instance: 'priorReport',
            },
          ]}
          draftPort={server.draftPort}
          onRepinned={onRepinned}
          defaultSelectedFields={['organization.city']}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Review and update reference' }));
      fireEvent.click(screen.getByRole('button', { name: 'Apply update' }));

      const alert = await screen.findByRole('alert');
      expect(alert.getAttribute('data-repin-error')).toBe(expectedAttr);
      expect(alert.textContent).toContain('not changed');
      expect(onRepinned).not.toHaveBeenCalled();

      // Reload from server and verify prior draft, revision, pin, and nested data stayed intact.
      const reloaded = await server.draftPort.load(DRAFT_KEY, '1.0.0');
      expect(reloaded.status).toBe('loaded');
      if (reloaded.status === 'loaded') {
        expect(reloaded.draft.revision).toBe('draft-repin-1:2');
        expect(reloaded.draft.pins.priorReport?.records[0]?.responseId).toBe('resp-prior-1');
        expect(JSON.parse(reloaded.draft.responseJson).data).toEqual({
          baselineAmount: 100,
          organization: { city: 'Oldtown', zip: '10001' },
          carryoverNote: 'Original note kept by preparer',
          unrelatedAnswer: 'Local preparer commentary',
        });
      }
      cleanup();
    }
  });

  it('executes ADR 0175 authorized Definition version-mismatch re-pin with instances, fail-closed version checks, and init-only upgrades', async () => {
    const server = createFaithfulRepinServer({
      draftId: 'draft-ver-1',
      initialVersion: 2,
      initialDefinitionVersion: '1.0.0',
    });

    const mismatchLoad = await server.draftPort.load(DRAFT_KEY, '2.0.0');
    expect(mismatchLoad.status).toBe('version-mismatch');
    if (mismatchLoad.status !== 'version-mismatch') throw new Error('expected version mismatch');

    const evaluated = await evaluatePrefillMappingCandidates({
      mappingDocument: PREFILL_MAPPING,
      sourceValue: NEWER_PIN.value,
      currentData: {
        baselineAmount: 100,
        organization: { city: 'Oldtown', zip: '10001' },
        carryoverNote: 'Original note kept by preparer',
        unrelatedAnswer: 'Local preparer commentary',
      },
      definition: REPIN_DEFINITION,
      instance: 'priorReport',
    });
    if (evaluated.status !== 'ready') throw new Error('expected mapping candidates');

    const instances = [
      {
        instance: 'priorReport',
        priorValueDigest: DIGEST_PRIOR_1,
        priorRecords: [
          { responseId: 'resp-prior-1', definitionVersion: '1.0.0', responseHash: DIGEST_PRIOR_1 },
        ],
      },
    ];

    // 1. Stale revision is rejected cleanly without mutating the draft.
    const onRecoveredFail = vi.fn();
    render(
      <DraftVersionMismatchRecoveryPanel
        draftKey={DRAFT_KEY}
        storedVersion={mismatchLoad.storedVersion}
        currentVersion="2.0.0"
        revision="draft-ver-1:1"
        draftPort={server.draftPort}
        instances={instances}
        refillCandidates={evaluated.candidates}
        onRecovered={onRecoveredFail}
      />,
    );

    const recoveryRegion = screen.getByRole('region');
    expect(recoveryRegion.getAttribute('data-recovery-kind')).toBe('version-mismatch');
    expect(recoveryRegion.textContent).toContain('1.0.0');
    expect(recoveryRegion.textContent).toContain('2.0.0');

    fireEvent.click(screen.getByRole('button', { name: 'Update draft to version 2.0.0' }));
    const errAlert = await screen.findByRole('alert');
    expect(errAlert.getAttribute('data-recovery-error')).toBe('conflict');
    expect(onRecoveredFail).not.toHaveBeenCalled();

    cleanup();

    // 2. Current revision succeeds with instances + selected flat & nested refill fields.
    const onRecoveredOk = vi.fn<(draft: DraftRecord) => void>();
    render(
      <DraftVersionMismatchRecoveryPanel
        draftKey={DRAFT_KEY}
        storedVersion="1.0.0"
        currentVersion="2.0.0"
        revision={mismatchLoad.revision}
        draftPort={server.draftPort}
        instances={instances}
        refillCandidates={evaluated.candidates}
        onRecovered={onRecoveredOk}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: /Prior baseline amount/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Organization city/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Update draft to version 2.0.0' }));

    await waitFor(() => expect(onRecoveredOk).toHaveBeenCalledTimes(1));
    const recoveredDraft = onRecoveredOk.mock.calls[0]![0];
    expect(recoveredDraft.revision).toBe('draft-ver-1:3');
    expect(recoveredDraft.pins.priorReport?.records[0]?.responseId).toBe('resp-prior-2');
    expect(JSON.parse(recoveredDraft.responseJson).definitionVersion).toBe('2.0.0');
    expect(JSON.parse(recoveredDraft.responseJson).data).toEqual({
      baselineAmount: 250,
      organization: { city: 'Newville', zip: '10001' },
      carryoverNote: 'Original note kept by preparer',
      unrelatedAnswer: 'Local preparer commentary',
    });

    const lastRequest = server.requests.at(-1)!;
    expect(lastRequest.method).toBe('POST');
    expect(new URL(lastRequest.url).pathname).toBe('/drafts/draft-ver-1/repin');
    expect(lastRequest.body).toEqual({
      expected_draft_version: 2,
      stored_definition_version: '1.0.0',
      target_definition_version: '2.0.0',
      target_form_version_id: 'fv-ar-1',
      refresh_option_snapshot: true,
      instances: [
        {
          instance: 'priorReport',
          prior_value_digest: DIGEST_PRIOR_1,
          prior_records: [
            { response_id: 'resp-prior-1', response_hash: DIGEST_PRIOR_1 },
          ],
        },
      ],
      refill_fields: ['baselineAmount', 'organization.city'],
      refill_values: {
        baselineAmount: 250,
        'organization.city': 'Newville',
      },
    });

    const reloadedV2 = await server.draftPort.load(DRAFT_KEY, '2.0.0');
    expect(reloadedV2.status).toBe('loaded');

    // 3. Fail closed if server omits or returns mismatched definition_version on repinDefinitionVersion.
    for (const badVersion of ['1.0.0', null] as const) {
      const badServer = createFaithfulRepinServer({
        draftId: 'draft-bad-ver',
        initialVersion: 2,
        initialDefinitionVersion: '1.0.0',
        overrideDefinitionVersionOnRepin: badVersion,
      });
      const result = await badServer.draftPort.repinDefinitionVersion({
        key: DRAFT_KEY,
        storedVersion: '1.0.0',
        targetDefinitionVersion: '2.0.0',
        expectedRevision: 'draft-bad-ver:2',
        instances,
      });
      expect(result.status).toBe('unavailable');
    }

    // 4. Supports initialization-only draft version upgrades cleanly.
    const initOnlyServer = createFaithfulRepinServer({
      draftId: 'draft-init-ver',
      initialVersion: 1,
      initialDefinitionVersion: '1.0.0',
      initialInitializedOnly: true,
    });
    const initLoad = await initOnlyServer.draftPort.load(DRAFT_KEY, '2.0.0');
    expect(initLoad.status).toBe('version-mismatch');
    const upgradedInit = await initOnlyServer.draftPort.repinDefinitionVersion({
      key: DRAFT_KEY,
      storedVersion: '1.0.0',
      targetDefinitionVersion: '2.0.0',
      expectedRevision: 'draft-init-ver:1',
      instances,
    });
    expect(upgradedInit.status).toBe('repinned');
    if (upgradedInit.status === 'repinned') {
      expect(upgradedInit.draft.revision).toBe('draft-init-ver:2');
      expect(JSON.parse(upgradedInit.draft.snapshotJson)).toMatchObject({
        definitionUrl: DEF_URL,
        definitionVersion: '2.0.0',
        data: {},
      });
      expect(JSON.parse(upgradedInit.draft.responseJson)).toMatchObject({
        definitionUrl: DEF_URL,
        definitionVersion: '2.0.0',
        data: {},
      });
    }
    const resumedInitV2 = await initOnlyServer.draftPort.load(DRAFT_KEY, '2.0.0');
    expect(resumedInitV2.status).toBe('initialized');
  });
});
