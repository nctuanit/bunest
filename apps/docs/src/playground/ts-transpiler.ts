/**
 * Zero-dependency TypeScript -> ES2022 JavaScript transpiler with full
 * legacy decorator & `emitDecoratorMetadata` (`design:type`, `design:paramtypes`,
 * `design:returntype`) lowering for the self-hosted Bunest Playground.
 *
 * Powered directly by Bunest's internal zero-dep TypeScript lexer & parser
 * (`packages/cli/src/ast/`), keeping bundle size tiny and 100% CDN-free.
 */
import {
  getLineAndColumnAtPos,
  lexTypeScript,
  type Token,
} from "../../../../packages/cli/src/ast/lexer";
import {
  parseTypeScript,
  type RawArrayType,
  type RawArrowFunction,
  type RawAsExpression,
  type RawBlock,
  type RawCallExpression,
  type RawClassDeclaration,
  type RawConstructorDeclaration,
  type RawDecorator,
  type RawEnumDeclaration,
  type RawExportAssignment,
  type RawExportDeclaration,
  type RawExpressionWithTypeArguments,
  type RawFunctionDeclaration,
  type RawFunctionExpression,
  type RawIdentifier,
  type RawImportDeclaration,
  type RawMethodDeclaration,
  type RawNewExpression,
  type RawNode,
  type RawParameter,
  type RawParenthesizedType,
  type RawPropertyDeclaration,
  type RawSourceFile,
  type RawTypeReference,
  type RawUnionOrIntersectionType,
  type RawVariableDeclaration,
  type RawVariableStatement,
} from "../../../../packages/cli/src/ast/parser";
import { SyntaxKind } from "../../../../packages/cli/src/ast/syntax-kind";
import { lowerJsxToCreateElement } from "./jsx-lowerer";

export interface TranspileDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

export interface TranspileResult {
  readonly code: string;
  readonly diagnostics: readonly TranspileDiagnostic[];
}

interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

const TS_STRIP_MODIFIER_KINDS = new Set<SyntaxKind>([
  SyntaxKind.PublicKeyword,
  SyntaxKind.PrivateKeyword,
  SyntaxKind.ProtectedKeyword,
  SyntaxKind.ReadonlyKeyword,
  SyntaxKind.OverrideKeyword,
  SyntaxKind.AbstractKeyword,
  SyntaxKind.DeclareKeyword,
]);

const PARAM_PROPERTY_MODIFIER_KINDS = new Set<SyntaxKind>([
  SyntaxKind.PublicKeyword,
  SyntaxKind.PrivateKeyword,
  SyntaxKind.ProtectedKeyword,
  SyntaxKind.ReadonlyKeyword,
]);

function preserveNewlines(slice: string): string {
  let out = "";
  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i]!;
    out += ch === "\n" ? "\n" : ch === "\r" ? "\r" : " ";
  }
  return out;
}

function findFirstTokenInRange(
  tokens: readonly Token[],
  start: number,
  end: number,
  predicate: (tok: Token) => boolean,
): Token | undefined {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.end <= start) continue;
    if (t.start >= end) break;
    if (predicate(t)) return t;
  }
  return undefined;
}

function findLastTokenBefore(
  tokens: readonly Token[],
  pos: number,
  minPos: number,
  predicate: (tok: Token) => boolean,
): Token | undefined {
  let found: Token | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.start < minPos) continue;
    if (t.start >= pos) break;
    if (predicate(t)) found = t;
  }
  return found;
}

/**
 * Finds the matching `<...>` balanced angle-bracket span starting at `openPos`.
 */
function findBalancedAngleSpan(
  tokens: readonly Token[],
  startPos: number,
  limitPos: number,
): { start: number; end: number } | undefined {
  let startIdx = -1;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.start < startPos) continue;
    if (t.start >= limitPos) break;
    if (t.kind === SyntaxKind.LessThanToken) {
      startIdx = i;
      break;
    }
    break;
  }
  if (startIdx === -1) return undefined;

  let depth = 0;
  const openTok = tokens[startIdx]!;
  for (let i = startIdx; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.start >= limitPos) break;
    if (t.kind === SyntaxKind.LessThanToken) {
      depth++;
    } else if (t.kind === SyntaxKind.GreaterThanToken) {
      depth--;
      if (depth === 0) return { start: openTok.start, end: t.end };
    } else if (t.kind === SyntaxKind.GreaterThanGreaterThanToken) {
      depth -= 2;
      if (depth <= 0) return { start: openTok.start, end: t.end };
    } else if (t.kind === SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
      depth -= 3;
      if (depth <= 0) return { start: openTok.start, end: t.end };
    }
  }
  return undefined;
}

/**
 * Converts a TypeScript AST type node into its runtime `Reflect.metadata` expression
 * (following TypeScript's `emitDecoratorMetadata` rules, with safe `typeof X === "function"`
 * guards so erased TypeScript interfaces safely degrade to `Object`).
 */
function typeNodeToMetadataExpr(
  typeNode: RawNode | undefined,
  source: string,
): string {
  if (!typeNode) return "Object";

  switch (typeNode.kind) {
    case SyntaxKind.StringKeyword:
      return "String";
    case SyntaxKind.NumberKeyword:
      return "Number";
    case SyntaxKind.BooleanKeyword:
      return "Boolean";
    case SyntaxKind.BigIntKeyword:
      return "BigInt";
    case SyntaxKind.SymbolKeyword:
      return "Symbol";
    case SyntaxKind.VoidKeyword:
    case SyntaxKind.UndefinedKeyword:
    case SyntaxKind.NullKeyword:
    case SyntaxKind.NeverKeyword:
      return "void 0";
    case SyntaxKind.AnyKeyword:
    case SyntaxKind.UnknownKeyword:
    case SyntaxKind.ObjectKeyword:
    case SyntaxKind.TypeLiteral:
      return "Object";
    case SyntaxKind.ArrayType:
    case SyntaxKind.TupleType:
      return "Array";
    case SyntaxKind.FunctionType:
    case SyntaxKind.ConstructorType:
      return "Function";
    case SyntaxKind.ParenthesizedType:
      return typeNodeToMetadataExpr(
        (typeNode as RawParenthesizedType).typeNode,
        source,
      );
    case SyntaxKind.LiteralType: {
      const text = source.slice(typeNode.start, typeNode.end).trim();
      if (text === "true" || text === "false") return "Boolean";
      if (text === "null") return "void 0";
      if (
        (text.startsWith('"') && text.endsWith('"')) ||
        (text.startsWith("'") && text.endsWith("'")) ||
        (text.startsWith("`") && text.endsWith("`"))
      ) {
        return "String";
      }
      if (/^-?\d/.test(text)) return "Number";
      return "Object";
    }
    case SyntaxKind.UnionType: {
      const union = typeNode as RawUnionOrIntersectionType;
      const nonNullish = union.types.filter(
        (t) =>
          t.kind !== SyntaxKind.UndefinedKeyword &&
          t.kind !== SyntaxKind.NullKeyword &&
          t.kind !== SyntaxKind.VoidKeyword,
      );
      if (nonNullish.length === 1) {
        return typeNodeToMetadataExpr(nonNullish[0], source);
      }
      if (nonNullish.length > 1) {
        const mapped = nonNullish.map((t) => typeNodeToMetadataExpr(t, source));
        if (mapped.every((m) => m === mapped[0])) {
          return mapped[0]!;
        }
      }
      return "Object";
    }
    case SyntaxKind.IntersectionType:
      return "Object";
    case SyntaxKind.TypeReference: {
      const ref = typeNode as RawTypeReference;
      const nameText = source
        .slice(ref.typeName.start, ref.typeName.end)
        .trim();
      if (nameText === "Array" || nameText === "ReadonlyArray") return "Array";
      if (nameText === "Promise" || nameText === "PromiseLike") return "Promise";
      if (nameText === "Date") return "Date";
      if (nameText === "RegExp") return "RegExp";
      if (nameText === "Map" || nameText === "ReadonlyMap") return "Map";
      if (nameText === "Set" || nameText === "ReadonlySet") return "Set";
      if (nameText === "Function") return "Function";
      if (nameText === "Object" || nameText === "Record" || nameText === "Partial" || nameText === "Required" || nameText === "Pick" || nameText === "Omit" || nameText === "Readonly") {
        return "Object";
      }
      if (nameText === "string") return "String";
      if (nameText === "number") return "Number";
      if (nameText === "boolean") return "Boolean";
      if (nameText === "Uint8Array") return "Uint8Array";
      if (nameText === "Request") return "Request";
      if (nameText === "Response") return "Response";
      if (nameText === "Headers") return "Headers";
      if (nameText === "URL") return "URL";
      if (nameText === "Blob") return "Blob";
      if (nameText === "Error") return "Error";
      // Safe runtime lookup: if `nameText` was an erased interface/type alias, fall back to Object!
      const rootIdent = nameText.split(".")[0]!;
      return `(typeof ${rootIdent} === "function" || (typeof ${rootIdent} === "object" && ${rootIdent} !== null) ? (typeof ${nameText} === "function" ? ${nameText} : Object) : Object)`;
    }
    default: {
      const raw = source.slice(typeNode.start, typeNode.end).trim();
      if (raw === "string") return "String";
      if (raw === "number") return "Number";
      if (raw === "boolean") return "Boolean";
      return "Object";
    }
  }
}

function memberNameToKeyExpr(nameNode: RawNode, source: string): string {
  const raw = source.slice(nameNode.start, nameNode.end).trim();
  if (
    nameNode.kind === SyntaxKind.StringLiteral ||
    nameNode.kind === SyntaxKind.NumericLiteral
  ) {
    return raw;
  }
  if (raw.startsWith("[") && raw.endsWith("]")) {
    return raw.slice(1, -1).trim();
  }
  return JSON.stringify(raw);
}

function collectBindingIdentifiers(
  node: RawNode | undefined,
  source: string,
  out: string[],
): void {
  if (!node) return;
  if (node.kind === SyntaxKind.Identifier) {
    const text = (node as RawIdentifier).text || source.slice(node.start, node.end).trim();
    if (text) out.push(text);
    return;
  }
  if (node.children) {
    for (const child of node.children) {
      collectBindingIdentifiers(child, source, out);
    }
  }
}

function checkBalancedDelimiters(
  tokens: readonly Token[],
  lineStarts: readonly number[],
  filePath: string,
): TranspileDiagnostic[] {
  const diagnostics: TranspileDiagnostic[] = [];
  const stack: Array<{ kind: SyntaxKind; open: string; expected: string; pos: number }> = [];
  const pairs: Record<number, { open: string; closeKind: SyntaxKind; expected: string }> = {
    [SyntaxKind.OpenBraceToken]: { open: "{", closeKind: SyntaxKind.CloseBraceToken, expected: "}" },
    [SyntaxKind.OpenParenToken]: { open: "(", closeKind: SyntaxKind.CloseParenToken, expected: ")" },
    [SyntaxKind.OpenBracketToken]: { open: "[", closeKind: SyntaxKind.CloseBracketToken, expected: "]" },
  };
  const closers = new Set<SyntaxKind>([
    SyntaxKind.CloseBraceToken,
    SyntaxKind.CloseParenToken,
    SyntaxKind.CloseBracketToken,
  ]);

  for (const tok of tokens) {
    const p = pairs[tok.kind];
    if (p) {
      stack.push({ kind: p.closeKind, open: p.open, expected: p.expected, pos: tok.start });
    } else if (closers.has(tok.kind)) {
      const top = stack[stack.length - 1];
      if (!top) {
        const loc = getLineAndColumnAtPos(lineStarts, tok.start);
        diagnostics.push({
          file: filePath,
          line: loc.line,
          column: loc.column,
          message: `Unexpected closing token "${tok.text}"`,
        });
      } else if (top.kind !== tok.kind) {
        const loc = getLineAndColumnAtPos(lineStarts, tok.start);
        diagnostics.push({
          file: filePath,
          line: loc.line,
          column: loc.column,
          message: `Expected "${top.expected}" to match "${top.open}", found "${tok.text}"`,
        });
      } else {
        stack.pop();
      }
    }
  }

  for (const unclosed of stack) {
    const loc = getLineAndColumnAtPos(lineStarts, unclosed.pos);
    diagnostics.push({
      file: filePath,
      line: loc.line,
      column: loc.column,
      message: `Unclosed "${unclosed.open}" — missing "${unclosed.expected}"`,
    });
  }

  return diagnostics;
}

/**
 * Shared TypeScript legacy decorator runtime helpers injected once per worker module scope.
 */
export const TS_DECORATOR_HELPERS = `
function __decorate(decorators, target, key, desc) {
  var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
  if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
  else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
  return c > 3 && r && Object.defineProperty(target, key, r), r;
}
function __param(paramIndex, decorator) {
  return function (target, key) { decorator(target, key, paramIndex); };
}
function __metadata(metadataKey, metadataValue) {
  if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(metadataKey, metadataValue);
}
`;

export function transpileTypeScriptModule(
  rawSource: string,
  filePath = "module.ts",
): TranspileResult {
  const source = /\.[jt]sx$/i.test(filePath)
    ? lowerJsxToCreateElement(rawSource)
    : rawSource;
  const { tokens, lineStarts } = lexTypeScript(source);
  const diagnostics = checkBalancedDelimiters(tokens, lineStarts, filePath);
  if (diagnostics.length > 0) {
    return { code: "", diagnostics };
  }

  const ast: RawSourceFile = parseTypeScript(source, filePath);
  const edits: TextEdit[] = [];
  let tempCounter = 0;

  const addEdit = (start: number, end: number, replacement: string): void => {
    if (end < start) return;
    edits.push({ start, end, replacement });
  };

  const eraseRange = (start: number, end: number): void => {
    if (end <= start) return;
    addEdit(start, end, preserveNewlines(source.slice(start, end)));
  };

  const emitExprSlice = (node: RawNode): string => {
    // Recursively transpile a standalone sub-expression (used inside decorators & enum initializers)
    const sub = source.slice(node.start, node.end);
    const subRes = transpileExpressionFragment(sub);
    return subRes;
  };

  const stripColonType = (
    typeNode: RawNode | undefined,
    searchMinPos: number,
  ): void => {
    if (!typeNode) return;
    const colon = findLastTokenBefore(
      tokens,
      typeNode.start,
      searchMinPos,
      (t) => t.kind === SyntaxKind.ColonToken,
    );
    eraseRange(colon ? colon.start : typeNode.start, typeNode.end);
  };

  const stripParameterAnnotations = (
    params: readonly RawParameter[],
    allowParamProps: boolean,
  ): Array<{ name: string }> => {
    const paramProps: Array<{ name: string }> = [];
    for (const param of params) {
      // Strip parameter decorators
      for (const dec of param.decorators) {
        eraseRange(dec.start, dec.end);
      }
      // Strip parameter modifiers (public/private/protected/readonly/override)
      let isParamProp = false;
      for (const mod of param.modifiers) {
        if (allowParamProps && PARAM_PROPERTY_MODIFIER_KINDS.has(mod.kind)) {
          isParamProp = true;
        }
        eraseRange(mod.start, mod.end);
      }
      if (isParamProp && param.name.kind === SyntaxKind.Identifier) {
        const paramName =
          (param.name as RawIdentifier).text ||
          source.slice(param.name.start, param.name.end).trim();
        if (paramName) {
          paramProps.push({ name: paramName });
        }
      }
      // Erase TypeScript `this: SomeType` pseudo-parameter
      if (
        param.name.kind === SyntaxKind.ThisKeyword &&
        param.typeNode
      ) {
        const trailingComma = findFirstTokenInRange(
          tokens,
          param.end,
          param.end + 4,
          (t) => t.kind === SyntaxKind.CommaToken,
        );
        eraseRange(param.start, trailingComma ? trailingComma.end : param.end);
        continue;
      }
      // Strip `?` optional token on parameter
      if (param.questionToken) {
        const qTok = findFirstTokenInRange(
          tokens,
          param.name.end,
          param.typeNode?.start ?? param.initializer?.start ?? param.end,
          (t) => t.kind === SyntaxKind.QuestionToken,
        );
        if (qTok) eraseRange(qTok.start, qTok.end);
      }
      // Strip `: Type`
      stripColonType(param.typeNode, param.name.end);
      // Visit initializer expression
      if (param.initializer) {
        visitNode(param.initializer);
      }
    }
    return paramProps;
  };

  const buildParamMetadataExpr = (params: readonly RawParameter[]): string => {
    const items: string[] = [];
    for (const p of params) {
      if (p.name.kind === SyntaxKind.ThisKeyword) continue;
      items.push(typeNodeToMetadataExpr(p.typeNode, source));
    }
    return `[${items.join(", ")}]`;
  };

  const emitClass = (
    cls: RawClassDeclaration,
    exportInfo?: { isExport: boolean; isDefault: boolean },
  ): void => {
    const className = cls.name?.text;
    const isAnonymous = !className;
    const targetRef = className ?? `__cls_${++tempCounter}`;

    // Strip class decorators
    for (const dec of cls.decorators) {
      eraseRange(dec.start, dec.end);
    }

    // Strip class modifiers (`export`, `default`, `abstract`, `declare`)
    for (const mod of cls.modifiers) {
      if (
        mod.kind === SyntaxKind.ExportKeyword ||
        mod.kind === SyntaxKind.DefaultKeyword ||
        TS_STRIP_MODIFIER_KINDS.has(mod.kind)
      ) {
        eraseRange(mod.start, mod.end);
      }
    }

    // Find class header `{`
    const firstMemberStart = cls.members[0]?.start ?? cls.end;
    const openBraceTok = findLastTokenBefore(
      tokens,
      firstMemberStart + 1,
      cls.name?.end ?? cls.start,
      (t) => t.kind === SyntaxKind.OpenBraceToken,
    );
    const headerEnd = openBraceTok ? openBraceTok.start : cls.end;

    // Strip class generic `<T, U>`
    if (cls.name) {
      const tpSpan = findBalancedAngleSpan(tokens, cls.name.end, headerEnd);
      if (tpSpan) eraseRange(tpSpan.start, tpSpan.end);
    }

    // Strip `extends Base<TypeArgs>` type arguments
    if (cls.extendsClause) {
      const ext = cls.extendsClause as RawExpressionWithTypeArguments;
      const extAngle = findBalancedAngleSpan(
        tokens,
        ext.expression.end,
        ext.end + 1,
      );
      if (extAngle) eraseRange(extAngle.start, extAngle.end);
      visitNode(ext.expression);
    }

    // Strip `implements Foo, Bar<T>`
    if (cls.implementsClauses.length > 0) {
      const implKw = findLastTokenBefore(
        tokens,
        cls.implementsClauses[0]!.start,
        cls.name?.end ?? cls.start,
        (t) => t.kind === SyntaxKind.ImplementsKeyword,
      );
      const lastImpl = cls.implementsClauses[cls.implementsClauses.length - 1]!;
      if (implKw) {
        eraseRange(implKw.start, lastImpl.end);
      }
    }

    const postClassStatements: string[] = [];
    let ctorNode: RawConstructorDeclaration | undefined;

    // Process class members
    for (const member of cls.members) {
      if (member.kind === SyntaxKind.IndexSignature) {
        eraseRange(member.start, member.end);
        continue;
      }

      if (member.kind === SyntaxKind.Constructor) {
        const ctor = member as RawConstructorDeclaration;
        if (!ctor.body) {
          // Overload signature
          eraseRange(ctor.start, ctor.end);
          continue;
        }
        ctorNode = ctor;
        for (const dec of ctor.decorators) eraseRange(dec.start, dec.end);
        for (const mod of ctor.modifiers) eraseRange(mod.start, mod.end);
        const paramProps = stripParameterAnnotations(ctor.parameters, true);

        // Inject `this.prop = prop;` for parameter properties
        if (paramProps.length > 0 && ctor.body) {
          const assignCode = paramProps
            .map((p) => `this.${p.name} = ${p.name};`)
            .join(" ");
          const bodyBlock = ctor.body as RawBlock;
          let insertPos = bodyBlock.start + 1;
          // If class extends a parent and first statement contains `super(...)`, insert after it
          if (cls.extendsClause && bodyBlock.statements.length > 0) {
            for (const stmt of bodyBlock.statements) {
              const stmtText = source.slice(stmt.start, stmt.end);
              if (/\bsuper\s*\(/.test(stmtText)) {
                insertPos = stmt.end;
                break;
              }
            }
          }
          addEdit(insertPos, insertPos, ` ${assignCode} `);
        }

        visitNode(ctor.body);
        continue;
      }

      if (member.kind === SyntaxKind.PropertyDeclaration) {
        const prop = member as RawPropertyDeclaration;
        const isStatic = prop.modifiers.some(
          (m) => m.kind === SyntaxKind.StaticKeyword,
        );
        const isAmbient = prop.modifiers.some(
          (m) =>
            m.kind === SyntaxKind.DeclareKeyword ||
            m.kind === SyntaxKind.AbstractKeyword,
        );
        const keyExpr = memberNameToKeyExpr(prop.name, source);
        const protoTarget = isStatic ? targetRef : `${targetRef}.prototype`;

        if (prop.decorators.length > 0) {
          const decExprs = prop.decorators.map((d) =>
            emitExprSlice(d.expression),
          );
          decExprs.push(
            `__metadata("design:type", ${typeNodeToMetadataExpr(prop.typeNode, source)})`,
          );
          postClassStatements.push(
            `__decorate([${decExprs.join(", ")}], ${protoTarget}, ${keyExpr}, void 0);`,
          );
        }

        if (isAmbient || !prop.initializer) {
          // Erase uninitialized TS property declarations (like `title: string;`) so they don't overwrite runtime properties
          eraseRange(prop.start, prop.end);
        } else {
          for (const dec of prop.decorators) eraseRange(dec.start, dec.end);
          for (const mod of prop.modifiers) {
            if (TS_STRIP_MODIFIER_KINDS.has(mod.kind)) {
              eraseRange(mod.start, mod.end);
            }
          }
          // Strip `?` or `!`
          if (prop.questionToken || prop.exclamationToken) {
            const markTok = findFirstTokenInRange(
              tokens,
              prop.name.end,
              prop.typeNode?.start ?? prop.initializer.start,
              (t) =>
                t.kind === SyntaxKind.QuestionToken ||
                t.kind === SyntaxKind.ExclamationToken,
            );
            if (markTok) eraseRange(markTok.start, markTok.end);
          }
          stripColonType(prop.typeNode, prop.name.end);
          visitNode(prop.initializer);
        }
        continue;
      }

      if (member.kind === SyntaxKind.MethodDeclaration) {
        const method = member as RawMethodDeclaration;
        if (!method.body) {
          // Abstract method or overload signature
          eraseRange(method.start, method.end);
          continue;
        }
        const isStatic = method.modifiers.some(
          (m) => m.kind === SyntaxKind.StaticKeyword,
        );
        const keyExpr = memberNameToKeyExpr(method.name, source);
        const protoTarget = isStatic ? targetRef : `${targetRef}.prototype`;

        const decExprs: string[] = method.decorators.map((d) =>
          emitExprSlice(d.expression),
        );
        let nonThisIdx = 0;
        for (const p of method.parameters) {
          if (p.name.kind === SyntaxKind.ThisKeyword) continue;
          for (const pd of p.decorators) {
            decExprs.push(`__param(${nonThisIdx}, ${emitExprSlice(pd.expression)})`);
          }
          nonThisIdx++;
        }

        if (decExprs.length > 0) {
          decExprs.push(`__metadata("design:type", Function)`);
          decExprs.push(
            `__metadata("design:paramtypes", ${buildParamMetadataExpr(method.parameters)})`,
          );
          decExprs.push(
            `__metadata("design:returntype", ${typeNodeToMetadataExpr(method.returnType, source)})`,
          );
          postClassStatements.push(
            `__decorate([${decExprs.join(", ")}], ${protoTarget}, ${keyExpr}, null);`,
          );
        }

        // Strip method decorators & TS modifiers
        for (const dec of method.decorators) eraseRange(dec.start, dec.end);
        for (const mod of method.modifiers) {
          if (TS_STRIP_MODIFIER_KINDS.has(mod.kind)) {
            eraseRange(mod.start, mod.end);
          }
        }
        if (method.questionToken) {
          const qTok = findFirstTokenInRange(
            tokens,
            method.name.end,
            method.body.start,
            (t) => t.kind === SyntaxKind.QuestionToken,
          );
          if (qTok) eraseRange(qTok.start, qTok.end);
        }
        // Strip method `<T>` type parameters
        const parenTok = findFirstTokenInRange(
          tokens,
          method.name.end,
          method.body.start,
          (t) => t.kind === SyntaxKind.OpenParenToken,
        );
        if (parenTok) {
          const tpSpan = findBalancedAngleSpan(
            tokens,
            method.name.end,
            parenTok.start,
          );
          if (tpSpan) eraseRange(tpSpan.start, tpSpan.end);
        }
        stripParameterAnnotations(method.parameters, false);
        stripColonType(method.returnType, method.name.end);
        visitNode(method.body);
        continue;
      }

      if (
        member.kind === SyntaxKind.GetAccessor ||
        member.kind === SyntaxKind.SetAccessor
      ) {
        const children = member.children ?? [];
        const accDecorators = children.filter(
          (c): c is RawDecorator => c.kind === SyntaxKind.Decorator,
        );
        const accParams = children.filter(
          (c): c is RawParameter => c.kind === SyntaxKind.Parameter,
        );
        const accBody = children.find((c) => c.kind === SyntaxKind.Block);
        const nonDecs = children.filter(
          (c) =>
            c.kind !== SyntaxKind.Decorator &&
            c.kind !== SyntaxKind.Parameter &&
            c.kind !== SyntaxKind.Block,
        );
        const accName = nonDecs[0];
        const accRetType = nonDecs[1];

        for (const dec of accDecorators) eraseRange(dec.start, dec.end);
        // Strip TS visibility modifiers before `get`/`set`
        const accKw = findFirstTokenInRange(
          tokens,
          member.start,
          accName?.start ?? member.end,
          (t) =>
            t.kind === SyntaxKind.GetKeyword ||
            t.kind === SyntaxKind.SetKeyword,
        );
        if (accKw) {
          for (const t of tokens) {
            if (t.start < member.start) continue;
            if (t.start >= accKw.start) break;
            if (TS_STRIP_MODIFIER_KINDS.has(t.kind)) {
              eraseRange(t.start, t.end);
            }
          }
        }
        stripParameterAnnotations(accParams, false);
        if (accRetType && accName) {
          stripColonType(accRetType, accName.end);
        }
        if (accDecorators.length > 0 && accName) {
          const isStatic = Boolean(
            findFirstTokenInRange(
              tokens,
              member.start,
              accKw?.start ?? accName.start,
              (t) => t.kind === SyntaxKind.StaticKeyword,
            ),
          );
          const protoTarget = isStatic ? targetRef : `${targetRef}.prototype`;
          const decExprs = accDecorators.map((d) =>
            emitExprSlice(d.expression),
          );
          postClassStatements.push(
            `__decorate([${decExprs.join(", ")}], ${protoTarget}, ${memberNameToKeyExpr(accName, source)}, null);`,
          );
        }
        if (accBody) visitNode(accBody);
        continue;
      }
    }

    // Class-level decorators + constructor parameter decorators + `design:paramtypes`
    const classDecExprs: string[] = cls.decorators.map((d) =>
      emitExprSlice(d.expression),
    );
    if (ctorNode) {
      let idx = 0;
      for (const p of ctorNode.parameters) {
        if (p.name.kind === SyntaxKind.ThisKeyword) continue;
        for (const pd of p.decorators) {
          classDecExprs.push(`__param(${idx}, ${emitExprSlice(pd.expression)})`);
        }
        idx++;
      }
    }
    if (classDecExprs.length > 0) {
      if (ctorNode) {
        classDecExprs.push(
          `__metadata("design:paramtypes", ${buildParamMetadataExpr(ctorNode.parameters)})`,
        );
      } else {
        classDecExprs.push(`__metadata("design:paramtypes", [])`);
      }
      postClassStatements.push(
        `${targetRef} = __decorate([${classDecExprs.join(", ")}], ${targetRef});`,
      );
    }

    if (exportInfo?.isExport) {
      if (className) {
        postClassStatements.push(`__export(${JSON.stringify(className)}, ${className});`);
      }
      if (exportInfo.isDefault) {
        postClassStatements.push(`__export("default", ${targetRef});`);
      }
    }

    if (isAnonymous && exportInfo?.isDefault) {
      const classKw = findFirstTokenInRange(
        tokens,
        cls.start,
        headerEnd,
        (t) => t.kind === SyntaxKind.ClassKeyword,
      );
      const insertAt = classKw ? classKw.start : cls.start;
      addEdit(insertAt, insertAt, `let ${targetRef} = `);
      addEdit(cls.end, cls.end, `; ${postClassStatements.join(" ")}`);
    } else if (postClassStatements.length > 0) {
      addEdit(cls.end, cls.end, `\n${postClassStatements.join("\n")}`);
    }
  };

  const emitEnum = (
    en: RawEnumDeclaration,
    exportInfo?: { isExport: boolean; isDefault: boolean },
  ): void => {
    const name = en.name.text;
    const lines: string[] = [`var ${name}; (function (${name}) {`];
    let nextNumeric: number | undefined = 0;
    for (const member of en.members) {
      const mName =
        member.name.kind === SyntaxKind.StringLiteral
          ? source.slice(member.name.start, member.name.end)
          : JSON.stringify(source.slice(member.name.start, member.name.end).trim());
      if (member.initializer) {
        const initText = emitExprSlice(member.initializer).trim();
        const isStr =
          initText.startsWith('"') ||
          initText.startsWith("'") ||
          initText.startsWith("`");
        if (isStr) {
          lines.push(`  ${name}[${mName}] = ${initText};`);
          nextNumeric = undefined;
        } else {
          lines.push(`  ${name}[${name}[${mName}] = ${initText}] = ${mName};`);
          const numVal = Number(initText);
          nextNumeric = Number.isFinite(numVal) ? numVal + 1 : undefined;
        }
      } else {
        const val = nextNumeric ?? 0;
        lines.push(`  ${name}[${name}[${mName}] = ${val}] = ${mName};`);
        nextNumeric = val + 1;
      }
    }
    lines.push(`})(${name} || (${name} = {}));`);
    if (exportInfo?.isExport) {
      lines.push(`__export(${JSON.stringify(name)}, ${name});`);
      if (exportInfo.isDefault) {
        lines.push(`__export("default", ${name});`);
      }
    }
    // Preserve newline count roughly for line alignment
    const origLines = source.slice(en.start, en.end).split("\n").length;
    const pad = origLines > 1 ? "\n".repeat(origLines - 1) : "";
    addEdit(en.start, en.end, lines.join(" ") + pad);
  };

  const emitImport = (imp: RawImportDeclaration): void => {
    const spec = JSON.stringify(imp.moduleSpecifier.value);
    const origPad = preserveNewlines(source.slice(imp.start, imp.end)).replace(
      /[^\r\n]/g,
      "",
    );
    if (imp.isTypeOnly) {
      eraseRange(imp.start, imp.end);
      return;
    }

    const valueNamed = imp.namedImports.filter((s) => !s.isTypeOnly);
    const hasDefault = Boolean(imp.defaultImport);
    const hasNamespace = Boolean(imp.namespaceImport);

    // Side-effect import `import "./setup";`
    if (
      !hasDefault &&
      !hasNamespace &&
      imp.namedImports.length === 0
    ) {
      addEdit(imp.start, imp.end, `__require(${spec});${origPad}`);
      return;
    }

    if (!hasDefault && !hasNamespace && valueNamed.length === 0) {
      eraseRange(imp.start, imp.end);
      return;
    }

    const parts: string[] = [];
    const tmp = `__imp_${++tempCounter}`;

    if (hasNamespace && imp.namespaceImport) {
      if (hasDefault && imp.defaultImport) {
        parts.push(`const ${tmp} = __require(${spec});`);
        parts.push(
          `const ${imp.defaultImport.text} = ${tmp}.default !== undefined ? ${tmp}.default : ${tmp};`,
        );
        parts.push(`const ${imp.namespaceImport.text} = ${tmp};`);
      } else {
        parts.push(`const ${imp.namespaceImport.text} = __require(${spec});`);
      }
    } else if (hasDefault && imp.defaultImport && valueNamed.length > 0) {
      parts.push(`const ${tmp} = __require(${spec});`);
      parts.push(
        `const ${imp.defaultImport.text} = ${tmp}.default !== undefined ? ${tmp}.default : ${tmp};`,
      );
      const destruct = valueNamed
        .map((s) => (s.alias ? `${s.name.text}: ${s.alias.text}` : s.name.text))
        .join(", ");
      parts.push(`const { ${destruct} } = ${tmp};`);
    } else if (hasDefault && imp.defaultImport) {
      parts.push(`const ${tmp} = __require(${spec});`);
      parts.push(
        `const ${imp.defaultImport.text} = ${tmp}.default !== undefined ? ${tmp}.default : ${tmp};`,
      );
    } else if (valueNamed.length > 0) {
      const destruct = valueNamed
        .map((s) => (s.alias ? `${s.name.text}: ${s.alias.text}` : s.name.text))
        .join(", ");
      parts.push(`const { ${destruct} } = __require(${spec});`);
    }

    addEdit(imp.start, imp.end, parts.join(" ") + origPad);
  };

  const emitExportDecl = (exp: RawExportDeclaration): void => {
    const origPad = preserveNewlines(source.slice(exp.start, exp.end)).replace(
      /[^\r\n]/g,
      "",
    );
    if (exp.isTypeOnly) {
      eraseRange(exp.start, exp.end);
      return;
    }

    if (exp.isNamespaceExport && exp.moduleSpecifier) {
      const spec = JSON.stringify(exp.moduleSpecifier.value);
      if (exp.namespaceAlias) {
        addEdit(
          exp.start,
          exp.end,
          `__export(${JSON.stringify(exp.namespaceAlias.text)}, __require(${spec}));${origPad}`,
        );
      } else {
        addEdit(
          exp.start,
          exp.end,
          `__exportStar(__require(${spec}));${origPad}`,
        );
      }
      return;
    }

    const valueSpecs = exp.namedExports.filter((s) => !s.isTypeOnly);
    if (valueSpecs.length === 0) {
      eraseRange(exp.start, exp.end);
      return;
    }

    const parts: string[] = [];
    if (exp.moduleSpecifier) {
      const tmp = `__re_${++tempCounter}`;
      parts.push(
        `const ${tmp} = __require(${JSON.stringify(exp.moduleSpecifier.value)});`,
      );
      for (const s of valueSpecs) {
        const exportedName = s.alias?.text ?? s.name.text;
        parts.push(
          `__export(${JSON.stringify(exportedName)}, ${tmp}[${JSON.stringify(s.name.text)}]);`,
        );
      }
    } else {
      for (const s of valueSpecs) {
        const exportedName = s.alias?.text ?? s.name.text;
        parts.push(
          `__export(${JSON.stringify(exportedName)}, ${s.name.text});`,
        );
      }
    }
    addEdit(exp.start, exp.end, parts.join(" ") + origPad);
  };

  const visitNode = (node: RawNode | undefined, isTopLevel = false): void => {
    if (!node) return;

    switch (node.kind) {
      case SyntaxKind.ImportDeclaration:
        emitImport(node as RawImportDeclaration);
        return;

      case SyntaxKind.ExportDeclaration:
        emitExportDecl(node as RawExportDeclaration);
        return;

      case SyntaxKind.ExportAssignment: {
        const ea = node as RawExportAssignment;
        const origPad = preserveNewlines(
          source.slice(ea.start, ea.expression.start),
        ).replace(/[^\r\n]/g, "");
        addEdit(ea.start, ea.expression.start, `__export("default", (${origPad}`);
        visitNode(ea.expression);
        const endSemi = source[ea.end - 1] === ";" ? ea.end - 1 : ea.end;
        addEdit(endSemi, ea.end, `));`);
        return;
      }

      case SyntaxKind.InterfaceDeclaration:
      case SyntaxKind.TypeAliasDeclaration:
        eraseRange(node.start, node.end);
        return;

      case SyntaxKind.EnumDeclaration: {
        const en = node as RawEnumDeclaration;
        const isDeclare = en.modifiers.some(
          (m) => m.kind === SyntaxKind.DeclareKeyword,
        );
        if (isDeclare) {
          eraseRange(en.start, en.end);
          return;
        }
        const isExport =
          isTopLevel &&
          en.modifiers.some((m) => m.kind === SyntaxKind.ExportKeyword);
        const isDefault =
          isTopLevel &&
          en.modifiers.some((m) => m.kind === SyntaxKind.DefaultKeyword);
        emitEnum(en, { isExport, isDefault });
        return;
      }

      case SyntaxKind.ClassDeclaration:
      case SyntaxKind.ClassExpression: {
        const cls = node as RawClassDeclaration;
        const isDeclare = cls.modifiers.some(
          (m) => m.kind === SyntaxKind.DeclareKeyword,
        );
        if (isDeclare) {
          eraseRange(cls.start, cls.end);
          return;
        }
        const isExport =
          isTopLevel &&
          cls.modifiers.some((m) => m.kind === SyntaxKind.ExportKeyword);
        const isDefault =
          isTopLevel &&
          cls.modifiers.some((m) => m.kind === SyntaxKind.DefaultKeyword);
        emitClass(cls, { isExport, isDefault });
        return;
      }

      case SyntaxKind.FunctionDeclaration: {
        const fn = node as RawFunctionDeclaration;
        if (
          !fn.body ||
          fn.modifiers.some((m) => m.kind === SyntaxKind.DeclareKeyword)
        ) {
          eraseRange(fn.start, fn.end);
          return;
        }
        const isExport =
          isTopLevel &&
          fn.modifiers.some((m) => m.kind === SyntaxKind.ExportKeyword);
        const isDefault =
          isTopLevel &&
          fn.modifiers.some((m) => m.kind === SyntaxKind.DefaultKeyword);
        for (const mod of fn.modifiers) {
          if (
            mod.kind === SyntaxKind.ExportKeyword ||
            mod.kind === SyntaxKind.DefaultKeyword ||
            TS_STRIP_MODIFIER_KINDS.has(mod.kind)
          ) {
            eraseRange(mod.start, mod.end);
          }
        }
        // Strip `<T>` generic parameters
        const parenTok = findFirstTokenInRange(
          tokens,
          fn.name?.end ?? fn.start,
          fn.body.start,
          (t) => t.kind === SyntaxKind.OpenParenToken,
        );
        if (parenTok && fn.name) {
          const tpSpan = findBalancedAngleSpan(
            tokens,
            fn.name.end,
            parenTok.start,
          );
          if (tpSpan) eraseRange(tpSpan.start, tpSpan.end);
        }
        stripParameterAnnotations(fn.parameters, false);
        stripColonType(fn.returnType, parenTok?.end ?? fn.start);
        visitNode(fn.body);
        if (isExport) {
          const exps: string[] = [];
          if (fn.name?.text) {
            exps.push(
              `__export(${JSON.stringify(fn.name.text)}, ${fn.name.text});`,
            );
            if (isDefault) exps.push(`__export("default", ${fn.name.text});`);
          } else if (isDefault) {
            const tmp = `__fn_${++tempCounter}`;
            addEdit(fn.start, fn.start, `const ${tmp} = `);
            exps.push(`__export("default", ${tmp});`);
          }
          if (exps.length > 0) {
            addEdit(fn.end, fn.end, ` ${exps.join(" ")}`);
          }
        }
        return;
      }

      case SyntaxKind.VariableStatement: {
        const vs = node as RawVariableStatement;
        if (vs.modifiers.some((m) => m.kind === SyntaxKind.DeclareKeyword)) {
          eraseRange(vs.start, vs.end);
          return;
        }
        const isExport =
          isTopLevel &&
          vs.modifiers.some((m) => m.kind === SyntaxKind.ExportKeyword);
        for (const mod of vs.modifiers) {
          if (
            mod.kind === SyntaxKind.ExportKeyword ||
            mod.kind === SyntaxKind.DefaultKeyword ||
            TS_STRIP_MODIFIER_KINDS.has(mod.kind)
          ) {
            eraseRange(mod.start, mod.end);
          }
        }
        const exportedNames: string[] = [];
        for (const decl of vs.declarations) {
          visitVariableDecl(decl);
          if (isExport) {
            collectBindingIdentifiers(decl.name, source, exportedNames);
          }
        }
        if (isExport && exportedNames.length > 0) {
          const exportCode = exportedNames
            .map((n) => `__export(${JSON.stringify(n)}, ${n});`)
            .join(" ");
          addEdit(vs.end, vs.end, ` ${exportCode}`);
        }
        return;
      }

      case SyntaxKind.VariableDeclaration:
        visitVariableDecl(node as RawVariableDeclaration);
        return;

      case SyntaxKind.ArrowFunction: {
        const arrow = node as RawArrowFunction;
        // Strip leading `<T>` generic type params on arrow function
        const arrowParen = findFirstTokenInRange(
          tokens,
          arrow.start,
          arrow.body.start,
          (t) => t.kind === SyntaxKind.OpenParenToken,
        );
        if (arrowParen) {
          const searchStart = arrow.isAsync ? arrow.start + 5 : arrow.start;
          const tpSpan = findBalancedAngleSpan(
            tokens,
            searchStart,
            arrowParen.start,
          );
          if (tpSpan) eraseRange(tpSpan.start, tpSpan.end);
        }
        stripParameterAnnotations(arrow.parameters, false);
        stripColonType(arrow.returnType, arrowParen?.end ?? arrow.start);
        visitNode(arrow.body);
        return;
      }

      case SyntaxKind.FunctionExpression: {
        const fn = node as RawFunctionExpression;
        const parenTok = findFirstTokenInRange(
          tokens,
          fn.name?.end ?? fn.start,
          fn.body.start,
          (t) => t.kind === SyntaxKind.OpenParenToken,
        );
        if (parenTok) {
          const searchStart = fn.name?.end ?? fn.start;
          const tpSpan = findBalancedAngleSpan(
            tokens,
            searchStart,
            parenTok.start,
          );
          if (tpSpan) eraseRange(tpSpan.start, tpSpan.end);
        }
        stripParameterAnnotations(fn.parameters, false);
        stripColonType(fn.returnType, parenTok?.end ?? fn.start);
        visitNode(fn.body);
        return;
      }

      case SyntaxKind.MethodDeclaration: {
        const method = node as RawMethodDeclaration;
        if (!method.body) {
          eraseRange(method.start, method.end);
          return;
        }
        const parenTok = findFirstTokenInRange(
          tokens,
          method.name.end,
          method.body.start,
          (t) => t.kind === SyntaxKind.OpenParenToken,
        );
        if (parenTok) {
          const tpSpan = findBalancedAngleSpan(
            tokens,
            method.name.end,
            parenTok.start,
          );
          if (tpSpan) eraseRange(tpSpan.start, tpSpan.end);
        }
        stripParameterAnnotations(method.parameters, false);
        stripColonType(method.returnType, method.name.end);
        visitNode(method.body);
        return;
      }

      case SyntaxKind.CallExpression:
      case SyntaxKind.NewExpression: {
        const call = node as RawCallExpression | RawNewExpression;
        visitNode(call.expression);
        if (call.typeArguments && call.typeArguments.length > 0) {
          const firstArgStart =
            call.arguments[0]?.start ?? call.end;
          const openParen = findLastTokenBefore(
            tokens,
            firstArgStart,
            call.expression.end,
            (t) => t.kind === SyntaxKind.OpenParenToken,
          );
          const span = findBalancedAngleSpan(
            tokens,
            call.expression.end,
            openParen?.start ?? call.end,
          );
          if (span) eraseRange(span.start, span.end);
        }
        for (const arg of call.arguments) {
          visitNode(arg);
        }
        return;
      }

      case SyntaxKind.AsExpression:
      case SyntaxKind.SatisfiesExpression: {
        const asExpr = node as RawAsExpression;
        visitNode(asExpr.expression);
        eraseRange(asExpr.expression.end, asExpr.end);
        return;
      }

      case SyntaxKind.NonNullExpression: {
        const inner = node.children?.[0];
        if (inner) {
          visitNode(inner);
          eraseRange(inner.end, node.end);
        }
        return;
      }

      case SyntaxKind.TypeAssertionExpression: {
        const inner = node.children?.[node.children.length - 1];
        if (inner) {
          eraseRange(node.start, inner.start);
          visitNode(inner);
        }
        return;
      }

      case SyntaxKind.Block: {
        const block = node as RawBlock;
        for (const stmt of block.statements) {
          visitNode(stmt, false);
        }
        return;
      }

      case SyntaxKind.TryStatement: {
        // Strip optional type annotation inside `catch (err: unknown)`
        const catchKw = findFirstTokenInRange(
          tokens,
          node.start,
          node.end,
          (t) => t.kind === SyntaxKind.CatchKeyword,
        );
        if (catchKw) {
          const openBrace = findFirstTokenInRange(
            tokens,
            catchKw.end,
            node.end,
            (t) => t.kind === SyntaxKind.OpenBraceToken,
          );
          if (openBrace) {
            const closeParen = findLastTokenBefore(
              tokens,
              openBrace.start,
              catchKw.end,
              (t) => t.kind === SyntaxKind.CloseParenToken,
            );
            const colon = closeParen
              ? findLastTokenBefore(
                  tokens,
                  closeParen.start,
                  catchKw.end,
                  (t) => t.kind === SyntaxKind.ColonToken,
                )
              : undefined;
            if (colon && closeParen) {
              eraseRange(colon.start, closeParen.start);
            }
          }
        }
        if (node.children) {
          for (const child of node.children) visitNode(child);
        }
        return;
      }

      default: {
        // Walk all structured child fields & generic `children`
        const n = node as unknown as Record<string, unknown>;
        if (Array.isArray(node.children)) {
          for (const child of node.children) {
            visitNode(child);
          }
        }
        const childKeys = [
          "expression",
          "argumentExpression",
          "initializer",
          "body",
          "statements",
          "elements",
          "properties",
          "declarations",
          "left",
          "right",
          "condition",
          "whenTrue",
          "whenFalse",
        ];
        for (const key of childKeys) {
          const val = n[key];
          if (!val) continue;
          if (Array.isArray(val)) {
            for (const item of val) {
              if (item && typeof item === "object" && "kind" in item) {
                visitNode(item as RawNode);
              }
            }
          } else if (typeof val === "object" && "kind" in val) {
            visitNode(val as RawNode);
          }
        }
      }
    }
  };

  const visitVariableDecl = (decl: RawVariableDeclaration): void => {
    // Strip definite assignment `!` if present before `:`
    if (decl.typeNode) {
      const bang = findFirstTokenInRange(
        tokens,
        decl.name.end,
        decl.typeNode.start,
        (t) => t.kind === SyntaxKind.ExclamationToken,
      );
      if (bang) eraseRange(bang.start, bang.end);
      stripColonType(decl.typeNode, decl.name.end);
    }
    if (decl.initializer) {
      visitNode(decl.initializer);
    }
  };

  for (const stmt of ast.statements) {
    visitNode(stmt, true);
  }

  return {
    code: applyEdits(source, edits),
    diagnostics: [],
  };
}

function transpileExpressionFragment(exprSource: string): string {
  const wrapped = `const __e = (${exprSource});`;
  const res = transpileTypeScriptModule(wrapped, "<expr>.ts");
  if (res.diagnostics.length > 0) return exprSource;
  const trimmed = res.code.trim();
  if (trimmed.startsWith("const __e = (") && trimmed.endsWith(");")) {
    return trimmed.slice("const __e = (".length, -2).trim();
  }
  return exprSource;
}

function applyEdits(source: string, edits: readonly TextEdit[]): string {
  if (edits.length === 0) return source;

  // Sort by start ascending; for insertions at same offset preserve original order;
  // for overlapping ranges keep outer replacement (largest end).
  const indexed = edits.map((e, idx) => ({ ...e, idx }));
  indexed.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    const aLen = a.end - a.start;
    const bLen = b.end - b.start;
    if (aLen !== bLen) return bLen - aLen;
    return a.idx - b.idx;
  });

  const nonOverlapping: TextEdit[] = [];
  let cursor = 0;
  for (const edit of indexed) {
    if (edit.start < cursor) {
      continue;
    }
    nonOverlapping.push(edit);
    if (edit.end > cursor) {
      cursor = edit.end;
    }
  }

  let out = "";
  let pos = 0;
  for (const edit of nonOverlapping) {
    out += source.slice(pos, edit.start);
    out += edit.replacement;
    pos = edit.end;
  }
  out += source.slice(pos);
  return out;
}
