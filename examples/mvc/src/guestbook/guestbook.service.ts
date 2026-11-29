import { Injectable } from "@bunest/core";

export interface GuestbookEntry {
  readonly author: string;
  readonly text: string;
}

@Injectable()
export class GuestbookService {
  private readonly entries: GuestbookEntry[] = [
    { author: "Ada", text: "Welcome to Bunest MVC!" },
  ];

  findAll(): GuestbookEntry[] {
    return [...this.entries];
  }

  add(authorInput?: string, textInput?: string): void {
    const author = String(authorInput ?? "Anonymous").trim();
    const text = String(textInput ?? "").trim();
    if (text.length > 0) {
      this.entries.push({ author, text });
    }
  }
}
