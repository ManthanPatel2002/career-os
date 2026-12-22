import { redirect } from 'next/navigation';

/** Everything about one interview is on the coach page now; old links and notifications still lead there. */
export default async function InterviewPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/interviews?open=${encodeURIComponent((await params).id)}`);
}
