import { json, type Ctx } from "../_shared";

/**
 * The word cards have one owner. A request is let in when it carries either
 *   - `Authorization: Bearer <passphrase>` (checked against the VOCAB_TOKEN secret), or
 *   - the `vocab_session` cookie set by /vocab/login after the passphrase was entered.
 * Without the secret configured, everything stays closed.
 */
async function digest(s: string) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  );
}

/** compare digests so the time taken does not depend on how much matched */
async function sameSecret(given: string, expected: string) {
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export const SESSION_COOKIE = "vocab_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 365;

/** The cookie value: HMAC of a fixed label under the passphrase, so changing VOCAB_TOKEN signs everyone out. */
export async function sessionValue(secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("vocab-session-v1")
  );
  return [...new Uint8Array(sig)]
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

/** True when the request carries the passphrase or a valid session cookie. */
export async function isOwner(request: Request, secret: string) {
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (bearer && (await sameSecret(bearer, secret))) return true;
  const cookie = readCookie(request, SESSION_COOKIE);
  return !!cookie && (await sameSecret(cookie, await sessionValue(secret)));
}

// Same statements as schema.sql; run once per isolate so no separate migration step is needed.
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS vocab_cards (id TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS vocab_cards_updated ON vocab_cards (updated_at)",
  "CREATE TABLE IF NOT EXISTS vocab_meta (key TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS vocab_meta_updated ON vocab_meta (updated_at)",
];
let schemaReady = false;

export async function denied({
  request,
  env,
}: Ctx): Promise<Response | null> {
  const expected = env.VOCAB_TOKEN;
  if (!expected) return json({ error: "sync is not set up" }, 503);
  if (!(await isOwner(request, expected)))
    return json({ error: "wrong passphrase" }, 401);
  if (!schemaReady) {
    await env.DB.batch(SCHEMA.map(sql => env.DB.prepare(sql)));
    schemaReady = true;
  }
  return null;
}

// f: frequency list, c: imported by the owner, b: an old built-in deck (only ever deleted)
export const CARD_ID = /^[bcf]:[a-z0-9][a-z0-9 '’.-]{0,79}$/;
export const META_KEY = /^(settings|words|day:\d{1,6})$/;
