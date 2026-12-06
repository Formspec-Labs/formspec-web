import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as engine from '@formspec-org/engine/render';
import { dereferenceBundleExport, type BundleExport } from '@formspec-org/surface';
import type { FormDefinition, RegistryDocument, SurfaceDocument } from '@formspec-org/types';
import { HostedSurfaceApp } from '../../src/app/HostedSurfaceApp.tsx';
import {
  createHostedSurfaceRuntime,
  createMultiSpaceHostedSurfaceRuntime,
} from '../../src/composition/hosted-surface.ts';
import type { GrantedSpace } from '../../src/ports/granted-spaces.ts';
import { jsonResponse, problemResponse, recordingFetch } from '../adapters/http/test-fetch.ts';

const SCOPE_ALPHA = 'a'.repeat(64);
const ALLOWED_SPACE: GrantedSpace = {
  scopeId: SCOPE_ALPHA,
  tenant: 'tenant-alpha',
  workspace: 'ws-alpha',
  environment: 'production',
  label: 'Alpha Workspace',
};

const FORM_URL = 'https://example.test/forms/extension-check';
const REGISTRY_URL = 'https://example.test/registries/extensions';
const SURFACE_URL = 'https://example.test/surfaces/extensions';

function createExtensionsBundle() {
  const registryDoc: RegistryDocument = {
    $formspecRegistry: '1.1',
    publisher: { name: 'Example Publisher', url: 'https://example.test' },
    published: '2026-01-01T00:00:00Z',
    entries: [
      {
        name: 'x-example-tag',
        category: 'constraint',
        version: '1.0.0',
        status: 'stable',
        description: 'Requires TAG- prefix.',
        compatibility: { formspecVersion: '>=1.0.0 <2.0.0' },
        parameters: [{ name: 'value', type: 'string' }],
      },
      {
        name: 'x-example-wrap',
        category: 'function',
        version: '1.0.0',
        status: 'stable',
        description: 'Wraps value in brackets.',
        compatibility: { formspecVersion: '>=1.0.0 <2.0.0' },
        parameters: [{ name: 'value', type: 'string' }],
        returns: 'string',
      },
    ],
  };

  const formDef: FormDefinition = {
    $formspec: '1.0',
    status: 'active',
    url: FORM_URL,
    version: '1.0.0',
    title: 'Hosted Extension Check',
    items: [
      {
        key: 'tag',
        type: 'field',
        dataType: 'string',
        label: 'Tag',
        extensions: { 'x-example-tag': true },
      },
      {
        key: 'wrapped',
        type: 'field',
        dataType: 'string',
        label: 'Wrapped',
      },
    ],
    binds: [
      { path: 'tag', required: 'true' },
      { path: 'wrapped', calculate: 'x_example_wrap($tag)', readonly: 'true' },
    ],
  };

  const surfaceDoc: SurfaceDocument = {
    $formspecSurface: '0.4',
    id: 'extensions-surface',
    entry: 'form',
    routes: [
      {
        id: 'form',
        path: '/form',
        title: 'Extension Form',
        routeClass: 'intake',
        slots: [
          {
            id: 'main',
            slotType: 'definition-form',
            binding: { definitionRef: FORM_URL },
          },
        ],
      },
    ],
  };

  const bundleExport: BundleExport = {
    manifest: {
      $formspecBundle: '2.4',
      id: 'https://example.test/bundles/extensions',
      title: 'Extensions Bundle',
      entrySurface: SURFACE_URL,
      surfaces: [{ url: SURFACE_URL, version: '1.0.0' }],
      definitions: [{ url: FORM_URL, version: '1.0.0' }],
      registries: [{ url: REGISTRY_URL, version: '1.0.0' }],
    },
    documents: {
      [SURFACE_URL]: surfaceDoc,
      [FORM_URL]: formDef,
      [REGISTRY_URL]: registryDoc,
    },
  };

  return dereferenceBundleExport(bundleExport);
}

beforeAll(async () => {
  await engine.initFormspecEngine();
});

const originalAddress = window.location.href;
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', originalAddress);
});

describe('HostedSurface extensionFunctions and extensionConstraints forwarding', () => {
  it('forwards extensionFunctions and extensionConstraints through single-space and multi-space runtimes', async () => {
    const extensionFunctions: NonNullable<engine.FormEngineOptions['extensionFunctions']> = {
      x_example_wrap: {
        minArgs: 1,
        maxArgs: 1,
        implementation: (value: unknown) => `[${String(value ?? '')}]`,
      },
    };
    const extensionConstraints: NonNullable<engine.FormEngineOptions['extensionConstraints']> = {
      'x-example-tag': (value) =>
        typeof value === 'string' && value.startsWith('TAG-')
          ? { valid: true }
          : { valid: false, message: 'Hosted tag must start with TAG-' },
    };

    const single = createHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      scope: SCOPE_ALPHA,
      extensionFunctions,
      extensionConstraints,
    });
    expect(single.adapters.extensionFunctions).toBe(extensionFunctions);
    expect(single.adapters.extensionConstraints).toBe(extensionConstraints);
    expect(single.adapters.draftStorage?.extensionFunctions).toBe(extensionFunctions);
    expect(single.adapters.draftStorage?.extensionConstraints).toBe(extensionConstraints);

    const { fetch } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'GET' && path === '/spaces') {
        return jsonResponse({ spaces: [ALLOWED_SPACE] });
      }
      return problemResponse(404, 'not found');
    });

    const multi = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      accessToken: 'token',
      fetchImpl: fetch,
      extensionFunctions,
      extensionConstraints,
    });
    const loaded = await multi.spaces.load();
    expect(loaded.status).toBe('loaded');
    const scoped = multi.runtimeForSpace(SCOPE_ALPHA)!;
    expect(scoped.adapters.extensionFunctions).toBe(extensionFunctions);
    expect(scoped.adapters.extensionConstraints).toBe(extensionConstraints);
    expect(scoped.adapters.draftStorage?.extensionFunctions).toBe(extensionFunctions);
    expect(scoped.adapters.draftStorage?.extensionConstraints).toBe(extensionConstraints);
  });

  it('mounts <HostedSurfaceApp> with runtime-configured and overridden extension adapters', async () => {
    const bundle = createExtensionsBundle();
    window.history.replaceState(null, '', '/form');

    const { fetch } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'GET' && path === '/spaces') {
        return jsonResponse({ spaces: [ALLOWED_SPACE] });
      }
      if (req.method === 'GET' && path === '/runtime/forms/extension-check') {
        return jsonResponse({ form_id: 'extension-check', form_version_id: 'fv-1' });
      }
      if (req.method === 'POST' && path === '/runtime/forms/extension-check/drafts') {
        return jsonResponse({
          draft_id: 'draft-1',
          draft_version: 1,
          definition_version: '1.0.0',
          is_initialization_only: false,
          canonical_response: {
            $formspecResponse: '1.0',
            definitionUrl: FORM_URL,
            definitionVersion: '1.0.0',
            id: 'resp-1',
            status: 'in-progress',
            authored: '2026-01-01T00:00:00Z',
            data: { tag: 'bad' },
          },
        });
      }
      if (req.method === 'POST' && path === '/drafts/progress') {
        return jsonResponse({ results: {}, filings: {} });
      }
      return problemResponse(404, 'not found');
    });

    const create = vi.spyOn(engine, 'createFormEngine');
    const runtimeFunctions: NonNullable<engine.FormEngineOptions['extensionFunctions']> = {
      x_example_wrap: {
        minArgs: 1,
        maxArgs: 1,
        implementation: (value: unknown) => `runtime:${String(value ?? '')}`,
      },
    };
    const runtimeConstraints: NonNullable<engine.FormEngineOptions['extensionConstraints']> = {
      'x-example-tag': (value) =>
        typeof value === 'string' && value.startsWith('TAG-')
          ? { valid: true }
          : { valid: false, message: 'Runtime tag must start with TAG-' },
    };

    const multi = createMultiSpaceHostedSurfaceRuntime({
      baseUrl: 'https://api.example.test',
      accessToken: 'token',
      fetchImpl: fetch,
      bundle,
      formIdResolver: () => 'extension-check',
      extensionFunctions: runtimeFunctions,
      extensionConstraints: runtimeConstraints,
    });

    const overrideFunctions: NonNullable<engine.FormEngineOptions['extensionFunctions']> = {
      x_example_wrap: {
        minArgs: 1,
        maxArgs: 1,
        implementation: (value: unknown) => `override:${String(value ?? '')}`,
      },
    };
    const overrideConstraints: NonNullable<engine.FormEngineOptions['extensionConstraints']> = {
      'x-example-tag': (value) =>
        typeof value === 'string' && value.startsWith('TAG-')
          ? { valid: true }
          : { valid: false, message: 'Override tag must start with TAG-' },
    };

    const view = render(
      <HostedSurfaceApp
        bundle={bundle}
        multiSpace={multi}
        adapterOverrides={{
          extensionFunctions: overrideFunctions,
          extensionConstraints: overrideConstraints,
        }}
      />,
    );

    await waitFor(() => {
      const wrapped = view.container.querySelector<HTMLInputElement>('input[name="wrapped"]');
      expect(wrapped?.value).toBe('override:bad');
    });

    const formEngine = create.mock.results.at(-1)!.value as engine.IFormEngine;
    expect(formEngine.getValidationReport({ profile: 'on-submit' }).results).toEqual([
      expect.objectContaining({
        path: 'tag',
        code: 'CONSTRAINT_FAILED',
        message: 'Override tag must start with TAG-',
      }),
    ]);

    formEngine.setValue('tag', 'TAG-101');
    expect(formEngine.signals.wrapped?.value).toBe('override:TAG-101');
    expect(formEngine.getValidationReport({ profile: 'on-submit' }).results).toEqual([]);
  });
});
