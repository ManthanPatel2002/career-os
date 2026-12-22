'use client';

import { useParams } from 'next/navigation';
import { AchievementEditor, type AchievementForm } from '@/components/achievement-editor';
import { ErrorBox, Loading, PageHeader } from '@/components/ui';
import { useApi } from '@/lib/hooks';

export default function EditAchievement() {
  const { id } = useParams<{ id: string }>();
  const q = useApi<AchievementForm>(['achievement', id], `/evidence/achievements/${id}`);
  if (q.data && !q.isFetching) return <AchievementEditor key={id} item={q.data} />;
  // Another record is never opened in place of a missing one.
  return <><PageHeader back={{ href: '/evidence', label: 'Evidence vault' }} title="Edit achievement" />{q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} back={{ href: '/evidence', label: 'Evidence vault' }} /> : <Loading rows={5} />}</>;
}
