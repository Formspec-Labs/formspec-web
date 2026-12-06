import { formStatusEntries, formStatusRepeatFieldsValid, formStatusRepeatSubjectBound, resolveFormStatusTargets, resolveLocalDefinitionForm, type FormStatusIssue, type FormStatusTarget, type ResolvedFormStatusPredicate, type TargetRoute } from './runtime/form-status-targets.js';
import type { AppGraphContext, AppGraphDiagnostic } from './types.js';
export { formStatusEntries, formStatusRepeatFieldsValid, formStatusRepeatSubjectBound, resolveFormStatusTargets, resolveLocalDefinitionForm, type FormStatusIssue, type FormStatusTarget, type ResolvedFormStatusPredicate, type TargetRoute, };
export declare function validateFormStatusTargets(context: AppGraphContext): AppGraphDiagnostic[];
