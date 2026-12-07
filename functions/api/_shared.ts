/**
 * Shared helpers for the Pages Functions under /api.
 *
 * Bindings (set on the Cloudflare Pages project `acqz`, not in this repo):
 *   DB          -> D1 database `acqz-site` (tables: counters, likes, ask_quota,
 *                  vocab_cards, vocab_meta; vocab schema in functions/api/vocab/schema.sql)
 *   AI          -> Workers AI
 *   VOCAB_TOKEN -> secret, the sync passphrase of the /vocab/ word cards (production only)
 */

export interface Env {
  DB: D1Database;
  AI: { run(model: string, input: unknown): Promise<any> };
  ASSETS: { fetch(input: Request | string): Promise<Response> };
  VOCAB_TOKEN?: string;
}

// Minimal D1 typings so this folder does not need @cloudflare/workers-types.
export interface D1Database {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<{ results?: unknown[] }[]>;
}
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export type Ctx = { request: Request; env: Env };

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/** A stable, anonymous id for the caller: a hash of the IP, never the IP itself. */
export async function visitorId(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const data = new TextEncoder().encode(`acqz-site:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest).slice(0, 12)]
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Counter keys look like `post:<slug>` or `work:<slug>`. A key is accepted only
 * when the page it names exists in this deployment, so nobody can fill the
 * table with made-up keys.
 */
const KEY_RE = /^(post|work):([a-z0-9][a-z0-9-]{0,80})$/;
const known = new Map<string, boolean>();

export async function isKnownKey(env: Env, origin: string, key: string) {
  const m = KEY_RE.exec(key);
  if (!m) return false;
  if (known.has(key)) return known.get(key)!;
  const [, kind, slug] = m;
  const path =
    kind === "post" ? `/posts/${slug}/` : `/playground/works/${slug}/work.json`;
  const res = await env.ASSETS.fetch(new URL(path, origin).toString());
  const ok = res.ok;
  known.set(key, ok);
  return ok;
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
