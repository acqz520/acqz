-- Sync storage for the /vocab/ word cards (one owner, guarded by the VOCAB_TOKEN secret).
-- Apply to D1 `acqz-site`:  npx wrangler d1 execute acqz-site --remote --file functions/api/vocab/schema.sql

-- One row per card. id is the card id the page uses ("f:refer", "c:<imported word>").
-- v is the compact JSON array the page stores: [interval, ease, due day, reps, lapses, last day],
-- or [-1, last day] for a word marked as known.
CREATE TABLE IF NOT EXISTS vocab_cards (
  id         TEXT PRIMARY KEY,
  v          TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS vocab_cards_updated ON vocab_cards (updated_at);

-- Everything else, keyed: "settings", "words" (imported words), "day:<day number>" ({n, r} counts).
CREATE TABLE IF NOT EXISTS vocab_meta (
  key        TEXT PRIMARY KEY,
  v          TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS vocab_meta_updated ON vocab_meta (updated_at);

-- Wrong-password counter: per hashed caller per UTC day; 30 wrong tries lock the caller out until tomorrow.
CREATE TABLE IF NOT EXISTS vocab_auth_fail (
  day     TEXT NOT NULL,
  visitor TEXT NOT NULL,
  n       INTEGER NOT NULL,
  PRIMARY KEY (day, visitor)
);
