import {
  dirname,
  existsSyncPath,
  extname,
  join,
  readTextSync,
  resolve,
} from "@bunest/core";
import { TypeResolver, type ResolverProjectHost } from "./resolver";
import { BunestSourceFile } from "./source-file";

export interface BunestProjectOptions {
  readonly tsConfigFilePath?: string;
  readonly compilerOptions?: Record<string, unknown>;
  readonly skipAddingFilesFromTsConfig?: boolean;
  readonly skipFileDependencyResolution?: boolean;
  readonly useInMemoryFileSystem?: boolean;
}

interface TsConfigPaths {
  readonly baseUrlDir?: string;
  readonly paths: ReadonlyArray<{
    readonly pattern: string;
    readonly targets: readonly string[];
  }>;
}

function stripJsonComments(raw: string): string {
  let out = "";
  let inStr = false;
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i]!;
    const next = raw[i + 1];
    if (inStr) {
      out += ch;
      if (ch === "\\" && i + 1 < raw.length) {
        out += next!;
        i += 2;
        continue;
      }
      if (ch === '"') inStr = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < raw.length && raw[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  // Remove trailing commas before } or ]
  return out.replace(/,\s*([}\]])/g, "$1");
}

function loadTsConfigPaths(tsConfigFilePath?: string): TsConfigPaths {
  if (!tsConfigFilePath || !existsSyncPath(tsConfigFilePath)) {
    return { paths: [] };
  }
  try {
    const raw = readTextSync(tsConfigFilePath);
    const parsed = (
      typeof Bun !== "undefined" && typeof Bun.JSONC?.parse === "function"
        ? Bun.JSONC.parse(raw)
        : JSON.parse(stripJsonComments(raw))
    ) as {
      compilerOptions?: {
        baseUrl?: string;
        paths?: Record<string, string[]>;
      };
    };
    const configDir = dirname(resolve(tsConfigFilePath));
    const baseUrlDir = parsed.compilerOptions?.baseUrl
      ? resolve(configDir, parsed.compilerOptions.baseUrl)
      : configDir;
    const pathsEntries: Array<{ pattern: string; targets: string[] }> = [];
    if (parsed.compilerOptions?.paths) {
      for (const [pattern, targets] of Object.entries(
        parsed.compilerOptions.paths,
      )) {
        if (Array.isArray(targets)) {
          pathsEntries.push({ pattern, targets });
        }
      }
    }
    return { baseUrlDir, paths: pathsEntries };
  } catch {
    return { paths: [] };
  }
}

export class BunestProject implements ResolverProjectHost {
  private readonly sourceFiles = new Map<string, BunestSourceFile>();
  private readonly resolver: TypeResolver;
  private readonly tsConfigPaths: TsConfigPaths;

  constructor(options: BunestProjectOptions = {}) {
    this.tsConfigPaths = loadTsConfigPaths(options.tsConfigFilePath);
    this.resolver = new TypeResolver(this);
  }

  getResolver(): TypeResolver {
    return this.resolver;
  }

  invalidateCaches(): void {
    this.resolver.invalidate();
  }

  getSourceFiles(): BunestSourceFile[] {
    return [...this.sourceFiles.values()];
  }

  getSourceFile(filePath: string): BunestSourceFile | undefined {
    const normalized = resolve(filePath);
    return this.sourceFiles.get(normalized) ?? this.sourceFiles.get(filePath);
  }

  addSourceFileAtPath(filePath: string): BunestSourceFile {
    const abs = resolve(filePath);
    const existing = this.sourceFiles.get(abs);
    if (existing) return existing;
    const content = readTextSync(abs);
    const sf = new BunestSourceFile(abs, content, this);
    this.sourceFiles.set(abs, sf);
    this.resolver.invalidate();
    return sf;
  }

  addSourceFileAtPathIfExists(filePath: string): BunestSourceFile | undefined {
    const abs = resolve(filePath);
    const existing = this.sourceFiles.get(abs);
    if (existing) return existing;
    if (!existsSyncPath(abs)) return undefined;
    try {
      const content = readTextSync(abs);
      const sf = new BunestSourceFile(abs, content, this);
      this.sourceFiles.set(abs, sf);
      this.resolver.invalidate();
      return sf;
    } catch {
      return undefined;
    }
  }

  createSourceFile(
    filePath: string,
    content: string,
    options?: { readonly overwrite?: boolean },
  ): BunestSourceFile {
    const abs = resolve(filePath);
    const existing = this.sourceFiles.get(abs);
    if (existing) {
      if (options?.overwrite) {
        existing.replaceWithText(content);
        return existing;
      }
      throw new Error(`Source file already exists: ${abs}`);
    }
    const sf = new BunestSourceFile(abs, content, this);
    this.sourceFiles.set(abs, sf);
    this.resolver.invalidate();
    return sf;
  }

  removeSourceFile(sf: BunestSourceFile): void {
    this.sourceFiles.delete(resolve(sf.getFilePath()));
    this.sourceFiles.delete(sf.getFilePath());
    this.resolver.invalidate();
  }

  private tryResolveCandidate(base: string): string | undefined {
    const ext = extname(base);
    const candidates: string[] = [];

    if (ext === ".js" || ext === ".jsx" || ext === ".mjs" || ext === ".cjs") {
      const stem = base.slice(0, -ext.length);
      candidates.push(`${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${stem}.cts`);
    }

    if (ext === ".ts" || ext === ".tsx" || ext === ".mts" || ext === ".cts") {
      candidates.push(base);
    } else {
      candidates.push(
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.mts`,
        `${base}.cts`,
        join(base, "index.ts"),
        join(base, "index.tsx"),
      );
    }

    for (const c of candidates) {
      const abs = resolve(c);
      if (this.sourceFiles.has(abs) || existsSyncPath(abs)) {
        return abs;
      }
    }
    return undefined;
  }

  resolveModulePath(
    fromFilePath: string,
    specifier: string,
  ): string | undefined {
    if (!specifier) return undefined;

    // 1. Relative imports
    if (specifier.startsWith(".") || specifier.startsWith("/")) {
      const base = specifier.startsWith("/")
        ? specifier
        : resolve(dirname(fromFilePath), specifier);
      return this.tryResolveCandidate(base);
    }

    // 2. tsconfig.json `paths` aliases
    const { baseUrlDir, paths } = this.tsConfigPaths;
    if (baseUrlDir && paths.length > 0) {
      for (const entry of paths) {
        const starIdx = entry.pattern.indexOf("*");
        if (starIdx === -1) {
          if (specifier === entry.pattern) {
            for (const target of entry.targets) {
              const found = this.tryResolveCandidate(
                resolve(baseUrlDir, target),
              );
              if (found) return found;
            }
          }
        } else {
          const prefix = entry.pattern.slice(0, starIdx);
          const suffix = entry.pattern.slice(starIdx + 1);
          if (
            specifier.startsWith(prefix) &&
            specifier.endsWith(suffix) &&
            specifier.length >= prefix.length + suffix.length
          ) {
            const matched = specifier.slice(
              prefix.length,
              specifier.length - suffix.length,
            );
            for (const target of entry.targets) {
              const replaced = target.replace("*", matched);
              const found = this.tryResolveCandidate(
                resolve(baseUrlDir, replaced),
              );
              if (found) return found;
            }
          }
        }
      }
    }

    return undefined;
  }
}
