-- 雪玉合戦の統計用: 遊んだモード (timed / endless)。過去の記録は NULL
ALTER TABLE "snowball_plays" ADD COLUMN "mode" TEXT;
