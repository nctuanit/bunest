import {
  dirname,
  ensureDir,
  join,
  mkdirSyncPath,
  realpathSyncOf,
  removePath,
  statPath,
  writeTextSync,
} from "@bunest/core";
import type { CliIO } from "../src";

export function getTmpDir(): string {
  return Bun.env.TMPDIR ?? Bun.env.TEMP ?? Bun.env.TMP ?? "/tmp";
}

export interface CapturedIO {
  readonly io: CliIO;
  readonly stdout: string[];
  readonly stderr: string[];
}

export function createCapturedIO(cwd?: string): CapturedIO {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      cwd,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    },
  };
}

export const createSilentIO = createCapturedIO;

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await statPath(filePath);
    return true;
  } catch {
    return false;
  }
}

export interface TempDirOptions {
  readonly baseDir?: string;
  readonly realpath?: boolean;
  readonly track?: string[];
}

export async function makeTempDir(
  prefix: string,
  options: TempDirOptions = {},
): Promise<string> {
  const base = options.baseDir ?? getTmpDir();
  const rawDir = join(base, `${prefix}${crypto.randomUUID().slice(0, 8)}`);
  await ensureDir(rawDir);
  const dir = options.realpath ? realpathSyncOf(rawDir) : rawDir;
  options.track?.push(dir);
  return dir;
}

export function makeTempDirSync(
  prefix: string,
  options: Omit<TempDirOptions, "realpath"> = {},
): string {
  const base = options.baseDir ?? getTmpDir();
  const dir = join(base, `${prefix}${crypto.randomUUID().slice(0, 8)}`);
  mkdirSyncPath(dir, { recursive: true });
  options.track?.push(dir);
  return dir;
}

export async function createTempProject(
  files: Readonly<Record<string, string>>,
  prefix = "bunest-test-",
  options: Omit<TempDirOptions, "realpath"> = {},
): Promise<string> {
  const dir = await makeTempDir(prefix, options);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    await ensureDir(dirname(abs));
    await Bun.write(abs, content);
  }
  return dir;
}

export function createTempProjectSync(
  files: Readonly<Record<string, string>>,
  prefix = "bunest-test-",
  options: Omit<TempDirOptions, "realpath"> = {},
): string {
  const dir = makeTempDirSync(prefix, options);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSyncPath(dirname(abs), { recursive: true });
    writeTextSync(abs, content);
  }
  return dir;
}

export async function cleanupTempDirs(dirs: string[]): Promise<void> {
  while (dirs.length > 0) {
    const dir = dirs.pop()!;
    await removePath(dir, { recursive: true, force: true });
  }
}
