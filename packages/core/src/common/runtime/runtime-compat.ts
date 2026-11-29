/**
 * Zero-dependency WinterTC / Edge runtime compatibility layer (ADR-021).
 *
 * On Bun (`typeof Bun !== "undefined"`), every helper delegates directly to
 * Bun's native Zig/C++ fast paths with zero extra overhead. On non-Bun Edge
 * runtimes (Cloudflare Workers, Deno Deploy, Vercel Edge), every helper falls
 * back to Web Standards or audited zero-dependency pure-TypeScript algorithms
 * with zero `node:*` imports.
 */

export type DetectedRuntime =
  | "bun"
  | "cloudflare-workers"
  | "deno"
  | "vercel-edge"
  | "node"
  | "unknown";

export type CompatHashEncoding = "hex" | "base64" | "base64url";

export type AmbientEnvProvider = () =>
  | Readonly<Record<string, unknown>>
  | undefined;

const AMBIENT_ENV_PROVIDERS_KEY = Symbol.for(
  "bunest:runtime:ambient-env-providers",
);

function getAmbientEnvProviders(): Set<AmbientEnvProvider> {
  const g = globalThis as Record<PropertyKey, unknown>;
  let providers = g[AMBIENT_ENV_PROVIDERS_KEY] as
    | Set<AmbientEnvProvider>
    | undefined;
  if (!providers) {
    providers = new Set<AmbientEnvProvider>();
    g[AMBIENT_ENV_PROVIDERS_KEY] = providers;
  }
  return providers;
}

/**
 * Registers an ambient per-invocation environment provider (e.g. Cloudflare
 * Workers `env` bindings stored in `ServerlessContextStorage`).
 * Returns an unregister disposer.
 */
export function registerAmbientEnvProvider(
  provider: AmbientEnvProvider,
): () => void {
  const providers = getAmbientEnvProviders();
  providers.add(provider);
  return () => {
    providers.delete(provider);
  };
}

/**
 * Returns the active ambient serverless environment map if currently executing
 * inside a serverless invocation, or `undefined` otherwise.
 */
export function getAmbientEnv(): Readonly<Record<string, unknown>> | undefined {
  const providers = getAmbientEnvProviders();
  for (const provider of providers) {
    const env = provider();
    if (env && typeof env === "object") {
      return env;
    }
  }
  return undefined;
}

/**
 * Reads a single string/unknown value from the active ambient serverless env.
 */
export function getAmbientEnvValue(key: string): unknown {
  const env = getAmbientEnv();
  if (!env || !Object.prototype.hasOwnProperty.call(env, key)) {
    return undefined;
  }
  return env[key];
}

/**
 * Returns `true` when running inside the Bun runtime (`globalThis.Bun` present).
 */
export function isBunRuntime(): boolean {
  return typeof Bun !== "undefined" && Bun !== null;
}

/**
 * Detects the active JavaScript runtime using standard global/navigator probes.
 */
export function detectRuntime(): DetectedRuntime {
  if (isBunRuntime()) {
    return "bun";
  }
  const g = globalThis as Record<string, unknown>;
  if (typeof g.EdgeRuntime === "string") {
    return "vercel-edge";
  }
  const nav = g.navigator as { userAgent?: unknown } | undefined;
  if (
    typeof nav?.userAgent === "string" &&
    nav.userAgent.includes("Cloudflare-Workers")
  ) {
    return "cloudflare-workers";
  }
  if (typeof g.WebSocketPair === "function" && typeof g.caches === "object") {
    return "cloudflare-workers";
  }
  if (typeof g.Deno === "object" && g.Deno !== null) {
    return "deno";
  }
  const proc = g.process as
    | { versions?: Record<string, unknown> }
    | undefined;
  if (typeof proc?.versions?.node === "string") {
    return "node";
  }
  return "unknown";
}

/**
 * Returns `true` when running inside an isolated Edge runtime without local
 * POSIX disk / `Bun.serve` support (Cloudflare Workers, Vercel Edge, Deno Deploy).
 */
export function isEdgeRuntime(): boolean {
  const rt = detectRuntime();
  if (rt === "cloudflare-workers" || rt === "vercel-edge") {
    return true;
  }
  if (rt === "deno") {
    const g = globalThis as {
      Deno?: { env?: { get?: (k: string) => string | undefined } };
    };
    return Boolean(g.Deno?.env?.get?.("DENO_DEPLOYMENT_ID"));
  }
  return false;
}

/**
 * Returns `true` when the process appears to be running in any serverless or
 * edge environment (AWS Lambda, Vercel, Cloudflare Workers, Deno Deploy,
 * Google Cloud Run / Functions, Azure Functions, or inside an active
 * `ServerlessContextStorage` invocation).
 */
export function isServerlessEnvironment(): boolean {
  if (getAmbientEnv() !== undefined || isEdgeRuntime()) {
    return true;
  }
  const env = runtimeAllEnv();
  return Boolean(
    env.AWS_LAMBDA_FUNCTION_NAME ||
      env.AWS_LAMBDA_RUNTIME_API ||
      env.VERCEL ||
      env.K_SERVICE ||
      env.FUNCTIONS_WORKER_RUNTIME ||
      env.DENO_DEPLOYMENT_ID ||
      env.NETLIFY ||
      env.BUNEST_SERVERLESS === "1" ||
      env.BUNEST_SERVERLESS === "true",
  );
}

/**
 * Reads an environment variable from the active ambient serverless env first,
 * falling back to `Bun.env` / `process.env`.
 */
export function runtimeEnv(key: string): string | undefined {
  const ambient = getAmbientEnvValue(key);
  if (typeof ambient === "string") {
    return ambient;
  }
  if (isBunRuntime() && Bun.env) {
    const v = Bun.env[key];
    if (v !== undefined) return v;
  }
  if (typeof process !== "undefined" && process.env) {
    return process.env[key];
  }
  return undefined;
}

/**
 * Returns a shallow merged snapshot of runtime environment strings (`process.env`
 * / `Bun.env` overlaid with string entries from the active ambient serverless env).
 */
export function runtimeAllEnv(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  if (typeof process !== "undefined" && process.env) {
    for (const [k, v] of Object.entries(process.env)) {
      out[k] = v;
    }
  } else if (isBunRuntime() && Bun.env) {
    for (const [k, v] of Object.entries(Bun.env)) {
      out[k] = v;
    }
  }
  const ambient = getAmbientEnv();
  if (ambient) {
    for (const [k, v] of Object.entries(ambient)) {
      if (typeof v === "string") {
        out[k] = v;
      }
    }
  }
  return out;
}

/**
 * Creates a standardized Bunest serverless error carrying a stable `BUNEST_E*` code.
 */
const SERVERLESS_ERROR_NAMES: Readonly<
  Record<
    | "BUNEST_E060"
    | "BUNEST_E061"
    | "BUNEST_E062"
    | "BUNEST_E063"
    | "BUNEST_E064"
    | "BUNEST_E065",
    string
  >
> = {
  BUNEST_E060: "ServerlessColdStartException",
  BUNEST_E061: "ServerlessUnsupportedRuntimeException",
  BUNEST_E062: "ServerlessBindingNotFoundException",
  BUNEST_E063: "ServerlessTriggerNotFoundException",
  BUNEST_E064: "LambdaRuntimeApiException",
  BUNEST_E065: "ServerlessDeadlineExceededException",
};

export function createServerlessError(
  code:
    | "BUNEST_E060"
    | "BUNEST_E061"
    | "BUNEST_E062"
    | "BUNEST_E063"
    | "BUNEST_E064"
    | "BUNEST_E065",
  message: string,
  details?: Readonly<Record<string, unknown>>,
): Error & {
  readonly code: string;
  readonly details?: Readonly<Record<string, unknown>>;
} {
  const err = new Error(`[${code}] ${message}`) as Error & {
    code: string;
    details?: Readonly<Record<string, unknown>>;
  };
  err.name = SERVERLESS_ERROR_NAMES[code];
  err.code = code;
  if (details) {
    err.details = details;
  }
  return err;
}

// ============================================================================
// Encoding & Byte Utilities (Buffer-free, WinterTC safe)
// ============================================================================

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();

export function toUtf8Bytes(input: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof input === "string") {
    return UTF8_ENCODER.encode(input);
  }
  if (input instanceof Uint8Array) {
    return input;
  }
  return new Uint8Array(input);
}

export function fromUtf8Bytes(bytes: Uint8Array): string {
  return UTF8_DECODER.decode(bytes);
}

const HEX_CHARS = "0123456789abcdef";

export function encodeHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    out += HEX_CHARS[(b >>> 4) & 0x0f]! + HEX_CHARS[b & 0x0f]!;
  }
  return out;
}

const B64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
      "base64",
    );
  }
  let out = "";
  const len = bytes.length;
  let i = 0;
  while (i + 2 < len) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out +=
      B64_ALPHABET[(n >>> 18) & 63]! +
      B64_ALPHABET[(n >>> 12) & 63]! +
      B64_ALPHABET[(n >>> 6) & 63]! +
      B64_ALPHABET[n & 63]!;
    i += 3;
  }
  if (i < len) {
    const rem = len - i;
    const b0 = bytes[i]!;
    const b1 = rem === 2 ? bytes[i + 1]! : 0;
    const n = (b0 << 16) | (b1 << 8);
    out += B64_ALPHABET[(n >>> 18) & 63]! + B64_ALPHABET[(n >>> 12) & 63]!;
    out += rem === 2 ? B64_ALPHABET[(n >>> 6) & 63]! + "=" : "==";
  }
  return out;
}

export function decodeBase64(input: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(input, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(input);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function encodeDigest(
  bytes: Uint8Array,
  encoding: CompatHashEncoding = "hex",
): string {
  if (encoding === "hex") {
    return encodeHex(bytes);
  }
  const b64 = encodeBase64(bytes);
  if (encoding === "base64") {
    return b64;
  }
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ============================================================================
// Pure-TS Synchronous FIPS 180-4 SHA-256 & RFC 2104 HMAC-SHA256 Fallback
// (Only executed when `typeof Bun === "undefined"`, e.g. Cloudflare Workers)
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/**
 * Pure-TypeScript FIPS 180-4 SHA-256 returning 32 raw digest bytes.
 * Exported with `pure*` prefix so tests can verify byte-for-byte parity with `Bun.CryptoHasher`.
 */
export function pureSha256Bytes(data: Uint8Array): Uint8Array {
  const len = data.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = ((len + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15]!;
      const w2 = w[i - 2]!;
      const s0 =
        ((w15 >>> 7) | (w15 << 25)) ^
        ((w15 >>> 18) | (w15 << 14)) ^
        (w15 >>> 3);
      const s1 =
        ((w2 >>> 17) | (w2 << 15)) ^
        ((w2 >>> 19) | (w2 << 13)) ^
        (w2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 =
        ((e >>> 6) | (e << 26)) ^
        ((e >>> 11) | (e << 21)) ^
        ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 =
        ((a >>> 2) | (a << 30)) ^
        ((a >>> 13) | (a << 19)) ^
        ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const outView = new DataView(digest.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return digest;
}

/**
 * Pure-TypeScript RFC 2104 HMAC-SHA256 returning 32 raw digest bytes.
 */
export function pureHmacSha256Bytes(
  secret: Uint8Array,
  data: Uint8Array,
): Uint8Array {
  const blockSize = 64;
  const keyBlock = new Uint8Array(blockSize);
  const normalizedKey =
    secret.length > blockSize ? pureSha256Bytes(secret) : secret;
  keyBlock.set(normalizedKey, 0);

  const oKeyPad = new Uint8Array(blockSize + 32);
  const iKeyPad = new Uint8Array(blockSize + data.length);
  for (let i = 0; i < blockSize; i++) {
    const kb = keyBlock[i]!;
    oKeyPad[i] = kb ^ 0x5c;
    iKeyPad[i] = kb ^ 0x36;
  }
  iKeyPad.set(data, blockSize);
  const innerDigest = pureSha256Bytes(iKeyPad);
  oKeyPad.set(innerDigest, blockSize);
  return pureSha256Bytes(oKeyPad);
}

// ============================================================================
// IEEE 802.3 CRC32 & 64-bit FNV-1a Fallbacks
// ============================================================================

let crc32Table: Uint32Array | undefined;

function getCrc32Table(): Uint32Array {
  if (crc32Table) return crc32Table;
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  crc32Table = t;
  return t;
}

export function pureCrc32(bytes: Uint8Array): number {
  const table = getCrc32Table();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function pureFastHash64(bytes: Uint8Array, seed = 0n): bigint {
  const FNV_PRIME = 0x100000001b3n;
  const MASK_64 = 0xffffffffffffffffn;
  let hash = (0xcbf29ce484222325n ^ (seed & MASK_64)) & MASK_64;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]!);
    hash = (hash * FNV_PRIME) & MASK_64;
  }
  return hash;
}

// ============================================================================
// Runtime-Unified Primitives (Bun Fast Path -> WinterTC / Pure-TS Fallback)
// ============================================================================

export function runtimeSha256(
  input: string | Uint8Array,
  encoding: CompatHashEncoding = "hex",
): string {
  if (isBunRuntime() && typeof Bun.CryptoHasher === "function") {
    return Bun.CryptoHasher.hash("sha256", input, encoding);
  }
  return encodeDigest(pureSha256Bytes(toUtf8Bytes(input)), encoding);
}

export function runtimeHmacSha256(
  secret: string | Uint8Array,
  data: string | Uint8Array,
  encoding: CompatHashEncoding = "hex",
): string {
  if (isBunRuntime() && typeof Bun.CryptoHasher === "function") {
    return new Bun.CryptoHasher("sha256", secret).update(data).digest(encoding);
  }
  return encodeDigest(
    pureHmacSha256Bytes(toUtf8Bytes(secret), toUtf8Bytes(data)),
    encoding,
  );
}

export function runtimeCrc32(input: string | Uint8Array | ArrayBuffer): number {
  if (isBunRuntime() && typeof Bun.hash?.crc32 === "function") {
    return Bun.hash.crc32(input);
  }
  return pureCrc32(toUtf8Bytes(input));
}

export function runtimeFastHash(
  input: string | Uint8Array | ArrayBuffer,
  seed?: bigint,
): bigint {
  if (isBunRuntime() && typeof Bun.hash?.xxHash64 === "function") {
    return seed !== undefined
      ? Bun.hash.xxHash64(input, seed)
      : Bun.hash.xxHash64(input);
  }
  return pureFastHash64(toUtf8Bytes(input), seed);
}

export function runtimeInspect(
  value: unknown,
  options?: { colors?: boolean; compact?: boolean; depth?: number; sorted?: boolean },
): string {
  if (isBunRuntime() && typeof Bun.inspect === "function") {
    return Bun.inspect(
      value,
      options as Parameters<typeof Bun.inspect>[1],
    );
  }
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof RegExp) return value.toString();
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(
      value,
      (_k, v) => {
        if (typeof v === "bigint") return `${v}n`;
        if (typeof v === "object" && v !== null) {
          if (seen.has(v)) return "[Circular]";
          seen.add(v);
        }
        return v;
      },
      options?.compact ? undefined : 2,
    );
  } catch {
    return Object.prototype.toString.call(value);
  }
}

export function runtimeNanoseconds(): number {
  if (isBunRuntime() && typeof Bun.nanoseconds === "function") {
    return Bun.nanoseconds();
  }
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return Math.trunc(performance.now() * 1_000_000);
  }
  return Date.now() * 1_000_000;
}

export function runtimeSleep(ms: number): Promise<void> {
  if (isBunRuntime() && typeof Bun.sleep === "function") {
    return Bun.sleep(ms);
  }
  if (ms <= 0) {
    return new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function runtimePeek<T>(value: T | Promise<T>): T | Promise<T> {
  if (isBunRuntime() && typeof Bun.peek === "function") {
    return Bun.peek(value);
  }
  return value;
}

export function runtimeIsPromiseFulfilled(promise: Promise<unknown>): boolean {
  if (isBunRuntime() && typeof Bun.peek?.status === "function") {
    return Bun.peek.status(promise) === "fulfilled";
  }
  return false;
}

/**
 * Generates an RFC 9562 UUIDv7 using `Bun.randomUUIDv7()` on Bun and a pure
 * WebCrypto (`crypto.getRandomValues`) monotonic fallback on Edge runtimes.
 */
let lastUuidv7Ms = 0;
let lastUuidv7Seq = 0;

export function pureUuidv7(): string {
  let nowMs = Date.now();
  const rand = new Uint8Array(10);
  crypto.getRandomValues(rand);
  if (nowMs <= lastUuidv7Ms) {
    nowMs = lastUuidv7Ms;
    lastUuidv7Seq = (lastUuidv7Seq + 1) & 0x0fff;
    if (lastUuidv7Seq === 0) {
      nowMs += 1;
      lastUuidv7Ms = nowMs;
    }
  } else {
    lastUuidv7Ms = nowMs;
    lastUuidv7Seq = (((rand[0]! & 0x0f) << 8) | rand[1]!) & 0x0fff;
  }

  const bytes = new Uint8Array(16);
  const hi = Math.floor(nowMs / 0x10000);
  const lo = nowMs % 0x10000;
  bytes[0] = (hi >>> 24) & 0xff;
  bytes[1] = (hi >>> 16) & 0xff;
  bytes[2] = (hi >>> 8) & 0xff;
  bytes[3] = hi & 0xff;
  bytes[4] = (lo >>> 8) & 0xff;
  bytes[5] = lo & 0xff;
  bytes[6] = 0x70 | ((lastUuidv7Seq >>> 8) & 0x0f);
  bytes[7] = lastUuidv7Seq & 0xff;
  bytes[8] = 0x80 | (rand[2]! & 0x3f);
  bytes.set(rand.subarray(3, 10), 9);

  const hex = encodeHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function runtimeUuidv7(): string {
  if (isBunRuntime() && typeof Bun.randomUUIDv7 === "function") {
    return Bun.randomUUIDv7();
  }
  return pureUuidv7();
}

export function runtimeDeepEquals(
  a: unknown,
  b: unknown,
  strict = true,
): boolean {
  if (isBunRuntime() && typeof Bun.deepEquals === "function") {
    return Bun.deepEquals(a, b, strict);
  }
  return pureDeepEquals(a, b, new WeakMap<object, object>());
}

function pureDeepEquals(
  a: unknown,
  b: unknown,
  visited: WeakMap<object, object>,
): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    a === null ||
    typeof b !== "object" ||
    b === null
  ) {
    return false;
  }
  if (visited.get(a) === b) return true;
  visited.set(a, b);
  if (a instanceof Date && b instanceof Date) {
    return Object.is(a.getTime(), b.getTime());
  }
  if (a instanceof RegExp && b instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    if (a.byteLength !== b.byteLength) return false;
    const ua = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const ub = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 0; i < ua.length; i++) {
      if (ua[i] !== ub[i]) return false;
    }
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!pureDeepEquals(a[i], b[i], visited)) return false;
    }
    return true;
  }
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) {
      if (!b.has(k) || !pureDeepEquals(v, b.get(k), visited)) return false;
    }
    return true;
  }
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) {
      if (!b.has(v)) return false;
    }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (
      !pureDeepEquals(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        visited,
      )
    ) {
      return false;
    }
  }
  return true;
}

export async function runtimeStreamToBytes(
  stream: ReadableStream,
): Promise<Uint8Array<ArrayBuffer>> {
  if (isBunRuntime() && typeof Bun.readableStreamToBytes === "function") {
    return Promise.resolve(Bun.readableStreamToBytes(stream));
  }
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export async function runtimeStreamToText(
  stream: ReadableStream,
): Promise<string> {
  if (isBunRuntime() && typeof Bun.readableStreamToText === "function") {
    return Promise.resolve(Bun.readableStreamToText(stream));
  }
  return new Response(stream).text();
}

export async function runtimeStreamToJson<T = unknown>(
  stream: ReadableStream,
): Promise<T> {
  if (isBunRuntime() && typeof Bun.readableStreamToJSON === "function") {
    return (await Bun.readableStreamToJSON(stream)) as T;
  }
  return (await new Response(stream).json()) as T;
}

export function runtimeConcatBytes(
  chunks: readonly (Uint8Array | ArrayBuffer)[],
): Uint8Array {
  if (chunks.length === 0) {
    return new Uint8Array(0);
  }
  if (isBunRuntime() && typeof Bun.concatArrayBuffers === "function") {
    return new Uint8Array(
      Bun.concatArrayBuffers(chunks as (Uint8Array | ArrayBuffer)[]),
    );
  }
  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    total += c instanceof Uint8Array ? c.byteLength : c.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    const view = c instanceof Uint8Array ? c : new Uint8Array(c);
    merged.set(view, offset);
    offset += view.byteLength;
  }
  return merged;
}

/**
 * Compresses bytes using Web Standard `CompressionStream` (`gzip` / `deflate`),
 * used as fallback on Edge runtimes where `Bun.gzipSync` / `Bun.deflateSync` are absent.
 */
export async function webCompressBytes(
  data: Uint8Array,
  format: "gzip" | "deflate",
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof CompressionStream !== "function") {
    throw createServerlessError(
      "BUNEST_E061",
      `CompressionStream("${format}") is unavailable in the current runtime.`,
      { encoding: format },
    );
  }
  const cs = new CompressionStream(format);
  const writer = cs.writable.getWriter();
  const writePromise = writer
    .write(data as unknown as Uint8Array<ArrayBuffer>)
    .then(() => writer.close());
  const readPromise = runtimeStreamToBytes(cs.readable);
  const [, bytes] = await Promise.all([writePromise, readPromise]);
  return bytes;
}
