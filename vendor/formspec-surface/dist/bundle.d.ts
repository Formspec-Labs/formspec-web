/**
 * @filedesc Bundle export → typed artifacts a renderer can hold.
 *
 * A bundle export is `{manifest, documents}`: the manifest indirects every
 * artifact through a URL, and `documents` holds each one keyed by that URL. A
 * shell cannot match its first route until something resolves those URLs into a
 * `SurfaceDocument`, a `ThemeDocument`, a `FormDefinition` (gap ledger
 * `bundle-manifest-dereference`).
 *
 * ## Why not `resolveArtifacts`
 *
 * `resolveArtifacts` (`@formspec-org/app-graph`) is genuinely on the public
 * export surface, knows every manifest slot and its `$formspec*` discriminator,
 * version-gates by `$formspecBundle`, and reports diagnostics instead of
 * throwing. It models a **different shape**, twice over:
 *
 * - it resolves sibling refs through a caller-supplied `ArtifactLoader`, i.e. a
 *   manifest whose artifacts live somewhere else — but a bundle export has
 *   already inlined them, so the loader a caller would pass is
 *   `({ref}) => export.documents[ref.url]`: the lookup itself, wrapped; and
 * - `ArtifactResolutionHandle.document` is `unknown` by design ("preserved only
 *   as data evidence"), so a renderer must narrow every artifact by hand.
 *
 * It is built to produce a validation report, not to hand a renderer typed
 * artifacts. This hands the renderer typed artifacts and resolves the App
 * Manifest entry Surface that runtime composition needs. It does not validate
 * discriminators, schemas, sibling versions, or unsupported manifest versions.
 * A host that wants that report runs `resolveArtifacts` alongside. The
 * validating bundle-export arm still belongs beside `resolveArtifacts`, and the
 * ledger entry stays open for it.
 *
 * ## Missing documents are diagnostics, not exceptions
 *
 * The spike threw on a missing document, reasoning that a shell rendering half a
 * bundle is worse than one that refuses. That is right about the *outcome* and
 * wrong about the *mechanism*: throwing means the host learns about one missing
 * artifact at a time and cannot show a person what is wrong. This collects every
 * absence and lets the host decide — refuse, or render what resolved with the
 * gaps named. {@link bundleIsRenderable} reports structural readiness only;
 * authenticity and deployment admission remain separate host decisions.
 */
import type { ComponentDocument, LocaleDocument, ExperienceDocument, FormDefinition, OntologyDocument, ReferencesDocument, RegistryDocument, ResponseActionsDocument, SurfaceDocument, ThemeDocument } from '@formspec-org/types';
import type { ScreenerDocumentHandle } from './screener-slot.js';
import type { DataSourceAuthorizer, DataSourceCatalogHandle } from './data-source-loader.js';
import type { MappingDocumentHandle } from './definition-form-initial-data.js';
import type { SurfaceDefinitionComponentResolver } from './slot-plan.js';
import { type SurfaceDiagnostic } from './diagnostics.js';
import type { ExperienceDocumentHandle } from './experience-unit.js';
export interface BundleArtifactRef {
    url: string;
    version?: string;
}
export interface BundleMappingArtifactRef extends BundleArtifactRef {
    /** Author-chosen App Manifest handle used by Mapping consumers. */
    handle: string;
}
export interface BundleManifest {
    $formspecBundle?: string;
    version?: string;
    id?: string;
    title?: string;
    'x-generation'?: {
        anchors?: readonly string[];
    };
    screeners?: readonly BundleArtifactRef[];
    locales?: readonly (BundleArtifactRef & {
        locale: string;
    })[];
    /** Legacy single Component association. */
    component?: BundleArtifactRef;
    /** Ordered Component associations. */
    components?: readonly BundleArtifactRef[];
    definitions?: readonly BundleArtifactRef[];
    experience?: BundleArtifactRef;
    experiences?: readonly BundleArtifactRef[];
    theme?: BundleArtifactRef;
    /** Legacy single References association. App Manifest 2.4 adds referenceDocuments[]. */
    references?: BundleArtifactRef;
    /** Ordered, target-aware References associations. Legacy references loads first when both exist. */
    referenceDocuments?: readonly BundleArtifactRef[];
    /** Legacy single Ontology association. App Manifest 2.4 adds ontologies[]. */
    ontology?: BundleArtifactRef;
    /** Ordered, target-aware Ontology associations. Legacy ontology loads first when both exist. */
    ontologies?: readonly BundleArtifactRef[];
    registries?: readonly BundleArtifactRef[];
    /** Legacy single Response Actions association. App Manifest 2.4 adds responseActionDocuments[]. */
    responseActions?: BundleArtifactRef;
    /** Ordered Response Actions associations. Legacy responseActions loads first when both exist. */
    responseActionDocuments?: readonly BundleArtifactRef[];
    dataSources?: readonly BundleArtifactRef[];
    mappings?: readonly BundleMappingArtifactRef[];
    surfaces?: readonly BundleArtifactRef[];
    entrySurface?: string;
    modules?: readonly {
        id: string;
        version: string;
    }[];
    sessions?: readonly unknown[];
}
export interface BundleExport {
    manifest: BundleManifest;
    documents: Readonly<Record<string, unknown>>;
}
export interface ResolvedBundle {
    manifest: BundleManifest;
    title: string | undefined;
    screenerHandles?: readonly ScreenerDocumentHandle[];
    /** Manifested Component documents loaded alongside Definitions and Surfaces. */
    components?: readonly ComponentDocument[];
    /** Manifested Locale resources; each renderer selects its own exact target. */
    localeDocuments?: readonly LocaleDocument[];
    surfaces: readonly SurfaceDocument[];
    /**
     * The exact loaded Surface selected by App Manifest 2.4 and later.
     *
     * `null` means 2.4+ selected no Surface (valid zero-Surface app, ambiguous
     * omission, or unresolved explicit selector). Older 2.x bundles omit this
     * property so composition retains their historical manifest-order rule.
     */
    entrySurface?: SurfaceDocument | null;
    /**
     * Manifest URL for each resolved Surface object. Object identity preserves
     * the exact ref even when malformed documents repeat a local `id`.
     */
    surfaceRefs?: ReadonlyMap<SurfaceDocument, string> | undefined;
    experiences: readonly ExperienceDocument[];
    /**
     * Loaded Experiences paired with their exact App Manifest URLs.
     *
     * Optional so callers that construct legacy `ResolvedBundle` values by hand
     * keep unqualified unit resolution. Qualified bindings fail closed without
     * these handles.
     */
    experienceHandles?: readonly ExperienceDocumentHandle[] | undefined;
    /** The TENANT theme. Which routes may see it is `theme-authority.ts`'s call. */
    tenantTheme: ThemeDocument | undefined;
    /**
     * Loaded References documents in manifest order.
     *
     * Each document keeps its own targetDefinition; renderers select only the
     * documents targeting the active Definition.
     */
    references?: readonly ReferencesDocument[] | undefined;
    /**
     * Loaded Ontology documents in manifest order.
     *
     * Order is significant because Ontology/Assist resolution gives a later
     * binding precedence for the same target path.
     */
    ontologies?: readonly OntologyDocument[] | undefined;
    registries: readonly RegistryDocument[];
    /** Loaded legacy then plural Response Actions documents in manifest order. */
    responseActions: readonly ResponseActionsDocument[];
    /** Exact manifested catalog handles; source ids are never resolved globally. */
    dataSources?: readonly DataSourceCatalogHandle[] | undefined;
    /** Loaded Mapping documents paired with their exact App Manifest handles. */
    mappings?: readonly MappingDocumentHandle[] | undefined;
    /** Definitions keyed by the URL a `definition-form` binding names. */
    definitions: ReadonlyMap<string, FormDefinition>;
    diagnostics: readonly SurfaceDiagnostic[];
}
export declare function dereferenceBundleExport(bundle: BundleExport): ResolvedBundle;
/**
 * Resolves the authored Definition Component document from a bundle's `component`
 * or `components` entries with precedence: slot match -> route match -> definition-wide match,
 * skipping `app-shell` component entries.
 */
export declare function createBundleComponentResolver(source: ResolvedBundle | BundleExport): SurfaceDefinitionComponentResolver | undefined;
/**
 * Authorizes exclusively Data Source entries whose runtime declares
 * `authorizationBoundary: 'formspec-session'`, refusing all others fail-closed.
 */
export declare function createSessionBoundaryDataSourceAuthorizer(bundle: ResolvedBundle): DataSourceAuthorizer;
/**
 * A bundle is renderable when nothing it *lists* is absent. Structural absence
 * only — this makes no claim about validity or authenticity, returns no
 * verification verdict, and supplies no default. `resolveArtifacts`, the
 * app-graph validator, and the host's verification gate remain separate.
 */
export declare function bundleIsRenderable(bundle: ResolvedBundle): boolean;
