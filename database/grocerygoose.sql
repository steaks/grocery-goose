-- Tables for the "playground" database.
-- WARNING: running this deletes everything in them and starts again empty.

DROP TABLE IF EXISTS
  ai_calls,
  ai_replies,
  grocery_prices,
  grocery_list_items,
  grocery_lists,
  files,
  messages,
  chats,
  household_favorite_stores,
  stores,
  member_sessions,
  household_invites,
  household_members,
  households,
  users;

-- People. Not everyone needs an email, such as children.
CREATE TABLE IF NOT EXISTS users (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  email      text UNIQUE CHECK (email = lower(email)), -- For signing in, later.
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS households (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  postal_code text, -- Where to look for prices, such as 94611.
  -- Its saved browser at Browser Use, so websites remember the chosen store.
  browser_profile_id text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Which users are in which households.
CREATE TABLE IF NOT EXISTS household_members (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES households ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, user_id)
);

CREATE INDEX IF NOT EXISTS household_members_user ON household_members (user_id);

-- The code people enter to join a household. Each household has one at a time.
CREATE TABLE IF NOT EXISTS household_invites (
  code         text PRIMARY KEY,
  household_id uuid NOT NULL UNIQUE REFERENCES households ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Which member a browser belongs to, until there is a real sign-in. The browser
-- has a secret in a cookie, and only its hash is kept here.
CREATE TABLE IF NOT EXISTS member_sessions (
  token_hash text PRIMARY KEY,
  member_id  uuid NOT NULL REFERENCES household_members ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS member_sessions_member ON member_sessions (member_id);

-- One row per location, because prices differ between them.
CREATE TABLE IF NOT EXISTS stores (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL, -- Such as Safeway.
  website     text NOT NULL, -- Such as safeway.com.
  address     text,          -- Without the ZIP code. NULL if it's online or unknown.
  postal_code text,
  -- Whether the Census Bureau knows the address (server/src/households/address.ts).
  address_verified boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (website, address, postal_code)
);

CREATE TABLE IF NOT EXISTS household_favorite_stores (
  household_id uuid NOT NULL REFERENCES households ON DELETE CASCADE,
  store_id     uuid NOT NULL REFERENCES stores ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (household_id, store_id)
);

CREATE INDEX IF NOT EXISTS household_favorite_stores_store
  ON household_favorite_stores (store_id);

CREATE TABLE IF NOT EXISTS chats (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL,
  household_id uuid REFERENCES households ON DELETE SET NULL, -- Who it's for.
  -- 'household' is the household's one chat for choosing its favorite stores.
  type         text NOT NULL CHECK (type IN ('groceryList', 'household')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),

  -- The AI only sees the latest part of a long chat (server/src/chatEngine/history.ts).
  -- The position of the first message it still sees. NULL means all of them.
  window_start bigint,
  -- Real tokens per estimated token, learned from the last reply.
  token_scale  real NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS chats_updated_at ON chats (updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS chats_one_household_chat
  ON chats (household_id) WHERE type = 'household';

CREATE TABLE IF NOT EXISTS messages (
  id           uuid PRIMARY KEY,
  chat_id      uuid NOT NULL REFERENCES chats ON DELETE CASCADE,
  position     bigint GENERATED ALWAYS AS IDENTITY, -- The order within a chat.
  role         text NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content      text,  -- For a tool, its result. NULL until it finishes.
  tool_calls   jsonb, -- The tools an assistant message asked for.
  tool_call_id text,  -- Which of those calls a tool message answers.
  details      jsonb, -- What the page shows for a tool, such as the browser's log.
  created_at   timestamptz NOT NULL DEFAULT now(), -- For a tool, when it started.
  finished_at  timestamptz -- When a tool finished. NULL for other messages.
);

CREATE INDEX IF NOT EXISTS messages_chat ON messages (chat_id, position);

-- For the admin page (server/src/chatEngine/tracking.ts). One row per message someone
-- sends: everything the AI did to answer it.
CREATE TABLE IF NOT EXISTS ai_replies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id     uuid NOT NULL REFERENCES chats ON DELETE CASCADE,
  question_id uuid NOT NULL UNIQUE REFERENCES messages ON DELETE CASCADE,
  member_id   uuid REFERENCES household_members ON DELETE SET NULL, -- Who asked.
  status      text NOT NULL DEFAULT 'running'
              CHECK (status IN ('running', 'done', 'failed', 'stopped')),
  error       text, -- Why it failed.
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz -- NULL while it's running.
);

CREATE INDEX IF NOT EXISTS ai_replies_started ON ai_replies (started_at DESC);
CREATE INDEX IF NOT EXISTS ai_replies_chat ON ai_replies (chat_id);

-- One row per request to OpenRouter. A reply can have up to 12.
CREATE TABLE IF NOT EXISTS ai_calls (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reply_id           uuid NOT NULL REFERENCES ai_replies ON DELETE CASCADE,
  message_id         uuid REFERENCES messages ON DELETE SET NULL, -- What the AI answered.
  generation_id      text, -- OpenRouter's ID, for looking it up there.
  model              text NOT NULL,
  -- What was sent, with IDs in place of file contents. Cleared after 30 days.
  request            jsonb,
  finish_reason      text,
  error              text,
  -- NULL means unknown, such as when someone pressed Stop.
  prompt_tokens      integer,
  cached_tokens      integer, -- Part of prompt_tokens.
  cache_write_tokens integer, -- Saved to the cache for later calls.
  completion_tokens  integer,
  reasoning_tokens   integer, -- Part of completion_tokens.
  cost_usd           numeric(12, 6),
  started_at         timestamptz NOT NULL DEFAULT now(),
  finished_at        timestamptz
);

CREATE INDEX IF NOT EXISTS ai_calls_reply ON ai_calls (reply_id, started_at);
CREATE INDEX IF NOT EXISTS ai_calls_message ON ai_calls (message_id);

-- The contents are in Cloud Storage, under this id.
CREATE TABLE IF NOT EXISTS files (
  id         uuid PRIMARY KEY,
  message_id uuid REFERENCES messages ON DELETE CASCADE, -- NULL until it's sent.
  name       text NOT NULL,
  type       text NOT NULL,
  size       integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS files_message ON files (message_id);

-- A household's shopping list. It has one open list at a time, and keeps the old ones.
CREATE TABLE IF NOT EXISTS grocery_lists (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES households ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz -- When the shopping was done. NULL while it's open.
);

CREATE INDEX IF NOT EXISTS grocery_lists_household ON grocery_lists (household_id);
CREATE UNIQUE INDEX IF NOT EXISTS grocery_lists_one_open
  ON grocery_lists (household_id) WHERE completed_at IS NULL;

CREATE TABLE IF NOT EXISTS grocery_list_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id    uuid NOT NULL REFERENCES grocery_lists ON DELETE CASCADE,
  name       text NOT NULL, -- Such as Milk.
  details    text,          -- Size, variety or brand, such as 2%, 1 gallon.
  quantity   integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  added_by   uuid REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  checked_at timestamptz    -- When it went in the cart. NULL until then.
);

CREATE INDEX IF NOT EXISTS grocery_list_items_list ON grocery_list_items (list_id);

-- Every price the browser finds. A new one is added each time, so the latest
-- row is the current price and the older ones are its history. A row without a
-- price means the store didn't have it.
CREATE TABLE IF NOT EXISTS grocery_prices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id     uuid NOT NULL REFERENCES stores ON DELETE CASCADE,
  -- What it was looked up for. The price is kept when the item is deleted.
  item_id      uuid REFERENCES grocery_list_items ON DELETE SET NULL,
  product      text,          -- What was found, such as Lucerne 2% Milk, 1 gal.
  url          text,          -- Its page, which also tells the same product apart later.
  price        numeric(8, 2) CHECK (price >= 0),
  member_price numeric(8, 2) CHECK (member_price >= 0), -- With the store's card.
  price_per    text NOT NULL DEFAULT 'each', -- Or lb, for things sold by weight.
  -- Why there's no price, or how the product differs from the list, such as
  -- Only sold as 18 eggs.
  note         text,
  found_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (note IS NOT NULL OR (product IS NOT NULL AND price IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS grocery_prices_item ON grocery_prices (item_id, store_id, found_at DESC);
CREATE INDEX IF NOT EXISTS grocery_prices_product ON grocery_prices (store_id, url, found_at DESC);
