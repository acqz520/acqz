import { json, readBody, type Ctx } from "./_shared";

/**
 * Signalling for the WebRTC test page /net/ (and later the online duel):
 * two browsers swap one offer and one answer through D1, then talk directly.
 *
 *   POST /api/rtc { room, kind: "offer",  sdp } -> { ok }   host opens the room
 *   POST /api/rtc { room, kind: "answer", sdp } -> { ok }   one guest joins it
 *   GET  /api/rtc?room=<code>&kind=offer|answer   -> { sdp } or { sdp: null } (not there yet)
 *
 * The sdp is the whole session description with every ICE candidate already in it
 * (the page waits for gathering to finish), so there is nothing else to relay.
 * Rooms live 10 minutes. The table is created on first use:
 *   CREATE TABLE rtc_signal (room TEXT, kind TEXT, sdp TEXT, created_at INTEGER, PRIMARY KEY (room, kind))
 */
const ROOM_RE = /^[a-z0-9]{6}$/;
const KINDS = new Set(["offer", "answer"]);
const MAX_SDP = 12_000;
const TTL_MS = 10 * 60_000;

let ready = false;
async function ensureTable(env: Ctx["env"]) {
  if (ready) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS rtc_signal (
       room TEXT NOT NULL, kind TEXT NOT NULL, sdp TEXT NOT NULL, created_at INTEGER NOT NULL,
       PRIMARY KEY (room, kind))`
  ).run();
  ready = true;
}

export async function onRequestGet({ request, env }: Ctx) {
  const url = new URL(request.url);
  const room = url.searchParams.get("room") ?? "";
  const kind = url.searchParams.get("kind") ?? "";
  if (!ROOM_RE.test(room) || !KINDS.has(kind)) return json({ error: "bad request" }, 400);
  await ensureTable(env);
  const row = await env.DB.prepare(
    "SELECT sdp FROM rtc_signal WHERE room = ? AND kind = ? AND created_at > ?"
  )
    .bind(room, kind, Date.now() - TTL_MS)
    .first<{ sdp: string }>();
  return json({ sdp: row?.sdp ?? null });
}

export async function onRequestPost({ request, env }: Ctx) {
  const { room, kind, sdp } = await readBody(request);
  if (
    typeof room !== "string" || !ROOM_RE.test(room) ||
    typeof kind !== "string" || !KINDS.has(kind) ||
    typeof sdp !== "string" || sdp.length === 0 || sdp.length > MAX_SDP
  ) {
    return json({ error: "bad request" }, 400);
  }
  await ensureTable(env);
  const now = Date.now();
  await env.DB.prepare("DELETE FROM rtc_signal WHERE created_at <= ?").bind(now - TTL_MS).run();

  if (kind === "answer") {
    const offer = await env.DB.prepare(
      "SELECT 1 AS ok FROM rtc_signal WHERE room = ? AND kind = 'offer'"
    )
      .bind(room)
      .first();
    if (!offer) return json({ error: "no such room" }, 404);
  }
  // One offer and one answer per room: whoever comes second gets 409.
  const res = await env.DB.prepare(
    "INSERT OR IGNORE INTO rtc_signal (room, kind, sdp, created_at) VALUES (?, ?, ?, ?)"
  )
    .bind(room, kind, sdp, now)
    .run();
  if (res.meta.changes === 0) return json({ error: kind === "offer" ? "room taken" : "room full" }, 409);
  return json({ ok: true });
}
