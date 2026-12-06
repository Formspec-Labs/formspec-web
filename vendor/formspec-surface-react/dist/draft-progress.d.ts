/** @filedesc Read a draft's Submit-profile evaluation with its explanation state and summarize it for trackers. */
import type { IFormEngine } from '@formspec-org/engine/render';
import { type ExplanationStateLike, type FormProgressSummary, type PageSequenceEntry } from '@formspec-org/layout';
import type { EvaluatedFormState } from '@formspec-org/types';
/** What a tracker summary needs from the engine, read while it is alive. */
export interface SubmitEvaluation {
    evaluated: EvaluatedFormState;
    explanations: ExplanationStateLike;
    /** IDs of explicit Submit-timing shapes so trackers and Workspace Findings stay in parity. */
    submitShapeIds?: ReadonlySet<string>;
    /** IDs of continuous presence-check shapes deferred on blank untouched leaf fields. */
    presenceShapeIds?: ReadonlySet<string>;
}
/**
 * Reads the Submit-profile evaluated state and matching explanation state from a single Submit
 * evaluation (`engine.getSubmitEvaluation()`), avoiding a second Submit evaluation and clock skew.
 * Falls back to separate reads only for minimal test doubles without `getSubmitEvaluation`.
 */
export declare function readSubmitEvaluation(engine: Pick<IFormEngine, 'getEvaluatedFormState' | 'getExplanationState' | 'getSubmitEvaluation'> & {
    getDefinition?: () => {
        shapes?: ReadonlyArray<{
            id?: string;
            severity?: string;
            timing?: string;
            constraint?: string;
        }>;
    } | undefined;
}): SubmitEvaluation;
export declare function summarizeDraftProgress(sections: readonly PageSequenceEntry[], { evaluated, explanations, submitShapeIds, presenceShapeIds }: SubmitEvaluation): FormProgressSummary;
