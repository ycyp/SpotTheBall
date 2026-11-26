export type BinaryInput = Blob | Uint8Array | ArrayBuffer;

export async function toUint8Array(data: BinaryInput): Promise<Uint8Array> {
  if (data instanceof Uint8Array) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  const buffer = await data.arrayBuffer();
  return new Uint8Array(buffer);
}

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Computes lowercase 64-character SHA-256 hex digest using Web Crypto API.
 * Works offline in browsers, Capacitor WebViews, and Node.js.
 */
export async function computeSha256(data: BinaryInput): Promise<string> {
  const bytes = await toUint8Array(data);
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    toExactArrayBuffer(bytes)
  );
  const hashBytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of hashBytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export async function verifySha256(
  data: BinaryInput,
  expectedSha256: string
): Promise<boolean> {
  const actual = await computeSha256(data);
  return actual.toLowerCase() === expectedSha256.toLowerCase();
}
