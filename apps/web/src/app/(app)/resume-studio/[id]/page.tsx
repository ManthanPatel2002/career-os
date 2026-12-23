'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { CheckPanel } from '@/components/resume/check';
import { ResumeEditor, type EditorParts } from '@/components/resume/editor';
import { Loading } from '@/components/ui';

const PARTS: EditorParts = { right: [{ value: 'check', label: 'Check', body: (d, open) => <CheckPanel d={d} onOpen={open} /> }] };

export default function ResumeEditorPage() {
  const { id } = useParams<{ id: string }>();
  return <Suspense fallback={<Loading rows={8} />}><ResumeEditor key={id} id={id} parts={PARTS} /></Suspense>;
}
