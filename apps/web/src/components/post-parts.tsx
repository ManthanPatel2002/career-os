'use client';

import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Field, Input, Notice, Select, Textarea, cn } from '@/components/ui';
import { MATCH_FACTS, RISK_LABELS, fmtDate, type RiskLevel } from '@/lib/constants';

export const TYPE: Record<string, string> = { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', freelance: 'Freelance', internship: 'Internship', temporary: 'Temporary' };
export const MODE: Record<string, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };
const PER: Record<string, string> = { year: 'a year', month: 'a month', week: 'a week', day: 'a day', hour: 'an hour' };
const RISK_TONE: Record<RiskLevel, 'default' | 'amber' | 'red'> = { low: 'default', check: 'amber', suspicious: 'red', high: 'red' };

/** Work, not people: the badge says what is worth checking, never that somebody is dishonest. */
export function RiskBadge({ level }: { level?: RiskLevel | null }) {
  return level ? <Badge tone={RISK_TONE[level]} title="Signs in the text that are worth a second look. Separate from the match.">{RISK_LABELS[level]}</Badge> : null;
}
export function RiskReasons({ reasons }: { reasons: Array<{ key: string; why: string; quote?: string | null }> }) {
  if (!reasons.length) return <p className="text-sm text-muted">No sign that usually deserves a second look was found. That does not prove that the opening is genuine.</p>;
  return (
    <ul className="space-y-2.5 text-sm">
      {reasons.map((r) => (
        <li key={`${r.key}${r.quote ?? ''}`} className="flex gap-2.5">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
          <div className="min-w-0"><p>{r.why}</p>{r.quote && <blockquote className="mt-0.5 break-words border-l-2 border-warn/50 pl-2 text-[13px] text-muted">{r.quote}</blockquote>}</div>
        </li>
      ))}
    </ul>
  );
}

/** How much of what a match needs is really in the post. */
export function KnownFacts({ known }: { known?: { facts: string[]; missing: string[]; of: number } | null }) {
  if (!known) return null;
  const names = known.missing.map((k) => MATCH_FACTS[k as keyof typeof MATCH_FACTS]);
  return <p className="text-[13px] text-muted">Based on {known.facts.length} of {known.of} facts.{names.length ? ` The post does not say: ${names.join(', ')}.` : ''}</p>;
}

export const payWords = (p: { min: number | null; max: number | null; currency: string | null; period: string | null }): string => {
  const n = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const range = p.min != null && p.max != null && p.min !== p.max ? `${n(p.min)} to ${n(p.max)}` : p.min != null && p.max == null ? `from ${n(p.min)}` : p.max != null && p.min == null ? `up to ${n(p.max)}` : n((p.min ?? p.max)!);
  return [p.currency, range, p.period ? PER[p.period] : null].filter(Boolean).join(' ');
};
const yearWords = (y: { min: number | null; max: number | null }) => (y.min != null && y.max != null ? (y.min === y.max ? `${y.min} years` : `${y.min} to ${y.max} years`) : y.min != null ? `${y.min} years or more` : `up to ${y.max} years`);

const ROWS: Array<[string, string, (v: any) => string]> = [
  ['company', 'Company', String], ['places', 'Place', (v) => v.join(', ')], ['work', 'Work arrangement', (v) => MODE[v] ?? v], ['employment', 'Employment', (v) => TYPE[v] ?? v], ['years', 'Experience', yearWords], ['pay', 'Pay', payWords], ['skills', 'Skills asked for', (v) => v.join(', ')], ['preferred', 'Nice to have', (v) => v.join(', ')],
  ['education', 'Education', String], ['duration', 'Duration', String], ['deadline', 'Apply until', (v) => fmtDate(v)], ['joining', 'Joining', String], ['industry', 'Industry', String],
];
const SURE: Record<string, string> = { medium: 'Probably', low: 'Not sure' };

/** One value with the words it was read from. */
export function FactRow({ label, fact, show }: { label: string; fact: any; show: string }) {
  const words = fact.quote && fact.quote.trim().toLowerCase() !== show.trim().toLowerCase() ? fact.quote : null;
  return (
    <div className="grid gap-x-4 gap-y-0.5 border-t border-line-soft py-2.5 first:border-t-0 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      <dt className="text-[13px] font-semibold text-soft">{label}</dt>
      <dd className="min-w-0 text-sm">
        <span className="break-words">{show}</span>
        {fact.by === 'you' ? <span className="ml-2 text-xs text-muted">entered by you</span> : SURE[fact.sure] && <span className="ml-2 text-xs font-medium text-warn">{SURE[fact.sure]}</span>}
        {words && <span className="mt-0.5 block break-words text-xs text-muted">In the post: “{words}”</span>}
      </dd>
    </div>
  );
}
export function OpeningFactsList({ o }: { o: any }) {
  const rows = ROWS.filter(([k]) => o[k]);
  return rows.length ? <dl>{rows.map(([k, label, f]) => <FactRow key={k} label={label} fact={o[k]} show={f(o[k].value)} />)}</dl> : <p className="text-sm text-muted">The post gives no more details about this role.</p>;
}

const words = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const num = (s: string) => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));

/** Correct what was read. Only what you change is sent, and an empty field means: the post does not say it. */
export function EditOpening({ o, busy, onSave, onCancel, isNew }: { o: any; busy: boolean; onSave: (edit: Record<string, unknown>) => void; onCancel: () => void; isNew?: boolean }) {
  const v = (k: string) => o?.[k]?.value;
  const first = {
    title: v('title') ?? '', company: v('company') ?? '', places: (v('places') ?? []).join(', '), work: v('work') ?? '', employment: v('employment') ?? '', min: String(v('years')?.min ?? ''), max: String(v('years')?.max ?? ''),
    payMin: String(v('pay')?.min ?? ''), payMax: String(v('pay')?.max ?? ''), currency: v('pay')?.currency ?? '', period: v('pay')?.period ?? '', skills: (v('skills') ?? []).join(', '), preferred: (v('preferred') ?? []).join(', '), education: v('education') ?? '', duration: v('duration') ?? '', deadline: v('deadline') ?? '', joining: v('joining') ?? '',
  };
  const [f, setF] = useState(first);
  const changed = (...k: Array<keyof typeof first>) => k.some((x) => f[x] !== first[x]);
  const set = (k: keyof typeof first) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const edit: Record<string, unknown> = {};
    for (const k of ['title', 'company', 'work', 'employment', 'education', 'duration', 'deadline', 'joining'] as const) if (changed(k)) edit[k] = f[k].trim() || null;
    for (const k of ['places', 'skills', 'preferred'] as const) if (changed(k)) edit[k] = words(f[k]).length ? words(f[k]) : null;
    if (changed('min', 'max')) edit.years = num(f.min) == null && num(f.max) == null ? null : { min: num(f.min), max: num(f.max) };
    if (changed('payMin', 'payMax', 'currency', 'period')) edit.pay = num(f.payMin) == null && num(f.payMax) == null ? null : { min: num(f.payMin), max: num(f.payMax), currency: f.currency.trim().toUpperCase() || null, period: f.period || null };
    onSave(edit);
  };
  return (
    <form onSubmit={save} className="space-y-4" aria-label={isNew ? 'Add an opening' : `Correct ${first.title || 'this opening'}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Role"><Input required minLength={2} value={f.title} onChange={set('title')} /></Field>
        <Field label="Company"><Input value={f.company} onChange={set('company')} /></Field>
        <Field label="Places" hint="separated by commas"><Input value={f.places} onChange={set('places')} /></Field>
        <Field label="Work arrangement"><Select value={f.work} onChange={set('work')}><option value="">Not said</option>{Object.entries(MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Employment"><Select value={f.employment} onChange={set('employment')}><option value="">Not said</option>{Object.entries(TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Years of experience" group><div className="flex items-center gap-2"><Input aria-label="Lowest years" inputMode="numeric" value={f.min} onChange={set('min')} /><span className="text-sm text-muted">to</span><Input aria-label="Highest years" inputMode="numeric" value={f.max} onChange={set('max')} /></div></Field>
        <Field label="Pay" group><div className="flex items-center gap-2"><Input aria-label="Lowest pay" inputMode="numeric" value={f.payMin} onChange={set('payMin')} /><span className="text-sm text-muted">to</span><Input aria-label="Highest pay" inputMode="numeric" value={f.payMax} onChange={set('payMax')} /></div></Field>
        <Field label="Currency and period" group><div className="flex gap-2"><Input aria-label="Currency" maxLength={3} placeholder="INR" value={f.currency} onChange={set('currency')} className="w-20" /><Select aria-label="Period" value={f.period} onChange={set('period')}><option value="">Not said</option>{Object.entries(PER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div></Field>
        <Field label="Skills asked for" hint="separated by commas"><Input value={f.skills} onChange={set('skills')} /></Field>
        <Field label="Nice to have" hint="separated by commas"><Input value={f.preferred} onChange={set('preferred')} /></Field>
        <Field label="Education"><Input value={f.education} onChange={set('education')} /></Field>
        <Field label="Duration"><Input value={f.duration} onChange={set('duration')} /></Field>
        <Field label="Apply until"><Input type="date" value={f.deadline} onChange={set('deadline')} /></Field>
        <Field label="Joining"><Input value={f.joining} onChange={set('joining')} /></Field>
      </div>
      <p className="text-[13px] text-muted">Leave a field empty when the post does not say it. The original text stays as it is.</p>
      <div className="flex justify-end gap-2"><Button type="button" onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save</Button></div>
    </form>
  );
}

/** The words of the post, exactly as they came. */
export function OriginalText({ text, removed, className }: { text: string | null; removed?: boolean; className?: string }) {
  if (removed || !text) return <Notice>{removed ? 'The text of this post was deleted, as you chose in the settings.' : 'Only the address is known.'}</Notice>;
  return <div className={cn('max-h-[60vh] overflow-y-auto whitespace-pre-wrap break-words rounded-btn bg-panel-2 p-3.5 text-sm leading-relaxed', className)} tabIndex={0} role="region" aria-label="Original text">{text}</div>;
}

export function PasteText({ busy, onSave }: { busy: boolean; onSave: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(text); }} className="space-y-3">
      <Field label="Text of the post"><Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <div className="flex justify-end"><Button type="submit" variant="primary" disabled={text.trim().length < 20} loading={busy}>Read this text</Button></div>
    </form>
  );
}
