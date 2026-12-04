import { collectPresenceShapeIds, summarizeFormProgress, } from '@formspec-org/layout';
/**
 * Reads the Submit-profile evaluated state and matching explanation state from a single Submit
 * evaluation (`engine.getSubmitEvaluation()`), avoiding a second Submit evaluation and clock skew.
 * Falls back to separate reads only for minimal test doubles without `getSubmitEvaluation`.
 */
export function readSubmitEvaluation(engine) {
    const definition = engine.getDefinition?.();
    const submitShapeIds = new Set((definition?.shapes ?? [])
        .filter((shape) => (shape.timing ?? 'continuous') === 'submit' && typeof shape.id === 'string')
        .map(shape => shape.id));
    const presenceShapeIds = collectPresenceShapeIds(definition);
    if (typeof engine.getSubmitEvaluation === 'function') {
        return { ...engine.getSubmitEvaluation(), submitShapeIds, presenceShapeIds };
    }
    return {
        evaluated: engine.getEvaluatedFormState({ profile: 'on-submit' }),
        explanations: engine.getExplanationState(),
        submitShapeIds,
        presenceShapeIds,
    };
}
export function summarizeDraftProgress(sections, { evaluated, explanations, submitShapeIds, presenceShapeIds }) {
    return summarizeFormProgress(sections, evaluated, explanations, submitShapeIds || presenceShapeIds
        ? {
            surfacedRequiredPaths: new Set(),
            ...(submitShapeIds ? { alwaysSurfaceShapeIds: submitShapeIds } : {}),
            ...(presenceShapeIds ? { presenceShapeIds } : {}),
        }
        : undefined);
}
