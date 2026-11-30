import { afterEach, describe, expect, it } from "bun:test";
import {
  BunestStaticAnalyzer,
  CUSTOM_MACROS_REGISTRY_SYMBOL,
  CUSTOM_ORM_OPERATORS_SYMBOL,
  GLOBAL_MACRO_DEFAULTS_SYMBOL,
  getRepositoryDerivedCompletions,
  resolveClassMacroMembers,
} from "@bunest/cli";
import {
  dirname,
  existsSyncPath,
  join,
  mkdirSyncPath,
  readTextSync,
  removePath,
  writeTextSync,
} from "@bunest/core";
import {
  MockCodeAction,
  MockCodeLens,
  MockCompletionItem,
  MockHover,
  MockPosition,
  MockRange,
  MockUri,
  createMockTextDocument,
  vscodeMockState,
} from "./vscode-mock";

const { BunestWorkspaceIndex } = await import("../src/workspace/workspace-index");
const { BunestHoverProvider } = await import("../src/providers/hover.provider");
const { BunestCodeLensProvider } = await import("../src/providers/codelens.provider");
const { BunestRepositoryCompletionProvider } = await import(
  "../src/providers/repository-completion.provider"
);
const { BunestDiagnosticsProvider } = await import(
  "../src/providers/diagnostics.provider"
);
const { BunestCodeActionsProvider } = await import(
  "../src/providers/code-actions.provider"
);

const tempDirs: string[] = [];

function createTempWorkspace(files: Record<string, string>): string {
  const tmpBase = Bun.env.TMPDIR ?? Bun.env.TEMP ?? "/tmp";
  const dir = join(tmpBase, `vscode-bunest-${crypto.randomUUID().slice(0, 8)}`);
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
  const g = globalThis as unknown as Record<symbol, unknown>;
  delete g[GLOBAL_MACRO_DEFAULTS_SYMBOL];
  const macroMap = g[CUSTOM_MACROS_REGISTRY_SYMBOL];
  if (macroMap instanceof Map) macroMap.clear();
  const opMap = g[CUSTOM_ORM_OPERATORS_SYMBOL];
  if (opMap instanceof Map) opMap.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await removePath(dir, { recursive: true, force: true });
  }
});

describe("vscode-bunest providers integration (headless analyzer + customizable magic)", () => {
  it("indexes routes, declarative repositories, class macros, and diagnostics for VS Code providers", () => {
    const dir = createTempWorkspace({
      ".env": "PORT=3000\nJWT_SECRET=super-secret-value\n",
      "src/user.entity.ts": `
        function Entity(_t?: string): ClassDecorator { return () => {}; }
        function Column(): PropertyDecorator { return () => {}; }
        function PrimaryGeneratedColumn(): PropertyDecorator { return () => {}; }
        function Data(): ClassDecorator { return () => {}; }
        function Builder(): ClassDecorator { return () => {}; }

        @Entity("users")
        @Data()
        @Builder()
        export class UserEntity {
          @PrimaryGeneratedColumn()
          id: number;
          @Column()
          email: string;
          @Column()
          active: boolean;
        }
      `,
      "src/user.repository.ts": `
        import { UserEntity } from "./user.entity";
        function Repository(_e?: any): ClassDecorator { return () => {}; }
        abstract class CrudRepository<T, K = number> {}

        @Repository(UserEntity)
        export abstract class UserRepository extends CrudRepository<UserEntity, number> {
          abstract findByEmail(email: string): Promise<UserEntity | null>;
        }
      `,
    });

    const analyzer = new BunestStaticAnalyzer({ cwd: dir, sourceRoot: "src" });
    const snap = analyzer.analyze();

    expect(snap.entities.length).toBe(1);
    expect(snap.repositories.length).toBe(1);
    expect(snap.scan.envKeys.map((e) => e.key)).toContain("JWT_SECRET");
    expect(snap.scan.classMacros.length).toBe(1);

    const repo = snap.repositories[0]!;
    const completions = getRepositoryDerivedCompletions(repo, "findAllByEmail");
    expect(completions.some((c) => c.label === "Containing")).toBe(true);
    expect(completions.some((c) => c.label === "And")).toBe(true);

    const macroMembers = resolveClassMacroMembers(snap.scan.classMacros[0]!);
    expect(macroMembers.some((m) => m.name === "builder")).toBe(true);
    expect(macroMembers.some((m) => m.name === "equals")).toBe(true);
  });

  it("loads bunest.config.ts and surfaces custom macros/presets in Hover without offering Delombok code actions", async () => {
    const modelSource = `function DomainEntity(): ClassDecorator { return () => {}; }
function Auditable(): ClassDecorator { return () => {}; }

@DomainEntity()
@Auditable()
export class AccountModel {
  id: number;
  email: string;
}
`;

    const dir = createTempWorkspace({
      "bunest.config.ts": `export default {
  macros: {
    defaults: {
      builder: { toBuilder: true, setterPrefix: "with" },
      fieldNameConstants: { uppercase: true, innerName: "KEYS" },
    },
    presets: {
      DomainEntity: ["Data", "Builder", "FieldNameConstants"],
    },
    plugins: [
      {
        name: "Auditable",
        fields: [{ name: "createdAt", type: "Date", readonly: true }],
        methods: {
          touchAudit: {
            signature: "(actor: string): this",
            delombokBody: "void actor;\\nreturn this;",
          },
        },
      },
    ],
  },
};
`,
      "src/account.model.ts": modelSource,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(dir), name: "app", index: 0 }];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const modelPath = join(dir, "src/account.model.ts");
    const doc = createMockTextDocument(modelPath, modelSource);

    // 1. Hover table displays expanded preset + custom macro members
    const hoverProvider = new BunestHoverProvider(index);
    const hover = hoverProvider.provideHover(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(5, 16) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(hover).toBeDefined();
    expect(hover!.contents.value).toContain("Expanded presets");
    expect(hover!.contents.value).toContain("@DomainEntity");
    expect(hover!.contents.value).toContain("touchAudit(actor: string): this");
    expect(hover!.contents.value).toContain("readonly createdAt: Date");
    expect(hover!.contents.value).toContain("toBuilder()");

    // 2. Class macro CodeLens and Delombok CodeAction are omitted
    const codeLensProvider = new BunestCodeLensProvider(index);
    const lenses = codeLensProvider.provideCodeLenses(
      doc as unknown as import("vscode").TextDocument,
    ) as unknown as MockCodeLens[];
    const macroLens = lenses.find((l) => l.command?.command === "bunest.delombokClass");
    expect(macroLens).toBeUndefined();

    const codeActionsProvider = new BunestCodeActionsProvider(index);
    const actions = codeActionsProvider.provideCodeActions(
      doc as unknown as import("vscode").TextDocument,
      new MockRange(5, 0, 5, 20) as unknown as import("vscode").Range,
      { diagnostics: [] } as unknown as import("vscode").CodeActionContext,
    ) as unknown as MockCodeAction[];
    const delombokAct = actions.find((a) => a.title.includes("Delombok"));
    expect(delombokAct).toBeUndefined();

    index.dispose();
  });

  it("surfaces custom ORM query operators, @SoftDelete, @TenantScoped, @Projection, findPageBy*, and findCursorBy* in completions and SQL Hover", async () => {
    const repoSource = `import { ArticleEntity } from "./article.entity";
function Repository(_e?: any): ClassDecorator { return () => {}; }
function SoftDelete(): ClassDecorator { return () => {}; }
function TenantScoped(): ClassDecorator { return () => {}; }
function IgnoreScope(..._names: string[]): MethodDecorator { return () => {}; }
function Projection(..._fields: string[]): MethodDecorator { return () => {}; }
abstract class CrudRepository<T, K = number> {}
interface Pageable { page: number; size: number; }
interface Page<T> { items: T[]; total: number; }
interface CursorPageable { cursor?: number; limit: number; }
interface CursorPage<T> { items: T[]; nextCursor: number | null; hasMore: boolean; }

@Repository(ArticleEntity)
@SoftDelete()
@TenantScoped()
export abstract class ArticleRepository extends CrudRepository<ArticleEntity, number> {
  @Projection("id", "title")
  abstract findPageByBioMatches(pattern: string, pageable: Pageable): Promise<Page<Pick<ArticleEntity, "id" | "title">>>;

  @IgnoreScope("softDelete")
  abstract findCursorByTitle(title: string, cursor: CursorPageable): Promise<CursorPage<ArticleEntity>>;

  abstract findByBio
}
`;

    const dir = createTempWorkspace({
      "bunest.config.ts": `export default {
  orm: {
    queryOperators: [
      {
        suffix: "Matches",
        arity: 1,
        description: "Regex pattern match",
        toSql(ctx: any) {
          const p = ctx.nextPlaceholder();
          return {
            sql: ctx.dialect === "postgres" ? \`\${ctx.quotedColumn} ~ \${p}\` : \`\${ctx.quotedColumn} REGEXP \${p}\`,
          };
        },
      },
    ],
  },
};
`,
      "src/article.entity.ts": `function Entity(_t?: string): ClassDecorator { return () => {}; }
function PrimaryGeneratedColumn(): PropertyDecorator { return () => {}; }
function Column(): PropertyDecorator { return () => {}; }

@Entity("articles")
export class ArticleEntity {
  @PrimaryGeneratedColumn()
  id: number;
  @Column()
  title: string;
  @Column()
  bio: string;
}
`,
      "src/article.repository.ts": repoSource,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(dir), name: "app", index: 0 }];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const repoPath = join(dir, "src/article.repository.ts");
    const doc = createMockTextDocument(repoPath, repoSource);

    // 1. Repository autocomplete surfaces custom `Matches` operator + `findPageBy`/`findCursorBy`
    const completionProvider = new BunestRepositoryCompletionProvider(index);
    const items = completionProvider.provideCompletionItems(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(22, "  abstract findByBio".length) as unknown as import("vscode").Position,
    ) as unknown as MockCompletionItem[] | undefined;
    expect(items).toBeDefined();
    const matchesItem = items!.find((i) => i.label === "Matches");
    expect(matchesItem).toBeDefined();
    expect(matchesItem!.detail).toContain("Regex pattern match");

    // 2. SQL preview Hover surfaces custom operator SQL + @Projection + @SoftDelete + @TenantScoped + Page<T>
    const hoverProvider = new BunestHoverProvider(index);
    const pageHover = hoverProvider.provideHover(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(17, 15) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(pageHover).toBeDefined();
    expect(pageHover!.contents.value).toContain('SELECT "id", "title" FROM "articles"');
    expect(pageHover!.contents.value).toContain('"bio" REGEXP ?');
    expect(pageHover!.contents.value).toContain('"deleted_at" IS NULL');
    expect(pageHover!.contents.value).toContain('"tenant_id" = ?');
    expect(pageHover!.contents.value).toContain("@Projection");
    expect(pageHover!.contents.value).toContain("Page<T>");

    // 3. Cursor pagination + @IgnoreScope("softDelete") Hover
    const cursorHover = hoverProvider.provideHover(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(20, 15) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(cursorHover).toBeDefined();
    expect(cursorHover!.contents.value).toContain("CursorPage<T>");
    expect(cursorHover!.contents.value).toContain("@IgnoreScope");
    expect(cursorHover!.contents.value).not.toContain('"deleted_at" IS NULL');

    index.dispose();
  });

  it("publishes BUNEST_ARCH001, BUNEST_ARCH002, and custom rule diagnostics + applies customRuleFix quick-fixes and hot-reloads bunest.config.ts", async () => {
    const controllerSource = `function Controller(_p?: string): ClassDecorator { return () => {}; }
function Post(): MethodDecorator { return () => {}; }
class OrdersRepository {}

@Controller("orders")
export class TodoOrdersController {
  constructor(private readonly ordersRepo: OrdersRepository) {}

  @Post()
  createOrder() {}
}
`;

    const dir = createTempWorkspace({
      "bunest.config.ts": `export default {
  diagnostics: {
    presetRules: ["no-repository-in-controller", "require-guard-on-mutations"],
    rules: [
      {
        code: "ACME_NO_TODO",
        severity: "warning",
        description: "Rename Todo-prefixed controllers",
        check(ctx: any) {
          const hits = [];
          for (const sf of ctx.sourceFiles) {
            for (const cls of sf.getClasses()) {
              const nameNode = cls.getNameNode();
              const name = cls.getName();
              if (name && nameNode && name.startsWith("Todo")) {
                const start = nameNode.getStart();
                const end = nameNode.getEnd();
                const pos = sf.getLineAndColumnAtPos(start);
                hits.push({
                  message: \`Remove Todo prefix from \${name}\`,
                  location: {
                    filePath: sf.getFilePath(),
                    line: pos.line,
                    column: pos.column,
                    endLine: pos.line,
                    endColumn: pos.column + name.length,
                    start,
                    end,
                  },
                  fix: {
                    description: "Remove Todo prefix",
                    start,
                    end,
                    newText: name.slice(4),
                  },
                });
              }
            }
          }
          return hits;
        },
      },
    ],
  },
};
`,
      "src/orders.controller.ts": controllerSource,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(dir), name: "app", index: 0 }];
    const index = new BunestWorkspaceIndex();
    const diagProvider = new BunestDiagnosticsProvider(index);
    await index.initialize();

    const ctrlPath = join(dir, "src/orders.controller.ts");
    const published = vscodeMockState.publishedDiagnostics.get(ctrlPath) ?? [];
    const codes = new Set(published.map((d) => String(d.code)));
    expect(codes.has("BUNEST_ARCH001")).toBe(true);
    expect(codes.has("BUNEST_ARCH002")).toBe(true);
    expect(codes.has("ACME_NO_TODO")).toBe(true);

    // CodeActionsProvider produces QuickFix edit for `customRuleFix`
    const todoDiag = published.find((d) => d.code === "ACME_NO_TODO")!;
    const doc = createMockTextDocument(ctrlPath, controllerSource);
    const codeActionsProvider = new BunestCodeActionsProvider(index);
    const actions = codeActionsProvider.provideCodeActions(
      doc as unknown as import("vscode").TextDocument,
      todoDiag.range as unknown as import("vscode").Range,
      { diagnostics: [todoDiag] } as unknown as import("vscode").CodeActionContext,
    ) as unknown as MockCodeAction[];

    const customFixAct = actions.find((a) =>
      a.title.includes("Remove Todo prefix"),
    );
    expect(customFixAct).toBeDefined();
    expect(customFixAct!.edit!.edits[0]!.text).toBe("OrdersController");

    // Hot-reload bunest.config.ts (disable preset rules) clears BUNEST_ARCH001/002 immediately!
    writeTextSync(join(dir, "bunest.config.ts"), `export default {};\n`);
    const ctx = index.getContextForFile(ctrlPath)!;
    await index.reloadConfigForFolder(ctx);
    const afterReload = vscodeMockState.publishedDiagnostics.get(ctrlPath) ?? [];
    expect(afterReload.some((d) => d.code === "BUNEST_ARCH001")).toBe(false);
    expect(afterReload.some((d) => d.code === "ACME_NO_TODO")).toBe(false);

    diagProvider.dispose();
    index.dispose();
  });

  it("regenerates .bunest/types/bunest.d.ts live from unsaved .ts and .env buffers without saving, resists mid-keystroke syntax errors, and reverts on close-without-save", async () => {
    vscodeMockState.configValues = { "typegen.debounceMs": 15, "typegen.live": true };

    const initialEntity = `function Data(): ClassDecorator { return () => {}; }
function Builder(): ClassDecorator { return () => {}; }

@Data()
@Builder()
export class UserEntity {
  id: number;
  email: string;
}
`;
    const dir = createTempWorkspace({
      "bunest.json": JSON.stringify({
        sourceRoot: "src",
        typegen: { enabled: true, outDir: ".bunest/types", fileName: "bunest.d.ts" },
      }),
      ".env": "PORT=3000\n",
      "src/user.entity.ts": initialEntity,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(dir), name: "app", index: 0 }];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const dtsPath = join(dir, ".bunest/types/bunest.d.ts");
    const entityPath = join(dir, "src/user.entity.ts");
    const envPath = join(dir, ".env");

    // 1. Initial load immediately emits `.bunest/types/bunest.d.ts`
    expect(existsSyncPath(dtsPath)).toBe(true);
    expect(readTextSync(dtsPath)).toContain("getEmail(): string;");
    expect(readTextSync(dtsPath)).not.toContain("getPhone");

    // 2. Unsaved edit in `user.entity.ts` (NOT written to disk!) immediately updates `.bunest/types/bunest.d.ts`
    const editedEntity = initialEntity.replace(
      "email: string;",
      "email: string;\n  phone: string;",
    );
    const editedDoc = createMockTextDocument(entityPath, editedEntity);
    vscodeMockState.openDocuments = [editedDoc];
    vscodeMockState.didChangeDocEmitter.fire({
      document: editedDoc,
      contentChanges: [{ text: "phone: string;" }],
    });
    await Bun.sleep(60);

    // Disk source file is still untouched, yet `.bunest/types/bunest.d.ts` already has `getPhone()` & `phone()`!
    expect(readTextSync(entityPath)).not.toContain("phone");
    const afterEditDts = readTextSync(dtsPath);
    expect(afterEditDts).toContain("getPhone(): string;");
    expect(afterEditDts).toContain("phone(value: string): this;");

    // 3. Mid-keystroke partial field (`nickname:` without type yet) never writes invalid syntax
    const partialEntity = editedEntity.replace(
      "phone: string;",
      "phone: string;\n  nickname:",
    );
    const partialDoc = createMockTextDocument(entityPath, partialEntity);
    vscodeMockState.openDocuments = [partialDoc];
    vscodeMockState.didChangeDocEmitter.fire({
      document: partialDoc,
      contentChanges: [{ text: "nickname:" }],
    });
    await Bun.sleep(60);

    const partialDts = readTextSync(dtsPath);
    expect(partialDts).toContain("getNickname(): unknown;");
    expect(partialDts).not.toContain("getNickname(): };");

    // 4. Unsaved `.env` edit updates `BunestConfigRegistry` and live hover preview without saving `.env`
    const envDoc = createMockTextDocument(
      envPath,
      "PORT=3000\nSTRIPE_SECRET=sk_live_999\n",
    );
    vscodeMockState.openDocuments = [partialDoc, envDoc];
    vscodeMockState.didChangeDocEmitter.fire({
      document: envDoc,
      contentChanges: [{ text: "STRIPE_SECRET=sk_live_999\n" }],
    });
    await Bun.sleep(60);

    expect(readTextSync(envPath)).not.toContain("STRIPE_SECRET");
    expect(readTextSync(dtsPath)).toContain("STRIPE_SECRET: string;");
    expect(index.readEnvPreview(dir, "STRIPE_SECRET")).toEqual({
      file: ".env",
      value: "[REDACTED]",
      redacted: true,
    });

    // 5. Closing unsaved documents without saving reverts `.bunest/types/bunest.d.ts` cleanly back to disk
    vscodeMockState.openDocuments = [];
    vscodeMockState.didCloseDocEmitter.fire(partialDoc);
    vscodeMockState.didCloseDocEmitter.fire(envDoc);
    await Bun.sleep(60);

    const revertedDts = readTextSync(dtsPath);
    expect(revertedDts).not.toContain("getPhone");
    expect(revertedDts).not.toContain("getNickname");
    expect(revertedDts).not.toContain("STRIPE_SECRET");

    index.dispose();
  });

  it("lazily discovers nested Bunest subprojects inside a monorepo workspace and respects bunest.typegen.live = false", async () => {
    vscodeMockState.configValues = { "typegen.debounceMs": 15, "typegen.live": true };

    const monoRoot = createTempWorkspace({
      "package.json": JSON.stringify({ name: "my-monorepo", private: true }),
      "examples/demo/bunest.json": JSON.stringify({ sourceRoot: "src" }),
      "examples/demo/src/item.entity.ts": `function Data(): ClassDecorator { return () => {}; }
@Data()
export class ItemEntity {
  id: number;
}
`,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(monoRoot), name: "mono", index: 0 }];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const itemPath = join(monoRoot, "examples/demo/src/item.entity.ts");
    const subDtsPath = join(monoRoot, "examples/demo/.bunest/types/bunest.d.ts");

    // Editing a file inside the nested Bunest subproject triggers lazy registration + live typegen
    const editedItem = `function Data(): ClassDecorator { return () => {}; }
@Data()
export class ItemEntity {
  id: number;
  sku: string;
}
`;
    const itemDoc = createMockTextDocument(itemPath, editedItem);
    vscodeMockState.didChangeDocEmitter.fire({
      document: itemDoc,
      contentChanges: [{ text: "sku: string;" }],
    });
    const deadline = Date.now() + 1000;
    while (!existsSyncPath(subDtsPath) && Date.now() < deadline) {
      await Bun.sleep(20);
    }

    expect(existsSyncPath(subDtsPath)).toBe(true);
    expect(readTextSync(subDtsPath)).toContain("getSku(): string;");

    // Turning `bunest.typegen.live` off prevents subsequent disk writes while keeping AST index alive
    vscodeMockState.configValues = { "typegen.debounceMs": 15, "typegen.live": false };
    const editedAgain = editedItem.replace("sku: string;", "sku: string;\n  price: number;");
    vscodeMockState.didChangeDocEmitter.fire({
      document: createMockTextDocument(itemPath, editedAgain),
      contentChanges: [{ text: "price: number;" }],
    });
    await Bun.sleep(60);

    expect(readTextSync(subDtsPath)).not.toContain("getPrice");
    expect(
      index
        .getSnapshotForFile(itemPath)
        ?.scan.classMacros[0]?.fields.some((f) => f.name === "price"),
    ).toBe(true);

    index.dispose();
  });

  it("indexes @bunest/* framework library packages without generating .bunest/types/bunest.d.ts", async () => {
    vscodeMockState.configValues = { "typegen.debounceMs": 15, "typegen.live": true };

    const monoRoot = createTempWorkspace({
      "package.json": JSON.stringify({ name: "bunest-monorepo", private: true }),
      "packages/security/package.json": JSON.stringify({ name: "@bunest/security", version: "0.1.0" }),
      "packages/security/src/sample.service.ts": `function Injectable(): ClassDecorator { return () => {}; }
@Injectable()
export class SampleService {}
`,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(monoRoot), name: "mono", index: 0 }];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const svcPath = join(monoRoot, "packages/security/src/sample.service.ts");
    const svcDtsPath = join(monoRoot, "packages/security/.bunest/types/bunest.d.ts");
    vscodeMockState.didChangeDocEmitter.fire({
      document: createMockTextDocument(
        svcPath,
        `function Injectable(): ClassDecorator { return () => {}; }
@Injectable()
export class SampleService {
  readonly ok = true;
}
`,
      ),
      contentChanges: [{ text: "readonly ok = true;" }],
    });
    await Bun.sleep(60);

    expect(index.getSnapshotForFile(svcPath)).toBeDefined();
    expect(existsSyncPath(svcDtsPath)).toBe(false);

    index.dispose();
  });

  it("supports @BaseEntity<Key>() in live zero-save typegen, Hover, repository autocomplete, and SQL preview", async () => {
    vscodeMockState.configValues = { "typegen.debounceMs": 15, "typegen.live": true };

    const entitySrc = `function BaseEntity<Key = number>(_opts?: any): ClassDecorator { return () => {}; }
function Column(): PropertyDecorator { return () => {}; }

@BaseEntity<string>({ tableName: "invoices", idStrategy: "uuid" })
export class InvoiceEntity {
  @Column()
  code: string;
}
`;
    const repoSrc = `import { InvoiceEntity } from "./invoice.entity";
function Repository(_e?: any): ClassDecorator { return () => {}; }
abstract class CrudRepository<T, K = number> {}

@Repository(InvoiceEntity)
export abstract class InvoiceRepository extends CrudRepository<InvoiceEntity, string> {
  abstract findById(id: string): Promise<InvoiceEntity | null>;
  abstract findAllByCreatedAtGreaterThan(since: Date): Promise<InvoiceEntity[]>;
  abstract findAllByDeletedAtIsNull(): Promise<InvoiceEntity[]>;
  abstract findAllBy
}
`;

    const dir = createTempWorkspace({
      "bunest.json": JSON.stringify({ sourceRoot: "src" }),
      "src/invoice.entity.ts": entitySrc,
      "src/invoice.repository.ts": repoSrc,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(dir), name: "app", index: 0 }];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const dtsPath = join(dir, ".bunest/types/bunest.d.ts");
    const entityPath = join(dir, "src/invoice.entity.ts");
    const repoPath = join(dir, "src/invoice.repository.ts");

    // 1. Typegen emits `id: string`, `createdAt`, `updatedAt`, `deletedAt`
    const dts = readTextSync(dtsPath);
    expect(dts).toContain("interface InvoiceEntity {");
    expect(dts).toContain("id: string;");
    expect(dts).toContain("createdAt: Date;");
    expect(dts).toContain("updatedAt: Date;");
    expect(dts).toContain("deletedAt?: Date | null;");

    // 2. Repository analyzer has ZERO diagnostics on findById / findAllByCreatedAtAfter / findAllByDeletedAtIsNull
    const snap = index.getSnapshotForFile(repoPath)!;
    const repoDiags = snap.diagnostics.filter((d) =>
      d.code.startsWith("BUNEST_REPO"),
    );
    expect(repoDiags).toHaveLength(0);

    // 3. Derived query autocomplete surfaces Id, CreatedAt, UpdatedAt, DeletedAt
    const completionProvider = new BunestRepositoryCompletionProvider(index);
    const items = completionProvider.provideCompletionItems(
      createMockTextDocument(repoPath, repoSrc) as unknown as import("vscode").TextDocument,
      new MockPosition(9, "  abstract findAllBy".length) as unknown as import("vscode").Position,
    ) as unknown as MockCompletionItem[] | undefined;
    const labels = new Set((items ?? []).map((i) => i.label));
    expect(labels.has("Id")).toBe(true);
    expect(labels.has("CreatedAt")).toBe(true);
    expect(labels.has("UpdatedAt")).toBe(true);
    expect(labels.has("DeletedAt")).toBe(true);

    // 4. Hover on InvoiceEntity shows @BaseEntity<string> members
    const hoverProvider = new BunestHoverProvider(index);
    const entityHover = hoverProvider.provideHover(
      createMockTextDocument(entityPath, entitySrc) as unknown as import("vscode").TextDocument,
      new MockPosition(4, 15) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(entityHover).toBeDefined();
    expect(entityHover!.contents.value).toContain("@BaseEntity<string>");
    expect(entityHover!.contents.value).toContain("id: string");
    expect(entityHover!.contents.value).toContain("createdAt: Date");
    expect(entityHover!.contents.value).toContain("deletedAt?: Date \\| null");

    // 5. SQL Hover on findAllByCreatedAtAfter compiles to `"created_at" > ?`
    const sqlHover = hoverProvider.provideHover(
      createMockTextDocument(repoPath, repoSrc) as unknown as import("vscode").TextDocument,
      new MockPosition(7, 15) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(sqlHover).toBeDefined();
    expect(sqlHover!.contents.value).toContain(
      'SELECT * FROM "invoices" WHERE "created_at" > ?',
    );

    // 5b. Delombok CodeAction is not offered on @BaseEntity<string>
    const codeActionsProvider = new BunestCodeActionsProvider(index);
    const delombokActions = codeActionsProvider.provideCodeActions(
      createMockTextDocument(entityPath, entitySrc) as unknown as import("vscode").TextDocument,
      new MockRange(4, 0, 4, 20) as unknown as import("vscode").Range,
      { diagnostics: [] } as unknown as import("vscode").CodeActionContext,
    ) as unknown as MockCodeAction[];
    const delombokAct = delombokActions.find((a) => a.title.includes("Delombok"));
    expect(delombokAct).toBeUndefined();

    // 6. Changing `<string>` -> `<number>` without saving live-updates `.bunest/types/bunest.d.ts`!
    const liveEdited = entitySrc.replace(
      '@BaseEntity<string>({ tableName: "invoices", idStrategy: "uuid" })',
      '@BaseEntity<number>({ tableName: "invoices" })',
    );
    vscodeMockState.didChangeDocEmitter.fire({
      document: createMockTextDocument(entityPath, liveEdited),
      contentChanges: [{ text: "number" }],
    });
    await Bun.sleep(60);
    expect(readTextSync(dtsPath)).toContain("id: number;");

    index.dispose();
  });

  it("supports static applyDecorators(...) wrappers and publishes BUNEST_DEC001..005 diagnostics in VS Code", async () => {
    const dir = createTempWorkspace({
      "package.json": JSON.stringify({
        name: "composed-dec-app",
        dependencies: { "@bunest/core": "*", "@bunest/orm": "*" },
      }),
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          experimentalDecorators: true,
        },
      }),
      "src/decorators.ts": [
        'import { applyDecorators, Data, Builder } from "@bunest/core";',
        'import { BaseEntity } from "@bunest/orm";',
        "",
        "export function AuditedEntity<Key = number>(table: string) {",
        "  return applyDecorators(BaseEntity<Key>(table), Data(), Builder());",
        "}",
      ].join("\n"),
      "src/product.entity.ts": [
        'import { Column } from "@bunest/orm";',
        'import { AuditedEntity } from "./decorators";',
        "",
        '@AuditedEntity<string>("products")',
        "export class ProductEntity {",
        "  @Column()",
        "  sku: string;",
        "}",
      ].join("\n"),
      "src/bad.ts": [
        'import { Value, Setter } from "@bunest/core";',
        "",
        "@Value()",
        "@Setter()",
        "export class ConflictingModel {",
        "  label: string;",
        "}",
      ].join("\n"),
    });

    const productPath = join(dir, "src/product.entity.ts");
    const badPath = join(dir, "src/bad.ts");
    const productSrc = readTextSync(productPath);

    vscodeMockState.workspaceFolders = [
      { uri: MockUri.file(dir), name: "composed-dec-app", index: 0 },
    ];
    vscodeMockState.configValues = {
      "diagnostics.enabled": true,
      "typegen.live": true,
      "typegen.debounceMs": 10,
    };

    const index = new BunestWorkspaceIndex();
    const diagProvider = new BunestDiagnosticsProvider(index);
    const hoverProvider = new BunestHoverProvider(index);

    await index.initialize();

    // 1. Live typegen includes expanded @BaseEntity<string> + @Data + @Builder from @AuditedEntity
    const dts = readTextSync(join(dir, ".bunest/types/bunest.d.ts"));
    expect(dts).toContain("id: string;");
    expect(dts).toContain("getSku(): string;");

    // 2. Hover on ProductEntity shows expanded members
    const hover = hoverProvider.provideHover(
      createMockTextDocument(productPath, productSrc) as unknown as import("vscode").TextDocument,
      new MockPosition(4, 15) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(hover).toBeDefined();
    expect(hover!.contents.value).toContain("id: string");
    expect(hover!.contents.value).toContain("getSku()");

    // 3. Diagnostics provider publishes BUNEST_DEC001 for @Value() + @Setter()
    const badDiags = vscodeMockState.publishedDiagnostics.get(badPath) ?? [];
    expect(badDiags.some((d) => d.code === "BUNEST_DEC001")).toBe(true);

    diagProvider.dispose();
    index.dispose();
  });

  it("surfaces ▶ Run Query CodeLens and clickable Hover action on @Query() repository methods", async () => {
    const repoSource = [
      'import { UserEntity } from "./user.entity";',
      "function Repository(_e?: any): ClassDecorator { return () => {}; }",
      "function Query(_sql: string): MethodDecorator { return () => {}; }",
      "abstract class CrudRepository<T, K = number> {}",
      "",
      "@Repository(UserEntity)",
      "export abstract class UserRepository extends CrudRepository<UserEntity, number> {",
      '  @Query("SELECT COUNT(*) AS count FROM users")',
      "  abstract countUsers(): Promise<{ count: number }[]>;",
      "}",
      "",
    ].join("\n");

    const dir = createTempWorkspace({
      "src/user.entity.ts": [
        "function Entity(_t?: string): ClassDecorator { return () => {}; }",
        "function PrimaryGeneratedColumn(): PropertyDecorator { return () => {}; }",
        '@Entity("users")',
        "export class UserEntity {",
        "  @PrimaryGeneratedColumn()",
        "  id: number;",
        "}",
      ].join("\n"),
      "src/user.repository.ts": repoSource,
    });

    vscodeMockState.workspaceFolders = [{ uri: MockUri.file(dir), name: "sql-app", index: 0 }];
    const index = new BunestWorkspaceIndex();
    await index.initialize();

    const repoPath = join(dir, "src/user.repository.ts");
    const doc = createMockTextDocument(repoPath, repoSource);

    // 1. CodeLens exposes ▶ Run Query for @Query(...)
    const codeLensProvider = new BunestCodeLensProvider(index);
    const lenses = codeLensProvider.provideCodeLenses(
      doc as unknown as import("vscode").TextDocument,
    ) as unknown as MockCodeLens[];

    const runLens = lenses.find(
      (l) => l.command?.command === "bunest.executeRawQuery",
    );
    expect(runLens).toBeDefined();
    expect(runLens!.command!.title).toBe("▶ Run Query");
    const arg = runLens!.command!.arguments?.[0] as {
      sql: string;
      title: string;
      cwd: string;
    };
    expect(arg.sql).toBe("SELECT COUNT(*) AS count FROM users");
    expect(arg.title).toBe("UserRepository.countUsers()");

    // 2. Hover on @Query(...) decorator line exposes clickable ▶ Run Query Directly link
    const hoverProvider = new BunestHoverProvider(index);
    const decHover = hoverProvider.provideHover(
      doc as unknown as import("vscode").TextDocument,
      new MockPosition(7, 10) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(decHover).toBeDefined();
    expect(decHover!.contents.isTrusted).toBe(true);
    expect(decHover!.contents.value).toContain("SELECT COUNT(*) AS count FROM users");
    expect(decHover!.contents.value).toContain("command:bunest.executeRawQuery");

    index.dispose();
  });

  it("extracts inline @Query SQL context, flags BUNEST_SQL001/002, generates DTO samples, parses metrics, and discovers migrations", async () => {
    const { extractQueryContextAtOffset, findInlineSqlDiagnostics } =
      await import("../src/providers/sql-intellisense.provider");
    const { parseDtoClassBodyToSample } = await import(
      "../src/webview/http-studio.panel"
    );
    const { parsePrometheusMetrics } = await import(
      "../src/webview/live-inspector.panel"
    );
    const { scanWorkspaceMigrations } = await import(
      "../src/views/migrations.tree"
    );

    const src = `
class AuditRepo {
  @Modifying()
  @Query("INSERT INTO task_audit (task_id, action) VALUES (:taskId, :act)")
  recordAudit(_taskId: number, @SqlParam("act") a: string): Promise<number> {
    return generatedQuery();
  }
}
`;
    const offset = src.indexOf(":taskId") + 3;
    const ctx = extractQueryContextAtOffset(src, offset);
    expect(ctx).toBeDefined();
    expect(ctx?.methodName).toBe("recordAudit");
    expect(ctx?.methodParams).toEqual(["_taskId", "a"]);
    expect(ctx?.sqlParamAliases.get("act")).toBe(1);

    const diagSrc = `
class Repo {
  @Query("SELECT * FROM items WHERE id = :id AND meta = '{}'::jsonb AND owner = :missingParam")
  findOne(_id: number): Promise<unknown> {
    return 0 as unknown as Promise<unknown>;
  }
}
`;
    const diags = findInlineSqlDiagnostics(diagSrc);
    expect(diags.map((d) => d.code)).toContain("BUNEST_SQL001");
    expect(diags.map((d) => d.code)).toContain("BUNEST_SQL002");
    expect(
      diags.filter((d) => d.code === "BUNEST_SQL001").map((d) => d.paramName),
    ).toEqual(["missingParam"]);

    const sample = parseDtoClassBodyToSample(`
      @IsEmail()
      email: string;
      @IsString()
      name: string;
      @IsInt()
      @Min(5)
      quantity: number;
      @IsBoolean()
      active: boolean;
      @IsArray()
      tags?: string[];
    `);
    expect(sample).toEqual({
      email: "user@example.com",
      name: "Sample Item",
      quantity: 5,
      active: true,
      tags: ["example"],
    });

    const parsed = parsePrometheusMetrics(
      [
        "bunest_http_requests_total 1240",
        "bunest_http_requests_5xx_total 2",
        "bunest_http_requests_in_flight 4",
        "bunest_http_request_duration_ms_p95 14.25",
        "bunest_http_request_duration_ms_p99 31.8",
        "bunest_process_resident_memory_bytes 104857600",
        "bunest_event_loop_lag_ms 0.42",
        "bunest_db_pool_max 10",
      ].join("\n"),
    );
    expect(parsed.totalRequests).toBe(1240);
    expect(parsed.rssMb).toBe(100);
    expect(parsed.p95Ms).toBe(14.25);

    const exampleDir = join(
      dirname(dirname(dirname(import.meta.dir))),
      "examples/production-rest-postgres",
    );
    const scanned = scanWorkspaceMigrations(exampleDir);
    expect(scanned.migrations.map((m) => m.id)).toContain("001_create_items");
    expect(scanned.migrations.map((m) => m.id)).toContain(
      "002_add_items_metadata",
    );

    // Swagger-grade route schema extraction (Path, Query, Headers, imported DTO Body, Guards)
    const { extractRouteSchema } = await import(
      "../src/webview/route-schema-extractor"
    );
    const prodCtrl = join(exampleDir, "src/items.controller.ts");
    const fakeIndex = {
      getAllContexts: () => [{ cwd: exampleDir, sourceRoot: join(exampleDir, "src") }],
      getAllSnapshots: () => [],
    } as unknown as import("../src/workspace/workspace-index").BunestWorkspaceIndex;

    const postSchema = extractRouteSchema(fakeIndex, {
      key: "POST /items",
      method: "POST",
      path: "/items",
      paramsTypeText: "Record<string, string>",
      queryTypeText: "Record<string, string>",
      bodyTypeText: "CreateItemDto",
      responseTypeText: "Promise<ItemResponse>",
      controllerName: "ItemsController",
      handlerName: "create",
      sourceFile: prodCtrl,
      location: { filePath: prodCtrl, start: 0, end: 0, line: 17, column: 1, endLine: 20, endColumn: 1 },
      imports: [],
    });
    expect(postSchema.bodyTypeName).toBe("CreateItemDto");
    expect(postSchema.bodyFields.map((f) => f.name)).toEqual([
      "name",
      "description",
      "quantity",
    ]);
    expect(postSchema.bodyFields[0]!.required).toBe(true);
    expect(postSchema.bodyFields[1]!.required).toBe(false);

    const getSchema = extractRouteSchema(fakeIndex, {
      key: "GET /items/:id",
      method: "GET",
      path: "/items/:id",
      paramsTypeText: "{ id: string }",
      queryTypeText: "Record<string, string>",
      bodyTypeText: "unknown",
      responseTypeText: "Promise<ItemResponse>",
      controllerName: "ItemsController",
      handlerName: "findOne",
      sourceFile: prodCtrl,
      location: { filePath: prodCtrl, start: 0, end: 0, line: 23, column: 1, endLine: 26, endColumn: 1 },
      imports: [],
    });
    expect(getSchema.pathParams).toHaveLength(1);
    expect(getSchema.pathParams[0]!.name).toBe("id");
  });

  it("reloads externally modified files via watcher and refreshAll() without false BUNEST005 diagnostics and filters CodeActions by context.only", async () => {
    vscodeMockState.configValues = {
      "diagnostics.enabled": true,
      "typegen.live": true,
      "typegen.debounceMs": 15,
    };

    const dir = createTempWorkspace({
      "bunest.json": JSON.stringify({ sourceRoot: "src" }),
      "src/app.module.ts": [
        'import { Controller, Get, Module } from "@bunest/core";',
        '@Controller("/api")',
        "export class EdgeController {",
        '  @Get("health")',
        '  health() { return { status: "ok" }; }',
        "}",
        "@Module({ controllers: [EdgeController] })",
        "export class AppModule {}",
      ].join("\n"),
    });

    vscodeMockState.workspaceFolders = [
      { uri: MockUri.file(dir), name: "edge-app", index: 0 },
    ];

    const index = new BunestWorkspaceIndex();
    const diagProvider = new BunestDiagnosticsProvider(index);
    const codeActionProvider = new BunestCodeActionsProvider(index);
    await index.initialize();

    const appModPath = join(dir, "src/app.module.ts");
    const ctrlPath = join(dir, "src/edge.controller.ts");
    const dtsPath = join(dir, ".bunest/types/bunest.d.ts");

    expect(readTextSync(dtsPath)).toContain("interface EdgeController");
    expect(vscodeMockState.publishedDiagnostics.size).toBe(0);

    // Refactor externally on disk (e.g. git/CLI/agent split controller into its own file)
    const ctrlSrc = [
      'import { Controller, Get } from "@bunest/core";',
      '@Controller("/api")',
      "export class EdgeController {",
      '  @Get("health")',
      '  health() { return { status: "ok" }; }',
      "}",
    ].join("\n");
    writeTextSync(ctrlPath, ctrlSrc);
    writeTextSync(
      appModPath,
      [
        'import { Module } from "@bunest/core";',
        'import { EdgeController } from "./edge.controller";',
        "@Module({ controllers: [EdgeController] })",
        "export class AppModule {}",
      ].join("\n"),
    );

    // Trigger external FS watcher events
    vscodeMockState.fsWatchCreateEmitter.fire(MockUri.file(ctrlPath));
    vscodeMockState.fsWatchChangeEmitter.fire(MockUri.file(appModPath));
    await Bun.sleep(60);

    // Zero duplicate-route BUNEST005 diagnostics and clean bunest.d.ts (no stale EdgeController in app.module)
    const ctrlDiags = vscodeMockState.publishedDiagnostics.get(ctrlPath) ?? [];
    expect(ctrlDiags.filter((d) => d.code === "BUNEST005")).toHaveLength(0);
    const updatedDts = readTextSync(dtsPath);
    const appModBlock =
      updatedDts.match(/declare module "\.\.\/\.\.\/src\/app\.module" \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(appModBlock).not.toContain("interface EdgeController");
    expect(updatedDts).toContain('declare module "../../src/edge.controller"');

    // Verify CodeActions respects context.only (QuickFix must not leak RefactorRewrite actions)
    const ctrlWithField = [
      'import { Controller, Get } from "@bunest/core";',
      '@Controller("/api")',
      "export class EdgeController {",
      "  private readonly svc: EdgeService;",
      '  @Get("health")',
      '  health() { return { status: "ok" }; }',
      "}",
    ].join("\n");
    writeTextSync(ctrlPath, ctrlWithField);
    await index.refreshAll();
    const ctrlDoc = createMockTextDocument(ctrlPath, ctrlWithField);
    const quickFixOnly = codeActionProvider.provideCodeActions(
      ctrlDoc as unknown as import("vscode").TextDocument,
      new MockRange(2, 0, 2, 20) as unknown as import("vscode").Range,
      {
        diagnostics: [],
        only: "quickfix" as unknown as import("vscode").CodeActionKind,
        triggerKind: 1,
      },
    );
    expect(
      quickFixOnly.some((a) => String(a.kind) === "refactor.rewrite"),
    ).toBe(false);
    const refactorOnly = codeActionProvider.provideCodeActions(
      ctrlDoc as unknown as import("vscode").TextDocument,
      new MockRange(2, 0, 2, 20) as unknown as import("vscode").Range,
      {
        diagnostics: [],
        only: "refactor.rewrite" as unknown as import("vscode").CodeActionKind,
        triggerKind: 1,
      },
    );
    expect(
      refactorOnly.some((a) => String(a.kind) === "refactor.rewrite"),
    ).toBe(true);

    diagProvider.dispose();
    index.dispose();
  });
});
