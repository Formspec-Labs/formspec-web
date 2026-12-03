import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ResolvedBundle } from '@formspec-org/surface';
import { BrowserSurfaceApp, type SurfaceHostAdapters } from '@formspec-org/surface-react';
import type {
  HostedSurfaceRuntime,
  MultiSpaceHostedSurfaceRuntime,
} from '../composition/hosted-surface.ts';
import type { GrantedSpace } from '../ports/granted-spaces.ts';
import { parseActiveSpaceFromHref } from '../shared/granted-spaces.ts';
import {
  DraftNewerFilingRepinPanel,
  DraftVersionMismatchRecoveryPanel,
  type DraftNewerFilingRepinPanelProps,
  type DraftVersionMismatchRecoveryPanelProps,
} from './DraftRepinPanel.tsx';
import { GrantedSpacesBar } from './GrantedSpacesBar.tsx';

export type HostedSurfaceAppProps = {
  readonly bundle: ResolvedBundle;
  readonly adapterOverrides?: Partial<SurfaceHostAdapters>;
  readonly newerFilingRepin?: Omit<DraftNewerFilingRepinPanelProps, 'draftPort'>;
  readonly versionMismatchRecovery?: Omit<DraftVersionMismatchRecoveryPanelProps, 'draftPort'>;
  readonly spaceSwitcherLabel?: string;
  readonly onSpaceSelected?: (scopeId: string) => void;
  readonly renderFallback?: (status: 'loading' | 'denied' | 'unavailable') => ReactNode;
} & (
  | { readonly runtime: HostedSurfaceRuntime; readonly multiSpace?: never }
  | { readonly multiSpace: MultiSpaceHostedSurfaceRuntime; readonly runtime?: never }
);

/**
 * Domain-neutral hosted Surface shell mounting `<BrowserSurfaceApp>` over shared
 * `DraftPort` / `DraftSession` / `DraftWriter` infrastructure with multi-space isolation
 * and explicit `at-open` / version-mismatch re-pin controls.
 */
export function HostedSurfaceApp({
  bundle,
  runtime,
  multiSpace,
  adapterOverrides,
  newerFilingRepin,
  versionMismatchRecovery,
  spaceSwitcherLabel,
  onSpaceSelected,
  renderFallback,
}: HostedSurfaceAppProps) {
  const [loadStatus, setLoadStatus] = useState<'loading' | 'loaded' | 'denied' | 'unavailable'>(
    multiSpace ? 'loading' : 'loaded',
  );
  const [spaces, setSpaces] = useState<readonly GrantedSpace[]>(() =>
    multiSpace ? multiSpace.spaces.getGrantedSpaces() : [],
  );
  const [activeScopeId, setActiveScopeId] = useState<string | undefined>(() =>
    multiSpace ? multiSpace.spaces.getActiveScopeId() : runtime?.scope,
  );

  useEffect(() => {
    if (!multiSpace) {
      setLoadStatus('loaded');
      setSpaces([]);
      setActiveScopeId(runtime?.scope);
      return;
    }
    const existing = multiSpace.spaces.getGrantedSpaces();
    const initialRequestedSpace =
      typeof window !== 'undefined'
        ? parseActiveSpaceFromHref(
            `${window.location.pathname}${window.location.search}${window.location.hash}`,
          )
        : undefined;
    if (existing.length > 0 && multiSpace.spaces.getActiveScopeId() !== undefined) {
      if (initialRequestedSpace) {
        multiSpace.spaces.selectSpace(initialRequestedSpace);
      }
      setSpaces(existing);
      setActiveScopeId(multiSpace.spaces.getActiveScopeId());
      setLoadStatus('loaded');
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setLoadStatus('loading');
    void multiSpace.spaces
      .load(controller.signal)
      .then((result) => {
        if (cancelled) return;
        if (result.status !== 'loaded') {
          setSpaces([]);
          setActiveScopeId(undefined);
          setLoadStatus(result.status);
          return;
        }
        if (initialRequestedSpace) {
          multiSpace.spaces.selectSpace(initialRequestedSpace);
        }
        setSpaces(multiSpace.spaces.getGrantedSpaces());
        setActiveScopeId(multiSpace.spaces.getActiveScopeId());
        setLoadStatus('loaded');
      })
      .catch(() => {
        if (cancelled) return;
        setSpaces([]);
        setActiveScopeId(undefined);
        setLoadStatus('unavailable');
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [multiSpace, runtime?.scope]);

  useEffect(() => {
    if (!multiSpace || typeof window === 'undefined' || loadStatus !== 'loaded') return;
    const syncUrlToActiveSpace = () => {
      const active = multiSpace.spaces.getActiveScopeId();
      if (!active) return;
      const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const currentFromUrl = parseActiveSpaceFromHref(currentHref);
      if (currentFromUrl !== active) {
        const target = multiSpace.spaces.resolveWorkspaceHref(currentHref, active);
        if (target && target !== currentHref) {
          window.history.replaceState(window.history.state, '', target);
          window.dispatchEvent(new Event('formspec:navigate'));
        }
      }
    };
    const onPopState = () => {
      const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const nextSpace = parseActiveSpaceFromHref(currentHref);
      if (nextSpace) {
        const selected = multiSpace.spaces.selectSpace(nextSpace);
        if (selected.status === 'selected') {
          setActiveScopeId(selected.space.scopeId);
          return;
        }
      }
      syncUrlToActiveSpace();
    };
    syncUrlToActiveSpace();
    window.addEventListener('formspec:navigate', syncUrlToActiveSpace);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('formspec:navigate', syncUrlToActiveSpace);
      window.removeEventListener('popstate', onPopState);
    };
  }, [multiSpace, loadStatus, activeScopeId]);

  const handleSelectSpace = useCallback(
    (scopeId: string) => {
      if (!multiSpace) return;
      const result = multiSpace.spaces.selectSpace(scopeId);
      if (result.status !== 'selected') return;
      setActiveScopeId(result.space.scopeId);
      if (typeof window !== 'undefined') {
        const nextHref = multiSpace.spaces.resolveWorkspaceHref(
          `${window.location.pathname}${window.location.search}${window.location.hash}`,
          result.space.scopeId,
        );
        if (nextHref) {
          window.history.pushState(null, '', nextHref);
          window.dispatchEvent(new Event('formspec:navigate'));
        }
      }
      onSpaceSelected?.(result.space.scopeId);
    },
    [multiSpace, onSpaceSelected],
  );

  const activeRuntime = multiSpace ? multiSpace.runtimeForSpace(activeScopeId ?? '') ?? multiSpace.activeRuntime() : runtime;

  const adapters = useMemo<SurfaceHostAdapters | undefined>(() => {
    if (!activeRuntime) return undefined;
    const base = activeRuntime.adapters;
    const baseDraftStorage = adapterOverrides?.draftStorage ?? base.draftStorage;
    const overrideExtensionFunctions =
      adapterOverrides?.extensionFunctions
      ?? baseDraftStorage?.extensionFunctions
      ?? base.extensionFunctions;
    const overrideExtensionConstraints =
      adapterOverrides?.extensionConstraints
      ?? baseDraftStorage?.extensionConstraints
      ?? base.extensionConstraints;
    const mergedDraftStorage = baseDraftStorage
      ? {
          ...baseDraftStorage,
          ...(overrideExtensionFunctions !== undefined
            ? { extensionFunctions: overrideExtensionFunctions }
            : {}),
          ...(overrideExtensionConstraints !== undefined
            ? { extensionConstraints: overrideExtensionConstraints }
            : {}),
        }
      : undefined;
    return {
      ...base,
      ...adapterOverrides,
      ...(mergedDraftStorage !== undefined ? { draftStorage: mergedDraftStorage } : {}),
      sessionGeneration: adapterOverrides?.sessionGeneration ?? activeRuntime.scope,
    };
  }, [activeRuntime, adapterOverrides]);

  if (!multiSpace && (!runtime || !adapters)) {
    return null;
  }

  if (multiSpace && loadStatus === 'loading') {
    if (renderFallback) return <>{renderFallback('loading')}</>;
    return (
      <p className="fs-hosted-surface__status" role="status">
        Loading workspace...
      </p>
    );
  }

  if (multiSpace && (loadStatus !== 'loaded' || !activeRuntime || !adapters)) {
    const status = loadStatus === 'denied' ? 'denied' : 'unavailable';
    if (renderFallback) return <>{renderFallback(status)}</>;
    return (
      <section className="fs-hosted-surface__error" role="alert" data-workspace-status={status}>
        <p>
          {status === 'denied'
            ? 'You do not have access to any workspace space.'
            : 'No granted workspace space is currently available.'}
        </p>
      </section>
    );
  }

  if (!activeRuntime || !adapters) return null;

  return (
    <div className="fs-hosted-surface" data-active-space={activeRuntime.scope}>
      {multiSpace ? (
        <GrantedSpacesBar
          spaces={spaces}
          activeScopeId={activeScopeId}
          onSelectSpace={handleSelectSpace}
          label={spaceSwitcherLabel}
        />
      ) : null}

      {newerFilingRepin ? (
        <DraftNewerFilingRepinPanel
          {...newerFilingRepin}
          draftPort={activeRuntime.draftPort}
        />
      ) : null}

      {versionMismatchRecovery ? (
        <DraftVersionMismatchRecoveryPanel
          {...versionMismatchRecovery}
          draftPort={activeRuntime.draftPort}
        />
      ) : null}

      <BrowserSurfaceApp bundle={bundle} adapters={adapters} />
    </div>
  );
}
