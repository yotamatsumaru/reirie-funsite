/** /me/games/snowball — ReReRe RiRiRi 雪玉合戦 (全会員向け・ランキング)。 */
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/auth';
import { resolveGameVisibility } from '@/lib/game-visibility';
import { GamePreviewBanner } from '@/components/game/GamePreviewBanner';
import { currentSnowballMonth, getSnowballRanking } from '@/lib/games/snowball-ranking';
import { SnowballClient } from './snowball-client';

export const metadata: Metadata = { title: 'ReReRe RiRiRi 雪玉合戦' };
export const dynamic = 'force-dynamic';

export default async function SnowballPage() {
  const { canView, isPreview } = await resolveGameVisibility('snowball');
  if (!canView) notFound();

  const session = await auth();
  if (!session?.user) redirect('/signin?callbackUrl=/me/games/snowball');

  const [monthly, all] = await Promise.all([
    getSnowballRanking(session.user.id, currentSnowballMonth()),
    getSnowballRanking(session.user.id),
  ]);

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      {isPreview && <GamePreviewBanner />}
      <SnowballClient initial={{ monthly, all }} />
    </div>
  );
}
