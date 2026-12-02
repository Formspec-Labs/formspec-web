import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultFetch, type FetchLike } from '../adapters/http/http-client.ts';
import type { OidcClientConfig } from '../config/types.ts';
import { createOidcIdentityBinding, type IdentityBinding } from './oidc.ts';

export interface UseHostedOidcSessionOptions {
  readonly bearerToken?: string;
  readonly onError?: (error: Error) => void;
  readonly createIdentityBinding?: (config: OidcClientConfig) => IdentityBinding;
}

export interface HostedOidcSessionState {
  readonly isConfigured: boolean;
  readonly subject: string | undefined;
  readonly authGeneration: number;
  readonly isCurrentIdentity: () => boolean;
  readonly accessTokenProvider: () => Promise<string | undefined>;
  readonly signIn: () => Promise<void>;
  readonly signOut: () => Promise<void>;
}

export function useHostedOidcSession(
  oidcConfig: OidcClientConfig | undefined, options?: UseHostedOidcSessionOptions,
): HostedOidcSessionState {
  const { bearerToken, onError } = options ?? {};
  const bindingFactory = options?.createIdentityBinding ?? createOidcIdentityBinding;
  const oidcBinding = useMemo(() => oidcConfig ? bindingFactory(oidcConfig) : undefined, [oidcConfig, bindingFactory]);
  const onErrorRef = useRef(onError);
  const authRef = useRef<{ subject?: string; generation: number }>({ generation: 0 });
  const [auth, setAuth] = useState(authRef.current);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    const session = oidcBinding?.browserAuthSession;
    if (!session) {
      if (authRef.current.subject !== undefined) {
        const next = { subject: undefined, generation: authRef.current.generation + 1 };
        authRef.current = next;
        setAuth(next);
      }
      return;
    }

    let active = true;
    const updateIdentity = (subject: string | undefined) => {
      if (!active || authRef.current.subject === subject) return;
      const next = { subject, generation: authRef.current.generation + 1 };
      authRef.current = next;
      setAuth(next);
    };
    const initAuth = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.has('code') && params.has('state')) {
          await session.completeCallback(window.location.href);
          if (!active) return;
          const url = new URL(window.location.href);
          for (const key of ['code', 'state', 'session_state', 'iss']) url.searchParams.delete(key);
          window.history.replaceState(window.history.state, '', url);
        }
        const state = await session.getSession();
        updateIdentity(state?.subject);
      } catch (err) {
        if (active) onErrorRef.current?.(err instanceof Error ? err : new Error('OIDC sign-in failed'));
      }
    };
    void initAuth();
    const unsubscribe = session.subscribe((state) => updateIdentity(state?.subject));
    return () => {
      active = false;
      unsubscribe();
      session.dispose();
    };
  }, [oidcBinding]);

  const isCurrentIdentity = useCallback(() => authRef.current === auth, [auth]);
  const accessTokenProvider = useCallback(async () => {
    if (!oidcConfig) return bearerToken || undefined;
    if (!auth.subject || !isCurrentIdentity()) return undefined;
    const token = await oidcBinding?.accessToken?.();
    return isCurrentIdentity() ? token : undefined;
  }, [auth.subject, bearerToken, isCurrentIdentity, oidcBinding, oidcConfig]);

  const runSessionAction = async (action: 'begin' | 'logout') => {
    try {
      await oidcBinding?.browserAuthSession?.[action]();
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Sign-in service is unavailable');
      if (onErrorRef.current) onErrorRef.current(error);
      else throw error;
    }
  };

  return {
    isConfigured: oidcConfig !== undefined,
    subject: auth.subject,
    authGeneration: auth.generation,
    isCurrentIdentity,
    accessTokenProvider,
    signIn: () => runSessionAction('begin'),
    signOut: () => runSessionAction('logout'),
  };
}

export function createRetirableWorkspaceFetch(input: {
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
  readonly fetchImpl?: FetchLike;
}): FetchLike {
  return async (requestInput, init) => {
    input.signal.throwIfAborted();
    if (!input.isCurrent()) throw new DOMException('Workspace session retired', 'AbortError');
    init?.signal?.throwIfAborted();
    const signal = init?.signal ? AbortSignal.any([init.signal, input.signal]) : input.signal;
    const response = await (input.fetchImpl ?? defaultFetch())(requestInput, { ...init, signal });
    if (input.signal.aborted || !input.isCurrent()) {
      void response?.body?.cancel?.().catch(() => {});
      throw input.signal.aborted ? input.signal.reason : new DOMException('Workspace session retired', 'AbortError');
    }
    return response;
  };
}

export function readSavedSurfaceAppearance(): 'dark' | 'light' | undefined {
  if (typeof document === 'undefined') return undefined;
  const root = document.documentElement;
  const explicit = root.getAttribute('data-fs-appearance');
  if (explicit === 'light' || explicit === 'dark') return explicit;

  let saved = root.getAttribute('data-fs-saved-appearance');
  try {
    if (typeof window !== 'undefined') saved = window.localStorage.getItem('formspec:surface-appearance:v1') ?? saved;
  } catch {
    // The document can still supply a saved appearance when storage is unavailable.
  }
  return saved === 'light' || saved === 'dark' ? saved : undefined;
}
