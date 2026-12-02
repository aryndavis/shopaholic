-- A target price and stock status for each item, and which network a sign-in code was requested from
-- (stored hashed, only to limit how many codes one network can ask for).
ALTER TABLE items ADD COLUMN target_cents int CHECK (target_cents >= 0);
ALTER TABLE items ADD COLUMN in_stock boolean;
ALTER TABLE login_codes ADD COLUMN ip_hash text;
CREATE INDEX login_codes_ip ON login_codes (ip_hash, created_at DESC);
