# Benchmarks & Performance

Bunest follows strict, reproducible benchmarking discipline: **never publish extrapolated claims**, always disclose hardware/runtime/config, and measure Bunest directly against raw **`Bun.serve()`** on identical workloads.

All numbers below were measured directly via `bun run benchmarks/run.ts` and recorded verbatim in [`benchmarks/RESULTS.md`](../benchmarks/RESULTS.md). For the 8-target head-to-head comparison against real upstream NestJS `v12.5.1` (Platform Node, Fastify, Express on both Bun and Node.js), see [`benchmarks/nestjs-comparison/RESULTS.md`](../benchmarks/nestjs-comparison/RESULTS.md) and [`docs/nestjs-comparison.md`](./nestjs-comparison.md).

---

## 1. Methodology & Disclosure

- **Dual measurement modes:**
  1. **Live loopback HTTP** (`Bun.serve({ hostname: "127.0.0.1", port: 0 })`, HTTP/1.1 `keep-alive`, concurrency 32, 4,000 requests after 400 warmup requests) captures full end-to-end HTTP stack behavior including TCP loopback sockets.
  2. **In-process `fetch()` dispatch** (10,000 iterations after 1,000 warmup iterations, concurrency 1) removes OS loopback socket overhead to isolate Bunest's pure route dispatch, parameter extraction, DI, and serialization overhead.
- **Fair configuration:** Logging is disabled (`logger: false`) on Bunest to match silent raw `Bun.serve()`. On the validated DTO workload, raw `Bun.serve()` executes the exact same Bunest `ValidationPipe` (`@bunest/validation` compile-once native DTO validator & transformer per [ADR-015](./adr/ADR-015.md)) as Bunest.
- **High-resolution timing:** Per-request latencies are recorded with `Bun.nanoseconds()` and summarized as `p50`, `p95`, `p99`, RSS (MB), and error rate (%).

### Recorded Environment ([`benchmarks/RESULTS.md`](../benchmarks/RESULTS.md))

| Property             | Value                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| Measured At (UTC)    | `2026-11-22T17:50:56.513Z`                                                                         |
| Bun Runtime          | `v1.4.5` (`a7733435`)                                                                              |
| OS / Arch            | `darwin 25.5.0 (arm64)`                                                                            |
| CPU                  | `Apple M4` (10 logical cores)                                                                      |
| Total RAM            | `16.00 GiB`                                                                                        |
| Package Versions     | `@bunest/core@0.1.0`, `@bunest/validation@0.1.0`                                                   |
| Live HTTP Config     | 4,000 req/workload, 400 warmup, concurrency 32, `keep-alive`, 59-byte JSON payload, logging off    |
| In-Process Config    | 10,000 ops/workload, 1,000 warmup, concurrency 1                                                   |
| DI Microbench Config | 10,000 hot ops, 50 cold bootstraps                                                                 |

---

## 2. Live Loopback HTTP (`Bun.serve({ port: 0 })`, Concurrency 32)

| Workload                                   | Raw `Bun.serve` (req/s) | Bunest (req/s) | Relative Throughput | Bunest p50 (ms) | p50 Overhead (ms) | Bunest p99 (ms) | p99 Overhead (ms) | Errors |
| ------------------------------------------ | ----------------------: | -------------: | ------------------: | --------------: | ----------------: | --------------: | ----------------: | -----: |
| 1. Static `GET /health`                    |                 139,978 |    **156,094** |          **111.5%** |           0.154 |            -0.073 |           0.321 |            -0.242 |  0.00% |
| 2. Param `GET /users/:id` + DI             |                 158,908 |    **151,968** |           **95.6%** |           0.165 |            +0.011 |           0.409 |            +0.036 |  0.00% |
| 3. JSON `POST /users` (`@Body`)            |                 125,851 |    **109,714** |           **87.2%** |           0.223 |            +0.032 |           0.751 |            +0.185 |  0.00% |
| 4. Validated `POST /users/validated` (DTO) |                  95,492 |     **93,508** |           **97.9%** |           0.274 |            +0.014 |           0.781 |            -0.042 |  0.00% |

---

## 3. In-Process `fetch()` Dispatch Microbenchmark (10,000 ops)

| Workload                                   | Raw `Bun.serve` (req/s) | Bunest (req/s) | Relative Throughput | Bunest p50 (ms) | p50 Overhead (ms) | Bunest p99 (ms) | p99 Overhead (ms) | Errors |
| ------------------------------------------ | ----------------------: | -------------: | ------------------: | --------------: | ----------------: | --------------: | ----------------: | -----: |
| 1. Static `GET /health`                    |               1,867,806 |  **1,088,895** |           **58.3%** |           0.001 |            +0.000 |           0.004 |            +0.001 |  0.00% |
| 2. Param `GET /users/:id` + DI             |               1,863,369 |    **934,278** |           **50.1%** |           0.001 |            +0.000 |           0.004 |            +0.001 |  0.00% |
| 3. JSON `POST /users` (`@Body`)            |               1,236,228 |    **438,807** |           **35.5%** |           0.002 |            +0.001 |           0.007 |            +0.003 |  0.00% |
| 4. Validated `POST /users/validated` (DTO) |                 501,783 |    **314,175** |           **62.6%** |           0.003 |            +0.001 |           0.007 |            +0.001 |  0.00% |

---

## 4. DI Container & Bootstrap Microbenchmarks

| Operation                                                | Iterations | Throughput (ops/s) | p50 (ms) | p95 (ms) | p99 (ms) | RSS (MB) |
| -------------------------------------------------------- | ---------: | -----------------: | -------: | -------: | -------: | -------: |
| Cold bootstrap (scan + DI + route compile + init)        |         50 |              6,801 |   0.1145 |   0.3423 |   0.5108 |     74.0 |
| Hot singleton DI lookup (`app.get`)                      |     10,000 |          5,259,581 |   0.0001 |   0.0003 |   0.0005 |     74.5 |
| Hot transient DI resolve (`app.resolve`)                 |     10,000 |            413,487 |   0.0017 |   0.0029 |   0.0049 |     82.8 |
| Request-scoped DI lifecycle (create + resolve + destroy) |     10,000 |            580,302 |   0.0013 |   0.0020 |   0.0035 |     84.0 |

---

## 5. Overhead Analysis

1. **Near-native throughput on read routes (`95.6%–111.5%` of raw `Bun.serve()`):** Static `GET /health` reaches **156,094 req/s** (`111.5%` within loopback variance, `0.154 ms` live p50, **`+0.000 ms`** in-process p50 / **1,088,895 ops/s**) and parameterized `GET /users/:id` + DI reaches **151,968 req/s** (`95.6%`, **`+0.011 ms`** live p50, **`+0.000 ms`** in-process p50 / **934,278 ops/s**). Singleton routes with no middleware, `@Res()`, or request-scoped dependencies run through the compiled `executeFastSingletonRoute` fast-path—preserving `AsyncLocalStorage` with a lean lazy `RequestContext` while eliminating unnecessary `Promise`, `HttpResponseContext`, `Headers`, and `HttpExecutionContext` allocations and emitting directly with `Response.json(result, { status })`.
2. **High JSON `POST` throughput via 1-pass parsing & sanitization (`87.2%` live relative throughput):** `POST /users` (`@Body`) hits **109,714 req/s** (**`87.2%`** of raw `Bun.serve()`, `+0.032 ms` live p50, `+0.001 ms` in-process p50 / **438,807 ops/s**) while preserving full body-limit enforcement and prototype-pollution protection. This comes from taking the direct `await req.text()` fast-path whenever `Content-Length <= maxBodyBytes` (skipping `ReadableStreamDefaultReader` allocation) and checking dangerous keys (`__proto__`/`constructor`/`prototype`) in a single pass.
3. **Zero double-sanitization overhead on validated DTOs (`97.9%` live relative throughput):** Because `@bunest/core/http` tags already-verified parsed JSON payloads with `BODY_SANITIZED_SYMBOL`, `ValidationPipe` (backed by the zero-dependency compile-once `@bunest/validation` engine) skips redundant recursive key-walking and reaches **93,508 req/s** (`0.00%` errors, `97.9%` of the raw `Bun.serve()` harness calling `ValidationPipe` directly at `95,492 req/s`) with only `+0.001 ms` in-process p50 overhead (**314,175 ops/s**).
4. **Sub-millisecond bootstrap & ~5.26M ops/s singleton DI:** Cold application startup (module graph scan + cycle/scope-leak validation + route compilation + lifecycle init) completes in **`0.1145 ms` p50** (`6,801 ops/s`), hot singleton resolution runs at **5,259,581 ops/s** (`0.0001 ms` p50), and full `Scope.REQUEST` container allocation/resolution/cleanup runs at **580,302 ops/s** (`0.0013 ms` p50).
5. **Cross-framework NestJS `v12.5.1` head-to-head:** In the isolated 8-target comparison ([`benchmarks/nestjs-comparison/RESULTS.md`](../benchmarks/nestjs-comparison/RESULTS.md)), Bunest runs ahead of all NestJS adapters (`@nestjs/platform-node`, Fastify, Express) on **both Bun (`1.54x–3.25x`) and Node.js (`1.89x–10.29x`) across all 4 GET & POST workloads**, with `296.0 ms` cold start (`1.81x–5.20x` faster) and `55.9 MB` idle RSS.

---

## 6. Reproducing Locally

```bash
# Run full Bunest vs Raw Bun.serve() suite and regenerate benchmarks/RESULTS.md
bun run benchmarks/run.ts

# Quick smoke benchmark
bun run benchmarks/run.ts --quick

# Custom workload parameters
bun run benchmarks/run.ts --requests 5000 --warmup 500 --concurrency 64 --iterations 20000

# Run 8-target head-to-head comparison against upstream NestJS v12.5.1
cd benchmarks/nestjs-comparison && bun install && bun run bench
```

See [`benchmarks/README.md`](../benchmarks/README.md) and [`benchmarks/nestjs-comparison/README.md`](../benchmarks/nestjs-comparison/README.md) for script internals and workload definitions.
