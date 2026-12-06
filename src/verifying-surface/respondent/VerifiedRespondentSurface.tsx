import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  catalogResponseSelection,
  matchRoutePath,
  responseSourceLoader,
  type DataSourceAuthorizer,
  type DataSourceLoader,
  type ResolvedBundle,
} from '@formspec-org/surface';
import {
  useBrowserLocation,
  type SurfaceDefinitionFormRenderInput,
} from '@formspec-org/surface-react/core';
import type { FormspecWebConfig, RespondentSurfaceBundleConfig } from '../../config/types.ts';
import type { Composition } from '../../composition/types.ts';
import { createDefaultComposition } from '../../composition/default.ts';
import { HttpResponseSelector } from '../../adapters/http/draft-port.ts';
import type { SubmitConfirmation } from '../../ports/submit-transport.ts';
import type { GrantedSpace } from '../../ports/granted-spaces.ts';
import type { RespondentReceiptReadResult } from '../../adapters/http/response-receipt.ts';
import {
  createGrantedSpacesHostBinding,
  parseActiveSpaceFromHref,
} from '../../shared/granted-spaces.ts';
import { GrantedSpacesBar } from '../../app/GrantedSpacesBar.tsx';
import {
  loadSurfaceBundleSchemaValidators,
  loadCanonicalModulePayloadSchemaResources,
} from '../../adapters/schema/index.ts';
import {
  RespondentDefinitionController,
} from '../../app/RespondentRuntime.tsx';
import {
  VerifyingSurfaceHost,
  type AdmittedSurfaceRenderInput,
} from '../VerifyingSurfaceHost.tsx';
import type { SurfaceBundleValidationProvider } from '../admission.ts';
import { SurfaceVerificationStatus } from '../SurfaceVerificationStatus.tsx';
import { createRespondentDataSourceRuntime, proofRouteAddresses } from './data-sources.ts';
import { localeDocumentsForTarget, useRespondentSurfaceLocale } from './locale.ts';
import {
  createBrowserRespondentReceiptSessionStore,
  receiptRecordFromConfirmation,
  type RespondentReceiptSessionStore,
} from './session-store.ts';
import { respondentWidgetModule } from './widget-module.ts';

export interface VerifiedRespondentSurfaceProps {
  readonly composition: Composition;
  /** Trusted host wiring, selected only after the definition passes Surface admission. */
  readonly formCompositionFactory?: (definitionUrl: string) => Composition;
  readonly config: FormspecWebConfig;
  readonly bundleConfig: RespondentSurfaceBundleConfig;
  readonly sessionStore?: RespondentReceiptSessionStore;
  /** Optional respondent-scoped server receipt reader (`GET /responses/{id}/receipt`) for fresh-device hydration. */
  readonly readServerReceipt?: (caseRef: string) => Promise<RespondentReceiptReadResult>;
  readonly preferredLocales?: readonly string[];
}

export function VerifiedRespondentSurface({
  composition,
  formCompositionFactory,
  config,
  bundleConfig,
  sessionStore: suppliedSessionStore,
  readServerReceipt,
  preferredLocales,
}: VerifiedRespondentSurfaceProps) {
  const [location, rawNavigate] = useBrowserLocation(window.location.pathname);
  const initialSpaceFromUrl = useMemo(
    () =>
      parseActiveSpaceFromHref(
        `${window.location.pathname}${window.location.search}${window.location.hash}`,
      ),
    [],
  );
  const spacesBinding = useMemo(
    () =>
      composition.grantedSpaces
        ? createGrantedSpacesHostBinding({
            port: composition.grantedSpaces,
            initialScopeId: initialSpaceFromUrl,
          })
        : undefined,
    [composition.grantedSpaces, initialSpaceFromUrl],
  );
  const [grantedSpaces, setGrantedSpaces] = useState<readonly GrantedSpace[]>(() =>
    spacesBinding ? spacesBinding.getGrantedSpaces() : [],
  );
  const [activeScopeId, setActiveScopeId] = useState<string | undefined>(() =>
    spacesBinding ? spacesBinding.getActiveScopeId() : undefined,
  );
  const [spacesLoaded, setSpacesLoaded] = useState(!spacesBinding);

  useEffect(() => {
    if (!spacesBinding) {
      setGrantedSpaces([]);
      setActiveScopeId(undefined);
      setSpacesLoaded(true);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setSpacesLoaded(false);
    void spacesBinding.load(controller.signal).then(() => {
      if (cancelled) return;
      setGrantedSpaces(spacesBinding.getGrantedSpaces());
      setActiveScopeId(spacesBinding.getActiveScopeId());
      setSpacesLoaded(true);
    }).catch(() => {
      if (cancelled) return;
      setGrantedSpaces([]);
      setActiveScopeId(undefined);
      setSpacesLoaded(true);
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [spacesBinding]);

  const resolveNavigationHref = useMemo(() => {
    if (!spacesBinding || !spacesLoaded) return undefined;
    const binding = spacesBinding;
    const currentScope = activeScopeId;
    void grantedSpaces.length;
    return (href: string) => binding.resolveWorkspaceHref(href, currentScope);
  }, [spacesBinding, spacesLoaded, activeScopeId, grantedSpaces]);

  const navigate = useCallback(
    (href: string) => {
      if (!spacesBinding) {
        return rawNavigate(href);
      }
      const resolved = spacesBinding.resolveWorkspaceHref(href);
      if (resolved === undefined) {
        return false;
      }
      return rawNavigate(resolved);
    },
    [spacesBinding, rawNavigate],
  );

  const selectSpace = useCallback(
    (scopeId: string) => {
      if (!spacesBinding) return;
      const selection = spacesBinding.selectSpace(scopeId);
      if (selection.status !== 'selected') return;
      setActiveScopeId(selection.space.scopeId);
      const currentTarget = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const nextHref = spacesBinding.resolveWorkspaceHref(currentTarget, selection.space.scopeId);
      if (nextHref !== undefined) {
        rawNavigate(nextHref);
      }
    },
    [spacesBinding, rawNavigate],
  );

  const sessionStore = useMemo(
    () => suppliedSessionStore ?? createBrowserRespondentReceiptSessionStore(),
    [suppliedSessionStore],
  );
  const validation = useMemo<SurfaceBundleValidationProvider>(
    () => async () => {
      const [schemaValidators, payloadSchemaResources, { withRespondentPublicAppValidation }] = await Promise.all([
        loadSurfaceBundleSchemaValidators(),
        loadCanonicalModulePayloadSchemaResources(),
        import('./public-app-validation.ts'),
      ]);
      return withRespondentPublicAppValidation(
        { schemaValidators, moduleSupport: { payloadSchemaResources } },
        {
          appId: bundleConfig.verification.expectedAppId,
          starterModuleId: bundleConfig.starterModuleId,
          receiptResourceUrl: bundleConfig.receiptResourceUrl,
        },
      );
    },
    [bundleConfig],
  );
  const widgetModules = useMemo(
    () => [respondentWidgetModule(bundleConfig.starterModuleId)],
    [bundleConfig.starterModuleId],
  );

  return (
    <VerifyingSurfaceHost
      composition={composition}
      location={location}
      onNavigate={navigate}
      resolveNavigationHref={resolveNavigationHref}
      request={{ locator: bundleConfig.locator }}
      validation={validation}
      widgetModules={widgetModules}
      renderAdmitted={(input) =>
        spacesBinding && !spacesLoaded ? (
          <main className="fs-surface-admission" role="status" aria-live="polite">
            <SurfaceVerificationStatus
              verification={input.admission.verification}
              snapshot={input.admission.snapshot}
            />
            <p>Loading workspace...</p>
          </main>
        ) : (
          <AdmittedRespondentSurface
            {...input}
            key={input.admission.snapshot.identity}
            composition={composition}
            formCompositionFactory={formCompositionFactory}
            config={config}
            location={location}
            navigate={navigate}
            resolveNavigationHref={resolveNavigationHref}
            grantedSpaces={grantedSpaces}
            activeScopeId={activeScopeId}
            onSelectSpace={selectSpace}
            preferredLocales={preferredLocales}
            receiptResourceUrl={bundleConfig.receiptResourceUrl}
            sessionStore={sessionStore}
            readServerReceipt={readServerReceipt}
          />
        )
      }
    />
  );
}

interface AdmittedRespondentSurfaceProps extends AdmittedSurfaceRenderInput {
  readonly composition: Composition;
  /** Trusted host wiring, selected only after the definition passes Surface admission. */
  readonly formCompositionFactory?: (definitionUrl: string) => Composition;
  readonly config: FormspecWebConfig;
  readonly location: string;
  readonly navigate: (href: string) => void;
  readonly resolveNavigationHref?: (href: string) => string | undefined;
  readonly grantedSpaces: readonly GrantedSpace[];
  readonly activeScopeId?: string;
  readonly onSelectSpace: (scopeId: string) => void;
  readonly receiptResourceUrl: string;
  readonly sessionStore: RespondentReceiptSessionStore;
  readonly readServerReceipt?: ((caseRef: string) => Promise<RespondentReceiptReadResult>) | undefined;
  readonly preferredLocales?: readonly string[];
}

function AdmittedRespondentSurface({
  admission,
  composition,
  formCompositionFactory,
  config,
  location,
  navigate,
  resolveNavigationHref,
  grantedSpaces,
  activeScopeId,
  onSelectSpace,
  preferredLocales,
  receiptResourceUrl,
  renderSurface,
  sessionStore,
  readServerReceipt,
}: AdmittedRespondentSurfaceProps) {
  const payload = admission.verification.payload;
  const appId = payload.manifest.id;
  const releaseIdentity = admission.snapshot.identity;
  const locale = useRespondentSurfaceLocale(payload, preferredLocales);
  const deepLinkCaseRef = useMemo(
    () => receiptCaseRefForLocation(admission.bundle, location),
    [admission.bundle, location],
  );
  const [confirmedCaseRef, setConfirmedCaseRef] = useState<string | undefined>(
    deepLinkCaseRef,
  );
  const routeCaseRef = deepLinkCaseRef ?? confirmedCaseRef;
  const proofRoutes = useMemo(
    () => proofRouteAddresses(admission.bundle),
    [admission.bundle],
  );
  const dataRuntime = useMemo(
    () => createRespondentDataSourceRuntime({
      appId,
      releaseIdentity,
      receiptResourceUrl,
      proofRoutes,
      sessionStore,
      ...(readServerReceipt ? { readServerReceipt } : {}),
    }),
    [
      appId,
      proofRoutes,
      readServerReceipt,
      receiptResourceUrl,
      releaseIdentity,
      sessionStore,
    ],
  );
  const definitionLocales = useMemo(() => {
    const byDefinition = new Map<string, ReturnType<typeof localeDocumentsForTarget>>();
    return (definitionUrl: string) => {
      const cached = byDefinition.get(definitionUrl);
      if (cached) return cached;
      const resolved = localeDocumentsForTarget(payload, {
        kind: 'definition',
        url: definitionUrl,
      });
      byDefinition.set(definitionUrl, resolved);
      return resolved;
    };
  }, [payload]);
  const stableThemeDocuments = useRef(new Map<string, SurfaceDefinitionFormRenderInput['grant']['themeDocument']>());
  const stableRegistryEntries = useRef(
    new Map<string, SurfaceDefinitionFormRenderInput['plan']['registryEntries']>(),
  );

  const onSubmitConfirmed = useCallback((confirmation: SubmitConfirmation) => {
    // Persistence failure must not rewrite an already accepted submission as
    // failed. The receipt loader will expose the unavailable state explicitly.
    sessionStore.write(receiptRecordFromConfirmation(
      appId,
      releaseIdentity,
      confirmation,
    ));
    setConfirmedCaseRef(confirmation.referenceNumber);
  }, [appId, releaseIdentity, sessionStore]);

  const formCompositions = useMemo(() => new Map<string, Composition>(), [config, formCompositionFactory, releaseIdentity]);

  const renderDefinitionForm = useCallback(
    (input: SurfaceDefinitionFormRenderInput): ReactNode => {
      const themeKey = JSON.stringify(input.grant.themeDocument);
      const themeDocument = stableThemeDocuments.current.get(themeKey)
        ?? input.grant.themeDocument;
      stableThemeDocuments.current.set(themeKey, themeDocument);
      const registryKey = JSON.stringify(input.plan.registryEntries);
      const registryEntries = stableRegistryEntries.current.get(registryKey)
        ?? input.plan.registryEntries;
      stableRegistryEntries.current.set(registryKey, registryEntries);
      const definitionUrl = input.plan.definition.url;
      let formComposition = formCompositions.get(definitionUrl);
      if (!formComposition) {
        formComposition = formCompositionFactory?.(definitionUrl)
          ?? createDefaultComposition(config, { initialDefinitionUrl: definitionUrl });
        if (formComposition.initialDefinitionUrl !== definitionUrl) throw new Error('Admitted form composition selection mismatch');
        formCompositions.set(definitionUrl, formComposition);
      }
      return (
        <RespondentDefinitionController
          composition={formComposition}
          config={config}
          form={{
            definition: input.plan.definition,
            themeDocument,
            registryEntries,
            responseActionsDocument: input.responseActionsDocument,
            responseSubject: input.responseSubject,
            ...(input.initialData ? { initialData: input.initialData } : {}),
            localeDocuments: definitionLocales(input.plan.definition.url),
            activeLocale: locale.activeLocale,
            ...(input.onActionCompleted
              ? { onActionCompleted: input.onActionCompleted }
              : {}),
          }}
          onSubmitConfirmed={onSubmitConfirmed}
        />
      );
    },
    [config, definitionLocales, formCompositionFactory, formCompositions, locale.activeLocale, onSubmitConfirmed],
  );

  const activeResponseSelector = useMemo(() => {
    if (!composition.responseSelector) return undefined;
    if (activeScopeId && composition.responseSelector instanceof HttpResponseSelector) {
      return composition.responseSelector.forScope(activeScopeId);
    }
    return composition.responseSelector;
  }, [composition.responseSelector, activeScopeId]);

  const dataSourceLoader = useMemo<DataSourceLoader>(() => {
    if (!activeResponseSelector) return dataRuntime.dataSourceLoader;
    const responseLoader = responseSourceLoader(activeResponseSelector);
    return (request) =>
      request.responseSelection !== undefined
        ? responseLoader(request)
        : dataRuntime.dataSourceLoader(request);
  }, [activeResponseSelector, dataRuntime.dataSourceLoader]);

  const authorizeDataSource = useMemo<DataSourceAuthorizer>(() => {
    if (!activeResponseSelector) return dataRuntime.authorizeDataSource;
    return (request) => {
      const source = request.descriptor.source;
      if (
        request.responseSelection !== undefined &&
        request.descriptor.catalogRef === request.descriptor.catalog.id &&
        source.owner === 'formspec' &&
        source.runtime.authorizationBoundary === 'formspec-session' &&
        catalogResponseSelection(source) !== undefined
      ) {
        return { status: 'authorized' };
      }
      return dataRuntime.authorizeDataSource(request);
    };
  }, [activeResponseSelector, dataRuntime]);

  const readSummaries = useMemo(() => {
    const port = composition.draftPort;
    if (!port) return undefined;
    return (
      queries: Parameters<typeof port.readSummaries>[0],
      input: Parameters<typeof port.readSummaries>[1],
    ) =>
      port.readSummaries(queries, {
        ...input,
        previewScope: input.previewScope ?? activeScopeId ?? config.scopeKey ?? '',
      });
  }, [composition.draftPort, activeScopeId, config.scopeKey]);

  if (locale.status !== 'ready' || !locale.strings) {
    return (
      <main className="fs-surface-admission" role={locale.status === 'unavailable' ? 'alert' : 'status'}>
        <SurfaceVerificationStatus
          verification={admission.verification}
          snapshot={admission.snapshot}
        />
        <h1>
          {locale.status === 'unavailable'
            ? 'This app has no usable language'
            : 'Preparing this app'}
        </h1>
        <p>
          {locale.status === 'unavailable'
            ? 'The verified release did not provide the app language needed to show its controls.'
            : 'The verified app is preparing its language controls.'}
        </p>
      </main>
    );
  }

  return (
    <>
      <GrantedSpacesBar
        spaces={grantedSpaces}
        activeScopeId={activeScopeId}
        onSelectSpace={onSelectSpace}
      />
      <SurfaceLocaleSwitcher
        activeLocale={locale.activeLocale}
        availableLocales={locale.availableLocales}
        onSelect={locale.selectLocale}
      />
      {renderSurface({
        location,
        onNavigate: navigate,
        ...(resolveNavigationHref ? { resolveNavigationHref } : {}),
        routeParams: routeCaseRef ? { caseRef: routeCaseRef } : undefined,
        strings: locale.strings,
        dataSourceLoader,
        ...(readSummaries ? { readSummaries } : {}),
        authorizeDataSource,
        validateDataSourcePayload: dataRuntime.validateDataSourcePayload,
        renderDefinitionForm,
        sessionGeneration: activeScopeId ? `${releaseIdentity}:${activeScopeId}` : releaseIdentity,
        headingBaseLevel: 2,
        showExperienceNeeds: false,
        showThemeNotice: false,
      })}
    </>
  );
}

function SurfaceLocaleSwitcher({
  activeLocale,
  availableLocales,
  onSelect,
}: {
  activeLocale: string;
  availableLocales: readonly string[];
  onSelect: (locale: string) => void;
}) {
  if (availableLocales.length < 2) return null;
  return (
    <div className="fs-surface-locale-switcher" role="group" aria-label="Language">
      {availableLocales.map((locale) => (
        <button
          aria-pressed={activeLocale === locale}
          key={locale}
          type="button"
          onClick={() => onSelect(locale)}
        >
          {locale}
        </button>
      ))}
    </div>
  );
}

function receiptCaseRefForLocation(
  bundle: ResolvedBundle,
  location: string,
): string | undefined {
  for (const surface of bundle.surfaces) {
    for (const route of surface.routes) {
      if (route.routeClass !== 'proof') continue;
      const params = matchRoutePath(route.path, location);
      const caseRef = params?.caseRef;
      if (caseRef) return caseRef;
    }
  }
  return undefined;
}
