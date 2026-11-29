import type {
  Logger,
  Subscribable,
  SubscribableObserver,
  Unsubscribable,
} from "@bunest/core";

interface SubscriberEntry<T> {
  next?: (value: T) => void;
  complete?: () => void;
}

interface AsyncQueueState<T> {
  readonly buffer: T[];
  readonly waiters: Array<(result: IteratorResult<T, undefined>) => void>;
  closed: boolean;
}

export interface BroadcastEventSubjectOptions<T> {
  readonly formatNextError?: (value: T) => string;
  readonly completeErrorMessage?: string;
}

/**
 * Internal zero-RxJS push stream (ADR-008) exposing both `Subscribable<T>`
 * (`.subscribe(...)`) and `AsyncIterable<T>` (`for await (...)`).
 */
export class BroadcastEventSubject<T> {
  private readonly subscribers = new Set<SubscriberEntry<T>>();
  private readonly iterators = new Set<AsyncQueueState<T>>();
  private completed = false;
  private readonly formatNextError: (value: T) => string;
  private readonly completeErrorMessage: string;

  constructor(
    private readonly logger: Logger,
    options: BroadcastEventSubjectOptions<T> = {},
  ) {
    this.formatNextError =
      options.formatNextError ?? (() => "Event subscriber threw");
    this.completeErrorMessage =
      options.completeErrorMessage ??
      "Event subscriber completion handler threw";
  }

  next(value: T): void {
    if (this.completed) {
      return;
    }
    for (const entry of [...this.subscribers]) {
      try {
        entry.next?.(value);
      } catch (error) {
        this.logger.error(
          this.formatNextError(value),
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    for (const state of [...this.iterators]) {
      if (state.closed) {
        continue;
      }
      const waiter = state.waiters.shift();
      if (waiter) {
        waiter({ value, done: false });
      } else {
        state.buffer.push(value);
      }
    }
  }

  complete(): void {
    if (this.completed) {
      return;
    }
    this.completed = true;
    const active = [...this.subscribers];
    this.subscribers.clear();
    for (const entry of active) {
      try {
        entry.complete?.();
      } catch (error) {
        this.logger.error(
          this.completeErrorMessage,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    const openIterators = [...this.iterators];
    this.iterators.clear();
    for (const state of openIterators) {
      state.closed = true;
      while (state.waiters.length > 0) {
        state.waiters.shift()!({
          value: undefined,
          done: true,
        });
      }
    }
  }

  asSubscribable(): Subscribable<T> & AsyncIterable<T> {
    return {
      subscribe: (
        observerOrNext?: SubscribableObserver<T> | ((value: T) => void),
        _error?: (err: unknown) => void,
        complete?: () => void,
      ): Unsubscribable => {
        const nextFn =
          typeof observerOrNext === "function"
            ? observerOrNext
            : observerOrNext?.next?.bind(observerOrNext);
        const completeFn =
          typeof observerOrNext === "function"
            ? complete
            : (observerOrNext?.complete?.bind(observerOrNext) ?? complete);

        if (this.completed) {
          try {
            completeFn?.();
          } catch (error) {
            this.logger.error(
              this.completeErrorMessage,
              error instanceof Error ? error.stack : String(error),
            );
          }
          return { unsubscribe() {} };
        }

        const entry: SubscriberEntry<T> = {
          next: nextFn,
          complete: completeFn,
        };
        this.subscribers.add(entry);

        let active = true;
        return {
          unsubscribe: () => {
            if (!active) {
              return;
            }
            active = false;
            this.subscribers.delete(entry);
          },
        };
      },
      [Symbol.asyncIterator]: (): AsyncIterableIterator<T, undefined> => {
        const state: AsyncQueueState<T> = {
          buffer: [],
          waiters: [],
          closed: this.completed,
        };

        if (!this.completed) {
          this.iterators.add(state);
        }

        const closeState = () => {
          if (state.closed) {
            return;
          }
          state.closed = true;
          this.iterators.delete(state);
          while (state.waiters.length > 0) {
            state.waiters.shift()!({
              value: undefined,
              done: true,
            });
          }
        };

        const iterator: AsyncIterableIterator<T, undefined> = {
          [Symbol.asyncIterator]() {
            return iterator;
          },
          next(): Promise<IteratorResult<T, undefined>> {
            if (state.buffer.length > 0) {
              return Promise.resolve({
                value: state.buffer.shift()!,
                done: false,
              });
            }
            if (state.closed) {
              return Promise.resolve({
                value: undefined,
                done: true,
              });
            }
            return new Promise<IteratorResult<T, undefined>>((resolve) => {
              state.waiters.push(resolve);
            });
          },
          return(): Promise<IteratorResult<T, undefined>> {
            closeState();
            return Promise.resolve({
              value: undefined,
              done: true,
            });
          },
          throw(err?: unknown): Promise<IteratorResult<T, undefined>> {
            closeState();
            return Promise.reject(err);
          },
        };

        return iterator;
      },
    };
  }
}
