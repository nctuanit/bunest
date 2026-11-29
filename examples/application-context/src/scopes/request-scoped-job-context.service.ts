import { Injectable, Scope } from "@bunest/core";

let requestCounter = 0;

@Injectable({ scope: Scope.REQUEST })
export class RequestScopedJobContext {
  public readonly contextSeq = ++requestCounter;
  private readonly steps: string[] = [];

  record(step: string): void {
    this.steps.push(step);
  }

  getSteps(): string[] {
    return [...this.steps];
  }
}
