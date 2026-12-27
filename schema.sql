-- One private ledger per shop. Only the server's database owner accesses it.
CREATE SCHEMA IF NOT EXISTS kasherr;
REVOKE ALL ON SCHEMA kasherr FROM PUBLIC;

CREATE TABLE IF NOT EXISTS kasherr.meta (
  k text PRIMARY KEY,
  v text NOT NULL
);
-- Keep the signed JSON as text. Reordering its keys invalidates signatures.
-- The server assigns seq under the store row lock so rollbacks leave no gaps.
CREATE TABLE IF NOT EXISTS kasherr.events (
  seq integer PRIMARY KEY CHECK (seq > 0),
  id text NOT NULL UNIQUE,
  body text NOT NULL
);
CREATE TABLE IF NOT EXISTS kasherr.terminals (
  id text PRIMARY KEY,
  token text NOT NULL UNIQUE,
  name text NOT NULL,
  seen bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS kasherr.reviews (
  id text PRIMARY KEY,
  device text NOT NULL,
  kind text NOT NULL,
  reason text NOT NULL,
  time bigint NOT NULL
);

REVOKE ALL ON kasherr.events, kasherr.meta, kasherr.terminals, kasherr.reviews FROM PUBLIC;
ALTER TABLE kasherr.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE kasherr.meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE kasherr.terminals ENABLE ROW LEVEL SECURITY;
ALTER TABLE kasherr.reviews ENABLE ROW LEVEL SECURITY;
