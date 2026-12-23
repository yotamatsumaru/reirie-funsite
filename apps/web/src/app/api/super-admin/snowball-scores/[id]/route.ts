/** DELETE /api/super-admin/snowball-scores/:id — 不正なスコアの削除 (SUPER_ADMIN)。 */
import { NextResponse } from 'next/server';
import { prisma } from '@idol/db';
import { requireSuperAdmin } from '@/auth';
import { logAudit } from '@/lib/audit';
import { errors, handle } from '@/lib/errors';

export const runtime = 'nodejs';

export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const session = await requireSuperAdmin();
  const { id } = await ctx.params;
  const play = await prisma.snowballPlay.findUnique({ where: { id } });
  if (!play) throw errors.notFound('記録が見つかりません');
  await prisma.snowballPlay.delete({ where: { id } });
  await logAudit({
    userId: session.user.id,
    action: 'game.snowball_score_delete',
    resource: `snowball_play:${id}`,
    metadata: { targetUserId: play.userId, score: play.score },
  });
  return NextResponse.json({ ok: true });
});
