import { redirect } from 'next/navigation';

/** The old address of this page. */
export default function HiringPosts() {
  redirect('/hiring-feed?add=1');
}
