'use client';

import { notFound, redirect, useParams } from 'next/navigation';
import { JobList, type JobFilters } from '@/components/jobs';
import { PageHeader } from '@/components/ui';
import { useLocationLabels } from '@/lib/hooks';

type Segment = { title: string; subtitle: string; sections: Array<{ title: string; preset: JobFilters }> };

/** Sections; location ones are named from the user's own tier labels. Old slugs keep working. */
function segments(L: Record<number, string>): Record<string, Segment> {
  const area = (n: 1 | 2 | 3): Segment => ({ title: `${L[n]} Jobs`, subtitle: `Priority ${n}: on-site and hybrid roles in ${L[n]}. Change your areas in Career Profile → Locations.`, sections: [{ title: L[n], preset: { tier: n } }] });
  const remoteHome: Segment = { title: `${L[4]} Jobs`, subtitle: 'Priority 4: remote roles that say your home country (or region) is eligible.', sections: [{ title: L[4], preset: { tier: 4 } }] };
  const otherHome: Segment = { title: `${L[5]} Jobs`, subtitle: 'Priority 5: on-site and hybrid roles elsewhere in your home country.', sections: [{ title: L[5], preset: { tier: 5 } }] };
  return {
    'area-1': area(1),
    'area-2': area(2),
    'area-3': area(3),
    'remote-home': remoteHome,
    'other-home': otherHome,
    international: { title: 'International Remote', subtitle: 'Priority 6: remote roles worldwide. Check each posting for country restrictions.', sections: [{ title: 'International remote', preset: { tier: 6 } }] },
    'international-onsite': { title: 'International Onsite', subtitle: 'Priority 8 (opt-in): onsite roles abroad. Relocation or visa support is shown only when the posting says so.', sections: [{ title: 'International onsite', preset: { tier: 8 } }] },
    freelance: { title: 'Freelance Projects', subtitle: 'Priority 7: gigs and freelance leads from feeds, communities and hiring posts.', sections: [{ title: 'Freelance opportunities', preset: { kinds: 'freelance,hiring_post' } }] },
    contract: { title: 'Contract Jobs', subtitle: 'Fixed-term and contract roles, in every location.', sections: [{ title: 'Contract', preset: { kind: 'contract' } }] },
    startup: { title: 'Startup Opportunities', subtitle: 'Postings that describe an early-stage company (startup, seed, Series A/B, founding engineer) or come from startup communities.', sections: [{ title: 'Startups', preset: { startup: true } }] },
    // Earlier links keep working.
    ahmedabad: area(1),
    gandhinagar: area(2),
    gujarat: area(3),
    'remote-india': remoteHome,
    'other-india': otherHome,
    india: otherHome,
    remote: { title: 'Remote Jobs', subtitle: 'Priorities 4 and 6 as separate sections.', sections: [{ title: L[4], preset: { tier: 4 } }, { title: 'International remote', preset: { tier: 6 } }] },
  };
}

export default function SegmentPage() {
  const { segment } = useParams<{ segment: string }>();
  const labels = useLocationLabels();
  const s = segments(labels)[segment];
  // Alerts stored earlier point here with the id of a job.
  if (/^[a-f0-9]{24}$/.test(segment)) redirect(`/job/${segment}`);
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
