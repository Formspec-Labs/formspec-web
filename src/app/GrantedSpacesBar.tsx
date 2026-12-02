import type { GrantedSpace } from '../ports/granted-spaces.ts';

export interface GrantedSpacesBarProps {
  readonly spaces: readonly GrantedSpace[];
  readonly activeScopeId: string | undefined;
  readonly onSelectSpace: (scopeId: string) => void;
  readonly label?: string;
}

/**
 * Accessible workspace space switcher rendering strictly when two or more granted
 * spaces are available.
 */
export function GrantedSpacesBar({
  spaces,
  activeScopeId,
  onSelectSpace,
  label = 'Workspace space',
}: GrantedSpacesBarProps) {
  if (spaces.length < 2) return null;

  const hasActive =
    activeScopeId !== undefined && spaces.some((space) => space.scopeId === activeScopeId);
  const selectedValue = hasActive ? activeScopeId : '';

  return (
    <div
      className="fs-granted-spaces-bar"
      role="group"
      aria-label={label}
      data-granted-spaces=""
      data-active-scope={selectedValue}
    >
      <label className="fs-granted-spaces-bar__label">
        <span>{label}</span>{' '}
        <select
          data-space-selector=""
          value={selectedValue}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (spaces.some((space) => space.scopeId === next)) {
              onSelectSpace(next);
            }
          }}
        >
          {!hasActive ? (
            <option value="" disabled>
              Select workspace
            </option>
          ) : null}
          {spaces.map((space) => (
            <option key={space.scopeId} value={space.scopeId}>
              {space.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
