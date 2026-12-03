import { describe, expect, it } from 'vitest';
import { dereferenceBundleExport, type BundleExport } from '@formspec-org/surface';
import type { DataSourcesDocument, FormDefinition, RegistryDocument, Sha256Digest, SurfaceDocument } from '@formspec-org/types';
import { createMultiSpaceHostedSurfaceRuntime } from '../../src/composition/hosted-surface.ts';
import { jsonResponse, recordingFetch } from '../adapters/http/test-fetch.ts';

const SCOPE_ALPHA = 'a'.repeat(64);
const DIGEST_1 = `sha256:${'3'.repeat(64)}` as Sha256Digest;
const DEF_URL = 'https://example.test/forms/application';
const SURFACE_URL = 'https://example.test/surfaces/app';
const CATALOG_URL = 'https://example.test/data/directory';
const COMP_URL = 'https://example.test/components/application';
const REGISTRY_URL = 'https://example.test/registries/example';

function makeResolvedBundle() {
  const def: FormDefinition = {
    $formspec: '1.0',
    status: 'active',
    url: DEF_URL,
    version: '1.0.0',
    title: 'Application',
    items: [{ key: 'applicant_name', type: 'field', dataType: 'string', label: 'Applicant name' }],
  };
  const surface: SurfaceDocument = {
    $formspecSurface: '0.2',
    id: 'main',
    entry: 'home',
    routes: [
      {
        id: 'home',
        path: '/',
        title: 'Home',
        routeClass: 'intake',
        slots: [{ id: 'form', slotType: 'definition-form', binding: { definitionRef: DEF_URL } }],
      },
    ],
  } as unknown as SurfaceDocument;
  const catalog: DataSourcesDocument = {
    $formspecDataSources: '1.0',
    id: CATALOG_URL,
    version: '1.0.0',
    sources: [
      {
        id: 'query:allowed',
        kind: 'query-result',
        owner: 'host',
        scope: 'route',
        availability: { level: 'app' },
        runtime: {
          delivery: 'snapshot',
          cache: { mode: 'none' },
          authorizationBoundary: 'formspec-session',
          failureMode: 'block-render',
          provenance: { kind: 'host-state', source: 'declared-neutral-snapshot' },
        },
        schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
      },
      {
        id: 'query:restricted',
        kind: 'query-result',
        owner: 'host',
        scope: 'route',
        availability: { level: 'app' },
        runtime: {
          delivery: 'snapshot',
          cache: { mode: 'none' },
          authorizationBoundary: 'host',
          failureMode: 'block-render',
          provenance: { kind: 'host-state', source: 'declared-neutral-snapshot' },
        },
      },
    ],
  };
  const component = {
    $formspecComponent: '1.2',
    version: '1.0.0',
    targetDefinition: { url: DEF_URL },
    targetSurfaceRoutes: [{ surface: { url: SURFACE_URL }, route: 'home', slot: 'form' }],
    tree: { component: 'TextInput', bind: 'applicant_name' },
  };
  const registry: RegistryDocument = {
    $formspecRegistry: '1.1',
    publisher: { name: 'Example Publisher', url: 'https://example.test' },
    published: '2026-01-01T00:00:00Z',
    entries: [
      {
        name: 'x-example-code',
        category: 'dataType',
        baseType: 'string',
        version: '1.0.0',
        status: 'stable',
        description: 'Example identifier format',
        compatibility: { formspecVersion: '>=1.0.0 <2.0.0' },
        constraints: { pattern: '^[A-Z]{2}-[0-9]{4}$', maxLength: 7 },
      },
    ],
  };
  const exported: BundleExport = {
    manifest: {
      $formspecBundle: '2.4',
      version: '1.0.0',
      title: 'Test Surface',
      surfaces: [{ url: SURFACE_URL }],
      entrySurface: SURFACE_URL,
      definitions: [{ url: DEF_URL, version: '1.0.0' }],
      dataSources: [{ url: CATALOG_URL }],
      components: [{ url: COMP_URL }],
      registries: [{ url: REGISTRY_URL }],
      modules: [{ id: 'x-starter-widgets', version: '0.1.0' }],
    },
    documents: {
      [SURFACE_URL]: surface,
      [DEF_URL]: def,
      [CATALOG_URL]: catalog,
      [COMP_URL]: component,
      [REGISTRY_URL]: registry,
    },
  };
  return { bundle: dereferenceBundleExport(exported), catalog, component, registry };
}

describe('HostedSurfaceRuntime bundle and WOS wiring', () => {
  it('auto-wires bundle defaults and enriches readSummaries via wosBaseUrl in multi-space runtime', async () => {
    const { bundle, catalog, component, registry } = makeResolvedBundle();
    const { fetch: sourceFetch } = recordingFetch((req) => {
      if (req.url.endsWith('/spaces')) {
        return jsonResponse({
          spaces: [{ scopeId: SCOPE_ALPHA, tenant: 't1', workspace: 'w1', environment: 'prod', label: 'Alpha' }],
        });
      }
      if (req.url.includes('/runtime/forms/')) {
        return jsonResponse({ form_id: 'application', form_version_id: 'v1' });
      }
      if (req.url.endsWith('/drafts/progress')) {
        return jsonResponse({
          results: {
            slot1: { status: 'absent' },
          },
          filings: {
            slot1: {
              status: 'filed',
              receiptRef: 'resp-alpha-1',
              responseHash: DIGEST_1,
              review: 'unavailable',
              comments: [],
            },
          },
          subjects: {},
          subjectMatches: {},
        });
      }
      return jsonResponse({});
    });
    const { fetch: wosFetch, requests: wosRequests } = recordingFetch(() =>
      jsonResponse({
        items: [
          {
            responseId: 'resp-alpha-1',
            responseHash: DIGEST_1,
            mappingStatus: 'mapped',
            state: 'returned',
            comments: [{ id: 'c1', body: 'Need updated document' }],
          },
        ],
      }),
    );

    const multi = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://source.example.test',
      wosBaseUrl: 'https://wos.example.test',
      accessToken: 'token-123',
      fetchImpl: sourceFetch,
      wosFetchImpl: wosFetch,
      bundle,
    });

    await multi.spaces.load();
    const runtime = multi.activeRuntime()!;
    expect(runtime.adapters.draftStorage?.registryEntries).toEqual(registry.entries);
    expect(runtime.adapters.widgetModules?.map((m) => m.moduleId)).toEqual(['x-starter-widgets']);
    expect(
      runtime.adapters.resolveDefinitionComponent?.({
        surfaceRef: SURFACE_URL,
        routeId: 'home',
        slotId: 'form',
        definition: bundle.definitions.get(DEF_URL)!,
      }),
    ).toEqual(component);

    const ctx = { surfaceId: 'main', routeId: 'home', slotId: 'form', params: {}, sessionGeneration: '1' };
    const allowedDescriptor = {
      catalogRef: CATALOG_URL,
      sourceRef: 'query:allowed',
      catalog,
      source: catalog.sources[0]!,
    };
    const restrictedDescriptor = {
      catalogRef: CATALOG_URL,
      sourceRef: 'query:restricted',
      catalog,
      source: catalog.sources[1]!,
    };
    expect(
      await runtime.adapters.authorizeDataSource?.({
        descriptor: allowedDescriptor,
        context: ctx,
      }),
    ).toEqual({ status: 'authorized' });
    expect(
      await runtime.adapters.authorizeDataSource?.({
        descriptor: restrictedDescriptor,
        context: ctx,
      }),
    ).toEqual({ status: 'refused', reason: 'Data source outside admitted session boundary' });
    expect(
      await runtime.adapters.validateDataSourcePayload?.({
        descriptor: allowedDescriptor,
        context: ctx,
        schema: catalog.sources[0]!.schema!,
        value: { name: 'Ada' },
      }),
    ).toEqual({ valid: true });

    const summaries = await runtime.adapters.readSummaries?.(
      [{ key: 'slot1', definitionUrl: DEF_URL, definitionVersion: '1.0.0', sections: [] }],
      { previewScope: SCOPE_ALPHA, signal: new AbortController().signal },
    );
    expect(wosRequests).toHaveLength(1);
    expect(wosRequests[0]?.headers.get('x-stack-scope-key')).toBe(SCOPE_ALPHA);
    expect(summaries?.get('slot1')?.filing).toMatchObject({
      status: 'returned',
      review: 'available',
      comments: ['Need updated document'],
    });
  });
});
