/**
 * Zero-filesystem Edge stub for `static-assets.ts` (ADR-021).
 *
 * Selected automatically by `bunest build --preset=cloudflare` and
 * `bunest build --preset=deno-deploy` so Edge V8 isolate bundles drop local
 * POSIX disk serving (`static-assets.ts`, ~29 KB raw).
 */
import type { StaticAssetsOptions } from "../../common/interfaces/application.interface";
import { createServerlessError } from "../../common/runtime/runtime-compat";
import type { NormalizedCorsOptions } from "../security/cors";

export interface ExtendedStaticAssetsOptions extends Omit<
  StaticAssetsOptions,
  "index" | "cacheControl" | "maxAge"
> {
  index?: boolean | string | string[];
  cacheControl?: boolean | string;
  maxAge?: number | string;
  exclude?: string[] | RegExp;
  renderPath?: string | RegExp;
  transformIndexHtml?: (
    indexHtml: string,
    req: unknown,
  ) => string | Promise<string>;
  rewriteHtml?: (
    rewriter: HTMLRewriter,
    req: Request,
  ) => HTMLRewriter | void;
  embedded?: boolean;
  embeddedFiles?: readonly Blob[];
  extensions?: string[];
  setHeaders?: (res: any, path: string, stat: any) => any;
  preCompressed?: boolean;
  acceptRanges?: boolean;
  lastModified?: boolean;
  fallthrough?: boolean;
  redirect?: boolean;
}

export interface StaticAssetsMount {
  readonly rootDir: string;
  readonly resolvedRoot: string;
  readonly prefix: string;
  readonly index: false | readonly string[];
  readonly cacheControl?: string;
  readonly dotfiles: "allow" | "deny" | "ignore";
  readonly etag: boolean;
  readonly spaFallback?: string;
  readonly exclude?: readonly string[] | RegExp;
  readonly renderPath?: string | RegExp;
  readonly transformIndexHtml?: (
    indexHtml: string,
    req: unknown,
  ) => string | Promise<string>;
  readonly rewriteHtml?: (
    rewriter: HTMLRewriter,
    req: Request,
  ) => HTMLRewriter | void;
  readonly embedded: boolean;
  readonly embeddedFiles?: readonly Blob[];
  readonly extensions?: readonly string[];
  readonly setHeaders?: (res: any, path: string, stat: any) => any;
  readonly preCompressed: boolean;
  readonly acceptRanges: boolean;
  readonly lastModified: boolean;
}

const DURATION_RE = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w|y)?$/i;
const UNIT_SECONDS: Record<string, number> = {
  ms: 0.001,
  s: 1,
  m: 60,
  h: 3600,
  d: 86_400,
  w: 604_800,
  y: 31_536_000,
};

export function parseMaxAgeSeconds(
  maxAge: number | string | undefined,
): number | undefined {
  if (maxAge === undefined) return undefined;
  if (typeof maxAge === "number") {
    return Number.isFinite(maxAge)
      ? Math.max(0, Math.floor(maxAge))
      : undefined;
  }
  const trimmed = maxAge.trim();
  if (!trimmed) return undefined;
  const match = DURATION_RE.exec(trimmed);
  if (!match) {
    const parsed = Number(trimmed);
    return Number.isFinite(parsed)
      ? Math.max(0, Math.floor(parsed))
      : undefined;
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return undefined;
  const mult = UNIT_SECONDS[(match[2] ?? "s").toLowerCase()] ?? 1;
  return Math.max(0, Math.floor(value * mult));
}

export function createStaticAssetsMount(
  rootDir: string,
  _options: StaticAssetsOptions | ExtendedStaticAssetsOptions = {},
): StaticAssetsMount {
  throw createServerlessError(
    "BUNEST_E061",
    `Static asset serving ("createStaticAssetsMount" for "${rootDir}") is not supported in Edge isolate runtimes. Serve static assets via Cloudflare Assets, Cloudflare R2, or a CDN instead.`,
    { operation: "createStaticAssetsMount", rootDir },
  );
}

export async function tryServeStaticAsset(
  _mounts: readonly StaticAssetsMount[],
  _pathname: string,
  _req: Request,
  _cors?: NormalizedCorsOptions,
): Promise<Response | null> {
  return null;
}
