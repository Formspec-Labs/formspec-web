import type Ajv2020 from 'ajv/dist/2020.js';
import type {
  AnySchemaObject,
  ErrorObject,
  ValidateFunction,
} from 'ajv/dist/2020.js';
import type {
  AppGraphSchemaValidator,
  ModulePayloadSchemaResource,
  SchemaValidationIssue,
} from '@formspec-org/app-graph';
import type { DataSourcePayloadValidator } from '@formspec-org/surface';
import type {
  SurfaceBundleValidationConfig,
} from '../../verifying-surface/admission.ts';
import type { SupportedArtifactKind } from './canonical-schemas.ts';
import type responseSchemaDocumentType from '../../../vendor/formspec-schemas/response.schema.json';

type CanonicalSchema = AnySchemaObject & { readonly $id: string };
type CanonicalResponseSchemaDocument = typeof responseSchemaDocumentType;

export type SurfaceBundleSchemaValidators = NonNullable<
  SurfaceBundleValidationConfig['schemaValidators']
>;

type CompiledArtifactValidators = Readonly<
  Record<SupportedArtifactKind, {
    readonly schemas: Readonly<Record<string, ValidateFunction>>;
    readonly identity?: { readonly versionField: string; readonly versions: Readonly<Record<string, string>> };
  }>
>;

type StandaloneResponseValidators = Readonly<{
  readonly validateResponse: ValidateFunction;
  readonly validateSigningContent: ValidateFunction;
}>;

let pendingArtifactValidators: Promise<CompiledArtifactValidators> | undefined;
let pendingResponseValidators: Promise<StandaloneResponseValidators> | undefined;
let pendingDefinitionValidator: Promise<ValidateFunction> | undefined;
let pendingModulePayloadResources: Promise<readonly ModulePayloadSchemaResource[]> | undefined;
let pendingResponseSchemaDocument: Promise<Readonly<CanonicalResponseSchemaDocument>> | undefined;

/** Locally qualified canonical references for the maintained module props compiler. */
export function loadCanonicalModulePayloadSchemaResources(): Promise<readonly ModulePayloadSchemaResource[]> {
  pendingModulePayloadResources ??= import('../../../vendor/formspec-schemas/common.schema.json').then(
    ({ default: commonSchemaJson }) => {
      const uri = 'https://formspec.org/schemas/common/1.0';
      const raw = canonicalSchema(commonSchemaJson);
      if (raw.$id !== uri) throw new Error('Canonical common schema resource is unavailable or ambiguous');
      const schema = structuredClone(raw);
      freezeSchemaSnapshot(schema);
      return Object.freeze([Object.freeze({ uri, schema })]);
    },
  ).catch((error: unknown) => {
    pendingModulePayloadResources = undefined;
    throw error;
  });
  return pendingModulePayloadResources;
}

/** Lazily load a frozen snapshot of the vendored canonical Response JSON Schema document. */
export function loadResponseSchemaDocument(): Promise<Readonly<CanonicalResponseSchemaDocument>> {
  pendingResponseSchemaDocument ??= import('../../../vendor/formspec-schemas/response.schema.json').then(
    ({ default: responseSchemaJson }) => {
      const raw = canonicalSchema(responseSchemaJson);
      if (raw.$id !== 'https://formspec.org/schemas/response/1.0') {
        throw new Error('Canonical Response schema document is unavailable or unexpected');
      }
      const schema = structuredClone(responseSchemaJson);
      freezeSchemaSnapshot(schema);
      return schema;
    },
  ).catch((error: unknown) => {
    pendingResponseSchemaDocument = undefined;
    throw error;
  });
  return pendingResponseSchemaDocument;
}

// Only detached, locally loaded JSON schema documents reach this helper.
function freezeSchemaSnapshot(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  for (const child of Object.values(value)) freezeSchemaSnapshot(child);
  Object.freeze(value);
}

/**
 * Load the pre-compiled canonical standalone validators and build the
 * synchronous callback Surface bundle admission requires.
 *
 * The generated standalone validators live behind `import()` boundaries under
 * `./generated/` so admission neither pulls the Ajv runtime compiler nor calls
 * `new Function()` / `eval`, keeping strict CSP compatibility and keeping raw
 * JSON schema payloads off the render and verification paths. Every AppGraph
 * artifact kind has an explicit inventory of vendored canonical schema URIs;
 * unknown kinds and unexpected schema ids fail closed, so no document can fall
 * through to an implicit or always-successful validator.
 */
export async function loadSurfaceBundleSchemaValidators(): Promise<SurfaceBundleSchemaValidators> {
  const validators = await getCompiledArtifactValidators();
  const validate: AppGraphSchemaValidator = (input) => {
    if (!isSupportedArtifactKind(validators, input.artifactKind)) {
      return invalidOutcome({
        code: 'SURFACE-BUNDLE-SCHEMA-UNKNOWN-ARTIFACT',
        message: `No canonical schema is registered for artifact kind '${input.artifactKind}'.`,
      });
    }

    const compiled = validators[input.artifactKind];
    const schemaIds = Object.keys(compiled.schemas);
    const version = compiled.identity && isSchemaObject(input.document)
      ? input.document[compiled.identity.versionField] : undefined;
    const authoredSchemaId = typeof version === 'string' && compiled.identity
      && Object.hasOwn(compiled.identity.versions, version) ? compiled.identity.versions[version] : undefined;
    const schemaId = input.schemaId ?? (compiled.identity ? authoredSchemaId : schemaIds[0]);
    const validateDocument = schemaId !== undefined && Object.hasOwn(compiled.schemas, schemaId)
      ? compiled.schemas[schemaId] : undefined;
    if (!validateDocument || authoredSchemaId !== undefined && input.schemaId !== undefined && input.schemaId !== authoredSchemaId) {
      return invalidOutcome({
        code: 'SURFACE-BUNDLE-SCHEMA-ID-MISMATCH',
        message: `Schema '${input.schemaId}' is not supported for artifact kind '${input.artifactKind}'.`,
        details: {
          supportedSchemaIds: schemaIds,
          observedSchemaId: input.schemaId,
        },
      });
    }

    if (validateDocument(input.document)) {
      return Object.freeze({ ok: true });
    }

    return Object.freeze({
      ok: false,
      issues: schemaIssues(validateDocument.errors),
    });
  };
  return validate;
}

/** Validate a complete Response using the pre-compiled canonical standalone validator. */
export async function validateCanonicalFormResponse(document: unknown): Promise<boolean> {
  const { validateResponse } = await getStandaloneResponseValidators();
  return Boolean(validateResponse(document));
}

/** Load the pre-compiled common SigningContent standalone validator as a synchronous host callback. */
export async function loadCanonicalSigningContentValidator(): Promise<(value: unknown) => boolean> {
  const { validateSigningContent } = await getStandaloneResponseValidators();
  return value => Boolean(validateSigningContent(value));
}

export type SurfaceDataSourcePayloadValidator = (
  request: Pick<Parameters<DataSourcePayloadValidator>[0], 'schema' | 'value'>,
) => ReturnType<DataSourcePayloadValidator>;

/**
 * Build the host validator for a Data Sources entry's declared payload schema.
 *
 * Catalog schemas are untrusted until the signed app graph is admitted. This
 * boundary accepts a valid local JSON Schema or the exact bundled Response root reference, refuses other remote references,
 * and caches a validator only after compilation succeeds.
 */
export function createSurfaceDataSourcePayloadValidator(): SurfaceDataSourcePayloadValidator {
  let pendingAjv: Promise<Ajv2020> | undefined;
  const compiledSchemas = new WeakMap<object, ValidateFunction>();

  return ({ schema, value }) => {
    if (!isSchemaObject(schema)) {
      return payloadValidationFailure('The data source does not declare a valid payload schema.');
    }

    // This exact maintained root schema is pre-compiled standalone; do not resolve URLs.
    if (schema.$ref === 'https://formspec.org/schemas/response/1.0'
      && Object.keys(schema).length === 1) {
      return validateCanonicalFormResponse(value).then(valid => valid
        ? Object.freeze({ valid: true as const })
        : payloadValidationFailure('The data source payload does not match its declared schema.'));
    }

    if (containsRemoteReference(schema)) {
      return payloadValidationFailure(
        'The data source payload schema uses an unsupported remote reference.',
      );
    }

    const cached = compiledSchemas.get(schema);
    if (cached) {
      return cached(value)
        ? Object.freeze({ valid: true as const })
        : payloadValidationFailure(
          'The data source payload does not match its declared schema.',
        );
    }

    return (async () => {
      let validate: ValidateFunction;
      try {
        const snapshot = structuredClone(schema);
        pendingAjv ??= createPayloadAjv().catch((error: unknown) => {
          pendingAjv = undefined;
          throw error;
        });
        const ajv = await pendingAjv;
        if (!ajv.validateSchema(snapshot)) {
          return payloadValidationFailure(
            'The data source does not declare a valid payload schema.',
          );
        }
        validate = ajv.compile(snapshot);
      } catch {
        return payloadValidationFailure(
          'The data source does not declare a supported payload schema.',
        );
      }
      compiledSchemas.set(schema, validate);

      return validate(value)
        ? Object.freeze({ valid: true as const })
        : payloadValidationFailure(
          'The data source payload does not match its declared schema.',
        );
    })();
  };
}

const SIGNING_PAYLOAD_REFERENCES = new Set([
  'https://formspec.org/schemas/definition/1.0',
  'https://formspec.org/schemas/response/1.0',
  'https://formspec.org/schemas/common/1.0#/$defs/SigningContent',
]);

/** Opt-in review and ceremony payload profile using exact bundled canonical references. */
export function createSigningDataSourcePayloadValidator(): DataSourcePayloadValidator {
  let pendingAjv: Promise<Ajv2020> | undefined;
  const compiledSchemas = new WeakMap<object, { fingerprint: string; validate: ValidateFunction }>();
  return async ({ schema, value }) => {
    if (!isSchemaObject(schema) || containsUnsupportedSigningReference(schema)) {
      return payloadValidationFailure('The signing payload schema uses an unsupported reference or schema identity.');
    }

    // Bare canonical root references use pre-compiled standalone validators (no Ajv compiler or raw schemas).
    if (typeof schema.$ref === 'string' && Object.keys(schema).length === 1) {
      const ref = schema.$ref;
      if (ref === 'https://formspec.org/schemas/response/1.0') {
        const valid = await validateCanonicalFormResponse(value);
        return valid ? Object.freeze({ valid: true as const })
          : payloadValidationFailure('The data source payload does not match its declared schema.');
      }
      if (ref === 'https://formspec.org/schemas/common/1.0#/$defs/SigningContent') {
        const validateContent = await loadCanonicalSigningContentValidator();
        return validateContent(value) ? Object.freeze({ valid: true as const })
          : payloadValidationFailure('The data source payload does not match its declared schema.');
      }
      if (ref === 'https://formspec.org/schemas/definition/1.0') {
        const validateDefinition = await getStandaloneDefinitionValidator();
        return validateDefinition(value) ? Object.freeze({ valid: true as const })
          : payloadValidationFailure('The data source payload does not match its declared schema.');
      }
    }

    try {
      // Capture before awaiting the compiler; later caller mutations cannot change this admission.
      const snapshot = structuredClone(schema);
      const fingerprint = JSON.stringify(snapshot);
      let compiled = compiledSchemas.get(schema);
      if (!compiled || compiled.fingerprint !== fingerprint) {
        pendingAjv ??= loadSigningSchemaAjv().catch((error: unknown) => {
          pendingAjv = undefined;
          throw error;
        });
        const ajv = await pendingAjv;
        if (!ajv.validateSchema(snapshot)) return payloadValidationFailure('The signing payload schema is invalid.');
        compiled = { fingerprint, validate: ajv.compile(snapshot) };
        compiledSchemas.set(schema, compiled);
      }
      return compiled.validate(value) ? Object.freeze({ valid: true as const })
        : payloadValidationFailure('The data source payload does not match its declared schema.');
    } catch {
      return payloadValidationFailure('The signing payload schema is unsupported.');
    }
  };
}

function containsUnsupportedSigningReference(schema: object): boolean {
  const pending: unknown[] = [schema];
  const visited = new WeakSet<object>();
  while (pending.length) {
    const current = pending.pop();
    if (typeof current !== 'object' || current === null || visited.has(current)) continue;
    visited.add(current);
    if (!Array.isArray(current)) {
      const record = current as Record<string, unknown>;
      if (['$id', '$anchor', '$dynamicAnchor', '$dynamicRef', '$recursiveRef', '$async'].some(keyword => keyword in record)) return true;
      if ('$ref' in record) {
        const ref = record.$ref;
        if (typeof ref !== 'string' || (!ref.startsWith('#') && !SIGNING_PAYLOAD_REFERENCES.has(ref))) return true;
      }
    }
    pending.push(...Object.values(current));
  }
  return false;
}

function getStandaloneResponseValidators(): Promise<StandaloneResponseValidators> {
  pendingResponseValidators ??= import('./generated/canonical-response-validators.mjs').then(
    ({ validateResponse, validateSigningContent }) => Object.freeze({
      validateResponse,
      validateSigningContent,
    }),
  ).catch((error: unknown) => {
    pendingResponseValidators = undefined;
    throw error;
  });
  return pendingResponseValidators;
}

function getStandaloneDefinitionValidator(): Promise<ValidateFunction> {
  pendingDefinitionValidator ??= import('./generated/canonical-bundle-core-validators.mjs').then(
    ({ validateDefinition }) => validateDefinition,
  ).catch((error: unknown) => {
    pendingDefinitionValidator = undefined;
    throw error;
  });
  return pendingDefinitionValidator;
}

function getCompiledArtifactValidators(): Promise<CompiledArtifactValidators> {
  // A failed load must not poison every later admission, so the memo only
  // survives success.
  pendingArtifactValidators ??= loadPreCompiledArtifactValidators().catch((error: unknown) => {
    pendingArtifactValidators = undefined;
    throw error;
  });
  return pendingArtifactValidators;
}

async function loadPreCompiledArtifactValidators(): Promise<CompiledArtifactValidators> {
  const [core, ui, meta] = await Promise.all([
    import('./generated/canonical-bundle-core-validators.mjs'),
    import('./generated/canonical-bundle-ui-validators.mjs'),
    import('./generated/canonical-bundle-meta-validators.mjs'),
  ]);

  return Object.freeze({
    appManifest: Object.freeze({
      schemas: Object.freeze({ [ui.APP_MANIFEST_SCHEMA_ID]: ui.validateAppManifest }),
    }),
    definition: Object.freeze({
      schemas: Object.freeze({ [core.DEFINITION_SCHEMA_ID]: core.validateDefinition }),
    }),
    experience: Object.freeze({
      schemas: Object.freeze({ [ui.EXPERIENCE_SCHEMA_ID]: ui.validateExperience }),
    }),
    responseActions: Object.freeze({
      schemas: Object.freeze({ [ui.RESPONSE_ACTIONS_SCHEMA_ID]: ui.validateResponseActions }),
    }),
    component: Object.freeze({
      schemas: Object.freeze({ [ui.COMPONENT_SCHEMA_ID]: ui.validateComponent }),
    }),
    theme: Object.freeze({
      schemas: Object.freeze({ [ui.THEME_SCHEMA_ID]: ui.validateTheme }),
    }),
    references: Object.freeze({
      schemas: Object.freeze({ [meta.REFERENCES_SCHEMA_ID]: meta.validateReferences }),
    }),
    ontology: Object.freeze({
      schemas: Object.freeze({ [meta.ONTOLOGY_SCHEMA_ID]: meta.validateOntology }),
    }),
    registry: Object.freeze({
      schemas: Object.freeze({ [meta.REGISTRY_SCHEMA_ID]: meta.validateRegistry }),
    }),
    surface: Object.freeze({
      schemas: Object.freeze({ [core.SURFACE_SCHEMA_ID]: core.validateSurface }),
      identity: Object.freeze({
        versionField: '$formspecSurface',
        versions: Object.freeze({
          '0.2': core.SURFACE_SCHEMA_ID,
          '0.3': core.SURFACE_SCHEMA_ID,
          '0.4': core.SURFACE_SCHEMA_ID,
        }),
      }),
    }),
    screener: Object.freeze({
      schemas: Object.freeze({ [core.SCREENER_SCHEMA_ID]: core.validateScreener }),
    }),
    dataSources: Object.freeze({
      schemas: Object.freeze({ [meta.DATA_SOURCES_SCHEMA_ID]: meta.validateDataSources }),
    }),
    locale: Object.freeze({
      schemas: Object.freeze({
        [meta.LOCALE_20_SCHEMA_ID]: meta.validateLocale20,
        [meta.LOCALE_21_SCHEMA_ID]: meta.validateLocale21,
      }),
      identity: Object.freeze({
        versionField: '$formspecLocale',
        versions: Object.freeze({
          '2.0': meta.LOCALE_20_SCHEMA_ID,
          '2.1': meta.LOCALE_21_SCHEMA_ID,
        }),
      }),
    }),
    mapping: Object.freeze({
      schemas: Object.freeze({ [meta.MAPPING_SCHEMA_ID]: meta.validateMapping }),
    }),
  });
}

/**
 * Isolated Ajv compiler for composite/sibling signing payload schemas.
 * Loads only the exact 6-schema closure required by SIGNING_PAYLOAD_REFERENCES
 * rather than pulling canonical-schemas.ts.
 */
async function loadSigningSchemaAjv(): Promise<Ajv2020> {
  const [
    { default: Ajv2020Ctor },
    { default: addFormats },
    { default: commonSchemaJson },
    { default: issuerSchemaJson },
    { default: validationResultSchemaJson },
    { default: verificationReceiptSchemaJson },
    { default: definitionSchemaJson },
    { default: responseSchemaJson },
  ] = await Promise.all([
    import('ajv/dist/2020.js'),
    import('ajv-formats'),
    import('../../../vendor/formspec-schemas/common.schema.json'),
    import('../../../vendor/formspec-schemas/issuer.schema.json'),
    import('../../../vendor/formspec-schemas/validation-result.schema.json'),
    import('../../../vendor/formspec-schemas/verification-receipt.schema.json'),
    import('../../../vendor/formspec-schemas/definition.schema.json'),
    import('../../../vendor/formspec-schemas/response.schema.json'),
  ]);

  const ajv = new Ajv2020Ctor({
    allErrors: true,
    coerceTypes: false,
    removeAdditional: false,
    strict: false,
    useDefaults: false,
    validateFormats: true,
  });
  addFormats(ajv);
  // Canonical Formspec schemas use this documentation-only annotation.
  ajv.addKeyword({ keyword: 'x-lm' });

  for (const document of [
    commonSchemaJson,
    issuerSchemaJson,
    validationResultSchemaJson,
    verificationReceiptSchemaJson,
    definitionSchemaJson,
    responseSchemaJson,
  ]) {
    ajv.addSchema(canonicalSchema(document));
  }
  return ajv;
}

async function createPayloadAjv(): Promise<Ajv2020> {
  const [{ default: Ajv2020Ctor }, { default: addFormats }] = await Promise.all([
    import('ajv/dist/2020.js'),
    import('ajv-formats'),
  ]);
  const ajv = new Ajv2020Ctor({
    addUsedSchema: false,
    allErrors: false,
    coerceTypes: false,
    removeAdditional: false,
    strictRequired: false,
    strictSchema: true,
    strictTuples: false,
    strictTypes: false,
    useDefaults: false,
    validateFormats: true,
    validateSchema: true,
  });
  addFormats(ajv);
  return ajv;
}

function canonicalSchema(value: unknown): CanonicalSchema {
  if (!isSchemaObject(value) || typeof value.$id !== 'string' || value.$id === '') {
    throw new Error('Vendored canonical schema is missing its $id.');
  }
  return value as CanonicalSchema;
}

function isSupportedArtifactKind(
  validators: CompiledArtifactValidators,
  value: string,
): value is SupportedArtifactKind {
  return Object.prototype.hasOwnProperty.call(validators, value);
}

function isSchemaObject(value: unknown): value is AnySchemaObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function schemaIssues(errors: ErrorObject[] | null | undefined): SchemaValidationIssue[] {
  if (!errors || errors.length === 0) {
    return [Object.freeze({
      code: 'SURFACE-BUNDLE-SCHEMA-INVALID',
      message: 'The document does not match its canonical schema.',
    })];
  }

  return errors.map((error) => Object.freeze({
    code: 'SURFACE-BUNDLE-SCHEMA-INVALID',
    path: error.instancePath,
    keyword: error.keyword,
    message: error.message ?? 'The document does not match its canonical schema.',
    details: { ...error.params },
  }));
}

function invalidOutcome(issue: SchemaValidationIssue) {
  return Object.freeze({
    ok: false,
    issues: [Object.freeze(issue)],
  });
}

function payloadValidationFailure(reason: string) {
  return Object.freeze({
    valid: false as const,
    reason,
  });
}

function containsRemoteReference(schema: object): boolean {
  const pending: unknown[] = [schema];
  const visited = new WeakSet<object>();

  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current !== 'object' || current === null || visited.has(current)) {
      continue;
    }
    visited.add(current);
    if (Array.isArray(current)) {
      pending.push(...current);
      continue;
    }

    const record = current as Record<string, unknown>;
    for (const keyword of ['$ref', '$dynamicRef'] as const) {
      const reference = record[keyword];
      if (typeof reference === 'string' && !reference.startsWith('#')) {
        return true;
      }
    }
    pending.push(...Object.values(record));
  }

  return false;
}
