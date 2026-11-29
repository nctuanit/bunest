import type { TypeFormatFlags } from "./syntax-kind";

export interface BunestSymbolLike<TNode = unknown> {
  readonly name: string;
  readonly declarations: readonly TNode[];
  readonly valueDeclaration?: TNode;
  readonly aliasedSymbol?: BunestSymbolLike<TNode>;
  readonly optional: boolean;
  getName(): string;
  getDeclarations(): TNode[];
  getValueDeclaration(): TNode | undefined;
  getAliasedSymbol(): BunestSymbolLike<TNode> | undefined;
  isOptional(): boolean;
  getTypeAtLocation(node: TNode): BunestTypeLike<TNode>;
}

export interface BunestSignatureLike<TNode = unknown> {
  getParameters(): BunestSymbolLike<TNode>[];
  getReturnType(): BunestTypeLike<TNode>;
}

export interface BunestTypeLike<TNode = unknown> {
  isString(): boolean;
  isStringLiteral(): boolean;
  isNumber(): boolean;
  isNumberLiteral(): boolean;
  isBoolean(): boolean;
  isBooleanLiteral(): boolean;
  isUndefined(): boolean;
  isNull(): boolean;
  isAny(): boolean;
  isUnknown(): boolean;
  isVoid(): boolean;
  isNullable(): boolean;
  isUnion(): boolean;
  getUnionTypes(): BunestTypeLike<TNode>[];
  getNonNullableType(): BunestTypeLike<TNode>;
  isArray(): boolean;
  isTuple(): boolean;
  isObject(): boolean;
  getArrayElementType(): BunestTypeLike<TNode> | undefined;
  getTypeArguments(): BunestTypeLike<TNode>[];
  getSymbol(): BunestSymbolLike<TNode> | undefined;
  getAliasSymbol(): BunestSymbolLike<TNode> | undefined;
  getProperties(): BunestSymbolLike<TNode>[];
  getCallSignatures(): BunestSignatureLike<TNode>[];
  getConstructSignatures(): BunestSignatureLike<TNode>[];
  getText(enclosingNode?: TNode, flags?: TypeFormatFlags): string;
}

export interface TypeResolverLike<
  TNode = unknown,
  TSourceFile = unknown,
  TClass = TNode,
  TParam = TNode,
  TProp = TNode,
  TCallable = TNode,
> {
  invalidate(): void;
  resolveModuleSourceFile(
    fromFilePath: string,
    specifier: string,
  ): TSourceFile | undefined;
  getNodeType(node: TNode): BunestTypeLike<TNode>;
  resolveIdentifierSymbol(
    name: string,
    sf: TSourceFile,
    contextNode?: TNode,
  ): BunestSymbolLike<TNode> | undefined;
  getParameterType(param: TParam): BunestTypeLike<TNode>;
  getPropertyType(prop: TProp): BunestTypeLike<TNode>;
  getMethodReturnType(fn: TCallable): BunestTypeLike<TNode>;
  resolveBaseClass(cls: TClass): TClass | undefined;
  getExportedDeclarations(sf: TSourceFile): Map<string, TNode[]>;
}

export interface SourceFileHost<
  TNode = unknown,
  TSourceFile = unknown,
  TClass = TNode,
  TParam = TNode,
  TProp = TNode,
  TCallable = TNode,
> {
  getResolver(): TypeResolverLike<
    TNode,
    TSourceFile,
    TClass,
    TParam,
    TProp,
    TCallable
  >;
  invalidateCaches(): void;
}
