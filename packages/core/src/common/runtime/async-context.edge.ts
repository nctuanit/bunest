/**
 * Zero-`node:*` WinterTC / Edge Async Context adapter (ADR-021).
 *
 * Selected via `package.json#imports` (`#runtime/async-context`) when external
 * bundlers target `"browser"`, `"workerd"`, or `"edge-light"` so published
 * `@bunest/core/dist` bundles with zero static `node:async_hooks` errors.
 *
 * Runtime resolution order:
 * 1. TC39 `globalThis.AsyncContext.Variable` when natively available.
 * 2. Runtime `process.getBuiltinModule("node:async_hooks").AsyncLocalStorage`
 *    (available in Cloudflare Workers `nodejs_compat`, Deno Deploy, Node 22.3+, Bun)
 *    without emitting any static `node:async_hooks` import specifier.
 * 3. Synchronous stack fallback for pure browser / minimal V8 isolates.
 */

interface Tc39AsyncContextVariable<T> {
  run<R, TArgs extends unknown[]>(
    value: T | undefined,
    callback: (...args: TArgs) => R,
    ...args: TArgs
  ): R;
  get(): T | undefined;
}

interface Tc39AsyncContextNamespace {
  Variable?: new <T>(options?: {
    name?: string;
    defaultValue?: T;
  }) => Tc39AsyncContextVariable<T>;
}

interface NativeAsyncLocalStorage<T> {
  getStore(): T | undefined;
  run<R>(store: T, callback: () => R): R;
  enterWith(store: T): void;
  exit<R>(callback: () => R): R;
  disable(): void;
}

interface NativeAsyncLocalStorageConstructor {
  new <T>(): NativeAsyncLocalStorage<T>;
  snapshot?(): <R, TArgs extends unknown[]>(
    fn: (...args: TArgs) => R,
    ...args: TArgs
  ) => R;
  bind?<Func extends (...args: never[]) => unknown>(fn: Func): Func;
}

interface ProcessWithBuiltinModule {
  getBuiltinModule?: (id: string) => unknown;
}

let cachedNativeAlsCtor: NativeAsyncLocalStorageConstructor | null | undefined;

function getNativeAsyncLocalStorageCtor():
  | NativeAsyncLocalStorageConstructor
  | undefined {
  if (cachedNativeAlsCtor !== undefined) {
    return cachedNativeAlsCtor ?? undefined;
  }
  try {
    const proc = (
      globalThis as { process?: ProcessWithBuiltinModule }
    ).process;
    if (proc && typeof proc.getBuiltinModule === "function") {
      // Dynamic specifier keeps zero static `node:*` imports for pure Edge bundlers.
      const mod = proc.getBuiltinModule("node:" + "async_hooks") as
        | { AsyncLocalStorage?: NativeAsyncLocalStorageConstructor }
        | undefined;
      if (mod && typeof mod.AsyncLocalStorage === "function") {
        cachedNativeAlsCtor = mod.AsyncLocalStorage;
        return cachedNativeAlsCtor;
      }
    }
  } catch {
    // Pure browser / restricted isolate without builtin module access.
  }
  cachedNativeAlsCtor = null;
  return undefined;
}

export interface ContextStorageLike<T> {
  getStore(): T | undefined;
  run<R>(store: T, callback: () => R): R;
  enterWith?(store: T): void;
  exit?<R>(callback: () => R): R;
  disable?(): void;
}

export class ContextStorage<T> implements ContextStorageLike<T> {
  private readonly tc39Var?: Tc39AsyncContextVariable<T>;
  private readonly als?: NativeAsyncLocalStorage<T>;
  private readonly stack?: Array<T | undefined>;
  private enteredStore: T | undefined;
  private hasEntered = false;

  constructor() {
    const asyncCtx = (
      globalThis as { AsyncContext?: Tc39AsyncContextNamespace }
    ).AsyncContext;
    if (asyncCtx && typeof asyncCtx.Variable === "function") {
      this.tc39Var = new asyncCtx.Variable<T>();
      return;
    }
    const AlsCtor = getNativeAsyncLocalStorageCtor();
    if (AlsCtor) {
      this.als = new AlsCtor<T>();
      return;
    }
    this.stack = [];
  }

  getStore(): T | undefined {
    if (this.tc39Var) {
      return this.tc39Var.get();
    }
    if (this.als) {
      return this.als.getStore();
    }
    const stack = this.stack!;
    if (stack.length > 0) {
      return stack[stack.length - 1];
    }
    return this.hasEntered ? this.enteredStore : undefined;
  }

  run<R>(store: T, callback: () => R): R {
    if (this.tc39Var) {
      return this.tc39Var.run(store, callback);
    }
    if (this.als) {
      return this.als.run(store, callback);
    }
    const stack = this.stack!;
    stack.push(store);
    try {
      return callback();
    } finally {
      stack.pop();
    }
  }

  enterWith(store: T): void {
    if (this.als) {
      this.als.enterWith(store);
      return;
    }
    if (this.tc39Var) {
      throw new Error(
        "ContextStorage.enterWith() is not supported when backed by TC39 AsyncContext.Variable; use run() instead.",
      );
    }
    this.enteredStore = store;
    this.hasEntered = true;
  }

  exit<R>(callback: () => R): R {
    if (this.tc39Var) {
      return this.tc39Var.run(undefined, callback);
    }
    if (this.als) {
      return this.als.exit(callback);
    }
    const stack = this.stack!;
    stack.push(undefined);
    try {
      return callback();
    } finally {
      stack.pop();
    }
  }

  disable(): void {
    if (this.als) {
      this.als.disable();
      return;
    }
    if (this.stack) {
      this.stack.length = 0;
      this.enteredStore = undefined;
      this.hasEntered = false;
    }
  }

  static snapshot(): <R, TArgs extends unknown[]>(
    fn: (...args: TArgs) => R,
    ...args: TArgs
  ) => R {
    const AlsCtor = getNativeAsyncLocalStorageCtor();
    if (AlsCtor && typeof AlsCtor.snapshot === "function") {
      return AlsCtor.snapshot();
    }
    return <R, TArgs extends unknown[]>(
      fn: (...args: TArgs) => R,
      ...args: TArgs
    ): R => fn(...args);
  }

  static bind<Func extends (...args: never[]) => unknown>(fn: Func): Func {
    const AlsCtor = getNativeAsyncLocalStorageCtor();
    if (AlsCtor && typeof AlsCtor.bind === "function") {
      return AlsCtor.bind(fn);
    }
    return fn;
  }
}
