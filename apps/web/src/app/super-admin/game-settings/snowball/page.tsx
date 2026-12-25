/** /super-admin/game-settings/snowball — 雪玉合戦のサムネイル設定、統計、スコア確認・削除。 */
import type { Metadata } from 'next';
import { prisma } from '@idol/db';
import { gameThumbnailSlot, type SiteImageSlot } from '@idol/shared';
import { requireSuperAdminView } from '@/auth';
import { SuperAdminWriteGate } from '@/components/admin/SuperAdminReadOnly';
import { listSiteImages } from '@/lib/site-image';
import { GameThumbnailClient } from '../game-thumbnail-client';
import { DeleteScoreButton } from './delete-score-button';
import { SnowballStatsSection } from './stats-section';

export const metadata: Metadata = { title: '雪玉合戦 | Super Admin' };
export const dynamic = 'force-dynamic';

const THUMBNAIL_SLOT = gameThumbnailSlot('snowball') as SiteImageSlot;

export default async function SnowballSettingsPage() {
  await requireSuperAdminView();
  const thumb = (await listSiteImages()).find((s) => s.slot === THUMBNAIL_SLOT);
  const plays = await prisma.snowballPlay.findMany({
    where: { score: { not: null } },
    orderBy: [{ score: 'desc' }, { finishedAt: 'asc' }],
    take: 100,
    include: { user: { select: { displayName: true, email: true, role: true } } },
  });

  return (
    <main>
      <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">雪玉合戦</h1>
      <SuperAdminWriteGate silent>
        <GameThumbnailClient
          slot={THUMBNAIL_SLOT}
          defaultUrl="/images/games/snowball.webp"
          initial={thumb ? { ...thumb, updatedAt: thumb.updatedAt.toISOString() } : null}
        />
      </SuperAdminWriteGate>
      <SnowballStatsSection />
      <h2 className="mt-8 text-base font-bold text-slate-900">スコア</h2>
      <p className="mt-1 text-sm text-slate-500">
        高い順に 100 件。不自然な記録は削除すると、ランキングから消えます。
      </p>
      {plays.length === 0 ? (
        <p className="mt-6 text-sm text-slate-500">まだ記録がありません。</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {plays.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
              <span className="w-20 font-bold tabular-nums">{p.score?.toLocaleString()}</span>
              <span className="min-w-0 flex-1 break-all">
                {p.user.displayName ?? '名無し'} ({p.user.email})
                {p.user.role !== 'USER' && ' ※運営・順位対象外'}
              </span>
              <span className="text-slate-500">
                {p.finishedAt?.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}
              </span>
              <DeleteScoreButton id={p.id} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
