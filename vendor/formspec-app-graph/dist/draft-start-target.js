import { exactDefinitionResolution } from './data-sources.js';
import { diagnosticSourceForHandle } from './report.js';
import { resolveDraftStartTarget } from './runtime/draft-start-target.js';
import { record } from './runtime/json-record.js';
export { resolveDraftStartTarget };
export function validateDraftStartTargets(context) {
    const diagnostics = [];
    function lookup(ref) {
        const result = exactDefinitionResolution(context, ref);
        return result.status === 'resolved' ? result.definition?.document : undefined;
    }
    for (const handle of context.handles) {
        if (handle.artifactKind !== 'surface' || handle.status !== 'loaded')
            continue;
        const surface = record(handle.document);
        if (surface?.$formspecSurface !== '0.4')
            continue;
        const routes = surface.routes;
        if (!Array.isArray(routes))
            continue;
        routes.forEach((source, index) => source.slots?.forEach((slot, slotIndex) => {
            if (slot.slotType !== 'draft-start' || resolveDraftStartTarget(routes, source, slot.binding, lookup))
                return;
            diagnostics.push({ code: 'APP-GRAPH-SURFACE-SUBJECT-KEYS', severity: 'error', origin: 'app-graph-validator',
                phase: 'cross-artifact', message: 'The draft start must address a form with store-minted keys and resolvable parent parameters.',
                primarySource: diagnosticSourceForHandle(handle, `/routes/${index}/slots/${slotIndex}/binding`),
                details: { reason: 'draft-start-target-invalid' } });
        }));
    }
    return diagnostics;
}
