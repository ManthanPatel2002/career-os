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
      {/* The colours that come with the messages are too pale to read for some people. */}
      <Toaster theme="light" position="bottom-right" richColors style={{ '--success-text': 'hsl(140 100% 21%)', '--info-text': 'hsl(210 92% 33%)', '--warning-text': 'hsl(31 92% 28%)', '--error-text': 'hsl(360 100% 36%)' } as React.CSSProperties} />
    </QueryClientProvider>
  );
}
