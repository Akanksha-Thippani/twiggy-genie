-- Run with: npm run db:migrate   (safe to run many times)
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  diet          TEXT NOT NULL DEFAULT 'veg' CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens     TEXT[] NOT NULL DEFAULT '{}',
  budget        INTEGER NOT NULL DEFAULT 500,
  address       TEXT NOT NULL DEFAULT '',
  city          TEXT NOT NULL DEFAULT '',
  lat           DOUBLE PRECISION,
  lng           DOUBLE PRECISION,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Login sessions (kind='web') and MCP bearer tokens (kind='api'). Only the SHA-256 hash is stored.
CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('web','api')),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  city        TEXT NOT NULL DEFAULT '',
  cuisines    TEXT[] NOT NULL DEFAULT '{}',
  rating      DOUBLE PRECISION NOT NULL DEFAULT 0,
  lat         DOUBLE PRECISION,
  lng         DOUBLE PRECISION,
  open_min    INTEGER,          -- minutes after midnight IST, NULL = unknown
  close_min   INTEGER,
  is_open     BOOLEAN,          -- explicit flag if the dataset has one
  description TEXT NOT NULL DEFAULT ''   -- UNTRUSTED text: never shown to the model
);

CREATE TABLE IF NOT EXISTS dishes (
  id            TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  price         INTEGER NOT NULL,
  diet          TEXT NOT NULL CHECK (diet IN ('veg','egg','nonveg')),
  jain          BOOLEAN NOT NULL DEFAULT false,
  spice         INTEGER NOT NULL DEFAULT 0,       -- 0 none .. 3 hot
  allergens     TEXT[] NOT NULL DEFAULT '{}',
  prep_min      INTEGER NOT NULL DEFAULT 15,
  description   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes(restaurant_id);

CREATE TABLE IF NOT EXISTS carts (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id  INTEGER NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id  TEXT NOT NULL REFERENCES dishes(id),
  qty      INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (user_id, dish_id)
);

-- A confirmation is issued by preview_order and consumed (once) by place_order.
CREATE TABLE IF NOT EXISTS confirmations (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_hash    TEXT NOT NULL,
  total        INTEGER NOT NULL,
  requires_ack BOOLEAN NOT NULL DEFAULT false,
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS orders (
  id            TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  status        TEXT NOT NULL,
  total         INTEGER NOT NULL,
  eta_min       INTEGER NOT NULL,
  placed_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id  TEXT NOT NULL,
  name     TEXT NOT NULL,
  price    INTEGER NOT NULL,   -- price at the time of ordering
  qty      INTEGER NOT NULL
);
