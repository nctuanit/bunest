import type {
  StorageHttpRequest,
  StorageServerRef,
} from "../interfaces/storage-types";
import type { Storage } from "../storage.service";

const serverRegistry = new WeakMap<object, Storage>();
let latestStorage: Storage | undefined;

export function registerServer(instance: object, storage: Storage): void {
  serverRegistry.set(instance, storage);
  latestStorage = storage;
}

export function unregisterServer(instance: object, storage: Storage): void {
  if (serverRegistry.get(instance) === storage) {
    serverRegistry.delete(instance);
  }
  if (latestStorage === storage) {
    latestStorage = undefined;
  }
}

function lookupServerChain(
  start: StorageServerRef | undefined,
): Storage | undefined {
  let current: StorageServerRef | undefined = start;
  while (current && typeof current === "object") {
    const found = serverRegistry.get(current);
    if (found) return found;
    current = current.parent;
  }
  return undefined;
}

export function storageForRequest(
  req: StorageHttpRequest | undefined,
): Storage | undefined {
  if (req && typeof req === "object" && !(req instanceof Request)) {
    const fromApp = lookupServerChain(req.app);
    if (fromApp) return fromApp;

    const fromServer = lookupServerChain(req.server);
    if (fromServer) return fromServer;

    const socketServer = req.socket?.server;
    if (socketServer && typeof socketServer === "object") {
      const found = serverRegistry.get(socketServer);
      if (found) return found;
    }
  }
  return latestStorage;
}
