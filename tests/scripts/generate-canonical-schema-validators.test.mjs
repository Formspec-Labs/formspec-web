import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  renderCanonicalValidatorFiles,
  runGenerator,
  stripSchemaAnnotations,
} from '../../scripts/generate-canonical-schema-validators.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('generate-canonical-schema-validators', () => {
  it('committed generated standalone validators match vendored schemas byte-for-byte', () => {
    const result = runGenerator({ rootDir: repoRoot, check: true });
    expect(result.files).toHaveLength(8);
    expect(result.stale).toEqual([]);
  });

  it('emits pure ESM modules with zero require(), new Function, or eval()', () => {
    const rendered = renderCanonicalValidatorFiles(repoRoot);
    const jsFiles = [...rendered.entries()].filter(([file]) => file.endsWith('.mjs'));
    expect(jsFiles).toHaveLength(4);

    for (const [file, content] of jsFiles) {
      expect(content, `${file} must not contain require()`).not.toMatch(/\brequire\s*\(/);
      expect(content, `${file} must not contain new Function`).not.toMatch(/\bnew\s+Function\b/);
      expect(content, `${file} must not contain eval()`).not.toMatch(/\beval\s*\(/);
      expect(readFileSync(join(repoRoot, file), 'utf8')).toBe(content);
    }
  });

  it('strips only schema-position annotations and preserves object properties with annotation names', () => {
    const input = {
      $id: 'https://example.test/schema',
      title: 'Root title',
      description: 'Root description',
      $comment: 'Root comment',
      examples: [{ title: 'Example' }],
      'x-lm': { critical: true },
      type: 'object',
      required: ['title', 'description'],
      properties: {
        title: { type: 'string', description: 'Nested annotation to strip' },
        description: { type: 'string', 'x-lm': { intent: 'strip' } },
        examples: { type: 'array', items: { type: 'string', title: 'Item' } },
      },
    };

    expect(stripSchemaAnnotations(input)).toEqual({
      $id: 'https://example.test/schema',
      type: 'object',
      required: ['title', 'description'],
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        examples: { type: 'array', items: { type: 'string' } },
      },
    });

    expect(() => stripSchemaAnnotations({ type: 'object', unknownCustomKeyword: true }, 'test.json'))
      .toThrow('Unsupported JSON Schema keyword "unknownCustomKeyword"');
  });

  it('executes all generated standalone validators under V8 --disallow-code-generation-from-strings', () => {
    const script = `
      let blocked = false;
      try {
        new Function('return 1')();
      } catch (err) {
        blocked = err instanceof EvalError;
      }
      if (!blocked) throw new Error('Expected --disallow-code-generation-from-strings to block new Function');

      const [resp, core, ui, meta] = await Promise.all([
        import('./src/adapters/schema/generated/canonical-response-validators.mjs'),
        import('./src/adapters/schema/generated/canonical-bundle-core-validators.mjs'),
        import('./src/adapters/schema/generated/canonical-bundle-ui-validators.mjs'),
        import('./src/adapters/schema/generated/canonical-bundle-meta-validators.mjs'),
      ]);

      const checks = [
        resp.validateResponse({}),
        resp.validateSigningContent({}),
        core.validateDefinition({}),
        core.validateSurface({}),
        core.validateScreener({}),
        ui.validateAppManifest({}),
        ui.validateComponent({}),
        ui.validateExperience({}),
        ui.validateTheme({}),
        ui.validateResponseActions({}),
        meta.validateReferences({}),
        meta.validateOntology({}),
        meta.validateRegistry({}),
        meta.validateDataSources({}),
        meta.validateLocale20({}),
        meta.validateLocale21({}),
        meta.validateMapping({}),
      ];
      if (!checks.every((value) => value === false)) {
        throw new Error('Expected empty object to fail every canonical validator');
      }

      const validSigningContent = {
        source: { ref: 'urn:example:form#/extensions/x-formspec-signing-content/entries/en', version: '1' },
        locale: 'en',
        documentId: 'demo',
        signingIntent: 'urn:example:sign',
        declaration: 'Declaration.',
        electronicConsent: { textRef: 'urn:example:consent', version: '1', text: 'Consent.', controlLabel: 'I agree' },
        paperAlternative: 'Paper option.',
        affirmationText: 'Affirmation.',
        delegatedSigningNotice: 'Delegated notice.',
      };
      if (!resp.validateSigningContent(validSigningContent)) {
        throw new Error('Expected valid SigningContent to pass under strict V8 no-eval');
      }
      console.log('CSP_NO_EVAL_OK');
    `;

    const result = spawnSync(
      process.execPath,
      ['--disallow-code-generation-from-strings', '--input-type=module', '-e', script],
      { cwd: repoRoot, encoding: 'utf8' },
    );

    expect(result.status, `stderr: ${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('CSP_NO_EVAL_OK');
  });
});
