'use client';

import { notFound, useParams } from 'next/navigation';
import { JobList, type JobFilters } from '@/components/jobs';
import { PageHeader } from '@/components/ui';

const SEGMENTS: Record<string, { title: string; subtitle: string; sections: Array<{ title: string; preset: JobFilters }> }> = {
  ahmedabad: { title: 'Ahmedabad Jobs', subtitle: 'Priority 1 — on-site and hybrid roles in Ahmedabad.', sections: [{ title: 'Ahmedabad', preset: { tier: 1 } }] },
  gandhinagar: { title: 'Gandhinagar Jobs', subtitle: 'Priority 2 — Gandhinagar and GIFT City.', sections: [{ title: 'Gandhinagar', preset: { tier: 2 } }] },
  gujarat: { title: 'Gujarat Jobs', subtitle: 'Priority 3 — rest of Gujarat (Vadodara, Surat, Rajkot…).', sections: [{ title: 'Gujarat', preset: { tier: 3 } }] },
  india: { title: 'India Jobs', subtitle: 'Priority 4 — other Indian cities.', sections: [{ title: 'Other India', preset: { tier: 4 } }] },
  remote: { title: 'Remote Jobs', subtitle: 'Priority 5 and 6 — shown as separate sections.', sections: [{ title: 'Remote — India eligible', preset: { tier: 5 } }, { title: 'International remote', preset: { tier: 6 } }] },
  freelance: { title: 'Freelance', subtitle: 'Gigs and freelance leads from feeds, communities and hiring posts.', sections: [{ title: 'Freelance opportunities', preset: { kind: 'freelance' } }] },
  contract: { title: 'Contract Jobs', subtitle: 'Fixed-term and contract roles.', sections: [{ title: 'Contract', preset: { kind: 'contract' } }] },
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
