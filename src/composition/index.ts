export { createOidcIdentityBinding, createConfiguredBrowserAuthSession, type IdentityBinding } from './oidc.ts';
export {
  createRetirableWorkspaceFetch,
  readSavedSurfaceAppearance,
  useHostedOidcSession,
  type HostedOidcSessionState,
  type UseHostedOidcSessionOptions,
} from './hosted-workspace-session.ts';
export { createDefaultComposition, buildRealIdentityProvider, type DefaultCompositionOptions } from './default.ts';
export {
  createRouteNarrowedComposition,
  type RouteNarrowing,
} from './route-narrowing.ts';
export {
  STATUS_ROUTE_NARROWING,
} from '../app/status-route.ts';
export {
  OBLIGATIONS_ROUTE_NARROWING,
} from '../app/obligations-route.ts';
export {
  DOCUMENTS_ROUTE_NARROWING,
} from '../app/documents-route.ts';
export type { Composition } from './types.ts';

export type { NativeInitialDataSourceFactory, NativeInitialDataSourcePorts } from '../shared/native-package-signing-host.ts';
export { createNativePackageComposition, type NativePackageCompositionOptions, type NativeScreenerCompositionPins, type NativeTaskCompositionPins } from './native-package.ts';

export { createUnavailableComposition } from './unavailable.ts';

export { createTaskComposition } from './task.ts';

export {
  buildDefinitionSelectionRequests,
  createHostedSurfaceRuntime,
  createMultiSpaceHostedSurfaceRuntime,
  type DefinitionInstanceResolutionBundle,
  type HostedSurfaceRuntime,
  type HostedSurfaceRuntimeConfig,
  type MultiSpaceHostedSurfaceConfig,
  type MultiSpaceHostedSurfaceRuntime,
} from './hosted-surface.ts';

export {
  classifyStandardWorkflowAction,
  createWosWorkflowActionExecutor,
  type WosWorkflowActionContext,
  type WosWorkflowActionExecutorOptions,
  type WosWorkflowActionKind,
  type WosWorkflowActionRuntime,
  type WosWorkflowAuditEntry,
} from './wos-workflow-actions.ts';

export type { NativeHostEventCapability } from '../shared/native-host-events.ts';
