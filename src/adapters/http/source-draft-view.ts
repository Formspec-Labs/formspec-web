import type { components } from '../../api/generated/source-public.d.ts';
import type { FormResponse } from '@formspec-org/types';
import type { TaskDraftAssociation } from '../../ports/task-draft.ts';
import { isRecord } from '../../shared/is-record.ts';
import { assertTaskDraftWire } from '../../shared/task-draft-wire.ts';

/** Source's generated wire shape is the transport authority, including null initialization. */
export type SourceDraftView = components['schemas']['DraftView'];
export type SavedSourceDraftView = Omit<SourceDraftView, 'canonical_response' | 'draft_state'> & {
  canonical_response: FormResponse;
  draft_state: Record<string, unknown>;
  taskDraft?: TaskDraftAssociation;
};
export type InitializedSourceDraftView = SourceDraftView & {
  canonical_response: null;
  is_initialization_only: true;
};

/**
 * Narrow an untyped JSON object parsed by `HttpDraftPort` into `SourceDraftView`
 * without unsafe type assertions. Missing required fields become sentinel invalid
 * values (`''` / `NaN`) so downstream qualification checks fail closed identically.
 */
export function parseSourceDraftViewWire(raw: unknown): SourceDraftView {
  if (!isRecord(raw)) {
    throw new Error('Server draft response is not a JSON object');
  }
  const canonicalResponse =
    raw.canonical_response === null
      ? null
      : isRecord(raw.canonical_response)
        ? raw.canonical_response
        : undefined;
  const draftSnapshot =
    raw.draft_snapshot === null
      ? null
      : isRecord(raw.draft_snapshot)
        ? raw.draft_snapshot
        : undefined;
  let taskDraft: SourceDraftView['taskDraft'] = undefined;
  if (raw.taskDraft !== undefined) {
    assertTaskDraftWire(raw.taskDraft);
    const parsedTask = raw.taskDraft;
    if (parsedTask !== undefined) {
      taskDraft = {
        version: parsedTask.version,
        associationHash: parsedTask.associationHash,
        taskBindingHash: parsedTask.taskBindingHash,
        ...(parsedTask.signedDraft !== undefined
          ? { signedDraft: { ...parsedTask.signedDraft } }
          : {}),
        ...(parsedTask.taskPrefill !== undefined
          ? {
              taskPrefill: {
                version: parsedTask.taskPrefill.version,
                editableDataPaths: [...parsedTask.taskPrefill.editableDataPaths],
                readOnlyDataPaths: [...parsedTask.taskPrefill.readOnlyDataPaths],
              },
            }
          : {}),
      };
    }
  }
  return {
    draft_id: typeof raw.draft_id === 'string' ? raw.draft_id : '',
    draft_version: typeof raw.draft_version === 'number' ? raw.draft_version : Number.NaN,
    form_version_id: typeof raw.form_version_id === 'string' ? raw.form_version_id : '',
    draft_state: raw.draft_state,
    status: typeof raw.status === 'string' ? raw.status : '',
    subject_ref: typeof raw.subject_ref === 'string' ? raw.subject_ref : '',
    ...(canonicalResponse !== undefined ? { canonical_response: canonicalResponse } : {}),
    ...(typeof raw.definition_version === 'string'
      ? { definition_version: raw.definition_version }
      : raw.definition_version === null
        ? { definition_version: null }
        : {}),
    ...(draftSnapshot !== undefined ? { draft_snapshot: draftSnapshot } : {}),
    ...(typeof raw.is_initialization_only === 'boolean'
      ? { is_initialization_only: raw.is_initialization_only }
      : raw.is_initialization_only === null
        ? { is_initialization_only: null }
        : {}),
    ...(taskDraft !== undefined ? { taskDraft } : {}),
  };
}

/** Payload qualification only. Callers must still check owner, publication and revision. */
export async function savedSourceDraftView(view: SourceDraftView,
  validateResponse: (value: unknown) => boolean | Promise<boolean>, message: string): Promise<SavedSourceDraftView> {
  const response = view?.canonical_response;
  if (!response || !schemaValidatedResponse(response, await validateResponse(response)) || !isRecord(view.draft_state)) throw new Error(message);
  const { taskDraft, ...draft } = view;
  assertTaskDraftWire(taskDraft);
  return { ...draft, canonical_response: response, draft_state: view.draft_state, ...(taskDraft === undefined ? {} : { taskDraft }) };
}

/** Narrow only after the selected maintained Response schema has checked this exact value. */
function schemaValidatedResponse(value: unknown, schemaValid: boolean): value is FormResponse {
  return isRecord(value) && schemaValid;
}
