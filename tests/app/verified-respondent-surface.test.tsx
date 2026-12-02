import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  kidOrThumbprint,
  semVer,
  uri,
} from '@formspec-org/integrity-signature-port';
import {
  SURFACE_LOCALE_KEY_PREFIX,
  SURFACE_STRING_KEYS,
} from '@formspec-org/surface';
import type {
  SurfaceBundleSignedPayloadV1,
} from '@formspec-org/surface-bundle-signing';
import locale20Schema from '../../vendor/formspec-schemas/locale-v2.0.schema.json';
import type { Composition } from '../../src/composition/types.ts';
import type {
  RespondentSurfaceBundleConfig,
} from '../../src/config/types.ts';
import { publicPortalProfile } from '../../src/profiles/profiles.ts';
import { resolveActiveConfig } from '../../src/config/index.ts';
import { createTestComposition, testDefinition } from '../fixtures/composition.ts';
import { demoSampleForm } from '../../src/demo/index.ts';
import { stubDraftStore } from '../../src/adapters/stub/draft-store.ts';
import {
  HttpDraftPort,
  HttpResponseSelector,
} from '../../src/adapters/http/draft-port.ts';
import { HttpGrantedSpacesAdapter } from '../../src/adapters/http/granted-spaces.ts';
import { parseScopeKey } from '../../src/shared/scope-key.ts';
import { jsonResponse, problemResponse, recordingFetch } from '../adapters/http/test-fetch.ts';
import type { Sha256Digest } from '@formspec-org/types';
import {
  loadSurfaceBundleSchemaValidators,
} from '../../src/adapters/schema/index.ts';
import {
  createSurfaceBundleSnapshot,
  type SurfaceBundleSnapshot,
  type SurfaceBundleSource,
} from '../../src/ports/surface-bundle-source.ts';
import type {
  SurfaceBundleReleasePrecondition,
  SurfaceBundleVerifiedResult,
  SurfaceBundleVerifier,
} from '../../src/ports/surface-bundle-verifier.ts';
import type {
  IdentityClaim,
  IdentityProvider,
  IdpOption,
} from '../../src/ports/identity-provider.ts';
import {
  admitSurfaceBundle,
} from '../../src/verifying-surface/admission.ts';
import {
  VerifiedRespondentSurface,
} from '../../src/verifying-surface/respondent/VerifiedRespondentSurface.tsx';
import {
  createRespondentSurfaceComposition,
} from '../../src/verifying-surface/respondent/composition.ts';
import {
  withRespondentPublicAppValidation,
} from '../../src/verifying-surface/respondent/public-app-validation.ts';
import {
  createMemoryRespondentReceiptSessionStore,
} from '../../src/verifying-surface/respondent/session-store.ts';

const APP = 'https://example.gov/apps/respondent';
const SURFACE = 'https://example.gov/surfaces/respondent';
const ACTIONS = 'https://example.gov/actions/respondent';
const DATA = 'https://example.gov/data/respondent';
const REGISTRY = 'https://example.gov/registries/respondent';
const LOCALE = 'https://example.gov/locales/respondent/en';
const THEME = 'https://example.gov/themes/respondent';
const RESOURCE = 'https://runtime.example.gov/respondent/receipt';
const MODULE = 'x-respondent';
const PUBLISHER = 'https://publisher.example.gov/';
const TENANT_COLOR = '#7A1F3D';
const CHECKED_AT = '2026-07-28T20:00:00.000Z';
const RESPONDENT_DEFINITION = definitionWithoutLegacyPresentation(demoSampleForm);
const FILING_SUBJECT = { type: 'urn:example:subject', keys: {} };

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('style');
  window.history.replaceState({}, '', '/');
  vi.restoreAllMocks();
});

describe('verified respondent Surface integration', () => {
  it('opens a second subject without restoring the first subject’s answers', async () => {
    const fixture = await createFixture({ pendingFirstSubmit: true, keyedSubject: true });
    const openUnit = (year: number) => {
      window.history.replaceState({}, '', `/apply/${year}`);
      return render(
        <VerifiedRespondentSurface bundleConfig={bundleConfig} composition={fixture.composition}
          formCompositionFactory={fixture.formCompositionFactory} config={publicPortalProfile}
          preferredLocales={['en']} />,
      );
    };
    const findName = () => screen.findByRole<HTMLInputElement>(
      'textbox', { name: /Full name/ }, { timeout: 10000 },
    );
    const first = openUnit(2025);
    await findName();
    fillRequiredForm('Example First Filing');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(fixture.submit).toHaveBeenCalledOnce());
    expect(fixture.draftSave.mock.calls.at(-1)?.[1].subject?.keys).toEqual({ year: 2025 });
    first.unmount();
    fixture.rejectFirstSubmit?.(new Error('interrupted before transport confirmation'));

    const second = openUnit(2026);
    expect((await findName()).value).toBe('');
    second.unmount();

    const checkpoint = fixture.draftSave.mock.calls.at(-1)!;
    expect(checkpoint[0].subjectRef).toBe(checkpoint[1].subject?.id);
    expect(checkpoint[0].subjectRef).not.toBe(checkpoint[1].author?.id);
    openUnit(2025);
    expect((await findName()).value).toBe('Example First Filing');
  });

  it.each(['2.0', '2.1'] as const)('admits Locale %s through the production signed Surface gate', async (appLocaleVersion) => {
    const fixture = await createFixture({ appLocaleVersion });
    const reports: unknown[] = [];

    const state = await admitSurfaceBundle({
      source: fixture.source,
      verifier: fixture.verifier,
      request: { locator: bundleConfig.locator },
      validation: async () => withRespondentPublicAppValidation(
        { schemaValidators: await loadSurfaceBundleSchemaValidators() },
        {
          appId: APP,
          starterModuleId: MODULE,
          receiptResourceUrl: RESOURCE,
        },
      ),
      onValidationReport: (report) => reports.push(report),
    });

    expect(
      state,
      JSON.stringify(reports, null, 2),
    ).toMatchObject({
      status: 'admitted',
      snapshot: { identity: fixture.snapshot.identity },
    });
    expect(fixture.commitRelease).toHaveBeenCalledOnce();
  });

  it('resumes a draft checkpoint, submits once, navigates with the real caseRef, and reloads the persisted receipt', async () => {
    window.history.replaceState({}, '', '/apply');
    const fixture = await createFixture({ pendingFirstSubmit: true, singletonSubject: true });
    const sessionStore = createMemoryRespondentReceiptSessionStore();
    const pushState = vi.spyOn(window.history, 'pushState');
    const first = render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={fixture.composition}
        formCompositionFactory={fixture.formCompositionFactory}
        config={publicPortalProfile}
        preferredLocales={['en']}
        sessionStore={sessionStore}
      />,
    );

    await screen.findByRole('heading', { name: 'Apply for benefits', level: 1 });
    await screen.findByRole('textbox', { name: /Full name/ });
    expect(screen.queryByRole('heading', { name: 'Demo Benefits Intake' })).toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(fixture.definitionSourceGet).not.toHaveBeenCalled();
    expect(fixture.formCompositionFactory).toHaveBeenCalledWith(RESPONDENT_DEFINITION.url);
    const intake = document.querySelector<HTMLElement>('[data-route="apply"]');
    expect(intake?.getAttribute('data-tenant-theme')).toBe('admitted');
    expect(intake?.style.getPropertyValue('--formspec-color-primary')).toBe(TENANT_COLOR);
    expect(document.documentElement.style.getPropertyValue('--formspec-color-primary')).toBe('');

    fillRequiredForm('Ada Lovelace');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => {
      expect(fixture.submit).toHaveBeenCalledOnce();
    });
    expect(fixture.draftSave).toHaveBeenCalled();
    expect(fixture.draftSave.mock.calls.at(-1)?.[1].subject).toMatchObject({
      ...FILING_SUBJECT,
      id: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(JSON.stringify(fixture.draftSave.mock.calls.at(-1)?.[1])).toContain(
      'Ada Lovelace',
    );

    first.unmount();
    fixture.rejectFirstSubmit?.(new Error('interrupted before transport confirmation'));
    window.history.replaceState({}, '', '/apply');

    render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={fixture.composition}
        formCompositionFactory={fixture.formCompositionFactory}
        config={publicPortalProfile}
        preferredLocales={['en']}
        sessionStore={sessionStore}
      />,
    );
    await waitFor(() => {
      expect(fixture.draftLoad.mock.calls.length).toBeGreaterThan(1);
    });
    expect(fixture.draftLoad.mock.calls.at(-1)?.[0]).toEqual(
      fixture.draftSave.mock.calls.at(-1)?.[0],
    );
    expect(
      JSON.stringify(await fixture.draftLoad.mock.results.at(-1)?.value),
    ).toContain('Ada Lovelace');
    await waitFor(() => {
      expect(
        (screen.getByRole('textbox', { name: /Full name/ }) as HTMLInputElement).value,
      ).toBe('Ada Lovelace');
    });
    const loadsBeforeConfirmedSubmit = fixture.draftLoad.mock.calls.length;
    const pushesBeforeConfirmedSubmit = pushState.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    await screen.findByRole('heading', { name: 'Your receipt', level: 1 });
    expect(window.location.pathname).toBe('/receipt/CASE-301');
    expect(pushState.mock.calls.length - pushesBeforeConfirmedSubmit).toBe(1);
    expect(fixture.submit).toHaveBeenCalledTimes(2);
    expect(fixture.draftLoad).toHaveBeenCalledTimes(loadsBeforeConfirmedSubmit);
    expect(fixture.definitionSourceGet).not.toHaveBeenCalled();
    expect(fixture.formCompositionFactory).toHaveBeenCalledWith(RESPONDENT_DEFINITION.url);
    expect(fixture.acquire).toHaveBeenCalledTimes(2);
    expect(fixture.verify).toHaveBeenCalledTimes(2);
    const status = screen.getByLabelText('App verification');
    expect(within(status).getByText('Published by Example Benefits Publisher')).toBeDefined();
    expect(await screen.findByText('CASE-301')).toBeDefined();
    expect(await screen.findByText('accepted')).toBeDefined();
    const proof = document.querySelector<HTMLElement>('[data-route="receipt"]');
    expect(proof?.getAttribute('data-tenant-theme')).toBe('refused');
    expect(proof?.getAttribute('data-tenant-token-count')).toBe('0');
    expect(styleValues(proof)).not.toContain(TENANT_COLOR);

    cleanup();
    window.history.replaceState({}, '', '/receipt/CASE-301');
    render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={fixture.composition}
        formCompositionFactory={fixture.formCompositionFactory}
        config={publicPortalProfile}
        preferredLocales={['en']}
        sessionStore={sessionStore}
      />,
    );

    await screen.findByRole('heading', { name: 'Your receipt', level: 1 });
    expect(await screen.findByText('CASE-301')).toBeDefined();
    expect(await screen.findByText('accepted')).toBeDefined();
    expect(screen.getByLabelText('App verification')).toBeDefined();
  });

  it('forwards readServerReceipt into ReceiptPanel for fresh-device receipt hydration', async () => {
    const fingerprint = `sha256:${'f'.repeat(64)}`;
    const readServerReceipt = vi.fn(async (caseRef: string) => ({
      status: 'loaded' as const,
      recordId: 'rcpt-fresh-99',
      receipt: {
        case_ref: caseRef,
        receipt_id: 'rcpt-fresh-99',
        accepted_at: '2026-06-15T11:22:33Z',
        response_hash: fingerprint,
        status: 'accepted',
      },
    }));
    const fixture = await createFixture({ singletonSubject: true });
    const emptyStore = createMemoryRespondentReceiptSessionStore();
    window.history.replaceState({}, '', '/receipt/CASE-FRESH');

    render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={fixture.composition}
        formCompositionFactory={fixture.formCompositionFactory}
        config={publicPortalProfile}
        preferredLocales={['en']}
        sessionStore={emptyStore}
        readServerReceipt={readServerReceipt}
      />,
    );

    await screen.findByRole('heading', { name: 'Your receipt', level: 1 });
    await waitFor(() => {
      expect(readServerReceipt).toHaveBeenCalledWith('CASE-FRESH');
    });
    const receiptRegion = await screen.findByRole('region', { name: 'Submission receipt' });
    expect(await within(receiptRegion).findByText('CASE-FRESH')).toBeDefined();
    expect(await within(receiptRegion).findByText('rcpt-fresh-99')).toBeDefined();
    expect(await within(receiptRegion).findByText(fingerprint)).toBeDefined();
    expect(await within(receiptRegion).findByText('accepted')).toBeDefined();
  });

  it('authorizes catalogResponseSelection through responseSelector, refuses unauthorized non-response sources, and preserves space switching across navigation', async () => {
    const scopeA = '1'.repeat(64);
    const scopeB = '2'.repeat(64);
    const digest = `sha256:${'9'.repeat(64)}` as Sha256Digest;
    const { fetch, requests } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'GET' && path === '/spaces') {
        return jsonResponse({
          spaces: [
            { scopeId: scopeA, tenant: 't-a', workspace: 'w-a', label: 'Space Alpha' },
            { scopeId: scopeB, tenant: 't-b', workspace: 'w-b', label: 'Space Beta' },
          ],
        });
      }
      if (req.method === 'POST' && path === '/responses/select') {
        const reqScopeKey = req.headers.get('x-stack-scope-key');
        const fullName =
          reqScopeKey === scopeB ? 'Grace Hopper (Beta)' : 'Grace Hopper (Alpha)';
        return jsonResponse({
          status: 'available',
          value: { applicant: { fullName } },
          records: [
            {
              responseId: reqScopeKey === scopeB ? 'resp-beta-1' : 'resp-alpha-1',
              definitionVersion: RESPONDENT_DEFINITION.version,
              responseHash: digest,
            },
          ],
          valueDigest: digest,
          none: false,
          pinned: false,
        });
      }
      if (req.method === 'GET' && path === '/runtime/forms/respondent') {
        return jsonResponse({ form_id: 'respondent', form_version_id: 'fv-resp-1' });
      }
      return problemResponse(404, 'not found');
    });

    const fixture = await createFixture({ catalogSourceMode: 'response', singletonSubject: true });
    const responseSelector = new HttpResponseSelector({
      baseUrl: 'https://api.example.test',
      scopeKey: parseScopeKey(scopeA),
      scopeKeys: { [scopeA]: parseScopeKey(scopeA), [scopeB]: parseScopeKey(scopeB) },
      fetchImpl: fetch,
    });
    const draftPort = new HttpDraftPort({
      baseUrl: 'https://api.example.test',
      defaultScopeKey: parseScopeKey(scopeA),
      scopeKeys: { [scopeA]: parseScopeKey(scopeA), [scopeB]: parseScopeKey(scopeB) },
      fetchImpl: fetch,
      resolveForm: async () => ({ formId: 'respondent', formVersionId: 'fv-resp-1' }),
    });
    const grantedSpaces = new HttpGrantedSpacesAdapter({
      baseUrl: 'https://api.example.test',
      fetchImpl: fetch,
    });
    const wiredComposition: Composition = {
      ...fixture.composition,
      responseSelector,
      draftPort,
      grantedSpaces,
    };

    window.history.replaceState({}, '', '/apply');
    const first = render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={wiredComposition}
        formCompositionFactory={fixture.formCompositionFactory}
        config={publicPortalProfile}
        preferredLocales={['en']}
      />,
    );

    const spaceSelect = (await screen.findByRole(
      'combobox',
      { name: /Workspace space/i },
      { timeout: 10000 },
    )) as HTMLSelectElement;
    expect(spaceSelect.value).toBe(scopeA);

    await waitFor(
      () => {
        expect(
          (screen.getByRole('textbox', { name: /Full name/ }) as HTMLInputElement).value,
        ).toBe('Grace Hopper (Alpha)');
      },
      { timeout: 10000 },
    );

    fireEvent.change(spaceSelect, { target: { value: scopeB } });
    await waitFor(() => {
      expect(window.location.search).toBe(`?space=${scopeB}`);
    });

    await waitFor(
      () => {
        expect(
          (screen.getByRole('textbox', { name: /Full name/ }) as HTMLInputElement).value,
        ).toBe('Grace Hopper (Beta)');
      },
      { timeout: 10000 },
    );

    // Fill only the other required fields so Full name proves it stayed prefilled from responseSelector (scopeB).
    fireEvent.change(screen.getByRole('textbox', { name: /Email address/ }), {
      target: { value: 'grace@example.test' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: /Preferred contact method/ }), {
      target: { value: 'email' },
    });
    fireEvent.change(screen.getAllByRole('textbox', { name: /Member name/ })[0]!, {
      target: { value: 'Grace Hopper (Beta)' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    await screen.findByRole('heading', { name: 'Your receipt', level: 1 });
    expect(window.location.pathname).toBe('/receipt/CASE-301');
    expect(window.location.search).toBe(`?space=${scopeB}`);
    expect(JSON.stringify(fixture.submit.mock.calls.at(-1)?.[0])).toContain(
      'Grace Hopper (Beta)',
    );

    const receiptRegion = await screen.findByRole('region', { name: 'Submission receipt' });
    expect(await within(receiptRegion).findByText('CASE-301')).toBeDefined();
    expect(await within(receiptRegion).findByText('accepted')).toBeDefined();

    const selectCalls = requests.filter((r) => new URL(r.url).pathname === '/responses/select');
    expect(selectCalls).toHaveLength(2);
    expect(selectCalls[0]?.headers.get('x-stack-scope-key')).toBe(scopeA);
    expect(selectCalls[0]?.body).toMatchObject({
      kind: 'catalog',
      sourceRef: 'response:prefill',
    });
    expect(selectCalls[1]?.headers.get('x-stack-scope-key')).toBe(scopeB);
    expect(selectCalls[1]?.body).toMatchObject({
      kind: 'catalog',
      sourceRef: 'response:prefill',
    });

    first.unmount();

    // Deep-link/reload on ?space=scopeB must initialize directly in scopeB without snapping back to scopeA.
    const countBeforeDeepLink = requests.filter((r) => new URL(r.url).pathname === '/responses/select').length;
    window.history.replaceState({}, '', `/apply?space=${scopeB}`);
    const deepLinked = render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={wiredComposition}
        formCompositionFactory={fixture.formCompositionFactory}
        config={publicPortalProfile}
        preferredLocales={['en']}
      />,
    );
    const deepLinkedSelect = (await screen.findByRole(
      'combobox',
      { name: /Workspace space/i },
      { timeout: 10000 },
    )) as HTMLSelectElement;
    expect(deepLinkedSelect.value).toBe(scopeB);
    expect(window.location.search).toBe(`?space=${scopeB}`);
    await waitFor(
      () => {
        expect(
          (screen.getByRole('textbox', { name: /Full name/ }) as HTMLInputElement).value,
        ).toBe('Grace Hopper (Beta)');
      },
      { timeout: 10000 },
    );
    const deepLinkCalls = requests
      .filter((r) => new URL(r.url).pathname === '/responses/select')
      .slice(countBeforeDeepLink);
    expect(deepLinkCalls).toHaveLength(1);
    expect(deepLinkCalls[0]?.headers.get('x-stack-scope-key')).toBe(scopeB);
    deepLinked.unmount();

    // Verify unauthorized non-response source is refused fail-closed even with responseSelector wired.
    const countBeforeUnauthorized = requests.filter((r) => new URL(r.url).pathname === '/responses/select').length;
    const unauthorizedFixture = await createFixture({ catalogSourceMode: 'unauthorized', singletonSubject: true });
    const unauthorizedComposition: Composition = {
      ...unauthorizedFixture.composition,
      responseSelector,
      draftPort,
      grantedSpaces,
    };
    window.history.replaceState({}, '', `/apply?space=${scopeB}`);
    render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={unauthorizedComposition}
        formCompositionFactory={unauthorizedFixture.formCompositionFactory}
        config={publicPortalProfile}
        preferredLocales={['en']}
      />,
    );

    await waitFor(() => {
      expect(document.querySelector('[data-admission-status="failure"]')).not.toBeNull();
    });
    expect(screen.queryByRole('textbox', { name: /Full name/ })).toBeNull();
    expect(requests.filter((r) => new URL(r.url).pathname === '/responses/select')).toHaveLength(
      countBeforeUnauthorized,
    );
  });

  it('keeps grantedSpaces undefined on anonymous createRespondentSurfaceComposition, uses target Definition URL for anonymous sessions, and navigates cleanly to /receipt/{caseRef}', async () => {
    const scopeKey = parseScopeKey('3'.repeat(64));
    const { fetch, requests } = recordingFetch((req) => {
      const path = new URL(req.url).pathname;
      if (req.method === 'GET' && path === '/spaces') {
        return problemResponse(401, 'unauthorized');
      }
      if (req.method === 'POST' && path === '/runtime/forms/demo-intake/sessions/anonymous') {
        return jsonResponse({
          session_id: 'sess-resp-1',
          session_token: 'tok-resp-anon',
          subject_ref: 'anon:resp-1',
          form_id: 'demo-intake',
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        });
      }
      if (req.method === 'GET' && path === '/runtime/forms/demo-intake') {
        return jsonResponse({
          form_id: 'demo-intake',
          form_version_id: 'fv-demo-1',
        });
      }
      if (req.method === 'POST' && path === '/runtime/forms/demo-intake/drafts') {
        return problemResponse(404, 'absent');
      }
      return problemResponse(404, 'not found');
    });

    const anonBundleConfig: RespondentSurfaceBundleConfig = {
      ...bundleConfig,
      verification: {
        ...bundleConfig.verification,
        keys: [
          {
            kid: bundleConfig.verification.keys[0]!.kid,
            publicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          },
        ],
      },
    };
    const anonConfig = resolveActiveConfig(publicPortalProfile, {
      formspecServerUrl: 'https://api.example.test',
      scopeKey,
      surfaceBundle: anonBundleConfig,
    });
    const { composition: builtAnonComposition } = createRespondentSurfaceComposition(anonConfig, {
      fetchImpl: fetch,
    });
    expect(builtAnonComposition.grantedSpaces).toBeUndefined();

    await expect(
      builtAnonComposition.draftPort!.load(
        {
          scope: scopeKey,
          definitionUrl: RESPONDENT_DEFINITION.url,
        },
        RESPONDENT_DEFINITION.version,
      ),
    ).resolves.toEqual({ status: 'absent' });
    expect(requests.some((r) => new URL(r.url).pathname === '/spaces')).toBe(false);
    expect(
      requests.some((r) => new URL(r.url).pathname === '/runtime/forms/demo-intake/sessions/anonymous'),
    ).toBe(true);
    expect(
      requests.some((r) => new URL(r.url).pathname.includes('api.example.test')),
    ).toBe(false);

    const fixture = await createFixture({ singletonSubject: true });
    const wiredAnonComposition: Composition = {
      ...fixture.composition,
      draftPort: builtAnonComposition.draftPort,
      responseSelector: builtAnonComposition.responseSelector,
      grantedSpaces: builtAnonComposition.grantedSpaces,
    };

    window.history.replaceState({}, '', '/apply');
    render(
      <VerifiedRespondentSurface
        bundleConfig={bundleConfig}
        composition={wiredAnonComposition}
        formCompositionFactory={fixture.formCompositionFactory}
        config={anonConfig}
        preferredLocales={['en']}
      />,
    );

    await screen.findByRole('textbox', { name: /Full name/ }, { timeout: 10000 });
    expect(screen.queryByRole('combobox', { name: /Workspace space/i })).toBeNull();
    fillRequiredForm('Katherine Johnson');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    await screen.findByRole('heading', { name: 'Your receipt', level: 1 });
    expect(window.location.pathname).toBe('/receipt/CASE-301');
    expect(await screen.findByText('CASE-301')).toBeDefined();
    expect(await screen.findByText('accepted')).toBeDefined();
  });
});

interface FixtureOptions {
  readonly pendingFirstSubmit?: boolean;
  readonly appLocaleVersion?: '2.0' | '2.1';
  readonly singletonSubject?: boolean;
  readonly keyedSubject?: boolean;
  readonly catalogSourceMode?: 'default' | 'response' | 'unauthorized';
}

interface Fixture {
  readonly snapshot: SurfaceBundleSnapshot;
  readonly source: SurfaceBundleSource;
  readonly verifier: SurfaceBundleVerifier;
  readonly composition: Composition;
  readonly formCompositionFactory: (definitionUrl: string) => Composition;
  readonly acquire: ReturnType<typeof vi.fn>;
  readonly verify: ReturnType<typeof vi.fn>;
  readonly commitRelease: ReturnType<typeof vi.fn>;
  readonly definitionSourceGet: ReturnType<typeof vi.fn>;
  readonly draftLoad: ReturnType<typeof vi.fn>;
  readonly draftSave: ReturnType<typeof vi.fn>;
  readonly submit: ReturnType<typeof vi.fn>;
  readonly rejectFirstSubmit?: (error: unknown) => void;
}

async function createFixture(options: FixtureOptions = {}): Promise<Fixture> {
  const snapshot = await createSurfaceBundleSnapshot(
    new TextEncoder().encode('verified-respondent-bundle'),
    {
      adapterId: 'urn:formspec-web:test:source@1',
      requestedLocator: bundleConfig.locator,
      resolvedLocator: bundleConfig.locator,
      acquiredAt: CHECKED_AT,
      responseStatus: 200,
    },
  );
  const acquire = vi.fn(async () => snapshot);
  const verify = vi.fn(async () => verifiedResult(snapshot, options));
  const commitRelease = vi.fn(async () => ({
    status: 'committed' as const,
    releaseCommit: 'not-required' as const,
    snapshotIdentity: snapshot.identity,
  }));
  const source: SurfaceBundleSource = { acquire };
  const verifier: SurfaceBundleVerifier = { verify, commitRelease };
  const definitionSourceGet = vi.fn(async () => {
    throw new Error('Resolved Surface forms must not refetch the Definition');
  });
  const draftStore = stubDraftStore();
  const draftLoad = vi.fn(draftStore.load.bind(draftStore));
  const draftSave = vi.fn(draftStore.save.bind(draftStore));
  let rejectFirstSubmit: ((error: unknown) => void) | undefined;
  const submit = vi.fn(async () => {
    if (options.pendingFirstSubmit && submit.mock.calls.length === 1) {
      return new Promise<never>((_resolve, reject) => {
        rejectFirstSubmit = reject;
      });
    }
    return {
      referenceNumber: 'CASE-301',
      acceptedAt: CHECKED_AT,
      status: 'accepted' as const,
      trackingUri: 'https://status.example.gov/CASE-301',
    };
  });
  const base = createTestComposition({ definition: testDefinition });
  const composition: Composition = {
    ...base,
    initialDefinitionUrl: RESPONDENT_DEFINITION.url,
    definitionSource: {
      getDefinition: definitionSourceGet,
    },
    draftStore: {
      ...draftStore,
      load: draftLoad,
      save: draftSave,
    },
    identityProvider: stableAnonymousIdentityProvider(),
    submitTransport: { submit },
    surfaceBundleSource: source,
    surfaceBundleVerifier: verifier,
  };
  return {
    snapshot,
    source,
    verifier,
    composition,
    formCompositionFactory: vi.fn((definitionUrl: string) => {
      expect(definitionUrl).toBe(RESPONDENT_DEFINITION.url);
      return composition;
    }),
    acquire,
    verify,
    commitRelease,
    definitionSourceGet,
    draftLoad,
    draftSave,
    submit,
    get rejectFirstSubmit() {
      return rejectFirstSubmit;
    },
  };
}

function stableAnonymousIdentityProvider(): IdentityProvider {
  const option: IdpOption = { kind: 'anonymous', minAssurance: 'L1' };
  const claim: IdentityClaim = {
    provider: 'test-anonymous',
    adapter: 'test-identity-provider@1',
    subjectRef: 'anonymous:verified-respondent-session',
    credentialType: 'other',
    subjectBinding: 'respondent',
    assuranceLevel: 'L1',
    privacyTier: 'anonymous',
  };
  const listeners = new Set<(current: IdentityClaim | null) => void>();
  let current: IdentityClaim | null = null;

  return {
    async discover() {
      return [option];
    },
    async authenticate() {
      current = claim;
      for (const listener of listeners) {
        listener(current);
      }
      return current;
    },
    async revoke() {
      current = null;
      for (const listener of listeners) {
        listener(current);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(current);
      return () => listeners.delete(listener);
    },
  };
}

function verifiedResult(
  snapshot: SurfaceBundleSnapshot,
  options: FixtureOptions,
): SurfaceBundleVerifiedResult {
  return {
    status: 'verified',
    snapshotIdentity: snapshot.identity,
    payload: signedPayload(options),
    provenance: {
      adapterId: 'urn:formspec-web:test:verifier@1',
      snapshotIdentity: snapshot.identity,
      source: snapshot.evidence,
      checkedAt: CHECKED_AT,
      signedPayloadDigest: 'sha256:respondent-payload',
      integrityReceipt: {
        result: 'verified',
        method: uri('urn:formspec:sig-method:ed25519-cose-sign1@1'),
        methodRegistryVersion: semVer('1.0.0'),
        adapter: {
          id: uri('urn:formspec:test:webcrypto@1'),
          version: semVer('1.0.0'),
        },
        key: { ref: kidOrThumbprint('cmVzcG9uZGVudC1rZXk') },
        verifiedAt: CHECKED_AT,
      },
      trust: {
        status: 'authorized',
        kid: 'cmVzcG9uZGVudC1rZXk',
        publisherId: PUBLISHER,
        publisherDisplayName: 'Example Benefits Publisher',
        appId: APP,
        methodUri: 'urn:formspec:sig-method:ed25519-cose-sign1@1',
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
        revoked: false,
      },
      release: {
        status: 'current',
        mode: 'pinned',
        releaseId: 'respondent-2026-07-28',
        sequence: 1,
        digest: 'sha256:respondent-payload',
      },
    },
    releasePrecondition: {} as SurfaceBundleReleasePrecondition,
  };
}

function signedPayload({ appLocaleVersion = '2.1', singletonSubject, keyedSubject, catalogSourceMode }: FixtureOptions): SurfaceBundleSignedPayloadV1 {
  const shellKeys = appLocaleVersion === '2.0'
    ? locale20Schema.$defs.SurfaceShellStringKey.enum
    : SURFACE_STRING_KEYS.map((key) => `${SURFACE_LOCALE_KEY_PREFIX}${key}`);
  const shellStrings = Object.fromEntries(shellKeys.map((key) => [
    key,
    key === `${SURFACE_LOCALE_KEY_PREFIX}transitionContinue`
      ? 'Continue to {{$target}}'
      : `Respondent ${key.slice(SURFACE_LOCALE_KEY_PREFIX.length)}`,
  ]));
  return {
    profile: 'formspec-surface-bundle-signing-v1',
    publisher: { id: PUBLISHER },
    release: { id: 'respondent-2026-07-28', sequence: 1 },
    manifest: {
      $formspecBundle: '2.4',
      id: APP,
      version: '1.0.0',
      title: 'Verified benefits application',
      definitions: [{
        url: RESPONDENT_DEFINITION.url,
        version: RESPONDENT_DEFINITION.version,
      }],
      responseActions: { url: ACTIONS, version: '1.0.0' },
      theme: { url: THEME, version: '1.0.0' },
      registries: [{ url: REGISTRY, version: '1.0.0' }],
      surfaces: [{ url: SURFACE, version: '1.0.0' }],
      entrySurface: SURFACE,
      dataSources: [{ url: DATA, version: '1.0.0' }],
      locales: [{ url: LOCALE, version: '1.0.0', locale: 'en' }],
      modules: [{ id: MODULE, version: '1.0.0' }],
    },
    documents: {
      [RESPONDENT_DEFINITION.url]: singletonSubject || keyedSubject
        ? { ...RESPONDENT_DEFINITION, subject: {
            ...FILING_SUBJECT,
            keys: keyedSubject ? { year: { dataType: 'integer' } } : {},
          } }
        : RESPONDENT_DEFINITION,
      [ACTIONS]: {
        $formspecResponseActions: '1.0',
        version: '1.0.0',
        targetDefinition: { url: RESPONDENT_DEFINITION.url },
        actions: [{
          id: 'submit-intake',
          intent: 'submit',
          label: { literal: 'Submit' },
          effects: [{ type: 'hostEvent', eventName: 'formspec-submit' }],
        }],
      },
      [THEME]: {
        $formspecTheme: '1.0',
        url: THEME,
        version: '1.0.0',
        name: 'respondent-tenant',
        targetDefinition: { url: RESPONDENT_DEFINITION.url },
        tokens: { 'color.primary': TENANT_COLOR },
      },
      [REGISTRY]: {
        $formspecRegistry: '1.1',
        publisher: { name: 'Example Benefits Agency' },
        published: '2026-07-28T00:00:00.000Z',
        entries: [
          {
            name: MODULE,
            category: 'module',
            version: '1.0.0',
            status: 'stable',
            description: 'Public respondent widgets.',
            compatibility: { formspecVersion: '>=1.0.0 <2.0.0' },
            contributes: ['x-receipt-panel'],
          },
          {
            name: 'x-receipt-panel',
            category: 'widget',
            version: '1.0.0',
            status: 'stable',
            description: 'Shows the authenticated submission receipt.',
            compatibility: { formspecVersion: '>=1.0.0 <2.0.0' },
            widgetShape: {
              widgetName: 'ReceiptPanel',
              dataInputs: [{ name: 'receipt', required: true }],
            },
          },
        ],
      },
      [SURFACE]: {
        $formspecSurface: '0.2',
        id: 'respondent',
        modules: [{ id: MODULE, version: '1.0.0' }],
        entry: 'apply',
        routes: [
          {
            id: 'apply',
            path: keyedSubject ? '/apply/{year}' : '/apply',
            ...(keyedSubject && { params: [{ name: 'year', type: 'string' }] }),
            title: 'Apply for benefits',
            routeClass: 'intake',
            slots: [{
              id: 'form',
              slotType: 'definition-form',
              binding: {
                definitionRef: RESPONDENT_DEFINITION.url,
                ...(keyedSubject && { subjectKeys: { year: 'year' } }),
                ...(catalogSourceMode === 'response' && {
                  initialData: { catalogRef: DATA, sourceRef: 'response:prefill' },
                }),
              },
            }],
            transitions: [{
              trigger: 'submit-intake',
              to: 'receipt',
              params: { caseRef: 'caseRef' },
            }],
          },
          {
            id: 'receipt',
            path: '/receipt/{caseRef}',
            params: [{ name: 'caseRef', type: 'string' }],
            title: 'Your receipt',
            routeClass: 'proof',
            slots: [{
              id: 'receipt-panel',
              title: 'Submission receipt',
              slotType: 'module-widget',
              binding: {
                moduleId: MODULE,
                widgetName: 'ReceiptPanel',
                dataBindings: {
                  receipt: {
                    catalogRef: DATA,
                    sourceRef: 'resource:receipt',
                  },
                },
              },
            }],
          },
        ],
      },
      [DATA]: {
        $formspecDataSources: '1.0',
        id: DATA,
        version: '1.0.0',
        sources: [
          {
            id: 'resource:receipt',
            kind: 'document-resource',
            owner: 'host',
            scope: 'route',
            availability: {
              level: 'slot',
              surfaceRef: SURFACE,
              routeRef: 'receipt',
              slotId: 'receipt-panel',
            },
            runtime: {
              delivery: 'snapshot',
              cache: { mode: 'none' },
              authorizationBoundary: 'host',
              failureMode: 'block-render',
              provenance: {
                kind: 'document-resource',
                source: RESOURCE,
              },
            },
            schema: {
              type: 'object',
              required: ['caseRef', 'facts'],
              additionalProperties: false,
              properties: {
                caseRef: { type: 'string' },
                receiptId: { type: 'string' },
                submittedAt: { type: 'string' },
                fingerprint: { type: 'string' },
                facts: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: ['label', 'value'],
                    additionalProperties: false,
                    properties: {
                      label: { type: 'string' },
                      value: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
          ...(catalogSourceMode === 'response'
            ? [{
                id: 'response:prefill',
                kind: 'definition-response',
                owner: 'formspec',
                scope: 'definition',
                availability: {
                  level: 'slot',
                  surfaceRef: SURFACE,
                  routeRef: 'apply',
                  slotId: 'form',
                },
                runtime: {
                  delivery: 'snapshot',
                  cache: { mode: 'none' },
                  authorizationBoundary: 'formspec-session',
                  failureMode: 'block-render',
                  provenance: {
                    kind: 'definition-response',
                    source: 'formspec-server',
                  },
                },
                responseSelection: {
                  definition: { url: RESPONDENT_DEFINITION.url },
                  subject: [],
                  status: 'completed',
                  cardinality: 'latest',
                  whenNone: 'empty',
                  pin: 'none',
                },
                schema: {
                  type: 'object',
                  required: ['applicant'],
                  additionalProperties: false,
                  properties: {
                    applicant: {
                      type: 'object',
                      required: ['fullName'],
                      additionalProperties: false,
                      properties: {
                        fullName: { type: 'string' },
                      },
                    },
                  },
                },
              }]
            : []),
          ...(catalogSourceMode === 'unauthorized'
            ? [{
                id: 'resource:unauthorized',
                kind: 'document-resource',
                owner: 'host',
                scope: 'route',
                availability: {
                  level: 'slot',
                  surfaceRef: SURFACE,
                  routeRef: 'receipt',
                  slotId: 'receipt-panel',
                },
                runtime: {
                  delivery: 'snapshot',
                  cache: { mode: 'none' },
                  authorizationBoundary: 'host',
                  failureMode: 'block-render',
                  provenance: {
                    kind: 'document-resource',
                    source: 'https://unauthorized.example.test/foreign-receipt',
                  },
                },
                schema: { type: 'object' },
              }]
            : []),
        ],
      },
      [LOCALE]: {
        $formspecLocale: appLocaleVersion,
        url: LOCALE,
        version: '1.0.0',
        locale: 'en',
        target: { kind: 'app', url: APP },
        strings: shellStrings,
      },
    },
  } as unknown as SurfaceBundleSignedPayloadV1;
}

const bundleConfig: RespondentSurfaceBundleConfig = {
  locator: 'https://bundles.example.gov/respondent.cose',
  allowedOrigins: ['https://bundles.example.gov'],
  maxBytes: 1_000_000,
  timeoutMs: 15_000,
  redirectPolicy: 'refuse',
  starterModuleId: MODULE,
  receiptResourceUrl: RESOURCE,
  verification: {
    expectedAppId: APP,
    methodRegistry: {
      version: '1.0.0',
      entries: [{
        id: 'urn:formspec:sig-method:ed25519-cose-sign1@1',
        suite: 'Ed25519',
        wire: 'COSE_Sign1',
        alg: -8,
        status: 'registered',
      }],
    },
    keys: [{ kid: 'cmVzcG9uZGVudC1rZXk', publicKey: 'cHVibGljLWtleQ' }],
    authorities: [{
      kid: 'cmVzcG9uZGVudC1rZXk',
      publisherId: PUBLISHER,
      publisherDisplayName: 'Example Benefits Publisher',
      appIds: [APP],
      methods: ['urn:formspec:sig-method:ed25519-cose-sign1@1'],
      validFrom: '2026-01-01T00:00:00.000Z',
      validUntil: '2027-01-01T00:00:00.000Z',
      revoked: false,
    }],
    pinnedReleases: [{
      digest: 'sha256:respondent-payload',
      releaseId: 'respondent-2026-07-28',
    }],
  },
};

function fillRequiredForm(fullName: string): void {
  fireEvent.change(screen.getByRole('textbox', { name: /Full name/ }), {
    target: { value: fullName },
  });
  fireEvent.change(screen.getByRole('textbox', { name: /Email address/ }), {
    target: { value: 'ada@example.test' },
  });
  fireEvent.change(screen.getByRole('combobox', { name: /Preferred contact method/ }), {
    target: { value: 'email' },
  });
  fireEvent.change(screen.getAllByRole('textbox', { name: /Member name/ })[0]!, {
    target: { value: fullName },
  });
}

function styleValues(element: HTMLElement | null): string[] {
  if (!element) return [];
  return Array.from(
    { length: element.style.length },
    (_, index) => element.style.getPropertyValue(element.style[index] ?? ''),
  );
}

function definitionWithoutLegacyPresentation(
  definition: typeof demoSampleForm,
): typeof demoSampleForm {
  const copy = structuredClone(definition);
  const strip = (items: unknown[]): void => {
    for (const value of items) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
      const item = value as Record<string, unknown>;
      delete item.presentation;
      if (Array.isArray(item.children)) strip(item.children);
    }
  };
  strip(copy.items as unknown[]);
  return copy;
}
