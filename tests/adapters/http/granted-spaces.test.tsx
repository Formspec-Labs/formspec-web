import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dereferenceBundleExport,
  type BundleExport,
  type FormStatusQuery,
} from '@formspec-org/surface';
import type {
  DataSourcesDocument,
  FormDefinition,
  Sha256Digest,
  SurfaceDocument,
} from '@formspec-org/types';
import { HttpGrantedSpacesAdapter } from '../../../src/adapters/http/granted-spaces.ts';
import { GrantedSpacesBar } from '../../../src/app/GrantedSpacesBar.tsx';
import { HostedSurfaceApp } from '../../../src/app/HostedSurfaceApp.tsx';
import { createMultiSpaceHostedSurfaceRuntime } from '../../../src/composition/hosted-surface.ts';
import type { GrantedSpace } from '../../../src/ports/granted-spaces.ts';
import { parseActiveSpaceFromHref } from '../../../src/shared/granted-spaces.ts';
import { jsonResponse, problemResponse, recordingFetch } from './test-fetch.ts';

afterEach(() => {
  cleanup();
});

const SCOPE_ALPHA = 'a'.repeat(64);
const SCOPE_BETA = 'b'.repeat(64);
const SCOPE_UNGRANTED = 'c'.repeat(64);
const DIGEST_ROSTER_A = `sha256:${'4'.repeat(64)}` as Sha256Digest;
const DIGEST_ROSTER_B = `sha256:${'5'.repeat(64)}` as Sha256Digest;
const DIGEST_DEF_A = `sha256:${'6'.repeat(64)}` as Sha256Digest;

const ALLOWED_SPACE_A: GrantedSpace = {
  scopeId: SCOPE_ALPHA,
  tenant: 'tenant-north',
  workspace: 'ws-north',
  environment: 'production',
  label: 'North Region Workspace',
};
const ALLOWED_SPACE_B: GrantedSpace = {
  scopeId: SCOPE_BETA,
  tenant: 'tenant-south',
  workspace: 'ws-south',
  environment: 'production',
  label: 'South Region Workspace',
};

const ROSTER_DEF_URL = 'https://example.test/forms/roster';
const UNIT_DEF_URL = 'https://example.test/forms/unit-entry';
const SURFACE_URL = 'https://example.test/surfaces/workspace';
const DATA_SOURCES_URL = 'https://example.test/data/workspace-roster';

function createWorkspaceBundle() {
  const rosterDef: FormDefinition = {
    $formspec: '1.0',
    status: 'active',
    url: ROSTER_DEF_URL,
    version: '1.0.0',
    title: 'Unit Roster Definition',
    items: [{ key: 'note', type: 'field', dataType: 'string', label: 'Note' }],
  };
  const unitDef: FormDefinition = {
    $formspec: '1.0',
    status: 'active',
    url: UNIT_DEF_URL,
    version: '1.0.0',
    title: 'Unit Entry',
    subject: {
      type: 'urn:example:workspace-unit',
      keys: {
        unit_id: { dataType: 'string' },
      },
    },
    items: [{ key: 'title', type: 'field', dataType: 'string', label: 'Entry Title' }],
  };
  const dataSourcesDoc: DataSourcesDocument = {
    $formspecDataSources: '1.0',
    id: DATA_SOURCES_URL,
    version: '1.0.0',
    sources: [
      {
        id: 'unit-roster',
        kind: 'definition-response',
        owner: 'formspec',
        scope: 'definition',
        availability: { level: 'app' },
        runtime: {
          delivery: 'snapshot',
          cache: { mode: 'none' },
          authorizationBoundary: 'formspec-session',
          failureMode: 'empty-state',
          provenance: { kind: 'definition-response', source: 'formspec-server' },
        },
        schema: {
          type: 'object',
          properties: {
            units: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  unit_id: { type: 'string' },
                  unit_name: { type: 'string' },
                },
                required: ['unit_id', 'unit_name'],
              },
            },
          },
        },
        responseSelection: {
          definition: { url: ROSTER_DEF_URL },
          subject: [],
          status: 'completed',
          cardinality: 'latest',
          whenNone: 'empty',
          pin: 'none',
        },
      },
    ],
  };
  const surfaceDoc: SurfaceDocument = {
    $formspecSurface: '0.4',
    id: 'workspace-surface',
    title: 'Workspace Tracker',
    entry: 'overview',
    routes: [
      {
        id: 'overview',
        path: '/',
        title: 'Overview',
        slots: [
          {
            id: 'tracker',
            slotType: 'form-status',
            binding: {
              groups: [
                {
                  id: 'units',
                  label: 'Active Units',
                  repeat: {
                    catalogRef: DATA_SOURCES_URL,
                    sourceRef: 'unit-roster',
                    rowsField: 'units',
                    labelField: 'unit_name',
                    waitingLabel: 'Waiting on units',
                  },
                  forms: [
                    {
                      routeRef: 'unit-edit',
                      slotRef: 'unit-form',
                      subject: [{ key: 'unit_id', op: 'eq', from: { rowField: 'unit_id' } }],
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
      {
        id: 'unit-edit',
        path: '/units/{unit_id}',
        title: 'Unit Form',
        params: [{ name: 'unit_id', type: 'string' }],
        slots: [
          {
            id: 'unit-form',
            slotType: 'definition-form',
            binding: {
              definitionRef: UNIT_DEF_URL,
              subjectKeys: { unit_id: 'unit_id' },
            },
          },
        ],
      },
    ],
  };

  const bundleExport: BundleExport = {
    manifest: {
      $formspecBundle: '2.4',
      id: 'https://example.test/bundles/multi-space',
      title: 'Multi-Space Workspace',
      entrySurface: SURFACE_URL,
      surfaces: [{ url: SURFACE_URL, version: '1.0.0' }],
      definitions: [
        { url: ROSTER_DEF_URL, version: '1.0.0' },
        { url: UNIT_DEF_URL, version: '1.0.0' },
      ],
      dataSources: [{ url: DATA_SOURCES_URL, version: '1.0.0' }],
    },
    documents: {
      [SURFACE_URL]: surfaceDoc,
      [ROSTER_DEF_URL]: rosterDef,
      [UNIT_DEF_URL]: unitDef,
      [DATA_SOURCES_URL]: dataSourcesDoc,
    },
  };
  return dereferenceBundleExport(bundleExport);
}

describe('granted-spaces enumeration, per-space scoped reads, and scoped navigation (fs-1jd0)', () => {
  it('mounts <HostedSurfaceApp> with <FormStatus> emitting [data-state="waiting-on-named-items"] and switches between 2 granted 64-hex spaces', async () => {
    const resolvedBundle = createWorkspaceBundle();

    const { fetch, requests } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'GET' && path === '/spaces') {
        expect(req.headers.get('authorization')).toBe('Bearer multi-space-token');
        expect(req.headers.has('x-stack-scope-key')).toBe(false);
        return jsonResponse({ spaces: [ALLOWED_SPACE_A, ALLOWED_SPACE_B] });
      }
      if (req.method === 'POST' && path === '/responses/select') {
        const scopeHeader = req.headers.get('x-stack-scope-key');
        const isBeta = scopeHeader === SCOPE_BETA;
        return jsonResponse({
          status: 'available',
          value: {
            units: [
              isBeta
                ? { unit_id: 'beta-1', unit_name: 'South Workspace Item' }
                : { unit_id: 'alpha-1', unit_name: 'North Workspace Item' },
            ],
          },
          records: [
            {
              responseId: isBeta ? 'resp-roster-b' : 'resp-roster-a',
              definitionVersion: '1.0.0',
              responseHash: isBeta ? DIGEST_ROSTER_B : DIGEST_ROSTER_A,
            },
          ],
          valueDigest: isBeta ? DIGEST_ROSTER_B : DIGEST_ROSTER_A,
          none: false,
          pinned: false,
        });
      }
      if (req.method === 'POST' && path === '/drafts/progress') {
        const body = req.body as {
          queries: Array<{
            key: string;
            subjectMatch?: {
              type: string;
              predicates: Array<{ key: string; value: string | number }>;
            };
          }>;
        };
        const results: Record<string, unknown> = {};
        const filings: Record<string, unknown> = {};
        const subjects: Record<string, unknown> = {};
        const subjectMatches: Record<string, string> = {};
        for (const q of body.queries) {
          results[q.key] = { status: 'absent' };
          filings[q.key] = { status: 'none' };
          if (q.subjectMatch) {
            const pred = q.subjectMatch.predicates[0];
            const keys = pred ? { [pred.key]: pred.value } : { unit_id: 'u1' };
            subjects[q.key] = {
              id: `unit:${Object.values(keys).join(':')}`,
              type: q.subjectMatch.type,
              keys,
            };
            subjectMatches[q.key] = 'matched';
          }
        }
        return jsonResponse({ results, filings, subjects, subjectMatches });
      }
      return problemResponse(404, 'not found');
    });

    // Omit `scopeKeys` explicitly to prove native 64-hex space scopeIds self-key cleanly.
    const multi = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      accessToken: 'multi-space-token',
      fetchImpl: fetch,
      definitions: resolvedBundle.definitions,
    });

    window.history.replaceState(null, '', '/');
    const onSpaceSelected = vi.fn();

    const rendered = render(
      <HostedSurfaceApp
        bundle={resolvedBundle}
        multiSpace={multi}
        adapterOverrides={{
          mode: 'history',
          authorizeDataSource: () => ({ status: 'authorized' }),
          validateDataSourcePayload: () => ({ valid: true }),
        }}
        onSpaceSelected={onSpaceSelected}
      />,
    );

    const waitingBox = await waitFor(() => {
      const el = rendered.container.querySelector('[data-state="waiting-on-named-items"]');
      if (!el || !el.textContent?.includes('North Workspace Item')) {
        throw new Error('waiting-on-named-items not rendered yet');
      }
      return el;
    });
    expect(waitingBox.textContent).toContain('Waiting on units');
    expect(waitingBox.textContent).toContain('North Workspace Item');
    expect(rendered.container.querySelector('[data-active-space]')?.getAttribute('data-active-space')).toBe(
      SCOPE_ALPHA,
    );

    const select = screen.getByRole('combobox', { name: /Workspace space/i }) as HTMLSelectElement;
    expect(select.value).toBe(SCOPE_ALPHA);
    expect([...select.options].map((o) => o.value)).toEqual([SCOPE_ALPHA, SCOPE_BETA]);

    // Switch to Space B via the live switcher bar and confirm isolated reloads + URL update.
    fireEvent.change(select, { target: { value: SCOPE_BETA } });
    expect(onSpaceSelected).toHaveBeenCalledWith(SCOPE_BETA);
    expect(window.location.search).toBe(`?space=${SCOPE_BETA}`);

    await waitFor(() => {
      const el = rendered.container.querySelector('[data-state="waiting-on-named-items"]');
      expect(el?.textContent).toContain('South Workspace Item');
    });
    expect(rendered.container.querySelector('[data-active-space]')?.getAttribute('data-active-space')).toBe(
      SCOPE_BETA,
    );

    const selectHeaders = requests
      .filter((r) => new URL(r.url).pathname === '/responses/select')
      .map((r) => r.headers.get('x-stack-scope-key'));
    expect(selectHeaders).toContain(SCOPE_ALPHA);
    expect(selectHeaders).toContain(SCOPE_BETA);

    const progressHeaders = requests
      .filter((r) => new URL(r.url).pathname === '/drafts/progress')
      .map((r) => r.headers.get('x-stack-scope-key'));
    expect(progressHeaders).toContain(SCOPE_ALPHA);
    expect(progressHeaders).toContain(SCOPE_BETA);
  });

  it('enforces x-stack-scope-key across runtime/forms, responses/select (catalog & definition), drafts/progress subjectMatch, and fail-closed cross-space reads', async () => {
    const { fetch, requests } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      const scopeHeader = req.headers.get('x-stack-scope-key');

      if (req.method === 'GET' && path === '/spaces') {
        return jsonResponse({ spaces: [ALLOWED_SPACE_A, ALLOWED_SPACE_B] });
      }
      if (req.method === 'GET' && path === '/runtime/forms/scoped-form') {
        return jsonResponse({
          form_id: 'scoped-form',
          form_version_id: scopeHeader === SCOPE_BETA ? 'fv-beta' : 'fv-alpha',
        });
      }
      if (req.method === 'POST' && path === '/runtime/forms/scoped-form/drafts') {
        return problemResponse(404, 'absent');
      }
      if (req.method === 'POST' && path === '/responses/select') {
        const body = req.body as { kind: string; key: string };
        return jsonResponse({
          status: 'available',
          value: { kind: body.kind, servedForScope: scopeHeader },
          records: [{ responseId: `resp-${scopeHeader?.slice(0, 4)}`, definitionVersion: '1.0.0' }],
          valueDigest: DIGEST_DEF_A,
          none: false,
          pinned: false,
        });
      }
      if (req.method === 'POST' && path === '/drafts/progress') {
        const body = req.body as {
          queries: Array<{
            key: string;
            subjectMatch?: {
              type: string;
              predicates: Array<{ key: string; value: string | number }>;
            };
          }>;
        };
        const results: Record<string, unknown> = {};
        const filings: Record<string, unknown> = {};
        const subjects: Record<string, unknown> = {};
        const subjectMatches: Record<string, string> = {};
        for (const q of body.queries) {
          results[q.key] = { status: 'absent' };
          filings[q.key] = { status: 'none' };
          if (q.subjectMatch) {
            const pred = q.subjectMatch.predicates[0];
            const keys = pred ? { [pred.key]: pred.value } : { unit_id: 'u1' };
            subjects[q.key] = {
              id: `unit:${Object.values(keys).join(':')}`,
              type: q.subjectMatch.type,
              keys,
            };
            subjectMatches[q.key] = 'matched';
          }
        }
        return jsonResponse({ results, filings, subjects, subjectMatches });
      }
      return problemResponse(404, 'not found');
    });

    const multi = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      accessToken: 'multi-space-token',
      fetchImpl: fetch,
      formIdResolver: () => 'scoped-form',
    });

    const loaded = await multi.spaces.load();
    expect(loaded).toEqual({
      status: 'loaded',
      spaces: [ALLOWED_SPACE_A, ALLOWED_SPACE_B],
    });
    expect(multi.spaces.isGranted(SCOPE_ALPHA)).toBe(true);
    expect(multi.spaces.isGranted(SCOPE_BETA)).toBe(true);
    expect(multi.spaces.isGranted(SCOPE_UNGRANTED)).toBe(false);
    expect(multi.spaces.selectSpace(SCOPE_UNGRANTED)).toEqual({ status: 'refused' });
    expect(multi.runtimeForSpace(SCOPE_UNGRANTED)).toBeUndefined();
    expect(multi.spaces.resolveWorkspaceHref(`/reports?space=${SCOPE_UNGRANTED}`)).toBeUndefined();

    const forbiddenReader = vi.fn();
    const refusedRead = await multi.spaces.readScoped(SCOPE_UNGRANTED, forbiddenReader);
    expect(refusedRead).toEqual({ status: 'refused' });
    expect(forbiddenReader).not.toHaveBeenCalled();

    // Pinned runtimeA cannot cross-read or write SCOPE_BETA or call definition-selection in SCOPE_BETA.
    const runtimeA = multi.runtimeForSpace(SCOPE_ALPHA)!;
    await expect(
      runtimeA.draftPort.load(
        { scope: SCOPE_BETA, definitionUrl: 'https://example.test/forms/scoped-form' },
        '1.0.0',
      ),
    ).resolves.toEqual({ status: 'denied' });
    await expect(
      runtimeA.draftPort.save({
        key: { scope: SCOPE_BETA, definitionUrl: 'https://example.test/forms/scoped-form' },
        definitionVersion: '1.0.0',
        expectedRevision: null,
        snapshotJson: '{"data":{}}',
        responseJson:
          '{"$formspecResponse":"1.0","id":"urn:uuid:1","definitionUrl":"https://example.test/forms/scoped-form","definitionVersion":"1.0.0","status":"in-progress","authored":"2026-01-01T00:00:00Z","data":{}}',
        summary: null,
      }),
    ).resolves.toEqual({ status: 'denied' });
    const crossSel = await runtimeA.responseSelector.select([
      {
        key: 'cross',
        kind: 'definition',
        scope: SCOPE_BETA,
        selection: {
          definition: { url: UNIT_DEF_URL },
          subject: [],
          status: 'completed',
          cardinality: 'latest',
          whenNone: 'empty',
          pin: 'none',
        },
      },
    ]);
    expect(crossSel.get('cross')?.status).toBe('unavailable');

    // Legitimate per-space operations across all granted spaces send exact `x-stack-scope-key`.
    const perSpace = await multi.readEachGrantedSpace(async (space, runtime) => {
      // Exercises GET /runtime/forms/scoped-form with active space's x-stack-scope-key:
      await runtime.draftPort.load(
        { scope: space.scopeId, definitionUrl: 'https://example.test/forms/scoped-form' },
        '1.0.0',
      );
      // Exercises POST /responses/select for BOTH catalog and definition:
      const selections = await runtime.responseSelector.select([
        {
          key: 'cat',
          kind: 'catalog',
          catalogRef: DATA_SOURCES_URL,
          catalogDigest: DIGEST_ROSTER_A,
          sourceRef: 'unit-roster',
        },
        {
          key: 'def',
          kind: 'definition',
          scope: space.scopeId,
          selection: {
            definition: { url: UNIT_DEF_URL },
            subject: [],
            status: 'completed',
            cardinality: 'latest',
            whenNone: 'empty',
            pin: 'none',
          },
        },
      ]);
      // Exercises POST /drafts/progress with subjectMatch forwarding & response parsing:
      const progress = await runtime.draftPort.readSummaries(
        [
          {
            key: `q-${space.scopeId}`,
            definitionUrl: 'https://example.test/forms/scoped-form',
            definitionVersion: '1.0.0',
            subjectMatch: {
              type: 'urn:example:workspace-unit',
              predicates: [{ key: 'unit_id', op: 'eq', value: 'u1' }],
            },
            sections: [{ id: 's1', fields: ['f1'] }],
          } satisfies FormStatusQuery,
        ],
        { previewScope: space.scopeId, signal: new AbortController().signal },
      );
      return { selections, obs: progress.get(`q-${space.scopeId}`) };
    });

    expect([...perSpace.keys()]).toEqual([SCOPE_ALPHA, SCOPE_BETA]);
    for (const spaceId of [SCOPE_ALPHA, SCOPE_BETA]) {
      const entry = perSpace.get(spaceId)!.value;
      expect(entry.selections.get('cat')).toMatchObject({
        status: 'available',
        value: { kind: 'catalog', servedForScope: spaceId },
      });
      expect(entry.selections.get('def')).toMatchObject({
        status: 'available',
        value: { kind: 'definition', servedForScope: spaceId },
      });
      expect(entry.obs).toMatchObject({
        draft: { status: 'absent' },
        filing: { status: 'none' },
        subjectMatch: 'matched',
      });
    }

    const runtimeFormHeaders = requests
      .filter((r) => new URL(r.url).pathname === '/runtime/forms/scoped-form')
      .map((r) => r.headers.get('x-stack-scope-key'));
    expect(runtimeFormHeaders.sort()).toEqual([SCOPE_ALPHA, SCOPE_BETA]);

    const catalogHeaders = requests
      .filter(
        (r) =>
          new URL(r.url).pathname === '/responses/select' &&
          (r.body as { kind?: string }).kind === 'catalog',
      )
      .map((r) => r.headers.get('x-stack-scope-key'));
    expect(catalogHeaders.sort()).toEqual([SCOPE_ALPHA, SCOPE_BETA]);

    const definitionHeaders = requests
      .filter(
        (r) =>
          new URL(r.url).pathname === '/responses/select' &&
          (r.body as { kind?: string }).kind === 'definition',
      )
      .map((r) => r.headers.get('x-stack-scope-key'));
    expect(definitionHeaders.sort()).toEqual([SCOPE_ALPHA, SCOPE_BETA]);

    const progressReqs = requests.filter((r) => new URL(r.url).pathname === '/drafts/progress');
    expect(progressReqs.map((r) => r.headers.get('x-stack-scope-key')).sort()).toEqual([
      SCOPE_ALPHA,
      SCOPE_BETA,
    ]);
    expect(
      progressReqs.every(
        (r) =>
          (r.body as { queries: Array<{ subjectMatch?: unknown }> }).queries[0]?.subjectMatch !==
          undefined,
      ),
    ).toBe(true);
  });

  it('enforces fail-closed resolveWorkspaceHref, evicts revoked cached runtimes, rejects untrimmed/non-JSON GET /spaces, and handles <2 spaces & unset activeScopeId in <GrantedSpacesBar>', async () => {
    let serverSpaces: readonly GrantedSpace[] = [ALLOWED_SPACE_A, ALLOWED_SPACE_B];
    const { fetch } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'GET' && path === '/spaces') {
        return jsonResponse({ spaces: serverSpaces });
      }
      return problemResponse(404, 'not found');
    });

    const multi = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      accessToken: 'tok',
      fetchImpl: fetch,
    });

    // 1. Before load: resolveWorkspaceHref must return undefined cleanly.
    expect(multi.spaces.resolveWorkspaceHref('/reports/2026')).toBeUndefined();

    // Load two spaces and verify valid & invalid hrefs.
    await multi.spaces.load();
    expect(multi.spaces.resolveWorkspaceHref('/reports/2026?section=summary')).toBe(
      `/reports/2026?section=summary&space=${SCOPE_ALPHA}`,
    );
    expect(parseActiveSpaceFromHref(`/reports/2026?section=summary&space=${SCOPE_ALPHA}`)).toBe(
      SCOPE_ALPHA,
    );
    expect(multi.spaces.resolveWorkspaceHref('/reports?space=')).toBeUndefined();
    expect(multi.spaces.resolveWorkspaceHref(`/reports?space=%20${SCOPE_ALPHA}`)).toBeUndefined();
    expect(multi.spaces.resolveWorkspaceHref('https://evil.example.test/steal')).toBeUndefined();
    expect(multi.spaces.resolveWorkspaceHref('//evil.example.test/steal')).toBeUndefined();
    expect(multi.spaces.resolveWorkspaceHref('javascript:alert(1)')).toBeUndefined();

    // 2. Cache eviction on space revocation (and fresh allocation if re-granted).
    const betaRuntimeFirst = multi.runtimeForSpace(SCOPE_BETA);
    expect(betaRuntimeFirst).toBeDefined();
    serverSpaces = [ALLOWED_SPACE_A];
    await multi.spaces.load();
    expect(multi.runtimeForSpace(SCOPE_BETA)).toBeUndefined();
    serverSpaces = [ALLOWED_SPACE_A, ALLOWED_SPACE_B];
    await multi.spaces.load();
    const betaRuntimeRegranted = multi.runtimeForSpace(SCOPE_BETA);
    expect(betaRuntimeRegranted).toBeDefined();
    expect(betaRuntimeRegranted).not.toBe(betaRuntimeFirst);

    // 3. Zero spaces & denied states refuse resolveWorkspaceHref.
    serverSpaces = [];
    await multi.spaces.load();
    expect(multi.spaces.getGrantedSpaces()).toEqual([]);
    expect(multi.spaces.resolveWorkspaceHref('/reports/2026')).toBeUndefined();

    const deniedRuntime = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      fetchImpl: recordingFetch(() => problemResponse(403, 'forbidden')).fetch,
    });
    expect(await deniedRuntime.spaces.load()).toEqual({ status: 'denied' });
    expect(deniedRuntime.spaces.resolveWorkspaceHref('/reports/2026')).toBeUndefined();

    // 4. HttpGrantedSpacesAdapter rejects untrimmed scopeId and non-JSON 200 responses fail-closed.
    const untrimmedAdapter = new HttpGrantedSpacesAdapter({
      baseUrl: 'https://api.example.test',
      fetchImpl: recordingFetch(() =>
        jsonResponse({
          spaces: [
            {
              scopeId: ` ${SCOPE_ALPHA}`,
              tenant: 'tenant-north',
              workspace: 'ws-north',
              label: 'Untrimmed',
            },
          ],
        }),
      ).fetch,
    });
    await expect(untrimmedAdapter.listSpaces()).resolves.toEqual({ status: 'unavailable' });

    const nonJsonAdapter = new HttpGrantedSpacesAdapter({
      baseUrl: 'https://api.example.test',
      fetchImpl: recordingFetch(
        () =>
          new Response('<html>bad gateway</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
      ).fetch,
    });
    await expect(nonJsonAdapter.listSpaces()).resolves.toEqual({ status: 'unavailable' });

    // 5. <GrantedSpacesBar> renders null for < 2 spaces and disabled placeholder when activeScopeId is unset.
    const onSelect = vi.fn();
    const singleRender = render(
      <GrantedSpacesBar
        spaces={[ALLOWED_SPACE_A]}
        activeScopeId={SCOPE_ALPHA}
        onSelectSpace={onSelect}
      />,
    );
    expect(singleRender.container.firstChild).toBeNull();
    singleRender.unmount();

    render(
      <GrantedSpacesBar
        spaces={[ALLOWED_SPACE_A, ALLOWED_SPACE_B]}
        activeScopeId={undefined}
        onSelectSpace={onSelect}
      />,
    );
    const select = screen.getByRole('combobox', { name: /Workspace space/i }) as HTMLSelectElement;
    expect(select.value).toBe('');
    const placeholder = select.options[0]!;
    expect(placeholder.disabled).toBe(true);
    expect(placeholder.textContent).toBe('Select workspace');
  });

  it('preserves ?space= on deep-link reload, internal route navigation inside <HostedSurfaceApp>, and popstate synchronization', async () => {
    const resolvedBundle = createWorkspaceBundle();

    const { fetch } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      const scopeHeader = req.headers.get('x-stack-scope-key');
      if (req.method === 'GET' && path === '/spaces') {
        return jsonResponse({ spaces: [ALLOWED_SPACE_A, ALLOWED_SPACE_B] });
      }
      if (req.method === 'POST' && path === '/responses/select') {
        const isBeta = scopeHeader === SCOPE_BETA;
        return jsonResponse({
          status: 'available',
          value: {
            units: [
              isBeta
                ? { unit_id: 'beta-1', unit_name: 'South Workspace Item' }
                : { unit_id: 'alpha-1', unit_name: 'North Workspace Item' },
            ],
          },
          records: [
            {
              responseId: isBeta ? 'resp-roster-b' : 'resp-roster-a',
              definitionVersion: '1.0.0',
              responseHash: isBeta ? DIGEST_ROSTER_B : DIGEST_ROSTER_A,
            },
          ],
          valueDigest: isBeta ? DIGEST_ROSTER_B : DIGEST_ROSTER_A,
          none: false,
          pinned: false,
        });
      }
      if (req.method === 'POST' && path === '/drafts/progress') {
        const body = req.body as { queries: Array<{ key: string }> };
        const results: Record<string, unknown> = {};
        const filings: Record<string, unknown> = {};
        const subjects: Record<string, unknown> = {};
        const subjectMatches: Record<string, string> = {};
        for (const q of body.queries) {
          results[q.key] = { status: 'absent' };
          filings[q.key] = { status: 'none' };
          subjects[q.key] = {
            id: scopeHeader === SCOPE_BETA ? 'unit:beta-1' : 'unit:alpha-1',
            type: 'urn:example:workspace-unit',
            keys: { unit_id: scopeHeader === SCOPE_BETA ? 'beta-1' : 'alpha-1' },
          };
          subjectMatches[q.key] = 'matched';
        }
        return jsonResponse({ results, filings, subjects, subjectMatches });
      }
      if (req.method === 'GET' && path === '/runtime/forms/unit-entry') {
        return jsonResponse({ form_id: 'unit-entry', form_version_id: 'fv-unit-1' });
      }
      if (req.method === 'POST' && path === '/runtime/forms/unit-entry/drafts') {
        return problemResponse(404, 'absent');
      }
      return problemResponse(404, 'not found');
    });

    const multi = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      accessToken: 'multi-space-token',
      fetchImpl: fetch,
      definitions: resolvedBundle.definitions,
    });

    // 1. Start with deep-linked ?space=SCOPE_BETA in browser URL.
    window.history.replaceState(null, '', `/?space=${SCOPE_BETA}`);
    const rendered = render(
      <HostedSurfaceApp
        bundle={resolvedBundle}
        multiSpace={multi}
        adapterOverrides={{
          mode: 'history',
          authorizeDataSource: () => ({ status: 'authorized' }),
          validateDataSourcePayload: () => ({ valid: true }),
        }}
      />,
    );

    const waitingBox = await waitFor(() => {
      const el = rendered.container.querySelector('[data-state="waiting-on-named-items"]');
      if (!el || !el.textContent?.includes('South Workspace Item')) {
        throw new Error('deep-linked space beta content not rendered yet');
      }
      return el;
    });
    expect(waitingBox.textContent).toContain('South Workspace Item');
    const select = screen.getByRole('combobox', { name: /Workspace space/i }) as HTMLSelectElement;
    expect(select.value).toBe(SCOPE_BETA);
    expect(window.location.search).toBe(`?space=${SCOPE_BETA}`);

    // 2. Click the internal route link rendered inside <HostedSurfaceApp> and verify ?space= persists.
    const unitLink = await waitFor(() => {
      const found = screen
        .getAllByRole('link')
        .find((el) => (el as HTMLAnchorElement).getAttribute('href')?.startsWith('/units/beta-1'));
      if (!found) throw new Error('unit link not ready');
      return found as HTMLAnchorElement;
    });
    fireEvent.click(unitLink);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/units/beta-1');
      expect(new URLSearchParams(window.location.search).get('space')).toBe(SCOPE_BETA);
    });

    // 3. Simulate browser popstate back to ?space=SCOPE_ALPHA and confirm active space syncs.
    window.history.replaceState(null, '', `/?space=${SCOPE_ALPHA}`);
    window.dispatchEvent(new Event('popstate'));
    await waitFor(() => {
      expect(select.value).toBe(SCOPE_ALPHA);
      expect(rendered.container.querySelector('[data-active-space]')?.getAttribute('data-active-space')).toBe(
        SCOPE_ALPHA,
      );
    });

    // 4. Simulate browser popstate to bare "/" and verify ?space= restores and /units/alpha-1 navigation still works.
    window.history.replaceState(null, '', '/');
    window.dispatchEvent(new Event('popstate'));
    await waitFor(() => {
      expect(window.location.search).toBe(`?space=${SCOPE_ALPHA}`);
    });
    const alphaPopLink = await waitFor(() => {
      const found = screen
        .getAllByRole('link')
        .find((el) => (el as HTMLAnchorElement).getAttribute('href')?.startsWith('/units/alpha-1'));
      if (!found) throw new Error('alpha link not ready after bare / popstate');
      return found as HTMLAnchorElement;
    });
    fireEvent.click(alphaPopLink);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/units/alpha-1');
      expect(new URLSearchParams(window.location.search).get('space')).toBe(SCOPE_ALPHA);
    });
    rendered.unmount();

    // 5. Warm-mount <HostedSurfaceApp> with pre-loaded multi on bare "/" without flashing unavailable alert, then click /units/alpha-1 directly.
    window.history.replaceState(null, '', '/');
    const fallbackStatuses: Array<'loading' | 'denied' | 'unavailable'> = [];
    const bareRendered = render(
      <HostedSurfaceApp
        bundle={resolvedBundle}
        multiSpace={multi}
        renderFallback={(status) => {
          fallbackStatuses.push(status);
          return <p role="status">{status}</p>;
        }}
        adapterOverrides={{
          mode: 'history',
          authorizeDataSource: () => ({ status: 'authorized' }),
          validateDataSourcePayload: () => ({ valid: true }),
        }}
      />,
    );
    try {
      await waitFor(() => {
        expect(window.location.search).toBe(`?space=${SCOPE_ALPHA}`);
      });
      expect(fallbackStatuses).not.toContain('unavailable');
      expect(fallbackStatuses).not.toContain('denied');
      const bareAlphaLink = await waitFor(() => {
        const found = screen
          .getAllByRole('link')
          .find((el) => (el as HTMLAnchorElement).getAttribute('href')?.startsWith('/units/alpha-1'));
        if (!found) throw new Error('alpha link not rendered on bare / warm mount');
        return found as HTMLAnchorElement;
      });
      fireEvent.click(bareAlphaLink);
      await waitFor(() => {
        expect(window.location.pathname).toBe('/units/alpha-1');
        expect(new URLSearchParams(window.location.search).get('space')).toBe(SCOPE_ALPHA);
      });
    } finally {
      bareRendered.unmount();
    }

    // 6. Cold-mount <HostedSurfaceApp> with a fresh unloaded multiSpace on bare "/" without switching spaces first.
    window.history.replaceState(null, '', '/');
    const coldMulti = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      accessToken: 'multi-space-token',
      fetchImpl: fetch,
      definitions: resolvedBundle.definitions,
    });
    const coldRendered = render(
      <HostedSurfaceApp
        bundle={resolvedBundle}
        multiSpace={coldMulti}
        adapterOverrides={{
          mode: 'history',
          authorizeDataSource: () => ({ status: 'authorized' }),
          validateDataSourcePayload: () => ({ valid: true }),
        }}
      />,
    );
    try {
      await waitFor(() => {
        expect(window.location.search).toBe(`?space=${SCOPE_ALPHA}`);
      });
      const coldAlphaLink = await waitFor(() => {
        const found = screen
          .getAllByRole('link')
          .find((el) => (el as HTMLAnchorElement).getAttribute('href')?.startsWith('/units/alpha-1'));
        if (!found) throw new Error('alpha link not rendered on bare / cold mount');
        return found as HTMLAnchorElement;
      });
      fireEvent.click(coldAlphaLink);
      await waitFor(() => {
        expect(window.location.pathname).toBe('/units/alpha-1');
        expect(new URLSearchParams(window.location.search).get('space')).toBe(SCOPE_ALPHA);
      });
    } finally {
      coldRendered.unmount();
    }
  });
});
