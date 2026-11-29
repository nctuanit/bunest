/**
 * Zero-`node:*` Edge stub for `fs-runtime.ts` (ADR-021).
 *
 * Selected automatically by `bunest build --preset=cloudflare` and
 * `bunest build --preset=deno-deploy` so Edge V8 isolate bundles contain zero
 * `node:fs` or `node:child_process` imports.
 */
import { createServerlessError } from "./runtime-compat";

export interface FsStats {
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
  readonly size: number;
  readonly mtimeMs: number;
  readonly mtime: Date;
  readonly birthtimeMs: number;
  readonly birthtime: Date;
  readonly mode: number;
  readonly dev: number;
  readonly ino: number;
}

export interface FsDirent {
  readonly name: string;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

export interface FsWatcher {
  close(): void;
  on(event: string, listener: (...args: any[]) => void): FsWatcher;
  off?(event: string, listener: (...args: any[]) => void): FsWatcher;
  unref?(): FsWatcher;
  ref?(): FsWatcher;
}

export interface FsStatFs {
  readonly type: number;
  readonly bsize: number;
  readonly blocks: number;
  readonly bfree: number;
  readonly bavail: number;
  readonly files: number;
  readonly ffree: number;
}

export interface FsFileHandle {
  write(data: Uint8Array | string): Promise<{ bytesWritten: number }>;
  writeFile(data: Uint8Array | string): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
  stat(): Promise<FsStats>;
}

export interface FsWatchOptions {
  readonly recursive?: boolean;
  readonly persistent?: boolean;
  readonly signal?: AbortSignal;
}

export interface FsRemoveOptions {
  readonly recursive?: boolean;
  readonly force?: boolean;
}

export interface FsMkdirOptions {
  readonly recursive?: boolean;
  readonly mode?: number;
}

export interface SubprocessOptions {
  readonly cwd?: string;
  readonly env?: Record<string, string | undefined>;
  readonly stdin?: string;
  readonly timeoutMs?: number;
}

export interface SubprocessResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

function unsupportedFs(op: string, path?: string): never {
  throw createServerlessError(
    "BUNEST_E061",
    `Filesystem/subprocess operation "${op}"${path ? ` (${path})` : ""} is not supported in Edge isolate runtimes. Use CloudflareR2Disk, S3Disk, D1OrmDriver, or static build manifests instead.`,
    { operation: op, ...(path ? { path } : {}) },
  );
}

export function ensureDir(
  path: string,
  _options: FsMkdirOptions = { recursive: true },
): Promise<string | undefined> {
  return Promise.reject(unsupportedFsError("ensureDir", path));
}

function unsupportedFsError(op: string, path?: string): Error {
  return createServerlessError(
    "BUNEST_E061",
    `Filesystem/subprocess operation "${op}"${path ? ` (${path})` : ""} is not supported in Edge isolate runtimes. Use CloudflareR2Disk, S3Disk, D1OrmDriver, or static build manifests instead.`,
    { operation: op, ...(path ? { path } : {}) },
  );
}

export function removePath(
  path: string,
  _options?: FsRemoveOptions,
): Promise<void> {
  return Promise.reject(unsupportedFsError("removePath", path));
}

export function removeEmptyDir(path: string): Promise<void> {
  return Promise.reject(unsupportedFsError("removeEmptyDir", path));
}

export function readDirEntries(path: string): Promise<FsDirent[]> {
  return Promise.reject(unsupportedFsError("readDirEntries", path));
}

export function readDirNames(path: string): Promise<string[]> {
  return Promise.reject(unsupportedFsError("readDirNames", path));
}

export function statPath(path: string): Promise<FsStats> {
  return Promise.reject(unsupportedFsError("statPath", path));
}

export function lstatPath(path: string): Promise<FsStats> {
  return Promise.reject(unsupportedFsError("lstatPath", path));
}

export function realpathOf(path: string): Promise<string> {
  return Promise.resolve(path);
}

export function realpathSyncOf(path: string): string {
  return path;
}

export function renamePath(oldPath: string, _newPath: string): Promise<void> {
  return Promise.reject(unsupportedFsError("renamePath", oldPath));
}

export function statFs(path: string): Promise<FsStatFs> {
  return Promise.reject(unsupportedFsError("statFs", path));
}

export function watchPath(
  path: string,
  _optionsOrListener?:
    | FsWatchOptions
    | ((eventType: string, filename: string | null) => void),
  _listener?: (eventType: string, filename: string | null) => void,
): FsWatcher {
  unsupportedFs("watchPath", path);
}

export function writeExclusiveFile(
  path: string,
  _data: string | Uint8Array,
): Promise<void> {
  return Promise.reject(unsupportedFsError("writeExclusiveFile", path));
}

export function mkdirSyncPath(
  path: string,
  _options: FsMkdirOptions = { recursive: true },
): string | undefined {
  unsupportedFs("mkdirSyncPath", path);
}

export function existsSyncPath(_path: string): boolean {
  return false;
}

export function statSyncPath(path: string): FsStats {
  unsupportedFs("statSyncPath", path);
}

export function readDirSyncEntries(path: string): FsDirent[] {
  unsupportedFs("readDirSyncEntries", path);
}

export function readDirSyncNames(path: string): string[] {
  unsupportedFs("readDirSyncNames", path);
}

export function readTextSync(path: string): string {
  unsupportedFs("readTextSync", path);
}

export function writeTextSync(
  path: string,
  _content: string | Uint8Array,
): void {
  unsupportedFs("writeTextSync", path);
}

export function openFileHandle(
  path: string,
  _flags: string | number = "r",
  _mode?: number,
): Promise<FsFileHandle> {
  return Promise.reject(unsupportedFsError("openFileHandle", path));
}

export function runSubprocess(
  cmd: readonly string[],
  _options: SubprocessOptions = {},
): Promise<SubprocessResult> {
  return Promise.reject(unsupportedFsError("runSubprocess", cmd.join(" ")));
}

export function invokeBunServe<TServer = unknown>(_options: unknown): TServer {
  throw createServerlessError(
    "BUNEST_E061",
    'API "Bun.serve()" is not available on Edge runtimes (Cloudflare Workers / Deno Deploy). Export a Web Fetch handler via `@bunest/core/serverless` instead of calling `app.listen()`.',
  );
}
