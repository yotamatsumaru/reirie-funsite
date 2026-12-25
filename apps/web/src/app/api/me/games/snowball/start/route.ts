/** POST /api/me/games/snowball/start — プレイ開始を記録して playId を返す。 */
import { NextResponse } from 'next/server';
import { prisma } from '@idol/db';
import { handle } from '@/lib/errors';
import { requireApiSession } from '@/lib/api-auth';
import { requireGameVisible } from '@/lib/game-visibility';

export const runtime = 'nodejs';

export const POST = handle(async (req: Request) => {
  await requireGameVisible(req, 'snowball');
  const { user } = await requireApiSession(req);
  // 途中でやめた回も統計に数えるため、記録は消さない
  const body = await req.json().catch(() => null);
  const mode = body?.mode === 'timed' || body?.mode === 'endless' ? body.mode : null;
  const play = await prisma.snowballPlay.create({ data: { userId: user.id, mode } });
  return NextResponse.json({ playId: play.id });
});
