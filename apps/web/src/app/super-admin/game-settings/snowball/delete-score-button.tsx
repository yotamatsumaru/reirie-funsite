'use client';

import { useRouter } from 'next/navigation';

export function DeleteScoreButton({ id }: { id: string }) {
  const router = useRouter();
  async function remove() {
    if (!window.confirm('この記録を削除しますか?')) return;
    const res = await fetch(`/api/super-admin/snowball-scores/${id}`, { method: 'DELETE' });
    if (!res.ok) window.alert('削除できませんでした');
    router.refresh();
  }
  return (
    <button type="button" onClick={remove} className="font-bold text-red-600 hover:underline">
      削除
    </button>
  );
}
