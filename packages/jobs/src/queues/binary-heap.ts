/**
 * Lightweight zero-dependency binary min-heap.
 * `isBefore(a, b)` returns `true` when `a` must be popped before `b`.
 */
export class BinaryHeap<T> {
  readonly items: T[] = [];

  constructor(
    private readonly isBefore: (a: T, b: T) => boolean,
    private readonly onIndexChange?: (item: T, index: number) => void,
  ) {}

  get size(): number {
    return this.items.length;
  }

  isEmpty(): boolean {
    return this.items.length === 0;
  }

  peek(): T | undefined {
    return this.items[0];
  }

  push(item: T): void {
    const idx = this.items.length;
    this.items.push(item);
    this.onIndexChange?.(item, idx);
    this.siftUp(idx);
  }

  pop(): T | undefined {
    const len = this.items.length;
    if (len === 0) {
      return undefined;
    }
    const top = this.items[0]!;
    this.onIndexChange?.(top, -1);
    const last = this.items.pop()!;
    if (len > 1) {
      this.items[0] = last;
      this.onIndexChange?.(last, 0);
      this.siftDown(0);
    }
    return top;
  }

  removeAt(index: number): T | undefined {
    const len = this.items.length;
    if (index < 0 || index >= len) {
      return undefined;
    }
    const removed = this.items[index]!;
    this.onIndexChange?.(removed, -1);
    const last = this.items.pop()!;
    if (index < len - 1) {
      this.items[index] = last;
      this.onIndexChange?.(last, index);
      const afterUp = this.siftUp(index);
      if (afterUp === index) {
        this.siftDown(index);
      }
    }
    return removed;
  }

  drain(): T[] {
    const all = this.items.splice(0);
    if (this.onIndexChange) {
      for (let i = 0; i < all.length; i += 1) {
        this.onIndexChange(all[i]!, -1);
      }
    }
    return all;
  }

  clear(): void {
    if (this.onIndexChange) {
      for (let i = 0; i < this.items.length; i += 1) {
        this.onIndexChange(this.items[i]!, -1);
      }
    }
    this.items.length = 0;
  }

  private siftUp(idx: number): number {
    const items = this.items;
    const item = items[idx]!;
    const isBefore = this.isBefore;
    const onIndexChange = this.onIndexChange;
    if (onIndexChange) {
      while (idx > 0) {
        const parentIdx = (idx - 1) >>> 1;
        const parent = items[parentIdx]!;
        if (!isBefore(item, parent)) {
          break;
        }
        items[idx] = parent;
        onIndexChange(parent, idx);
        idx = parentIdx;
      }
      items[idx] = item;
      onIndexChange(item, idx);
    } else {
      while (idx > 0) {
        const parentIdx = (idx - 1) >>> 1;
        const parent = items[parentIdx]!;
        if (!isBefore(item, parent)) {
          break;
        }
        items[idx] = parent;
        idx = parentIdx;
      }
      items[idx] = item;
    }
    return idx;
  }

  private siftDown(idx: number): void {
    const items = this.items;
    const len = items.length;
    const item = items[idx]!;
    const isBefore = this.isBefore;
    const onIndexChange = this.onIndexChange;
    const half = len >>> 1;
    if (onIndexChange) {
      while (idx < half) {
        let bestIdx = (idx << 1) + 1;
        let best = items[bestIdx]!;
        const rightIdx = bestIdx + 1;
        if (rightIdx < len) {
          const right = items[rightIdx]!;
          if (isBefore(right, best)) {
            bestIdx = rightIdx;
            best = right;
          }
        }
        if (!isBefore(best, item)) {
          break;
        }
        items[idx] = best;
        onIndexChange(best, idx);
        idx = bestIdx;
      }
      items[idx] = item;
      onIndexChange(item, idx);
    } else {
      while (idx < half) {
        let bestIdx = (idx << 1) + 1;
        let best = items[bestIdx]!;
        const rightIdx = bestIdx + 1;
        if (rightIdx < len) {
          const right = items[rightIdx]!;
          if (isBefore(right, best)) {
            bestIdx = rightIdx;
            best = right;
          }
        }
        if (!isBefore(best, item)) {
          break;
        }
        items[idx] = best;
        idx = bestIdx;
      }
      items[idx] = item;
    }
  }
}
