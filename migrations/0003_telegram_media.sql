ALTER TABLE telegram_jobs ADD COLUMN media TEXT;
ALTER TABLE telegram_jobs ADD COLUMN media_kind TEXT;

ALTER TABLE control ADD COLUMN forward_chat TEXT;
ALTER TABLE posts ADD COLUMN forward_auto INTEGER NOT NULL DEFAULT 0 CHECK(forward_auto IN (0,1));
