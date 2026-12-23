/**
 * GET  /api/me/games/snowball/score — 今月と総合のランキング
 * POST /api/me/games/snowball/score — 結果の登録 (1 回の開始につき 1 回だけ)
 */
import { NextResponse } from 'next/server';
import { prisma } from '@idol/db';
import { isSnowballElapsedValid, SnowballScoreSchema } from '@idol/shared';
import { errors, handle } from '@/lib/errors';
import { requireApiSession } from '@/lib/api-auth';
import { requireGameVisible } from '@/lib/game-visibility';
import { currentSnowballMonth, getSnowballRanking } from '@/lib/games/snowball-ranking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function rankings(userId: string) {
  const [monthly, all] = await Promise.all([
    getSnowballRanking(userId, currentSnowballMonth()),
    getSnowballRanking(userId),
  ]);
  return { monthly, all };
}

export const GET = handle(async (req: Request) => {
  await requireGameVisible(req, 'snowball');
  const { user } = await requireApiSession(req);
  return NextResponse.json(await rankings(user.id));
});

export const POST = handle(async (req: Request) => {
  await requireGameVisible(req, 'snowball');
  const { user } = await requireApiSession(req);
  const { playId, score } = SnowballScoreSchema.parse(await req.json().catch(() => null));

  const play = await prisma.snowballPlay.findFirst({ where: { id: playId, userId: user.id } });
  const now = new Date();
  if (!play || !isSnowballElapsedValid(play.startedAt, now)) {
    throw errors.unprocessable('このプレイの結果は登録できません');
  }
  // finishedAt が空の行だけを更新し、同じプレイの二重登録を防ぐ
  const { count } = await prisma.snowballPlay.updateMany({
    where: { id: playId, finishedAt: null },
    data: { score, finishedAt: now, month: currentSnowballMonth() },
  });
  if (count === 0) throw errors.conflict('このプレイの結果は登録済みです');

  return NextResponse.json(await rankings(user.id));
});
