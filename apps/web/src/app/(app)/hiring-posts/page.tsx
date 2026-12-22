import { redirect } from 'next/navigation';

/** Hiring posts are part of the leads page; the old link opens the dialog to paste one. */
export default function HiringPosts() {
  redirect('/jobs/freelance?paste=1');
}
