import { Injectable, Scope } from "@bunest/core";

let transientCounter = 0;

@Injectable({ scope: Scope.TRANSIENT })
export class TransientTokenService {
  public readonly instanceId = `tr_${++transientCounter}`;
}
