'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { JobCard } from '@/components/jobs';
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, Pager, Select } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { TIER_CHOICES } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';

export default function Matches() {
  const tierLabel = useLocationLabels();
  const [page, setPage] = useState(1);
  const [minScore, setMinScore] = useState('50');
  const [tier, setTier] = useState('');
  const params = { page, limit: 20, minScore, tier };
  const list = useApi<any>(['matches', params], `/job-matches${qs(params)}`);
  const dist = useApi<any[]>(['match-dist'], '/job-matches/distribution');
  const gaps = useApi<any[]>(['skill-gaps'], '/job-matches/skill-gaps');
  const recompute = useAction(() => api('/job-matches/recompute', { body: { force: true } }), { success: (r: any) => `Re-scored ${r.computed} of ${r.total} jobs`, invalidate: [['matches'], ['match-dist'], ['skill-gaps'], ['jobs']] });
  return (
    <>
      <PageHeader title="AI Job Matches" subtitle={<>A weighted comparison of your profile with each job. You set the weights in <Link href="/settings?tab=matching" className="text-brand-2 hover:underline">Settings</Link>. It is not a hiring probability.</>} actions={<Button onClick={() => recompute.mutate(undefined)} loading={recompute.isPending}>Re-score all</Button>} />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="Score distribution">
          <div className="h-44">
            <ResponsiveContainer>
              <BarChart data={dist.data ?? []}>
                <XAxis dataKey="range" stroke="#5b6169" fontSize={11} />
                <YAxis allowDecimals={false} stroke="#5b6169" fontSize={11} width={28} />
                <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e4e6e1' }} />
                <Bar dataKey="count" fill="#0e7c66" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Most requested skills you are missing (jobs scoring 50+)">
          {gaps.data?.length ? (
            <>
            <div className="flex flex-wrap gap-1.5">
              {gaps.data.map((g) => (
                <Badge key={g.skill} tone="red">
                  {g.skill} · {g.jobs}
                </Badge>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">Missing in this many of {gaps.data[0].of} jobs. See <Link href="/skills" className="text-brand-2 hover:underline">Skill Gap Analysis</Link> for one role at a time.</p>
            </>
          ) : (
            <p className="text-sm text-muted">{gaps.isSuccess ? 'No gaps yet. Score some jobs first.' : gaps.isError ? 'Could not be loaded.' : 'Loading…'}</p>
          )}
        </Card>
      </div>
      <Card
        title="Ranked matches"
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={minScore} onChange={(e) => { setMinScore(e.target.value); setPage(1); }} aria-label="Minimum score" className="w-28">
              <option value="0">All</option>
              <option value="50">50+</option>
              <option value="60">60+</option>
              <option value="75">75+</option>
            </Select>
            <Select value={tier} onChange={(e) => { setTier(e.target.value); setPage(1); }} aria-label="Location" className="w-44">
              <option value="">All locations</option>
              {TIER_CHOICES.map((t) => (
                <option key={t} value={t}>{tierLabel[t as number]}</option>
              ))}
            </Select>
          </div>
        }
      >
        {list.isLoading ? <Loading /> : list.isError ? <ErrorBox error={list.error} /> : list.data.items.length ? (
          <div className="space-y-2">
            {list.data.items.map((m: any) => <JobCard key={m._id} job={{ ...m.job, match: { score: m.score, result: m.result } }} />)}
            <Pager page={page} total={list.data.total} limit={20} onPage={setPage} />
          </div>
        ) : (
          <Empty title="No matches at this threshold" body="Lower the minimum score or run Job Research to find more listings." />
        )}
      </Card>
    </>
  );
}
