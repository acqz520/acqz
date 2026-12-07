import { json, readBody, type Ctx } from "../_shared";
import { CARD_ID, META_KEY, denied } from "./_auth";

/**
 * POST /api/vocab/patch
 *   { reset?: true, cards?: { id: v | null }, meta?: { key: v } } -> { now }
 * Writes only what the page sends: one card's new state, today's counts, the settings.
 * null deletes a card (undoing a first answer). reset clears every card and daily count
 * before the rest of the patch is applied ("清空学习进度").
 */
const MAX_CARDS = 2000;
const MAX_VALUE = 300_000; // the imported word list is the largest value

function validCard(v: unknown) {
  return (
    v === null ||
    (Array.isArray(v) &&
      (v.length === 2 || v.length === 6) &&
      v.every(x => typeof x === "number" && Number.isFinite(x)))
  );
}

export async function onRequestPost(ctx: Ctx) {
  const no = await denied(ctx);
  if (no) return no;
  const { request, env } = ctx;
  const body = await readBody(request);
  const cards = (body.cards ?? {}) as Record<string, unknown>;
  const meta = (body.meta ?? {}) as Record<string, unknown>;
  if (typeof cards !== "object" || typeof meta !== "object") return json({ error: "bad body" }, 400);

  const cardIds = Object.keys(cards);
  if (cardIds.length > MAX_CARDS) return json({ error: "too many cards" }, 400);
  for (const id of cardIds) {
    if (!CARD_ID.test(id) || !validCard(cards[id])) return json({ error: `bad card ${id.slice(0, 40)}` }, 400);
  }
  for (const key of Object.keys(meta)) {
    if (!META_KEY.test(key)) return json({ error: `bad key ${key.slice(0, 40)}` }, 400);
    if (JSON.stringify(meta[key]).length > MAX_VALUE) return json({ error: `${key} too large` }, 400);
  }

  const now = Date.now();
  const stmts = [];
  if (body.reset === true) {
    stmts.push(env.DB.prepare("DELETE FROM vocab_cards"));
    stmts.push(env.DB.prepare("DELETE FROM vocab_meta WHERE key LIKE 'day:%'"));
  }
  for (const id of cardIds) {
    const v = cards[id];
    stmts.push(
      v === null
        ? env.DB.prepare("DELETE FROM vocab_cards WHERE id = ?").bind(id)
        : env.DB.prepare(
            `INSERT INTO vocab_cards (id, v, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`
          ).bind(id, JSON.stringify(v), now)
    );
  }
  for (const [key, v] of Object.entries(meta)) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO vocab_meta (key, v, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`
      ).bind(key, JSON.stringify(v), now)
    );
  }
  // D1 runs a batch as one transaction: the patch lands whole or not at all
  if (stmts.length) await env.DB.batch(stmts);
  return json({ now });
}
