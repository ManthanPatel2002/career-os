'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ResumeEditor } from '@/components/resume/editor';
import { Loading } from '@/components/ui';

export default function ResumeEditorPage() {
  const { id } = useParams<{ id: string }>();
  return <Suspense fallback={<Loading rows={8} />}><ResumeEditor key={id} id={id} /></Suspense>;
}
