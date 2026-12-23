/**
 * 雪玉合戦のランキング集計。1 人 1 枠 (期間内の自己ベスト)。
 *
 * 運営アカウント (USER 以外) と退会者は順位に含めない。
 * 公開するのはニックネーム (displayName) と点数だけ。
 */
import { prisma } from '@idol/db';
import { competitionRanks, jstDateKey, SNOWBALL_RANKING_SIZE } from '@idol/shared';

export type SnowballRankingRow = { rank: number; name: string; score: number; isMe: boolean };
export type SnowballRanking = {
  rows: SnowballRankingRow[];
  me: { rank: number | null; score: number } | null;
};

export const currentSnowballMonth = () => jstDateKey().slice(0, 7);

const rankedUsers = { role: 'USER' as const, deletedAt: null };

/** month を省略すると全期間 */
export async function getSnowballRanking(userId: string, month?: string): Promise<SnowballRanking> {
  const where = { score: { not: null }, ...(month ? { month } : {}) };
  const [top, mine] = await Promise.all([
    prisma.snowballPlay.groupBy({
      by: ['userId'],
      where: { ...where, user: rankedUsers },
      _max: { score: true },
      orderBy: [{ _max: { score: 'desc' } }, { userId: 'asc' }],
      take: SNOWBALL_RANKING_SIZE,
    }),
    prisma.snowballPlay.aggregate({
      where: { ...where, userId },
      _max: { score: true },
    }),
  ]);

  const users = await prisma.user.findMany({
    where: { id: { in: top.map((t) => t.userId) } },
    select: { id: true, displayName: true },
  });
  const names = new Map(users.map((u) => [u.id, u.displayName?.trim()]));
  const ranks = competitionRanks(top.map((t) => t._max.score ?? 0));
  const rows = top.map((t, i) => ({
    rank: ranks[i]!,
    name: names.get(t.userId) || '名無しさん',
    score: t._max.score ?? 0,
    isMe: t.userId === userId,
  }));

  const myBest = mine._max.score;
  if (myBest === null) return { rows, me: null };

  const meInRanking = await prisma.user.count({ where: { id: userId, ...rankedUsers } });
  let rank: number | null = null;
  if (meInRanking) {
    const above = await prisma.snowballPlay.groupBy({
      by: ['userId'],
      where: { ...where, score: { gt: myBest }, user: rankedUsers },
    });
    rank = above.length + 1;
  }
  return { rows, me: { rank, score: myBest } };
}
