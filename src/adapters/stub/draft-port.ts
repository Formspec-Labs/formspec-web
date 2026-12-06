import { initFormspecEngine, responseSubjectId } from '@formspec-org/engine/render';
import { parseJsonExact } from '@formspec-org/integrity-canonical';
import {
  canonicalDraftProgress,
  matchesFormSubjectPredicates,
  type CurrentDraftProgress,
  type DraftKey,
  type DraftLoadResult,
  type DraftPort,
  type DraftRecord,
  type DraftRepinInput,
  type DraftRepinResult,
  type DraftSaveInput,
  type DraftSaveResult,
  type DraftSectionPlacement,
  type DraftStartInput,
  type DraftStartResult,
  type FormStatusObservation,
  type FormStatusQuery,
  type FormSubjectMatch,
} from '@formspec-org/surface';
import type {
  FormDefinition,
  ResponseSelectionDelivery,
  ResponseSelectionOutcome,
} from '@formspec-org/types';
import { setFieldRefValue } from '../../shared/field-ref-path.ts';

interface StoredStubDraft {
  readonly scope: string;
  readonly definitionUrl: string;
  readonly definitionVersion: string;
  readonly subject?: NonNullable<DraftKey['subject']>;
  readonly draftId: string;
  revisionNumber: number;
  initializedOnly: boolean;
  snapshotJson: string;
  responseJson: string;
  pins: Record<string, ResponseSelectionDelivery>;
  summary: {
    readonly sections: readonly DraftSectionPlacement[];
    readonly progress: CurrentDraftProgress;
  } | null;
}

export interface StubDraftPortOptions {
  readonly definitions?: ReadonlyMap<string, FormDefinition>;
  readonly selectResponse?: (
    instance: string,
    key: DraftKey,
    pin?: ResponseSelectionDelivery,
  ) => Promise<ResponseSelectionOutcome> | ResponseSelectionOutcome;
  readonly isDenied?: () => boolean;
}

export interface StubDraftPort extends DraftPort {
  /** Remove a stored draft by Surface key (used by stub DraftStore delete/clear). */
  deleteKey(key: DraftKey): void;
  /** List all stored keys. */
  keys(): DraftKey[];
}

function serializeKey(key: DraftKey): string {
  return JSON.stringify([key.scope, key.definitionUrl, key.subject?.id ?? null]);
}

function sameSections(
  left: readonly DraftSectionPlacement[],
  right: readonly DraftSectionPlacement[],
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameSubjectKeys(
  left: Readonly<Record<string, string | number>>,
  right: Readonly<Record<string, string | number>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.hasOwn(right, key) && left[key] === right[key]);
}

function deliveryFromOutcome(
  outcome: Extract<ResponseSelectionOutcome, { status: 'available' }>,
): ResponseSelectionDelivery {
  const { status: _status, newer: _newer, ...delivery } = outcome;
  return structuredClone(delivery);
}

function matchesDelivery(
  expected: ResponseSelectionDelivery,
  actual: ResponseSelectionDelivery | undefined,
): boolean {
  if (!actual || !actual.pinned) return false;
  if (actual.valueDigest !== expected.valueDigest || actual.none !== expected.none) {
    return false;
  }
  if (actual.records.length !== expected.records.length) {
    return false;
  }
  for (let i = 0; i < expected.records.length; i += 1) {
    const exp = expected.records[i]!;
    const act = actual.records[i]!;
    if (
      act.responseId !== exp.responseId ||
      act.definitionVersion !== exp.definitionVersion ||
      act.responseHash !== exp.responseHash
    ) {
      return false;
    }
  }
  return true;
}

function matchesRecords(
  priorRecords: NonNullable<DraftRepinInput['instances'][number]['priorRecords']>,
  pinRecords: ResponseSelectionDelivery['records'],
): boolean {
  if (priorRecords.length !== pinRecords.length) return false;
  for (let i = 0; i < priorRecords.length; i += 1) {
    const reqRec = priorRecords[i]!;
    const pinRec = pinRecords[i]!;
    if (
      reqRec.responseId !== pinRec.responseId ||
      reqRec.definitionVersion !== pinRec.definitionVersion ||
      (reqRec.responseHash !== undefined && reqRec.responseHash !== pinRec.responseHash)
    ) {
      return false;
    }
  }
  return true;
}

function fallbackSubjectPredicateMatch(
  subject: DraftKey['subject'],
  match: FormSubjectMatch,
): boolean {
  if (!subject || subject.type !== match.type) return false;
  for (const predicate of match.predicates) {
    if (!Object.hasOwn(subject.keys, predicate.key)) return false;
    const actual = subject.keys[predicate.key];
    if (actual === undefined) return false;
    switch (predicate.op) {
      case 'eq':
        if (actual !== predicate.value) return false;
        break;
      case 'le':
        if (typeof actual === 'number' && typeof predicate.value === 'number') {
          if (!(actual <= predicate.value)) return false;
        } else if (String(actual) > String(predicate.value)) {
          return false;
        }
        break;
      case 'ge':
        if (typeof actual === 'number' && typeof predicate.value === 'number') {
          if (!(actual >= predicate.value)) return false;
        } else if (String(actual) < String(predicate.value)) {
          return false;
        }
        break;
    }
  }
  return true;
}

/**
 * In-memory `@formspec-org/surface` `DraftPort` for demo/stub compositions and tests.
 */
export function stubDraftPort(options: StubDraftPortOptions = {}): StubDraftPort {
  const drafts = new Map<string, StoredStubDraft>();
  const startedAttempts = new Map<string, NonNullable<DraftKey['subject']>>();
  const inFlightStarts = new Map<string, Promise<DraftStartResult>>();
  let counter = 0;

  async function validateCreationPins(
    key: DraftKey,
    creationPins: DraftSaveInput['creationPins'],
  ): Promise<
    | { readonly ok: true; readonly pins: Record<string, ResponseSelectionDelivery> }
    | { readonly ok: false; readonly instance: string }
  > {
    const definition = options.definitions?.get(key.definitionUrl);
    if (!definition || !options.selectResponse) {
      return {
        ok: true,
        pins: creationPins ? structuredClone(creationPins) : {},
      };
    }
    const nextPins: Record<string, ResponseSelectionDelivery> = creationPins
      ? structuredClone(creationPins)
      : {};
    for (const [name, instance] of Object.entries(definition.instances ?? {})) {
      if (instance.response?.pin !== 'at-open') continue;
      const live = await options.selectResponse(name, key);
      if (live.status !== 'available' || !live.pinned) {
        return { ok: false, instance: name };
      }
      const expectedDelivery = deliveryFromOutcome(live);
      const observed = creationPins && Object.hasOwn(creationPins, name)
        ? creationPins[name]
        : undefined;
      if (!matchesDelivery(expectedDelivery, observed)) {
        return { ok: false, instance: name };
      }
      nextPins[name] = expectedDelivery;
    }
    return { ok: true, pins: nextPins };
  }

  return {
    async start(input: DraftStartInput): Promise<DraftStartResult> {
      if (options.isDenied?.()) return { status: 'denied' };
      const attemptKey = JSON.stringify([input.scope, input.definitionUrl, input.attemptId]);
      const existingSubject = startedAttempts.get(attemptKey);
      if (existingSubject) {
        return { status: 'started', subject: structuredClone(existingSubject) };
      }
      const existingFlight = inFlightStarts.get(attemptKey);
      if (existingFlight) {
        const result = await existingFlight;
        return result.status === 'started'
          ? { status: 'started', subject: structuredClone(result.subject) }
          : result;
      }
      const startPromise = (async (): Promise<DraftStartResult> => {
        await initFormspecEngine();
        const definition = options.definitions?.get(input.definitionUrl);
        const mintedEntry = Object.entries(definition?.subject?.keys ?? {}).find(
          ([, field]) => field.minted === true,
        );
        const mintedKeyName = mintedEntry?.[0] ?? 'unit_id';
        counter += 1;
        const mintedValue = `unit-${counter}`;
        const fullKeys: Record<string, string | number> = {
          ...input.subject.keys,
          [mintedKeyName]: mintedValue,
        };
        const subjectId = responseSubjectId(input.subject.type, fullKeys);
        const subject: NonNullable<DraftKey['subject']> = {
          id: subjectId,
          type: input.subject.type,
          keys: fullKeys,
        };
        const key: DraftKey = {
          scope: input.scope,
          definitionUrl: input.definitionUrl,
          subject,
        };
        const initialPins: Record<string, ResponseSelectionDelivery> = {};
        if (definition && options.selectResponse) {
          for (const [name, instance] of Object.entries(definition.instances ?? {})) {
            if (instance.response?.pin !== 'at-open') continue;
            const live = await options.selectResponse(name, key);
            if (live.status !== 'available' || !live.pinned) {
              return { status: 'pin-unavailable', instance: name };
            }
            initialPins[name] = deliveryFromOutcome(live);
          }
        }
        const draftId = `stub-draft-${counter}`;
        drafts.set(serializeKey(key), {
          scope: input.scope,
          definitionUrl: input.definitionUrl,
          definitionVersion: input.definitionVersion,
          subject: structuredClone(subject),
          draftId,
          revisionNumber: 1,
          initializedOnly: true,
          snapshotJson: '',
          responseJson: '',
          pins: initialPins,
          summary: null,
        });
        startedAttempts.set(attemptKey, structuredClone(subject));
        return { status: 'started', subject: structuredClone(subject) };
      })();
      inFlightStarts.set(attemptKey, startPromise);
      try {
        const result = await startPromise;
        return result.status === 'started'
          ? { status: 'started', subject: structuredClone(result.subject) }
          : result;
      } finally {
        inFlightStarts.delete(attemptKey);
      }
    },

    async load(key: DraftKey, definitionVersion: string): Promise<DraftLoadResult> {
      if (options.isDenied?.()) return { status: 'denied' };
      const stored = drafts.get(serializeKey(key));
      if (!stored) return { status: 'absent' };
      const revision = `${stored.draftId}:${stored.revisionNumber}`;
      if (stored.definitionVersion !== definitionVersion) {
        return { status: 'version-mismatch', storedVersion: stored.definitionVersion, revision };
      }
      if (stored.initializedOnly) {
        return {
          status: 'initialized',
          revision,
          pins: structuredClone(stored.pins),
        };
      }
      const draft: DraftRecord = {
        revision,
        snapshotJson: stored.snapshotJson,
        responseJson: stored.responseJson,
        pins: structuredClone(stored.pins),
      };
      return { status: 'loaded', draft };
    },

    async save(input: DraftSaveInput): Promise<DraftSaveResult> {
      if (options.isDenied?.()) return { status: 'denied' };
      const serialized = serializeKey(input.key);
      if (input.expectedRevision === null) {
        if (drafts.has(serialized)) return { status: 'conflict' };
        const checkedPins = await validateCreationPins(input.key, input.creationPins);
        if (!checkedPins.ok) {
          return { status: 'pin-unavailable', instance: checkedPins.instance };
        }
        if (options.isDenied?.()) return { status: 'denied' };
        // Re-check after awaiting pin checks so concurrent null creates stay strictly single-winner.
        if (drafts.has(serialized)) return { status: 'conflict' };
        counter += 1;
        const draftId = `stub-draft-${counter}`;
        const progress = input.summary ? canonicalDraftProgress(input.summary.progress) : undefined;
        drafts.set(serialized, {
          scope: input.key.scope,
          definitionUrl: input.key.definitionUrl,
          definitionVersion: input.definitionVersion,
          subject: input.key.subject ? structuredClone(input.key.subject) : undefined,
          draftId,
          revisionNumber: 1,
          initializedOnly: false,
          snapshotJson: input.snapshotJson,
          responseJson: input.responseJson,
          pins: checkedPins.pins,
          summary:
            input.summary && progress
              ? { sections: structuredClone(input.summary.sections), progress }
              : null,
        });
        return { status: 'saved', revision: `${draftId}:1` };
      }
      const existing = drafts.get(serialized);
      if (!existing) return { status: 'conflict' };
      const currentRevision = `${existing.draftId}:${existing.revisionNumber}`;
      if (currentRevision !== input.expectedRevision) return { status: 'conflict' };
      existing.revisionNumber += 1;
      existing.initializedOnly = false;
      existing.snapshotJson = input.snapshotJson;
      existing.responseJson = input.responseJson;
      const progress = input.summary ? canonicalDraftProgress(input.summary.progress) : undefined;
      existing.summary =
        input.summary && progress
          ? { sections: structuredClone(input.summary.sections), progress }
          : null;
      return { status: 'saved', revision: `${existing.draftId}:${existing.revisionNumber}` };
    },

    async repinDraft(input: DraftRepinInput): Promise<DraftRepinResult> {
      if (options.isDenied?.()) return { status: 'denied' };
      const stored = drafts.get(serializeKey(input.key));
      if (!stored || stored.initializedOnly) return { status: 'conflict' };
      const currentRevision = `${stored.draftId}:${stored.revisionNumber}`;
      if (currentRevision !== input.expectedRevision) return { status: 'conflict' };
      for (const req of input.instances) {
        const prior = stored.pins[req.instance];
        if (!prior || prior.valueDigest !== req.priorValueDigest) {
          return { status: 'conflict' };
        }
        if (req.priorRecords !== undefined && !matchesRecords(req.priorRecords, prior.records)) {
          return { status: 'conflict' };
        }
      }

      const nextPins: Record<string, ResponseSelectionDelivery> = structuredClone(stored.pins);
      if (options.selectResponse) {
        for (const req of input.instances) {
          const fresh = await options.selectResponse(req.instance, input.key);
          if (fresh.status !== 'available' || !fresh.pinned) {
            return { status: 'pin-unavailable', instance: req.instance };
          }
          nextPins[req.instance] = deliveryFromOutcome(fresh);
        }
        if (options.isDenied?.()) return { status: 'denied' };
        if (`${stored.draftId}:${stored.revisionNumber}` !== input.expectedRevision) {
          return { status: 'conflict' };
        }
      }

      const nextSnapshot = parseJsonExact(stored.snapshotJson) as Record<string, unknown>;
      const nextResponse = parseJsonExact(stored.responseJson) as Record<string, unknown>;
      if (input.refillFields && input.refillValues) {
        let snapData =
          nextSnapshot.data && typeof nextSnapshot.data === 'object' && !Array.isArray(nextSnapshot.data)
            ? (nextSnapshot.data as Record<string, unknown>)
            : {};
        let respData =
          nextResponse.data && typeof nextResponse.data === 'object' && !Array.isArray(nextResponse.data)
            ? (nextResponse.data as Record<string, unknown>)
            : {};
        for (const field of input.refillFields) {
          if (Object.hasOwn(input.refillValues, field) && input.refillValues[field] !== undefined) {
            const value = input.refillValues[field];
            snapData = setFieldRefValue(snapData, field, value);
            respData = setFieldRefValue(respData, field, value);
          }
        }
        nextSnapshot.data = snapData;
        nextResponse.data = respData;
      }

      stored.revisionNumber += 1;
      stored.pins = nextPins;
      stored.summary = null;
      stored.snapshotJson = JSON.stringify(nextSnapshot);
      stored.responseJson = JSON.stringify(nextResponse);
      const draft: DraftRecord = {
        revision: `${stored.draftId}:${stored.revisionNumber}`,
        snapshotJson: stored.snapshotJson,
        responseJson: stored.responseJson,
        pins: structuredClone(stored.pins),
      };
      return { status: 'repinned', draft };
    },

    async readSummaries(
      queries: readonly FormStatusQuery[],
      input: { previewScope: string | undefined; signal: AbortSignal },
    ): Promise<ReadonlyMap<string, FormStatusObservation>> {
      const out = new Map<string, FormStatusObservation>();
      if (options.isDenied?.()) {
        for (const query of queries) {
          out.set(query.key, {
            draft: { status: 'unavailable' },
            filing: { status: 'unavailable' },
          });
        }
        return out;
      }
      const scope = input.previewScope ?? '';
      for (const query of queries) {
        if (query.subjectMatch) {
          const definition = options.definitions?.get(query.definitionUrl);
          const matches: StoredStubDraft[] = [];
          for (const stored of drafts.values()) {
            if (stored.scope !== scope || stored.definitionUrl !== query.definitionUrl) continue;
            const matched = definition
              ? matchesFormSubjectPredicates(definition, stored.subject, query.subjectMatch)
              : fallbackSubjectPredicateMatch(stored.subject, query.subjectMatch);
            if (matched) {
              matches.push(stored);
            }
          }
          if (matches.length === 0) {
            out.set(query.key, {
              draft: { status: 'absent' },
              filing: { status: 'none' },
              subjectMatch: 'none',
            });
            continue;
          }
          if (matches.length > 1) {
            out.set(query.key, {
              draft: { status: 'unavailable' },
              filing: { status: 'unavailable' },
              subjectMatch: 'ambiguous',
            });
            continue;
          }
          const matchedDraft = matches[0]!;
          const resolvedSubject = matchedDraft.subject!;
          if (matchedDraft.initializedOnly) {
            out.set(query.key, {
              draft: { status: 'absent' },
              filing: { status: 'none' },
              subject: structuredClone(resolvedSubject),
              subjectMatch: 'matched',
            });
            continue;
          }
          if (!matchedDraft.summary) {
            out.set(query.key, {
              draft: { status: 'unavailable' },
              filing: { status: 'none' },
              subject: structuredClone(resolvedSubject),
              subjectMatch: 'matched',
            });
            continue;
          }
          if (
            matchedDraft.definitionVersion !== query.definitionVersion ||
            !sameSections(matchedDraft.summary.sections, query.sections)
          ) {
            out.set(query.key, {
              draft: { status: 'stale' },
              filing: { status: 'none' },
              subject: structuredClone(resolvedSubject),
              subjectMatch: 'matched',
            });
            continue;
          }
          out.set(query.key, {
            draft: structuredClone(matchedDraft.summary.progress),
            filing: { status: 'none' },
            subject: structuredClone(resolvedSubject),
            subjectMatch: 'matched',
          });
          continue;
        }

        let matched: StoredStubDraft | undefined;
        for (const stored of drafts.values()) {
          if (stored.scope !== scope || stored.definitionUrl !== query.definitionUrl) continue;
          if (query.subject) {
            if (
              !stored.subject ||
              stored.subject.type !== query.subject.type ||
              !sameSubjectKeys(stored.subject.keys, query.subject.keys)
            ) {
              continue;
            }
          } else if (stored.subject !== undefined) {
            continue;
          }
          matched = stored;
          break;
        }
        if (!matched || matched.initializedOnly) {
          out.set(query.key, { draft: { status: 'absent' }, filing: { status: 'none' } });
          continue;
        }
        if (!matched.summary) {
          out.set(query.key, { draft: { status: 'unavailable' }, filing: { status: 'none' } });
          continue;
        }
        if (
          matched.definitionVersion !== query.definitionVersion ||
          !sameSections(matched.summary.sections, query.sections)
        ) {
          out.set(query.key, { draft: { status: 'stale' }, filing: { status: 'none' } });
          continue;
        }
        out.set(query.key, {
          draft: structuredClone(matched.summary.progress),
          filing: { status: 'none' },
        });
      }
      return out;
    },

    deleteKey(key: DraftKey): void {
      drafts.delete(serializeKey(key));
    },

    keys(): DraftKey[] {
      return [...drafts.values()].map((stored) => ({
        scope: stored.scope,
        definitionUrl: stored.definitionUrl,
        ...(stored.subject ? { subject: structuredClone(stored.subject) } : {}),
      }));
    },
  };
}
