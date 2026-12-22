'use client';

import { Button, LinkButton } from '@/components/ui';

/** A page that breaks while it is drawn. The menu stays, so everything else is still in reach. */
export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md text-center">
      <h1 className="text-[26px] font-bold">This page could not be shown</h1>
      <p className="mt-2 text-sm text-soft">Something in CareerOS went wrong here. What you saved is still there.</p>
      <p className="mt-2 break-words text-xs text-muted">{error.message}</p>
      <div className="mt-5 flex justify-center gap-2.5"><Button variant="primary" onClick={reset}>Try again</Button><LinkButton href="/dashboard">Go to Home</LinkButton></div>
    </div>
  );
}
