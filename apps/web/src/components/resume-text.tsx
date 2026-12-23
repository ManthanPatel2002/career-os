'use client';

import { EXTRA_KINDS, type ExtraKind } from '@/lib/constants';

/** The text of a resume, from the same document as the files. */
export function ResumeText({ doc }: { doc: any }) {
  return (
    <article aria-label="Resume" className="rounded-xl border border-line bg-white px-5 py-7 text-[13px] leading-relaxed sm:px-10 sm:py-9">
      <header>
        <div className="break-words font-head text-2xl font-bold">{doc.name}</div>
        <div className="mt-0.5 break-words text-soft">{[doc.headline, ...doc.contact].filter(Boolean).join(' · ')}</div>
      </header>
      {doc.summary && <Section title="Summary"><p>{doc.summary}</p></Section>}
      {doc.skills.length > 0 && <Section title="Skills">{doc.skills.map((s: any) => <div key={s.category}><b>{s.category}:</b> {s.items.join(', ')}</div>)}</Section>}
      {doc.experience.length > 0 && (
        <Section title="Experience">
          {doc.experience.map((e: any, i: number) => (
            <div key={i} className="mb-3">
              <div className="flex flex-wrap justify-between gap-x-3"><b>{e.title}{e.organization ? ` · ${e.organization}` : ''}</b><span className="text-soft">{e.dates}</span></div>
              <ul className="list-disc pl-5">{e.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>
            </div>
          ))}
        </Section>
      )}
      {doc.projects.length > 0 && (
        <Section title="Projects">
          {doc.projects.map((p: any, i: number) => (
            <div key={i} className="mb-3">
              <div className="flex flex-wrap justify-between gap-x-3"><b>{p.title}</b><span className="text-soft">{p.dates}</span></div>
              {p.subtitle && <div className="text-soft">{p.subtitle}</div>}
              <ul className="list-disc pl-5">{p.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>
            </div>
          ))}
        </Section>
      )}
      {doc.education.length > 0 && <Section title="Education">{doc.education.map((e: any, i: number) => <div key={i} className="flex flex-wrap justify-between gap-x-3"><span><b>{e.title}</b>{e.organization ? `, ${e.organization}` : ''}{e.detail ? `, ${e.detail}` : ''}</span><span className="text-soft">{e.dates}</span></div>)}</Section>}
      {doc.extras?.map((x: any) => <Section key={x.kind} title={EXTRA_KINDS[x.kind as ExtraKind]}>{x.items.map((i: any, k: number) => <div key={k}>{[i.title, i.organization, i.detail, i.dates].filter(Boolean).join(', ')}</div>)}</Section>)}
      {doc.certifications.length > 0 && <Section title="Certifications">{doc.certifications.map((c: any, i: number) => <div key={i}>{c.title}{c.organization ? `, ${c.organization}` : ''}</div>)}</Section>}
    </article>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4">
      <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-brand-2">{title}</h3>
      {children}
    </section>
  );
}
