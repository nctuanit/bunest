import { Injectable, NotFoundException } from "@bunest/core";
import type { ShortLink } from "./shortener.schemas";

@Injectable()
export class ShortenerService {
  private readonly links = new Map<string, ShortLink>();
  private seq = 1;

  shorten(url: string, customCode?: string): ShortLink {
    const code = customCode ?? `b${this.seq++}`;
    const entry: ShortLink = { code, url, hits: 0 };
    this.links.set(code, entry);
    return entry;
  }

  resolve(code: string): ShortLink {
    const entry = this.links.get(code);
    if (!entry) {
      throw new NotFoundException(`Short code "${code}" not found`);
    }
    entry.hits += 1;
    return { ...entry };
  }

  list(): ShortLink[] {
    return [...this.links.values()];
  }
}
