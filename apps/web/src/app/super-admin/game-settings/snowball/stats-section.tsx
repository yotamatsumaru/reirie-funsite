import { getSnowballStats, type SnowballPeriodStat } from '@/lib/games/snowball-stats';

const COLUMNS = [
  ['plays', 'プレイ回数'],
  ['players', '人数'],
  ['finished', '60秒の結果到達'],
  ['endless', 'エンドレス'],
] as const;

function StatsTable({ title, rows }: { title: string; rows: SnowballPeriodStat[] }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <thead className="text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left">{title}</th>
            {COLUMNS.map(([key, label]) => (
              <th key={key} className="px-3 py-2">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {rows.map((r) => (
            <tr key={r.period}>
              <td className="px-3 py-2 text-left">{r.period}</td>
              {COLUMNS.map(([key]) => (
                <td key={key} className="px-3 py-2">
                  {r[key].toLocaleString()}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export async function SnowballStatsSection() {
  const { total, monthly, daily } = await getSnowballStats();
  return (
    <section className="mt-8">
      <h2 className="text-base font-bold text-slate-900">統計</h2>
      <p className="mt-1 text-sm text-slate-500">
        運営アカウントは含みません。日付は日本時間です。
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {COLUMNS.map(([key, label]) => (
          <div key={key} className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">累計 {label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{total[key].toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      {total.plays > 0 && (
        <>
          <StatsTable title="月" rows={monthly} />
          <StatsTable title="日 (直近の30日分)" rows={daily} />
        </>
      )}
    </section>
  );
}
