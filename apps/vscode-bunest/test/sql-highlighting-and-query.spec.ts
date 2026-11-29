import { afterEach, describe, expect, it } from "bun:test";
import { buildGenerateRepositorySource } from "@bunest/cli";
import {
  dirname,
  existsSyncPath,
  join,
  mkdirSyncPath,
  readTextSync,
  removePath,
  resolve,
  writeTextSync,
} from "@bunest/core";
import {
  MockCompletionItem,
  MockHover,
  MockPosition,
  MockUri,
  createMockTextDocument,
  vscodeMockState,
  type MockCodeLens,
} from "./vscode-mock";

const { BunestWorkspaceIndex } = await import("../src/workspace/workspace-index");
const {
  BunestSqlCompletionProvider,
  extractQueryContextAtOffset,
  findInlineSqlDiagnostics,
  findQueryDecoratorsInSource,
  isSqlStatement,
  parseObjectTypeProperties,
} = await import("../src/providers/sql-intellisense.provider");
const { BunestCodeLensProvider } = await import(
  "../src/providers/codelens.provider"
);
const { BunestHoverProvider } = await import("../src/providers/hover.provider");
const { BunestDiagnosticsProvider } = await import(
  "../src/providers/diagnostics.provider"
);
const { findQueryAtCursor, resolveQueryParamMetadata } = await import(
  "../src/commands/execute-raw-query"
);

const EXT_ROOT = resolve(import.meta.dir, "..");
const GRAMMAR_PATH = resolve(EXT_ROOT, "syntaxes/bunest-sql.tmLanguage.json");
const PKG_PATH = resolve(EXT_ROOT, "package.json");
const VSCODEIGNORE_PATH = resolve(EXT_ROOT, ".vscodeignore");

interface TmRule {
  name?: string;
  contentName?: string;
  match?: string;
  begin?: string;
  end?: string;
  include?: string;
  patterns?: TmRule[];
  beginCaptures?: Record<string, TmRule>;
  endCaptures?: Record<string, TmRule>;
  captures?: Record<string, TmRule>;
}

interface TmGrammar {
  $schema?: string;
  name: string;
  scopeName: string;
  injectionSelector: string;
  patterns: TmRule[];
  repository: Record<string, TmRule>;
}

/**
 * Converts Oniguruma inline `(?i:...)` to a JavaScript RegExp (case-insensitive)
 * so we can directly unit-test the grammar's regexes in Bun while also validating
 * Oniguruma constraints (e.g. fixed-length lookbehinds only).
 */
function onigToJsRegExp(pattern: string, flags = ""): RegExp {
  let hasInlineI = false;
  const converted = pattern.replace(/\(\?i:/g, () => {
    hasInlineI = true;
    return "(?:";
  });
  const combinedFlags = hasInlineI && !flags.includes("i") ? `${flags}i` : flags;
  return new RegExp(converted, combinedFlags);
}

function collectAllRegexStrings(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectAllRegexStrings(item, out);
    return out;
  }
  const rec = node as Record<string, unknown>;
  for (const key of ["match", "begin", "end"] as const) {
    if (typeof rec[key] === "string") out.push(rec[key] as string);
  }
  for (const value of Object.values(rec)) {
    if (value && typeof value === "object") collectAllRegexStrings(value, out);
  }
  return out;
}

const tempDirs: string[] = [];

function createTempWorkspace(files: Record<string, string>): string {
  const tmpBase = Bun.env.TMPDIR ?? Bun.env.TEMP ?? "/tmp";
  const dir = join(
    tmpBase,
    `vscode-bunest-sql-${crypto.randomUUID().slice(0, 8)}`,
  );
  mkdirSyncPath(dir, { recursive: true });
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSyncPath(dirname(abs), { recursive: true });
    writeTextSync(abs, content);
  }
  return dir;
}

afterEach(async () => {
  vscodeMockState.workspaceFolders = [];
  vscodeMockState.configValues = {};
  vscodeMockState.openDocuments = [];
  vscodeMockState.publishedDiagnostics.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await removePath(dir, { recursive: true, force: true });
  }
});

const CANONICAL_TODO_ENTITY = `function Entity(_t?: string): ClassDecorator { return () => {}; }
function PrimaryGeneratedColumn(): PropertyDecorator { return () => {}; }
function Column(): PropertyDecorator { return () => {}; }

@Entity("todos")
export class Todo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column()
  completed: boolean;
}
`;

const CANONICAL_TODO_REPOSITORY = `import { Todo } from "./todo.entity";
function Span(_opts?: any): ClassDecorator { return () => {}; }
function Repository(_e?: any): ClassDecorator { return () => {}; }
function Query(_sql: string, _opts?: { mode?: string }): PropertyDecorator & MethodDecorator { return () => {}; }
abstract class CrudRepository<T, K = number> {}

@Span({ kind: "CLIENT" })
@Repository(Todo)
export abstract class TodoRepository extends CrudRepository<Todo, number> {
  abstract findAllByCompleted(completed: boolean): Promise<Todo[]>;

  @Query("SELECT * FROM todos WHERE completed = $1")
  public findByCompletedSql: (completed: boolean) => Promise<Todo[]>;

  @Query("SELECT * FROM todos WHERE id = :id", { mode: "one" })
  public findOneByIdSql: (params: { id: number }) => Promise<Todo | null>;

  @Query("UPDATE todos SET completed = :completed WHERE id = :id", {
    mode: "execute",
  })
  public markCompletedSql: (params: {
    id: number;
    completed: boolean;
  }) => Promise<number>;
}
`;

describe("vscode-bunest TextMate SQL injection grammar", () => {
  it("registers inline.sql.bunest in package.json, preserves syntaxes/ in .vscodeignore, and parses as valid Oniguruma TextMate JSON", () => {
    expect(existsSyncPath(GRAMMAR_PATH)).toBe(true);
    const grammar = JSON.parse(readTextSync(GRAMMAR_PATH)) as TmGrammar;
    const pkg = JSON.parse(readTextSync(PKG_PATH)) as {
      contributes?: {
        grammars?: Array<{
          scopeName: string;
          path: string;
          injectTo?: string[];
        }>;
      };
    };

    const registered = pkg.contributes?.grammars?.find(
      (g) => g.scopeName === "inline.sql.bunest",
    );
    expect(registered).toBeDefined();
    expect(registered!.path).toBe("./syntaxes/bunest-sql.tmLanguage.json");
    expect(registered!.injectTo).toEqual(["source.ts", "source.tsx"]);

    // Verify .vscodeignore does NOT exclude syntaxes/
    const ignoreLines = readTextSync(VSCODEIGNORE_PATH)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    expect(ignoreLines.some((l) => l.includes("syntaxes"))).toBe(false);

    expect(grammar.scopeName).toBe("inline.sql.bunest");
    expect(grammar.injectionSelector).toContain("L:source.ts");
    expect(grammar.injectionSelector).toContain("L:source.tsx");
    expect(grammar.injectionSelector).toContain("-comment");
    expect(grammar.injectionSelector).toContain("-string");

    // Delegates inner SQL content to VS Code's built-in `source.sql`
    for (const key of [
      "sql-double-quoted",
      "sql-single-quoted",
      "sql-template-literal",
    ] as const) {
      const rule = grammar.repository[key]!;
      expect(rule.contentName).toBe("source.sql");
      expect(rule.patterns?.some((p) => p.include === "source.sql")).toBe(true);
      expect(rule.patterns?.some((p) => p.include === "#sql-placeholders")).toBe(
        true,
      );
    }

    // Backtick template literal delegates `${...}` to `source.ts`
    const tplExpr = grammar.repository["sql-template-expression"]!;
    expect(tplExpr.patterns?.some((p) => p.include === "source.ts")).toBe(true);

    // Every regex must compile cleanly and avoid variable-length lookbehinds (invalid in Oniguruma)
    const allRegexes = collectAllRegexStrings(grammar);
    expect(allRegexes.length).toBeGreaterThan(10);
    for (const pattern of allRegexes) {
      expect(() => onigToJsRegExp(pattern)).not.toThrow();
      // Check every lookbehind (?<=...) / (?<!...) body has no unbounded quantifiers (*, +, ?, {m,n})
      const lookbehinds = pattern.match(/\(\?<[=!][^)]*\)/g) ?? [];
      for (const lb of lookbehinds) {
        const body = lb.slice(4, -1);
        expect(body).not.toMatch(/[*+?{]/);
      }
    }
  });

  it("matches @Query SQL strings (single/double/backtick/multiline) and raw SQL calls while ignoring HTTP @Query and GraphQL @Query", () => {
    const grammar = JSON.parse(readTextSync(GRAMMAR_PATH)) as TmGrammar;
    const queryBegin = onigToJsRegExp(
      grammar.repository["bunest-query-decorator"]!.begin!,
    );
    const queryEnd = onigToJsRegExp(
      grammar.repository["bunest-query-decorator"]!.end!,
      "y",
    );
    const thisCallBegin = onigToJsRegExp(
      grammar.repository["bunest-this-sql-call"]!.begin!,
    );
    const dsCallBegin = onigToJsRegExp(
      grammar.repository["bunest-datasource-sql-call"]!.begin!,
    );
    const doubleSqlBegin = onigToJsRegExp(
      grammar.repository["sql-double-quoted"]!.begin!,
    );
    const singleSqlBegin = onigToJsRegExp(
      grammar.repository["sql-single-quoted"]!.begin!,
    );
    const backtickSqlBegin = onigToJsRegExp(
      grammar.repository["sql-template-literal"]!.begin!,
      "y",
    );

    // 1. Canonical @Query(...) forms MUST match
    expect(
      queryBegin.test('@Query("SELECT * FROM todos WHERE completed = $1")'),
    ).toBe(true);
    expect(
      queryBegin.test(
        '@Query("SELECT * FROM todos WHERE id = :id", { mode: "one" })',
      ),
    ).toBe(true);
    expect(
      queryBegin.test(
        '@Query("UPDATE todos SET completed = :completed WHERE id = :id", {',
      ),
    ).toBe(true);
    expect(
      queryBegin.test("@Query('DELETE FROM todos WHERE id = ?')"),
    ).toBe(true);
    expect(
      queryBegin.test("@Query(`INSERT INTO todos (title) VALUES (:title)`)"),
    ).toBe(true);
    expect(
      queryBegin.test("@Query(`"),
    ).toBe(true);
    expect(
      queryBegin.test("@Query(`-- fetch active todos"),
    ).toBe(true);
    expect(
      queryBegin.test('@Query("/* header */ select * from todos")'),
    ).toBe(true);
    expect(
      queryBegin.test("@Query("),
    ).toBe(true);

    const testAtStart = (re: RegExp, input: string): boolean => {
      re.lastIndex = 0;
      return re.test(input);
    };

    // Inner SQL quote rules match SQL statements & reject non-SQL
    expect(doubleSqlBegin.test('"SELECT * FROM todos"')).toBe(true);
    expect(doubleSqlBegin.test('"/* note */ with cte as (select 1) select * from cte"')).toBe(true);
    expect(doubleSqlBegin.test('"page"')).toBe(false);
    expect(doubleSqlBegin.test('"SELECT_MODE"')).toBe(false);
    expect(singleSqlBegin.test("'UPDATE todos SET completed = 1'")).toBe(true);
    expect(singleSqlBegin.test("'limit'")).toBe(false);
    expect(testAtStart(backtickSqlBegin, "`SELECT * FROM todos`")).toBe(true);
    expect(testAtStart(backtickSqlBegin, "`")).toBe(true);
    expect(testAtStart(backtickSqlBegin, "`-- comment")).toBe(true);
    expect(testAtStart(backtickSqlBegin, "`page`")).toBe(false);

    // 2. HTTP @Query("page") & GraphQL @Query(() => Book) MUST NOT match!
    expect(queryBegin.test('@Query("page")')).toBe(false);
    expect(queryBegin.test("@Query('limit')")).toBe(false);
    expect(queryBegin.test("@Query(`sort`)")).toBe(false);
    expect(queryBegin.test("@Query(() => Book)")).toBe(false);
    expect(queryBegin.test("@Query(() => [Book], { name: 'books' })")).toBe(false);
    expect(queryBegin.test("@Query()")).toBe(false);

    // Balanced `(` ... `)` closing + 2nd-arg isolation & fallback to `source.ts`
    for (const ruleKey of [
      "bunest-query-decorator",
      "bunest-this-sql-call",
      "bunest-datasource-sql-call",
    ] as const) {
      const rule = grammar.repository[ruleKey]!;
      expect(rule.end).toBe("(\\))");
      expect(rule.endCaptures?.["1"]?.name).toBe("meta.brace.round.ts");
      const includes = (rule.patterns ?? []).map((p) => p.include);
      expect(includes).toEqual([
        "#ts-comments",
        "#sql-strings",
        "#ts-remaining-args",
        "#ts-nested-parens",
        "source.ts",
      ]);
    }
    const remainingArgs = grammar.repository["ts-remaining-args"]!;
    expect(remainingArgs.begin).toBe(",");
    expect(remainingArgs.end).toBe("(?=\\))");
    expect(
      (remainingArgs.patterns ?? []).some((p) => p.include === "#sql-strings"),
    ).toBe(false);
    expect(
      (remainingArgs.patterns ?? []).map((p) => p.include),
    ).toEqual(["#ts-nested-parens", "source.ts"]);

    // Closing `)` ends the decorator/call scope cleanly; nested `()` stays balanced
    expect(testAtStart(queryEnd, ")")).toBe(true);
    expect(testAtStart(queryEnd, ", { mode: 'one' })")).toBe(false);
    expect(testAtStart(queryEnd, '"SELECT * FROM todos"')).toBe(false);
    const remainingBegin = onigToJsRegExp(remainingArgs.begin!, "y");
    const remainingEnd = onigToJsRegExp(remainingArgs.end!, "y");
    expect(testAtStart(remainingBegin, ', { mode: "execute" })')).toBe(true);
    expect(testAtStart(remainingEnd, ")")).toBe(true);

    // Escaped `\n` inside quoted `--` SQL comments stops before `\n` so following SQL is highlighted
    const doubleLineComment = onigToJsRegExp(
      grammar.repository["sql-double-quoted"]!.patterns!.find(
        (p) => p.name === "comment.line.double-dash.sql",
      )!.match!,
    );
    const singleLineComment = onigToJsRegExp(
      grammar.repository["sql-single-quoted"]!.patterns!.find(
        (p) => p.name === "comment.line.double-dash.sql",
      )!.match!,
    );
    const doubleCommentHit = doubleLineComment.exec(
      "-- comment\\nSELECT * FROM todos",
    );
    expect(doubleCommentHit?.[0]).toBe("-- comment");
    expect(
      doubleLineComment.exec("SELECT * FROM todos -- trailing\"")?.[0],
    ).toBe("-- trailing");

    const singleCommentHit = singleLineComment.exec(
      "-- comment\\nSELECT * FROM todos",
    );
    expect(singleCommentHit?.[0]).toBe("-- comment");
    expect(
      singleLineComment.exec("SELECT * FROM todos -- trailing'")?.[0],
    ).toBe("-- trailing");

    // Quoted `@Query("-- comment\\nSELECT * FROM todos")` also matches decorator begin lookahead
    expect(
      queryBegin.test('@Query("-- comment\\nSELECT * FROM todos")'),
    ).toBe(true);
    expect(
      doubleSqlBegin.test('"-- comment\\nSELECT * FROM todos"'),
    ).toBe(true);
    expect(
      singleSqlBegin.test("'-- comment\\nSELECT * FROM todos'"),
    ).toBe(true);

    // 3. Raw SQL calls MUST match SQL & ignore non-SQL
    expect(
      thisCallBegin.test('this.query("SELECT * FROM todos WHERE completed = $1", [true])'),
    ).toBe(true);
    expect(
      thisCallBegin.test('this.queryOne<Todo>("SELECT * FROM todos WHERE id = :id", { id: 1 })'),
    ).toBe(true);
    expect(
      thisCallBegin.test('this.execute("UPDATE todos SET completed = 1 WHERE id = ?")'),
    ).toBe(true);
    expect(
      dsCallBegin.test('dataSource.query("DELETE FROM todos WHERE id = $1", [1])'),
    ).toBe(true);
    expect(
      dsCallBegin.test('this.dataSource.query<Record<string, unknown>>(`SELECT 1`)'),
    ).toBe(true);
    expect(thisCallBegin.test('this.query("not sql")')).toBe(false);
    expect(dsCallBegin.test('dataSource.query("hello world")')).toBe(false);
  });

  it("highlights :named, $1, and ? placeholders as variable.parameter.sql without matching PostgreSQL ::casts", () => {
    const grammar = JSON.parse(readTextSync(GRAMMAR_PATH)) as TmGrammar;
    const placeholders = grammar.repository["sql-placeholders"]!.patterns!;
    expect(placeholders.every((p) => p.name === "variable.parameter.sql")).toBe(
      true,
    );

    const namedRe = onigToJsRegExp(placeholders[0]!.match!, "g");
    const dollarRe = onigToJsRegExp(placeholders[1]!.match!, "g");
    const qmarkRe = onigToJsRegExp(placeholders[2]!.match!, "g");

    const sql =
      "SELECT id::text, meta::jsonb FROM todos WHERE id = :id AND completed = :completed AND score > $1 AND rank < $2 AND flag = ?";

    const namedMatches = [...sql.matchAll(namedRe)].map((m) => m[0]);
    expect(namedMatches).toEqual([":id", ":completed"]);

    const dollarMatches = [...sql.matchAll(dollarRe)].map((m) => m[0]);
    expect(dollarMatches).toEqual(["$1", "$2"]);

    const qmarkMatches = [...sql.matchAll(qmarkRe)].map((m) => m[0]);
    expect(qmarkMatches).toEqual(["?"]);

    // `${table}` inside backtick template strings must NOT match `$1` placeholder
    const tplSql = "SELECT * FROM ${tableName} WHERE id = $1";
    expect([...tplSql.matchAll(dollarRe)].map((m) => m[0])).toEqual(["$1"]);
  });
});

describe("vscode-bunest canonical property-field @Query(...) providers (NO !:)", () => {
  it("parses canonical property-field @Query declarations, object params, and multiline signatures", () => {
    expect(isSqlStatement("SELECT * FROM todos")).toBe(true);
    expect(isSqlStatement("/* comment */ UPDATE todos SET completed = 1")).toBe(
      true,
    );
    expect(isSqlStatement("page")).toBe(false);

    expect(
      parseObjectTypeProperties(`{
        id: number;
        completed: boolean;
        readonly label?: "a" | "b";
      }`),
    ).toEqual([
      { name: "id", tsType: "number", optional: false },
      { name: "completed", tsType: "boolean", optional: false },
      { name: "label", tsType: '"a" | "b"', optional: true },
    ]);

    const entries = findQueryDecoratorsInSource(CANONICAL_TODO_REPOSITORY);
    expect(entries).toHaveLength(3);

    expect(entries[0]!.member?.methodName).toBe("findByCompletedSql");
    expect(entries[0]!.member?.declarationKind).toBe("property");
    expect(entries[0]!.member?.params).toEqual([
      { name: "completed", tsType: "boolean" },
    ]);

    expect(entries[1]!.member?.methodName).toBe("findOneByIdSql");
    expect(entries[1]!.mode).toBe("one");
    expect(entries[1]!.member?.objectParamFields).toEqual([
      { name: "id", tsType: "number", optional: false },
    ]);

    expect(entries[2]!.member?.methodName).toBe("markCompletedSql");
    expect(entries[2]!.mode).toBe("execute");
    expect(entries[2]!.member?.objectParamFields).toEqual([
      { name: "id", tsType: "number", optional: false },
      { name: "completed", tsType: "boolean", optional: false },
    ]);

    // Backwards compatibility with legacy `!:` syntax if present in existing user code
    const legacySrc = `
      class LegacyRepo {
        @Query("SELECT * FROM todos WHERE id = :id", { mode: "one" })
        public legacyFind!: (params: { id: number }) => Promise<Todo | null>;
      }
    `;
    const legacyCtx = extractQueryContextAtOffset(
      legacySrc,
      legacySrc.indexOf(":id") + 2,
    );
    expect(legacyCtx?.methodName).toBe("legacyFind");
    expect(legacyCtx?.objectParamFields).toEqual([
      { name: "id", tsType: "number", optional: false },
    ]);
  });

  it("provides SQL IntelliSense (tables, columns, :param from object param types & positional params) on canonical TodoRepository", async () => {
    const dir = createTempWorkspace({
      "src/todo.entity.ts": CANONICAL_TODO_ENTITY,
      "src/todo.repository.ts": CANONICAL_TODO_REPOSITORY,
    });

    vscodeMockState.workspaceFolders = [
      { uri: MockUri.file(dir), name: "todo-app", index: 0 },
    ];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const repoPath = join(dir, "src/todo.repository.ts");
    const completionProvider = new BunestSqlCompletionProvider(index);

    // 1. `:param` completion inside multiline `markCompletedSql` suggests `id` & `completed` (NOT `params`)
    const doc = createMockTextDocument(repoPath, CANONICAL_TODO_REPOSITORY);
    const colonOffset = CANONICAL_TODO_REPOSITORY.indexOf(":completed") + 1;
    const paramItems = completionProvider.provideCompletionItems(
      doc as unknown as import("vscode").TextDocument,
      doc.positionAt(colonOffset) as unknown as import("vscode").Position,
    ) as unknown as MockCompletionItem[];
    const paramLabels = paramItems.map((i) => i.label);
    expect(paramLabels).toContain("id");
    expect(paramLabels).toContain("completed");
    expect(paramLabels).not.toContain("params");
    expect(paramItems.find((i) => i.label === "id")?.detail).toContain(
      "params.id: number",
    );
    expect(paramItems.find((i) => i.label === "completed")?.detail).toContain(
      "params.completed: boolean",
    );

    // 2. Table completion after `FROM `
    const tableEditingSrc = CANONICAL_TODO_REPOSITORY.replace(
      "SELECT * FROM todos WHERE completed = $1",
      "SELECT * FROM ",
    );
    const tableDoc = createMockTextDocument(repoPath, tableEditingSrc);
    const fromEnd = tableEditingSrc.indexOf("SELECT * FROM ") + "SELECT * FROM ".length;
    const tableItems = completionProvider.provideCompletionItems(
      tableDoc as unknown as import("vscode").TextDocument,
      tableDoc.positionAt(fromEnd) as unknown as import("vscode").Position,
    ) as unknown as MockCompletionItem[];
    expect(tableItems.map((i) => i.label)).toContain("todos");

    // 3. Column completion inside `WHERE `
    const colEditingSrc = CANONICAL_TODO_REPOSITORY.replace(
      "SELECT * FROM todos WHERE completed = $1",
      "SELECT * FROM todos WHERE ",
    );
    const colDoc = createMockTextDocument(repoPath, colEditingSrc);
    const whereEnd =
      colEditingSrc.indexOf("SELECT * FROM todos WHERE ") +
      "SELECT * FROM todos WHERE ".length;
    const colItems = completionProvider.provideCompletionItems(
      colDoc as unknown as import("vscode").TextDocument,
      colDoc.positionAt(whereEnd) as unknown as import("vscode").Position,
    ) as unknown as MockCompletionItem[];
    const colLabels = colItems.map((i) => i.label);
    expect(colLabels).toContain("id");
    expect(colLabels).toContain("title");
    expect(colLabels).toContain("completed");

    // 4. HTTP `@Query("page")` produces zero SQL completions
    const ctrlSrc = `class TodoController { list(@Query("page") page: string) { return page; } }`;
    const ctrlDoc = createMockTextDocument(join(dir, "src/todo.controller.ts"), ctrlSrc);
    const httpItems = completionProvider.provideCompletionItems(
      ctrlDoc as unknown as import("vscode").TextDocument,
      ctrlDoc.positionAt(ctrlSrc.indexOf("page") + 2) as unknown as import("vscode").Position,
    );
    expect(httpItems).toHaveLength(0);

    index.dispose();
  });

  it("emits zero false diagnostics on canonical TodoRepository and catches unknown :param, out-of-bounds $N, unknown table, and unknown column", async () => {
    const dir = createTempWorkspace({
      "src/todo.entity.ts": CANONICAL_TODO_ENTITY,
      "src/todo.repository.ts": CANONICAL_TODO_REPOSITORY,
    });

    const repoPath = join(dir, "src/todo.repository.ts");
    const repoDoc = createMockTextDocument(repoPath, CANONICAL_TODO_REPOSITORY);
    vscodeMockState.workspaceFolders = [
      { uri: MockUri.file(dir), name: "todo-app", index: 0 },
    ];
    vscodeMockState.openDocuments = [repoDoc];

    const index = new BunestWorkspaceIndex();
    const diagProvider = new BunestDiagnosticsProvider(index);
    await index.initialize();

    // 1. Canonical TodoRepository has ZERO diagnostics (no BUNEST_REPO*, no BUNEST_SQL*)
    const published = vscodeMockState.publishedDiagnostics.get(repoPath) ?? [];
    expect(published).toHaveLength(0);

    const snap = index.getSnapshotForFile(repoPath)!;

    // 2. Unknown `:typo` on object-param property field triggers BUNEST_SQL001
    const badParamSrc = CANONICAL_TODO_REPOSITORY.replace(
      "WHERE id = :id",
      "WHERE id = :typo",
    );
    const badParamDiags = findInlineSqlDiagnostics(badParamSrc, {
      snapshots: [snap],
    });
    expect(
      badParamDiags.filter((d) => d.code === "BUNEST_SQL001").map((d) => d.paramName),
    ).toEqual(["typo"]);

    // 3. Out-of-bounds `$2` on single-param positional property field triggers BUNEST_SQL001
    const badPosSrc = CANONICAL_TODO_REPOSITORY.replace(
      "WHERE completed = $1",
      "WHERE completed = $1 AND id = $2",
    );
    const badPosDiags = findInlineSqlDiagnostics(badPosSrc, {
      snapshots: [snap],
    });
    expect(
      badPosDiags.filter((d) => d.code === "BUNEST_SQL001").map((d) => d.paramName),
    ).toEqual(["$2"]);

    // 4. Unknown table triggers BUNEST_SQL003 warning; unknown column triggers BUNEST_SQL004 warning
    const badSchemaSrc = CANONICAL_TODO_REPOSITORY.replace(
      "SELECT * FROM todos WHERE completed = $1",
      "SELECT * FROM todos WHERE missing_col = $1",
    ).replace(
      "SELECT * FROM todos WHERE id = :id",
      "SELECT * FROM ghost_table WHERE id = :id",
    );
    const badSchemaDiags = findInlineSqlDiagnostics(badSchemaSrc, {
      snapshots: [snap],
    });
    expect(badSchemaDiags.some((d) => d.code === "BUNEST_SQL003" && d.tableName === "ghost_table")).toBe(
      true,
    );
    expect(badSchemaDiags.some((d) => d.code === "BUNEST_SQL004" && d.columnName === "missing_col")).toBe(
      true,
    );

    // 5. PostgreSQL `::cast` and quoted `':not_param'` do NOT trigger BUNEST_SQL001
    const pgCastSrc = CANONICAL_TODO_REPOSITORY.replace(
      "SELECT * FROM todos WHERE id = :id",
      "SELECT id::text, ':not_param' AS tag FROM todos WHERE id = :id",
    );
    const pgCastDiags = findInlineSqlDiagnostics(pgCastSrc, {
      snapshots: [snap],
    });
    expect(pgCastDiags.filter((d) => d.code === "BUNEST_SQL001")).toHaveLength(0);

    diagProvider.dispose();
    index.dispose();
  });

  it("surfaces CodeLens, rich Hover preview (compiled SQL, mode, params, Run Query), SQL Runner cursor/param extraction, and clean repository generation", async () => {
    const dir = createTempWorkspace({
      "src/todo.entity.ts": CANONICAL_TODO_ENTITY,
      "src/todo.repository.ts": CANONICAL_TODO_REPOSITORY,
    });

    vscodeMockState.workspaceFolders = [
      { uri: MockUri.file(dir), name: "todo-app", index: 0 },
    ];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const repoPath = join(dir, "src/todo.repository.ts");
    const doc = createMockTextDocument(repoPath, CANONICAL_TODO_REPOSITORY);

    // 1. CodeLens: `▶ Run Query` on all 3 `@Query(...)` property fields + `▶ Run SQL` on derived method
    const codeLensProvider = new BunestCodeLensProvider(index);
    const lenses = codeLensProvider.provideCodeLenses(
      doc as unknown as import("vscode").TextDocument,
    ) as unknown as MockCodeLens[];

    const runQueryLenses = lenses.filter((l) => l.command?.title === "▶ Run Query");
    expect(runQueryLenses).toHaveLength(3);
    const titles = runQueryLenses.map(
      (l) => (l.command!.arguments?.[0] as { title: string }).title,
    );
    expect(titles).toEqual([
      "TodoRepository.findByCompletedSql()",
      "TodoRepository.findOneByIdSql()",
      "TodoRepository.markCompletedSql()",
    ]);
    expect(lenses.some((l) => l.command?.title === "▶ Run SQL")).toBe(true);

    // 2. Hover previews for all 3 `@Query(...)` property fields
    const hoverProvider = new BunestHoverProvider(index);

    // 2a. Positional `$1` query (`findByCompletedSql`)
    const lineFindBy = CANONICAL_TODO_REPOSITORY.split("\n").findIndex((l) =>
      l.includes("findByCompletedSql"),
    );
    const hover1 = hoverProvider.provideHover(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(lineFindBy, 12) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(hover1).toBeDefined();
    expect(hover1!.contents.isTrusted).toBe(true);
    expect(hover1!.contents.value).toContain("SELECT * FROM todos WHERE completed = $1");
    expect(hover1!.contents.value).toContain("SELECT * FROM todos WHERE completed = ?");
    expect(hover1!.contents.value).toContain("completed: boolean");
    expect(hover1!.contents.value).toContain("command:bunest.executeRawQuery");

    // 2b. Single object-param `{ mode: "one" }` query (`findOneByIdSql`)
    const lineFindOne = CANONICAL_TODO_REPOSITORY.split("\n").findIndex((l) =>
      l.includes("findOneByIdSql"),
    );
    const hover2 = hoverProvider.provideHover(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(lineFindOne, 12) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(hover2).toBeDefined();
    expect(hover2!.contents.value).toContain("**Mode:** `one`");
    expect(hover2!.contents.value).toContain("`:id` (`number`)");
    expect(hover2!.contents.value).toContain("SELECT * FROM todos WHERE id = ?");
    expect(hover2!.contents.value).toContain("command:bunest.executeRawQuery");

    // 2c. Multiline `{ mode: "execute" }` query (`markCompletedSql`) — hover on multiline signature line
    const lineMarkCompletedParam = CANONICAL_TODO_REPOSITORY.split("\n").findIndex(
      (l) => l.includes("completed: boolean;"),
    );
    const hover3 = hoverProvider.provideHover(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(
        lineMarkCompletedParam,
        6,
      ) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(hover3).toBeDefined();
    expect(hover3!.contents.value).toContain("**Mode:** `execute`");
    expect(hover3!.contents.value).toContain("`:completed` (`boolean`)");
    expect(hover3!.contents.value).toContain("`:id` (`number`)");
    expect(hover3!.contents.value).toContain("**Write query:** Yes");
    expect(hover3!.contents.value).not.toContain("@Modifying: Missing");
    expect(hover3!.contents.value).toContain("command:bunest.executeRawQuery");

    // 3. Interactive SQL Runner: `findQueryAtCursor` + `resolveQueryParamMetadata`
    const mockEditor = {
      document: doc,
      selection: { active: new MockPosition(lineMarkCompletedParam, 6) },
    } as unknown as import("vscode").TextEditor;
    const atCursor = findQueryAtCursor(index, mockEditor);
    expect(atCursor).toBeDefined();
    expect(atCursor!.title).toBe("TodoRepository.markCompletedSql()");
    expect(atCursor!.sql).toBe(
      "UPDATE todos SET completed = :completed WHERE id = :id",
    );

    const markParams = resolveQueryParamMetadata(
      atCursor!.sql!,
      atCursor!.method,
      {
        paramTypes: atCursor!.paramTypes,
        positionalParams: atCursor!.positionalParams,
      },
    );
    expect(markParams).toEqual([
      { key: "completed", name: "completed", tsType: "boolean", style: "named" },
      { key: "id", name: "id", tsType: "number", style: "named" },
    ]);

    const posEditor = {
      document: doc,
      selection: { active: new MockPosition(lineFindBy, 12) },
    } as unknown as import("vscode").TextEditor;
    const posAtCursor = findQueryAtCursor(index, posEditor);
    expect(posAtCursor?.title).toBe("TodoRepository.findByCompletedSql()");
    const posParams = resolveQueryParamMetadata(
      posAtCursor!.sql!,
      posAtCursor!.method,
    );
    expect(posParams).toEqual([
      { key: "1", name: "completed", tsType: "boolean", style: "positional" },
    ]);

    // 4. Repository generator produces clean code with NO `!:`
    const snap = index.getSnapshotForFile(repoPath)!;
    const generatedRepo = buildGenerateRepositorySource({
      entity: snap.entities[0]!,
      entityImportPath: "./todo.entity",
    });
    expect(generatedRepo.content).not.toContain("!:");
    expect(generatedRepo.content).toContain("@Repository");
    expect(generatedRepo.content).toContain("TodoRepository");

    index.dispose();
  });
});
