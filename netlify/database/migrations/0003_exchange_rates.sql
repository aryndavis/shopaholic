-- Today's exchange rates (one shared row, not personal data), and room for "currency unknown" on an item.
CREATE TABLE exchange_rates (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  per_usd jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE items ALTER COLUMN currency DROP NOT NULL;
ALTER TABLE items ALTER COLUMN currency DROP DEFAULT;
