-- Enable btree_gist for combining equality (=) on tableId with tstzrange overlap (&&)
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Reservation"
  ALTER COLUMN "slotStartAt" TYPE TIMESTAMPTZ(3) USING "slotStartAt" AT TIME ZONE 'UTC',
  ALTER COLUMN "slotEndAt" TYPE TIMESTAMPTZ(3) USING "slotEndAt" AT TIME ZONE 'UTC';

-- Guarantee no two CONFIRMED or SEATED reservations can overlap on the same table
ALTER TABLE "Reservation"
  ADD CONSTRAINT "reservation_no_overlap_excl"
  EXCLUDE USING gist (
    "tableId" WITH =,
    tstzrange("slotStartAt", "slotEndAt", '[)') WITH &&
  )
  WHERE ("status" IN ('CONFIRMED', 'SEATED'));

-- Guarantee at most one OPEN TableSession per table
CREATE UNIQUE INDEX "table_session_one_open_per_table"
  ON "TableSession" ("tableId")
  WHERE ("status" = 'OPEN');
