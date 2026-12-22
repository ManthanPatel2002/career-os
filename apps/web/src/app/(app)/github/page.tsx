import { redirect } from 'next/navigation';

/** GitHub is part of the portfolio page. The old address keeps working. */
export default function GitHubPage() {
  redirect('/portfolio?settings=github');
}
