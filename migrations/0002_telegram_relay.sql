CREATE TABLE telegram_channels (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  username TEXT,
  connected INTEGER NOT NULL DEFAULT 1,
  can_post INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE telegram_routes (
  id INTEGER PRIMARY KEY,
  source_chat TEXT NOT NULL REFERENCES telegram_channels(id),
  destination TEXT NOT NULL REFERENCES chats(id),
  enabled INTEGER NOT NULL DEFAULT 1,
  UNIQUE(source_chat,destination),
  CHECK(source_chat!=destination)
);
CREATE INDEX telegram_routes_destination ON telegram_routes(destination,enabled);
CREATE TABLE telegram_jobs (
  id INTEGER PRIMARY KEY,
  route INTEGER NOT NULL REFERENCES telegram_routes(id),
  message INTEGER NOT NULL,
  body TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_try INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  UNIQUE(route,message)
);
CREATE INDEX telegram_jobs_due ON telegram_jobs(state,next_try);
ALTER TABLE posts ADD COLUMN relay_route INTEGER REFERENCES telegram_routes(id);
