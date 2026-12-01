import type { Alt, Prop, SourceShapes } from '@server/books/contracts/tsShapes';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Schema = any;

export interface OpenApiDocument {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, Schema> };
}

const refName = (schema: Schema): string | undefined =>
  typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : undefined;

export const resolveSchema = (doc: OpenApiDocument, schema: Schema): Schema => {
  const name = refName(schema);

  return name ? resolveSchema(doc, doc.components.schemas[name]) : schema;
};

/** Properties and required names of an object schema, merging allOf parts. */
export const objectSchema = (
  doc: OpenApiDocument,
  schema: Schema
): { properties: Record<string, Schema>; required: Set<string> } => {
  const resolved = resolveSchema(doc, schema);
  const properties: Record<string, Schema> = {};
  const required = new Set<string>();

  for (const part of resolved?.allOf ?? []) {
    const merged = objectSchema(doc, part);
    Object.assign(properties, merged.properties);
    merged.required.forEach((name) => required.add(name));
  }

  Object.assign(properties, resolved?.properties ?? {});
  (resolved?.required ?? []).forEach((name: string) => required.add(name));

  return { properties, required };
};

const kindsOf = (doc: OpenApiDocument, schema: Schema): Set<string> => {
  const resolved = resolveSchema(doc, schema);
  const kinds = new Set<string>();
  const types = Array.isArray(resolved?.type)
    ? resolved.type
    : resolved?.type
      ? [resolved.type]
      : [];

  for (const type of types) {
    kinds.add(type === 'integer' ? 'number' : type);
  }
  if (resolved?.nullable) {
    kinds.add('null');
  }
  if (resolved?.allOf || resolved?.properties) {
    kinds.add('object');
  }
  if (resolved?.oneOf || resolved?.anyOf) {
    for (const option of resolved.oneOf ?? resolved.anyOf) {
      kindsOf(doc, option).forEach((kind) => kinds.add(kind));
    }
  }

  return kinds;
};

/**
 * Compares a declared property type with a schema. `refs` maps declared
 * interface names to the schema names they stand for.
 */
export const compareType = (
  doc: OpenApiDocument,
  alts: Alt[],
  schema: Schema,
  refs: Record<string, string[]>,
  path: string
): string[] => {
  const problems: string[] = [];
  const kinds = kindsOf(doc, schema);
  const resolved = resolveSchema(doc, schema);
  const declaredNull = alts.some((alt) => alt.kind === 'null');

  if (declaredNull && !kinds.has('null')) {
    problems.push(`${path}: declared nullable but the contract is not`);
  }
  if (!declaredNull && kinds.has('null')) {
    problems.push(`${path}: the contract allows null but the type does not`);
  }

  for (const alt of alts) {
    switch (alt.kind) {
      case 'null':
      case 'undefined':
      case 'unknown':
        break;
      case 'string':
      case 'number':
      case 'boolean':
        if (!kinds.has(alt.kind)) {
          problems.push(
            `${path}: declared ${alt.kind}, contract is ${[...kinds].join('|') || 'untyped'}`
          );
        }
        break;
      case 'literal':
        if (!kinds.has('string')) {
          problems.push(
            `${path}: declared a string literal, contract is not a string`
          );
        } else if (resolved?.enum && !resolved.enum.includes(alt.value)) {
          problems.push(
            `${path}: '${alt.value}' is not in the contract enum (${resolved.enum.join(', ')})`
          );
        }
        break;
      case 'array':
        if (!kinds.has('array')) {
          problems.push(`${path}: declared an array, contract is not`);
        } else if (resolved?.items) {
          problems.push(
            ...compareType(doc, alt.items, resolved.items, refs, `${path}[]`)
          );
        }
        break;
      case 'object':
        if (!kinds.has('object')) {
          problems.push(`${path}: declared an object, contract is not`);
        } else if (alt.props) {
          problems.push(...compareProps(doc, alt.props, schema, refs, path));
        }
        break;
      case 'ref': {
        const allowed = refs[alt.name];
        const actual = refName(schema);

        if (!allowed) {
          problems.push(
            `${path}: no contract schema is mapped for ${alt.name}`
          );
        } else if (actual && !allowed.includes(actual)) {
          problems.push(
            `${path}: ${alt.name} maps to ${allowed.join('/')} but the contract uses ${actual}`
          );
        } else if (!actual && !kinds.has('object')) {
          problems.push(
            `${path}: declared ${alt.name}, contract is not an object`
          );
        }
        break;
      }
    }
  }

  return problems;
};

/** Compares declared properties with an object schema: names, required, types. */
export const compareProps = (
  doc: OpenApiDocument,
  declared: Record<string, Prop>,
  schema: Schema,
  refs: Record<string, string[]>,
  label: string
): string[] => {
  const { properties, required } = objectSchema(doc, schema);
  const problems: string[] = [];

  for (const [name, prop] of Object.entries(declared)) {
    const path = `${label}.${name}`;

    if (!(name in properties)) {
      problems.push(`${path}: field is not in the contract`);
      continue;
    }
    if (!prop.optional && !required.has(name)) {
      problems.push(`${path}: declared required but optional in the contract`);
    }
    problems.push(...compareType(doc, prop.alts, properties[name], refs, path));
  }

  return problems;
};

/** Compares a declared interface (or union of object variants) with a schema. */
export const compareDeclared = (
  shapes: SourceShapes,
  doc: OpenApiDocument,
  declaredName: string,
  schemaName: string,
  refs: Record<string, string[]>
): string[] => {
  const declared = shapes.declared(declaredName);

  if (!declared) {
    return [`${declaredName}: not declared in the client`];
  }
  if (!doc.components.schemas[schemaName]) {
    return [`${declaredName}: schema ${schemaName} is not in the contract`];
  }

  return compareProps(
    doc,
    declared.props,
    doc.components.schemas[schemaName],
    refs,
    declaredName
  );
};
