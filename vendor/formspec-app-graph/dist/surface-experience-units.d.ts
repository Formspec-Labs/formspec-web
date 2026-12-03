/** @filedesc Surface experience-unit slot validation for app graphs. */
import { type AppGraphContext, type AppGraphDiagnostic } from './types.js';
export declare const SURFACE_EXPERIENCE_UNIT_CODES: {
    readonly ref: "APP-GRAPH-SURFACE-EXPERIENCE-UNIT-REF";
    readonly definition: "APP-GRAPH-SURFACE-EXPERIENCE-UNIT-DEFINITION";
    readonly workflowUnbound: "APP-GRAPH-SURFACE-EXPERIENCE-UNIT-WORKFLOW-UNBOUND";
};
export declare function validateSurfaceExperienceUnits(context: AppGraphContext): AppGraphDiagnostic[];
