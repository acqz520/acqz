import { json, visitorId, type Ctx } from "./_shared";

const KEY_RE = /^(post|work):[a-z0-9][a-z0-9-]{0,80}$/;

/**
 * GET /api/stats?keys=post:hello,work:order-globe
 * -> { "post:hello": { views, likes, liked }, ... }
 * Unknown keys come back as zeros; nothing is written.
 */
export async function onRequestGet({ request, env }: Ctx) {
  const url = new URL(request.url);
  const keys = [
    ...new Set(
      (url.searchParams.get("keys") ?? "")
        .split(",")
        .map(k => k.trim())
        .filter(k => KEY_RE.test(k))
    ),
  ].slice(0, 60);
  if (keys.length === 0) return json({});

  const marks = keys.map(() => "?").join(",");
  const visitor = await visitorId(request);
  const [counts, mine] = await Promise.all([
    env.DB.prepare(`SELECT key, views, likes FROM counters WHERE key IN (${marks})`)
      .bind(...keys)
      .all<{ key: string; views: number; likes: number }>(),
    env.DB.prepare(`SELECT key FROM likes WHERE visitor = ? AND key IN (${marks})`)
      .bind(visitor, ...keys)
      .all<{ key: string }>(),
  ]);

  const liked = new Set(mine.results.map(r => r.key));
  const out: Record<string, { views: number; likes: number; liked: boolean }> = {};
  for (const key of keys) out[key] = { views: 0, likes: 0, liked: liked.has(key) };
  for (const r of counts.results) {
    out[r.key] = { views: r.views, likes: r.likes, liked: liked.has(r.key) };
  }
  return json(out);
}
