/** @filedesc App Manifest version list and minimum-version predicate shared by runtime and resolver. */
/** App Manifest `$formspecBundle` versions, oldest first (App Manifest spec §2.2). */
export const APP_MANIFEST_VERSIONS = ['2.0', '2.1', '2.2', '2.3', '2.4', '2.5'];
/**
 * Whether `version` is a known App Manifest version at or after `minimum`.
 * Each 2.x minor is additive, so a rule introduced in one minor holds in every later one.
 */
export function appManifestVersionAtLeast(version, minimum) {
    const index = APP_MANIFEST_VERSIONS.indexOf(version);
    return index >= 0 && index >= APP_MANIFEST_VERSIONS.indexOf(minimum);
}
