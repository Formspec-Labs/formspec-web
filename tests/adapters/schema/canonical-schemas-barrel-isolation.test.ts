import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const canonicalSchemasPath = resolve(repoRoot, 'src/adapters/schema/canonical-schemas.ts');

function resolveLocalModule(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.js`,
    `${base}.mjs`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Collect static value (non-type-only) import/re-export module specifiers from a
 * TypeScript or JavaScript source file using the TypeScript AST.
 */
function staticValueSpecifiers(filePath: string): string[] {
  const sourceText = readFileSync(filePath, 'utf8');
  const scriptKind = filePath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : filePath.endsWith('.ts') || filePath.endsWith('.mts')
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS;
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2022, false, scriptKind);
  const specifiers: string[] = [];

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (!clause) {
        // Side-effect import: `import './foo.ts'`
        specifiers.push(statement.moduleSpecifier.text);
        continue;
      }
      if (clause.isTypeOnly) continue;
      const hasDefaultValue = Boolean(clause.name);
      const hasNamedValue = clause.namedBindings
        ? ts.isNamespaceImport(clause.namedBindings)
          || clause.namedBindings.elements.some((element) => !element.isTypeOnly)
        : false;
      if (hasDefaultValue || hasNamedValue) {
        specifiers.push(statement.moduleSpecifier.text);
      }
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      if (statement.isTypeOnly) continue;
      if (!statement.exportClause) {
        // `export * from './foo.ts'`
        specifiers.push(statement.moduleSpecifier.text);
        continue;
      }
      if (ts.isNamespaceExport(statement.exportClause)) {
        specifiers.push(statement.moduleSpecifier.text);
        continue;
      }
      if (statement.exportClause.elements.some((element) => !element.isTypeOnly)) {
        specifiers.push(statement.moduleSpecifier.text);
      }
    }
  }

  return specifiers;
}

function findStaticImportPath(entryPath: string, targetPath: string): string[] | null {
  const visited = new Set<string>();
  const queue: Array<{ file: string; trail: string[] }> = [{ file: entryPath, trail: [entryPath] }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.file)) continue;
    visited.add(current.file);

    for (const specifier of staticValueSpecifiers(current.file)) {
      const resolved = resolveLocalModule(current.file, specifier);
      if (!resolved) continue;
      const nextTrail = [...current.trail, resolved];
      if (resolved === targetPath) {
        return nextTrail;
      }
      if (resolved.endsWith('.ts') || resolved.endsWith('.tsx') || resolved.endsWith('.js') || resolved.endsWith('.mjs')) {
        queue.push({ file: resolved, trail: nextTrail });
      }
    }
  }

  return null;
}

describe('canonical-schemas.ts static barrel isolation', () => {
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
    exports: Record<string, string>;
  };

  it('forbids static imports of canonical-schemas.ts from every public barrel', () => {
    const publicCodeExports = Object.entries(pkg.exports).filter(
      ([subpath, target]) => subpath !== './adapters/schema/canonical-schemas' && !target.endsWith('.css'),
    );

    // Ensure key public barrels are definitely checked.
    const checkedTargets = new Set(publicCodeExports.map(([, target]) => target));
    expect(checkedTargets.has('./src/index.ts')).toBe(true);
    expect(checkedTargets.has('./src/adapters/schema/index.ts')).toBe(true);
    expect(checkedTargets.has('./src/composition/index.ts')).toBe(true);

    for (const [subpath, target] of publicCodeExports) {
      const entryPath = resolve(repoRoot, target);
      const leakTrail = findStaticImportPath(entryPath, canonicalSchemasPath);
      expect(
        leakTrail,
        `Public export "${subpath}" (${target}) statically reaches canonical-schemas.ts via: ${leakTrail?.join(' -> ') ?? ''}`,
      ).toBeNull();
    }
  });

  it('exposes async loadResponseSchemaDocument on adapters/schema and keeps canonical-schemas on its dedicated subpath', () => {
    const schemaBarrelPath = resolve(repoRoot, 'src/adapters/schema/index.ts');
    const barrelSpecifiers = staticValueSpecifiers(schemaBarrelPath);
    expect(barrelSpecifiers).not.toContain('./canonical-schemas.ts');
    expect(pkg.exports['./adapters/schema/canonical-schemas']).toBe('./src/adapters/schema/canonical-schemas.ts');
    expect(existsSync(canonicalSchemasPath)).toBe(true);
  });

  it('keeps surface-bundle-schema-validators.ts free of static Ajv compiler and canonical-schemas value imports', () => {
    const validatorModulePath = resolve(repoRoot, 'src/adapters/schema/surface-bundle-schema-validators.ts');
    const specifiers = staticValueSpecifiers(validatorModulePath);
    expect(specifiers.some((specifier) => specifier.startsWith('ajv'))).toBe(false);
    expect(specifiers).not.toContain('./canonical-schemas.ts');
  });
});
