import {
  StaticKeyResolver,
  semVer,
  uri,
  type SignatureMethodRegistry,
} from '@formspec-org/integrity-signature-port';
import type {
  PublisherTrustPolicy,
  SurfaceBundleReleasePolicy,
} from '@formspec-org/surface-bundle-signing';
import { createUnavailableComposition } from '../../composition/unavailable.ts';
import type { Composition } from '../../composition/types.ts';
import type {
  FormspecWebConfig,
  RespondentSurfaceBundleConfig,
} from '../../config/types.ts';
import {
  respondentSurfaceBundleConfig,
  respondentSurfaceDeploymentIsConfigured,
} from '../../config/respondent-surface.ts';
import { createHttpSurfaceBundleSource } from '../../adapters/http/surface-bundle-source.ts';
import {
  HttpDraftPort,
  HttpResponseSelector,
  type FormTargetResolver,
  type ResolvedFormTarget,
} from '../../adapters/http/draft-port.ts';
import { AnonymousSessionBridge } from '../../adapters/http/anonymous-session.ts';
import { defaultFormIdResolver } from '../../adapters/http/form-id.ts';
import { HttpClient, type FetchLike } from '../../adapters/http/http-client.ts';
import { createIntegritySurfaceBundleVerifier } from '../../adapters/integrity/surface-bundle-verifier.ts';
import { freezeComposition } from '../../policy/index.ts';
import { isRecord } from '../../shared/is-record.ts';
import { parseScopeKey } from '../../shared/scope-key.ts';

export interface RespondentSurfaceComposition {
  readonly composition: Composition;
  readonly bundleConfig: RespondentSurfaceBundleConfig;
}

export interface RespondentSurfaceCompositionOptions {
  readonly definitionUrl?: string;
  readonly fetchImpl?: FetchLike;
}

export function createRespondentSurfaceComposition(
  config: FormspecWebConfig,
  options: RespondentSurfaceCompositionOptions = {},
): RespondentSurfaceComposition {
  if (!respondentSurfaceDeploymentIsConfigured(config)) {
    throw new Error(
      'The signed respondent Surface requires the anonymous publicPortal deployment.',
    );
  }
  const bundleConfig = respondentSurfaceBundleConfig(config);
  if (!bundleConfig) {
    throw new Error('The signed respondent Surface deployment is not fully configured.');
  }
  const base = createUnavailableComposition('');

  const verification = bundleConfig.verification;
  const keyResolver = new StaticKeyResolver(
    verification.keys.map((entry) => [
      decodeBase64Url(entry.kid, 'kid'),
      decodeRawEd25519PublicKey(entry.publicKey),
    ]),
  );
  const methodRegistry: SignatureMethodRegistry = {
    version: semVer(verification.methodRegistry.version),
    entries: verification.methodRegistry.entries.map((entry) => ({
      id: uri(entry.id),
      suite: entry.suite,
      wire: entry.wire,
      alg: entry.alg,
      status: entry.status,
      ...(entry.deprecationNotice
        ? { deprecationNotice: entry.deprecationNotice }
        : {}),
    })),
  };
  const trustPolicy: PublisherTrustPolicy = {
    authorities: verification.authorities.map((authority) => ({
      kid: decodeBase64Url(authority.kid, 'authority.kid'),
      publisherId: authority.publisherId,
      publisherDisplayName: authority.publisherDisplayName,
      ...(authority.appIds ? { appIds: [...authority.appIds] } : {}),
      ...(authority.appNamespaces
        ? { appNamespaces: [...authority.appNamespaces] }
        : {}),
      methods: [...authority.methods],
      validFrom: authority.validFrom,
      validUntil: authority.validUntil,
      revoked: authority.revoked,
    })),
  };
  const releasePolicy: SurfaceBundleReleasePolicy = {
    mode: 'pinned',
    allowed: verification.pinnedReleases.map((release) => ({
      digest: release.digest,
      ...(release.releaseId ? { releaseId: release.releaseId } : {}),
    })),
  };

  const serverUrl = config.referenceAdapters?.formspecStack?.formspecServerUrl;
  let draftPort: HttpDraftPort | undefined;
  let responseSelector: HttpResponseSelector | undefined;
  if (typeof serverUrl === 'string' && serverUrl.trim()) {
    const anonymousSessions = new AnonymousSessionBridge({
      baseUrl: serverUrl,
      scopeKey: config.scopeKey,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
    let activeDefinitionTarget:
      | { readonly url: string; readonly version?: string }
      | undefined = options.definitionUrl ? { url: options.definitionUrl } : undefined;
    const sessionToken = async (): Promise<string | undefined> =>
      activeDefinitionTarget
        ? (
            await anonymousSessions.sessionForForm(
              activeDefinitionTarget.url,
              activeDefinitionTarget.version,
            )
          ).sessionToken
        : undefined;
    const formTargetCache = new Map<string, ResolvedFormTarget>();
    const resolveForm: FormTargetResolver = async (scope, definitionUrl, definitionVersion) => {
      activeDefinitionTarget = {
        url: definitionUrl,
        ...(definitionVersion ? { version: definitionVersion } : {}),
      };
      const cacheKey = `${scope}\0${definitionUrl}\0${definitionVersion ?? ''}`;
      const cached = formTargetCache.get(cacheKey);
      if (cached) return cached;
      const formId = defaultFormIdResolver(definitionUrl, definitionVersion);
      const scopeKey = /^[0-9a-f]{64}$/.test(scope) ? parseScopeKey(scope) : config.scopeKey;
      const client = new HttpClient({
        baseUrl: serverUrl,
        scopeKey,
        accessToken: async () =>
          (await anonymousSessions.sessionForForm(definitionUrl, definitionVersion)).sessionToken,
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      });
      const payload = await client.getJson<unknown>(`/runtime/forms/${encodeURIComponent(formId)}`);
      if (
        !isRecord(payload) ||
        typeof payload.form_id !== 'string' ||
        typeof payload.form_version_id !== 'string' ||
        !payload.form_version_id.trim()
      ) {
        throw new Error(`Published form target unavailable for ${definitionUrl}`);
      }
      const target: ResolvedFormTarget = {
        formId: payload.form_id,
        formVersionId: payload.form_version_id,
      };
      formTargetCache.set(cacheKey, target);
      return target;
    };
    draftPort = new HttpDraftPort({
      baseUrl: serverUrl,
      defaultScopeKey: config.scopeKey,
      resolveForm,
      accessToken: sessionToken,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
    responseSelector = new HttpResponseSelector({
      baseUrl: serverUrl,
      scopeKey: config.scopeKey,
      accessToken: sessionToken,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
  }

  const composition = freezeComposition({
    ...base,
    ...(draftPort ? { draftPort } : {}),
    ...(responseSelector ? { responseSelector } : {}),
    surfaceBundleSource: createHttpSurfaceBundleSource({
      allowedOrigins: bundleConfig.allowedOrigins,
      maxBytes: bundleConfig.maxBytes,
      timeoutMs: bundleConfig.timeoutMs,
      redirectPolicy: bundleConfig.redirectPolicy,
      ...(bundleConfig.maxRedirects === undefined
        ? {}
        : { maxRedirects: bundleConfig.maxRedirects }),
    }),
    surfaceBundleVerifier: createIntegritySurfaceBundleVerifier({
      expectedAppId: verification.expectedAppId,
      methodRegistry,
      keyResolver,
      trustPolicy,
      releasePolicy,
      ...(verification.methodUriPrefix
        ? { methodUriPrefix: verification.methodUriPrefix }
        : {}),
    }),
  } satisfies Composition);

  return { composition, bundleConfig };
}

function decodeRawEd25519PublicKey(value: string): Uint8Array {
  const publicKey = decodeBase64Url(value, 'publicKey');
  if (publicKey.byteLength !== 32) {
    throw new Error(
      'Surface bundle publicKey must encode a raw 32-byte Ed25519 public key.',
    );
  }
  return publicKey;
}

function decodeBase64Url(value: string, field: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new Error(`Surface bundle ${field} must be unpadded base64url.`);
  }
  const standard = value.replace(/-/gu, '+').replace(/_/gu, '/');
  const padded = standard.padEnd(Math.ceil(standard.length / 4) * 4, '=');
  let binary: string;
  try {
    binary = atob(padded);
  } catch (error) {
    throw new Error(`Surface bundle ${field} is not valid base64url.`, { cause: error });
  }
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
