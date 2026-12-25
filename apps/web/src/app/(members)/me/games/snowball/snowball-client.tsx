'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SnowballRanking } from '@/lib/games/snowball-ranking';

type Rankings = { monthly: SnowballRanking; all: SnowballRanking };

const API = '/api/me/games/snowball';

async function post(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message ?? '通信に失敗しました');
  return json;
}

export function SnowballClient({ initial }: { initial: Rankings }) {
  const [rankings, setRankings] = useState(initial);
  const [tab, setTab] = useState<keyof Rankings>('monthly');
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const playId = useRef<Promise<string | null>>(Promise.resolve(null));

  const onMessage = useCallback(async (e: MessageEvent) => {
    if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
    if (e.data?.type === 'snowball:start') {
      setStatus('');
      playId.current = post(`${API}/start`, { mode: e.data.mode }).then(
        (r) => r.playId as string,
        () => null,
      );
    } else if (e.data?.type === 'snowball:result' && e.data.mode === 'timed') {
      const id = await playId.current;
      if (!id) {
        setStatus('ランキングに登録できませんでした');
        return;
      }
      setStatus('スコアを登録中...');
      try {
        const next: Rankings = await post(`${API}/score`, { playId: id, score: e.data.score });
        setRankings(next);
        const me = next.monthly.me;
        setStatus(
          me?.rank ? `今月 ${me.rank}位 (ベスト ${me.score.toLocaleString()}点)` : '登録しました',
        );
      } catch (err) {
        setStatus(err instanceof Error ? err.message : '登録に失敗しました');
      }
    }
  }, []);

  useEffect(() => {
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onMessage]);

  // プレイ中は背面のページをスクロールさせない
  useEffect(() => {
    if (!playing) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [playing]);

  const ranking = rankings[tab];

  return (
    <div>
      <h1 className="text-center text-2xl font-bold text-slate-900">ReReRe RiRiRi 雪玉合戦</h1>
      <p className="mt-2 text-center text-sm text-slate-600">
        60秒のスコアアタック。ランキングにはニックネームが表示されます。
      </p>
      <button
        type="button"
        onClick={() => {
          setStatus('');
          setPlaying(true);
        }}
        className="mt-5 w-full rounded-xl border-2 border-black bg-twilight-rose py-4 text-lg font-bold text-white shadow-[3px_3px_0_rgba(0,0,0,0.9)]"
      >
        あそぶ
      </button>
      <p className="mt-2 text-center text-xs text-slate-500">
        読み込みは約7MBです。Wi-Fi 環境がおすすめです。
      </p>

      <div className="mt-8 flex gap-2">
        {(['monthly', 'all'] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
            className={`flex-1 rounded-lg border-2 border-black py-2 text-sm font-bold ${
              tab === key ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'
            }`}
          >
            {key === 'monthly' ? '今月' : '総合'}
          </button>
        ))}
      </div>

      {ranking.me && (
        <p className="mt-3 text-center text-sm font-bold text-slate-900">
          あなたのベスト {ranking.me.score.toLocaleString()}点
          {ranking.me.rank ? ` (${ranking.me.rank}位)` : ' (運営アカウントは順位の対象外)'}
        </p>
      )}

      {ranking.rows.length === 0 ? (
        <p className="mt-6 text-center text-sm text-slate-500">まだ記録がありません。</p>
      ) : (
        <ol className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {ranking.rows.map((r, i) => (
            <li
              key={i}
              className={`flex items-center gap-3 px-4 py-2 text-sm ${r.isMe ? 'bg-amber-50' : ''}`}
            >
              <span className="w-8 font-bold text-slate-900">{r.rank}</span>
              <span className="min-w-0 flex-1 truncate text-slate-700">{r.name}</span>
              <span className="font-bold tabular-nums text-slate-900">
                {r.score.toLocaleString()}
              </span>
            </li>
          ))}
        </ol>
      )}

      {playing &&
        createPortal(
          <div className="fixed inset-0 z-[1000] flex h-dvh flex-col bg-[#10283f] pt-[env(safe-area-inset-top)]">
            <div className="flex h-11 shrink-0 items-center gap-3 px-3 text-white">
              <button
                type="button"
                onClick={() => setPlaying(false)}
                className="rounded-lg border border-white/60 px-3 py-1 text-sm font-bold"
              >
                とじる
              </button>
              <p role="status" className="min-w-0 flex-1 truncate text-right text-sm font-bold">
                {status}
              </p>
            </div>
            <iframe
              ref={frame}
              src={`${API}/play`}
              title="ReReRe RiRiRi 雪玉合戦"
              allow="autoplay; clipboard-write"
              onLoad={() => frame.current?.focus()}
              className="min-h-0 w-full flex-1 border-0"
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
