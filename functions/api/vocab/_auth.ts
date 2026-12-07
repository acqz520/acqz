import { json, type Ctx } from "../_shared";

/**
 * The word cards have one owner. Every /api/vocab call carries
 * `Authorization: Bearer <passphrase>`, checked against the VOCAB_TOKEN secret.
 * Without the secret configured, the API stays closed.
 */
async function digest(s: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

// Same statements as schema.sql; run once per isolate so no separate migration step is needed.
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS vocab_cards (id TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS vocab_cards_updated ON vocab_cards (updated_at)",
  "CREATE TABLE IF NOT EXISTS vocab_meta (key TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS vocab_meta_updated ON vocab_meta (updated_at)",
];
let schemaReady = false;

export async function denied({ request, env }: Ctx): Promise<Response | null> {
  const expected = env.VOCAB_TOKEN;
  if (!expected) return json({ error: "sync is not set up" }, 503);
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  // compare digests so the time taken does not depend on how much of the token matched
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  if (diff !== 0) return json({ error: "wrong passphrase" }, 401);
  if (!schemaReady) {
    await env.DB.batch(SCHEMA.map(sql => env.DB.prepare(sql)));
    schemaReady = true;
  }
  return null;
}

// f: frequency list, c: imported by the owner, b: an old built-in deck (only ever deleted)
export const CARD_ID = /^[bcf]:[a-z0-9][a-z0-9 '’.-]{0,79}$/;
export const META_KEY = /^(settings|words|day:\d{1,6})$/;
