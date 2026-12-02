-- Price history remembers each price's currency, so drops are only measured between prices in the same currency.
ALTER TABLE price_history ADD COLUMN currency text;
UPDATE price_history h SET currency = i.currency FROM items i WHERE i.id = h.item_id;

-- Wrong sign-in guesses, per person and network, so one network's guessing can't lock anyone else out.
CREATE TABLE login_failures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_hash text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_failures_lookup ON login_failures (user_id, ip_hash, at DESC);
ALTER TABLE login_codes DROP COLUMN attempts;
