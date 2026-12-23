'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Toaster } from 'sonner';
import { ApiError } from '@/lib/api';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Coming back to this tab shows what a scan, another tab or a connected program changed meanwhile. Open forms keep what is typed (useDraft).
          queries: { staleTime: 20_000, refetchOnWindowFocus: 'always', retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster theme="light" position="bottom-right" richColors />
    </QueryClientProvider>
  );
}
