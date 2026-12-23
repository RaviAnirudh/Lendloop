/** HMAC-SHA256 with Web Crypto, available in every Convex runtime. */

const encoder = new TextEncoder();

/** Requests older (or newer) than this are rejected to limit replay. */
export const MAX_SKEW_SECONDS = 300;

function importKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function sign(secret: string, message: string): Promise<string> {
  const mac = await crypto.subtle.sign(
    "HMAC",
    await importKey(secret),
    encoder.encode(message),
  );
  const hex = Array.from(new Uint8Array(mac), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return `sha256=${hex}`;
}

/** crypto.subtle.verify compares in constant time. */
export async function verify(
  secret: string,
  message: string,
  signature: string,
): Promise<boolean> {
  const match = /^sha256=([0-9a-f]{64})$/.exec(signature);
  if (!match) return false;
  const bytes = new Uint8Array(
    match[1].match(/../g)!.map((pair) => parseInt(pair, 16)),
  );
  return await crypto.subtle.verify(
    "HMAC",
    await importKey(secret),
    bytes,
    encoder.encode(message),
  );
}

export function isFresh(timestamp: string, now = Date.now()): boolean {
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  return Math.abs(now / 1000 - Number(timestamp)) <= MAX_SKEW_SECONDS;
}
