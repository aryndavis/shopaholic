-- Shopaholic's tables. Wishlist data is protected by Row Level Security: the app reads and writes it as the
-- `shopper` role with `app.user_id` set to the signed-in user, and the database only ever shows that user's rows.
-- Sign-in tables (users, codes, sessions, shortcut keys) are never granted to `shopper`; only the server's
-- sign-in code touches them.


DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'shopper') THEN
    CREATE ROLE shopper NOLOGIN;
  END IF;
END
$$;
GRANT shopper TO CURRENT_USER;

-- The signed-in user's id, or null when none is set (every policy then matches nothing).
CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE login_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_codes_user ON login_codes (user_id, created_at DESC);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shortcut_keys (
  key_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT app_user_id() REFERENCES users(id) ON DELETE CASCADE,
  url text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  store text CHECK (length(store) <= 80),
  image_key text,
  image_url text,
  price_cents int CHECK (price_cents >= 0),
  currency text NOT NULL DEFAULT 'USD',
  price_checked_at timestamptz,
  rating int CHECK (rating BETWEEN 1 AND 5),
  kind text NOT NULL DEFAULT 'mine' CHECK (kind IN ('mine', 'gift')),
  gift_for text CHECK (length(gift_for) <= 80),
  note text CHECK (length(note) <= 2000),
  status text NOT NULL DEFAULT 'wanted' CHECK (status IN ('wanted', 'bought', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, url)
);

CREATE TABLE price_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT app_user_id() REFERENCES users(id) ON DELETE CASCADE,
  price_cents int NOT NULL CHECK (price_cents >= 0),
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX price_history_item ON price_history (item_id, checked_at);

-- Owner-only rules. FORCE applies them to the tables' owner too.
ALTER TABLE items ENABLE ROW LEVEL SECURITY;
ALTER TABLE items FORCE ROW LEVEL SECURITY;
CREATE POLICY items_owner ON items FOR ALL TO shopper
  USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());

ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history FORCE ROW LEVEL SECURITY;
CREATE POLICY price_history_owner ON price_history FOR ALL TO shopper
  USING (user_id = app_user_id())
  WITH CHECK (user_id = app_user_id() AND EXISTS (SELECT 1 FROM items WHERE items.id = item_id AND items.user_id = app_user_id()));

GRANT SELECT, INSERT, UPDATE, DELETE ON items, price_history TO shopper;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO shopper;
