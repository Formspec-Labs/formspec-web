import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveResponseAction } from '@formspec-org/engine';
import {
  SURFACE_EXPERIENCE_UNIT_CODES,
  produceBundleExportAppGraphValidationReport,
} from '@formspec-org/app-graph';
import {
  dereferenceBundleExport,
  type BundleExport,
  type DataSourceLoader,
} from '@formspec-org/surface';
import {
  WORKFLOW_WIDGET_SHAPES,
  type SurfaceWidgetActionExecutor,
} from '@formspec-org/surface-react';
import type {
  DataSourcesDocument,
  ExperienceDocument,
  RegistryDocument,
  ResponseActionsDocument,
  SurfaceDocument,
} from '@formspec-org/types';
import { HostedSurfaceApp } from '../../src/app/HostedSurfaceApp.tsx';
import { createHostedSurfaceRuntime } from '../../src/composition/hosted-surface.ts';
import { jsonResponse, recordingFetch } from '../adapters/http/test-fetch.ts';

const SCOPE = 'b'.repeat(64);
const SURFACE_URL = 'https://example.test/surfaces/workflow-ops';
const EXPERIENCE_URL = 'https://example.test/experiences/workflow-ops';
const ACTIONS_URL = 'https://example.test/actions/workflow-ops';
const DATA_SOURCES_URL = 'https://example.test/data-sources/workflow-ops';
const REGISTRY_URL = 'https://example.test/registries/workflow-ops';

function workflowRegistry(): RegistryDocument {
  return {
    $formspecRegistry: '1.1',
    publisher: { name: 'Platform', url: 'https://example.test' },
    published: '2026-10-07T12:00:00Z',
    entries: [
      {
        name: 'x-workflows',
        category: 'module',
        version: '0.1.0',
        status: 'stable',
        description: 'Domain-neutral workflow widgets.',
        compatibility: { formspecVersion: '>=1.0.0 <2.0.0' },
        contributes: [
          'x-review-queue',
          'x-designation-confirmation',
          'x-entity-closure-guard',
          'x-authorized-export',
        ],
      },
      ...WORKFLOW_WIDGET_SHAPES.map((shape) => ({
        name: `x-${shape.widgetName.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`,
        category: 'widget' as const,
        version: '0.1.0',
        status: 'stable' as const,
        description: `Standard workflow widget ${shape.widgetName}.`,
        compatibility: { formspecVersion: '>=1.0.0 <2.0.0' },
        widgetShape: shape,
      })),
    ],
  } as unknown as RegistryDocument;
}

function workflowDataSources(): DataSourcesDocument {
  const mkSource = (id: string, type: 'array' | 'object') => ({
    id,
    kind: 'query',
    owner: 'host',
    scope: 'app',
    availability: { level: 'app' },
    schema: { type },
    runtime: {
      delivery: 'snapshot',
      cache: { mode: 'snapshot' },
      authorizationBoundary: 'host',
      failureMode: 'block-render',
      provenance: { kind: 'query', source: `https://api.example.test/${id}` },
    },
  });
  return {
    $formspecDataSources: '1.0',
    id: DATA_SOURCES_URL,
    version: '1.0.0',
    sources: [
      mkSource('queue-items', 'array'),
      mkSource('designation', 'object'),
      mkSource('actor', 'object'),
      mkSource('entity', 'object'),
      mkSource('export-scope', 'object'),
    ],
  } as unknown as DataSourcesDocument;
}

function workflowActions(): ResponseActionsDocument {
  const validation = { profile: 'off', blocking: 'non-blocking', persistence: 'none' };
  return {
    $formspecResponseActions: '1.0',
    version: '1.0.0',
    scope: 'app',
    actions: [
      { id: 'approve-record', intent: 'review', label: { literal: 'Approve' }, validation, effects: [{ type: 'hostEvent', eventName: 'approve-record' }] },
      { id: 'confirm-designation', intent: 'review', label: { literal: 'Confirm designation' }, validation, effects: [{ type: 'hostEvent', eventName: 'confirm-designation' }] },
      { id: 'close-entity', intent: 'review', label: { literal: 'Close entity' }, validation, effects: [{ type: 'hostEvent', eventName: 'close-entity' }] },
      { id: 'remove-entity', intent: 'review', label: { literal: 'Remove entity' }, validation, effects: [{ type: 'hostEvent', eventName: 'remove-entity' }] },
      { id: 'export-records', intent: 'review', label: { literal: 'Generate export' }, validation, effects: [{ type: 'hostEvent', eventName: 'export-records' }] },
    ],
  } as unknown as ResponseActionsDocument;
}

function workflowExperience(): ExperienceDocument {
  return {
    $formspecExperience: '1.0',
    version: '1.0.0',
    units: [
      { id: 'u-review', kind: 'review', title: 'Review queue', actionRefs: [{ id: 'approve-record' }] },
      { id: 'u-designation', kind: 'decision', title: 'Official designation', actionRefs: [{ id: 'confirm-designation' }] },
      { id: 'u-closure', kind: 'decision', title: 'Entity closure guard', actionRefs: [{ id: 'close-entity' }, { id: 'remove-entity' }] },
      { id: 'u-export', kind: 'review', title: 'Authorized export', actionRefs: [{ id: 'export-records' }] },
    ],
  } as unknown as ExperienceDocument;
}

function buildWorkflowBundle(bound: boolean): BundleExport {
  const surface: SurfaceDocument = {
    $formspecSurface: '0.4',
    id: 'workflow-ops',
    entry: 'ops',
    routes: [
      {
        id: 'ops',
        path: '/ops',
        title: 'Operations',
        routeClass: 'operation',
        slots: bound
          ? [
              {
                id: 'eu-review',
                slotType: 'experience-unit',
                binding: { unitRef: 'u-review', role: 'interactive-workflow', implementedBy: ['w-review'] },
              },
              {
                id: 'w-review',
                slotType: 'module-widget',
                binding: {
                  moduleId: 'x-workflows',
                  widgetName: 'ReviewQueue',
                  config: {
                    heading: 'Pending Queue',
                    columns: [{ id: 'title', key: 'title', label: 'Record' }],
                    rowActions: [
                      {
                        id: 'approve',
                        outputName: 'approve',
                        payload: { recordId: { path: 'id' } },
                      },
                    ],
                  },
                  dataBindings: { items: { catalogRef: DATA_SOURCES_URL, sourceRef: 'queue-items' } },
                  actionBindings: { approve: { actionRef: 'approve-record' } },
                },
              },
              {
                id: 'eu-designation',
                slotType: 'experience-unit',
                binding: { unitRef: 'u-designation', role: 'interactive-workflow', implementedBy: ['w-designation'] },
              },
              {
                id: 'w-designation',
                slotType: 'module-widget',
                binding: {
                  moduleId: 'x-workflows',
                  widgetName: 'DesignationConfirmation',
                  config: {
                    heading: 'Confirm Designation',
                    statement: 'I attest that the designee record is verified.',
                    acknowledgementLabel: 'I confirm this designation.',
                  },
                  dataBindings: {
                    designation: { catalogRef: DATA_SOURCES_URL, sourceRef: 'designation' },
                    actor: { catalogRef: DATA_SOURCES_URL, sourceRef: 'actor' },
                  },
                  actionBindings: { confirm: { actionRef: 'confirm-designation' } },
                },
              },
              {
                id: 'eu-closure',
                slotType: 'experience-unit',
                binding: { unitRef: 'u-closure', role: 'interactive-workflow', implementedBy: ['w-closure'] },
              },
              {
                id: 'w-closure',
                slotType: 'module-widget',
                binding: {
                  moduleId: 'x-workflows',
                  widgetName: 'EntityClosureGuard',
                  config: {
                    heading: 'Entity Closure',
                    referencedGuardMessage: 'Referenced entities cannot be removed.',
                    closedOnLabel: 'Closure date',
                    closeConfirmation: {
                      heading: 'Confirm closure',
                      body: 'Mark entity closed.',
                      confirmLabel: 'Confirm closure',
                      cancelLabel: 'Cancel',
                    },
                  },
                  dataBindings: { entity: { catalogRef: DATA_SOURCES_URL, sourceRef: 'entity' } },
                  actionBindings: {
                    close: { actionRef: 'close-entity' },
                    remove: { actionRef: 'remove-entity' },
                  },
                },
              },
              {
                id: 'eu-export',
                slotType: 'experience-unit',
                binding: { unitRef: 'u-export', role: 'interactive-workflow', implementedBy: ['w-export'] },
              },
              {
                id: 'w-export',
                slotType: 'module-widget',
                binding: {
                  moduleId: 'x-workflows',
                  widgetName: 'AuthorizedExport',
                  config: {
                    heading: 'Accepted Record Export',
                    formatLabel: 'Format',
                    unauthorizedMessage: 'Export is unauthorized.',
                    formats: [
                      { id: 'json', label: 'Canonical JSON' },
                      { id: 'pdf', label: 'Notice PDF' },
                    ],
                  },
                  dataBindings: { exportScope: { catalogRef: DATA_SOURCES_URL, sourceRef: 'export-scope' } },
                  actionBindings: { export: { actionRef: 'export-records' } },
                },
              },
            ]
          : [
              {
                id: 'eu-review-unbound',
                slotType: 'experience-unit',
                binding: { unitRef: 'u-review' },
              },
            ],
      },
    ],
  } as unknown as SurfaceDocument;

  return {
    manifest: {
      $formspecBundle: '2.4',
      id: 'https://example.test/bundles/workflow-ops',
      title: 'Workflow Operations',
      entrySurface: SURFACE_URL,
      surfaces: [{ url: SURFACE_URL, version: '1.0.0' }],
      experience: { url: EXPERIENCE_URL, version: '1.0.0' },
      experiences: [{ url: EXPERIENCE_URL, version: '1.0.0' }],
      responseActionDocuments: [{ url: ACTIONS_URL, version: '1.0.0' }],
      dataSources: [{ url: DATA_SOURCES_URL, version: '1.0.0' }],
      registries: [{ url: REGISTRY_URL, version: '1.0.0' }],
      modules: [{ id: 'x-workflows', version: '0.1.0' }],
    },
    documents: {
      [SURFACE_URL]: surface,
      [EXPERIENCE_URL]: workflowExperience(),
      [ACTIONS_URL]: workflowActions(),
      [DATA_SOURCES_URL]: workflowDataSources(),
      [REGISTRY_URL]: workflowRegistry(),
    },
  };
}

afterEach(() => {
  cleanup();
});

describe('HostedSurfaceApp standard workflow slots and fail-closed experience-unit guards', () => {
  it('fails closed in App Graph report and renders unavailable notice (not null) for an unbound interactive experience-unit', async () => {
    const exported = buildWorkflowBundle(false);
    const produced = await produceBundleExportAppGraphValidationReport({
      manifest: exported.manifest,
      documents: exported.documents,
      source: 'test://workflow-ops',
      schemaValidators: () => ({ ok: true }),
    });
    expect(produced.report.ok).toBe(false);
    expect(
      produced.report.diagnostics.map((d) => d.code),
      JSON.stringify(produced.report.diagnostics, null, 2),
    ).toContain(
      SURFACE_EXPERIENCE_UNIT_CODES.workflowUnbound,
    );

    const bundle = dereferenceBundleExport(exported);
    const { fetch: fetchImpl } = recordingFetch(() => jsonResponse({ items: [] }));
    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      scope: SCOPE,
      bundle,
      fetchImpl,
    });
    window.history.replaceState(null, '', '/ops');
    const { container } = render(<HostedSurfaceApp bundle={bundle} runtime={runtime} />);

    const unboundSlot = container.querySelector('[data-slot="eu-review-unbound"]');
    expect(unboundSlot).not.toBeNull();
    expect(unboundSlot?.getAttribute('data-workflow-status')).toBe('unbound');
    expect(container.querySelector('.fs-surface-unavailable')).not.toBeNull();
  });

  it('mounts and executes all four domain-neutral workflow widgets through HostedSurfaceApp starterWidgetModule', async () => {
    const exported = buildWorkflowBundle(true);
    const bundle = dereferenceBundleExport(exported);
    const { fetch: fetchImpl } = recordingFetch(() => jsonResponse({ items: [] }));
    const runtime = createHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      scope: SCOPE,
      bundle,
      fetchImpl,
    });

    const dataSourceLoader: DataSourceLoader = ({ descriptor }) => {
      switch (descriptor.sourceRef) {
        case 'queue-items':
          return {
            status: 'loaded',
            freshness: 'fresh',
            value: [{ id: 'rec-101', title: 'Submission 101', status: 'submitted' }],
          };
        case 'designation':
          return {
            status: 'loaded',
            freshness: 'fresh',
            value: { subjectId: 'des-1', designeeName: 'Taylor Morgan', authorityVerified: true },
          };
        case 'actor':
          return {
            status: 'loaded',
            freshness: 'fresh',
            value: { id: 'actor-1', displayName: 'Casey Jordan' },
          };
        case 'entity':
          return {
            status: 'loaded',
            freshness: 'fresh',
            value: { id: 'ent-9', name: 'Regional Office', referenceCount: 2, referencedBy: ['Annual Filing'] },
          };
        case 'export-scope':
          return {
            status: 'loaded',
            freshness: 'fresh',
            value: { authorized: true, subjectId: 'sub-9', availableFormats: ['pdf'] },
          };
        default:
          return { status: 'unavailable', reason: 'unknown' };
      }
    };

    const emitted: Array<{ actionRef: string; input?: unknown }> = [];
    const reports: unknown[] = [];
    const widgetActionExecutor: SurfaceWidgetActionExecutor = async (request) => {
      emitted.push({ actionRef: request.actionRef, input: request.input });
      const resolution = resolveResponseAction(request.document, request.actionRef);
      return {
        status: 'completed',
        resolution,
        ...(resolution.action ? { action: resolution.action } : {}),
        validationTuple: {
          profile: 'off',
          blocking: 'non-blocking',
          persistence: 'none',
        },
        detail: {},
        effectTrace: [],
      };
    };

    window.history.replaceState(null, '', '/ops');
    const { container } = render(
      <HostedSurfaceApp
        bundle={bundle}
        runtime={runtime}
        adapterOverrides={{
          dataSourceLoader,
          authorizeDataSource: () => ({ status: 'authorized' }),
          validateDataSourcePayload: () => ({ valid: true }),
          widgetActionExecutor,
          onWidgetActionReport: (report) => reports.push(report),
        }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-widget="review-queue"]')).not.toBeNull();
      expect(container.querySelector('[data-widget="designation-confirmation"]')).not.toBeNull();
      expect(container.querySelector('[data-widget="entity-closure-guard"]')).not.toBeNull();
      expect(container.querySelector('[data-widget="authorized-export"]')).not.toBeNull();
    });

    // Bound interactive experience-unit slots remain silent while their sibling widgets mount.
    expect(container.querySelector('[data-slot="eu-review"]')).toBeNull();
    expect(container.querySelector('.fs-surface-unavailable')).toBeNull();

    // EntityClosureGuard withholds hard remove when referenceCount > 0.
    expect(
      container.querySelector('[data-widget="entity-closure-guard"] [data-action-output="remove"]'),
    ).toBeNull();

    // Trigger ReviewQueue approve action.
    fireEvent.click(container.querySelector('[data-widget="review-queue"] [data-action-output="approve"]')!);

    // Trigger DesignationConfirmation confirm after explicit acknowledgement.
    const designationRoot = container.querySelector('[data-widget="designation-confirmation"]')!;
    fireEvent.click(designationRoot.querySelector('input[type="checkbox"]')!);
    fireEvent.click(designationRoot.querySelector('[data-action-output="confirm"]')!);

    // Trigger AuthorizedExport (host-filtered to pdf).
    fireEvent.click(container.querySelector('[data-widget="authorized-export"] [data-action-output="export"]')!);

    await waitFor(() => {
      expect(emitted, JSON.stringify({ reports })).toEqual([
        { actionRef: 'approve-record', input: { recordId: 'rec-101' } },
        { actionRef: 'confirm-designation', input: { subjectId: 'des-1', actorId: 'actor-1', acknowledged: true } },
        { actionRef: 'export-records', input: { format: 'pdf', subjectId: 'sub-9' } },
      ]);
    });
  });
});
