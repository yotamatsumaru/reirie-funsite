/** POST /api/me/games/snowball/start — プレイ開始を記録して playId を返す。 */
import { NextResponse } from 'next/server';
import { prisma } from '@idol/db';
import { SNOWBALL_MAX_PLAY_SECONDS } from '@idol/shared';
import { handle } from '@/lib/errors';
import { requireApiSession } from '@/lib/api-auth';
import { requireGameVisible } from '@/lib/game-visibility';

export const runtime = 'nodejs';

export const POST = handle(async (req: Request) => {
  await requireGameVisible(req, 'snowball');
  const { user } = await requireApiSession(req);
  // 途中でやめた回の記録は、期限が過ぎたら消す
  await prisma.snowballPlay.deleteMany({
    where: {
      userId: user.id,
      finishedAt: null,
      startedAt: { lt: new Date(Date.now() - SNOWBALL_MAX_PLAY_SECONDS * 1000) },
    },
  });
  const play = await prisma.snowballPlay.create({ data: { userId: user.id } });
  return NextResponse.json({ playId: play.id });
});
