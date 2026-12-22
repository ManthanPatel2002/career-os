import { limitText } from '@careeros/shared/dist/alerts';
import { toast } from 'sonner';
import { useApi } from './hooks';

/**
 * The daily limit for LinkedIn messages, checked before CareerOS copies a text and opens LinkedIn. A message you did
 * send can always be written down, also above the limit.
 */
export function useLinkedInLimit() {
  const q = useApi<any>(['safety'], '/settings/safety');
  const l = q.data?.today.linkedin;
  return {
    /** True when today's limit is reached. The reason is shown. */
    stop: () => {
      if (!l || l.left > 0) return false;
      toast.error(limitText('linkedin', l.sent));
      return true;
    },
  };
}
