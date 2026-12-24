-- 雪玉合戦のランキング。追加のみ (既存データには影響しない)。
CREATE TABLE IF NOT EXISTS "snowball_plays" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMP(3),
  "score" INTEGER,
  "month" TEXT,
  CONSTRAINT "snowball_plays_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "snowball_plays_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "snowball_plays_user_id_started_at_idx" ON "snowball_plays"("user_id", "started_at");
CREATE INDEX IF NOT EXISTS "snowball_plays_month_score_idx" ON "snowball_plays"("month", "score");
CREATE INDEX IF NOT EXISTS "snowball_plays_score_idx" ON "snowball_plays"("score");
