'use client';

import { Card } from '@/components/ui';

export interface Rate { k: number; n: number; pct: number | null; low: number | null; high: number | null }
export interface RateGroup { name: string; applied: number; responded: number; interviews: number; response: Rate }

export const rateText = (r: Rate) => (r.pct == null ? 'too few for a rate' : `${Math.round(r.pct)}% (range ${Math.round(r.low!)}–${Math.round(r.high!)}%)`);

/** Response rate per group as a dot with its 95% range. Groups that are too small show counts only. */
export function RateRanges({ title, groups, verdict, minSample, empty }: { title: string; groups: RateGroup[]; verdict: string | null; minSample: number; empty: string }) {
  const plotted = groups.some((g) => g.response.pct != null);
  return (
    <Card title={title} className="min-w-0">
      {!groups.length ? <p className="py-6 text-center text-sm text-muted">{empty}</p> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1.5 pr-3 font-medium">Group</th><th className="pr-3 text-right font-medium">Applied</th><th className="pr-3 text-right font-medium">Answered</th><th className="pr-3 text-right font-medium">Interviews</th>
                  <th className="w-2/5 min-w-40 font-medium">Response rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {groups.slice(0, 10).map((g) => (
                  <tr key={g.name}>
                    <td className="max-w-44 truncate py-2 pr-3" title={g.name}>{g.name}</td>
                    <td className="pr-3 text-right tabular-nums">{g.applied}</td><td className="pr-3 text-right tabular-nums">{g.responded}</td><td className="pr-3 text-right tabular-nums">{g.interviews}</td>
                    <td className="text-xs text-muted">
                      {g.response.pct == null ? `Fewer than ${minSample}: no rate` : (
                        <div className="group relative h-6" tabIndex={0} role="img" aria-label={`${g.name}: ${rateText(g.response)}`}>
                          <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
                          <div className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded bg-brand" style={{ left: `${g.response.low}%`, width: `${g.response.high! - g.response.low!}%` }} />
                          <div className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand ring-2 ring-panel" style={{ left: `${g.response.pct}%` }} />
                          <div className="pointer-events-none absolute -top-6 right-0 z-10 hidden whitespace-nowrap rounded border border-line bg-panel-2 px-2 py-1 text-text group-hover:block group-focus:block">{rateText(g.response)}</div>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              {plotted && <tfoot><tr className="text-[11px] text-muted"><td colSpan={4} /><td><div className="flex justify-between"><span>0%</span><span>50%</span><span>100%</span></div></td></tr></tfoot>}
            </table>
          </div>
          {plotted && <p className="mt-2 text-xs text-muted">The dot is the rate. The line is the range the true rate probably falls in: the longer the line, the less you can read into it.</p>}
          {verdict && <p className="mt-2 text-sm">{verdict}</p>}
        </>
      )}
    </Card>
  );
}
