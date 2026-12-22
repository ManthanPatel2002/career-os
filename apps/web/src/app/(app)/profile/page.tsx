'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ProfileForm } from '@/components/profile-form';
import { Items, TYPE_LABEL } from '@/components/profile-items';
import { ProfileView } from '@/components/profile-view';
import { ResumeImport } from '@/components/resume-import';
import { Badge, Card, Loading, PageHeader, Tabs } from '@/components/ui';
import { fmtDate } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

const TITLE: Record<string, string> = { edit: 'Edit profile', import: 'Import from resume', ...TYPE_LABEL };
const BACK = { href: '/profile', label: 'Career profile' };

function Uploads() {
  const uploads = useApi<any[]>(['resume-uploads'], '/resumes?kind=upload');
  if (!uploads.data?.length) return null;
  return <Card title="Files you imported"><ul className="space-y-2 text-sm">{uploads.data.map((u) => <li key={u._id} className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words">{u.name} <span className="text-muted">{fmtDate(u.createdAt)}</span></span><Badge tone={u.status === 'parsed' ? 'green' : 'red'}>{u.status === 'parsed' ? 'Read' : 'Could not be read'}</Badge></li>)}</ul></Card>;
}

function Profile() {
  const router = useRouter();
  const asked = useSearchParams().get('tab') ?? '';
  const tab = asked in TITLE ? asked : '';
  if (!tab) return <ProfileView />;
  return (
    <>
      <PageHeader back={BACK} title={TITLE[tab]} subtitle={tab === 'import' ? 'CareerOS reads the file on this computer and shows what it found. You choose what goes into your profile.' : tab === 'edit' ? undefined : 'Only entries you wrote or confirmed are used in resumes, messages and match scores.'} />
      {!['edit', 'import'].includes(tab) && <div className="mb-4"><Tabs label="Parts of your profile" value={tab} onChange={(t) => router.push(`/profile?tab=${t}`)} items={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} /></div>}
      {tab === 'edit' ? <ProfileForm onSaved={() => router.push('/profile')} /> : tab === 'import' ? <div className="max-w-3xl space-y-4"><Card title="Your resume"><ResumeImport /></Card><Uploads /></div> : <Items key={tab} type={tab} />}
    </>
  );
}

export default function ProfilePage() {
  return <Suspense fallback={<Loading />}><Profile /></Suspense>;
}
