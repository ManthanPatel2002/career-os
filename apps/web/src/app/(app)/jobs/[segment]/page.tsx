'use client';

import { notFound, useParams } from 'next/navigation';
import { JobList, type JobFilters } from '@/components/jobs';
import { PageHeader } from '@/components/ui';

const SEGMENTS: Record<string, { title: string; subtitle: string; sections: Array<{ title: string; preset: JobFilters }> }> = {
  ahmedabad: { title: 'Ahmedabad Jobs', subtitle: 'Priority 1: on-site and hybrid roles in Ahmedabad.', sections: [{ title: 'Ahmedabad', preset: { tier: 1 } }] },
  gandhinagar: { title: 'Gandhinagar Jobs', subtitle: 'Priority 2: Gandhinagar and GIFT City.', sections: [{ title: 'Gandhinagar', preset: { tier: 2 } }] },
  gujarat: { title: 'Gujarat Jobs', subtitle: 'Priority 3: rest of Gujarat (Vadodara, Surat, Rajkot…).', sections: [{ title: 'Gujarat', preset: { tier: 3 } }] },
  'remote-india': { title: 'Remote India Jobs', subtitle: 'Priority 4: remote roles that state India (or your region) is eligible.', sections: [{ title: 'Remote India', preset: { tier: 4 } }] },
  'other-india': { title: 'Other India Jobs', subtitle: 'Priority 5: on-site and hybrid roles in other Indian cities.', sections: [{ title: 'Other India', preset: { tier: 5 } }] },
  international: { title: 'International Remote', subtitle: 'Priority 6: remote roles worldwide. Check each posting for country restrictions.', sections: [{ title: 'International remote', preset: { tier: 6 } }] },
  'international-onsite': { title: 'International Onsite', subtitle: 'Priority 8 (opt-in): onsite roles abroad. Relocation or visa support is shown only when the posting says so.', sections: [{ title: 'International onsite', preset: { tier: 8 } }] },
  freelance: { title: 'Freelance Projects', subtitle: 'Priority 7: gigs and freelance leads from feeds, communities and hiring posts.', sections: [{ title: 'Freelance opportunities', preset: { kinds: 'freelance,hiring_post' } }] },
  contract: { title: 'Contract Jobs', subtitle: 'Fixed-term and contract roles, in every location.', sections: [{ title: 'Contract', preset: { kind: 'contract' } }] },
  startup: { title: 'Startup Opportunities', subtitle: 'Postings that describe an early-stage company (startup, seed, Series A/B, founding engineer) or come from startup communities.', sections: [{ title: 'Startups', preset: { startup: true } }] },
  // v1 links keep working.
  india: { title: 'Other India Jobs', subtitle: 'Priority 5: other Indian cities.', sections: [{ title: 'Other India', preset: { tier: 5 } }] },
  remote: { title: 'Remote Jobs', subtitle: 'Priorities 4 and 6 as separate sections.', sections: [{ title: 'Remote India', preset: { tier: 4 } }, { title: 'International remote', preset: { tier: 6 } }] },
};

export default function SegmentPage() {
  const { segment } = useParams<{ segment: string }>();
  const s = SEGMENTS[segment];
  if (!s) notFound();
  return (
    <>
      <PageHeader title={s.title} subtitle={s.subtitle} />
      <div className="space-y-4">
        {s.sections.map((sec) => (
          <JobList key={sec.title} title={sec.title} preset={sec.preset} />
        ))}
      </div>
    </>
  );
}
