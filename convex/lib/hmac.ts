/**
 * HMAC-SHA256 signing/verification shared by:
 *  - convex/notifications.ts's outbound call to n8n (Convex signs, n8n verifies)
 *  - convex/http.ts's inbound endpoints for n8n write-backs (n8n signs, Convex verifies)
 *
 * Implemented with the Web Crypto API (globalThis.crypto.subtle) rather than
 * node:crypto so the exact same code runs in both Convex execution
 * environments that need it: the default V8 isolate runtime used by HTTP
 * actions (convex/http.ts), which does NOT have node:crypto available, and
 * the Node runtime used by "use node" actions (convex/notifications.ts).
 * crypto.subtle.verify() also does the signature comparison in constant
 * time internally, so we don't need to hand-roll timing-safe comparison.
 *
 * Signature scheme: hex-encoded HMAC-SHA256 over `${timestamp}.${body}`,
 * sent as the `X-LendLoop-Signature` header alongside `X-LendLoop-Timestamp`
 * (ms epoch). Binding the timestamp into the signed content means a
 * captured signature can't be replayed against a different body, and
 * checking the timestamp against a clock-skew window means an old
 * request/response pair can't be replayed indefinitely even with a valid
 * signature.
 */

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 minutes

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) return new Uint8Array(0);
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function importHmacKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

export async function signPayload(
  secret: string,
  body: string,
  timestamp: number,
): Promise<string> {
  const key = await importHmacKey(secret, "sign");
  const data = new TextEncoder().encode(`${timestamp}.${body}`);
  const signature = await crypto.subtle.sign("HMAC", key, data);
  return bytesToHex(signature);
}

export interface VerifyResult {
  ok: boolean;
  reason?: string;
}

export async function verifySignedRequest(
  secret: string,
  body: string,
  signatureHeader: string | null,
  timestampHeader: string | null,
): Promise<VerifyResult> {
  if (!signatureHeader || !timestampHeader) {
    return { ok: false, reason: "missing signature or timestamp header" };
  }
  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) {
    return { ok: false, reason: "invalid timestamp header" };
  }
  if (Math.abs(Date.now() - timestamp) > MAX_CLOCK_SKEW_MS) {
    return { ok: false, reason: "timestamp outside allowed clock skew (possible replay)" };
  }
  const key = await importHmacKey(secret, "verify");
  const data = new TextEncoder().encode(`${timestamp}.${body}`);
  const sigBytes = hexToBytes(signatureHeader);
  // Cast needed because TS's lib.dom.d.ts types Uint8Array's backing buffer
  // as the broader ArrayBufferLike while BufferSource expects ArrayBuffer
  // specifically -- a TS/lib typing mismatch, not a real runtime concern
  // (crypto.subtle.verify accepts any ArrayBufferView at runtime).
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes as BufferSource, data);
  return ok ? { ok: true } : { ok: false, reason: "signature mismatch" };
}
