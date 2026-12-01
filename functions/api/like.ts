import { isKnownKey, json, readBody, visitorId, type Ctx } from "./_shared";

/**
 * POST /api/like { key } toggles this visitor's like -> { likes, liked }.
 * One like per visitor (hashed IP) per key.
 */
export async function onRequestPost({ request, env }: Ctx) {
  const { key } = await readBody(request);
  if (typeof key !== "string" || !(await isKnownKey(env, request.url, key))) {
    return json({ error: "unknown key" }, 400);
  }
  const visitor = await visitorId(request);

  const added = await env.DB.prepare(
    "INSERT OR IGNORE INTO likes (key, visitor, created_at) VALUES (?, ?, ?)"
  )
    .bind(key, visitor, Date.now())
    .run();

  let liked = true;
  if (added.meta.changes === 0) {
    await env.DB.prepare("DELETE FROM likes WHERE key = ? AND visitor = ?")
      .bind(key, visitor)
      .run();
    liked = false;
  }

  // Recount instead of +1/-1 so the number can never drift from the likes table.
  const row = await env.DB.prepare(
    `INSERT INTO counters (key, likes) VALUES (?1, (SELECT COUNT(*) FROM likes WHERE key = ?1))
     ON CONFLICT(key) DO UPDATE SET likes = excluded.likes
     RETURNING likes`
  )
    .bind(key)
    .first<{ likes: number }>();

  return json({ likes: row?.likes ?? 0, liked });
}
