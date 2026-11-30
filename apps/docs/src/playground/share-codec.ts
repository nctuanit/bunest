import type { PlaygroundFile, PlaygroundHttpRequestInput } from "./protocol";

export interface ShareablePlaygroundState {
  readonly v: 1;
  readonly presetId: string;
  readonly activeFile?: string;
  readonly files: readonly PlaygroundFile[];
  readonly request?: PlaygroundHttpRequestInput;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(input.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function compressDeflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await writer.write(copy);
  await writer.close();
  const ab = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(ab);
}

async function decompressDeflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await writer.write(copy);
  await writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

export async function encodeShareState(
  state: ShareablePlaygroundState,
): Promise<string> {
  const json = JSON.stringify(state);
  const utf8 = new TextEncoder().encode(json);
  if (typeof CompressionStream === "function") {
    try {
      const compressed = await compressDeflateRaw(utf8);
      return `z.${bytesToBase64Url(compressed)}`;
    } catch {
      // Fall back to uncompressed base64url
    }
  }
  return `u.${bytesToBase64Url(utf8)}`;
}

export async function decodeShareState(
  encoded: string,
): Promise<ShareablePlaygroundState | null> {
  const trimmed = encoded.trim();
  if (!trimmed) return null;

  try {
    let bytes: Uint8Array;
    if (trimmed.startsWith("z.")) {
      const compressed = base64UrlToBytes(trimmed.slice(2));
      bytes = await decompressDeflateRaw(compressed);
    } else if (trimmed.startsWith("u.")) {
      bytes = base64UrlToBytes(trimmed.slice(2));
    } else {
      bytes = base64UrlToBytes(trimmed);
    }

    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ShareablePlaygroundState>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.presetId !== "string" ||
      !Array.isArray(parsed.files) ||
      parsed.files.length === 0
    ) {
      return null;
    }

    const validFiles: PlaygroundFile[] = [];
    for (const f of parsed.files) {
      if (
        f &&
        typeof f.path === "string" &&
        typeof f.content === "string" &&
        f.path.trim().length > 0
      ) {
        validFiles.push({ path: f.path, content: f.content });
      }
    }
    if (validFiles.length === 0) return null;

    return {
      v: 1,
      presetId: parsed.presetId,
      activeFile:
        typeof parsed.activeFile === "string" ? parsed.activeFile : undefined,
      files: validFiles,
      request: parsed.request,
    };
  } catch {
    return null;
  }
}
