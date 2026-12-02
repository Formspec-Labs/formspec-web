import { useEffect, useId, useState } from 'react';
import type { DraftKey, DraftPort, DraftRecord, DraftRepinInput } from '@formspec-org/surface';
import {
  buildDraftRepinInput,
  formatFieldPreviewValue,
  repinResultErrorMessage,
  selectRefillEntries,
  type DraftVersionRepinPort,
  type NewerFilingUpdate,
  type RefillFieldCandidate,
} from './draft-repin.ts';

export interface DraftNewerFilingRepinPanelProps {
  readonly draftKey: DraftKey;
  readonly definitionVersion: string;
  readonly draft: DraftRecord;
  readonly updates: readonly NewerFilingUpdate[];
  readonly refillCandidates: readonly RefillFieldCandidate[];
  readonly draftPort: Pick<DraftPort, 'repinDraft'>;
  readonly onRepinned: (draft: DraftRecord) => void;
  readonly defaultSelectedFields?: readonly string[];
  readonly refreshOptionSnapshot?: boolean;
}

/**
 * Displays a plain-language notice when a newer upstream filing exists for one or more
 * `at-open` pinned references and lets the preparer explicitly re-pin and choose which
 * individual fields to refill. Never auto-repins and preserves the prior draft on failure.
 */
export function DraftNewerFilingRepinPanel({
  draftKey,
  definitionVersion,
  draft,
  updates,
  refillCandidates,
  draftPort,
  onRepinned,
  defaultSelectedFields = [],
  refreshOptionSnapshot,
}: DraftNewerFilingRepinPanelProps) {
  const defaultKey = defaultSelectedFields.join('\0');
  const updatesKey = updates
    .map((u) => `${u.instance}:${u.priorPin.valueDigest}:${u.newer.responseId}:${u.newer.responseHash}`)
    .join('|');
  const candidatesKey = refillCandidates
    .map((c) => `${c.instance ?? ''}:${c.fieldPath}`)
    .join('|');

  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedFields, setSelectedFields] = useState<ReadonlySet<string>>(
    () => new Set(defaultSelectedFields),
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<
    { readonly status: string; readonly message: string } | undefined
  >(undefined);
  const headingId = useId();

  useEffect(() => {
    setSelectedFields(new Set(defaultKey ? defaultKey.split('\0') : []));
    setPickerOpen(false);
    setErrorState(undefined);
  }, [
    draftKey.scope,
    draftKey.definitionUrl,
    draftKey.subject?.id,
    draft.revision,
    updatesKey,
    candidatesKey,
    defaultKey,
  ]);

  if (updates.length === 0) return null;

  const canRepin = typeof draftPort.repinDraft === 'function';
  const labels = updates.map((u) => u.label).join(', ');

  function toggleField(fieldPath: string) {
    setSelectedFields((prev) => {
      const next = new Set(prev);
      if (next.has(fieldPath)) {
        next.delete(fieldPath);
      } else {
        next.add(fieldPath);
      }
      return next;
    });
  }

  async function applyRepin() {
    if (submitting || !draftPort.repinDraft) return;
    setSubmitting(true);
    setErrorState(undefined);
    try {
      const request = buildDraftRepinInput({
        key: draftKey,
        definitionVersion,
        expectedRevision: draft.revision,
        updates,
        candidates: refillCandidates,
        selectedFields,
        refreshOptionSnapshot,
      });
      const result = await draftPort.repinDraft(request);
      if (result.status === 'repinned') {
        setSelectedFields(new Set());
        setPickerOpen(false);
        setErrorState(undefined);
        onRepinned(result.draft);
        return;
      }
      setErrorState({
        status: result.status,
        message: repinResultErrorMessage(result.status),
      });
    } catch {
      setErrorState({
        status: 'error',
        message: repinResultErrorMessage('error'),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="fs-draft-repin-notice"
      role="region"
      aria-labelledby={headingId}
      data-repin-notice="newer"
    >
      <p id={headingId} className="fs-draft-repin-notice__lead">
        A newer filing is available for {labels}. Your draft still uses the version from when you opened it.
      </p>

      {errorState ? (
        <p role="alert" className="fs-draft-repin-notice__error" data-repin-error={errorState.status}>
          {errorState.message}
        </p>
      ) : null}

      {!pickerOpen ? (
        <div className="fs-draft-repin-notice__actions">
          {canRepin ? (
            <button
              type="button"
              className="fs-draft-repin-notice__button"
              onClick={() => {
                setErrorState(undefined);
                setPickerOpen(true);
              }}
            >
              Review and update reference
            </button>
          ) : null}
        </div>
      ) : (
        <div className="fs-draft-repin-picker" data-repin-picker="open">
          <p className="fs-draft-repin-picker__note">
            Choose any fields you want to refill from the newer filing. Unselected fields keep your current answers.
          </p>

          {refillCandidates.length > 0 ? (
            <fieldset className="fs-draft-repin-picker__fields">
              <legend>Fields to refill</legend>
              <ul role="list">
                {refillCandidates.map((candidate) => {
                  const checked = selectedFields.has(candidate.fieldPath);
                  return (
                    <li key={candidate.fieldPath} data-refill-field={candidate.fieldPath}>
                      <label>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={submitting}
                          onChange={() => toggleField(candidate.fieldPath)}
                        />{' '}
                        <span>{candidate.label}</span>{' '}
                        <span data-current-value="">
                          (Current: {formatFieldPreviewValue(candidate.currentValue)} {'->'} Newer:{' '}
                          {formatFieldPreviewValue(candidate.proposedValue)})
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ) : null}

          <div className="fs-draft-repin-picker__actions">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void applyRepin()}
            >
              {submitting ? 'Updating reference...' : 'Apply update'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setErrorState(undefined);
                setPickerOpen(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export interface DraftVersionMismatchRecoveryPanelProps {
  readonly draftKey: DraftKey;
  readonly storedVersion: string;
  readonly currentVersion: string;
  readonly revision: string;
  readonly draftPort: Partial<DraftVersionRepinPort>;
  readonly instances?: readonly DraftRepinInput['instances'][number][];
  readonly refillCandidates?: readonly RefillFieldCandidate[];
  readonly onRecovered: (draft: DraftRecord) => void;
  readonly onKeepExisting?: () => void;
  readonly onRestart?: () => Promise<void>;
}

/**
 * ADR 0175 authorized Definition version-mismatch recovery UI.
 * Never silently discards or migrates a draft; lets an authorized preparer explicitly
 * re-pin the draft to the current form version (with optional instances & per-field refill)
 * or keep / restart cleanly.
 */
export function DraftVersionMismatchRecoveryPanel({
  draftKey,
  storedVersion,
  currentVersion,
  revision,
  draftPort,
  instances,
  refillCandidates = [],
  onRecovered,
  onKeepExisting,
  onRestart,
}: DraftVersionMismatchRecoveryPanelProps) {
  const candidatesKey = refillCandidates
    .map((c) => `${c.instance ?? ''}:${c.fieldPath}`)
    .join('|');
  const [selectedFields, setSelectedFields] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmingRestart, setConfirmingRestart] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorState, setErrorState] = useState<
    { readonly status: string; readonly message: string } | undefined
  >(undefined);
  const headingId = useId();

  useEffect(() => {
    setSelectedFields(new Set());
    setConfirmingRestart(false);
    setErrorState(undefined);
  }, [
    draftKey.scope,
    draftKey.definitionUrl,
    draftKey.subject?.id,
    storedVersion,
    currentVersion,
    revision,
    candidatesKey,
  ]);

  const canRepinVersion = typeof draftPort.repinDefinitionVersion === 'function';

  function toggleField(fieldPath: string) {
    setSelectedFields((prev) => {
      const next = new Set(prev);
      if (next.has(fieldPath)) next.delete(fieldPath);
      else next.add(fieldPath);
      return next;
    });
  }

  async function runVersionRepin() {
    if (busy || !draftPort.repinDefinitionVersion) return;
    setBusy(true);
    setErrorState(undefined);
    try {
      const { refillFields, refillValues } = selectRefillEntries(refillCandidates, selectedFields);
      const hasRefillValues = Object.keys(refillValues).length > 0;
      const result = await draftPort.repinDefinitionVersion({
        key: draftKey,
        storedVersion,
        targetDefinitionVersion: currentVersion,
        expectedRevision: revision,
        ...(instances && instances.length > 0 ? { instances } : {}),
        ...(refillFields.length > 0
          ? {
              refillFields,
              ...(hasRefillValues ? { refillValues } : {}),
            }
          : {}),
        refreshOptionSnapshot: true,
      });
      if (result.status === 'repinned') {
        setSelectedFields(new Set());
        setConfirmingRestart(false);
        setErrorState(undefined);
        onRecovered(result.draft);
        return;
      }
      setErrorState({
        status: result.status,
        message: repinResultErrorMessage(result.status),
      });
    } catch {
      setErrorState({
        status: 'error',
        message: repinResultErrorMessage('error'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function runRestart() {
    if (busy || !onRestart) return;
    setBusy(true);
    setErrorState(undefined);
    try {
      await onRestart();
    } catch {
      setErrorState({
        status: 'error',
        message: 'Could not discard the previous draft. Your saved draft was not changed.',
      });
    } finally {
      setBusy(false);
      setConfirmingRestart(false);
    }
  }

  return (
    <section
      className="fs-draft-version-recovery"
      role="region"
      aria-labelledby={headingId}
      data-recovery-kind="version-mismatch"
      data-stored-version={storedVersion}
      data-current-version={currentVersion}
    >
      <h2 id={headingId}>This draft uses an earlier form version</h2>
      <p>
        Your saved draft was created with version {storedVersion}. The current form version is{' '}
        {currentVersion}. Your saved answers have not been changed.
      </p>

      {errorState ? (
        <p role="alert" data-recovery-error={errorState.status}>
          {errorState.message}
        </p>
      ) : null}

      {canRepinVersion && refillCandidates.length > 0 ? (
        <fieldset>
          <legend>Optional fields to refill for version {currentVersion}</legend>
          <ul role="list">
            {refillCandidates.map((candidate) => (
              <li key={candidate.fieldPath} data-version-refill-field={candidate.fieldPath}>
                <label>
                  <input
                    type="checkbox"
                    checked={selectedFields.has(candidate.fieldPath)}
                    disabled={busy}
                    onChange={() => toggleField(candidate.fieldPath)}
                  />{' '}
                  <span>{candidate.label}</span>{' '}
                  <span>
                    (Current: {formatFieldPreviewValue(candidate.currentValue)} {'->'} Updated:{' '}
                    {formatFieldPreviewValue(candidate.proposedValue)})
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}

      <div className="fs-draft-version-recovery__actions">
        {canRepinVersion ? (
          <button type="button" disabled={busy} onClick={() => void runVersionRepin()}>
            {busy ? 'Updating draft...' : `Update draft to version ${currentVersion}`}
          </button>
        ) : null}

        {onKeepExisting ? (
          <button type="button" disabled={busy} onClick={onKeepExisting}>
            Keep existing draft
          </button>
        ) : null}

        {onRestart && !confirmingRestart ? (
          <button type="button" disabled={busy} onClick={() => setConfirmingRestart(true)}>
            Start fresh
          </button>
        ) : null}

        {onRestart && confirmingRestart ? (
          <div role="group" aria-label="Confirm starting fresh">
            <p>Starting fresh removes your previous saved draft for this item.</p>
            <button type="button" disabled={busy} onClick={() => void runRestart()}>
              Confirm start fresh
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirmingRestart(false)}>
              Cancel
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
