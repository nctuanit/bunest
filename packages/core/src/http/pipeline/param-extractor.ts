import {
  BadRequestException,
  formatStandardSchemaIssues,
  HttpStatus,
  isPromiseLike as isThenable,
  type ArgumentMetadata,
  type ExecutionContext,
  type ParameterMetadata,
  type ParameterSource,
  type Paramtype,
  type PipeLike,
  type PipeTransform,
  type StandardSchemaV1,
} from "../../common/index";
import { PIPE_TRANSFORM_MAYBE_SYNC_SYMBOL } from "../../common/constants/tokens";
import type { RequestContext } from "../context/request-context";
import { HttpResponseContext } from "../context/response-context";
import { isDangerousKey } from "../security/prototype-sanitizer";
import {
  formatTraceTargetName,
  roundTraceMs,
  summarizeTraceValue,
  traceNowMs,
  type ParamPipeTraceStep,
  type ParamTraceCollector,
} from "./pipeline-trace";

interface MaybeSyncPipeTransform<TInput, TOutput>
  extends PipeTransform<TInput, TOutput> {
  [PIPE_TRANSFORM_MAYBE_SYNC_SYMBOL]?: (
    value: TInput,
    metadata: ArgumentMetadata,
  ) => TOutput | Promise<TOutput>;
}

/**
 * Invokes `pipe.transform(value, metadata)`, preferring built-in pipes'
 * synchronous-when-possible `[PIPE_TRANSFORM_MAYBE_SYNC_SYMBOL]` fast path
 * when available to avoid Promise/microtask allocations on sync DTO validation.
 */
export function invokePipeMaybeSync<TInput, TOutput>(
  pipe: PipeTransform<TInput, TOutput>,
  value: TInput,
  metadata: ArgumentMetadata,
): TOutput | Promise<TOutput> {
  const fastFn = (pipe as MaybeSyncPipeTransform<TInput, TOutput>)[
    PIPE_TRANSFORM_MAYBE_SYNC_SYMBOL
  ];
  if (typeof fastFn === "function") {
    return fastFn.call(pipe, value, metadata);
  }
  return pipe.transform(value, metadata);
}

export type ParameterExtractorFn = (
  ctx: RequestContext,
  executionContext: ExecutionContext,
) => unknown | Promise<unknown>;

export interface CompiledParameter {
  readonly index: number;
  readonly source: ParameterSource;
  readonly metadata: ArgumentMetadata;
  readonly extract: ParameterExtractorFn;
  readonly paramPipes: readonly PipeLike[];
  readonly skipHigherScopePipes: boolean;
  readonly isAsync: boolean;
  readonly schema?: StandardSchemaV1;
}

export async function runInlineStandardSchema(
  schema: StandardSchemaV1,
  value: unknown,
  metadata: ArgumentMetadata,
): Promise<unknown> {
  const result = await schema["~standard"].validate(value);
  if (!result.issues) {
    return result.value;
  }

  const fallbackField = metadata.data ?? metadata.type ?? "value";
  const details = formatStandardSchemaIssues(result.issues, fallbackField);

  throw new BadRequestException({
    statusCode: HttpStatus.BAD_REQUEST,
    error: "Bad Request",
    message: "Validation failed",
    details,
  });
}

function mapSourceToParamtype(source: ParameterSource): Paramtype {
  switch (source) {
    case "body":
    case "rawBody":
      return "body";
    case "query":
      return "query";
    case "param":
      return "param";
    case "header":
      return "header";
    case "cookies":
      return "cookies";
    case "signedCookies":
      return "signedCookies";
    case "session":
      return "session";
    case "hostParam":
      return "hostParam";
    case "uploadedFile":
      return "uploadedFile";
    case "uploadedFiles":
      return "uploadedFiles";
    case "request":
    case "response":
    case "next":
    case "ip":
    case "sseSignal":
    case "custom":
      return "custom";
  }
}

function extractHeadersObject(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (!isDangerousKey(lower)) {
      out[lower] = value;
    }
  });
  return out;
}

function buildExtractorFn(param: ParameterMetadata): ParameterExtractorFn {
  const key = param.key;

  switch (param.source) {
    case "body":
      if (key !== undefined) {
        return async (ctx) => {
          const body = await ctx.getBody();
          if (body !== null && typeof body === "object") {
            return (body as Record<string, unknown>)[key];
          }
          return undefined;
        };
      }
      return (ctx) => ctx.getBody();

    case "rawBody":
      return (ctx) => ctx.getRawBody();

    case "query":
      if (key !== undefined) {
        return (ctx) => ctx.query[key];
      }
      return (ctx) => ctx.query;

    case "param":
      if (key !== undefined) {
        return (ctx) => ctx.params[key];
      }
      return (ctx) => ctx.params;

    case "header":
      if (key !== undefined) {
        return (ctx) => ctx.request.headers.get(key) ?? undefined;
      }
      return (ctx) => extractHeadersObject(ctx.request);

    case "cookies":
      if (key !== undefined) {
        return (ctx) => ctx.cookies[key];
      }
      return (ctx) => ctx.cookies;

    case "signedCookies":
      if (key !== undefined) {
        return (ctx) => ctx.signedCookies[key];
      }
      return (ctx) => ctx.signedCookies;

    case "session":
      if (key !== undefined) {
        return (ctx) => ctx.session?.[key];
      }
      return (ctx) => ctx.session;

    case "sseSignal":
      return (ctx) => ctx.getSseSignal();

    case "hostParam":
      if (key !== undefined) {
        return (ctx) => ctx.hostParams[key];
      }
      return (ctx) => ctx.hostParams;

    case "ip":
      return (ctx) => ctx.ip;

    case "request":
      return (ctx) => ctx.request;

    case "response":
      return (ctx) => ctx.responseContext;

    case "next":
      return () => () => undefined;

    case "uploadedFile":
      if (key !== undefined) {
        return async (ctx) => {
          const files = await ctx.getUploadedFiles();
          return files.find((file) => file.fieldname === key);
        };
      }
      return async (ctx) => {
        const files = await ctx.getUploadedFiles();
        return files[0];
      };

    case "uploadedFiles":
      if (key !== undefined) {
        return async (ctx) => {
          const files = await ctx.getUploadedFiles();
          return files.filter((file) => file.fieldname === key);
        };
      }
      return async (ctx) => {
        const files = await ctx.getUploadedFiles();
        return [...files];
      };

    case "custom": {
      const factory = param.factory;
      const data = param.data;
      if (!factory) {
        return () => undefined;
      }
      return (_ctx, executionContext) => factory(data, executionContext);
    }
  }
}

/**
 * Precompiles parameter extractors and `ArgumentMetadata` once at bootstrap
 * (zero per-request reflection). Output is sorted ascending by parameter index.
 */
export function compileParameters(params: readonly ParameterMetadata[]): {
  compiled: readonly CompiledParameter[];
  argCount: number;
} {
  if (params.length === 0) {
    return { compiled: [], argCount: 0 };
  }

  const sorted = [...params].sort((a, b) => a.index - b.index);
  let maxIndex = -1;

  const compiled: CompiledParameter[] = sorted.map((param) => {
    if (param.index > maxIndex) {
      maxIndex = param.index;
    }
    const paramtype = mapSourceToParamtype(param.source);
    const metadata: ArgumentMetadata = {
      type: paramtype,
      metatype: param.metatype,
      data: param.key,
      ...(param.schema !== undefined ? { schema: param.schema } : {}),
    };

    return {
      index: param.index,
      source: param.source,
      metadata,
      extract: buildExtractorFn(param),
      paramPipes: param.pipes ? [...param.pipes] : [],
      // Per ADR-008 §2.7: skip global/controller/method pipes on raw @Req(), @Res(), @SseSignal(), and @RawBody()
      skipHigherScopePipes:
        param.source === "request" ||
        param.source === "response" ||
        param.source === "sseSignal" ||
        param.source === "rawBody",
      isAsync:
        param.source === "body" ||
        param.source === "rawBody" ||
        param.source === "uploadedFile" ||
        param.source === "uploadedFiles" ||
        param.source === "custom" ||
        param.schema !== undefined,
      schema: param.schema,
    };
  });

  return { compiled, argCount: maxIndex + 1 };
}

const STANDARD_SCHEMA_VALIDATION_PIPE_SYMBOL = Symbol.for(
  "bunest:standard_schema_validation_pipe",
);

export function hasStandardSchemaValidationPipe(
  pipes: readonly PipeTransform[] | undefined,
): boolean {
  if (!pipes || pipes.length === 0) {
    return false;
  }
  for (let i = 0; i < pipes.length; i++) {
    const pipe = pipes[i];
    if (
      pipe !== null &&
      typeof pipe === "object" &&
      (pipe as unknown as Record<PropertyKey, unknown>)[
        STANDARD_SCHEMA_VALIDATION_PIPE_SYMBOL
      ] === true
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Executes Stage 7 (Parameter Extraction) and Stage 8 (Pipes: Global -> Controller -> Method -> Param)
 * in ascending parameter index order.
 */
export async function resolveRouteArguments(
  compiledParams: readonly CompiledParameter[],
  argCount: number,
  sharedPipes: readonly PipeTransform[],
  resolvedParamPipes: readonly (readonly PipeTransform[])[],
  ctx: RequestContext,
  executionContext: ExecutionContext,
  precomputedSharedHasStandardSchemaPipe?: boolean,
  precomputedParamHasStandardSchemaPipe?: readonly boolean[],
  traceCollector?: ParamTraceCollector,
): Promise<unknown[]> {
  if (argCount === 0) {
    return [];
  }

  const args = new Array<unknown>(argCount);
  const sharedHasStandardSchemaPipe =
    precomputedSharedHasStandardSchemaPipe !== undefined
      ? precomputedSharedHasStandardSchemaPipe
      : hasStandardSchemaValidationPipe(sharedPipes);

  for (let i = 0; i < compiledParams.length; i++) {
    const param = compiledParams[i];
    if (!param) continue;

    const paramKey = param.metadata.data;
    const extractStart = traceCollector ? traceNowMs() : 0;
    let value: ReturnType<ParameterExtractorFn>;
    try {
      value = param.isAsync
        ? await param.extract(ctx, executionContext)
        : param.extract(ctx, executionContext);
    } catch (err) {
      if (traceCollector) {
        traceCollector.onParamFailed(
          param.index,
          param.source,
          paramKey,
          undefined,
          null,
          roundTraceMs(traceNowMs() - extractStart),
        );
      }
      throw err;
    }
    const extractMs = traceCollector
      ? roundTraceMs(traceNowMs() - extractStart)
      : 0;
    const extractedPreview = traceCollector
      ? summarizeTraceValue(value as object | string | number | boolean | null | undefined)
      : null;

    if (value instanceof HttpResponseContext) {
      args[param.index] = value;
      if (traceCollector) {
        traceCollector.onParamResolved({
          index: param.index,
          source: param.source,
          ...(paramKey !== undefined ? { key: paramKey } : {}),
          ...(param.metadata.metatype
            ? { metatype: param.metadata.metatype.name || "<anonymous>" }
            : {}),
          extracted: "[HttpResponseContext]",
          finalValue: "[HttpResponseContext]",
          extractMs,
          pipesMs: 0,
          pipes: [],
        });
      }
      continue;
    }

    const pipeSteps: ParamPipeTraceStep[] = [];
    const pipesStart = traceCollector ? traceNowMs() : 0;
    const paramPipes = resolvedParamPipes[i];
    const paramHasStandardSchemaPipe =
      precomputedParamHasStandardSchemaPipe !== undefined
        ? Boolean(precomputedParamHasStandardSchemaPipe[i])
        : hasStandardSchemaValidationPipe(paramPipes);
    const delegatedToPipe =
      (!param.skipHigherScopePipes && sharedHasStandardSchemaPipe) ||
      paramHasStandardSchemaPipe;

    // Inline Standard Schema v1 validation (`@Body(schema)` / `@Body({ schema })`, etc.)
    // When a `StandardSchemaValidationPipe` is registered globally or on the route/param,
    // delegate schema validation to that pipe via `metadata.schema` so its custom options
    // (`transform`, `errorHttpStatusCode`, `validateOptions`, `exceptionFactory`) take full effect.
    if (param.schema && !delegatedToPipe) {
      const stepStart = traceCollector ? traceNowMs() : 0;
      const beforePreview = traceCollector
        ? summarizeTraceValue(value as object | string | number | boolean | null | undefined)
        : null;
      try {
        value = await runInlineStandardSchema(
          param.schema,
          value,
          param.metadata,
        );
      } catch (err) {
        if (traceCollector) {
          traceCollector.onParamFailed(
            param.index,
            param.source,
            paramKey,
            "StandardSchema",
            beforePreview,
            roundTraceMs(traceNowMs() - stepStart),
          );
        }
        throw err;
      }
      if (traceCollector) {
        pipeSteps.push({
          pipeName: "StandardSchema",
          before: beforePreview,
          after: summarizeTraceValue(value as object | string | number | boolean | null | undefined),
          durationMs: roundTraceMs(traceNowMs() - stepStart),
        });
      }
    }

    // Run Global -> Controller -> Method pipes (unless raw @Req/@Res)
    if (!param.skipHigherScopePipes && sharedPipes.length > 0) {
      for (let p = 0; p < sharedPipes.length; p++) {
        const pipe = sharedPipes[p];
        if (pipe) {
          const stepStart = traceCollector ? traceNowMs() : 0;
          const beforePreview = traceCollector
            ? summarizeTraceValue(value as object | string | number | boolean | null | undefined)
            : null;
          try {
            const transformed = invokePipeMaybeSync(pipe, value, param.metadata);
            value = isThenable(transformed) ? await transformed : transformed;
          } catch (err) {
            if (traceCollector) {
              traceCollector.onParamFailed(
                param.index,
                param.source,
                paramKey,
                formatTraceTargetName(pipe),
                beforePreview,
                roundTraceMs(traceNowMs() - stepStart),
              );
            }
            throw err;
          }
          if (traceCollector) {
            pipeSteps.push({
              pipeName: formatTraceTargetName(pipe),
              before: beforePreview,
              after: summarizeTraceValue(value as object | string | number | boolean | null | undefined),
              durationMs: roundTraceMs(traceNowMs() - stepStart),
            });
          }
        }
      }
    }

    // Run parameter-scoped pipes
    if (paramPipes && paramPipes.length > 0) {
      for (let p = 0; p < paramPipes.length; p++) {
        const pipe = paramPipes[p];
        if (pipe) {
          const stepStart = traceCollector ? traceNowMs() : 0;
          const beforePreview = traceCollector
            ? summarizeTraceValue(value as object | string | number | boolean | null | undefined)
            : null;
          try {
            const transformed = invokePipeMaybeSync(pipe, value, param.metadata);
            value = isThenable(transformed) ? await transformed : transformed;
          } catch (err) {
            if (traceCollector) {
              traceCollector.onParamFailed(
                param.index,
                param.source,
                paramKey,
                formatTraceTargetName(pipe),
                beforePreview,
                roundTraceMs(traceNowMs() - stepStart),
              );
            }
            throw err;
          }
          if (traceCollector) {
            pipeSteps.push({
              pipeName: formatTraceTargetName(pipe),
              before: beforePreview,
              after: summarizeTraceValue(value as object | string | number | boolean | null | undefined),
              durationMs: roundTraceMs(traceNowMs() - stepStart),
            });
          }
        }
      }
    }

    args[param.index] = value;
    if (traceCollector) {
      traceCollector.onParamResolved({
        index: param.index,
        source: param.source,
        ...(paramKey !== undefined ? { key: paramKey } : {}),
        ...(param.metadata.metatype
          ? { metatype: param.metadata.metatype.name || "<anonymous>" }
          : {}),
        extracted: extractedPreview,
        finalValue: summarizeTraceValue(value as object | string | number | boolean | null | undefined),
        extractMs,
        pipesMs: roundTraceMs(traceNowMs() - pipesStart),
        pipes: pipeSteps,
      });
    }
  }

  return args;
}
