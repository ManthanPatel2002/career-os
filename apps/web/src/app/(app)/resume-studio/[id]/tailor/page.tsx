'use client';

import { useParams } from 'next/navigation';
import { TailoringPage } from '@/components/resume/tailor';

export default function TailorPage() {
  const { id } = useParams<{ id: string }>();
  return <TailoringPage key={id} id={id} />;
}
