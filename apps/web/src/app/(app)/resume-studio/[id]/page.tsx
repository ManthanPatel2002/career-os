'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { CheckPanel } from '@/components/resume/check';
import { HelpPanel, SuggestHere } from '@/components/resume/help';
import { ResumeEditor, type EditorParts } from '@/components/resume/editor';
import { Loading } from '@/components/ui';

const PARTS: EditorParts = { right: [{ value: 'help', label: 'Help', body: (d, open) => <HelpPanel d={d} onOpen={open} /> }, { value: 'check', label: 'Check', body: (d, open) => <CheckPanel d={d} onOpen={open} suggest={(f) => <SuggestHere d={d} f={f} />} /> }] };

export default function ResumeEditorPage() {
  const { id } = useParams<{ id: string }>();
  return <Suspense fallback={<Loading rows={8} />}><ResumeEditor key={id} id={id} parts={PARTS} /></Suspense>;
}
