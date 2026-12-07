import { json, type Ctx } from "../_shared";
import { denied } from "./_auth";

/**
 * GET /api/vocab/state?since=<ms>
 *   -> { now, cards: { id: v }, meta: { key: v } }
 * Rows changed after `since` (all rows when since=0). The page keeps `now` and asks
 * again with it, so another device's progress reaches it within one poll.
 */
export async function onRequestGet(ctx: Ctx) {
  const no = await denied(ctx);
  if (no) return no;
  const { request, env } = ctx;
  const since = Math.max(0, Number(new URL(request.url).searchParams.get("since")) || 0);
  const now = Date.now();
  // a little overlap so a write landing in the same millisecond is never missed; re-sending is harmless
  const from = since > 0 ? since - 2000 : -1;
  const [cards, meta] = await Promise.all([
    env.DB.prepare("SELECT id, v FROM vocab_cards WHERE updated_at > ?").bind(from).all<{ id: string; v: string }>(),
    env.DB.prepare("SELECT key, v FROM vocab_meta WHERE updated_at > ?").bind(from).all<{ key: string; v: string }>(),
  ]);
  const out = { now, cards: {} as Record<string, unknown>, meta: {} as Record<string, unknown> };
  for (const r of cards.results) out.cards[r.id] = JSON.parse(r.v);
  for (const r of meta.results) out.meta[r.key] = JSON.parse(r.v);
  return json(out);
}
