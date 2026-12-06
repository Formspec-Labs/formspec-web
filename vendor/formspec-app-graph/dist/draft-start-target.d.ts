import type { AppGraphContext, AppGraphDiagnostic } from './types.js';
import { resolveDraftStartTarget } from './runtime/draft-start-target.js';
export { resolveDraftStartTarget };
export declare function validateDraftStartTargets(context: AppGraphContext): AppGraphDiagnostic[];
