import fs from 'node:fs';
import ts from 'typescript';

/**
 * Reads the declared shape of TypeScript interfaces and type aliases straight
 * from a source file, so contract tests can compare what a client declares with
 * an external contract without hand-maintained copies of the types.
 */

export type Alt =
  | { kind: 'string' | 'number' | 'boolean' | 'null' | 'undefined' | 'unknown' }
  | { kind: 'literal'; value: string }
  | { kind: 'array'; items: Alt[] }
  | { kind: 'object'; props?: Record<string, Prop> }
  | { kind: 'ref'; name: string };

export interface Prop {
  optional: boolean;
  alts: Alt[];
}

export interface Declared {
  props: Record<string, Prop>;
  /** Names of interfaces this one extends. */
  extends: string[];
  /** Set for a union type alias: one entry per member. */
  variants?: Record<string, Prop>[];
}

const flatten = (node: ts.TypeNode): ts.TypeNode[] =>
  ts.isUnionTypeNode(node) ? node.types.flatMap(flatten) : [node];

export class SourceShapes {
  private readonly declarations = new Map<
    string,
    ts.InterfaceDeclaration | ts.TypeAliasDeclaration
  >();

  constructor(path: string) {
    const source = ts.createSourceFile(
      path,
      fs.readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true
    );

    source.forEachChild((node) => {
      if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
        this.declarations.set(node.name.text, node);
      }
    });
  }

  public names(): string[] {
    return [...this.declarations.keys()];
  }

  public has(name: string): boolean {
    return this.declarations.has(name);
  }

  private altsOf(node: ts.TypeNode): Alt[] {
    return flatten(node).flatMap((member): Alt[] => {
      switch (member.kind) {
        case ts.SyntaxKind.StringKeyword:
          return [{ kind: 'string' }];
        case ts.SyntaxKind.NumberKeyword:
          return [{ kind: 'number' }];
        case ts.SyntaxKind.BooleanKeyword:
          return [{ kind: 'boolean' }];
        case ts.SyntaxKind.UnknownKeyword:
        case ts.SyntaxKind.AnyKeyword:
          return [{ kind: 'unknown' }];
        case ts.SyntaxKind.UndefinedKeyword:
          return [{ kind: 'undefined' }];
      }

      if (ts.isLiteralTypeNode(member)) {
        if (member.literal.kind === ts.SyntaxKind.NullKeyword) {
          return [{ kind: 'null' }];
        }
        if (ts.isStringLiteral(member.literal)) {
          return [{ kind: 'literal', value: member.literal.text }];
        }
        if (member.literal.kind === ts.SyntaxKind.TrueKeyword) {
          return [{ kind: 'boolean' }];
        }
        if (member.literal.kind === ts.SyntaxKind.FalseKeyword) {
          return [{ kind: 'boolean' }];
        }
      }

      if (ts.isParenthesizedTypeNode(member)) {
        return this.altsOf(member.type);
      }

      if (ts.isArrayTypeNode(member)) {
        return [{ kind: 'array', items: this.altsOf(member.elementType) }];
      }

      if (ts.isTypeLiteralNode(member)) {
        return [{ kind: 'object', props: this.membersOf(member.members) }];
      }

      if (ts.isIntersectionTypeNode(member)) {
        const props: Record<string, Prop> = {};
        for (const part of member.types) {
          for (const alt of this.altsOf(part)) {
            if (alt.kind === 'object' && alt.props) {
              Object.assign(props, alt.props);
            } else if (alt.kind === 'ref') {
              Object.assign(props, this.declared(alt.name)?.props ?? {});
            }
          }
        }
        return [{ kind: 'object', props }];
      }

      if (ts.isTypeReferenceNode(member)) {
        const name = member.typeName.getText();

        if (name === 'Record') {
          return [{ kind: 'object' }];
        }
        if (name === 'Array' && member.typeArguments?.[0]) {
          return [
            { kind: 'array', items: this.altsOf(member.typeArguments[0]) },
          ];
        }

        return [{ kind: 'ref', name }];
      }

      return [{ kind: 'unknown' }];
    });
  }

  private membersOf(
    members: ts.NodeArray<ts.TypeElement>
  ): Record<string, Prop> {
    const props: Record<string, Prop> = {};

    for (const member of members) {
      if (ts.isPropertySignature(member) && member.type) {
        props[member.name.getText().replace(/^['"]|['"]$/g, '')] = {
          optional: !!member.questionToken,
          alts: this.altsOf(member.type),
        };
      }
    }

    return props;
  }

  /** Own and inherited properties of an interface, or of an alias to an object. */
  public declared(name: string): Declared | undefined {
    const node = this.declarations.get(name);

    if (!node) {
      return undefined;
    }

    if (ts.isInterfaceDeclaration(node)) {
      const parents = (node.heritageClauses ?? []).flatMap((clause) =>
        clause.types.map((type) => type.expression.getText())
      );
      const props: Record<string, Prop> = {};

      for (const parent of parents) {
        Object.assign(props, this.declared(parent)?.props ?? {});
      }
      Object.assign(props, this.membersOf(node.members));

      return { props, extends: parents };
    }

    const alts = this.altsOf(node.type);
    const objects = alts.filter(
      (alt): alt is Extract<Alt, { kind: 'object' }> => alt.kind === 'object'
    );

    if (alts.length > 1 && objects.length === alts.length) {
      return {
        props: {},
        extends: [],
        variants: objects.map((object) => object.props ?? {}),
      };
    }

    return {
      props: objects[0]?.props ?? {},
      extends: [],
    };
  }

  /** Compact text for a declared property type, with local aliases expanded. */
  public typeText(alts: Alt[]): string {
    return alts
      .map((alt): string => {
        switch (alt.kind) {
          case 'literal':
            return `'${alt.value}'`;
          case 'array':
            return `${this.typeText(alt.items)}[]`;
          case 'object':
            return 'object';
          case 'ref': {
            const target = this.declarations.get(alt.name);

            if (target && ts.isTypeAliasDeclaration(target)) {
              return this.typeText(this.altsOf(target.type));
            }

            return alt.name;
          }
          default:
            return alt.kind;
        }
      })
      .sort()
      .join('|');
  }
}
