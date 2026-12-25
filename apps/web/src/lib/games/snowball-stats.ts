/**
 * 雪玉合戦の利用統計 (管理画面用)。日付は JST。
 * 動作確認の分が混ざらないよう、運営アカウント (USER 以外) は数えない。
 */
import { prisma } from '@idol/db';

export type SnowballStat = {
  /** 開始された回数 */
  plays: number;
  /** 60秒モードで結果まで到達した回数 */
  finished: number;
  /** エンドレスの開始回数 */
  endless: number;
  /** 遊んだ人数 */
  players: number;
};
export type SnowballPeriodStat = SnowballStat & { period: string };

type Row = SnowballStat & { day: string | null; month: string | null };

export async function getSnowballStats() {
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT day, month,
      COUNT(*)::int AS plays,
      COUNT(finished_at)::int AS finished,
      (COUNT(*) FILTER (WHERE mode = 'endless'))::int AS endless,
      COUNT(DISTINCT user_id)::int AS players
    FROM (
      SELECT p.user_id, p.finished_at, p.mode,
        to_char(p.started_at + interval '9 hours', 'YYYY-MM-DD') AS day,
        to_char(p.started_at + interval '9 hours', 'YYYY-MM') AS month
      FROM snowball_plays p
      JOIN users u ON u.id = p.user_id
      WHERE u.role = 'USER'
    ) t
    GROUP BY GROUPING SETS ((), (month), (day))
    ORDER BY month DESC, day DESC
  `;

  const pick = ({ plays, finished, endless, players }: SnowballStat) => ({
    plays,
    finished,
    endless,
    players,
  });
  const total = rows.find((r) => !r.day && !r.month);
  return {
    total: total ? pick(total) : { plays: 0, finished: 0, endless: 0, players: 0 },
    monthly: rows.flatMap((r) => (r.month ? [{ period: r.month, ...pick(r) }] : [])),
    daily: rows.flatMap((r) => (r.day ? [{ period: r.day, ...pick(r) }] : [])).slice(0, 30),
  };
}
