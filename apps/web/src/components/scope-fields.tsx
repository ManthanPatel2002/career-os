'use client';

import { Field, Input, Textarea } from './ui';

const LISTS = [['inScope', 'Included'], ['deliverables', 'What you hand over'], ['outOfScope', 'Not included'], ['assumptions', 'Assumptions']] as const;
export interface ScopeForm { summary: string; inScope: string; deliverables: string; outOfScope: string; assumptions: string; acceptance: string; revisions: string }

const toLines = (s: string) => s.split('\n').map((x) => x.replace(/^\s*[-*•]\s+/, '').trim()).filter((x) => x.length > 1);
export const numOr = (s: string) => (s.trim() === '' ? null : Number(s));
/** A stored scope as text for the form, and back. */
export const scopeForm = (s: any): ScopeForm => ({ summary: s.summary ?? '', inScope: (s.inScope ?? []).join('\n'), deliverables: (s.deliverables ?? []).join('\n'), outOfScope: (s.outOfScope ?? []).join('\n'), assumptions: (s.assumptions ?? []).join('\n'), acceptance: s.acceptance ?? '', revisions: s.revisions != null ? String(s.revisions) : '' });
export const scopeBody = (f: ScopeForm) => ({ summary: f.summary.trim() || null, inScope: toLines(f.inScope), deliverables: toLines(f.deliverables), outOfScope: toLines(f.outOfScope), assumptions: toLines(f.assumptions), acceptance: f.acceptance.trim() || null, revisions: numOr(f.revisions) });

/** The scope of work, for a proposal and for a client project. */
export function ScopeFields({ f, onChange }: { f: ScopeForm; onChange: (f: ScopeForm) => void }) {
  const set = (k: keyof ScopeForm) => (e: { target: { value: string } }) => onChange({ ...f, [k]: e.target.value });
  return (
    <>
      <Field label="What this is about"><Textarea rows={2} value={f.summary} onChange={set('summary')} /></Field>
      <div className="grid gap-3 md:grid-cols-2">
        {LISTS.map(([k, label]) => <Field key={k} label={label} hint="one per line"><Textarea rows={4} value={f[k]} onChange={set(k)} /></Field>)}
        <Field label="Done when" hint="who checks it, and how"><Textarea rows={2} value={f.acceptance} onChange={set('acceptance')} /></Field>
        <Field label="Rounds of changes included"><Input type="number" min="0" max="50" value={f.revisions} onChange={set('revisions')} /></Field>
      </div>
    </>
  );
}
