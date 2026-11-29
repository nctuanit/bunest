import type { ResourceTransportType, SchematicType } from "../types";
import type { PlannedFile } from "../utils/fs-writer";
import { toKebabCase, toPascalCase, type ParsedSchematicName } from "../utils/naming";
import { buildProjectTemplateFiles } from "./project.templates";

export const SCHEMATIC_ALIASES: Readonly<Record<string, SchematicType>> = {
  application: "application",
  class: "class",
  cl: "class",
  configuration: "configuration",
  config: "configuration",
  controller: "controller",
  co: "controller",
  cron: "cron",
  cr: "cron",
  decorator: "decorator",
  d: "decorator",
  dto: "dto",
  endpoint: "endpoint",
  ep: "endpoint",
  filter: "filter",
  f: "filter",
  gateway: "gateway",
  ga: "gateway",
  guard: "guard",
  gu: "guard",
  interceptor: "interceptor",
  itc: "interceptor",
  in: "interceptor",
  interface: "interface",
  itf: "interface",
  library: "library",
  lib: "library",
  middleware: "middleware",
  mi: "middleware",
  module: "module",
  mo: "module",
  pipe: "pipe",
  pi: "pipe",
  provider: "provider",
  pr: "provider",
  resolver: "resolver",
  r: "resolver",
  resource: "resource",
  res: "resource",
  service: "service",
  s: "service",
  "sub-app": "sub-app",
  app: "sub-app",
  worker: "worker",
  w: "worker",
};

export function resolveSchematicType(input: string): SchematicType {
  const normalized = input.trim().toLowerCase();
  const resolved = SCHEMATIC_ALIASES[normalized];
  if (!resolved) {
    const supported = [
      "application",
      "class (cl)",
      "configuration (config)",
      "controller (co)",
      "cron (cr)",
      "decorator (d)",
      "dto",
      "endpoint (ep)",
      "filter (f)",
      "gateway (ga)",
      "guard (gu)",
      "interceptor (itc, in)",
      "interface (itf)",
      "library (lib)",
      "middleware (mi)",
      "module (mo)",
      "pipe (pi)",
      "provider (pr)",
      "resolver (r)",
      "resource (res)",
      "service (s)",
      "sub-app (app)",
      "worker (w)",
    ].join(", ");
    throw new Error(
      `Unknown schematic "${input}". Supported schematics: ${supported}.`,
    );
  }
  return resolved;
}

function joinRel(...parts: readonly string[]): string {
  return parts.filter((part) => part.length > 0).join("/");
}

/**
 * Generates TypeScript source (and optional `bun:test` spec) files for a
 * requested schematic. All templates strictly obey `verbatimModuleSyntax: true`
 * (`import type` for interfaces, value imports for DI/DTO classes).
 */
export interface BuildSchematicOptions {
  readonly flat: boolean;
  readonly spec: boolean;
  readonly specFileSuffix?: string;
  readonly language?: string;
  readonly collection?: string;
  readonly strict?: boolean;
  readonly minimal?: boolean;
  readonly packageName?: string;
  readonly type?: ResourceTransportType;
  readonly crud?: boolean;
  readonly withScenario?: boolean;
  readonly rootDir?: string;
  readonly prefix?: string;
}

function singularizeName(kebab: string): string {
  const leading = /^_+/.exec(kebab)?.[0] ?? "";
  const body = kebab.slice(leading.length);
  let singular = body;
  if (body.endsWith("ies") && body.length > 3) {
    singular = `${body.slice(0, -3)}y`;
  } else if (
    (body.endsWith("ses") ||
      body.endsWith("xes") ||
      body.endsWith("zes") ||
      body.endsWith("ches") ||
      body.endsWith("shes")) &&
    body.length > 3
  ) {
    singular = body.slice(0, -2);
  } else if (body.endsWith("s") && !body.endsWith("ss") && body.length > 1) {
    singular = body.slice(0, -1);
  }
  return `${leading}${singular}`;
}

function normalizeSpecFileSuffix(raw?: string): string {
  const cleaned = (raw ?? "spec").replace(/^\.+/, "");
  if (!cleaned) return "spec";
  return cleaned
    .split(".")
    .map((part) => toKebabCase(part))
    .filter((part) => part.length > 0)
    .join(".") || "spec";
}

export function buildSchematicFiles(
  schematic: SchematicType,
  parsed: ParsedSchematicName,
  options: BuildSchematicOptions,
): PlannedFile[] {
  const { subDir, kebab, pascal, camel } = parsed;
  const { flat, spec } = options;
  const specSuffix = normalizeSpecFileSuffix(options.specFileSuffix);
  const folder = flat ? subDir : joinRel(subDir, kebab);

  const files: PlannedFile[] = [];

  switch (schematic) {
    case "controller": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.controller.ts`),
        content: `import { Controller, Get } from "@bunest/core";

@Controller("/${kebab}")
export class ${pascal}Controller {
  @Get()
  findAll(): { resource: string; items: unknown[] } {
    return { resource: "${kebab}", items: [] };
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.controller.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Controller } from "./${kebab}.controller";

describe("${pascal}Controller", () => {
  it("handles GET /${kebab}", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [${pascal}Controller],
    }).compile();

    const client = moduleRef.createTestClient();
    try {
      const res = await client.get("/${kebab}");
      res.expectStatus(200);
      expect(await res.json()).toEqual({ resource: "${kebab}", items: [] });
    } finally {
      await moduleRef.close();
    }
  });
});
`,
        });
      }
      break;
    }

    case "service": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.service.ts`),
        content: `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal}Service {
  getStatus(): string {
    return "${kebab}:ok";
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.service.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Service } from "./${kebab}.service";

describe("${pascal}Service", () => {
  it("resolves from DI container", async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [${pascal}Service],
    }).compile();

    const service = moduleRef.get(${pascal}Service);
    expect(service.getStatus()).toBe("${kebab}:ok");
    await moduleRef.close();
  });
});
`,
        });
      }
      break;
    }

    case "module": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.module.ts`),
        content: `import { Module } from "@bunest/core";

@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class ${pascal}Module {}
`,
      });
      break;
    }

    case "dto": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.dto.ts`),
        content: `import { Prop } from "@bunest/validation";

export class ${pascal}Dto {
  @Prop({ minLength: 1 })
  name: string;

  @Prop({ optional: true })
  description?: string;
}
`,
      });
      break;
    }

    case "class": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.ts`),
        content: `export class ${pascal} {}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { ${pascal} } from "./${kebab}";

describe("${pascal}", () => {
  it("should be defined", () => {
    expect(new ${pascal}()).toBeDefined();
  });
});
`,
        });
      }
      break;
    }

    case "interface": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.interface.ts`),
        content: `export interface ${pascal} {}
`,
      });
      break;
    }

    case "decorator": {
      const metadataKey = kebab.replace(/^_+/, "") || kebab;
      files.push({
        relativePath: joinRel(folder, `${kebab}.decorator.ts`),
        content: `import { SetMetadata } from "@bunest/core";

export const ${pascal.toUpperCase()}_KEY = "${metadataKey}";

export const ${pascal} = (...args: string[]) =>
  SetMetadata(${pascal.toUpperCase()}_KEY, args);
`,
      });
      break;
    }

    case "provider": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.ts`),
        content: `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal} {}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal} } from "./${kebab}";

describe("${pascal}", () => {
  it("resolves provider from DI container", async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [${pascal}],
    }).compile();

    expect(moduleRef.get(${pascal})).toBeInstanceOf(${pascal});
    await moduleRef.close();
  });
});
`,
        });
      }
      break;
    }

    case "gateway": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.gateway.ts`),
        content: `import {
  SubscribeMessage,
  WebSocketGateway,
} from "@bunest/core/ws";

@WebSocketGateway()
export class ${pascal}Gateway {
  @SubscribeMessage("message")
  handleMessage(_client: unknown, payload: unknown): unknown {
    return payload;
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.gateway.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { ${pascal}Gateway } from "./${kebab}.gateway";

describe("${pascal}Gateway", () => {
  it("echoes incoming message payload", () => {
    const gateway = new ${pascal}Gateway();
    expect(gateway.handleMessage({}, { message: "hello world" })).toEqual({
      message: "hello world",
    });
  });
});
`,
        });
      }
      break;
    }

    case "resolver": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.resolver.ts`),
        content: `import { Query, Resolver } from "@bunest/graphql";

@Resolver()
export class ${pascal}Resolver {
  @Query(() => String)
  ${camel}(): string {
    return "${kebab}:ok";
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.resolver.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { ${pascal}Resolver } from "./${kebab}.resolver";

describe("${pascal}Resolver", () => {
  it("resolves query field", () => {
    const resolver = new ${pascal}Resolver();
    expect(resolver.${camel}()).toBe("${kebab}:ok");
  });
});
`,
        });
      }
      break;
    }

    case "configuration": {
      const configJson: Record<string, unknown> = {
        ...(options.language !== undefined ? { language: options.language } : {}),
        collection: options.collection ?? "@bunest/schematics",
        sourceRoot: "src",
        entryFile: "main",
        compilerOptions: {
          deleteOutDir: true,
          assets: [],
          plugins: [],
        },
        generateOptions: {
          spec: true,
          flat: false,
          specFileSuffix: "spec",
        },
      };
      const configDir = kebab === "bunest" ? subDir : joinRel(subDir, kebab);
      files.push({
        relativePath: joinRel(configDir, "bunest.json"),
        content: `${JSON.stringify(configJson, null, 2)}\n`,
      });
      break;
    }

    case "library": {
      const libRootBase = options.rootDir ?? "libs";
      const libRoot = joinRel(subDir, libRootBase, kebab);
      const libSrc = joinRel(libRoot, "src");
      files.push({
        relativePath: joinRel(libSrc, "index.ts"),
        content: `export { ${pascal}Module } from "./${kebab}.module";
export { ${pascal}Service } from "./${kebab}.service";
`,
      });
      files.push({
        relativePath: joinRel(libSrc, `${kebab}.service.ts`),
        content: `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal}Service {
  getLibraryName(): string {
    return "${kebab}";
  }
}
`,
      });
      files.push({
        relativePath: joinRel(libSrc, `${kebab}.module.ts`),
        content: `import { Module } from "@bunest/core";
import { ${pascal}Service } from "./${kebab}.service";

@Module({
  providers: [${pascal}Service],
  exports: [${pascal}Service],
})
export class ${pascal}Module {}
`,
      });
      files.push({
        relativePath: joinRel(libRoot, "tsconfig.lib.json"),
        content: `${JSON.stringify(
          {
            extends: "../../tsconfig.json",
            compilerOptions: {
              declaration: true,
              outDir: `../../dist/libs/${kebab}`,
            },
            include: ["src/**/*"],
            exclude: ["node_modules", "dist", "test", `**/*${specSuffix}.ts`],
          },
          null,
          2,
        )}\n`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(libSrc, `${kebab}.service.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Service } from "./${kebab}.service";

describe("${pascal}Service", () => {
  it("resolves library service", async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [${pascal}Service],
    }).compile();

    expect(moduleRef.get(${pascal}Service).getLibraryName()).toBe("${kebab}");
    await moduleRef.close();
  });
});
`,
        });
      }
      break;
    }

    case "sub-app": {
      const appRootBase = options.rootDir ?? "apps";
      const appRoot = joinRel(subDir, appRootBase, kebab);
      const appSrc = joinRel(appRoot, "src");
      files.push({
        relativePath: joinRel(appSrc, "main.ts"),
        content: `import { BunestFactory } from "@bunest/core";
import { ${pascal}Module } from "./${kebab}.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(${pascal}Module);
  const port = Number(Bun.env.PORT ?? 3000);
  await app.listen(port);
}

await bootstrap();
`,
      });
      files.push({
        relativePath: joinRel(appSrc, `${kebab}.service.ts`),
        content: `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal}Service {
  getHello(): string {
    return "Hello from ${kebab}!";
  }
}
`,
      });
      files.push({
        relativePath: joinRel(appSrc, `${kebab}.controller.ts`),
        content: `import { Controller, Get } from "@bunest/core";
import { ${pascal}Service } from "./${kebab}.service";

@Controller()
export class ${pascal}Controller {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}

  @Get()
  getHello(): string {
    return this.${camel}Service.getHello();
  }
}
`,
      });
      files.push({
        relativePath: joinRel(appSrc, `${kebab}.module.ts`),
        content: `import { Module } from "@bunest/core";
import { ${pascal}Controller } from "./${kebab}.controller";
import { ${pascal}Service } from "./${kebab}.service";

@Module({
  controllers: [${pascal}Controller],
  providers: [${pascal}Service],
})
export class ${pascal}Module {}
`,
      });
      files.push({
        relativePath: joinRel(appRoot, "tsconfig.app.json"),
        content: `${JSON.stringify(
          {
            extends: "../../tsconfig.json",
            compilerOptions: {
              outDir: `../../dist/apps/${kebab}`,
            },
            include: ["src/**/*"],
            exclude: ["node_modules", "dist", "test", `**/*${specSuffix}.ts`],
          },
          null,
          2,
        )}\n`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(appSrc, `${kebab}.controller.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Module } from "./${kebab}.module";

describe("${pascal}Controller", () => {
  it("responds to GET /", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [${pascal}Module],
    }).compile();

    const client = moduleRef.createTestClient();
    try {
      const res = await client.get("/");
      res.expectStatus(200);
      expect(await res.text()).toBe("Hello from ${kebab}!");
    } finally {
      await moduleRef.close();
    }
  });
});
`,
        });
      }
      break;
    }

    case "application": {
      const appFolder = flat ? subDir : joinRel(subDir, kebab);
      const pkgName = options.packageName ?? kebab;
      const templateFiles = buildProjectTemplateFiles(pkgName, {
        strict: options.strict,
        spec,
        specFileSuffix: specSuffix,
        minimal: options.minimal,
      });
      for (const f of templateFiles) {
        files.push({
          relativePath: joinRel(appFolder, f.relativePath),
          content: f.content,
        });
      }
      break;
    }

    case "guard": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.guard.ts`),
        content: `import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@bunest/core";

@Injectable()
export class ${pascal}Guard implements CanActivate {
  canActivate(_context: ExecutionContext): boolean {
    return true;
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.guard.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { createMockExecutionContext } from "@bunest/testing";
import { ${pascal}Guard } from "./${kebab}.guard";

describe("${pascal}Guard", () => {
  it("allows request by default", () => {
    const guard = new ${pascal}Guard();
    const ctx = createMockExecutionContext();
    expect(guard.canActivate(ctx)).toBe(true);
  });
});
`,
        });
      }
      break;
    }

    case "pipe": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.pipe.ts`),
        content: `import {
  Injectable,
  type ArgumentMetadata,
  type PipeTransform,
} from "@bunest/core";

@Injectable()
export class ${pascal}Pipe<T = unknown> implements PipeTransform<T, T> {
  transform(value: T, _metadata: ArgumentMetadata): T {
    return value;
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.pipe.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { ${pascal}Pipe } from "./${kebab}.pipe";

describe("${pascal}Pipe", () => {
  it("transforms input value", () => {
    const pipe = new ${pascal}Pipe<string>();
    expect(pipe.transform("hello", { type: "body" })).toBe("hello");
  });
});
`,
        });
      }
      break;
    }

    case "interceptor": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.interceptor.ts`),
        content: `import {
  Injectable,
  type BunestInterceptor,
  type CallHandler,
  type ExecutionContext,
} from "@bunest/core";

@Injectable()
export class ${pascal}Interceptor<T = unknown>
  implements BunestInterceptor<T, T>
{
  async intercept(
    _context: ExecutionContext,
    next: CallHandler<T>,
  ): Promise<T> {
    return await next.handle();
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(
            folder,
            `${kebab}.interceptor.${specSuffix}.ts`,
          ),
          content: `import { describe, expect, it } from "bun:test";
import {
  createMockCallHandler,
  createMockExecutionContext,
} from "@bunest/testing";
import { ${pascal}Interceptor } from "./${kebab}.interceptor";

describe("${pascal}Interceptor", () => {
  it("passes through handler result", async () => {
    const interceptor = new ${pascal}Interceptor<string>();
    const ctx = createMockExecutionContext();
    const next = createMockCallHandler("ok");
    expect(await interceptor.intercept(ctx, next)).toBe("ok");
    expect(next.called).toBe(true);
  });
});
`,
        });
      }
      break;
    }

    case "filter": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.filter.ts`),
        content: `import {
  Catch,
  HttpException,
  Injectable,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@bunest/core";

@Catch(HttpException)
@Injectable()
export class ${pascal}Filter implements ExceptionFilter<HttpException> {
  catch(exception: HttpException, host: ArgumentsHost): Response {
    const req = host.switchToHttp().getRequest<Request>();
    const payload = exception.toJSON();
    return Response.json(
      {
        ...payload,
        path: new URL(req.url).pathname,
        timestamp: new Date().toISOString(),
      },
      { status: exception.getStatus(), headers: exception.getHeaders() },
    );
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.filter.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { BadRequestException } from "@bunest/core";
import {
  createMockExecutionContext,
  createMockRequest,
} from "@bunest/testing";
import { ${pascal}Filter } from "./${kebab}.filter";

describe("${pascal}Filter", () => {
  it("formats HttpException responses", async () => {
    const filter = new ${pascal}Filter();
    const host = createMockExecutionContext({
      request: createMockRequest("/${kebab}"),
    });
    const res = filter.catch(new BadRequestException("invalid input"), host);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { path: string; message: string };
    expect(body.path).toBe("/${kebab}");
    expect(body.message).toBe("invalid input");
  });
});
`,
        });
      }
      break;
    }

    case "middleware": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.middleware.ts`),
        content: `import {
  Injectable,
  type BunestMiddleware,
  type NextFunction,
  type ResponseContext,
} from "@bunest/core";

@Injectable()
export class ${pascal}Middleware implements BunestMiddleware {
  async use(
    _req: Request,
    _res: ResponseContext,
    next: NextFunction,
  ): Promise<Response | void> {
    return await next();
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.middleware.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { HttpResponseContext } from "@bunest/core";
import { createMockRequest } from "@bunest/testing";
import { ${pascal}Middleware } from "./${kebab}.middleware";

describe("${pascal}Middleware", () => {
  it("invokes next()", async () => {
    const middleware = new ${pascal}Middleware();
    let called = false;
    await middleware.use(
      createMockRequest("/${kebab}"),
      new HttpResponseContext(),
      () => {
        called = true;
      },
    );
    expect(called).toBe(true);
  });
});
`,
        });
      }
      break;
    }

    case "endpoint": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.dto.ts`),
        content: `import { Prop } from "@bunest/validation";

export class ${pascal}RequestDto {
  @Prop({ minLength: 1 })
  name: string;
}
`,
      });
      files.push({
        relativePath: joinRel(folder, `${kebab}.endpoint.ts`),
        content: `import { Body, Controller, Post } from "@bunest/core";
import { ${pascal}RequestDto } from "./${kebab}.dto";

@Controller("/${kebab}")
export class ${pascal}Endpoint {
  @Post()
  handle(@Body() dto: ${pascal}RequestDto): { ok: true; name: string } {
    return { ok: true, name: dto.name };
  }
}
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.endpoint.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { ValidationPipe } from "@bunest/core";
import { Test } from "@bunest/testing";
import { ${pascal}Endpoint } from "./${kebab}.endpoint";

describe("${pascal}Endpoint", () => {
  it("validates payload and responds 201", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [${pascal}Endpoint],
    }).compile();

    const app = moduleRef.createBunestApplication();
    app.useGlobalPipes(new ValidationPipe());
    const client = moduleRef.createTestClient(app);

    try {
      const res = await client.post("/${kebab}", { json: { name: "Bunest" } });
      res.expectStatus(201);
      expect(await res.json()).toEqual({ ok: true, name: "Bunest" });
    } finally {
      await moduleRef.close();
    }
  });
});
`,
        });
      }
      break;
    }

    case "resource": {
      const resourceType = options.type ?? "rest";
      const crud = options.crud ?? true;
      const dtoDir = flat ? folder : joinRel(folder, "dto");
      const entityDir = flat ? folder : joinRel(folder, "entities");
      const dtoImportPrefix = flat ? "." : "./dto";
      const entityImportPrefix = flat ? "." : "./entities";
      const singularKebab = singularizeName(kebab);
      const singularPascal = toPascalCase(singularKebab) || pascal;

      if (resourceType === "microservice") {
        if (crud) {
          files.push({
            relativePath: joinRel(dtoDir, `create-${singularKebab}.dto.ts`),
            content: `export class Create${singularPascal}Dto {}\n`,
          });
          files.push({
            relativePath: joinRel(dtoDir, `update-${singularKebab}.dto.ts`),
            content: `import { Create${singularPascal}Dto } from "./create-${singularKebab}.dto";\n\nexport class Update${singularPascal}Dto extends Create${singularPascal}Dto {\n  id: number;\n}\n`,
          });
          files.push({
            relativePath: joinRel(entityDir, `${singularKebab}.entity.ts`),
            content: `export class ${singularPascal} {}\n`,
          });
        }
        files.push({
          relativePath: joinRel(folder, `${kebab}.service.ts`),
          content: crud
            ? `import { Injectable } from "@bunest/core";
import { Create${singularPascal}Dto } from "${dtoImportPrefix}/create-${singularKebab}.dto";
import { Update${singularPascal}Dto } from "${dtoImportPrefix}/update-${singularKebab}.dto";

@Injectable()
export class ${pascal}Service {
  create(create${singularPascal}Dto: Create${singularPascal}Dto) {
    return create${singularPascal}Dto;
  }

  findAll() {
    return [];
  }

  findOne(id: number) {
    return { id };
  }

  update(id: number, update${singularPascal}Dto: Update${singularPascal}Dto) {
    return { id, ...update${singularPascal}Dto };
  }

  remove(id: number) {
    return { id };
  }
}
`
            : `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal}Service {}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.controller.ts`),
          content: crud
            ? `import { Controller } from "@bunest/core";
import { MessagePattern, Payload } from "@bunest/microservices";
import { Create${singularPascal}Dto } from "${dtoImportPrefix}/create-${singularKebab}.dto";
import { Update${singularPascal}Dto } from "${dtoImportPrefix}/update-${singularKebab}.dto";
import { ${pascal}Service } from "./${kebab}.service";

@Controller()
export class ${pascal}Controller {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}

  @MessagePattern("create${singularPascal}")
  create(@Payload() create${singularPascal}Dto: Create${singularPascal}Dto) {
    return this.${camel}Service.create(create${singularPascal}Dto);
  }

  @MessagePattern("findAll${pascal}")
  findAll() {
    return this.${camel}Service.findAll();
  }

  @MessagePattern("findOne${singularPascal}")
  findOne(@Payload() id: number) {
    return this.${camel}Service.findOne(id);
  }

  @MessagePattern("update${singularPascal}")
  update(@Payload() update${singularPascal}Dto: Update${singularPascal}Dto) {
    return this.${camel}Service.update(update${singularPascal}Dto.id, update${singularPascal}Dto);
  }

  @MessagePattern("remove${singularPascal}")
  remove(@Payload() id: number) {
    return this.${camel}Service.remove(id);
  }
}
`
            : `import { Controller } from "@bunest/core";
import { ${pascal}Service } from "./${kebab}.service";

@Controller()
export class ${pascal}Controller {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}
}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.module.ts`),
          content: `import { Module } from "@bunest/core";
import { ${pascal}Controller } from "./${kebab}.controller";
import { ${pascal}Service } from "./${kebab}.service";

@Module({
  controllers: [${pascal}Controller],
  providers: [${pascal}Service],
})
export class ${pascal}Module {}
`,
        });
        if (spec) {
          files.push({
            relativePath: joinRel(folder, `${kebab}.controller.${specSuffix}.ts`),
            content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Controller } from "./${kebab}.controller";
import { ${pascal}Service } from "./${kebab}.service";

describe("${pascal}Controller", () => {
  it("should be defined", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [${pascal}Controller],
      providers: [${pascal}Service],
    }).compile();
    expect(moduleRef.get(${pascal}Controller)).toBeDefined();
    await moduleRef.close();
  });
});
`,
          });
        }
        break;
      }

      if (resourceType === "ws") {
        if (crud) {
          files.push({
            relativePath: joinRel(dtoDir, `create-${singularKebab}.dto.ts`),
            content: `export class Create${singularPascal}Dto {}\n`,
          });
          files.push({
            relativePath: joinRel(dtoDir, `update-${singularKebab}.dto.ts`),
            content: `import { Create${singularPascal}Dto } from "./create-${singularKebab}.dto";\n\nexport class Update${singularPascal}Dto extends Create${singularPascal}Dto {\n  id: number;\n}\n`,
          });
          files.push({
            relativePath: joinRel(entityDir, `${singularKebab}.entity.ts`),
            content: `export class ${singularPascal} {}\n`,
          });
        }
        files.push({
          relativePath: joinRel(folder, `${kebab}.service.ts`),
          content: crud
            ? `import { Injectable } from "@bunest/core";
import { Create${singularPascal}Dto } from "${dtoImportPrefix}/create-${singularKebab}.dto";
import { Update${singularPascal}Dto } from "${dtoImportPrefix}/update-${singularKebab}.dto";

@Injectable()
export class ${pascal}Service {
  create(create${singularPascal}Dto: Create${singularPascal}Dto) {
    return create${singularPascal}Dto;
  }

  findAll() {
    return [];
  }

  findOne(id: number) {
    return { id };
  }

  update(id: number, update${singularPascal}Dto: Update${singularPascal}Dto) {
    return { id, ...update${singularPascal}Dto };
  }

  remove(id: number) {
    return { id };
  }
}
`
            : `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal}Service {}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.gateway.ts`),
          content: crud
            ? `import { MessageBody, SubscribeMessage, WebSocketGateway } from "@bunest/websockets";
import { Create${singularPascal}Dto } from "${dtoImportPrefix}/create-${singularKebab}.dto";
import { Update${singularPascal}Dto } from "${dtoImportPrefix}/update-${singularKebab}.dto";
import { ${pascal}Service } from "./${kebab}.service";

@WebSocketGateway()
export class ${pascal}Gateway {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}

  @SubscribeMessage("create${singularPascal}")
  create(@MessageBody() create${singularPascal}Dto: Create${singularPascal}Dto) {
    return this.${camel}Service.create(create${singularPascal}Dto);
  }

  @SubscribeMessage("findAll${pascal}")
  findAll() {
    return this.${camel}Service.findAll();
  }

  @SubscribeMessage("findOne${singularPascal}")
  findOne(@MessageBody() id: number) {
    return this.${camel}Service.findOne(id);
  }

  @SubscribeMessage("update${singularPascal}")
  update(@MessageBody() update${singularPascal}Dto: Update${singularPascal}Dto) {
    return this.${camel}Service.update(update${singularPascal}Dto.id, update${singularPascal}Dto);
  }

  @SubscribeMessage("remove${singularPascal}")
  remove(@MessageBody() id: number) {
    return this.${camel}Service.remove(id);
  }
}
`
            : `import { WebSocketGateway } from "@bunest/websockets";
import { ${pascal}Service } from "./${kebab}.service";

@WebSocketGateway()
export class ${pascal}Gateway {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}
}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.module.ts`),
          content: `import { Module } from "@bunest/core";
import { ${pascal}Gateway } from "./${kebab}.gateway";
import { ${pascal}Service } from "./${kebab}.service";

@Module({
  providers: [${pascal}Gateway, ${pascal}Service],
})
export class ${pascal}Module {}
`,
        });
        if (spec) {
          files.push({
            relativePath: joinRel(folder, `${kebab}.gateway.${specSuffix}.ts`),
            content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Gateway } from "./${kebab}.gateway";
import { ${pascal}Service } from "./${kebab}.service";

describe("${pascal}Gateway", () => {
  it("should be defined", async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [${pascal}Gateway, ${pascal}Service],
    }).compile();
    expect(moduleRef.get(${pascal}Gateway)).toBeDefined();
    await moduleRef.close();
  });
});
`,
          });
        }
        break;
      }

      if (resourceType === "graphql-code-first" || resourceType === "graphql-schema-first") {
        const isCodeFirst = resourceType === "graphql-code-first";
        if (crud) {
          files.push({
            relativePath: joinRel(dtoDir, `create-${singularKebab}.input.ts`),
            content: isCodeFirst
              ? `import { Field, InputType, Int } from "@bunest/graphql";

@InputType()
export class Create${singularPascal}Input {
  @Field(() => Int)
  exampleField: number;
}
`
              : `export class Create${singularPascal}Input {}\n`,
          });
          files.push({
            relativePath: joinRel(dtoDir, `update-${singularKebab}.input.ts`),
            content: isCodeFirst
              ? `import { Field, InputType, Int } from "@bunest/graphql";
import { Create${singularPascal}Input } from "./create-${singularKebab}.input";

@InputType()
export class Update${singularPascal}Input extends Create${singularPascal}Input {
  @Field(() => Int)
  id: number;
}
`
              : `import { Create${singularPascal}Input } from "./create-${singularKebab}.input";\n\nexport class Update${singularPascal}Input extends Create${singularPascal}Input {\n  id: number;\n}\n`,
          });
          files.push({
            relativePath: joinRel(entityDir, `${singularKebab}.entity.ts`),
            content: isCodeFirst
              ? `import { Field, Int, ObjectType } from "@bunest/graphql";

@ObjectType()
export class ${singularPascal} {
  @Field(() => Int)
  exampleField: number;
}
`
              : `export class ${singularPascal} {}\n`,
          });
          if (!isCodeFirst) {
            files.push({
              relativePath: joinRel(folder, `${kebab}.graphql`),
              content: `type ${singularPascal} {
  exampleField: Int
}

input Create${singularPascal}Input {
  exampleField: Int
}

input Update${singularPascal}Input {
  id: Int!
}

type Query {
  ${camel}: [${singularPascal}]!
  ${singularKebab}(id: Int!): ${singularPascal}
}

type Mutation {
  create${singularPascal}(create${singularPascal}Input: Create${singularPascal}Input!): ${singularPascal}!
  update${singularPascal}(update${singularPascal}Input: Update${singularPascal}Input!): ${singularPascal}!
  remove${singularPascal}(id: Int!): ${singularPascal}
}
`,
            });
          }
        }
        files.push({
          relativePath: joinRel(folder, `${kebab}.service.ts`),
          content: crud
            ? `import { Injectable } from "@bunest/core";
import { Create${singularPascal}Input } from "${dtoImportPrefix}/create-${singularKebab}.input";
import { Update${singularPascal}Input } from "${dtoImportPrefix}/update-${singularKebab}.input";

@Injectable()
export class ${pascal}Service {
  create(create${singularPascal}Input: Create${singularPascal}Input) {
    return create${singularPascal}Input;
  }

  findAll() {
    return [];
  }

  findOne(id: number) {
    return { id };
  }

  update(id: number, update${singularPascal}Input: Update${singularPascal}Input) {
    return { id, ...update${singularPascal}Input };
  }

  remove(id: number) {
    return { id };
  }
}
`
            : `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal}Service {}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.resolver.ts`),
          content: crud
            ? `import { Args, Int, Mutation, Query, Resolver } from "@bunest/graphql";
import { Create${singularPascal}Input } from "${dtoImportPrefix}/create-${singularKebab}.input";
import { Update${singularPascal}Input } from "${dtoImportPrefix}/update-${singularKebab}.input";
import { ${singularPascal} } from "${entityImportPrefix}/${singularKebab}.entity";
import { ${pascal}Service } from "./${kebab}.service";

@Resolver(() => ${singularPascal})
export class ${pascal}Resolver {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}

  @Mutation(() => ${singularPascal})
  create${singularPascal}(@Args("create${singularPascal}Input") create${singularPascal}Input: Create${singularPascal}Input) {
    return this.${camel}Service.create(create${singularPascal}Input);
  }

  @Query(() => [${singularPascal}], { name: "${camel}" })
  findAll() {
    return this.${camel}Service.findAll();
  }

  @Query(() => ${singularPascal}, { name: "${singularKebab}" })
  findOne(@Args("id", { type: () => Int }) id: number) {
    return this.${camel}Service.findOne(id);
  }

  @Mutation(() => ${singularPascal})
  update${singularPascal}(@Args("update${singularPascal}Input") update${singularPascal}Input: Update${singularPascal}Input) {
    return this.${camel}Service.update(update${singularPascal}Input.id, update${singularPascal}Input);
  }

  @Mutation(() => ${singularPascal})
  remove${singularPascal}(@Args("id", { type: () => Int }) id: number) {
    return this.${camel}Service.remove(id);
  }
}
`
            : `import { Resolver } from "@bunest/graphql";
import { ${pascal}Service } from "./${kebab}.service";

@Resolver()
export class ${pascal}Resolver {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}
}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.module.ts`),
          content: `import { Module } from "@bunest/core";
import { ${pascal}Resolver } from "./${kebab}.resolver";
import { ${pascal}Service } from "./${kebab}.service";

@Module({
  providers: [${pascal}Resolver, ${pascal}Service],
})
export class ${pascal}Module {}
`,
        });
        if (spec) {
          files.push({
            relativePath: joinRel(folder, `${kebab}.resolver.${specSuffix}.ts`),
            content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Resolver } from "./${kebab}.resolver";
import { ${pascal}Service } from "./${kebab}.service";

describe("${pascal}Resolver", () => {
  it("should be defined", async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [${pascal}Resolver, ${pascal}Service],
    }).compile();
    expect(moduleRef.get(${pascal}Resolver)).toBeDefined();
    await moduleRef.close();
  });
});
`,
          });
        }
        break;
      }

      if (!crud) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.service.ts`),
          content: `import { Injectable } from "@bunest/core";

@Injectable()
export class ${pascal}Service {}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.controller.ts`),
          content: `import { Controller } from "@bunest/core";
import { ${pascal}Service } from "./${kebab}.service";

@Controller("/${kebab}")
export class ${pascal}Controller {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}
}
`,
        });
        files.push({
          relativePath: joinRel(folder, `${kebab}.module.ts`),
          content: `import { Module } from "@bunest/core";
import { ${pascal}Controller } from "./${kebab}.controller";
import { ${pascal}Service } from "./${kebab}.service";

@Module({
  controllers: [${pascal}Controller],
  providers: [${pascal}Service],
  exports: [${pascal}Service],
})
export class ${pascal}Module {}
`,
        });
        if (spec) {
          files.push({
            relativePath: joinRel(folder, `${kebab}.${specSuffix}.ts`),
            content: `import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { ${pascal}Module } from "./${kebab}.module";
import { ${pascal}Service } from "./${kebab}.service";

describe("${pascal}Module", () => {
  it("resolves ${pascal}Service", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [${pascal}Module],
    }).compile();
    expect(moduleRef.get(${pascal}Service)).toBeDefined();
    await moduleRef.close();
  });
});
`,
          });
        }
        break;
      }

      files.push({
        relativePath: joinRel(dtoDir, `create-${kebab}.dto.ts`),
        content: `import { IsOptional, IsString, MinLength } from "@bunest/validation/validator";

export class Create${pascal}Dto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;
}
`,
      });

      files.push({
        relativePath: joinRel(dtoDir, `update-${kebab}.dto.ts`),
        content: `import { IsOptional, IsString, MinLength } from "@bunest/validation/validator";

export class Update${pascal}Dto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;
}
`,
      });

      files.push({
        relativePath: joinRel(folder, `${kebab}.service.ts`),
        content: `import { Injectable, NotFoundException } from "@bunest/core";
import type { Create${pascal}Dto } from "${dtoImportPrefix}/create-${kebab}.dto";
import type { Update${pascal}Dto } from "${dtoImportPrefix}/update-${kebab}.dto";

export interface ${pascal}Record {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
}

@Injectable()
export class ${pascal}Service {
  private readonly items = new Map<string, ${pascal}Record>();
  private seq = 0;

  create(dto: Create${pascal}Dto): ${pascal}Record {
    const id = \`${kebab}_\${++this.seq}\`;
    const record: ${pascal}Record = {
      id,
      name: dto.name,
      description: dto.description,
    };
    this.items.set(id, record);
    return record;
  }

  findAll(): ${pascal}Record[] {
    return [...this.items.values()];
  }

  findOne(id: string): ${pascal}Record {
    const found = this.items.get(id);
    if (!found) {
      throw new NotFoundException(\`${pascal} "\${id}" not found\`);
    }
    return found;
  }

  update(id: string, dto: Update${pascal}Dto): ${pascal}Record {
    const existing = this.findOne(id);
    const updated: ${pascal}Record = {
      ...existing,
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
    };
    this.items.set(id, updated);
    return updated;
  }

  remove(id: string): void {
    this.findOne(id);
    this.items.delete(id);
  }
}
`,
      });

      files.push({
        relativePath: joinRel(folder, `${kebab}.controller.ts`),
        content: `import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from "@bunest/core";
import { Create${pascal}Dto } from "${dtoImportPrefix}/create-${kebab}.dto";
import { Update${pascal}Dto } from "${dtoImportPrefix}/update-${kebab}.dto";
import { ${pascal}Service, type ${pascal}Record } from "./${kebab}.service";

@Controller("/${kebab}")
export class ${pascal}Controller {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}

  @Post()
  create(@Body() dto: Create${pascal}Dto): ${pascal}Record {
    return this.${camel}Service.create(dto);
  }

  @Get()
  findAll(): ${pascal}Record[] {
    return this.${camel}Service.findAll();
  }

  @Get(":id")
  findOne(@Param("id") id: string): ${pascal}Record {
    return this.${camel}Service.findOne(id);
  }

  @Patch(":id")
  update(
    @Param("id") id: string,
    @Body() dto: Update${pascal}Dto,
  ): ${pascal}Record {
    return this.${camel}Service.update(id, dto);
  }

  @Delete(":id")
  @HttpCode(204)
  remove(@Param("id") id: string): void {
    this.${camel}Service.remove(id);
  }
}
`,
      });

      files.push({
        relativePath: joinRel(folder, `${kebab}.module.ts`),
        content: `import { Module } from "@bunest/core";
import { ${pascal}Controller } from "./${kebab}.controller";
import { ${pascal}Service } from "./${kebab}.service";

@Module({
  controllers: [${pascal}Controller],
  providers: [${pascal}Service],
  exports: [${pascal}Service],
})
export class ${pascal}Module {}
`,
      });

      if (options.withScenario) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.http`),
          content: `@baseUrl = http://localhost:3000

### Create ${pascal} (Valid - expects 201)
POST {{baseUrl}}/${kebab}
Content-Type: application/json

{
  "name": "Sample ${pascal}",
  "description": "Created from ${kebab}.http sample request"
}

### Create ${pascal} (Invalid - missing required field "name", expects 400)
POST {{baseUrl}}/${kebab}
Content-Type: application/json

{
  "description": "Missing required name field"
}

### List ${pascal} (expects 200)
GET {{baseUrl}}/${kebab}
`,
        });
      }

      if (spec) {
        if (options.withScenario) {
          files.push({
            relativePath: joinRel(folder, `${kebab}.${specSuffix}.ts`),
            content: `import { describe, expect, it } from "bun:test";
import { ValidationPipe } from "@bunest/core";
import { Test } from "@bunest/testing";
import { ${pascal}Module } from "./${kebab}.module";
import type { ${pascal}Record } from "./${kebab}.service";

describe("${pascal}Module Scenario (201 / 400)", () => {
  it("returns 201 for valid POST /${kebab} and 400 when required fields are missing", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [${pascal}Module],
    }).compile();

    const app = moduleRef.createBunestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    const client = moduleRef.createTestClient(app);

    try {
      const createdRes = await client.post("/${kebab}", {
        json: { name: "Sample ${pascal}", description: "Valid scenario payload" },
      });
      createdRes.expectStatus(201);
      const created = await createdRes.json<${pascal}Record>();
      expect(created.name).toBe("Sample ${pascal}");

      const invalidRes = await client.post("/${kebab}", {
        json: { description: "Missing required name field" },
      });
      invalidRes.expectStatus(400);

      const listRes = await client.get("/${kebab}");
      listRes.expectStatus(200);
      expect(await listRes.json<${pascal}Record[]>()).toHaveLength(1);
    } finally {
      await moduleRef.close();
    }
  });
});
`,
          });
        } else {
          files.push({
            relativePath: joinRel(folder, `${kebab}.${specSuffix}.ts`),
            content: `import { describe, expect, it } from "bun:test";
import { ValidationPipe } from "@bunest/core";
import { Test } from "@bunest/testing";
import { ${pascal}Module } from "./${kebab}.module";
import type { ${pascal}Record } from "./${kebab}.service";

describe("${pascal}Module CRUD", () => {
  it("supports create, list, get, update, and delete", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [${pascal}Module],
    }).compile();

    const app = moduleRef.createBunestApplication();
    app.useGlobalPipes(new ValidationPipe());
    const client = moduleRef.createTestClient(app);

    try {
      const createdRes = await client.post("/${kebab}", {
        json: { name: "First Item", description: "Initial" },
      });
      createdRes.expectStatus(201);
      const created = await createdRes.json<${pascal}Record>();
      expect(created.name).toBe("First Item");

      const listRes = await client.get("/${kebab}");
      listRes.expectStatus(200);
      expect(await listRes.json<${pascal}Record[]>()).toHaveLength(1);

      const getRes = await client.get(\`/${kebab}/\${created.id}\`);
      getRes.expectStatus(200);
      expect(await getRes.json<${pascal}Record>()).toEqual(created);

      const patchRes = await client.patch(\`/${kebab}/\${created.id}\`, {
        json: { name: "Updated Item" },
      });
      patchRes.expectStatus(200);
      expect((await patchRes.json<${pascal}Record>()).name).toBe("Updated Item");

      const delRes = await client.delete(\`/${kebab}/\${created.id}\`);
      delRes.expectStatus(204);

      const missingRes = await client.get(\`/${kebab}/\${created.id}\`);
      missingRes.expectStatus(404);
    } finally {
      await moduleRef.close();
    }
  });
});
`,
          });
        }
      }
      break;
    }

    case "cron": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.cron.ts`),
        content: `import {
  defineOsCronJob,
  type OsCronController,
} from "@bunest/jobs/scheduler";

export async function run${pascal}Cron(
  controller: OsCronController,
): Promise<void> {
  // Replace with your scheduled job logic (or switch to bootstrapCronApplication(AppModule, ...) for DI).
  console.log(
    \`[${kebab}] Fired \${controller.cron} at \${new Date(controller.scheduledTime).toISOString()}\`,
  );
}

export default defineOsCronJob(run${pascal}Cron);
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.cron.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import ${camel}Cron from "./${kebab}.cron";

describe("${pascal}Cron", () => {
  it("executes scheduled(controller) cleanly", async () => {
    await expect(
      ${camel}Cron.scheduled({
        type: "scheduled",
        cron: "@daily",
        scheduledTime: Date.now(),
      }),
    ).resolves.toBeUndefined();
  });
});
`,
        });
      }
      break;
    }

    case "worker": {
      files.push({
        relativePath: joinRel(folder, `${kebab}.worker.ts`),
        content: `import {
  defineWorker,
  defineWorkerContract,
  type WorkerTaskContext,
} from "@bunest/jobs/workers";

export interface ${pascal}WorkerInput {
  readonly value: string;
}

export interface ${pascal}WorkerOutput {
  readonly result: string;
  readonly workerId: string;
}

export const ${pascal}TaskContract = defineWorkerContract<
  ${pascal}WorkerInput,
  ${pascal}WorkerOutput
>("${kebab}");

export const ${camel}WorkerHandlers = {
  [${pascal}TaskContract.name]: async (
    input: ${pascal}WorkerInput,
    ctx: WorkerTaskContext,
  ): Promise<${pascal}WorkerOutput> => {
    return {
      result: input.value,
      workerId: ctx.workerId,
    };
  },
};

export default defineWorker(${camel}WorkerHandlers);
`,
      });
      if (spec) {
        files.push({
          relativePath: joinRel(folder, `${kebab}.worker.${specSuffix}.ts`),
          content: `import { describe, expect, it } from "bun:test";
import { WorkerPool } from "@bunest/jobs/workers";
import { ${pascal}TaskContract } from "./${kebab}.worker";

describe("${pascal}Worker", () => {
  it("executes ${kebab} task on a Bun Worker thread", async () => {
    const pool = new WorkerPool({
      name: "${kebab}-test",
      script: new URL("./${kebab}.worker.ts", import.meta.url),
      maxThreads: 1,
    });

    try {
      const output = await pool.run(${pascal}TaskContract, { value: "hello" });
      expect(output.result).toBe("hello");
      expect(output.workerId).toContain("${kebab}-test");
    } finally {
      await pool.close();
    }
  });
});
`,
        });
      }
      break;
    }
  }

  return files;
}
