import type { ProjectPreset, ServerlessBuildPreset } from "../types";
import type { PlannedFile } from "../utils/fs-writer";

export interface ProjectTemplateOptions {
  readonly strict?: boolean;
  readonly spec?: boolean;
  readonly specFileSuffix?: string;
  readonly minimal?: boolean;
  readonly preset?: ProjectPreset;
  readonly platform?: ServerlessBuildPreset;
}

/**
 * Generates the complete set of files for `bunest new <project-name>`.
 * Matches Bun 1.4.5 empirically verified `tsconfig.json` and `verbatimModuleSyntax: true` rules.
 */
export function buildProjectTemplateFiles(
  projectName: string,
  options: ProjectTemplateOptions = {},
): PlannedFile[] {
  const strict = options.strict ?? true;
  const spec = options.spec ?? true;
  const specSuffix =
    (options.specFileSuffix ?? "spec").replace(/^\.+/, "") || "spec";
  const minimal = options.minimal ?? false;
  const preset: ProjectPreset = options.preset ?? "default";
  const platform: ServerlessBuildPreset = options.platform ?? "cloudflare";

  if (preset === "serverless") {
    return buildServerlessProjectTemplateFiles(projectName, {
      strict,
      spec,
      specSuffix,
      platform,
    });
  }

  const packageJson = {
    name: projectName,
    version: "0.1.0",
    private: true,
    type: "module",
    engines: {
      bun: ">=1.4.5",
    },
    scripts: {
      dev: "bunest dev",
      typegen: "bunest typegen",
      build:
        "bun build ./src/main.ts --outdir ./dist --target bun --format esm",
      start: "bun dist/main.js",
      test: "bun test",
      typecheck: "bun check",
      verify: "bunest verify --reporter=agent",
    },
    dependencies: {
      "@bunest/core": "^0.1.0",
      "@bunest/validation": "^0.1.0",
    },
    devDependencies: {
      "@bunest/cli": "^0.1.0",
      "@bunest/testing": "^0.1.0",
      "@types/bun": "latest",
      typescript: "^7.0.2",
    },
  };

  const tsconfigJson = {
    compilerOptions: {
      lib: ["ESNext"],
      target: "ESNext",
      module: "Preserve",
      moduleDetection: "force",
      moduleResolution: "bundler",
      types: ["bun"],
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      verbatimModuleSyntax: true,
      strict,
      strictPropertyInitialization: false,
      skipLibCheck: true,
      noEmit: true,
      noFallthroughCasesInSwitch: true,
      noUncheckedIndexedAccess: strict,
      noImplicitOverride: strict,
    },
    include: ["src/**/*.ts", "test/**/*.ts", ".bunest/types/**/*.d.ts"],
    exclude: ["node_modules", "dist"],
  };

  const mainTs =
    preset === "rest-sqlite"
      ? `import { BunestFactory, ValidationPipe } from "@bunest/core";
import { AppModule } from "./app.module";

function isPortInUseError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (code === "EADDRINUSE") return true;
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  return (
    message.includes("EADDRINUSE") ||
    lower.includes("address already in use") ||
    (lower.includes("port") && lower.includes("in use"))
  );
}

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  const pinnedPort = Bun.env.PORT !== undefined && Bun.env.PORT.trim() !== "";
  const preferredPort = pinnedPort ? Number(Bun.env.PORT) : 3000;
  const maxAttempts = pinnedPort ? 1 : 20;

  let info: Awaited<ReturnType<typeof app.listen>> | undefined;
  let lastErr: unknown;
  for (let offset = 0; offset < maxAttempts; offset++) {
    const candidate = preferredPort + offset;
    try {
      info = await app.listen(candidate);
      if (offset > 0) {
        console.log(
          \`Port \${preferredPort} is in use; fell back to port \${candidate}.\`,
        );
      }
      break;
    } catch (err) {
      lastErr = err;
      if (!isPortInUseError(err) || offset === maxAttempts - 1) {
        throw err;
      }
    }
  }

  if (!info) {
    throw lastErr ?? new Error("Failed to bind Bunest HTTP server port.");
  }

  console.log(\`Bunest server listening at \${info.url}\`);
}

await bootstrap();
`
      : `import { BunestFactory, ValidationPipe } from "@bunest/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe());
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(\`Bunest server listening at \${info.url}\`);
}

await bootstrap();
`;

  const appServiceTs = `import { Injectable } from "@bunest/core";

@Injectable()
export class AppService {
  getHello(): { message: string } {
    return { message: "Hello from ${projectName}!" };
  }

  getHealth(): { status: "ok"; runtime: string } {
    return { status: "ok", runtime: \`Bun \${Bun.version}\` };
  }
}
`;

  const appControllerTs = `import { Controller, Get } from "@bunest/core";
import { AppService } from "./app.service";

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): { message: string } {
    return this.appService.getHello();
  }

  @Get("health")
  getHealth(): { status: "ok"; runtime: string } {
    return this.appService.getHealth();
  }
}
`;

  const appModuleTs =
    preset === "rest-sqlite"
      ? `import { Module } from "@bunest/core";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { DatabaseModule } from "./database/database.module";

@Module({
  imports: [DatabaseModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
`
      : `import { Module } from "@bunest/core";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";

@Module({
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
`;

  const sqliteSeedTs = `import type { Database } from "bun:sqlite";

export interface SampleItemRow {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly created_at: string;
}

export function seedSqliteDatabase(db: Database): void {
  db.exec(\`
    CREATE TABLE IF NOT EXISTS sample_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  \`);

  const insert = db.query(
    "INSERT OR IGNORE INTO sample_items (name, description) VALUES (?1, ?2)",
  );
  insert.run("Starter Item", "Seeded by Bunest rest-sqlite preset");
  insert.run("Second Item", "Stored in project-local SQLite database");
}
`;

  const sqliteServiceTs = `import { Database } from "bun:sqlite";
import {
  Injectable,
  dirname,
  ensureDir,
  join,
  resolve,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@bunest/core";
import { seedSqliteDatabase } from "./seed";

export function resolveSqliteDatabasePath(): string {
  const configured = Bun.env.DATABASE_PATH?.trim();
  if (configured) {
    return configured === ":memory:" ? ":memory:" : resolve(configured);
  }
  if (Bun.env.NODE_ENV === "test") {
    return ":memory:";
  }
  return join(process.cwd(), ".bunest", "data", "dev.sqlite");
}

@Injectable()
export class SqliteService implements OnModuleInit, OnModuleDestroy {
  private db: Database | undefined;
  private readonly databasePath = resolveSqliteDatabasePath();

  async onModuleInit(): Promise<void> {
    if (this.db) return;
    if (this.databasePath !== ":memory:") {
      await ensureDir(dirname(this.databasePath));
    }
    this.db = new Database(this.databasePath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    seedSqliteDatabase(this.db);
  }

  getDatabase(): Database {
    if (!this.db) {
      if (this.databasePath === ":memory:") {
        this.db = new Database(":memory:", { create: true });
        seedSqliteDatabase(this.db);
      } else {
        throw new Error(
          "SqliteService has not been initialized yet. Ensure DatabaseModule is imported and initialized.",
        );
      }
    }
    return this.db;
  }

  getDatabasePath(): string {
    return this.databasePath;
  }

  onModuleDestroy(): void {
    if (this.db) {
      this.db.close();
      this.db = undefined;
    }
  }
}
`;

  const databaseModuleTs = `import { Global, Module } from "@bunest/core";
import { SqliteService } from "./sqlite.service";

@Global()
@Module({
  providers: [SqliteService],
  exports: [SqliteService],
})
export class DatabaseModule {}
`;

  const appSpecTs = `import { describe, expect, it } from "bun:test";
import { ValidationPipe } from "@bunest/core";
import { Test } from "@bunest/testing";
import { AppModule } from "../src/app.module";

describe("AppModule", () => {
  it("responds to GET / and GET /health", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app = moduleRef.createBunestApplication();
    app.useGlobalPipes(new ValidationPipe());
    const client = moduleRef.createTestClient(app);

    try {
      const helloRes = await client.get("/");
      helloRes.expectStatus(200);
      expect(await helloRes.json()).toEqual({
        message: "Hello from ${projectName}!",
      });

      const healthRes = await client.get("/health");
      healthRes.expectStatus(200);
      expect(
        (await healthRes.json<{ status: string }>()).status,
      ).toBe("ok");
    } finally {
      await moduleRef.close();
    }
  });
});
`;

  const agentsMd = buildProjectAgentsMd(projectName);

  const gitignore = `node_modules/
dist/
.bunest/
/.idea
.vscode
.env
.env.local
*.log
.DS_Store
`;

  const readmeMd = `# ${projectName}

A backend application built with [Bunest](https://github.com/bunest) on native Bun.

## Getting Started

\`\`\`bash
# Run in development watch mode
bun run dev

# Run tests
bun test

# Typecheck
bun run typecheck

# Build production bundle
bun run build
\`\`\`
`;

  if (minimal) {
    const minimalMainTs = `import { BunestFactory, Controller, Get, Module } from "@bunest/core";

@Controller()
class AppController {
  @Get()
  getHello(): { message: string } {
    return { message: "Hello from ${projectName}!" };
  }
}

@Module({
  controllers: [AppController],
})
class AppModule {}

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  const port = Number(Bun.env.PORT ?? 3000);
  await app.listen(port);
}

await bootstrap();
`;
    return [
      {
        relativePath: "package.json",
        content: `${JSON.stringify(packageJson, null, 2)}\n`,
      },
      {
        relativePath: "tsconfig.json",
        content: `${JSON.stringify(tsconfigJson, null, 2)}\n`,
      },
      {
        relativePath: "src/main.ts",
        content: minimalMainTs,
      },
      {
        relativePath: ".gitignore",
        content: gitignore,
      },
    ];
  }

  const files: PlannedFile[] = [
    {
      relativePath: "package.json",
      content: `${JSON.stringify(packageJson, null, 2)}\n`,
    },
    {
      relativePath: "tsconfig.json",
      content: `${JSON.stringify(tsconfigJson, null, 2)}\n`,
    },
    {
      relativePath: "src/main.ts",
      content: mainTs,
    },
    {
      relativePath: "src/app.service.ts",
      content: appServiceTs,
    },
    {
      relativePath: "src/app.controller.ts",
      content: appControllerTs,
    },
    {
      relativePath: "src/app.module.ts",
      content: appModuleTs,
    },
  ];

  if (preset === "rest-sqlite") {
    files.push(
      {
        relativePath: "src/database/seed.ts",
        content: sqliteSeedTs,
      },
      {
        relativePath: "src/database/sqlite.service.ts",
        content: sqliteServiceTs,
      },
      {
        relativePath: "src/database/database.module.ts",
        content: databaseModuleTs,
      },
    );
  }

  if (spec) {
    files.push({
      relativePath: `test/app.${specSuffix}.ts`,
      content: appSpecTs,
    });
  }

  files.push(
    {
      relativePath: ".gitignore",
      content: gitignore,
    },
    {
      relativePath: "README.md",
      content: readmeMd,
    },
    {
      relativePath: "AGENTS.md",
      content: agentsMd,
    },
  );

  return files;
}

const SERVERLESS_ENTRY_PATHS: Readonly<Record<ServerlessBuildPreset, string>> = {
  cloudflare: "src/worker.ts",
  "aws-lambda": "src/handler.ts",
  vercel: "src/handler.ts",
  "deno-deploy": "src/main.ts",
  container: "src/main.ts",
};

const SERVERLESS_DEV_SCRIPTS: Readonly<Record<ServerlessBuildPreset, string>> = {
  cloudflare: "bunx wrangler dev",
  vercel: "bunx vercel dev",
  "aws-lambda": "bunest dev",
  "deno-deploy": "bunest dev",
  container: "bunest dev",
};

function buildServerlessTestTemplate(
  projectName: string,
  platform: ServerlessBuildPreset,
  entryRel: string,
): string {
  switch (platform) {
    case "aws-lambda":
      return `import { describe, expect, it } from "bun:test";
import { handler } from "../src/handler";

describe("${projectName} (aws-lambda)", () => {
  it("handles API Gateway HTTP API v2 GET /health", async () => {
    const res = (await handler(
      {
        version: "2.0",
        rawPath: "/health",
        requestContext: { http: { method: "GET", path: "/health" } },
        headers: {},
      },
      { awsRequestId: "test-req-1" },
    )) as { statusCode: number; body: string };

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: "ok", platform: "aws-lambda" });
  });
});
`;
    case "container":
      return `import { describe, expect, it } from "bun:test";
import { createServerlessHandler } from "@bunest/core/serverless";
import { AppModule } from "../src/app.module";

describe("${projectName} (container)", () => {
  it("serves GET /health via Web Fetch handler", async () => {
    const fetchHandler = createServerlessHandler(AppModule);
    const res = await fetchHandler(new Request("http://localhost/health"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", platform: "container" });
  });
});
`;
    default:
      return `import { describe, expect, it } from "bun:test";
import entry from "../${entryRel.replace(/\.ts$/, "")}";

describe("${projectName} (${platform})", () => {
  it("serves GET / and GET /health", async () => {
    const res = await entry.fetch(
      new Request("https://example.com/health"),
      { APP_NAME: "${projectName}" },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", platform: "${platform}" });
  });
});
`;
  }
}

function buildServerlessProjectTemplateFiles(
  projectName: string,
  opts: {
    readonly strict: boolean;
    readonly spec: boolean;
    readonly specSuffix: string;
    readonly platform: ServerlessBuildPreset;
  },
): PlannedFile[] {
  const { strict, spec, specSuffix, platform } = opts;
  const entryRel = SERVERLESS_ENTRY_PATHS[platform];

  const packageJson = {
    name: projectName,
    version: "0.1.0",
    private: true,
    type: "module",
    engines: {
      bun: ">=1.4.5",
    },
    scripts: {
      dev: SERVERLESS_DEV_SCRIPTS[platform],
      build: `bunest build --preset ${platform}`,
      deploy: `bunest deploy --target ${platform}`,
      test: "bun test",
      typecheck: "bun check",
      verify: "bunest verify --reporter=agent",
    },
    dependencies: {
      "@bunest/core": "^0.1.0",
      "@bunest/validation": "^0.1.0",
    },
    devDependencies: {
      "@bunest/cli": "^0.1.0",
      "@bunest/testing": "^0.1.0",
      "@types/bun": "latest",
      typescript: "^7.0.2",
    },
  };

  const tsconfigJson = {
    compilerOptions: {
      lib: ["ESNext"],
      target: "ESNext",
      module: "Preserve",
      moduleDetection: "force",
      moduleResolution: "bundler",
      types: ["bun"],
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      verbatimModuleSyntax: true,
      strict,
      strictPropertyInitialization: false,
      skipLibCheck: true,
      noEmit: true,
      noFallthroughCasesInSwitch: true,
      noUncheckedIndexedAccess: strict,
      noImplicitOverride: strict,
    },
    include: ["src/**/*.ts", "test/**/*.ts", ".bunest/types/**/*.d.ts"],
    exclude: ["node_modules", "dist", ".vercel"],
  };

  const appServiceTs = `import { Injectable } from "@bunest/core";

@Injectable()
export class AppService {
  getHello(appName?: string): { message: string; platform: string } {
    return {
      message: \`Hello from \${appName ?? "${projectName}"}!\`,
      platform: "${platform}",
    };
  }

  getHealth(): { status: "ok"; platform: string } {
    return { status: "ok", platform: "${platform}" };
  }
}
`;

  const appControllerTs = `import { Controller, Get } from "@bunest/core";
import { ServerlessEnv } from "@bunest/core/serverless";
import { AppService } from "./app.service";

@Controller("/", { tag: "root" })
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get({ summary: "Service greeting" })
  getHello(@ServerlessEnv("APP_NAME") appName?: string) {
    return this.appService.getHello(appName);
  }

  @Get("health", { summary: "Health probe" })
  getHealth() {
    return this.appService.getHealth();
  }
}
`;

  const appModuleTs = `import { Module } from "@bunest/core";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";

@Module({
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
`;

  let entryContent: string;
  const extraFiles: PlannedFile[] = [];

  if (platform === "cloudflare") {
    entryContent = `import { createCloudflareHandler } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export default createCloudflareHandler(AppModule);
`;
    extraFiles.push({
      relativePath: "wrangler.toml",
      content: `name = "${projectName}"\nmain = "dist/worker.js"\ncompatibility_date = "2026-01-01"\ncompatibility_flags = ["nodejs_compat"]\n`,
    });
  } else if (platform === "aws-lambda") {
    entryContent = `import {
  createLambdaHandler,
  startLambdaRuntime,
} from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export const handler = createLambdaHandler(AppModule);

if (Bun.env.AWS_LAMBDA_RUNTIME_API) {
  await startLambdaRuntime(handler);
}
`;
    extraFiles.push({
      relativePath: "template.yaml",
      content: `AWSTemplateFormatVersion: '2010-09-09'\nTransform: AWS::Serverless-2016-10-31\nResources:\n  ApiFunction:\n    Type: AWS::Serverless::Function\n    Properties:\n      CodeUri: dist/lambda\n      Handler: index.handler\n      Runtime: provided.al2023\n      Architectures:\n        - arm64\n      FunctionUrlConfig:\n        AuthType: NONE\n`,
    });
  } else if (platform === "vercel") {
    entryContent = `import { createVercelHandler } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

const vercel = createVercelHandler(AppModule);

export const GET = vercel.GET;
export const POST = vercel.POST;
export const PUT = vercel.PUT;
export const PATCH = vercel.PATCH;
export const DELETE = vercel.DELETE;
export default vercel;
`;
    extraFiles.push({
      relativePath: "vercel.json",
      content: `${JSON.stringify({ bunVersion: "1.x" }, null, 2)}\n`,
    });
  } else if (platform === "deno-deploy") {
    entryContent = `import { createEdgeHandler } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export default createEdgeHandler(AppModule);
`;
  } else {
    entryContent = `import { startServerlessContainer } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

await startServerlessContainer(AppModule);
`;
  }

  const testContent = buildServerlessTestTemplate(projectName, platform, entryRel);

  const files: PlannedFile[] = [
    {
      relativePath: "package.json",
      content: `${JSON.stringify(packageJson, null, 2)}\n`,
    },
    {
      relativePath: "tsconfig.json",
      content: `${JSON.stringify(tsconfigJson, null, 2)}\n`,
    },
    {
      relativePath: "src/app.service.ts",
      content: appServiceTs,
    },
    {
      relativePath: "src/app.controller.ts",
      content: appControllerTs,
    },
    {
      relativePath: "src/app.module.ts",
      content: appModuleTs,
    },
    {
      relativePath: entryRel,
      content: entryContent,
    },
    ...extraFiles,
  ];

  if (spec) {
    files.push({
      relativePath: `test/app.${specSuffix}.ts`,
      content: testContent,
    });
  }

  files.push(
    {
      relativePath: ".gitignore",
      content: `node_modules/\ndist/\n.bunest/\n.vercel/\n.wrangler/\n.env\n.env.local\n`,
    },
    {
      relativePath: "README.md",
      content: `# ${projectName}\n\nServerless Bunest application targeting **${platform}**.\n\n\`\`\`bash\nbun test\nbun run build\nbun run deploy\n\`\`\`\n`,
    },
    {
      relativePath: "AGENTS.md",
      content: buildProjectAgentsMd(projectName, { entryRel, platform }),
    },
  );

  return files;
}

function buildProjectAgentsMd(
  projectName: string,
  serverless?: {
    readonly entryRel: string;
    readonly platform: ServerlessBuildPreset;
  },
): string {
  const layoutLine = serverless
    ? `- \`${serverless.entryRel}\` serverless entrypoint (**${serverless.platform}**) · \`src/app.module.ts\` root module · \`src/app.controller.ts\` · \`src/app.service.ts\` · one class per file, one folder per feature (\`<feature>.module.ts\`, \`<feature>.controller.ts\`, \`<feature>.service.ts\`, \`dto/\`).`
    : `- \`src/main.ts\` bootstrap · \`src/app.module.ts\` root module · one class per file, one folder per feature (\`<feature>.module.ts\`,\n  \`<feature>.controller.ts\`, \`<feature>.service.ts\`, \`dto/\`).`;

  return `# AGENTS.md — ${projectName}

Instructions for AI coding agents working in this Bunest app (Bun-native, NestJS-style).

## Verify after every change

\`\`\`bash
bun run verify          # = bunest verify --reporter=agent (typecheck + bunest check + tests)
\`\`\`

Fix the first failing step, re-run, repeat until \`VERIFY PASS\`. Auto-fixable diagnostics: \`bunest check --fix\`.

## Rules

- Runtime is **Bun >= 1.4.5** only. Never import \`node:*\`, Express, Fastify, RxJS or \`reflect-metadata\`.
- Import framework APIs from \`@bunest/*\` only: \`BunestFactory\`, \`Module\`, \`Controller\`, \`Injectable\`, … from \`@bunest/core\`;
  DTO decorators (\`@Prop\`) from \`@bunest/validation\` and validators from \`@bunest/validation/validator\` (not \`class-validator\`).
- **Never use \`!:\` (definite assignment assertion) on class properties** (entities, DTOs, repositories, GraphQL types, etc.).
  \`"strictPropertyInitialization": false\` is enabled in \`tsconfig.json\` — always declare properties cleanly (e.g. \`id: number;\`, \`title: string;\`).
- **Value-import** services, controllers, DTOs and entities (never \`import type\`) — DI reads runtime metadata.
  Use \`import type\` only for interfaces and type aliases.
- Interfaces/unions/generics are erased at runtime: inject them with \`@Inject(TOKEN)\`.
- Interceptors return \`Promise<T>\` (\`await next.handle()\`), not Observables.
- **Unified \`@Controller\` & HTTP route decorators** (\`@bunest/core\`): prefer inline options over stacking \`@ApiTags\`, \`@ApiOperation\`, \`@HttpCode\`, \`@Header\`, \`@Version\`, or \`@UseGuards\` (stacked NestJS decorators remain 100% supported and take precedence when present):
  \`\`\`ts
  @Controller("/todos", { tag: "todos" })
  export class TodosController {
    @Get({ summary: "List all todos" })
    list(): Promise<Todo[]> {
      return this.todosService.findAll();
    }

    @Delete(":id", { summary: "Delete a todo", status: HttpStatus.NO_CONTENT })
    remove(@Param("id", ParseIntPipe) id: number): Promise<void> {
      return this.todosService.remove(id);
    }
  }
  \`\`\`
- **Single-decorator DTOs** (\`@bunest/validation\`): prefer \`@Prop({ ... })\` over stacking \`@ApiProperty\` + \`@IsOptional\` + \`@IsString\` + \`@MinLength\` on DTO fields:
  \`\`\`ts
  export class UpdateTodoDto {
    @Prop({ optional: true, minLength: 2, example: "Ship v1" })
    title?: string;
  }
  \`\`\`
- **Canonical \`@bunest/orm\` \`@Query(...)\` syntax**: declare custom SQL queries as property fields on \`@Repository(...)\` abstract classes (NO \`!:\`, NO dummy method bodies):
  \`\`\`ts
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
  \`\`\`
- Prefer the generators over hand-writing boilerplate:
  \`bunest g resource <name>\`, \`bunest g service <name>\`, \`bunest g controller <name>\` (add \`--dry-run\` to preview).

## Layout

${layoutLine}
- Tests live in \`test/\` and use \`Test.createTestingModule(...)\` + \`moduleRef.createTestClient(app)\` from \`@bunest/testing\`.

## Errors

Bootstrap errors carry a stable code (\`err.code\`, e.g. \`BUNEST_E001\` unknown dependency, \`BUNEST_E002\` circular dependency).
\`toBunestErrorReport(err)\` from \`@bunest/core\` returns the ordered fixes and docs link.
`;
}
