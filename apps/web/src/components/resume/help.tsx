'use client';

import { ArrowRight, Check, Pencil, Plus, Sparkles, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import { LINE_ACTIONS, RESUME_SECTIONS_EN, SUMMARY_ACTIONS, achievementFromParts, fmtDateTime, plural, type CheckFinding, type CheckPlace, type SuggestTarget } from '@/lib/constants';
import { useApi } from '@/lib/hooks';
import type { ResumeDraft, ResumeRecord } from '@/lib/resume-draft';
import { Badge, Button, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, Textarea, cn } from '@/components/ui';

export interface Suggestion { id: string; resumeId: string; action: string; target: SuggestTarget; place: CheckPlace; entryTitle: string | null; old: string | string[]; now: string | string[]; reason: string; by: string; state: 'open' | 'accepted' | 'refused' | 'gone'; edited: boolean; taken: string | string[] | null; at: string; decidedAt: string | null }
interface Answer { suggestions: Suggestion[]; questions: string[]; notes: string[]; notice: string | null }
const LINK = 'text-[13px] font-semibold text-brand-2 hover:underline disabled:opacity-60';

/** What a suggestion is about, in words. */
export function aboutSuggestion(s: Suggestion): string {
  const t = s.target;
  if (t.kind === 'summary') return 'Summary';
  if (t.kind === 'headline') return 'Headline';
  if (t.kind === 'skill') return `Show the skill “${t.skill}”`;
  if (t.kind === 'entry') return t.show ? `Add “${String(s.now)}”` : `Leave out “${String(s.old)}”`;
  if (t.kind === 'list') return t.list === 'order' ? 'Order of the sections' : 'Another order';
  if (t.kind === 'lines') return `Order of the lines${s.entryTitle ? ` of ${s.entryTitle}` : ''}`;
  return `${t.kind === 'line' && t.line === undefined ? 'New line' : 'Line'}${s.entryTitle ? ` of ${s.entryTitle}` : ''}`;
}
const words = (v: string | string[]) => (Array.isArray(v) ? v.map((x) => (RESUME_SECTIONS_EN as Record<string, string>)[x] ?? x).join(' · ') : v);

/** One suggestion: old text, new text, reason. It counts only when you take it over. */
export function SuggestionCard({ s, decide }: { s: Suggestion; decide: (s: Suggestion, b: { state: 'accepted' | 'refused'; text?: string }) => Promise<void> }) {
  const [own, setOwn] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const go = async (state: 'accepted' | 'refused', text?: string) => { setBusy(state); await decide(s, { state, text }); setBusy(''); };
  const text = typeof s.now === 'string' && !['skill', 'entry'].includes(s.target.kind);
  const about = aboutSuggestion(s);
  return (
    <li aria-label={`Suggestion: ${about}`} className="rounded-xl border border-line bg-panel p-3.5 text-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-soft"><span className="min-w-0 break-words">{about}</span><Badge tone={s.by === 'rules' ? 'default' : 'blue'}>{s.by === 'rules' ? 'fixed rule' : 'AI wording'}</Badge></div>
      {own === null ? (
        (text || Array.isArray(s.now)) && <div className="space-y-1.5">
          {words(s.old) && <p className="whitespace-pre-line break-words"><span className="sr-only">Now on the resume: </span><del className="text-muted decoration-accent/60">{words(s.old)}</del></p>}
          <p className="whitespace-pre-line break-words"><span className="sr-only">Suggested: </span><ins className="font-medium no-underline">{words(s.now)}</ins></p>
        </div>
      ) : <Textarea autoFocus rows={3} maxLength={4000} aria-label="Your own version" value={own} onChange={(e) => setOwn(e.target.value)} />}
      <p className="mt-2 break-words text-[13px] text-soft"><span className="font-semibold">Why:</span> {s.reason}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {own === null ? (
          <>
            <Button size="sm" variant="primary" loading={busy === 'accepted'} disabled={!!busy} onClick={() => void go('accepted')}><Check className="size-3.5" /> Take it over</Button>
            {text && <Button size="sm" disabled={!!busy} onClick={() => setOwn(String(s.now))}><Pencil className="size-3.5" /> Change it first</Button>}
            <Button size="sm" variant="ghost" loading={busy === 'refused'} disabled={!!busy} onClick={() => void go('refused')}><X className="size-3.5" /> No</Button>
          </>
        ) : <><Button size="sm" variant="primary" loading={busy === 'accepted'} disabled={!own.trim() || !!busy} onClick={() => void go('accepted', own.trim())}>Take my version over</Button><Button size="sm" variant="ghost" onClick={() => setOwn(null)}>Back</Button></>}
      </div>
    </li>
  );
}

/** Decides through the draft that is open, so that undo works and nothing you typed is lost. */
const decideIn = (d: ResumeDraft, done: (id: string) => void) => async (s: Suggestion, b: { state: 'accepted' | 'refused'; text?: string }) => {
  const r = await d.run(() => api<{ suggestion: Suggestion; resume: ResumeRecord | null }>(`/resume-suggestions/${s.id}`, { method: 'PATCH', body: b }), (x) => x.resume);
  // A refusal of the server means that the text has changed; the message says so, and the suggestion is of no use any more.
  done(s.id);
  if (r) toast.success(b.state === 'accepted' ? 'Taken over. Undo brings the old text back.' : 'Not taken over');
};

function AnswerView({ d, a, onChange }: { d: ResumeDraft; a: Answer; onChange: (a: Answer) => void }) {
  const decide = decideIn(d, (id) => onChange({ ...a, suggestions: a.suggestions.filter((s) => s.id !== id) }));
  return (
    <div className="space-y-3">
      {a.notes.map((n) => <p key={n} className="text-[13px]">{n}</p>)}
      {a.suggestions.length > 0 ? <ul className="space-y-2.5">{a.suggestions.map((s) => <SuggestionCard key={s.id} s={s} decide={decide} />)}</ul> : !a.notes.length && <p role="status" className="text-[13px] text-soft">No suggestion here. {a.questions.length ? 'These questions may help you to write it yourself.' : 'The text can stay as it is.'}</p>}
      {a.questions.length > 0 && <div className="rounded-xl bg-panel-2 px-3.5 py-3 text-[13px]"><p className="font-semibold">Only you know this</p><ul className="mt-1 list-disc space-y-0.5 pl-4.5">{a.questions.map((q) => <li key={q}>{q}</li>)}</ul></div>}
      {a.notice && <p className="text-xs text-muted">{a.notice}</p>}
    </div>
  );
}

/** Buttons for one text, and what comes back. */
export function WritingHelp({ d, where, entry, line }: { d: ResumeDraft; where: 'summary' | 'line'; entry?: string; line?: number }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState('');
  const v = d.data!.version;
  const job = !!v.jobId || !!v.tailoring;
  const all = Object.entries(where === 'summary' ? SUMMARY_ACTIONS : LINE_ACTIONS).filter(([k]) => (k !== 'tailor' || job) && (where !== 'summary' || k === 'generate' || k === 'technical' || !!d.content?.summary?.trim()));
  const ask = async (action: string) => {
    setBusy(action);
    try {
      if (!(await d.flush())) return;
      setAnswer(await api<Answer>(`/resumes/${d.id}/suggestions`, { body: { where, action, ...(where === 'line' ? { entry, line } : {}) } }));
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };
  return (
    <section aria-label={where === 'summary' ? 'Help with the summary' : 'Help with this line'} className="space-y-3 rounded-xl border border-line-soft bg-panel-2/60 p-3.5">
      <div className="flex flex-wrap gap-1.5">{all.map(([k, label]) => <Button key={k} size="sm" loading={busy === k} disabled={!!busy} onClick={() => void ask(k)}>{label}</Button>)}</div>
      {!answer && !busy && <p className="text-xs text-muted">You get a suggestion with old text, new text and a reason. Nothing changes until you take it over.</p>}
      {busy && <p role="status" className="text-xs text-muted">One moment…</p>}
      {answer && !busy && <AnswerView d={d} a={answer} onChange={setAnswer} />}
    </section>
  );
}

function LineHelp({ d, entry, line, text }: { d: ResumeDraft; entry: string; line: number; text: string }) {
  const [open, setOpen] = useState(false);
  if (!text.trim()) return null;
  return (
    <div className="mt-1">
      <button type="button" aria-expanded={open} aria-label={`Help with line ${line + 1}`} className={cn(LINK, 'inline-flex items-center gap-1 text-xs!')} onClick={() => setOpen(!open)}><Sparkles className="size-3" /> {open ? 'Close help' : 'Help with this line'}</button>
      {open && <div className="mt-2"><WritingHelp d={d} where="line" entry={entry} line={line} /></div>}
    </div>
  );
}

/** Four questions make one line. The words are yours; nothing is added. */
function AchievementBuilder({ d, entry }: { d: ResumeDraft; entry: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ action: '', work: '', tech: '', result: '' });
  const line = f.action.trim() && f.work.trim() ? achievementFromParts(f) : '';
  const facts = d.facts?.items[entry];
  const put = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><Plus className="size-3.5" /> Build an achievement</Button>
      {open && (
        <Modal open wide title="Build an achievement" onClose={() => setOpen(false)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!line) return; d.change((x) => ({ bulletOverrides: { ...(x.bulletOverrides ?? {}), [entry]: [...(x.bulletOverrides?.[entry] ?? facts?.bullets ?? []), line] } })); toast.success('The line is on this resume'); setF({ action: '', work: '', tech: '', result: '' }); setOpen(false); }}>
            <p className="text-sm text-soft">For {facts?.title ?? 'this entry'}. Say only what is true and what you could explain in an interview.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="What did you do?" hint="one verb"><Input autoFocus value={f.action} maxLength={60} placeholder="Rebuilt" onChange={put('action')} /></Field>
              <Field label="On what?"><Input value={f.work} maxLength={300} placeholder="the booking page" onChange={put('work')} /></Field>
              <Field label="With which tool or method?" hint="optional"><Input value={f.tech} maxLength={200} placeholder={facts?.skills?.slice(0, 2).join(' and ') || 'a weekly checklist'} onChange={put('tech')} /></Field>
              <Field label="What changed because of it?" hint="optional, with a figure only if you know it"><Input value={f.result} maxLength={300} placeholder="cut calls to the front desk by a third" onChange={put('result')} /></Field>
            </div>
            <div role="status" className="rounded-xl bg-panel-2 px-3.5 py-3 text-sm">{line || <span className="text-muted">Your line appears here.</span>}</div>
            {/\d|%/.test(f.result) && <p className="text-xs text-muted">The check asks where a figure is known from. You can write that down under Achievements.</p>}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={!line}>Add this line</Button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** Help inside one role or project. */
export const entryHelp = (d: ResumeDraft, entry: string): { lines: (line: number, text: string) => ReactNode; below: ReactNode } => ({
  lines: (line, text) => <LineHelp key={`${entry}:${line}`} d={d} entry={entry} line={line} text={text} />,
  below: <AchievementBuilder d={d} entry={entry} />,
});

/** The side panel: the whole resume at once, and what you decided before. */
export function HelpPanel({ d, onOpen }: { d: ResumeDraft; onOpen: (p: CheckPlace) => void }) {
  const q = useApi<{ suggestions: Suggestion[] }>(['resume-suggestions', d.id], `/resumes/${d.id}/suggestions${qs({})}`);
  const [extra, setExtra] = useState<Omit<Answer, 'suggestions'> | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    setBusy(true);
    try { if (await d.flush()) { const { suggestions: _s, ...rest } = await api<Answer>(`/resumes/${d.id}/suggestions`, { body: { where: 'resume' } }); setExtra(rest); await q.refetch(); } }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={4} />;
  const open = q.data.suggestions.filter((s) => s.state === 'open');
  const done = q.data.suggestions.filter((s) => s.state === 'accepted' || s.state === 'refused');
  const decide = decideIn(d, () => void q.refetch());
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><Button variant="primary" loading={busy} onClick={() => void ask()}><Sparkles className="size-4" /> Look at the whole resume</Button>{d.data?.version.tailoring && <a className={LINK} href={`/resume-studio/${d.id}/tailor`}>Open the comparison with the job</a>}</div>
      <p className="text-[13px] text-soft">It looks for weak openings, long words, skills you have but do not show, and the order of sections. You decide about each point.</p>
      {extra?.notes.map((n) => <Notice key={n}>{n}</Notice>)}
      {open.length ? <ul className="space-y-2.5">{open.map((s) => <div key={s.id}><SuggestionCard s={s} decide={decide} /><button type="button" className={cn(LINK, 'mt-1 inline-flex items-center gap-1 text-xs!')} onClick={() => onOpen(s.place)}>Go to the place <ArrowRight className="size-3" /></button></div>)}</ul>
        : <Empty title={extra ? 'No suggestion' : 'Nothing waits for you'} body={extra ? 'The rules found nothing to change.' : 'Let CareerOS look at the whole resume, or use the help beside a single line.'} />}
      {extra?.notice && <p className="text-xs text-muted">{extra.notice}</p>}
      {done.length > 0 && <details className="rounded-xl border border-line px-3.5 py-2.5 text-sm"><summary className="cursor-pointer font-semibold">{plural(done.length, 'earlier decision')}</summary><ul className="mt-2 space-y-2">{done.slice(0, 40).map((s) => <li key={s.id} className="break-words border-t border-line-soft pt-2 text-[13px]"><span className="font-semibold">{s.state === 'accepted' ? (s.edited ? 'Taken over in your words' : 'Taken over') : 'Refused'}</span> · {aboutSuggestion(s)} · <span className="text-muted">{fmtDateTime(s.decidedAt)}</span><br /><span className="text-soft">{words(s.taken ?? s.now) || words(s.old)}</span></li>)}</ul></details>}
    </div>
  );
}

/** Beside a finding of the check: a suggestion for exactly that text. */
export function SuggestHere({ d, f }: { d: ResumeDraft; f: CheckFinding }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const p = f.place;
  const kind = f.key.split(':')[0]!;
  const summary = p?.section === 'summary' && kind.startsWith('summary');
  if (!p || (!summary && (p.entry === undefined || p.line === undefined)) || f.apply || kind === 'twice') return null;
  const action = summary ? (f.key === 'summary:long' ? 'shorten' : d.content?.summary ? 'improve' : 'generate') : kind === 'claim' ? 'facts' : kind === 'long' ? 'shorter' : 'improve';
  const ask = async () => {
    setBusy(true);
    try { if (await d.flush()) setAnswer(await api<Answer>(`/resumes/${d.id}/suggestions`, { body: summary ? { where: 'summary', action } : { where: 'line', entry: p.entry, line: p.line, action } })); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return answer ? <div className="mt-2 basis-full"><AnswerView d={d} a={answer} onChange={setAnswer} /></div> : <button type="button" className={LINK} disabled={busy} onClick={() => void ask()}>{busy ? 'One moment…' : 'Suggest'}</button>;
}
