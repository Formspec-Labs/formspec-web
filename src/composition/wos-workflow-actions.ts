/**
 * @filedesc Domain-neutral Surface workflow `widgetActionExecutor` backed by WOS
 * `WosReviewMemosPort` (multi-round review memos, terminal disposition locks,
 * isolated single-subject reopens, and offline-digest-verified sibling-isolated exports).
 */
import { resolveResponseAction } from '@formspec-org/engine/render';
import type {
  SurfaceWidgetActionDetail,
  SurfaceWidgetActionExecutor,
  SurfaceWidgetActionExecutorInput,
} from '@formspec-org/surface-react';
import {
  isWosDispositionLocked,
  type WosCanonicalDisposition,
  type WosFilteredSubjectReviewExportResponse,
  type WosReviewFinding,
  type WosReviewMemosPort,
  type WosSubjectReopenRecord,
} from '../adapters/http/wos-review-memos.ts';
import { isRecord } from '../shared/is-record.ts';

export type WosWorkflowActionKind =
  | 'review-approve'
  | 'review-accept-with-comments'
  | 'review-best-and-final'
  | 'review-return'
  | 'review-reply'
  | 'review-resubmit'
  | 'review-reopen'
  | 'review-inspect'
  | 'authorized-export'
  | 'host-event';

export interface WosWorkflowAuditEntry<TKind extends string = string> {
  readonly id: string;
  readonly actionRef: string;
  readonly eventName?: string;
  readonly kind: TKind;
  readonly status: 'completed' | 'failed';
  readonly recordedAt: string;
  readonly message: string;
  readonly input?: Record<string, unknown>;
  readonly result?: unknown;
}

export interface WosWorkflowActionContext<TKind extends string = string> {
  readonly request: SurfaceWidgetActionExecutorInput;
  readonly resolution: ReturnType<typeof resolveResponseAction>;
  readonly eventName?: string;
  readonly input: Record<string, unknown>;
  readonly kind: TKind;
  readonly reviewMemos?: WosReviewMemosPort;
  readonly defaultCaseId?: string;
  readonly now: () => string;
  readonly complete: (
    detail: Record<string, unknown>,
    message: string,
    result?: unknown,
  ) => {
    readonly status: 'completed';
    readonly resolution: ReturnType<typeof resolveResponseAction>;
    readonly action?: NonNullable<ReturnType<typeof resolveResponseAction>['action']>;
    readonly validationTuple: {
      readonly profile: 'off';
      readonly blocking: 'non-blocking';
      readonly persistence: 'none';
    };
    readonly detail: SurfaceWidgetActionDetail;
    readonly effectTrace: [];
  };
  readonly fail: (
    message: string,
    detail?: Record<string, unknown>,
  ) => {
    readonly status: 'failed';
    readonly resolution: ReturnType<typeof resolveResponseAction>;
    readonly action?: NonNullable<ReturnType<typeof resolveResponseAction>['action']>;
    readonly validationTuple: {
      readonly profile: 'off';
      readonly blocking: 'non-blocking';
      readonly persistence: 'none';
    };
    readonly detail: SurfaceWidgetActionDetail;
    readonly effectTrace: [];
  };
}

export interface WosWorkflowActionExecutorOptions<TKind extends string = WosWorkflowActionKind> {
  readonly reviewMemos?: WosReviewMemosPort;
  readonly getReviewMemos?: () => WosReviewMemosPort | undefined;
  readonly defaultCaseId?: string;
  readonly classifyAction?: (
    actionRef: string,
    eventName: string | undefined,
    input: Record<string, unknown>,
  ) => TKind | undefined;
  readonly handleCustomAction?: (
    context: WosWorkflowActionContext<TKind>,
  ) => Promise<ReturnType<SurfaceWidgetActionExecutor> | undefined> | ReturnType<SurfaceWidgetActionExecutor> | undefined;
  readonly onActionCompleted?: (entry: WosWorkflowAuditEntry<TKind>) => void;
  readonly now?: () => string;
}

export interface WosWorkflowActionRuntime<TKind extends string = WosWorkflowActionKind> {
  readonly widgetActionExecutor: SurfaceWidgetActionExecutor;
  readonly getAuditLog: () => readonly WosWorkflowAuditEntry<TKind>[];
  readonly getLastExport: () => WosFilteredSubjectReviewExportResponse | undefined;
  readonly getDispositions: () => ReadonlyMap<
    string,
    { readonly status: WosCanonicalDisposition; readonly comment?: string; readonly updatedAt: string }
  >;
}

function readString(obj: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

export function classifyStandardWorkflowAction(
  actionRef: string,
  eventName: string | undefined,
  input: Record<string, unknown>,
): WosWorkflowActionKind {
  const token = `${actionRef} ${eventName ?? ''} ${readString(input, 'disposition', 'action', 'outputName') ?? ''}`.toLowerCase();
  if (token.includes('best-and-final') || token.includes('best_and_final')) return 'review-best-and-final';
  if (token.includes('accepted-with-comments') || token.includes('accept-with-comments')) return 'review-accept-with-comments';
  if (token.includes('export')) return 'authorized-export';
  if (token.includes('reopen')) return 'review-reopen';
  if (token.includes('resubmit')) return 'review-resubmit';
  if (token.includes('reply')) return 'review-reply';
  if (token.includes('return') || token.includes('send-back') || token.includes('sendback') || token.includes('question')) return 'review-return';
  if (token.includes('approve') || token.includes('accept') || token.includes('decide') || token.includes('decision')) return 'review-approve';
  if (token.includes('inspect') || token.includes('view') || token.includes('audit') || token.includes('check')) return 'review-inspect';
  return 'host-event';
}

function defaultValidationTuple() {
  return {
    profile: 'off' as const,
    blocking: 'non-blocking' as const,
    persistence: 'none' as const,
  };
}

/**
 * Creates a domain-neutral `SurfaceWidgetActionExecutor` for standard WOS review-memo,
 * disposition-lock, single-subject reopen, and verified sibling-isolated export actions,
 * with extension hooks for program-specific workflow actions.
 */
export function createWosWorkflowActionExecutor<TKind extends string = WosWorkflowActionKind>(
  options: WosWorkflowActionExecutorOptions<TKind> = {},
): WosWorkflowActionRuntime<TKind> {
  const now = options.now ?? (() => new Date().toISOString());
  const auditLog: WosWorkflowAuditEntry<TKind>[] = [];
  const dispositions = new Map<
    string,
    { readonly status: WosCanonicalDisposition; readonly comment?: string; readonly updatedAt: string }
  >();
  let lastExport: WosFilteredSubjectReviewExportResponse | undefined;
  let seq = 1;

  const recordAudit = (
    entry: Omit<WosWorkflowAuditEntry<TKind>, 'id' | 'recordedAt'>,
  ): WosWorkflowAuditEntry<TKind> => {
    const full: WosWorkflowAuditEntry<TKind> = {
      ...entry,
      id: `wf-act-${seq++}`,
      recordedAt: now(),
    };
    auditLog.push(full);
    options.onActionCompleted?.(full);
    return full;
  };

  const widgetActionExecutor: SurfaceWidgetActionExecutor = async (request) => {
    const resolution = resolveResponseAction(request.document, request.actionRef);
    const input = isRecord(request.input) ? request.input : {};
    const hostEffect = resolution.action?.effects?.find(
      (effect): effect is { readonly type: 'hostEvent'; readonly eventName: string } =>
        effect.type === 'hostEvent',
    );
    const eventName = hostEffect?.eventName;
    const kind = (
      options.classifyAction?.(request.actionRef, eventName, input)
      ?? classifyStandardWorkflowAction(request.actionRef, eventName, input)
    ) as TKind;
    const reviewMemos = options.getReviewMemos?.() ?? options.reviewMemos;

    const complete: WosWorkflowActionContext<TKind>['complete'] = (detail, message, result) => {
      const entry = recordAudit({
        actionRef: request.actionRef,
        ...(eventName ? { eventName } : {}),
        kind,
        status: 'completed',
        message,
        input,
        ...(result !== undefined ? { result } : {}),
      });
      return {
        status: 'completed' as const,
        resolution,
        ...(resolution.action ? { action: resolution.action } : {}),
        validationTuple: defaultValidationTuple(),
        detail: { ...detail, auditId: entry.id, message },
        effectTrace: [],
      };
    };

    const fail: WosWorkflowActionContext<TKind>['fail'] = (message, detail = {}) => {
      const entry = recordAudit({
        actionRef: request.actionRef,
        ...(eventName ? { eventName } : {}),
        kind,
        status: 'failed',
        message,
        input,
      });
      return {
        status: 'failed' as const,
        resolution,
        ...(resolution.action ? { action: resolution.action } : {}),
        validationTuple: defaultValidationTuple(),
        detail: { ...detail, auditId: entry.id, error: message },
        effectTrace: [],
      };
    };

    try {
      if (options.handleCustomAction) {
        const customResult = await options.handleCustomAction({
          request,
          resolution,
          ...(eventName ? { eventName } : {}),
          input,
          kind,
          ...(reviewMemos ? { reviewMemos } : {}),
          ...(options.defaultCaseId ? { defaultCaseId: options.defaultCaseId } : {}),
          now,
          complete,
          fail,
        });
        if (customResult !== undefined) {
          return customResult;
        }
      }

      if (kind === 'review-reply' || kind === 'review-resubmit') {
        const recordId = readString(input, 'responseId', 'itemId', 'recordId', 'id') ?? 'filing-record';
        const rationale = readString(input, 'rationale', 'comment', 'body', 'reason');
        if (!rationale) {
          return fail('A written response is required to reply to or resubmit a returned filing.');
        }
        const caseId = readString(input, 'caseId', 'caseLedgerId') ?? options.defaultCaseId;
        const findingId = readString(input, 'findingId');
        let finding: WosReviewFinding | undefined;
        if (reviewMemos && caseId && findingId) {
          finding = await reviewMemos.appendReviewEntry(caseId, findingId, {
            entryKind: 'respondent-response',
            body: rationale,
          });
        }
        return complete(
          {
            recordId,
            ...(findingId ? { findingId } : {}),
            ...(finding ? { round: finding.currentRound } : {}),
            status: kind === 'review-resubmit' ? 'resubmitted' : 'replied',
          },
          kind === 'review-resubmit'
            ? `Recorded resubmission for ${recordId}.`
            : `Recorded respondent reply on ${findingId ?? recordId}.`,
          finding,
        );
      }

      if (
        kind === 'review-approve'
        || kind === 'review-accept-with-comments'
        || kind === 'review-best-and-final'
        || kind === 'review-return'
        || kind === 'review-reopen'
      ) {
        const recordId =
          readString(input, 'responseId', 'recordId', 'itemId', 'filingId', 'id') ?? 'filing-record';
        const currentStatus =
          readString(input, 'currentStatus', 'status')
          ?? dispositions.get(recordId)?.status;
        if (isWosDispositionLocked(currentStatus)) {
          return fail(
            `Filing "${recordId}" is locked in "${currentStatus}" disposition and cannot be modified or reopened.`,
            { recordId, currentStatus },
          );
        }

        const comment = readString(input, 'rationale', 'comment', 'reason', 'body');
        const caseId = readString(input, 'caseId', 'caseLedgerId') ?? options.defaultCaseId;
        const responseHash = readString(input, 'responseHash');

        if (kind === 'review-return') {
          if (!comment) {
            return fail('Returning a filing with questions requires a comment or rationale.');
          }
          let finding: WosReviewFinding | undefined;
          if (reviewMemos && caseId && responseHash) {
            const findingId = readString(input, 'findingId');
            if (findingId) {
              finding = await reviewMemos.appendReviewEntry(caseId, findingId, {
                entryKind: 'reviewer-follow-up',
                body: comment,
              });
            } else {
              finding = await reviewMemos.createReviewFinding(caseId, {
                responseId: recordId,
                responseHash,
                itemPath: readString(input, 'itemPath') ?? '/',
                ...(readString(input, 'itemLabel') ? { itemLabel: readString(input, 'itemLabel') } : {}),
                body: comment,
                maxRounds: 3,
                ...(isRecord(input.subject) ? { subject: input.subject as never } : {}),
              });
            }
          }
          dispositions.set(recordId, { status: 'returned', comment, updatedAt: now() });
          return complete(
            {
              recordId,
              status: 'returned',
              ...(finding ? { findingId: finding.findingId, round: finding.currentRound } : {}),
            },
            `Returned ${recordId} with review questions.`,
            finding,
          );
        }

        if (kind === 'review-reopen') {
          if (!comment) {
            return fail('Reopening a filing requires a documented justification.');
          }
          let reopenRecord: WosSubjectReopenRecord | undefined;
          if (reviewMemos && caseId && responseHash && isRecord(input.subject)) {
            reopenRecord = await reviewMemos.createSubjectReopen(caseId, {
              subject: input.subject as never,
              responseId: recordId,
              responseHash,
              reason: comment,
            });
          }
          dispositions.set(recordId, { status: 'reopened', comment, updatedAt: now() });
          return complete(
            {
              recordId,
              status: 'reopened',
              isolatedSubject: isRecord(input.subject),
              ...(reopenRecord ? { reopenId: reopenRecord.reopenId } : {}),
            },
            `Reopened ${recordId} in isolation without impacting compliant sibling records.`,
            reopenRecord,
          );
        }

        const nextDisposition: WosCanonicalDisposition =
          kind === 'review-best-and-final'
            ? 'best-and-final'
            : kind === 'review-accept-with-comments' || (kind === 'review-approve' && comment)
              ? 'accepted-with-comments'
              : 'accepted';
        dispositions.set(recordId, {
          status: nextDisposition,
          ...(comment ? { comment } : {}),
          updatedAt: now(),
        });
        return complete(
          { recordId, status: nextDisposition },
          `Recorded "${nextDisposition}" disposition for ${recordId}.`,
        );
      }

      if (kind === 'authorized-export') {
        if (input.authorized === false) {
          return fail('Export is not authorized for this actor or scope.');
        }
        const caseId = readString(input, 'caseId') ?? options.defaultCaseId;
        if (reviewMemos && caseId && isRecord(input.subject)) {
          const exported = await reviewMemos.exportSubjectReview(caseId, {
            subject: input.subject as never,
            includeDispositions: true,
            includeFindings: true,
            includeReopens: true,
            includeCanonicalResponse: input.includeCanonicalResponse === true,
          });
          lastExport = exported;
          return complete(
            {
              format: readString(input, 'format') ?? 'json',
              subjectId: exported.subject.id,
              exportDigest: exported.exportDigest,
              siblingIsolationVerified: exported.siblingIsolationVerified,
            },
            `Generated verified sibling-isolated export (${exported.exportDigest}).`,
            exported,
          );
        }
        return complete(
          {
            format: readString(input, 'format') ?? 'json',
            subjectId: readString(input, 'subjectId'),
          },
          `Completed authorized export (${readString(input, 'format') ?? 'json'}).`,
        );
      }

      return complete(
        { actionRef: request.actionRef, ...(eventName ? { eventName } : {}) },
        `Handled workflow action ${request.actionRef}.`,
      );
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'Workflow action failed');
    }
  };

  return {
    widgetActionExecutor,
    getAuditLog: () => auditLog,
    getLastExport: () => lastExport,
    getDispositions: () => dispositions,
  };
}
