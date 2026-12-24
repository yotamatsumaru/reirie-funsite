-- 支払い遅延 (PAST_DUE) の猶予管理。追加のみ (既存データには影響しない)。
-- 支払いに失敗してから 3 日以内に支払われなければ、サイト上は無料会員として扱う (lib/past-due.ts)。
-- 既存の PAST_DUE 行は値が null のまま。アプリの定期処理が検知時刻を入れ、通知メールを送る。
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "past_due_since" TIMESTAMP(3);
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "past_due_notice_sent_at" TIMESTAMP(3);
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "past_due_downgrade_sent_at" TIMESTAMP(3);
