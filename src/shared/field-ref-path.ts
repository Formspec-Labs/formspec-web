import { cloneJsonValue } from './exact-json.ts';
import { isRecord } from './is-record.ts';

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function isRawJsonLeaf(value: unknown): boolean {
  const jsonWithRaw = JSON as { isRawJSON?: (input: unknown) => boolean };
  return typeof jsonWithRaw.isRawJSON === 'function' && jsonWithRaw.isRawJSON(value) === true;
}

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !isRawJsonLeaf(value);
}

function isSafeSegmentKey(key: string): boolean {
  return key.length > 0 && !FORBIDDEN_SEGMENTS.has(key);
}

function unescapeJsonPointerSegment(raw: string): string | undefined {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '~') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === '1') {
      out += '/';
      i += 1;
    } else if (next === '0') {
      out += '~';
      i += 1;
    } else {
      return undefined;
    }
  }
  return out;
}

/**
 * Parses a dotted/bracketed (`a.b[0].c`) or JSON-Pointer (`/a/b/0/c`) field path
 * into validated object property keys and array indices. Returns `[]` on invalid
 * or unsafe paths.
 */
export function parseFieldRefPath(path: string): readonly (string | number)[] {
  if (typeof path !== 'string' || path.length === 0) return [];

  if (path.startsWith('/')) {
    const rawParts = path.slice(1).split('/');
    if (rawParts.length === 0) return [];
    const segments: (string | number)[] = [];
    for (const part of rawParts) {
      const unescaped = unescapeJsonPointerSegment(part);
      if (unescaped === undefined || !isSafeSegmentKey(unescaped)) return [];
      if (/^(?:0|[1-9]\d*)$/.test(unescaped)) {
        const index = Number(unescaped);
        if (!Number.isSafeInteger(index)) return [];
        segments.push(index);
      } else {
        segments.push(unescaped);
      }
    }
    return segments;
  }

  const segments: (string | number)[] = [];
  let i = 0;
  let expectingProperty = true;

  while (i < path.length) {
    const ch = path[i];
    if (ch === '[') {
      const close = path.indexOf(']', i + 1);
      if (close < 0) return [];
      const indexText = path.slice(i + 1, close);
      if (!/^(?:0|[1-9]\d*)$/.test(indexText)) return [];
      const index = Number(indexText);
      if (!Number.isSafeInteger(index)) return [];
      segments.push(index);
      i = close + 1;
      if (i < path.length) {
        if (path[i] === '.') {
          i += 1;
          expectingProperty = true;
          if (i >= path.length) return [];
        } else if (path[i] === '[') {
          expectingProperty = false;
        } else {
          return [];
        }
      }
      continue;
    }

    if (!expectingProperty) return [];
    let end = i;
    while (end < path.length && path[end] !== '.' && path[end] !== '[') {
      if (path[end] === ']') return [];
      end += 1;
    }
    const key = path.slice(i, end);
    if (!isSafeSegmentKey(key)) return [];
    segments.push(key);
    i = end;
    if (i < path.length) {
      if (path[i] === '.') {
        i += 1;
        expectingProperty = true;
        if (i >= path.length) return [];
      } else if (path[i] === '[') {
        expectingProperty = false;
      }
    }
  }

  return segments;
}

/**
 * Safely reads a nested field value via dotted/bracketed or JSON-Pointer `fieldPath`.
 */
export function getFieldRefValue(data: unknown, fieldPath: string): unknown {
  const segments = parseFieldRefPath(fieldPath);
  if (segments.length === 0) return undefined;

  let current: unknown = data;
  for (const segment of segments) {
    if (typeof segment === 'number') {
      if (Array.isArray(current)) {
        if (segment < 0 || segment >= current.length) return undefined;
        current = current[segment];
        continue;
      }
      if (isPlainJsonObject(current)) {
        const key = String(segment);
        if (!Object.hasOwn(current, key)) return undefined;
        current = current[key];
        continue;
      }
      return undefined;
    }

    if (!isPlainJsonObject(current) || !Object.hasOwn(current, segment)) {
      return undefined;
    }
    current = current[segment];
  }

  return current;
}

/**
 * Immutably sets a nested field value on a JSON object graph, preserving sibling
 * fields and exact `JSON.rawJSON` numeric leaves.
 */
export function setFieldRefValue(
  data: Readonly<Record<string, unknown>>,
  fieldPath: string,
  value: unknown,
): Record<string, unknown> {
  const segments = parseFieldRefPath(fieldPath);
  if (segments.length === 0) {
    throw new TypeError(`Invalid field path: "${fieldPath}"`);
  }

  const root = isPlainJsonObject(data) ? cloneJsonValue(data) : {};
  const clonedValue = cloneJsonValue(value);

  const assignAt = (
    container: Record<string, unknown> | unknown[],
    depth: number,
  ): void => {
    const seg = segments[depth]!;
    const isLast = depth === segments.length - 1;
    const nextSeg = segments[depth + 1];

    if (Array.isArray(container)) {
      if (typeof seg !== 'number' || seg < 0) {
        throw new TypeError(`Cannot index array with key "${String(seg)}" in "${fieldPath}"`);
      }
      if (isLast) {
        container[seg] = clonedValue;
        return;
      }
      const existing = container[seg];
      let child: Record<string, unknown> | unknown[];
      if (Array.isArray(existing)) {
        child = existing;
      } else if (isPlainJsonObject(existing)) {
        child = existing;
      } else {
        child = typeof nextSeg === 'number' ? [] : {};
      }
      container[seg] = child;
      assignAt(child, depth + 1);
      return;
    }

    const key = String(seg);
    if (!isSafeSegmentKey(key)) {
      throw new TypeError(`Unsafe field segment "${key}" in "${fieldPath}"`);
    }
    if (isLast) {
      Object.defineProperty(container, key, {
        value: clonedValue,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      return;
    }

    const existing = Object.hasOwn(container, key) ? container[key] : undefined;
    let child: Record<string, unknown> | unknown[];
    if (Array.isArray(existing)) {
      child = existing;
    } else if (isPlainJsonObject(existing)) {
      child = existing;
    } else {
      child = typeof nextSeg === 'number' ? [] : {};
    }
    Object.defineProperty(container, key, {
      value: child,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    assignAt(child, depth + 1);
  };

  assignAt(root, 0);
  return root;
}
