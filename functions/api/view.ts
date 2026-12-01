import { isKnownKey, json, readBody, type Ctx } from "./_shared";

/** POST /api/view { key } -> { views }. The page calls this once per browser session. */
export async function onRequestPost({ request, env }: Ctx) {
  const { key } = await readBody(request);
  if (typeof key !== "string" || !(await isKnownKey(env, request.url, key))) {
    return json({ error: "unknown key" }, 400);
  }
  const row = await env.DB.prepare(
    `INSERT INTO counters (key, views) VALUES (?, 1)
     ON CONFLICT(key) DO UPDATE SET views = views + 1
     RETURNING views`
  )
    .bind(key)
    .first<{ views: number }>();
  return json({ views: row?.views ?? 1 });
}
