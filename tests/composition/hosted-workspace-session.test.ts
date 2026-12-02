import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '../../src/adapters/http/http-client.ts';
import {
  createRetirableWorkspaceFetch,
  readSavedSurfaceAppearance,
  useHostedOidcSession,
} from '../../src/composition/hosted-workspace-session.ts';
import type { IdentityBinding } from '../../src/composition/oidc.ts';
import type { OidcClientConfig } from '../../src/config/types.ts';
import type { BrowserAuthSession, BrowserAuthSessionState } from '../../src/ports/browser-auth-session.ts';

const config: OidcClientConfig = {
  issuer: 'https://identity.example',
  clientId: 'workspace',
  minAssurance: 'L1',
};
const appearanceKey = 'formspec:surface-appearance:v1';

function sessionState(subject: string): BrowserAuthSessionState {
  return { issuer: config.issuer, subject, expiresAt: '2030-01-01T00:00:00Z', revision: 1 };
}

function mockIdentity(initialState: BrowserAuthSessionState | null = null) {
  let listener: ((state: BrowserAuthSessionState | null) => void) | undefined;
  const unsubscribe = vi.fn(() => { listener = undefined; });
  const session = {
    begin: vi.fn<BrowserAuthSession['begin']>().mockResolvedValue(undefined),
    completeCallback: vi.fn<BrowserAuthSession['completeCallback']>().mockResolvedValue(sessionState('initial')),
    completeSilentCallback: vi.fn(),
    getSession: vi.fn<BrowserAuthSession['getSession']>().mockResolvedValue(initialState),
    renew: vi.fn(),
    logout: vi.fn<BrowserAuthSession['logout']>().mockResolvedValue(undefined),
    completeLogoutCallback: vi.fn(),
    accessToken: vi.fn<BrowserAuthSession['accessToken']>().mockResolvedValue(undefined),
    subscribe: vi.fn<BrowserAuthSession['subscribe']>((nextListener) => {
      listener = nextListener;
      return unsubscribe;
    }),
    dispose: vi.fn(),
  } satisfies BrowserAuthSession;
  const binding: IdentityBinding = {
    provider: { discover: vi.fn(), authenticate: vi.fn(), revoke: vi.fn(), subscribe: vi.fn() },
    browserAuthSession: session,
    accessToken: session.accessToken,
  };
  return {
    session,
    unsubscribe,
    createIdentityBinding: vi.fn<(oidc: OidcClientConfig) => IdentityBinding>(() => binding),
    publish: (state: BrowserAuthSessionState | null) => listener?.(state),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  document.documentElement.removeAttribute('data-fs-appearance');
  document.documentElement.removeAttribute('data-fs-saved-appearance');
});

describe('useHostedOidcSession', () => {
  it('completes the callback before loading the session and preserves other URL and history state', async () => {
    const historyState = { route: 'workspace' };
    window.history.replaceState(historyState, '', '/workspace?code=&state=&session_state=key&iss=idp&view=summary#panel');
    const callbackUrl = window.location.href;
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const { session, createIdentityBinding } = mockIdentity(sessionState('initial'));
    const callback = deferred<BrowserAuthSessionState>();
    session.completeCallback.mockReturnValueOnce(callback.promise);

    const { result } = renderHook(() => useHostedOidcSession(config, { createIdentityBinding }));
    expect(createIdentityBinding).toHaveBeenCalledWith(config);
    expect(session.completeCallback).toHaveBeenCalledWith(callbackUrl);
    expect(session.getSession).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();

    await act(async () => callback.resolve(sessionState('initial')));
    expect(session.getSession).toHaveBeenCalledOnce();
    expect(replaceState).toHaveBeenCalledWith(historyState, '', new URL('/workspace?view=summary#panel', callbackUrl));
    expect(window.location.search).toBe('?view=summary');
    expect(result.current).toMatchObject({ isConfigured: true, subject: 'initial', authGeneration: 1 });
  });

  it('advances the generation only for subject changes and suppresses stale and in-flight tokens', async () => {
    window.history.replaceState(null, '', '/?code=unrelated');
    const { session, createIdentityBinding, publish } = mockIdentity();
    const { result } = renderHook(() => useHostedOidcSession(config, { bearerToken: 'manual', createIdentityBinding }));
    await act(async () => {});
    expect(session.completeCallback).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ subject: undefined, authGeneration: 0 });
    await expect(result.current.accessTokenProvider()).resolves.toBeUndefined();
    expect(session.accessToken).not.toHaveBeenCalled();

    session.begin.mockImplementationOnce(async () => publish(sessionState('first')));
    await act(async () => result.current.signIn());
    expect(session.begin).toHaveBeenCalledOnce();
    const first = result.current;
    expect(first).toMatchObject({ subject: 'first', authGeneration: 1 });
    expect(first.isCurrentIdentity()).toBe(true);
    act(() => publish({ ...sessionState('first'), revision: 2 }));
    expect(result.current.authGeneration).toBe(1);
    expect(first.isCurrentIdentity()).toBe(true);

    const firstToken = deferred<string>();
    session.accessToken.mockReturnValueOnce(firstToken.promise);
    const pendingToken = first.accessTokenProvider();
    expect(session.accessToken).toHaveBeenCalledOnce();
    act(() => publish(sessionState('second')));
    const second = result.current;
    expect(second).toMatchObject({ subject: 'second', authGeneration: 2 });
    expect(first.isCurrentIdentity()).toBe(false);
    await expect(first.accessTokenProvider()).resolves.toBeUndefined();
    expect(session.accessToken).toHaveBeenCalledOnce();
    firstToken.resolve('retired-token');
    await expect(pendingToken).resolves.toBeUndefined();

    session.accessToken.mockResolvedValueOnce('current-token');
    await expect(second.accessTokenProvider()).resolves.toBe('current-token');
    await expect(second.accessTokenProvider()).resolves.toBeUndefined();

    session.logout.mockImplementationOnce(async () => publish(null));
    await act(async () => second.signOut());
    expect(session.logout).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ subject: undefined, authGeneration: 3 });
    expect(second.isCurrentIdentity()).toBe(false);
    await expect(result.current.accessTokenProvider()).resolves.toBeUndefined();
  });

  it('clears the subject and uses the manual token after OIDC configuration is removed', async () => {
    const { session, createIdentityBinding, unsubscribe } = mockIdentity(sessionState('initial'));
    const { result, rerender } = renderHook(({ enabled, bearerToken }) => useHostedOidcSession(
      enabled ? config : undefined, { bearerToken, createIdentityBinding },
    ), { initialProps: { enabled: true, bearerToken: 'manual' } });
    await waitFor(() => expect(result.current.subject).toBe('initial'));
    const previous = result.current;

    rerender({ enabled: false, bearerToken: 'manual' });
    expect(result.current).toMatchObject({ isConfigured: false, subject: undefined, authGeneration: 2 });
    expect(previous.isCurrentIdentity()).toBe(false);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(session.dispose).toHaveBeenCalledOnce();
    await expect(result.current.accessTokenProvider()).resolves.toBe('manual');
    rerender({ enabled: false, bearerToken: '' });
    await expect(result.current.accessTokenProvider()).resolves.toBeUndefined();
  });

  it('uses the latest inline error callback without restarting the session', async () => {
    const { session, createIdentityBinding, unsubscribe } = mockIdentity();
    const sessionRead = deferred<BrowserAuthSessionState | null>();
    const initError = new Error('Session unavailable');
    session.getSession.mockReturnValueOnce(sessionRead.promise.then(() => { throw initError; }));
    const beginError = new Error('Identity provider unavailable');
    session.begin.mockRejectedValueOnce(beginError);
    session.logout.mockRejectedValueOnce('provider unavailable');
    const onError = vi.fn();
    const { result, rerender, unmount } = renderHook(({ label }) => useHostedOidcSession(config, {
      createIdentityBinding,
      onError: (error) => onError(label, error),
    }), { initialProps: { label: 'old' } });

    rerender({ label: 'new' });
    await act(async () => sessionRead.resolve(null));
    await expect(result.current.signIn()).resolves.toBeUndefined();
    await expect(result.current.signOut()).resolves.toBeUndefined();
    expect(onError.mock.calls).toEqual([
      ['new', initError], ['new', beginError], ['new', new Error('Sign-in service is unavailable')],
    ]);
    expect(createIdentityBinding).toHaveBeenCalledOnce();
    expect(session.subscribe).toHaveBeenCalledOnce();
    expect(session.getSession).toHaveBeenCalledOnce();
    expect(session.dispose).not.toHaveBeenCalled();

    unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(session.dispose).toHaveBeenCalledOnce();
  });

  it('rejects failed sign-in and sign-out when there is no error callback', async () => {
    const { session, createIdentityBinding } = mockIdentity();
    const error = new Error('Could not sign in');
    session.begin.mockRejectedValueOnce(error);
    session.logout.mockRejectedValueOnce('failure');
    const { result } = renderHook(() => useHostedOidcSession(config, { createIdentityBinding }));
    await expect(result.current.signIn()).rejects.toBe(error);
    await expect(result.current.signOut()).rejects.toThrow('Sign-in service is unavailable');
  });
});

describe('createRetirableWorkspaceFetch', () => {
  it('forwards the original request, options, and workspace signal through the default transport', async () => {
    const { signal } = new AbortController();
    const request = new Request('https://service.example/workspace');
    const response = new Response('ok');
    const transport = vi.fn<FetchLike>().mockResolvedValue(response);
    vi.stubGlobal('fetch', transport);
    const workspaceFetch = createRetirableWorkspaceFetch({ signal, isCurrent: () => true });
    const init = { method: 'POST', body: 'payload', headers: { accept: 'text/plain' } };

    await expect(workspaceFetch(request, init)).resolves.toBe(response);
    expect(transport).toHaveBeenCalledWith(request, { ...init, signal });
  });

  it.each(['workspace', 'request'])('propagates cancellation from the %s signal', async (source) => {
    const workspace = new AbortController();
    const request = new AbortController();
    const fetchImpl = vi.fn<FetchLike>((_, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    }));
    const workspaceFetch = createRetirableWorkspaceFetch({ signal: workspace.signal, isCurrent: () => true, fetchImpl });
    const pending = workspaceFetch('/resource', { signal: request.signal });
    const combined = fetchImpl.mock.calls[0]?.[1]?.signal;
    expect(combined).toBeDefined();
    expect(combined).not.toBe(request.signal);
    expect(combined).not.toBe(workspace.signal);
    const reason = new DOMException('Cancelled', 'AbortError');

    (source === 'workspace' ? workspace : request).abort(reason);
    expect(combined?.aborted).toBe(true);
    await expect(pending).rejects.toBe(reason);
  });

  it.each(['workspace', 'request', 'identity'])('rejects a retired %s before dispatch', async (source) => {
    const workspace = new AbortController();
    const request = new AbortController();
    const reason = new DOMException('Cancelled', 'AbortError');
    if (source === 'workspace') workspace.abort(reason);
    if (source === 'request') request.abort(reason);
    const fetchImpl = vi.fn<FetchLike>();
    const workspaceFetch = createRetirableWorkspaceFetch({
      signal: workspace.signal, isCurrent: () => source !== 'identity', fetchImpl,
    });
    const pending = workspaceFetch('/resource', { signal: request.signal });

    if (source === 'identity') {
      await expect(pending).rejects.toMatchObject({ name: 'AbortError', message: 'Workspace session retired' });
    } else {
      await expect(pending).rejects.toBe(reason);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(['workspace', 'identity'])('cancels a late response after %s retirement', async (source) => {
    const workspace = new AbortController();
    const lateResponse = deferred<Response>();
    const fetchImpl = vi.fn<FetchLike>().mockReturnValue(lateResponse.promise);
    let current = true;
    const workspaceFetch = createRetirableWorkspaceFetch({ signal: workspace.signal, isCurrent: () => current, fetchImpl });
    const pending = workspaceFetch('/resource');
    expect(fetchImpl).toHaveBeenCalledOnce();
    const response = new Response('late');
    const cancel = vi.spyOn(response.body!, 'cancel');
    const reason = new DOMException('Cancelled', 'AbortError');

    if (source === 'workspace') workspace.abort(reason);
    else current = false;
    lateResponse.resolve(response);

    if (source === 'workspace') await expect(pending).rejects.toBe(reason);
    else await expect(pending).rejects.toMatchObject({ name: 'AbortError', message: 'Workspace session retired' });
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe('readSavedSurfaceAppearance', () => {
  it('prefers the explicit attribute, then local storage, then the saved attribute', () => {
    const root = document.documentElement;
    root.setAttribute('data-fs-appearance', 'dark');
    root.setAttribute('data-fs-saved-appearance', 'dark');
    const getItem = vi.fn<Storage['getItem']>().mockReturnValue('light');
    vi.stubGlobal('localStorage', { getItem });
    expect(readSavedSurfaceAppearance()).toBe('dark');
    expect(getItem).not.toHaveBeenCalled();

    root.setAttribute('data-fs-appearance', 'invalid');
    expect(readSavedSurfaceAppearance()).toBe('light');
    expect(getItem).toHaveBeenCalledWith(appearanceKey);

    getItem.mockReturnValue(null);
    expect(readSavedSurfaceAppearance()).toBe('dark');
  });

  it('ignores unsupported appearance values', () => {
    const root = document.documentElement;
    root.setAttribute('data-fs-appearance', 'automatic');
    root.setAttribute('data-fs-saved-appearance', 'invalid');
    expect(readSavedSurfaceAppearance()).toBeUndefined();

    vi.stubGlobal('localStorage', { getItem: () => 'invalid' });
    expect(readSavedSurfaceAppearance()).toBeUndefined();
  });

  it('uses the saved attribute when local storage is unavailable', () => {
    document.documentElement.setAttribute('data-fs-saved-appearance', 'light');
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('Storage is disabled'); } });
    expect(readSavedSurfaceAppearance()).toBe('light');
  });

  it('is safe to call without a document', () => {
    vi.stubGlobal('document', undefined);
    expect(readSavedSurfaceAppearance()).toBeUndefined();
  });
});
